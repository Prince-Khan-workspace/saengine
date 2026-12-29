# SPDX-License-Identifier: AGPL-3.0-only
"""Exports the files of one repository of the suite with their history (docs/app-split-plan.md).

    python scripts/split/export.py --repo core --out <new folder>                  # from HEAD
    python scripts/split/export.py --repo core --out <new folder> --commit <ref>
    python scripts/split/export.py --repo core --out <new folder> --first          # never published

``--repo`` is core, shell, soil or hub, a group of paths.json. ``--out`` becomes a bare repository
whose branch ``source`` has every commit of saengine that touched a file of the group, reduced to
these files, in today's folder layout. Which files these are is decided for every path that ever
existed in the history, by the longest entry of paths.json, so the four exports share no file.
Files are edited in saengine only; a change reaches the other repository with the next export.

The same commit and path list always give the same commit ids, and a later commit of saengine gives
a descendant, so an export goes on top of the published one. The branch ``source`` on GitHub is
asked for its tip, and an export that does not contain that commit is refused; so is one that finds
no such branch, except with ``--first``. Never force-push instead: the pinned commits of the
programs would be gone. Nothing is pushed here, and the source repository is only read.

Only what the branch ``beta`` of saengine on GitHub has is exported, and only with this file and
the path list as they are committed there: what decides published ids must not get lost. Never
squash, amend or rebase it afterwards; merge a side branch with a merge commit. ``--published`` with
a local folder in place of the GitHub repository is a trial without these two checks.

Safe in paths.json after the first push:
- a new file in a listed folder, and an entry for a path that was in no exported commit yet;
- a file that moves: its new name goes under ``paths``, and its former entry, if it had one of its
  own, to ``old`` of the same group. Do not drop that entry.
Not safe, since the ids of published commits change: giving a path that is already in the history
to another group, which includes adding a former name to ``old`` later on.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import split_paths
from assemble import GIT_PLACES, REPO, SOURCE_URL, AssembleError, git

BRANCH = "refs/heads/source"
#: Where a new history stays until it has passed the checks.
UNCHECKED = "refs/heads/unchecked"
#: The branch of saengine that keeps every exported commit.
KEPT = "refs/heads/beta"
#: What decides the ids of the exported commits, beside the history itself.
DECIDES = [f"scripts/split/{name}" for name in ("export.py", "paths.json", "split_paths.py")]
#: The settings of this computer must not decide what an export looks like.
PLAIN = {"GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull, "GIT_LITERAL_PATHSPECS": "1"}
#: A change of these changes the ids of published commits. --simplify-merges keeps both sides of a
#: merge: by default git follows only the side that the result equals, and commits that were
#: exported from the other side would be missing in the next export.
EXPORT = [
    "fast-export",
    "--signed-tags=strip",
    "--signed-commits=strip",
    "--reencode=yes",
    "--simplify-merges",
    f"--refspec={BRANCH}:{UNCHECKED}",
    "--stdin",
    BRANCH,
]


class ExportError(AssembleError):
    """Something the caller must put right; its text says what."""


def history(repo: Path, ref: str) -> set[str]:
    """Every path that a commit up to ``ref`` has, or had."""
    asked = ["log", "-m", "--root", "--no-renames", "--diff-filter=A", "--name-only", "--format="]
    listing = git(repo, *asked, "-z", ref, "--", env=PLAIN).decode("utf-8")
    return set(listing.split("\0")) - {""}


def tip(repo: Path, ref: str) -> dict[str, str]:
    """Path -> mode, kind and object id of every file of a commit."""
    listing = git(repo, "ls-tree", "-r", "-z", ref, env=PLAIN).decode("utf-8")
    lines = (line.split("\t", 1) for line in listing.split("\0")[:-1])
    return {path: info for info, path in lines}


def owned(paths: split_paths.PathList, files: set[str], group: str) -> set[str]:
    mine, unknown = set(), []
    for file in sorted(files):
        try:
            if paths.owner(file) == group:
                mine.add(file)
        except split_paths.UnknownFile:
            unknown.append(file)
    if unknown:
        raise ExportError(
            "These paths of the history belong to no group. Add them to scripts/split/paths.json, "
            "names that are gone under old:\n" + "\n".join(unknown)
        )
    return mine


def pathspecs(mine: set[str], all_files: set[str]) -> list[str]:
    """The fewest files and folders that cover ``mine`` and nothing else of the history.

    Folders rather than the entries of paths.json: git lets an exclusion win over any longer entry
    below it.
    """
    mixed = set()
    for file in all_files - mine:
        # The file itself too: it may have been replaced by a folder of the same name.
        parts = f"{file}/".split("/")
        mixed.update("/".join(parts[:n]) + "/" for n in range(1, len(parts)))
    found = set()
    for file in mine:
        if f"{file}/" in mixed:
            raise ExportError(f"{file} was also a folder with files of another group.")
        parts = file.split("/")
        folders = ("/".join(parts[:n]) + "/" for n in range(1, len(parts)))
        found.add(next((folder for folder in folders if folder not in mixed), file))
    return sorted(found)


def published_tip(url: str, branch: str = BRANCH) -> str:
    """The commit that ``branch`` is at in the repository at ``url``; empty without that branch."""
    listing = git(REPO, "ls-remote", url, branch, env={"GIT_TERMINAL_PROMPT": "0"}).decode()
    return listing.split("\t")[0]


def deciding_commit() -> str:
    """The commit that last changed this tool or the path list, which must have no other edits."""
    edited = git(REPO, "--no-optional-locks", "status", "--porcelain", "--", *DECIDES).decode()
    if edited:
        raise ExportError(
            "Refused: these files decide the ids of the published commits and have changes that "
            f"are not committed:\n{edited.rstrip()}"
        )
    return git(REPO, "log", "-1", "--format=%H", "HEAD", "--", *DECIDES).decode().strip()


def must_be_kept(repo: Path, commit: str) -> None:
    """Refuses a commit that ``beta`` on GitHub does not have: it could still be rewritten."""
    branch, url = KEPT.removeprefix("refs/heads/"), f"{SOURCE_URL}.git"
    if not (kept := published_tip(url, KEPT)):
        raise ExportError(f"{url} has no branch {branch}.")
    try:
        missing = git(repo, "rev-list", "-n1", commit, f"^{kept}")
    except AssembleError as error:
        raise ExportError(f"{branch} of {url} is at {kept}: fetch it first.\n{error}") from None
    if missing:
        raise ExportError(
            f"Refused: {commit} is not in {branch} of {url}. Merge it there first, with a merge "
            "commit: a squash or a rebase gives other commits, and no later export would fit."
        )


def transfer(scratch: Path, out: Path, specs: list[str]) -> None:
    """Runs git fast-export in ``scratch`` into git fast-import in ``out``."""
    env = {k: v for k, v in os.environ.items() if k not in GIT_PLACES} | PLAIN
    asked = scratch / "paths"
    asked.write_bytes("\n".join(["--", *specs, ""]).encode("utf-8"))
    # Without the setting, git on Windows would give names that differ in case one spelling.
    reader = ["git", "-c", "core.ignoreCase=false", "-C", str(out), "fast-import", "--quiet"]
    with asked.open("rb") as stdin, (scratch / "errors").open("w+b") as errors:
        export = subprocess.Popen(
            ["git", "-C", str(scratch), *EXPORT],
            stdin=stdin,
            stdout=subprocess.PIPE,
            stderr=errors,
            env=env,
        )
        done = subprocess.run(reader, stdin=export.stdout, stderr=errors, env=env, check=False)
        export.stdout.close()
        if export.wait() or done.returncode:
            errors.seek(0)
            raise ExportError(f"The export failed: {errors.read().decode('utf-8', 'replace')}")


def export(group: str, out: Path, *, repo: Path = REPO, ref: str = "HEAD",
           published: Path | None = None, first: bool = False,
           paths: split_paths.PathList | None = None) -> str:  # fmt: skip
    """Makes the export of ``group`` in ``out``; the id of its last commit."""
    paths, out = paths or split_paths.load(), Path(os.path.abspath(out))
    if group == split_paths.SINGLE_APP or group not in paths.paths:
        raise ExportError(f"{group} is no repository of its own in paths.json.")
    if out.exists() and (not out.is_dir() or any(out.iterdir())):
        raise ExportError(f"{out} is not a new or empty folder.")
    if git(repo, "rev-parse", "--is-shallow-repository").strip() != b"false":
        raise ExportError(f"{repo} has only part of the history: fetch it with --unshallow first.")
    commit = git(repo, "rev-parse", "--verify", f"{ref}^{{commit}}").decode().strip()
    if published:
        url = os.path.abspath(published)  # ls-remote runs in another folder
        decided = "files that may have uncommitted changes"
    else:
        url = f"{SOURCE_URL}-{group}.git"
        decided = deciding_commit()
        must_be_kept(REPO, decided)
        must_be_kept(repo, commit)
    before = published_tip(url)
    if not before and not first:
        raise ExportError(
            f"Refused: {url} has no branch source. If nothing was ever exported to it, add "
            "--first. Otherwise the branch was deleted: restore it at the commit that main and "
            "the lock files of the programs name."
        )
    objects = git(repo, "rev-parse", "--path-format=absolute", "--git-path", "objects").decode()

    with tempfile.TemporaryDirectory(prefix="saengine-export-") as folder:
        # A repository that borrows the objects: fast-export needs a branch, and the replacements
        # and settings of the source repository must not count.
        scratch = Path(folder)
        git(scratch, "init", "--quiet", "--bare")
        (scratch / "objects/info/alternates").write_bytes(objects.encode("utf-8"))
        git(scratch, "update-ref", BRANCH, commit)
        files = history(scratch, BRANCH)
        mine = owned(paths, files, group)
        if not mine:
            raise ExportError(f"{commit} has no files of {group}.")
        out.mkdir(parents=True, exist_ok=True)
        git(out, "init", "--quiet", "--bare", "--initial-branch=source")
        transfer(scratch, out, pathspecs(mine, files))
        wanted = {path: info for path, info in tip(scratch, BRANCH).items() if path in mine}

    # The same files with the same content now, and no path of another group at any time.
    if tip(out, UNCHECKED) != wanted or history(out, UNCHECKED) != mine:
        raise ExportError(f"The export in {out} does not have the files that paths.json gives.")
    commits = git(out, "rev-list", UNCHECKED).decode().split()
    if before and before not in commits:
        raise ExportError(
            f"Refused: {url} has {before} on source, which is not in this export ({commits[0]}).\n"
            "Pushing it would replace published commits, on which the programs are pinned. Either\n"
            "- an older commit than the published one was exported: export a later one; or\n"
            "- paths.json now gives a path of the published history to another group: undo that,\n"
            "  and list only names that are new since (see the top of scripts/split/export.py); or\n"
            "- the history of saengine was rewritten: export from the original history; or\n"
            "- someone committed to source by hand: make the change in saengine instead.\n"
            f"Do not force-push. The new history is on the branch unchecked of {out}."
        )
    git(out, "branch", "-m", "unchecked", "source")
    print(f"{group}: {len(commits)} commits, {len(wanted)} files from saengine {commit}")
    print(f"The path list and the export tool are those of {decided}")
    print(f"source is {commits[0]} in {out}")
    if published:
        print("This is a trial: do not push it to GitHub.")
    if not before:
        print(f"{url} has no branch source yet: this is a first export.")
    elif before == commits[0]:
        print(f"{url} has it already.")
    else:
        print(f"It goes on top of {before}.")
    return commits[0]


def arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", required=True, help="core, shell, soil or hub")
    parser.add_argument("--out", required=True, type=Path, help="a new folder for the repository")
    parser.add_argument("--commit", default="HEAD", help="the commit of saengine (default: HEAD)")
    parser.add_argument(
        "--first", action="store_true", help="the repository never got an export before"
    )
    parser.add_argument(
        "--published",
        type=Path,
        help="for a trial: a local repository in place of the one on GitHub",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = arguments(argv)
    try:
        export(args.repo, args.out, ref=args.commit, published=args.published, first=args.first)
    except AssembleError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
