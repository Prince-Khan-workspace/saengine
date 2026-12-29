"""What the engine of a separate program may write (saengine.project.ownership) and the editing
actions it has."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from saengine import features
from saengine.actions import list_actions, registry
from saengine.actions import run as actions
from saengine.pipeline.steps import FEM_STEPS
from saengine.project import ownership
from saengine.project.folder import write_text
from saengine.project.saving import like_file, read_part, save_part

REPO = Path(__file__).resolve().parents[2]
SAMPLE = REPO / "workbench/resources/saengine/samples/Sample Frame"
SETTINGS = "02 Project Settings/project-settings.json"
MEP = "07 MEP/mep.json"


@pytest.fixture
def root(tmp_path: Path) -> Path:
    shutil.copytree(SAMPLE, tmp_path / "Sample")
    return tmp_path / "Sample"


@pytest.fixture
def program(monkeypatch):
    def use(name: str) -> None:
        monkeypatch.setattr(ownership, "this_program", lambda: ownership.PROGRAMS[name])

    return use


def test_the_programs_are_those_of_the_repository():
    folders = {p.parent.name: p for p in (REPO / "programs").glob("*/program.json")}
    if not folders:
        pytest.skip("a program's own repository has no programs folder")
    told = {}
    for name, file in folders.items():
        if name != "hub":
            product = json.loads(file.read_text(encoding="utf-8"))["product"]
            found = product["saengineProgram"]
            may_edit = {k: tuple(v) for k, v in found.get("mayEdit", {}).items()}
            told[name] = (product["nameShort"], tuple(found["parts"]), may_edit)
    ours = {k: (p.name, p.parts, dict(p.may_edit)) for k, p in ownership.PROGRAMS.items()}
    assert ours == told


def change(root: Path, path: str, edit) -> None:
    file = root / path
    text, base = read_part(file)
    data = json.loads(text)
    edit(data)
    save_part(file, like_file(file, json.dumps(data)), base)


def test_the_single_app_writes_every_part(root):
    change(root, SETTINGS, lambda d: d.setdefault("site", {}).update(windSpeed=61))


def test_a_program_writes_its_own_part_and_the_values_it_may_edit(root, program):
    program("codes")
    change(root, SETTINGS, lambda d: d.setdefault("site", {}).update(windSpeed=61))
    program("soil")
    change(root, SETTINGS, lambda d: d["site"].update(windSpeed=62))
    before = (root / SETTINGS).read_bytes()
    with pytest.raises(ownership.NotOwned, match="only reads 02 Project Settings.*SAEngine Codes"):
        change(root, SETTINGS, lambda d: d["site"].update(siteClass="SA"))
    program("fem")
    with pytest.raises(ownership.NotOwned):
        change(root, SETTINGS, lambda d: d["site"].update(windSpeed=63))
    assert (root / SETTINGS).read_bytes() == before


def test_a_temporary_copy_may_be_changed_whole(root, program):
    """As Size Steel Members does with its trial sections."""
    program("fem")
    write_text(root / SETTINGS, "{}", whole=True)
    assert (root / SETTINGS).read_text(encoding="utf-8") == "{}"


def test_a_service_program_writes_its_branch(root, program):
    program("hvac")
    change(root, MEP, lambda d: d.update(hvac={"systems": []}))
    with pytest.raises(ownership.NotOwned):
        change(root, MEP, lambda d: d.update(plumbing={"fixtures": [{"id": "F1"}]}))


def test_a_ribbon_function_says_it_in_plain_words(root, program, monkeypatch):
    program("fem")
    said = features.run("design.proposeTendonLayout", str(root), {"apply": True})
    assert not any("Traceback" in p for p in said["problems"])


def test_the_actions_of_a_program(program):
    whole = {a.name for a in list_actions()}
    program("libraries")
    names = {a.name for a in list_actions()}
    assert names < whole and {"material.concrete.set", "type.section.set"} <= names
    assert not any(a.kind == "run" for a in list_actions())
    program("fem")
    assert {a.name for a in list_actions()} < whole
    with pytest.raises(registry.UnknownAction, match="SAEngine FEM does not have"):
        registry.get("storeys.set")


def test_a_batch_that_changes_another_part_is_refused(root, program):
    # The sites of the settings are Soil's in part: a wind speed is, a site class is not.
    program("soil")
    before = (root / SETTINGS).read_bytes()
    steps = [{"action": "settings.site", "params": {"siteClass": "SA"}}]
    answer = actions.run_actions(root, steps, write=True)
    assert not answer.ok and "only reads 02 Project Settings" in answer.results[0].message
    assert (root / SETTINGS).read_bytes() == before
    steps = [{"action": "settings.site", "params": {"windSpeed": 64}}]
    assert actions.run_actions(root, steps, write=True).ok
    assert (root / SETTINGS).read_bytes() != before


def test_the_steps_of_fem_are_those_of_run_all():
    from saengine.pipeline.run_all import STEP_IDS

    assert set(FEM_STEPS) <= set(STEP_IDS)
