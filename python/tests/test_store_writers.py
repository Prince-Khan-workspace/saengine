"""The engine's writers save through the project store: what another program saved meanwhile is
kept, and files that belong together are saved together."""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

import pytest

from saengine.actions import run as actions_run
from saengine.actions.errors import ActionError
from saengine.actions.run import run_actions
from saengine.features import part_files
from saengine.project import folder, saving, share, versions
from saengine.store import Conflict, NewerFormat, Store, revision_of
from saengine.store.files import WATCHED
from saengine.store.formats import KNOWN

SAMPLE = Path(__file__).parents[2] / "workbench/resources/saengine/samples/Sample Frame"
SETTINGS, MATERIALS = (
    "02 Project Settings/project-settings.json",
    "03 Materials/materials.json",
)


@pytest.fixture
def project(tmp_path: Path) -> Path:
    root = tmp_path / "Tower"
    shutil.copytree(SAMPLE, root)
    return root


def change(root: Path, path: str, **fields) -> bytes:
    """What another program saves: the file with ``fields`` set."""
    data = json.loads((root / path).read_text(encoding="utf-8"))
    data.setdefault("project", {}).update(fields)
    (root / path).write_text(json.dumps(data), encoding="utf-8")
    return (root / path).read_bytes()


def test_write_text_of_a_part_file_goes_through_the_open_store(project: Path) -> None:
    seen = []
    with Store(project, "Hub", on_event=seen.append, linger=0.5) as store:
        base = store.read(SETTINGS)[1].revision
        folder.write_text(project / SETTINGS, "{}", base)
        with pytest.raises(Conflict):
            folder.write_text(project / SETTINGS, "{ }", base)
        assert store.read(SETTINGS)[0] == b"{}"
        folder.write_text(project / "11 Exports/a.txt", "x\n")
        assert (project / "11 Exports/a.txt").read_bytes() == b"x\n"


def test_like_file_keeps_line_endings_and_mark(tmp_path: Path) -> None:
    path = tmp_path / "a.json"
    path.write_bytes(b"\xef\xbb\xbf{\r\n}\r\n")
    assert saving.like_file(path, "[\n]\n") == "\ufeff[\r\n]\r\n"
    path.write_bytes(b"{\n}\n")
    assert saving.like_file(path, "[\r\n]\n") == "[\n]\n"


def test_a_batch_of_actions_does_not_overwrite_another_programs_save(
    project: Path, monkeypatch
) -> None:
    theirs = {}
    check = actions_run.check_changes

    def meanwhile(*args):
        theirs["bytes"] = change(project, SETTINGS, client="Theirs")
        return check(*args)

    monkeypatch.setattr(actions_run, "check_changes", meanwhile)
    before = (project / MATERIALS).read_bytes()
    batch = run_actions(project, _edits(project), write=True)
    assert not batch.ok
    assert "changed by another program" in batch.results[-1].message
    assert not batch.written
    assert (project / SETTINGS).read_bytes() == theirs["bytes"]
    assert (project / MATERIALS).read_bytes() == before
    monkeypatch.undo()
    assert run_actions(project, _edits(project), write=True).ok
    assert json.loads((project / SETTINGS).read_text("utf-8"))["project"]["client"] == "Theirs"
    assert run_actions(project, [{"action": "edit.undo"}], write=True).ok
    assert (project / SETTINGS).read_bytes() == theirs["bytes"]


def _edits(project: Path) -> list[dict]:
    return [{"action": "settings.use", "params": {"floorFinish": 1.7}}]


def test_a_feature_does_not_overwrite_another_programs_save(project: Path) -> None:
    guard = part_files.Guard(project, {"settings": SETTINGS})
    data = part_files.read(project, SETTINGS)
    assert data is not None
    theirs = change(project, SETTINGS, client="Theirs")
    data["project"]["engineer"] = "Q"
    with pytest.raises(Conflict):
        part_files.save(project, SETTINGS, "settings", data)
    assert guard.restore() == []
    assert (project / SETTINGS).read_bytes() == theirs


def test_a_feature_may_save_a_part_twice(project: Path) -> None:
    guard = part_files.Guard(project, {"settings": SETTINGS})
    data = part_files.read(project, SETTINGS)
    assert data is not None
    for engineer in ("A", "B"):
        data["project"]["engineer"] = engineer
        part_files.save(project, SETTINGS, "settings", data)
    assert guard.restore() == []
    assert json.loads((project / SETTINGS).read_text("utf-8"))["project"]["engineer"] == "B"


def test_a_guard_leaves_a_newer_file_alone(project: Path) -> None:
    guard = part_files.Guard(project, {"settings": SETTINGS})
    newer = b'{"schema": "saengine.projectSettings/99"}'
    (project / SETTINGS).write_bytes(newer)
    assert guard.restore() == []
    assert (project / SETTINGS).read_bytes() == newer
    with pytest.raises(NewerFormat):
        saving.save_part(project / SETTINGS, "{}", revision_of(newer))


def test_restoring_a_version_keeps_what_is_saved_meanwhile(project: Path, monkeypatch) -> None:

    first = versions.save(project, "First")["version"]["id"]
    change(project, SETTINGS, client="Second")
    change(project, MATERIALS, client="Second")
    save, theirs = versions._save, {}

    def meanwhile(repo, path, message, who):
        out = save(repo, path, message, who)
        if message.startswith("Before restoring") and not theirs:
            theirs["bytes"] = change(project, SETTINGS, client="Theirs")
        return out

    monkeypatch.setattr(versions, "_save", meanwhile)
    materials = (project / MATERIALS).read_bytes()
    with pytest.raises(versions.VersionsError, match="Restore again"):
        versions.restore(project, first)
    assert (project / SETTINGS).read_bytes() == theirs["bytes"]
    assert (project / MATERIALS).read_bytes() == materials
    versions.restore(project, first)
    assert (project / SETTINGS).read_bytes() == (SAMPLE / SETTINGS).read_bytes()


def test_syncing_keeps_what_is_saved_meanwhile(project: Path, tmp_path: Path, monkeypatch) -> None:
    office, other = tmp_path / "office", tmp_path / "Colleague"

    versions.save(project, "First")
    share.connect(project, str(office))
    share.join(str(office), other)
    change(other, SETTINGS, client="Colleague")
    share.sync(other)
    receive, theirs = share._receive_parts, {}

    def meanwhile(*args):
        theirs["bytes"] = change(project, SETTINGS, client="Mine, just now")
        monkeypatch.setattr(share, "_receive_parts", receive)
        return receive(*args)

    monkeypatch.setattr(share, "_receive_parts", meanwhile)
    with pytest.raises(share.ShareError, match="Sync again"):
        share.sync(project)
    assert (project / SETTINGS).read_bytes() == theirs["bytes"]
    # Neither side's work is lost, nor undone, by syncing again.
    assert share.sync(project)["state"] == "conflicts"
    assert share.sync(project, resolutions={"settings": "theirs"})["state"] == "merged"
    assert "Colleague" in (project / SETTINGS).read_text("utf-8")


def test_an_action_does_not_change_a_newer_file(project: Path) -> None:
    path = project / "01 Soil Report/soil-report.json"
    newer = '{"schema": "saengine.soilReport/99", "boreholes": [{"id": "BH1"}]}'
    path.write_text(newer, encoding="utf-8")
    from saengine.actions.view import ProjectView

    view = ProjectView(project)
    with pytest.raises(ActionError, match="newer version"):
        view.put("01 Soil Report/soil-report.json", {})
    assert not view.change_texts()


def test_the_workbench_knows_the_same_files_and_formats() -> None:
    source = (
        Path(__file__).parents[2] / "workbench/src/vs/platform/saengine/common/projectStore.ts"
    ).read_text(encoding="utf-8")
    files = source.split("PROJECT_STORE_FILES", 1)[1].split("];", 1)[0]
    assert tuple(re.findall(r"'([^']+/[^']+)'", files)) == WATCHED
    formats = source.split("PROJECT_STORE_FORMATS", 1)[1].split("};", 1)[0]
    found = {name: int(v) for name, v in re.findall(r"'(saengine\.\w+)': (\d+)", formats)}
    assert found == KNOWN


def test_a_run_step_does_not_overwrite_what_was_saved_meanwhile(project: Path) -> None:
    from saengine.actions.view import ProjectView

    view = ProjectView(project)
    data = view.part(SETTINGS)
    data["project"]["client"] = "From the run"
    theirs = change(project, SETTINGS, client="Saved meanwhile")
    view.put(SETTINGS, data)
    view.reload(keep_changes=True)
    texts = view.change_texts()
    with pytest.raises(Conflict):
        saving.save_parts(project, texts, {path: view.base(path) for path in texts})
    assert (project / SETTINGS).read_bytes() == theirs


def test_a_run_step_reads_again_what_a_batch_did_not_change(project: Path) -> None:
    from saengine.actions.view import ProjectView

    view = ProjectView(project)
    view.put(SETTINGS, view.part(SETTINGS))
    change(project, SETTINGS, client="From the run")
    view.reload(keep_changes=True)
    assert view.read(SETTINGS)["project"]["client"] == "From the run"
    assert view.base(SETTINGS) == revision_of((project / SETTINGS).read_bytes())


def _guard(project: Path) -> part_files.Guard:
    return part_files.Guard(project, {"settings": SETTINGS})


def test_a_feature_does_not_overwrite_a_register_saved_meanwhile(project: Path) -> None:
    guard = _guard(project)
    data = part_files.read(project, SETTINGS)
    register = (project / SETTINGS).with_name(part_files.REGISTER)
    register.write_text('{"team": ["Theirs"]}\n', encoding="utf-8")
    with pytest.raises(Conflict):
        part_files.save(project, SETTINGS, "settings", {**data, "team": ["Mine"]})
    guard.restore()
    assert "Theirs" in register.read_text("utf-8")


def test_a_guard_undoes_only_what_its_feature_saved(project: Path) -> None:
    before = (project / SETTINGS).read_bytes()
    guard = _guard(project)
    (project / SETTINGS).write_bytes(b'{"half": ')  # another program's
    assert guard.restore() == []
    assert (project / SETTINGS).read_bytes() == b'{"half": '
    (project / SETTINGS).write_bytes(before)
    guard = _guard(project)
    part_files.write(project, {SETTINGS: '{"spoiled": 1}'})
    assert guard.restore() == ["settings"]
    assert (project / SETTINGS).read_bytes() == before


def test_a_file_that_is_not_utf8_is_no_conflict(tmp_path: Path) -> None:
    path = tmp_path / "10 BOQ/boq.json"
    path.parent.mkdir()
    path.write_bytes(b'{"a": "\xf8"}')
    text = folder.read_text(path)
    folder.write_text(path, "{}", folder.base_of(path, text))
    with pytest.raises(Conflict):
        folder.write_text(path, "[]", folder.base_of(path, text))


def test_office_results_keep_a_part_made_meanwhile(tmp_path: Path) -> None:
    import zipfile

    from saengine.office.client import apply_results

    root, part = tmp_path / "p", "09 Substructure/substructure.json"
    (root / part).parent.mkdir(parents=True)
    (root / part).write_text("mine")
    with zipfile.ZipFile(tmp_path / "r.zip", "w") as z:
        z.writestr(part, "{}")
        z.writestr("10 BOQ/boq.json", "{}")
    assert apply_results(root, tmp_path / "r.zip", {})["kept"] == [part]
    assert (root / part).read_text() == "mine" and (root / "10 BOQ/boq.json").is_file()


def test_applying_a_variant_changes_only_what_it_varied(project: Path) -> None:
    from saengine.automation import studies

    concrete, plan = "03 Materials/materials.json", "05 Floor Plan/floor-plan.json"
    for name in ("V01", "V02"):
        target = studies.study_folder(project, "s") / "variants" / name
        studies._copy_project(project, target)
        studies._save(target / studies.BASES_FILE, studies._revisions(target))
        (target / concrete).write_text(f'{{"variant": "{name}"}}', encoding="utf-8")
    edited = (project / plan).read_bytes() + b"\n"
    (project / plan).write_bytes(edited)
    for name in ("V01", "V02"):  # one after the other, to compare them
        assert studies.apply_variant(project, "s", name)["copied"] == [concrete]
        assert name in (project / concrete).read_text("utf-8")
    assert (project / plan).read_bytes() == edited
    # A variant copied after that edit does not make it one of the study's own contents.
    target = studies.study_folder(project, "s") / "variants" / "V03"
    studies._copy_project(project, target)
    studies._save(target / studies.BASES_FILE, studies._revisions(target))
    (target / concrete).write_text('{"variant": "V03"}', encoding="utf-8")
    assert studies.apply_variant(project, "s", "V01")["copied"] == [concrete]
    assert (project / plan).read_bytes() == edited
    (project / concrete).write_text('{"mine": 1}', encoding="utf-8")
    with pytest.raises(studies.StudyError, match="changed by another program"):
        studies.apply_variant(project, "s", "V01")
