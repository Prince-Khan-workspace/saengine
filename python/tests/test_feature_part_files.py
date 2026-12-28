# SAEngine: Structural Analysis Engine
# Copyright (C) 2026 SAEngine contributors
# SPDX-License-Identifier: AGPL-3.0-only
"""A tool never leaves the project's part files invalid (saengine.features.part_files)."""

from __future__ import annotations

import dataclasses
import json
import shutil
from pathlib import Path
from typing import Any

import pytest

from saengine import features
from saengine.features import FeatureContext, FeatureInputError, part_files
from saengine.library.objects import ObjectLibrary
from saengine.library.settings import ProjectSettings
from saengine.project.saving import save_part

SAMPLE = (
    Path(__file__).resolve().parents[2]
    / "workbench"
    / "resources"
    / "saengine"
    / "samples"
    / "Sample Frame"
)
SETTINGS = "02 Project Settings/project-settings.json"
OBJECTS = "04 Objects/objects.json"

features.load_all()


@pytest.fixture
def project(tmp_path: Path) -> Path:
    root = tmp_path / "project"
    shutil.copytree(SAMPLE, root, ignore=shutil.ignore_patterns("*.results", "09 Drawings"))
    return root


def _json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _run(project: Path, feature: str, **values: Any) -> dict[str, Any]:
    return features.run(feature, str(project), values)


def test_what_the_settings_cannot_hold_goes_to_their_register(project: Path) -> None:
    out = _run(project, "project.clientDetails", client="A Client", email="client@example.com")
    assert out["problems"] == []
    ProjectSettings.model_validate(_json(project / SETTINGS))
    assert _json(project / SETTINGS)["project"]["client"] == "A Client"
    register = _json(project / "02 Project Settings/register.json")
    assert register == {"project": {"clientEmail": "client@example.com"}}
    again = _run(project, "project.clientDetails", client="", email="")
    assert again["summary"]["clientEmail"] == "client@example.com"


def test_a_part_s_own_data_is_kept_by_its_id(project: Path) -> None:
    ids = [o["id"] for o in _json(project / OBJECTS)["objects"][:2]]
    before = (project / OBJECTS).read_bytes()
    assert not _run(project, "overviewParts.partOwnership", partId=ids[1], owner="Team B")[
        "problems"
    ]
    ObjectLibrary.model_validate(_json(project / OBJECTS))
    assert json.loads(before) == _json(project / OBJECTS)
    assert _json(project / "04 Objects/register.json") == {"objects": {ids[1]: {"owner": "Team B"}}}
    held = part_files.read(project, OBJECTS)
    assert held is not None
    assert [o.get("owner") for o in held["objects"][:2]] == [None, "Team B"]


def test_a_value_that_does_not_fit_saves_nothing(project: Path) -> None:
    before = (project / SETTINGS).read_bytes()
    with pytest.raises(ValueError, match="site"):
        part_files.save(project, SETTINGS, "settings", {**json.loads(before), "site": 5})
    assert (project / SETTINGS).read_bytes() == before


def test_the_guard_puts_back_what_a_tool_spoils(
    project: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = project / OBJECTS
    before = path.read_bytes()
    spec = features.REGISTRY["overviewParts.partOwnership"]

    def spoil(ctx: FeatureContext, values: dict[str, Any]) -> dict[str, Any]:
        save_part(path, '{"objects": 5}')
        return features.result(summary={"saved": True})

    monkeypatch.setitem(features.REGISTRY, spec.id, dataclasses.replace(spec, run=spoil))
    out = _run(project, "overviewParts.partOwnership", partId="x", owner="y")
    assert path.read_bytes() == before
    assert any("Nothing was saved" in p for p in out["problems"])


def test_invalid_settings_are_refused_not_replaced_by_the_defaults(project: Path) -> None:
    path = project / SETTINGS
    path.write_text(json.dumps({**_json(path), "site": 5}), encoding="utf-8")
    with pytest.raises(FeatureInputError, match="cannot be read"):
        FeatureContext(str(project)).settings()
    path.unlink()
    assert FeatureContext(str(project)).settings().site.siteClass


def test_a_file_an_older_version_added_fields_to_is_still_read(project: Path) -> None:
    path = project / SETTINGS
    path.write_text(json.dumps({**_json(path), "phases": ["Concept"]}), encoding="utf-8")
    assert FeatureContext(str(project)).settings().site.siteClass
