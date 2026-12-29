# SPDX-License-Identifier: AGPL-3.0-only
"""Puts the source tree of one program of the suite together (docs/app-split-plan.md).

    python scripts/split/assemble.py --program soil --out <folder>                # from HEAD
    python scripts/split/assemble.py --program soil --out <folder> --commit <ref>
    python scripts/split/assemble.py --program soil --out <folder> --worktree     # local use
    python .pins/shell/scripts/split/assemble.py --program soil --out <folder> --checkout .

The tree has today's folder layout with the files of the other programs missing: the shared core,
the shared interface (for a program with screens) and the program's own files, as paths.json lists
them. Over these go the files of ``programs/<id>``:

- ``program.json``: its ``product`` keys over workbench/product.json; the file itself to the root,
  where the build scripts look for it;
- ``saengine.programs.common.ts`` and ``.desktop.ts``: the program's screens, over the full lists;
- ``pyproject.toml``: the program's Python packages, as python/pyproject.toml;
- ``icons``: over the files of the same place in workbench.

Lists that name files of other programs (the feature index, the import baselines, the viewer
packages in package.json) keep only what the tree has. ``split.json`` at the root says which commits
the tree was made from. The result is committed in a git repository of its own in the folder, since
the build ships only files that git tracks. The same commit always gives the same tree and commit.

The last form runs in the program's own repository and needs no saengine: the shared files come from
the commits that its suite.lock.json names, fetched into .pins by scripts/fetch_pins.py, and the
program's own from the commit that is checked out. It gives the same files, except split.json. A
file that was edited there instead of in saengine is refused.

The source checkout is only read. A folder that is not empty is refused, unless an earlier run made
it for the same program and nothing in it was edited or committed since; then only what differs is
written, and what git ignores there (installed packages, build output) stays.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
from dataclasses import dataclass, replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import split_paths

REPO = Path(__file__).resolve().parents[2]
SOURCE_URL = "https://github.com/Prince-Khan-workspace/saengine"
#: Inside the tree's .git, so it is never copied along with the files.
MARKER = "saengine-assembled.json"
BRANCH = "main"
#: The committer of a tree. A commit there by anyone else is work that a new run must not drop.
EMAIL = "assemble@saengine.invalid"
#: What a caller that is itself run by git (a hook) hands on: it would name another repository.
GIT_PLACES = {
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_DIR",
    "GIT_INDEX_FILE",
    "GIT_NAMESPACE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_PREFIX",
    "GIT_WORK_TREE",
}

PATHS = "scripts/split/paths.json"
INDEX = "python/src/saengine/features/index.json"
PY_BASELINE = "scripts/ci/import-baseline.json"
TS_BASELINE = "scripts/ci/ts-import-baseline.json"
PRODUCT = "workbench/product.json"
PACKAGE = "workbench/package.json"
PACKAGE_LOCK = "workbench/package-lock.json"
VIEWERS = "packages/"
SCREENS = "workbench/src/vs/workbench/"
#: In a program's own repository: the commits it is built from, and the folder they are fetched to.
LOCK = "suite.lock.json"
PINS = ".pins"
SCREEN_LISTS = ("saengine.programs.common.ts", "saengine.programs.desktop.ts")


class AssembleError(Exception):
    """Something the caller must put right; its text says what."""


@dataclass(frozen=True)
class Entry:
    data: bytes
    executable: bool = False


Files = dict[str, Entry]


def git(folder: Path, *args: str, env: dict | None = None, data: bytes | None = None) -> bytes:
    inherited = {k: v for k, v in os.environ.items() if k not in GIT_PLACES}
    run = subprocess.run(
        ["git", "-C", str(folder), *args],
        input=data,
        capture_output=True,
        check=False,
        env={**inherited, **(env or {})},
    )
    if run.returncode:
        message = run.stderr.decode("utf-8", "replace").strip()
        raise AssembleError(f"git {args[0]} failed in {folder}: {message}")
    return run.stdout


# ---- reading the source ------------------------------------------------------------------------


@dataclass(frozen=True)
class Source:
    """A commit of the source repository, with its uncommitted changes when ``modified``."""

    repo: Path
    commit: str
    time: str
    tree: str
    modified: bool
    #: Where git finds the objects of an uncommitted tree.
    env: dict
    url: str = SOURCE_URL

    def entries(self) -> dict[str, tuple[str, str]]:
        """Path -> (mode, object id) of every file."""
        listing = git(self.repo, "ls-tree", "-r", "-z", self.tree, env=self.env)
        found = {}
        for line in listing.decode("utf-8").split("\0")[:-1]:
            info, path = line.split("\t", 1)
            mode, kind, oid = info.split()
            if kind != "blob" or mode == "120000":
                raise AssembleError(f"{path} is a link or a submodule, which a tree cannot hold.")
            found[path] = (mode, oid)
        return found

    def read(self, wanted: dict[str, tuple[str, str]]) -> Files:
        """The content as git stores it, so it does not depend on this computer's line endings."""
        ask = "".join(f"{oid}\n" for _, oid in wanted.values()).encode()
        out = git(self.repo, "cat-file", "--batch", env=self.env, data=ask)
        files, at = {}, 0
        for path, (mode, oid) in wanted.items():
            end = out.index(b"\n", at)
            name, kind, size = out[at:end].decode().split()
            if name != oid or kind != "blob":
                raise AssembleError(f"git gave {name} ({kind}) for {path}.")
            start = end + 1
            files[path] = Entry(out[start : start + int(size)], mode == "100755")
            at = start + int(size) + 1
        return files

    def chosen(self, program: str) -> dict[str, tuple[str, str]]:
        """The files of the program's tree, as entries() gives them."""
        everything = self.entries()
        paths = self._paths(everything)
        if program not in paths.programs:
            raise AssembleError(f"{PATHS} has no program {program}: {', '.join(paths.programs)}.")
        try:
            return {path: everything[path] for path in paths.files(program, everything)}
        except split_paths.UnknownFile as error:
            raise AssembleError(str(error)) from None

    def origin(self, program: str) -> dict:
        """What split.json says about where the files come from."""
        source = {"repository": self.url, "commit": self.commit, "modified": self.modified}
        groups = self._paths(self.entries()).programs[program]
        return {"source": source, "commits": {group: self.commit for group in groups}}

    def _paths(self, everything: dict[str, tuple[str, str]]) -> split_paths.PathList:
        if PATHS not in everything:
            raise AssembleError(f"{self.commit} has no {PATHS}.")
        [listing] = self.read({PATHS: everything[PATHS]}).values()
        return split_paths.PathList(json.loads(listing.data))


@dataclass(frozen=True)
class Suite:
    """The commit checked out in a program's own repository, with the ones its lock file names."""

    own: Source
    #: Every repository of the lock file, the program's own included.
    repositories: dict[str, Source]
    #: The files each of those in the tree brings.
    parts: dict[str, dict[str, tuple[str, str]]]

    commit = property(lambda self: self.own.commit)
    time = property(lambda self: self.own.time)
    modified = property(lambda self: self.own.modified)
    url = property(lambda self: self.own.url)

    def chosen(self, _program: str) -> dict[str, tuple[str, str]]:
        found: dict[str, tuple[str, str]] = {}
        for name, entries in self.parts.items():
            if twice := found.keys() & entries.keys():
                raise AssembleError(f"{min(twice)} is in {name} and in another repository.")
            found |= entries
        return found

    def read(self, wanted: dict[str, tuple[str, str]]) -> Files:
        files: Files = {}
        for name, entries in self.parts.items():
            files |= self.repositories[name].read({p: e for p, e in wanted.items() if p in entries})
        return files

    def origin(self, _program: str) -> dict:
        source = {"repository": self.url, "commit": self.commit, "modified": self.modified}
        return {
            "source": source,
            "commits": {name: r.commit for name, r in self.repositories.items()},
            "repositories": {name: r.url for name, r in self.repositories.items()},
        }


def open_source(repo: Path, ref: str, worktree: bool, scratch: Path) -> Source:
    commit = git(repo, "rev-parse", "--verify", f"{ref}^{{commit}}").decode().strip()
    time = git(repo, "show", "-s", "--format=%cI", commit).decode().strip()
    committed = git(repo, "rev-parse", f"{commit}^{{tree}}").decode().strip()
    if not worktree:
        return Source(repo, commit, time, committed, False, {})
    # A tree of the files as they are now: tracked and new, but none that git ignores. Its index and
    # its new objects go to the scratch folder, so the checkout and its repository stay untouched.
    folder = Path(git(repo, "rev-parse", "--absolute-git-dir").decode().strip())
    common = git(repo, "rev-parse", "--path-format=absolute", "--git-common-dir").decode().strip()
    index, objects = scratch / "index", scratch / "objects"
    shutil.copyfile(folder / "index", index)
    objects.mkdir()
    env = {
        "GIT_INDEX_FILE": str(index),
        "GIT_OBJECT_DIRECTORY": str(objects),
        "GIT_ALTERNATE_OBJECT_DIRECTORIES": str(Path(common) / "objects"),
    }
    git(repo, "add", "--all", "--", ":/", env=env)
    tree = git(repo, "write-tree", env=env).decode().strip()
    return Source(repo, commit, time, tree, tree != committed, env)


def open_suite(checkout: Path, program: str, scratch: Path) -> Suite:
    own = open_source(checkout, "HEAD", False, scratch)
    here = own.entries()
    if LOCK not in here:
        raise AssembleError(f"{checkout} has no {LOCK} in its commit {own.commit}.")
    lock = json.loads(own.read({LOCK: here[LOCK]})[LOCK].data)
    if lock["program"] != program:
        raise AssembleError(f"{checkout} is the repository of {lock['program']}, not of {program}.")
    # The list beside this file, which is the pinned shell's.
    paths = split_paths.load()
    pins = lock["repositories"]
    if missing := set(paths.programs[program]) - pins.keys():
        raise AssembleError(f"{LOCK} does not name {', '.join(sorted(missing))}.")

    repositories = {}
    for name, pin in pins.items():
        folder = checkout if name == program else checkout / PINS / name
        try:
            if not (folder / ".git").exists():  # git would take the repository around it
                raise AssembleError(f"{folder} is no repository.")
            repositories[name] = open_source(folder, pin["commit"], False, scratch)
            # This script and the build scripts are run from there.
            if name != program and (
                (head := git(folder, "rev-parse", "HEAD").decode().strip()) != pin["commit"]
            ):
                raise AssembleError(f"{folder} is at {head}.")
        except AssembleError as error:
            how = (
                "fetch the whole history of this repository"
                if name == program
                else "run scripts/fetch_pins.py"
            )
            raise AssembleError(f"{name} {pin['commit']} is not here: {how}.\n{error}") from None
        repositories[name] = replace(repositories[name], url=pin["repository"])

    # The lock names the export that this checkout has, so that an edit made here shows.
    exported = repositories[program].entries()
    edited = {path for path, entry in exported.items() if here.get(path) != entry}
    for path in here.keys() - exported.keys():
        with contextlib.suppress(split_paths.UnknownFile):
            if paths.owner(path) == program:
                edited.add(path)
    if edited:
        raise AssembleError(
            "These files are edited in saengine and come here with an export. Make the change "
            "there and undo it here:\n" + "\n".join(sorted(edited))
        )
    own = replace(own, url=pins[program]["repository"])
    repositories[program] = own
    parts = {name: repositories[name].entries() for name in paths.programs[program]}
    return Suite(own, repositories, parts | {program: exported})


# ---- the program's own files over the shared ones ------------------------------------------------


def to_json(value: object, indent: int | str | None = "\t") -> bytes:
    return (json.dumps(value, indent=indent, ensure_ascii=False) + "\n").encode("utf-8")


def from_json(files: Files, path: str) -> object:
    return json.loads(files[path].data.decode("utf-8"))


def filter_lists(files: Files) -> None:
    """Drops from the shared lists what names a file that is not in the tree."""

    def module(name: str) -> bool:
        base = "python/src/saengine" + "".join(f"/{part}" for part in name.split(".") if part)
        return f"{base}.py" in files or f"{base}/__init__.py" in files

    if INDEX in files:
        index = from_json(files, INDEX)
        kept = {i: m for i, m in index.items() if module(m.removeprefix("saengine."))}
        files[INDEX] = Entry(to_json(kept, 1))
    for path, present in (
        (PY_BASELINE, module),
        (TS_BASELINE, lambda name: f"workbench/src/vs/{name}" in files),
    ):
        if path in files:
            edges = [e for e in from_json(files, path) if all(map(present, e.split(" -> ")))]
            files[path] = Entry(to_json(edges, 1))


def drop_viewers(files: Files, viewers: list[str]) -> None:
    """Leaves out the viewer packages the program does not use, also as npm dependencies."""
    present = {path.split("/")[1] for path in files if path.startswith(VIEWERS)}
    if missing := set(viewers) - present:
        raise AssembleError(f"No such viewer: {', '.join(sorted(missing))}.")
    for path in [p for p in files if p.startswith(VIEWERS) and p.split("/")[1] not in viewers]:
        del files[path]

    def keep(name: str) -> bool:
        return not name.startswith("@saengine/") or name.split("/")[1] in viewers

    def dependencies(package: dict) -> None:
        for kind in ("dependencies", "devDependencies", "optionalDependencies"):
            if kind in package:
                package[kind] = {n: v for n, v in package[kind].items() if keep(n)}

    if PACKAGE in files:
        package = from_json(files, PACKAGE)
        dependencies(package)
        files[PACKAGE] = Entry(to_json(package, 2))
    if PACKAGE_LOCK in files:
        lock = from_json(files, PACKAGE_LOCK)
        dependencies(lock["packages"][""])
        gone = [
            place
            for place in lock["packages"]
            if place.startswith("../packages/")
            and place.split("/")[2] not in viewers
            or place.startswith("node_modules/@saengine/")
            and not keep(place.removeprefix("node_modules/"))
        ]
        for place in gone:
            del lock["packages"][place]
        files[PACKAGE_LOCK] = Entry(to_json(lock, 2))


def lay_program(files: Files, own: Files, definition: dict) -> None:
    """Puts the files of ``programs/<id>`` (``own``, by their name in it) in their places."""
    program = definition["id"]
    files["program.json"] = own["program.json"]
    project = definition["python"]["project"]
    if project not in own:
        raise AssembleError(f"programs/{program}/{project} is missing.")
    files["python/pyproject.toml"] = own[project]
    if PRODUCT not in files:
        return  # no screens: the Hub, which only takes the engine from here
    product = from_json(files, PRODUCT)
    overlay = definition.get("product") or {}
    if (overlay.get("saengineProgram") or {}).get("id") != program:
        raise AssembleError(f"product.saengineProgram.id of programs/{program} is not {program}.")
    files[PRODUCT] = Entry(
        to_json({**product, **overlay, "saengineVersion": definition["version"]})
    )
    # The screens show npm's version of the workbench as the program's (About, the project store).
    for path in (p for p in (PACKAGE, PACKAGE_LOCK) if p in files):
        package = from_json(files, path)
        for place in (package, package.get("packages", {}).get("")):
            if place and "version" in place:
                place["version"] = definition["version"]
        files[path] = Entry(to_json(package, 2))
    for name in SCREEN_LISTS:
        if name not in own:
            raise AssembleError(f"programs/{program}/{name} is missing.")
        files[SCREENS + name] = own[name]
    for name, entry in own.items():
        if name.startswith("icons/"):
            place = "workbench/" + name.removeprefix("icons/")
            if place not in files:
                raise AssembleError(f"programs/{program}/{name} replaces no file: {place}.")
            files[place] = Entry(entry.data, files[place].executable)


def build(source: Source | Suite, program: str) -> Files:
    """Every file of the program's tree."""
    chosen = source.chosen(program)
    folder = f"programs/{program}/"
    if f"{folder}program.json" not in chosen:
        raise AssembleError(f"{folder}program.json is missing.")
    files = source.read(chosen)
    laid = {p.removeprefix(folder): e for p, e in files.items() if p.startswith(folder)}
    definition = json.loads(laid["program.json"].data)
    if definition["id"] != program:
        raise AssembleError(f"{folder}program.json is for {definition['id']}.")
    lay_program(files, laid, definition)
    drop_viewers(files, definition.get("viewers", []))
    filter_lists(files)
    files["split.json"] = Entry(
        to_json(
            {
                "program": program,
                "version": definition["version"],
                **source.origin(program),
            }
        )
    )
    return files


# ---- writing the tree ----------------------------------------------------------------------------


def is_link(path: Path) -> bool:
    """A symbolic link or, on Windows, a junction."""
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


class Tree:
    """The output folder. No file is written or deleted through a link in it."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self._real: set[Path] = {root}

    def place(self, path: str) -> Path:
        target = self.root.joinpath(*path.split("/"))
        folder, new = target.parent, []
        while folder not in self._real:
            new.append(folder)
            folder = folder.parent
        for folder in reversed(new):
            if is_link(folder):
                raise AssembleError(f"{folder} is a link; {path} would change outside {self.root}.")
            self._real.add(folder)
        return target

    def write(self, path: str, data: bytes) -> bool:
        target = self.place(path)
        if is_link(target):
            raise AssembleError(f"{target} is a link.")
        if target.is_file() and target.stat().st_size == len(data) and target.read_bytes() == data:
            return False
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return True

    def delete(self, path: str) -> None:
        target = self.place(path)
        target.unlink(missing_ok=True)
        folder = target.parent
        while folder != self.root and folder.is_dir() and not any(folder.iterdir()):
            folder.rmdir()
            self._real.discard(folder)
            folder = folder.parent


def refuse_commits(out: Path) -> None:
    """The tool replaces the only commit of a tree: refuses when others were made there."""
    branch = git(out, "branch", "--show-current").decode().strip()
    if branch != BRANCH:
        raise AssembleError(f"{out} is on {branch or 'no branch'}: switch it to {BRANCH} first.")
    if not git(out, "for-each-ref", f"refs/heads/{BRANCH}"):
        return  # an earlier run stopped before its commit
    log = git(out, "log", "--no-show-signature", "--format=%ce%x09%h %s", BRANCH, "--")
    made = [line.split("\t", 1) for line in log.decode("utf-8", "replace").splitlines()]
    if theirs := "\n".join(commit for email, commit in made if email != EMAIL):
        raise AssembleError(f"Work was committed in {out} since; move it first:\n{theirs}")


def prepare(out: Path, source: Path, program: str) -> set[str]:
    """Makes sure ``out`` may be written; the files an earlier run left there."""
    real = out.resolve()  # a folder above it may be a link into the checkout
    if real == source or source in real.parents or real in source.parents:
        raise AssembleError(f"{out} is in the source checkout: choose a folder outside it.")
    if is_link(out):
        raise AssembleError(f"{out} is a link.")
    marker = out / ".git" / MARKER
    if out.exists() and (not out.is_dir() or any(out.iterdir())):
        if not marker.is_file():
            raise AssembleError(f"{out} is not empty and was not made by this tool.")
        earlier = json.loads(marker.read_text(encoding="utf-8"))
        if earlier["program"] != program:
            raise AssembleError(f"{out} is the tree of {earlier['program']}, not of {program}.")
        refuse_commits(out)
        if earlier["complete"]:
            edited = git(out, "status", "--porcelain", "--untracked-files=normal").decode()
            if edited.strip():
                raise AssembleError(f"Files in {out} were edited since; move them first:\n{edited}")
        return set(git(out, "ls-files", "-z").decode("utf-8").split("\0")) - {""}
    out.mkdir(parents=True, exist_ok=True)
    git(out, "init", "--quiet", f"--initial-branch={BRANCH}")
    # The files are written as they are stored, on every computer.
    for key, value in (("core.autocrlf", "false"), ("core.longpaths", "true"), ("gc.auto", "0")):
        git(out, "config", key, value)
    return set()


def mark(out: Path, program: str, complete: bool) -> None:
    text = json.dumps({"program": program, "complete": complete})
    (out / ".git" / MARKER).write_text(text + "\n", encoding="utf-8")


def commit(out: Path, files: Files, source: Source | Suite, message: str) -> str:
    """Commits exactly ``files``; ignored files that git tracks in the source are tracked here."""
    git(out, "read-tree", "--empty")
    names = "\0".join(files).encode("utf-8")
    git(out, "add", "--force", "--pathspec-from-file=-", "--pathspec-file-nul", data=names,
        env={"GIT_LITERAL_PATHSPECS": "1"})  # fmt: skip
    if programs := [path for path, entry in files.items() if entry.executable]:
        git(out, "update-index", "--chmod=+x", "-z", "--stdin", data="\0".join(programs).encode())
    who = {"NAME": "SAEngine assemble", "EMAIL": EMAIL, "DATE": source.time}
    env = {f"GIT_{role}_{key}": v for role in ("AUTHOR", "COMMITTER") for key, v in who.items()}
    tree = git(out, "write-tree").decode().strip()
    made = git(out, "commit-tree", tree, "-m", message, env=env).decode().strip()
    git(out, "update-ref", f"refs/heads/{BRANCH}", made)
    return made


def assemble(program: str, out: Path, *, repo: Path = REPO, ref: str = "HEAD",
             worktree: bool = False, checkout: Path | None = None) -> str:  # fmt: skip
    """Makes the tree of ``program`` in ``out``; the id of the commit it made there."""
    out, repo = Path(os.path.abspath(out)), (checkout or repo).resolve()
    with tempfile.TemporaryDirectory(prefix="saengine-assemble-") as scratch:
        if checkout:
            source = open_suite(repo, program, Path(scratch))
        else:
            source = open_source(repo, ref, worktree, Path(scratch))
        files = build(source, program)
        before = prepare(out, repo, program)
        mark(out, program, False)
        tree = Tree(out)
        for path in sorted(before - files.keys()):
            tree.delete(path)
        changed = sum(tree.write(path, entry.data) for path, entry in files.items())
        if os.name != "nt":
            for path, entry in files.items():
                (out / path).chmod(0o755 if entry.executable else 0o644)
        state = f"{source.commit}{' with uncommitted changes' if source.modified else ''}"
        made = commit(out, files, source, f"{program}: assembled from {source.url} {state}")
        mark(out, program, True)
    print(f"{len(files)} files of {program} from {state}, {changed} written: {out} ({made})")
    return made


def arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--program", required=True, help="the folder name below programs/")
    parser.add_argument("--out", required=True, type=Path, help="a new folder for the tree")
    which = parser.add_mutually_exclusive_group()
    which.add_argument("--commit", default="HEAD", help="the source commit (default: HEAD)")
    which.add_argument(
        "--worktree",
        action="store_true",
        help="take the files as they are now, with uncommitted changes and new files",
    )
    which.add_argument(
        "--checkout",
        type=Path,
        help="the program's own repository, with the pins of its lock file fetched",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = arguments(argv)
    try:
        assemble(
            args.program,
            args.out,
            ref=args.commit,
            worktree=args.worktree,
            checkout=args.checkout,
        )
    except AssembleError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
