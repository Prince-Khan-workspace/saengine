# SPDX-License-Identifier: AGPL-3.0-only
"""Tests of the tool that makes one program's source tree (scripts/split/assemble.py).

python -m pytest -q scripts/ci/tests
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "split" / "assemble.py"
spec = importlib.util.spec_from_file_location("assemble", SCRIPT)
tool = importlib.util.module_from_spec(spec)
sys.modules["assemble"] = tool  # dataclasses look their module up
spec.loader.exec_module(tool)

SCREENS = "workbench/src/vs/workbench/"
PATHS = {
    "programs": {"soil": ["core", "shell", "soil"], "hub": ["core", "hub"]},
    "paths": {
        "core": [".gitignore", "python/", "scripts/"],
        "shell": ["workbench/", "packages/"],
        "soil": ["programs/soil/", "python/src/saengine/soil.py", SCREENS + "soil.ts"],
        "hub": ["programs/hub/"],
        "saengine": ["programs/", "python/src/saengine/fem.py", SCREENS + "fem.ts"],
    },
}
PROGRAM = {
    "id": "soil",
    "name": "Soil",
    "version": "0.1.0",
    "product": {"nameShort": "Soil", "saengineProgram": {"id": "soil"}},
    "python": {"project": "pyproject.toml", "modules": []},
    "viewers": ["kept"],
    "extensions": [],
}
HUB = {**PROGRAM, "id": "hub", "name": "Hub", "product": {}, "viewers": []}
PACKAGE = {
    "name": "workbench",
    "version": "9.9.9",
    "dependencies": {"@saengine/kept": "file:..", "@saengine/gone": "file:..", "other": "1.0.0"},
}
FILES = {
    ".gitignore": "ignored.txt\n",
    "scripts/split/paths.json": PATHS,
    "scripts/ci/import-baseline.json": ["soil -> fem", "core -> soil"],
    "scripts/ci/ts-import-baseline.json": ["workbench/soil.ts -> workbench/fem.ts"],
    "python/pyproject.toml": "all\n",
    "python/src/saengine/core.py": "core\n",
    "python/src/saengine/soil.py": "soil\n",
    "python/src/saengine/fem.py": "fem\n",
    "python/src/saengine/features/index.json": {"a": "saengine.soil", "b": "saengine.fem"},
    "packages/kept/a.js": "a\n",
    "packages/gone/b.js": "b\n",
    "workbench/product.json": {"nameShort": "SAEngine", "licenseName": "AGPL"},
    "workbench/package.json": PACKAGE,
    "workbench/package-lock.json": {
        "name": "workbench",
        "version": "9.9.9",
        "packages": {
            "": PACKAGE,
            "../packages/kept": {},
            "../packages/gone": {},
            "node_modules/@saengine/gone": {},
            "node_modules/other": {"version": "1.0.0"},
        },
    },
    "workbench/resources/code.ico": "single\n",
    SCREENS + "soil.ts": "soil\n",
    SCREENS + "fem.ts": "fem\n",
    SCREENS + "saengine.programs.common.ts": "all screens\n",
    SCREENS + "saengine.programs.desktop.ts": "all desktop\n",
    "programs/soil/program.json": PROGRAM,
    "programs/soil/pyproject.toml": "soil only\n",
    "programs/soil/saengine.programs.common.ts": "soil screens\n",
    "programs/soil/saengine.programs.desktop.ts": "soil desktop\n",
    "programs/soil/icons/resources/code.ico": "soil icon\n",
    "programs/hub/program.json": HUB,
    "programs/hub/pyproject.toml": "hub only\n",
}


def git(folder: Path, *args: str) -> str:
    who = ["-c", "user.name=Test", "-c", "user.email=test@example.invalid"]
    command = ["git", "-C", str(folder), *who, "-c", "core.autocrlf=false", *args]
    return subprocess.run(command, capture_output=True, check=True, text=True).stdout


def write(folder: Path, files: dict) -> None:
    for name, content in files.items():
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        text = content if isinstance(content, str) else json.dumps(content)
        path.write_text(text, encoding="utf-8", newline="\n")


def read(folder: Path, name: str):
    text = (folder / name).read_text(encoding="utf-8")
    return json.loads(text) if name.endswith(".json") else text


def names(folder: Path) -> set[str]:
    return {
        p.relative_to(folder).as_posix()
        for p in folder.rglob("*")
        if p.is_file() and ".git" not in p.relative_to(folder).parts
    }


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    folder = tmp_path / "source"
    folder.mkdir()
    git(folder, "init", "--quiet")
    write(folder, FILES)
    git(folder, "add", "--all")
    git(folder, "commit", "--quiet", "-m", "one")
    return folder


@pytest.fixture
def out(tmp_path: Path) -> Path:
    return tmp_path / "tree"


def link(place: Path, target: Path) -> None:
    if os.name == "nt":
        command = ["cmd", "/c", "mklink", "/J", str(place), str(target)]
        subprocess.run(command, check=True, capture_output=True)
    else:
        place.symlink_to(target, target_is_directory=True)


def test_the_tree_of_a_program(repo, out):
    made = tool.assemble("soil", out, repo=repo)
    left = {n for n in FILES if "fem" in n or "gone" in n or n.startswith("programs/hub/")}
    assert names(out) == (set(FILES) - left) | {"program.json", "split.json"}
    assert read(out, "program.json") == PROGRAM
    assert read(out, "python/pyproject.toml") == "soil only\n"
    assert read(out, SCREENS + "saengine.programs.common.ts") == "soil screens\n"
    assert read(out, SCREENS + "saengine.programs.desktop.ts") == "soil desktop\n"
    assert read(out, "workbench/resources/code.ico") == "soil icon\n"
    assert read(out, "workbench/product.json") == {
        "nameShort": "Soil",
        "licenseName": "AGPL",
        "saengineProgram": {"id": "soil"},
        "saengineVersion": "0.1.0",
    }
    head = git(repo, "rev-parse", "HEAD").strip()
    split = read(out, "split.json")
    assert split["commits"] == {"core": head, "shell": head, "soil": head}
    assert split["source"]["commit"] == head and not split["source"]["modified"]
    assert git(out, "rev-parse", "HEAD").strip() == made
    assert set(git(out, "ls-files").split()) == names(out)
    assert git(out, "status", "--porcelain") == ""


def test_the_lists_name_only_what_is_there(repo, out):
    tool.assemble("soil", out, repo=repo)
    assert read(out, "python/src/saengine/features/index.json") == {"a": "saengine.soil"}
    assert read(out, "scripts/ci/import-baseline.json") == ["core -> soil"]
    assert read(out, "scripts/ci/ts-import-baseline.json") == []
    package = read(out, "workbench/package.json")
    assert package["dependencies"] == {"@saengine/kept": "file:..", "other": "1.0.0"}
    lock = read(out, "workbench/package-lock.json")
    assert set(lock["packages"]) == {"", "../packages/kept", "node_modules/other"}
    assert lock["packages"][""]["dependencies"] == package["dependencies"]
    # The version the screens show is the program's; those of the packages stay.
    assert [package["version"], lock["version"], lock["packages"][""]["version"]] == ["0.1.0"] * 3
    assert lock["packages"]["node_modules/other"]["version"] == "1.0.0"


def test_a_program_without_screens(repo, out):
    tool.assemble("hub", out, repo=repo)
    assert not (out / "workbench").exists() and not (out / "packages").exists()
    assert read(out, "program.json")["id"] == "hub"
    assert read(out, "python/pyproject.toml") == "hub only\n"


def test_the_same_commit_gives_the_same_tree(repo, out, tmp_path, capsys):
    first = tool.assemble("soil", out, repo=repo)
    capsys.readouterr()
    assert tool.assemble("soil", out, repo=repo) == first
    assert " 0 written" in capsys.readouterr().out
    assert tool.assemble("soil", tmp_path / "again", repo=repo) == first


def test_a_second_run_follows_the_source_and_keeps_what_git_ignores(repo, out):
    tool.assemble("soil", out, repo=repo)
    (out / "ignored.txt").write_text("a build", encoding="utf-8")
    (repo / "python/src/saengine/core.py").unlink()
    write(repo, {"python/src/saengine/soil.py": "soil 2\n"})
    git(repo, "commit", "--quiet", "--all", "-m", "two")
    tool.assemble("soil", out, repo=repo)
    assert not (out / "python/src/saengine/core.py").exists()
    assert read(out, "python/src/saengine/soil.py") == "soil 2\n"
    assert (out / "ignored.txt").exists()
    # An older commit can be had again.
    tool.assemble("soil", out, repo=repo, ref="HEAD~1")
    assert read(out, "python/src/saengine/core.py") == "core\n"


def test_uncommitted_files_only_when_asked_and_never_ignored_ones(repo, out, tmp_path):
    new = {"python/new.py": "new\n", "python/src/saengine/core.py": "edited\n"}
    write(repo, {**new, "ignored.txt": "secret", "python/ignored.txt": "secret"})
    before = git(repo, "status", "--porcelain"), sorted((repo / ".git/objects").rglob("*"))
    tool.assemble("soil", out, repo=repo)
    assert not (out / "python/new.py").exists()
    assert read(out, "python/src/saengine/core.py") == "core\n"
    other = tmp_path / "now"
    tool.assemble("soil", other, repo=repo, worktree=True)
    assert read(other, "python/new.py") == "new\n"
    assert read(other, "python/src/saengine/core.py") == "edited\n"
    assert read(other, "split.json")["source"]["modified"]
    assert not list(other.rglob("ignored.txt"))
    # Nothing was written in the source, not even in its .git.
    after = git(repo, "status", "--porcelain"), sorted((repo / ".git/objects").rglob("*"))
    assert after == before


def test_folders_that_are_refused(repo, out, tmp_path):
    out.mkdir()
    (out / "mine.txt").write_text("mine", encoding="utf-8")
    with pytest.raises(tool.AssembleError, match="not made by this tool"):
        tool.assemble("soil", out, repo=repo)
    assert names(out) == {"mine.txt"}
    for inside in (repo / "tree", repo, tmp_path):
        with pytest.raises(tool.AssembleError, match="outside"):
            tool.assemble("soil", inside, repo=repo)
    assert git(repo, "status", "--porcelain") == ""


def test_an_edited_tree_is_left_alone(repo, out):
    tool.assemble("soil", out, repo=repo)
    write(out, {"python/src/saengine/soil.py": "my edit\n"})
    with pytest.raises(tool.AssembleError, match="edited"):
        tool.assemble("soil", out, repo=repo)
    assert read(out, "python/src/saengine/soil.py") == "my edit\n"


def test_work_committed_in_a_tree_is_not_dropped(repo, out):
    first = tool.assemble("soil", out, repo=repo)
    write(out, {"python/src/saengine/soil.py": "my fix\n", "python/mine.py": "mine\n"})
    git(out, "add", "--all")
    git(out, "commit", "--quiet", "-m", "my fix")
    mine = git(out, "rev-parse", "HEAD")
    with pytest.raises(tool.AssembleError, match="(?s)committed.* my fix"):
        tool.assemble("soil", out, repo=repo)
    assert git(out, "rev-parse", "HEAD") == mine
    assert read(out, "python/src/saengine/soil.py") == "my fix\n"
    # The tool's own commit changed by hand is work too.
    git(out, "reset", "--quiet", "--soft", first)
    git(out, "commit", "--quiet", "--amend", "-m", "amended")
    with pytest.raises(tool.AssembleError, match="(?s)committed.* amended"):
        tool.assemble("soil", out, repo=repo)
    # On a branch of its own, main could move but the files would still be replaced.
    git(out, "branch", "--quiet", "--move", "fix")
    with pytest.raises(tool.AssembleError, match="is on fix"):
        tool.assemble("soil", out, repo=repo)
    assert read(out, "python/mine.py") == "mine\n"


@pytest.mark.parametrize("stopped", ["commit", "write"])
def test_a_run_that_stopped_is_taken_up_again(repo, out, monkeypatch, stopped):
    def stop(*_args):
        raise KeyboardInterrupt

    with monkeypatch.context() as patch:
        patch.setattr(*((tool, "commit") if stopped == "commit" else (tool.Tree, "write")), stop)
        with pytest.raises(KeyboardInterrupt):
            tool.assemble("soil", out, repo=repo)
    made = tool.assemble("soil", out, repo=repo)
    assert git(out, "rev-parse", "HEAD").strip() == made
    assert git(out, "status", "--porcelain") == ""


def test_the_tree_of_another_program_is_left_alone(repo, out):
    made = tool.assemble("soil", out, repo=repo)
    with pytest.raises(tool.AssembleError, match="tree of soil, not of hub"):
        tool.assemble("hub", out, repo=repo)
    assert git(out, "rev-parse", "HEAD").strip() == made
    assert git(out, "status", "--porcelain") == ""


def test_a_link_above_the_folder_does_not_lead_into_the_source(repo, tmp_path):
    link(tmp_path / "way", repo / "workbench")
    with pytest.raises(tool.AssembleError, match="outside"):
        tool.assemble("soil", tmp_path / "way" / "tree", repo=repo)
    assert git(repo, "status", "--porcelain") == ""
    # A link to somewhere else is no reason to refuse.
    (tmp_path / "elsewhere").mkdir()
    link(tmp_path / "other", tmp_path / "elsewhere")
    tool.assemble("soil", tmp_path / "other" / "tree", repo=repo)
    assert (tmp_path / "elsewhere/tree/split.json").is_file()


def test_the_repository_of_a_calling_hook_is_not_used(repo, out, monkeypatch):
    config = (repo / ".git/config").read_bytes()
    with monkeypatch.context() as patch:
        patch.setenv("GIT_DIR", str(repo / ".git"))
        patch.setenv("GIT_WORK_TREE", str(repo))
        patch.setenv("GIT_INDEX_FILE", str(repo / ".git/index"))
        made = tool.assemble("soil", out, repo=repo)
    assert (repo / ".git/config").read_bytes() == config
    assert git(repo, "status", "--porcelain") == ""
    assert git(out, "rev-parse", "HEAD").strip() == made


def test_nothing_is_written_or_deleted_through_a_link(repo, out, tmp_path):
    outside = tmp_path / "outside"
    write(outside, {"a.js": "theirs\n"})
    (tree := tool.Tree(out)).root.mkdir()
    link(out / "packages", outside)
    with pytest.raises(tool.AssembleError, match="link"):
        tree.write("packages/a.js", b"mine")
    with pytest.raises(tool.AssembleError, match="link"):
        tree.delete("packages/a.js")
    assert read(outside, "a.js") == "theirs\n"


def test_what_is_missing_is_named(repo, out):
    write(repo, {"new/file.txt": "x"})
    with pytest.raises(tool.AssembleError, match="new/file.txt belongs to no program"):
        tool.assemble("soil", out, repo=repo, worktree=True)
    (repo / "new/file.txt").unlink()
    with pytest.raises(tool.AssembleError, match="no program fem"):
        tool.assemble("fem", out, repo=repo)
    (repo / "programs/soil/saengine.programs.desktop.ts").unlink()
    with pytest.raises(tool.AssembleError, match=r"programs\.desktop\.ts is missing"):
        tool.assemble("soil", out, repo=repo, worktree=True)
    assert not out.exists()
