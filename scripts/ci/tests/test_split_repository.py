# SPDX-License-Identifier: AGPL-3.0-only
"""Tests of the repositories of the suite: their branches, and a program built from pinned commits.

python -m pytest -q scripts/ci/tests

A made-up saengine and folders that git takes for GitHub; the tools are the real ones.
"""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
SPLIT = REPO / "scripts" / "split"
OWN = REPO / "programs" / "repositories"


def load(name: str, file: Path):
    spec = importlib.util.spec_from_file_location(name, file)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


tool = load("split_repository", SPLIT / "repository.py")
exporter = sys.modules["export"]
fetch_pins = load("fetch_pins", OWN / "fetch_pins.py")

GROUPS = ("core", "shell", "soil")
PATHS = {
    "programs": {"soil": ["core", "shell", "soil"]},
    "paths": {
        "core": ["lib/", "LICENSE"],
        "shell": ["scripts/"],
        "soil": ["programs/soil/", "lib/soil.py"],
        "saengine": ["programs/", "docs/"],
    },
}
PROGRAM = {"id": "soil", "version": "0.1.0", "python": {"project": "pyproject.toml"}}
START = {
    "LICENSE": "licence\n",
    "lib/a.py": "a\n",
    "lib/soil.py": "soil\n",
    "docs/plan.md": "plan\n",
    "programs/soil/program.json": json.dumps(PROGRAM),
    "programs/soil/pyproject.toml": "soil only\n",
    "scripts/split/paths.json": json.dumps(PATHS),
    "scripts/split/assemble.py": (SPLIT / "assemble.py").read_text(encoding="utf-8"),
    "scripts/split/split_paths.py": (SPLIT / "split_paths.py").read_text(encoding="utf-8"),
    "programs/repositories/fetch_pins.py": (OWN / "fetch_pins.py").read_text(encoding="utf-8"),
    **{f"programs/repositories/{group}/README.md": f"about {group}\n" for group in GROUPS},
}


def git(folder: Path, *args: str) -> str:
    command = ["git", "-C", str(folder), "-c", "core.autocrlf=false", *args]
    return subprocess.run(command, capture_output=True, check=True, encoding="utf-8").stdout.strip()


def commit(folder: Path, files: dict[str, str]) -> str:
    for name, content in files.items():
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
    git(folder, "add", "--all")
    git(folder, "commit", "--quiet", "-m", "change")
    return git(folder, "rev-parse", "HEAD")


def names(folder: Path, ref: str) -> set[str]:
    return set(git(folder, "ls-tree", "-r", "--name-only", ref).splitlines())


class Suite:
    """saengine and the published repositories."""

    def __init__(self, folder: Path) -> None:
        self.folder, self.saengine, self.made = folder, folder / "saengine", 0
        self.saengine.mkdir()
        git(self.saengine, "init", "--quiet", "--initial-branch=main")
        commit(self.saengine, START)
        for group in GROUPS:
            first = folder / f"first-{group}"
            first.mkdir()
            git(first, "init", "--quiet", "--initial-branch=main")
            commit(first, {"README.md": "template\n", "LICENSE": "their licence\n"})
            git(folder, "clone", "--quiet", "--bare", str(first), str(self.github(group)))
        git(folder, "init", "--quiet", "--bare", "github/saengine.git")

    def github(self, group: str) -> Path:
        return self.folder / "github" / f"saengine-{group}.git"

    def make(self, group: str, update_pins: bool = False) -> Path:
        self.made += 1
        out = self.folder / f"out{self.made}"
        paths = tool.split_paths.PathList(PATHS)
        git(self.saengine, "push", "--quiet", "../github/saengine.git", "main:beta")
        first = not git(self.github(group), "for-each-ref", "refs/heads/source")
        tool.make(group, out, repo=self.saengine, first=first, update_pins=update_pins, paths=paths)
        return out

    def publish(self, group: str, update_pins: bool = False) -> Path:
        out = self.make(group, update_pins)
        # Without force: git refuses what is not on top of the published branches.
        git(out, "push", "--quiet", str(self.github(group)), "source:source", "main:main")
        return out

    def checkout(self) -> Path:
        """A clone of the published Soil with its pins."""
        self.made += 1
        folder = self.folder / f"soil{self.made}"
        git(self.folder, "clone", "--quiet", str(self.github("soil")), str(folder))
        fetch_pins.fetch_all(folder)
        return folder


@pytest.fixture
def suite(tmp_path: Path, monkeypatch) -> Suite:
    (tmp_path / "github").mkdir()
    settings = {
        f"url.{(tmp_path / 'github').as_uri()}/.insteadOf": tool.SOURCE_URL.removesuffix(
            "saengine"
        ),
        "protocol.file.allow": "always",
        "user.name": "Test",
        "user.email": "test@example.invalid",
    }
    monkeypatch.setenv("GIT_CONFIG_COUNT", str(len(settings)))
    for n, (key, value) in enumerate(settings.items()):
        monkeypatch.setenv(f"GIT_CONFIG_KEY_{n}", key)
        monkeypatch.setenv(f"GIT_CONFIG_VALUE_{n}", value)
    suite = Suite(tmp_path)
    # The checks of the tool's own files look at the made-up saengine too.
    monkeypatch.setattr(exporter, "REPO", suite.saengine)
    return suite


def assemble(checkout: Path, out: Path) -> subprocess.CompletedProcess:
    """As the workflow runs it: with the tool of the pinned shell."""
    script = checkout / ".pins/shell/scripts/split/assemble.py"
    command = [sys.executable, str(script), "--program", "soil"]
    command += ["--checkout", str(checkout), "--out", str(out)]
    return subprocess.run(command, capture_output=True, check=False, encoding="utf-8")


def test_the_branches_go_on_top_of_the_published_ones(suite):
    before = git(suite.github("core"), "rev-parse", "main")
    out = suite.publish("core")
    assert names(out, "source") == {"LICENSE", "lib/a.py"}
    assert names(out, "main") == {"LICENSE", "lib/a.py", "README.md"}
    assert git(out, "show", "main:README.md") == "about core"
    assert git(out, "show", "main:LICENSE") == "licence"  # the exported one
    parents = git(out, "rev-parse", "main^1", "main^2").splitlines()
    assert parents == [before, git(out, "rev-parse", "source")]

    published = git(suite.github("core"), "rev-parse", "main")
    assert git(suite.make("core"), "rev-parse", "main") == published  # nothing new

    # A document of the repository alone is no merge; a file that left source leaves main.
    commit(suite.saengine, {"programs/repositories/core/README.md": "more\n"})
    out = suite.publish("core")
    assert git(out, "log", "-1", "--format=%P", "main") == published
    (suite.saengine / "lib/a.py").unlink()
    commit(suite.saengine, {"lib/b.py": "b\n"})
    out = suite.publish("core")
    assert names(out, "main") == {"LICENSE", "lib/b.py", "README.md"}


def test_what_only_the_published_main_has_stays(suite):
    clone = suite.folder / "clone"
    git(suite.folder, "clone", "--quiet", str(suite.github("shell")), str(clone))
    commit(clone, {"src/window.js": "the program's own\n"})
    git(clone, "push", "--quiet", "origin", "main")
    suite.publish("shell")
    assert "src/window.js" in names(suite.publish("shell"), "main")


def test_an_exported_file_edited_on_main_is_refused(suite):
    suite.publish("core")
    clone = suite.folder / "clone"
    git(suite.folder, "clone", "--quiet", str(suite.github("core")), str(clone))
    commit(clone, {"lib/a.py": "edited\n"})
    git(clone, "push", "--quiet", "origin", "main")
    with pytest.raises(tool.AssembleError, match=r"(?s)edited on main.*lib/a\.py"):
        suite.make("core")
    assert not git(suite.folder / f"out{suite.made}", "for-each-ref", "refs/heads/main")


def test_an_own_file_edited_on_main_is_not_put_back(suite):
    suite.publish("core")
    clone = suite.folder / "clone"
    git(suite.folder, "clone", "--quiet", str(suite.github("core")), str(clone))
    commit(clone, {"README.md": "a pull request on GitHub\n"})
    git(clone, "push", "--quiet", "origin", "main")
    commit(suite.saengine, {"lib/a.py": "a 2\n"})
    with pytest.raises(tool.AssembleError, match=r"(?s)would be put back.*\nREADME\.md$"):
        suite.make("core")
    assert not git(suite.folder / f"out{suite.made}", "for-each-ref", "refs/heads/main")
    # With the same edit in saengine it goes on, and later edits there arrive as before.
    page = "programs/repositories/core/README.md"
    commit(suite.saengine, {page: "a pull request on GitHub\n"})
    suite.publish("core")
    commit(suite.saengine, {page: "newer\n"})
    assert git(suite.publish("core"), "show", "main:README.md") == "newer"


def test_an_own_file_does_not_take_the_place_of_an_exported_one(suite):
    commit(suite.saengine, {"programs/repositories/core/lib/a.py": "another\n"})
    with pytest.raises(tool.AssembleError, match=r"the export has too: lib/a\.py"):
        suite.make("core")


def test_a_program_from_pins_is_the_one_from_saengine(suite, tmp_path):
    with pytest.raises(tool.AssembleError, match="push that repository first"):
        suite.make("soil")
    tips = {group: git(suite.publish(group), "rev-parse", "source") for group in ("core", "shell")}
    suite.publish("soil")
    checkout = suite.checkout()
    assert git(checkout, "status", "--porcelain") == ""  # .pins is ignored
    done = assemble(checkout, tmp_path / "pins")
    assert done.returncode == 0, done.stderr

    command = [sys.executable, "scripts/split/assemble.py", "--program", "soil", "--out"]
    subprocess.run([*command, str(tmp_path / "whole")], cwd=suite.saengine, check=True)
    git(tmp_path / "pins", "fetch", "--quiet", str(tmp_path / "whole"), "main")
    assert git(tmp_path / "pins", "diff", "--name-only", "FETCH_HEAD", "HEAD") == "split.json"

    split = json.loads((tmp_path / "pins/split.json").read_text(encoding="utf-8"))
    head = git(checkout, "rev-parse", "HEAD")
    url = f"{tool.SOURCE_URL}-soil"
    assert split["source"] == {"repository": url, "commit": head, "modified": False}
    assert split["commits"] == {**tips, "soil": head}
    assert split["repositories"]["core"] == f"{tool.SOURCE_URL}-core"


def test_pins_move_only_when_asked(suite):
    def pinned() -> str:
        lock = json.loads(git(suite.github("soil"), "show", "main:suite.lock.json"))
        assert lock["repositories"]["soil"]["commit"] == git(
            suite.github("soil"), "rev-parse", "source"
        )
        return lock["repositories"]["core"]["commit"]

    for group in GROUPS:
        suite.publish(group)
    first = pinned()
    commit(suite.saengine, {"lib/a.py": "a 2\n", "lib/soil.py": "soil 2\n"})
    second = git(suite.publish("core"), "rev-parse", "source")
    suite.publish("soil")
    assert pinned() == first != second
    suite.publish("soil", update_pins=True)
    assert pinned() == second


def test_a_checkout_with_edited_or_missing_files_is_refused(suite, tmp_path):
    for group in GROUPS:
        suite.publish(group)
    checkout = suite.checkout()
    commit(checkout, {"README.md": "a page of the repository\n"})
    assert assemble(checkout, tmp_path / "tree").returncode == 0
    commit(checkout, {"lib/soil.py": "edited here\n", "programs/soil/new.txt": "new\n"})
    done = assemble(checkout, tmp_path / "other")
    assert done.returncode == 1 and "edited in saengine" in done.stderr
    assert done.stderr.split()[-2:] == ["lib/soil.py", "programs/soil/new.txt"]
    git(checkout, "reset", "--quiet", "--hard", "HEAD~1")
    # The shell whose scripts run here is another one than the lock names.
    shell = checkout / ".pins/shell"
    pinned = git(shell, "rev-parse", "HEAD")
    git(shell, "commit", "--quiet", "--allow-empty", "-m", "another")
    done = assemble(checkout, tmp_path / "other")
    assert done.returncode == 1 and f"is at {git(shell, 'rev-parse', 'HEAD')}" in done.stderr
    assert "run scripts/fetch_pins.py" in done.stderr
    git(shell, "checkout", "--quiet", "--detach", pinned)
    # Another commit than the one that was fetched.
    lock = json.loads((checkout / "suite.lock.json").read_text(encoding="utf-8"))
    lock["repositories"]["core"]["commit"] = "0" * 40
    commit(checkout, {"suite.lock.json": json.dumps(lock)})
    done = assemble(checkout, tmp_path / "other")
    assert done.returncode == 1 and "run scripts/fetch_pins.py" in done.stderr


def test_a_pin_is_a_full_commit_that_the_repository_has(suite, tmp_path):
    source = git(suite.publish("core"), "rev-parse", "source")
    url, folder = f"{tool.SOURCE_URL}-core", tmp_path / "pin"
    for commit_id in (source[:10], "source", "--upload-pack=x"):
        with pytest.raises(fetch_pins.PinError, match="not a full commit id"):
            fetch_pins.fetch(folder, url, commit_id)
    with pytest.raises(fetch_pins.PinError, match="https"):
        fetch_pins.fetch(folder, str(suite.github("core")), source)
    with pytest.raises(fetch_pins.PinError, match="fetch failed"):
        fetch_pins.fetch(folder, url, "0" * 39 + "1")
    assert fetch_pins.fetch(folder, url, source)
    assert not fetch_pins.fetch(folder, url, source)
    assert git(folder, "rev-parse", "HEAD") == source
    shutil.copy(SPLIT / "split_paths.py", folder / "LICENSE")
    with pytest.raises(fetch_pins.PinError, match="were edited"):
        fetch_pins.fetch(folder, url, source)


@pytest.mark.parametrize("group", ["core", "shell", "soil", "hub"])
def test_the_own_files_of_the_real_repositories(group):
    """None is in the place of an exported file, and the workflows are sound."""
    paths = tool.split_paths.load()
    for file in (f for f in (OWN / group).rglob("*") if f.is_file()):
        name = file.relative_to(OWN / group).as_posix()
        try:
            assert paths.owner(name) != group, name
        except tool.split_paths.UnknownFile:
            pass
    pytest.importorskip("yaml")
    checks = load("check_workflows", REPO / "scripts" / "ci" / "check_workflows.py")
    for file in (OWN / group / ".github" / "workflows").glob("*.yml"):
        problems = checks.check_workflow(file, REPO)
        # The only script that a repository has under another name than saengine.
        assert [p for p in problems if "scripts/fetch_pins.py" not in p] == []
