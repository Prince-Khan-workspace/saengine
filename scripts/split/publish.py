# SPDX-License-Identifier: AGPL-3.0-only
"""Publishes one repository of the suite from an export made by export.py.

    python scripts/split/publish.py --repo soil --export <scratch repo> --lock suite-lock.json
    python scripts/split/publish.py --repo core --export <scratch repo> --no-push

Takes the scratch repository (branch ``source``, made by scripts/split/export.py), fetches the
remote repository's ``main`` and puts on top of it:

- a merge with ``source`` (the history of the files paths.json gives this repository);
- this repository's own files, which are not exported: the README status, AGENTS.md,
  CONTRIBUTING.md, suite.lock.json (programs pin the core and shell commits) and a small CI;

and pushes the two branches and the release tag ``v0.1.0`` to the GitHub repository, then opens a
draft GitHub release (a draft is never seen by an update check until a person publishes it).
Branches are only ever fast-forwarded. When the remote already has a ``source`` branch, the new
export must be a descendant of it, else the run stops before pushing anything.

``--no-push`` builds the commits and prints what it would push, changing nothing on GitHub.
``--remote`` points at another git URL, for a local test.

The repository's own files are kept in the repository; exported files are edited in saengine and
come back with the next export (docs/app-split-plan.md).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ORG = "https://github.com/Prince-Khan-workspace"
TAG = "v0.1.0"
VERSION = "0.1.0"

#: Repository id -> its display name; program names come from programs/<id>/program.json.
NAMES = {"core": "SAEngine Core", "shell": "SAEngine Shell"}
DESCRIPTIONS = {
    "core": "the shared Python of the suite: units, project files, code packs, structural "
    "calculations, the project store and the JSON-RPC host",
    "shell": "the shared interface of the suite: the Code-OSS workbench without the programs' "
    "screens, the 3D view loaders, the viewers and the build scripts",
}


class PublishError(Exception):
    pass


def git(
    repo: Path, *args: str, check: bool = True, env: dict | None = None, input: bytes | None = None
) -> bytes:
    environment = os.environ | (env or {})
    result = subprocess.run(
        ["git", "-C", str(repo), *args],
        check=False,
        capture_output=True,
        input=input,
        env=environment,
    )
    if check and result.returncode != 0:
        raise PublishError(
            f"git {' '.join(args[:5])} failed ({result.returncode}): "
            f"{result.stderr.decode('utf-8', 'replace').strip()}"
        )
    return result.stdout


def remote_url(repo_id: str) -> str:
    return f"{ORG}/saengine-{repo_id}.git"


def display_name(repo_id: str) -> str:
    if repo_id in NAMES:
        return NAMES[repo_id]
    definition = REPO / "programs" / repo_id / "program.json"
    data = json.loads(definition.read_text(encoding="utf-8"))
    return data["name"]


def description(repo_id: str) -> str:
    if repo_id in DESCRIPTIONS:
        return DESCRIPTIONS[repo_id]
    return (
        f"the code of {display_name(repo_id)}: its Python modules, its screens, its tests and "
        "its program definition"
    )


STATUS_RE = re.compile(r"(?ms)^> \*\*Status:[^\n]*(?:\n>[^\n]*)*\n?")


def readme_status(repo_id: str, commit: str) -> str:
    return (
        f"> **Status: first export, {VERSION}.** This repository holds {description(repo_id)}; "
        "the history of its files comes from [saengine](https://github.com/"
        "Prince-Khan-workspace/saengine), at commit "
        f"`{commit[:12]}`. Exported files are edited there and arrive here with the next export; "
        "this repository's own files are described in [AGENTS.md](AGENTS.md).\n"
    )


def updated_readme(text: str, repo_id: str, commit: str) -> str:
    found = STATUS_RE.findall(text)
    if len(found) != 1:
        raise PublishError(f"{repo_id}: the README's status block was found {len(found)} times")
    return STATUS_RE.sub(lambda _: readme_status(repo_id, commit), text, count=1)


AGENTS = """\
# Working in {name}

This repository is one program of the SAEngine suite. It holds {description}, with the
history of those files exported from
[saengine](https://github.com/Prince-Khan-workspace/saengine) (commit `{commit}`) by
`scripts/split/export.py`.

## The branches

- **`source`** is the generated export: never edit it here. Changes to exported files are made in
  `saengine` and arrive here with the next export; the exported tree keeps that repository's
  layout.
- **`main`** merges `source` and adds this repository's own files: the README status, this file,
  CONTRIBUTING.md, `suite.lock.json` (the core and shell commits this program builds with) and
  the CI workflow.

## The rules

- A program imports the shared core and itself, never another program; the shared core imports no
  program (docs/app-split-plan.md, section 6, in `saengine`).
- A program writes only its own parts in a project, and the single values its
  `programs/{id}/program.json` names under `mayEdit`; the store and engine refuse the rest.
- The project files and the package versions are pinned in `suite.lock.json`; a new version of
  core or shell is taken by changing the pin in a commit on `main`.

## Checks

{checks}
"""

CHECK_CORE = """\
```console
python scripts/ci/check_imports.py
python -m compileall -q python/src/saengine
```
"""

CHECK_SHELL = """\
```console
python scripts/ci/check_ts_imports.py
```
"""

CHECK_PROGRAM = """\
`suite.lock.json` names the core and shell commits this program builds with; CI checks its shape.
The program's own tests live in the exported `python/tests` files.
"""


def agents_text(repo_id: str, commit: str, check: str) -> str:
    return AGENTS.format(
        name=display_name(repo_id),
        description=description(repo_id),
        commit=commit,
        id=repo_id,
        checks=check,
    )


CONTRIBUTING = """\
# Contributing to {name}

{name} is part of the SAEngine suite. Its exported files are edited in
[saengine](https://github.com/Prince-Khan-workspace/saengine); changes reach this repository with
the next export from there (`scripts/split/export.py`). This repository's own files are edited
here. Issues that concern the program or the shared code are best reported on `saengine`; see its
CONTRIBUTING.md, and the licence (AGPL-3.0-only) in LICENSE.
"""

CHECKOUT = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"  # v7.0.1
SETUP_PYTHON = "actions/setup-python@5fda3b95a4ea91299a34e894583c3862153e4b97"  # v7.0.0

CI_CORE = f"""\
name: CI

on:
  push:
    branches: [main]
    paths-ignore: ['docs/**', '**/*.md']
  pull_request:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  imports:
    name: Python import rule
    runs-on: ubuntu-latest
    steps:
      - uses: {CHECKOUT}
      - uses: {SETUP_PYTHON}
        with:
          python-version: '3.12'
      - name: The import rule
        run: python scripts/ci/check_imports.py
      - name: Compile the package
        run: python -m compileall -q python/src/saengine
"""

CI_SHELL = f"""\
name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  imports:
    name: Interface import rule
    runs-on: ubuntu-latest
    steps:
      - uses: {CHECKOUT}
      - uses: {SETUP_PYTHON}
        with:
          python-version: '3.12'
      - name: The import rule
        run: python scripts/ci/check_ts_imports.py
"""

CI_LOCK = f"""\
name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  lock:
    name: suite.lock.json
    runs-on: ubuntu-latest
    steps:
      - uses: {CHECKOUT}
      - uses: {SETUP_PYTHON}
        with:
          python-version: '3.12'
      - name: Check suite.lock.json
        run: |
          python -I - <<'PY'
          import json, pathlib
          lock = json.loads(pathlib.Path("suite.lock.json").read_text(encoding="utf-8"))
          assert lock["schema"] == 1
          for name in ("core", "shell"):
              entry = lock[name]
              assert entry["repository"].startswith("https://github.com/Prince-Khan-workspace/")
              assert len(entry["commit"]) == 40 and entry["tag"].startswith("v")
          print("suite.lock.json is valid")
          PY
"""


def _commit_env() -> dict[str, str]:
    name = git(REPO, "config", "user.name").decode().strip()
    email = git(REPO, "config", "user.email").decode().strip()
    return {
        "GIT_AUTHOR_NAME": name,
        "GIT_AUTHOR_EMAIL": email,
        "GIT_COMMITTER_NAME": name,
        "GIT_COMMITTER_EMAIL": email,
    }


class Index:
    """A temporary git index, so no working tree is needed (the shell tree is too deep for
    Windows' paths)."""

    def __init__(self, repo: Path, tree: str) -> None:
        self.repo = repo
        self.path = repo / ".git" / f"index.publish-{os.getpid()}"
        self.env = {"GIT_INDEX_FILE": str(self.path)}
        git(repo, "read-tree", tree, env=self.env)

    def add(self, path: str, data: bytes) -> None:
        blob = git(self.repo, "hash-object", "-w", "--stdin", input=data).decode().strip()
        git(
            self.repo, "update-index", "--add", "--cacheinfo", f"100644,{blob},{path}", env=self.env
        )

    def add_blob(self, path: str, blob: str, mode: str = "100644") -> None:
        git(
            self.repo, "update-index", "--add", "--cacheinfo", f"{mode},{blob},{path}", env=self.env
        )

    def tree(self) -> str:
        return git(self.repo, "write-tree", env=self.env).decode().strip()

    def close(self) -> None:
        self.path.unlink(missing_ok=True)


def _in_tree(repo: Path, commit: str, path: str) -> str | None:
    out = git(repo, "ls-tree", "-z", commit, "--", path).decode("utf-8", "surrogateescape")
    for entry in out.split("\0"):
        if not entry:
            continue
        meta, _, name = entry.partition("\t")
        if name == path:
            return meta.split()[2]
    return None


def _files_of(repo: Path, commit: str) -> dict[str, tuple[str, str]]:
    """path -> (mode, blob) at a commit."""
    out = git(repo, "ls-tree", "-r", "-z", commit).decode("utf-8", "surrogateescape")
    files: dict[str, tuple[str, str]] = {}
    for entry in out.split("\0"):
        if not entry:
            continue
        meta, _, name = entry.partition("\t")
        mode, _kind, sha = meta.split()
        files[name] = (mode, sha)
    return files


def merge_tree(scratch: Path, repo_id: str, main_commit: str, source_commit: str) -> str:
    """The tree of main merged with source: template files kept, exported files where they clash."""
    common = subprocess.run(
        ["git", "-C", str(scratch), "merge-base", main_commit, source_commit],
        check=False,
        capture_output=True,
    )
    if common.returncode == 0:
        result = subprocess.run(
            ["git", "-C", str(scratch), "merge-tree", "--write-tree", main_commit, source_commit],
            check=False,
            capture_output=True,
        )
        if result.returncode != 0:
            raise PublishError(
                f"{repo_id}: merge-tree reported conflicts:\n"
                f"{result.stdout.decode('utf-8', 'replace')[:2000]}"
            )
        return result.stdout.decode().splitlines()[0].strip()

    # First export: the template repository and the export have unrelated histories.
    if repo_id == "hub":
        # The Hub's app history and the export's history: their files must not overlap, then
        # the tree is the union of the two.
        theirs = _files_of(scratch, main_commit)
        ours = _files_of(scratch, source_commit)
        shared = sorted(set(theirs) & set(ours))
        if shared:
            raise PublishError(
                f"hub: the app and the export both hold {len(shared)} files: {shared[:5]}"
            )
        index = Index(scratch, main_commit)
        try:
            for path, (mode, sha) in ours.items():
                index.add_blob(path, sha, mode)
            return index.tree()
        finally:
            index.close()
    # Template repositories: source's own root files win; the template supplies README.md and
    # anything source lacks.
    index = Index(scratch, source_commit)
    try:
        for path in ("README.md", "LICENSE", ".gitignore"):
            if _in_tree(scratch, source_commit, path) is None:
                blob = _in_tree(scratch, main_commit, path)
                if blob is None:
                    raise PublishError(f"{repo_id}: the template main has no {path}")
                index.add_blob(path, blob)
        return index.tree()
    finally:
        index.close()


def suite_lock(repo_id: str, lock_file: Path) -> str:
    pins = json.loads(lock_file.read_text(encoding="utf-8"))
    lock = {"schema": 1, "program": repo_id}
    for name in ("core", "shell"):
        entry = pins[name]
        lock[name] = {
            "repository": f"{ORG}/saengine-{name}",
            "tag": entry["tag"],
            "commit": entry["commit"],
        }
    return json.dumps(lock, indent=1) + "\n"


def overlay_files(
    scratch: Path, repo_id: str, main_commit: str, source_commit: str, lock_file: Path | None
) -> dict[str, bytes]:
    files: dict[str, bytes] = {}
    if repo_id == "core":
        files["AGENTS.md"] = agents_text("core", source_commit, CHECK_CORE).encode()
        files["CONTRIBUTING.md"] = CONTRIBUTING.format(name=display_name("core")).encode()
        files[".github/workflows/ci.yml"] = CI_CORE.encode()
    elif repo_id == "shell":
        files["AGENTS.md"] = agents_text("shell", source_commit, CHECK_SHELL).encode()
        files["CONTRIBUTING.md"] = CONTRIBUTING.format(name=display_name("shell")).encode()
        files[".github/workflows/ci.yml"] = CI_SHELL.encode()
    else:
        files["AGENTS.md"] = agents_text(repo_id, source_commit, CHECK_PROGRAM).encode()
        files["CONTRIBUTING.md"] = CONTRIBUTING.format(name=display_name(repo_id)).encode()
        files[".github/workflows/ci.yml"] = CI_LOCK.encode()
        if lock_file is None:
            raise PublishError(f"{repo_id}: --lock is needed to write suite.lock.json")
        files["suite.lock.json"] = suite_lock(repo_id, lock_file).encode()

    if repo_id != "hub":
        blob = _in_tree(scratch, main_commit, "README.md")
        if blob is None:
            raise PublishError(f"{repo_id}: template main has no README.md")
        text = git(scratch, "cat-file", "blob", blob).decode("utf-8")
        files["README.md"] = updated_readme(text, repo_id, source_commit).encode()
    return files


def release_notes(repo_id: str, source_commit: str) -> str:
    return (
        f"# {display_name(repo_id)} {VERSION}\n\n"
        f"First export of {display_name(repo_id)} into its own repository.\n\n"
        f"- Source: `saengine` commit `{source_commit}` (the `source` branch carries the file "
        "history of this program's files).\n"
        f"- `suite.lock.json`: pins the core and shell commits for the build "
        "(when the program builds on them).\n\n"
        "This is a draft: review it before publishing.\n"
    )


def publish(
    repo_id: str,
    export: Path,
    lock_file: Path | None = None,
    *,
    remote: str | None = None,
    push: bool = True,
    release: bool = True,
    version: str = VERSION,
) -> dict:
    scratch = export.resolve()
    if not (scratch / ".git").is_dir():
        raise PublishError(f"{scratch} is not a git repository (export.py makes one)")
    source_commit = git(scratch, "rev-parse", "--verify", "refs/heads/source").decode().strip()
    url = remote or remote_url(repo_id)
    tag = f"v{version}"

    heads = git(scratch, "ls-remote", "--heads", url).decode()
    remote_heads = {
        line.split("\t")[1].removeprefix("refs/heads/"): line.split("\t")[0]
        for line in heads.splitlines()
        if line.strip()
    }
    tags = git(scratch, "ls-remote", "--tags", url).decode()
    remote_tags = {
        line.split("\t")[1].removeprefix("refs/tags/"): line.split("\t")[0]
        for line in tags.splitlines()
        if line.strip() and not line.endswith("^{}")
    }
    fresh_tag = tag not in remote_tags
    if "main" not in remote_heads:
        raise PublishError(f"{url} has no main branch")
    git(scratch, "fetch", "--quiet", url, "refs/heads/main:refs/remotes/origin/main")
    main_commit = git(scratch, "rev-parse", "refs/remotes/origin/main").decode().strip()
    if main_commit != remote_heads["main"]:
        raise PublishError("the remote main moved while fetching; run again")

    if "source" in remote_heads:
        git(scratch, "fetch", "--quiet", url, "refs/heads/source:refs/remotes/origin/source")
        previous = git(scratch, "rev-parse", "refs/remotes/origin/source").decode().strip()
        is_ancestor = (
            subprocess.run(
                ["git", "-C", str(scratch), "merge-base", "--is-ancestor", previous, source_commit],
                check=False,
            ).returncode
            == 0
        )
        if not is_ancestor:
            raise PublishError(
                f"the published source ({previous[:12]}) is not an ancestor of the new export "
                f"({source_commit[:12]}); refusing to push"
            )

    merged = merge_tree(scratch, repo_id, main_commit, source_commit)
    env = _commit_env()
    merge_commit = (
        git(
            scratch,
            "commit-tree",
            merged,
            "-p",
            main_commit,
            "-p",
            source_commit,
            "-m",
            f"Merge the export of {display_name(repo_id)} into main",
            env=env,
        )
        .decode()
        .strip()
    )

    files = overlay_files(scratch, repo_id, main_commit, source_commit, lock_file)
    index = Index(scratch, merged)
    try:
        for path, data in files.items():
            index.add(path, data)
        overlay_tree = index.tree()
    finally:
        index.close()
    message = (
        f"Repository files: README status, AGENTS and CONTRIBUTING, "
        f"{'suite.lock.json and ' if repo_id not in ('core', 'shell') else ''}CI"
    )
    if overlay_tree == merged:
        main_commit_new = merge_commit
    else:
        main_commit_new = (
            git(scratch, "commit-tree", overlay_tree, "-p", merge_commit, "-m", message, env=env)
            .decode()
            .strip()
        )
    git(scratch, "update-ref", "refs/heads/main", main_commit_new)
    if fresh_tag:
        git(scratch, "update-ref", f"refs/tags/{tag}", main_commit_new)

    summary = {
        "repo": repo_id,
        "url": url,
        "source": source_commit,
        "main": main_commit_new,
        "tag": tag if fresh_tag else f"{tag} (already published)",
        "files": sorted(files),
        "pushed": False,
    }
    if not push:
        print(
            f"{repo_id}: prepared source {source_commit[:12]}, main {main_commit_new[:12]}, "
            f"tag {tag}; NOT pushed"
        )
        return summary

    push_refs = [
        "refs/heads/source:refs/heads/source",
        "refs/heads/main:refs/heads/main",
    ]
    if fresh_tag:
        push_refs.append(f"refs/tags/{tag}:refs/tags/{tag}")
    git(scratch, "push", "--quiet", url, *push_refs)
    summary["pushed"] = True
    if release:
        fd, name = tempfile.mkstemp(suffix=".md")
        os.close(fd)
        notes = Path(name)
        notes.write_text(release_notes(repo_id, source_commit), encoding="utf-8")
        try:
            result = subprocess.run(
                [
                    "gh",
                    "release",
                    "create",
                    tag,
                    "--repo",
                    f"Prince-Khan-workspace/saengine-{repo_id}",
                    "--draft",
                    "--prerelease",
                    "--verify-tag",
                    "--title",
                    f"{display_name(repo_id)} {version}",
                    "--notes-file",
                    str(notes),
                ],
                check=False,
                capture_output=True,
            )
            if result.returncode != 0:
                message = result.stderr.decode("utf-8", "replace").strip()
                if "already exists" in message.lower():
                    print(f"{repo_id}: release {tag} already exists; left as it is")
                else:
                    raise PublishError(f"{repo_id}: gh release create failed: {message}")
        finally:
            notes.unlink(missing_ok=True)
    print(
        f"{repo_id}: pushed source {source_commit[:12]}, main {main_commit_new[:12]} and "
        f"{tag}; draft release opened"
    )
    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", required=True)
    parser.add_argument("--export", required=True, type=Path)
    parser.add_argument(
        "--lock", type=Path, default=None, help="JSON with the core and shell pins (tag, commit)"
    )
    parser.add_argument("--remote", default=None, help="another git URL, for a local test")
    parser.add_argument("--version", default=VERSION)
    parser.add_argument("--no-push", action="store_true")
    parser.add_argument("--no-release", action="store_true")
    args = parser.parse_args(argv)

    try:
        publish(
            args.repo,
            args.export,
            args.lock,
            remote=args.remote,
            push=not args.no_push,
            release=not args.no_release,
            version=args.version,
        )
    except (PublishError, ValueError, KeyError, json.JSONDecodeError) as error:
        print(f"publish: {error}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
