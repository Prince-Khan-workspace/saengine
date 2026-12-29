# SPDX-License-Identifier: AGPL-3.0-only
"""Tests of the list that says which file belongs to which program (scripts/split/paths.json).

python -m pytest -q scripts/ci/tests
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
from functools import cache
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
CONTRIB = "workbench/src/vs/workbench/contrib/"


def load(place: str):
    file = REPO / place
    spec = importlib.util.spec_from_file_location(file.stem, file)
    module = importlib.util.module_from_spec(spec)
    sys.modules[file.stem] = module
    spec.loader.exec_module(module)
    return module


split_paths = load("scripts/split/split_paths.py")
python_rule = load("scripts/ci/check_imports.py")
ts_rule = load("scripts/ci/check_ts_imports.py")


@pytest.fixture(scope="module")
def paths():
    return split_paths.load()


@pytest.fixture(scope="module")
def files() -> list[str]:
    """Every file git tracks here, and the new ones it would."""
    asked = ["git", "-C", str(REPO), "ls-files", "-z", "--cached", "--others", "--exclude-standard"]
    listing = subprocess.run(asked, capture_output=True, check=True).stdout.decode("utf-8")
    return [f for f in listing.split("\0") if f and (REPO / f).is_file()]


def test_every_file_has_an_owner(paths, files):
    missing = []
    for file in files:
        try:
            paths.owner(file)
        except split_paths.UnknownFile:
            missing.append(file)
    assert not missing, "Add these to scripts/split/paths.json"


def test_every_entry_is_of_use(paths, files):
    entries = [e for group in paths.paths.values() for e in group]
    unused = [e for e in entries if not any(split_paths.matches(e, f) for f in files)]
    assert unused == []


def test_former_names_are_gone(paths, files):
    old = [e for group in paths.old.values() for e in group]
    assert [e for e in old if any(split_paths.matches(e, f) for f in files)] == []


def test_a_new_file_among_the_programs_needs_an_owner(paths):
    for file in (
        "python/src/saengine/something_new.py",
        "python/src/saengine/features/something_new.py",
        "python/src/saengine/rpc/something_new.py",
        CONTRIB + "saengineSomethingNew/browser/new.ts",
        "something-new/file.txt",
    ):
        with pytest.raises(split_paths.UnknownFile, match="paths.json"):
            paths.owner(file)


def test_the_longest_entry_decides():
    data = {
        "programs": {"one": ["core", "one"]},
        "mustBeListed": ["a/new/"],
        "paths": {"core": ["a/"], "one": ["a/b*"], "saengine": ["a/bc", "a/new/x"]},
    }
    paths = split_paths.PathList(data)
    owners = {p: paths.owner(p) for p in ("a/z", "a/bd", "a/bc", "a/bcd", "a/new/x")}
    assert owners == {
        "a/z": "core",
        "a/bd": "one",
        "a/bc": "saengine",
        "a/bcd": "one",
        "a/new/x": "saengine",
    }
    assert paths.files("one", ["a/z", "a/bd", "a/bc"]) == ["a/z", "a/bd"]
    with pytest.raises(split_paths.UnknownFile):
        paths.owner("a/new/y")
    data["paths"]["one"].append("a/")
    with pytest.raises(ValueError, match="twice"):
        split_paths.PathList(data)


def test_the_import_rules_name_the_same_owners(paths, files):
    """A file belongs to the same program in the import rules and in the list."""
    package, source = "python/src/saengine/", "workbench/src/vs/"
    differ = []
    for file in files:
        if file.startswith(package) and file.endswith(".py"):
            module = python_rule.module_name(REPO / file, REPO / package)
            rule = python_rule.owner(module)
            # The Hub ships only the pipeline's status, not all the rule calls its own.
            if rule == "hub" and paths.owner(file) == "saengine":
                continue
        elif file.startswith(source) and "saengine" in file and file.endswith(".ts"):
            rule = ts_rule.owner(file.removeprefix(source))
            # The lists in workbench/src are the single app's; each program has its own.
            single = {"shared": "shell", "app": "saengine", "lists": "saengine"}
            owner = paths.owner(file)
            # The 3D view is only in the trees with its package.
            if (rule, owner) != ("shared", "viewer3d") and owner != single.get(rule, rule):
                differ.append((file, rule, paths.owner(file)))
            continue
        else:
            continue
        expected = {"shared": "core", "tools": "saengine"}.get(rule, rule)
        if paths.owner(file) != expected:
            differ.append((file, rule, paths.owner(file)))
    assert differ == []


def test_no_tree_has_a_file_of_another_program(paths, files):
    soil, hub = (set(paths.files(program, files)) for program in ("soil", "hub"))
    for file in ("programs/hub/program.json", "python/src/saengine/pipeline/hub.py"):
        assert file in hub and file not in soil
    for file in ("programs/soil/program.json", CONTRIB + "saengineSoil/browser/soilEditor.ts"):
        assert file in soil and file not in hub
    assert not any(f.startswith((CONTRIB, "workbench/src/")) for f in hub)
    # They start the single app on its own data and shortcuts; run.ps1 starts a tree.
    launchers = {"scripts/run-saengine.ps1", "scripts/install-shortcut.ps1"}
    assert launchers <= set(files) and not launchers & (soil | hub)
    for other in ("saengineBoq/", "saengineCad/", "saengineFem/browser/femModelEditor"):
        assert not any(f.startswith(CONTRIB + other) for f in soil)


def test_every_program_has_the_shared_files_and_its_own(paths, files):
    shared = {"core", "shell"}
    viewer = {"viewer3d"}
    own = [p for p, groups in paths.programs.items() if "shell" in groups]
    assert len(own) == 14
    assert all(set(paths.programs[p]) - viewer == shared | {p} for p in own)
    source = "workbench/src/vs/"

    @cache
    def imports(file: str) -> list[str]:
        text = (REPO / file).read_text(encoding="utf-8")
        names = ts_rule.imports_of(file.removeprefix(source), text)
        return [source + name for name in names if "saengine" in name]

    for program in own:
        lists = [f"programs/{program}/saengine.programs.{x}.ts" for x in ("common", "desktop")]
        assert set(lists) <= set(files) and {paths.owner(file) for file in lists} == {program}
        # What a list starts is in the program's tree, and nothing it needs is missing.
        tree = set(paths.files(program, files))
        place = "workbench/saengine.programs.common.ts"
        todo = [
            source + name
            for file in lists
            for name in ts_rule.imports_of(place, (REPO / file).read_text(encoding="utf-8"))
        ]
        seen = set(todo)
        while todo:
            file = todo.pop()
            assert file in tree, f"{program} needs {file}"
            new = set(imports(file)) - seen if file.endswith(".ts") else set()
            seen |= new
            todo.extend(new)
        # The 3D view is there for the programs that show it, and only for those.
        shows = any("/viewerModule." in file for file in seen)
        assert shows == ("viewer3d" in paths.programs[program])


@pytest.mark.parametrize("file", sorted((REPO / "programs").glob("*/program.json")), ids=str)
def test_program_definitions(file: Path, paths):
    program = json.loads(file.read_text(encoding="utf-8"))
    assert program["id"] == file.parent.name and program["id"] in paths.programs
    assert re.fullmatch(r"\d+\.\d+\.\d+", program["version"])
    assert (file.parent / program["python"]["project"]).is_file()
    if "shell" not in paths.programs[program["id"]]:
        return
    single = json.loads((REPO / "workbench/product.json").read_text(encoding="utf-8"))
    product = program["product"]
    assert product["saengineProgram"]["id"] == program["id"]
    assert product["saengineProgram"]["name"] == program["name"] == product["nameShort"]
    # Installed beside the single app, nothing of the two may be the same.
    for key in single:
        if re.search(r"AppId$|MutexName$|^win32DirName$|^applicationName$|^dataFolderName$", key):
            assert product.get(key, single[key]) != single[key], key
    names = [d.name for d in (REPO / "workbench/extensions").iterdir()]
    assert set(program["extensions"]) <= set(names)
    # What the shared screens count on in every program: the open project, its units, Properties.
    screens = (file.parent / "saengine.programs.common.ts").read_text(encoding="utf-8")
    assert "saengineModel/browser/projectState.contribution.js" in screens
