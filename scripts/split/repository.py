# SPDX-License-Identifier: AGPL-3.0-only
"""Makes the branches of one repository of the suite, ready to push (docs/app-split-plan.md).

    python scripts/split/repository.py --repo core --out <new folder>
    python scripts/split/repository.py --repo core --out <new folder> --first
    python scripts/split/repository.py --repo soil --out <new folder> --update-pins

``--out`` becomes a bare repository with two branches, each on top of the published one:

- ``source``: the export of the files with their history (export.py, which also refuses);
- ``main``: a merge of ``source`` into the published ``main``. Its files are those of ``source``,
  the repository's own from ``programs/repositories/<repo>`` of the same commit of saengine, and
  what else the published ``main`` has (its licence, the Hub's program). Nothing is merged by
  content: a file of ``source`` wins. A file from saengine that was edited on ``main`` is refused,
  so that no work there is undone. A file that leaves ``programs/repositories`` stays on ``main`` until it is deleted there.

``--first`` is for a repository that never got an export.

The repository of a program also gets ``scripts/fetch_pins.py`` and ``suite.lock.json``, the commits
it is built from. The pins stay as published; ``--update-pins``, and the first run, take the tip of
the published ``source`` of the shared repositories, so push those first.

Nothing is pushed here. Both branches go up with a plain ``git push``; never force one.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import split_paths
from assemble import LOCK, REPO, SOURCE_URL, AssembleError, Source, git, open_source, to_json
from export import BRANCH as SOURCE
from export import ExportError, export, published_tip, tip

MAIN = "refs/heads/main"
OWN = "programs/repositories/"
FETCH = "fetch_pins.py"
#: The Hub's tree has no file of the shell, but its engine is built with the shell's scripts.
SHARED = ("core", "shell")
#: How the messages of the commits made here begin; last_run() finds them by these.
MERGE, OWN_ONLY = "Merge source: the export", "The repository's own files"
ABOUT = (
    "The commits this program is built from, each on the branch source of its repository. "
    "Written by scripts/split/repository.py of saengine; read by scripts/fetch_pins.py."
)


def text(folder: Path, *args: str, **more) -> str:
    return git(folder, *args, **more).decode("utf-8").strip()


def own_files(source: Source, group: str, program: bool) -> dict[str, tuple[str, str]]:
    """Path -> (mode, object id) of the files that only the repository itself has."""
    folder, entries = f"{OWN}{group}/", source.entries()
    own = {p.removeprefix(folder): e for p, e in entries.items() if p.startswith(folder)}
    if not own:
        raise ExportError(f"{source.commit} has no {folder}.")
    if program:
        own[f"scripts/{FETCH}"] = entries[OWN + FETCH]
    return own


def last_run(out: Path, ref: str) -> str:
    """The commit of saengine that the last run put on ``main``; empty before the first."""
    log = text(out, "log", "--first-parent", "--format=%B", ref)
    ours = rf"^(?:{MERGE}|{OWN_ONLY}) from saengine .*\n\n{SOURCE_URL}/commit/([0-9a-f]{{40}})$"
    made = re.search(ours, log, re.MULTILINE)
    return made[1] if made else ""


def lock(group: str, source: str, published: bytes | None, update: bool) -> bytes:
    pins = json.loads(published)["repositories"] if published else {}
    if update or not pins:
        for name in SHARED:
            url = f"{SOURCE_URL}-{name}"
            if not (commit := published_tip(f"{url}.git")):
                raise ExportError(f"{url} has no branch source yet: push that repository first.")
            pins[name] = {"repository": url, "commit": commit}
    pins[group] = {"repository": f"{SOURCE_URL}-{group}", "commit": source}
    return to_json({"about": ABOUT, "program": group, "repositories": pins})


def make(group: str, out: Path, *, repo: Path = REPO, ref: str = "HEAD", first: bool = False,
         update_pins: bool = False, paths: split_paths.PathList | None = None) -> str:  # fmt: skip
    """Makes both branches in ``out``; the id of the last commit of ``main``."""
    paths = paths or split_paths.load()
    url = f"{SOURCE_URL}-{group}.git"
    commit = text(repo, "rev-parse", "--verify", f"{ref}^{{commit}}")
    program = group in paths.programs
    saengine = open_source(repo, commit, False, repo)
    own = own_files(saengine, group, program)
    source = export(group, out, repo=repo, ref=commit, first=first, paths=paths)

    # Made under another name, so that a refusal leaves no branch main to push.
    before_ref = "refs/published/main"
    git(out, "fetch", "--quiet", "--no-tags", url, f"{MAIN}:{before_ref}")
    before = text(out, "rev-parse", before_ref)
    files, exported = tip(out, before_ref), tip(out, SOURCE)
    # What main has of source; nothing before the first merge, which joins two separate histories.
    # The newest first, and all others are behind it.
    behind = set(text(out, "rev-list", before_ref).split())
    commits = text(out, "rev-list", "--topo-order", SOURCE).split()
    base = next((c for c in commits if c in behind), None)
    merged = base == source
    earlier = tip(out, base) if base else {}
    if edited := sorted(path for path, info in earlier.items() if files.get(path) != info):
        raise ExportError(
            f"Refused: these files of source were edited on main of {url}. Make the change in "
            "saengine and undo it there:\n" + "\n".join(edited)
        )
    # The same for its own files, except where saengine has the edit by now.
    if last := last_run(out, before_ref):
        wrote = own_files(open_source(repo, last, False, repo), group, program)
        now = {path: tuple(info.split()[::2]) for path, info in files.items()}
        own_there = own.keys() - earlier.keys()
        edited = sorted(p for p in own_there if now.get(p) not in (wrote.get(p), own[p]))
        if edited:
            raise ExportError(
                f"Refused: these files were edited on main of {url} and would be put back. Make "
                f"the change in {OWN}{group} of saengine too, or undo it there:\n"
                + "\n".join(edited)
            )
    data = {path: entry.data for path, entry in saengine.read(own).items()}
    if program:
        listing = git(out, "cat-file", "blob", files[LOCK].split()[2]) if LOCK in files else None
        own[LOCK] = ("100644", "")
        data[LOCK] = lock(group, source, listing, update_pins)
    if both := sorted(own.keys() & exported.keys()):
        raise ExportError(f"{OWN}{group} has files that the export has too: {', '.join(both)}.")

    files = {path: info for path, info in files.items() if path not in earlier}
    replaced = sorted(path for path, info in files.items() if exported.get(path, info) != info)
    for path, (mode, _) in own.items():
        oid = text(out, "hash-object", "-w", "--stdin", data=data[path])
        files[path] = f"{mode} blob {oid}"
    files |= exported
    with tempfile.TemporaryDirectory(prefix="saengine-repository-") as folder:
        env = {"GIT_INDEX_FILE": str(Path(folder) / "index")}
        listing = "".join(f"{info}\t{path}\0" for path, info in files.items()).encode("utf-8")
        git(out, "update-index", "-z", "--index-info", env=env, data=listing)
        tree = text(out, "write-tree", env=env)

    if merged and tree == text(out, "rev-parse", f"{before_ref}^{{tree}}"):
        made = before
        print(f"main of {url} has all of it already.")
    else:
        parents = ["-p", before] if merged else ["-p", before, "-p", source]
        what = OWN_ONLY if merged else MERGE
        message = f"{what} from saengine {commit[:10]}\n\n{SOURCE_URL}/commit/{commit}\n"
        made = text(out, "commit-tree", tree, *parents, data=message.encode("utf-8"))
        print(f"main is {made}, on top of {before}. Beside the files of source it changes:")
        changed = git(out, "diff-tree", "-r", "-z", "--no-renames", "--name-only", before, made)
        names = set(changed.decode("utf-8").split("\0")) - {""} - exported.keys() - earlier.keys()
        print("\n".join(f"  {name}" for name in sorted(names)) or "  nothing")
        if replaced:
            print(f"Replaced by the file of source: {', '.join(replaced)}")
    git(out, "update-ref", MAIN, made)
    return made


def arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", required=True, help="core, shell, soil or hub")
    parser.add_argument("--out", required=True, type=Path, help="a new folder for the repository")
    parser.add_argument("--commit", default="HEAD", help="the commit of saengine (default: HEAD)")
    parser.add_argument(
        "--first", action="store_true", help="the repository never got an export before"
    )
    parser.add_argument(
        "--update-pins",
        action="store_true",
        help="build the program from what the shared repositories have published last",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = arguments(argv)
    try:
        make(args.repo, args.out, ref=args.commit, first=args.first, update_pins=args.update_pins)
    except AssembleError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
