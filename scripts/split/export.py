# SPDX-License-Identifier: AGPL-3.0-only
"""Exports one repository's files, with their history, from this checkout (docs/app-split-plan.md).

    python scripts/split/export.py --repo soil --out <folder>
    python scripts/split/export.py --repo core --out <folder> --ref side/all-programs

The files are those that scripts/split/paths.json gives to the repository's groups (``core``,
``shell`` with the 3D view files, or one program), at the commit ``--ref``, with the folders and
names unchanged. The scratch repository C:\\...\\--out gets one branch, ``source``, holding the
history of those files. A commit that changed none of them is left out; its children's commits
hang on the nearest exported ancestor, as git's own history simplification would do.

Why not ``git fast-export -- <paths>``: with its path filter, on a history with merges, git
simplifies merges by following one TREESAME parent and then misses files that came in through the
other parent (third_party/opensees-studio in the core export was dropped entirely). Here every
commit's raw diff against its first parent is read, the entries of other owners are dropped, and
the rest is written straight into ``git fast-import`` (blobs copied byte for byte). The tip tree
is checked against the expected files and modes before the function returns.

The result is deterministic: the same commit and the same path list give the same commit ids.
"""

from __future__ import annotations

import argparse
import pickle
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import split_paths

REPO = Path(__file__).resolve().parents[2]

#: Repository id -> the groups of paths.json whose files it holds. The single app's own files
#: (the ``saengine`` group) belong to no exported repository. ``viewer3d`` is shared shell code
#: kept apart so only the programs with a 3D view assemble it; its files live in saengine-shell.
REPOS: dict[str, tuple[str, ...]] = {
    "core": ("core",),
    "shell": ("shell", "viewer3d"),
    "soil": ("soil",),
    "hub": ("hub",),
    "codes": ("codes",),
    "libraries": ("libraries",),
    "floorplan": ("floorplan",),
    "bim": ("bim",),
    "coordination": ("coordination",),
    "plumbing": ("plumbing",),
    "hvac": ("hvac",),
    "electrical": ("electrical",),
    "fire": ("fire",),
    "fem": ("fem",),
    "substructure": ("substructure",),
    "boq": ("boq",),
    "drawings": ("drawings",),
}

REF = "HEAD"


class ExportError(Exception):
    """Something the caller must put right; its text says what."""


@dataclass(frozen=True)
class Commit:
    sha: str
    parents: tuple[str, ...]
    author: str
    author_email: str
    author_ts: str
    author_tz: str
    committer: str
    committer_email: str
    committer_ts: str
    committer_tz: str
    message: bytes


@dataclass(frozen=True)
class Change:
    status: str  # A, M, D or T
    mode: str  # the new mode (empty for D)
    sha: str  # the new blob (empty for D)
    path: str


class GitError(Exception):
    pass


def git(repo: Path, *args: str, check: bool = True, input: bytes | None = None) -> bytes:
    result = subprocess.run(
        ["git", "-C", str(repo), *args], check=False, capture_output=True, input=input
    )
    if check and result.returncode != 0:
        raise GitError(
            f"git {' '.join(args[:4])} failed ({result.returncode}): "
            f"{result.stderr.decode('utf-8', 'replace').strip()}"
        )
    return result.stdout


def owner_of(paths: split_paths.PathList, path: str) -> str | None:
    """The group the file belonged to, with the old names before the stage-1 moves honoured."""
    for group, entries in paths.old.items():
        if path in entries:
            return group
    try:
        return paths.owner(path)
    except split_paths.UnknownFile:
        return None


def read_commits(ref: str) -> list[Commit]:
    raw = git(
        REPO,
        "log",
        "--reverse",
        "--topo-order",
        "--no-color",
        "--date=raw",
        "--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%cn%x1f%ce%x1f%cd%x1f%B%x1e",
        ref,
    )
    commits: list[Commit] = []
    for chunk in raw.split(b"\x1e"):
        if not chunk.strip(b"\n \t"):
            continue
        chunk = chunk.lstrip(b"\n")
        fields = chunk.split(b"\x1f", 8)
        if len(fields) != 9:
            raise ExportError(f"unreadable commit record: {chunk[:120]!r}")
        sha, parents, an, ae, ad, cn, ce, cd, message = fields
        a_ts, _, a_tz = ad.partition(b" ")
        c_ts, _, c_tz = cd.partition(b" ")
        commits.append(
            Commit(
                sha=sha.decode(),
                parents=tuple(parents.decode().split()),
                author=an.decode("utf-8", "replace"),
                author_email=ae.decode("utf-8", "replace"),
                author_ts=a_ts.decode(),
                author_tz=a_tz.decode() or "+0000",
                committer=cn.decode("utf-8", "replace"),
                committer_email=ce.decode("utf-8", "replace"),
                committer_ts=c_ts.decode(),
                committer_tz=c_tz.decode() or "+0000",
                message=message,
            )
        )
    return commits


def _parse_raw_diff(raw: bytes) -> list[Change]:
    changes: list[Change] = []
    tokens = raw.split(b"\0")
    i = 0
    while i + 1 < len(tokens):
        token, path = tokens[i], tokens[i + 1]
        if not token:
            i += 1
            continue
        if not token.startswith(b":"):
            raise ExportError(f"unexpected diff-tree token: {token[:80]!r}")
        parts = token[1:].split(b" ")
        _old_mode, new_mode, _old_sha, new_sha, status = (p.decode() for p in parts)
        code = status[0]
        decoded = path.decode("utf-8", "surrogateescape")
        if code == "D":
            changes.append(Change("D", "", "", decoded))
        else:
            changes.append(Change(code, new_mode, new_sha, decoded))
        i += 2
    return changes


def _parse_ls_tree(raw: bytes) -> list[Change]:
    changes: list[Change] = []
    for entry in raw.split(b"\0"):
        if not entry:
            continue
        meta, sep, path = entry.partition(b"\t")
        if not sep:
            raise ExportError(f"unexpected ls-tree entry: {entry[:80]!r}")
        mode, kind, sha = meta.decode().split()
        if kind != "blob":
            raise ExportError(f"{path.decode()} is a {kind}, not handled ({mode})")
        changes.append(Change("A", mode, sha, path.decode("utf-8", "surrogateescape")))
    return changes


def read_changes(commits: list[Commit]) -> dict[str, list[Change]]:
    """Every commit's changes: its raw diff against the first parent (all files for a root)."""
    changes: dict[str, list[Change]] = {}
    for commit in commits:
        if not commit.parents:
            raw = git(REPO, "ls-tree", "-r", "-z", commit.sha)
            changes[commit.sha] = _parse_ls_tree(raw)
        else:
            raw = git(
                REPO,
                "diff-tree",
                "-r",
                "-z",
                "--no-renames",
                "--raw",
                commit.parents[0],
                commit.sha,
            )
            changes[commit.sha] = _parse_raw_diff(raw)
    return changes


def load_data(ref: str) -> tuple[list[Commit], dict[str, list[Change]]]:
    """The commits and their changes, cached by the commit id they were read from."""
    commit = git(REPO, "rev-parse", "--verify", f"{ref}^{{commit}}").decode().strip()
    cache = Path(tempfile.gettempdir()) / "saengine-export" / f"{commit}.pkl"
    if cache.is_file():
        with cache.open("rb") as handle:
            return pickle.load(handle)
    commits = read_commits(ref)
    changes = read_changes(commits)
    cache.parent.mkdir(parents=True, exist_ok=True)
    with cache.open("wb") as handle:
        pickle.dump((commits, changes), handle)
    return commits, changes


def tip_tree(repo: Path, ref: str) -> dict[str, tuple[str, str]]:
    raw = git(repo, "ls-tree", "-r", "-z", ref)
    files: dict[str, tuple[str, str]] = {}
    for entry in raw.split(b"\0"):
        if not entry:
            continue
        meta, _, path = entry.partition(b"\t")
        mode, _kind, sha = meta.decode().split()
        files[path.decode("utf-8", "surrogateescape")] = (mode, sha)
    return files


def _quote_path(path: str) -> bytes:
    raw = path.encode("utf-8", "surrogateescape")
    if all(32 <= c < 127 and c not in b'"\\' for c in raw):
        return raw
    out = bytearray(b'"')
    for c in raw:
        escapes = {34: b'\\"', 92: b"\\\\", 10: b"\\n", 9: b"\\t", 13: b"\\r"}
        if c in escapes:
            out += escapes[c]
        elif c < 32 or c >= 127:
            out += f"\\{c:03o}".encode()
        else:
            out.append(c)
    out += b'"'
    return bytes(out)


class BlobReader:
    """Blob contents from this repository, over one `git cat-file --batch` process."""

    def __init__(self) -> None:
        self.process = subprocess.Popen(
            ["git", "-C", str(REPO), "cat-file", "--batch"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        )
        assert self.process.stdin and self.process.stdout

    def read(self, sha: str) -> bytes:
        self.process.stdin.write(sha.encode() + b"\n")
        self.process.stdin.flush()
        header = self.process.stdout.readline()
        parts = header.split()
        if len(parts) != 3 or parts[1] != b"blob":
            raise ExportError(f"cannot read blob {sha}: {header!r}")
        size = int(parts[2])
        data = self.process.stdout.read(size)
        self.process.stdout.read(1)  # the newline after the content
        return data

    def close(self) -> None:
        if self.process.stdin:
            self.process.stdin.close()
        self.process.wait()


class Stream:
    """Writes one fast-import stream into a scratch repository."""

    def __init__(self, out: Path) -> None:
        self.out = out
        self.process = subprocess.Popen(
            ["git", "-C", str(out), "fast-import", "--quiet", "--force"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        assert self.process.stdin and self.process.stderr
        self._mark = 0
        self._blobs: dict[str, int] = {}
        self.blobs = BlobReader()

    def write(self, data: bytes) -> None:
        self.process.stdin.write(data)

    def line(self, text: str) -> None:
        self.write(text.encode("utf-8") + b"\n")

    def mark(self) -> int:
        self._mark += 1
        return self._mark

    def blob_mark(self, sha: str) -> int:
        mark = self._blobs.get(sha)
        if mark is not None:
            return mark
        data = self.blobs.read(sha)
        mark = self.mark()
        self._blobs[sha] = mark
        self.line("blob")
        self.line(f"mark :{mark}")
        self.line(f"data {len(data)}")
        self.write(data)
        if not data.endswith(b"\n"):
            self.write(b"\n")
        return mark

    def close(self) -> None:
        try:
            self.process.stdin.close()
        except OSError:
            pass
        err = self.process.stderr.read() if self.process.stderr else b""
        self.process.wait()
        self.blobs.close()
        if self.process.returncode != 0:
            raise ExportError(
                f"git fast-import failed ({self.process.returncode}): "
                f"{err.decode('utf-8', 'replace')}"
            )


def expected_files(
    paths: split_paths.PathList, ref: str, groups: set[str]
) -> dict[str, tuple[str, str]]:
    raw = git(REPO, "ls-tree", "-r", "-z", ref)
    files: dict[str, tuple[str, str]] = {}
    for entry in raw.split(b"\0"):
        if not entry:
            continue
        meta, _, path = entry.partition(b"\t")
        mode, kind, sha = meta.decode().split()
        decoded = path.decode("utf-8", "surrogateescape")
        if kind != "blob":
            continue
        if owner_of(paths, decoded) in groups:
            files[decoded] = (mode, sha)
    return files


def export(
    repo_id: str,
    out: Path,
    ref: str = REF,
    paths: split_paths.PathList | None = None,
) -> dict:
    """Writes the ``source`` branch of ``out``; returns a summary of what it holds."""
    if repo_id not in REPOS:
        raise ExportError(f"unknown repository {repo_id!r}; choose from {', '.join(REPOS)}")
    paths = paths or split_paths.load()
    groups = set(REPOS[repo_id])
    commits, changes = load_data(ref)

    out = out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if (out / ".git").exists():
        raise ExportError(f"{out} already holds a git repository")
    git(out, "init", "--quiet")

    marks: dict[str, int] = {}  # original commit -> its mark in the export
    parents: dict[str, tuple[str, ...]] = {c.sha: c.parents for c in commits}
    included = 0
    stream = Stream(out)
    try:
        for commit in commits:
            kept = [
                change for change in changes[commit.sha] if owner_of(paths, change.path) in groups
            ]
            if not kept:
                continue  # no file of ours changed; its children map to the nearest ancestor

            def nearest(sha: str) -> int | None:
                seen = set()
                while sha and sha not in seen:
                    seen.add(sha)
                    if sha in marks:
                        return marks[sha]
                    parent_list = parents.get(sha, ())
                    sha = parent_list[0] if parent_list else ""
                return None

            mapped_parents: list[int] = []
            for parent in commit.parents:
                mark = nearest(parent)
                if mark is not None and mark not in mapped_parents:
                    mapped_parents.append(mark)
            base = nearest(commit.parents[0]) if commit.parents else None
            if base is None and mapped_parents:
                # The first parent has none of our files yet, so the kept changes are the whole
                # snapshot; the other parents' files would have to be removed again. Do not hang
                # this commit on them.
                mapped_parents = []

            # Blob definitions are top-level commands: write them before the commit block.
            files: list[tuple[Change, bytes, int | None]] = []
            for change in kept:
                path = _quote_path(change.path)
                if change.status == "D":
                    files.append((change, path, None))
                else:
                    if change.mode == "160000":
                        raise ExportError(f"{change.path} is a submodule; not handled")
                    files.append((change, path, stream.blob_mark(change.sha)))

            mark = stream.mark()
            marks[commit.sha] = mark
            included += 1

            stream.line("commit refs/heads/source")
            stream.line(f"mark :{mark}")
            stream.line(
                f"author {commit.author} <{commit.author_email}> {commit.author_ts} "
                f"{commit.author_tz}"
            )
            stream.line(
                f"committer {commit.committer} <{commit.committer_email}> "
                f"{commit.committer_ts} {commit.committer_tz}"
            )
            message = commit.message
            stream.line(f"data {len(message)}")
            stream.write(message)
            if not message.endswith(b"\n"):
                stream.write(b"\n")
            if base is not None:
                stream.line(f"from :{base}")
            for parent_mark in mapped_parents:
                if parent_mark != base:
                    stream.line(f"merge :{parent_mark}")

            for change, path, blob in files:
                if change.status == "D":
                    stream.write(b"D " + path + b"\n")
                else:
                    stream.write(f"M {change.mode} :{blob} ".encode() + path + b"\n")
            stream.write(b"\n")  # terminates the commit block
    finally:
        stream.close()

    expected = expected_files(paths, ref, groups)
    actual = tip_tree(out, "refs/heads/source")
    if actual != expected:
        extra = sorted(set(actual) - set(expected))
        missing = sorted(set(expected) - set(actual))
        wrong = sorted(
            path for path in set(actual) & set(expected) if actual[path] != expected[path]
        )
        raise ExportError(
            f"{repo_id}: exported tree differs from paths.json: {len(extra)} extra, "
            f"{len(missing)} missing, {len(wrong)} with other mode or content; "
            f"extra={extra[:5]} missing={missing[:5]} wrong={wrong[:5]}"
        )
    count = int(git(out, "rev-list", "--count", "refs/heads/source").decode().strip())
    return {"repo": repo_id, "files": len(actual), "commits": count, "included": included}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", required=True, choices=sorted(REPOS))
    parser.add_argument("--out", required=True, type=Path, help="new scratch repository")
    parser.add_argument("--ref", default=REF, help="commit or branch to export (default HEAD)")
    args = parser.parse_args(argv)

    summary = export(args.repo, args.out, args.ref)
    print(
        f"{summary['repo']}: {summary['files']} files, {summary['commits']} commits "
        f"({summary['included']} of the history), branch source in {args.out}"
    )
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ExportError, GitError, split_paths.UnknownFile) as error:
        print(f"export: {error}")
        sys.exit(1)
