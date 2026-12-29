# SAEngine: Structural Analysis Engine
# Copyright (C) 2026 SAEngine contributors
# SPDX-License-Identifier: AGPL-3.0-only
"""Soil must work with no other program installed (docs/app-split-plan.md).

The real server (``python -m saengine.rpc``, over stdio) runs twice on a copy of the sample: from the
repository, and from a folder with only the shared and Soil's files, where the packages only the
other programs need cannot be imported. Every soil and terrain method and every ribbon feature of
Soil must answer the same in both: many panels catch every error and return it under ``problems``,
so the absence of an error proves nothing.
"""

from __future__ import annotations

import atexit
import functools
import importlib.util
import json
import os
import shutil
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any, Self

import pytest

REPO = Path(__file__).parents[2]
PACKAGE = REPO / "python/src/saengine"
SAMPLE = REPO / "workbench/resources/saengine/samples/Sample Frame"
#: Every method of the single app, by the file that serves it (saengine.rpc.shared, .programs). One
#: that several programs have (saengine.rpc.common) is listed under each.
METHODS = json.loads((REPO / "python/tests/data/rpc-methods.json").read_text(encoding="utf-8"))

#: Packages only the other programs need.
UNWANTED = frozenset(
    {
        *("openseespy", "openseespywin", "openseespylinux", "h5py", "gmsh"),
        *("sectionproperties", "concreteproperties", "matplotlib", "pandas", "networkx"),
        *("ifcopenshell", "rhino3dm", "lazrs", "pye57", "wntr", "fluids"),
        *("typst", "docx", "pypdf"),
    }
)


@functools.cache
def _rule() -> Any:
    path = REPO / "scripts/ci/check_imports.py"
    spec = importlib.util.spec_from_file_location("check_imports", path)
    assert spec and spec.loader
    rule = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(rule)
    return rule


def _owner(module: str) -> str:
    """The program a module (its name below ``saengine``) belongs to, by the import check."""
    return _rule().owner(module)


def _foreign(name: str) -> bool:
    package, _, module = name.partition(".")
    if package != "saengine":
        return package in UNWANTED
    return _owner(module) not in ("shared", "soil")


class _Blocked:
    """Makes the foreign modules impossible to import, and notes who was asked for."""

    def __init__(self) -> None:
        self.asked: set[str] = set()

    def find_spec(self, name: str, path=None, target=None) -> None:
        if _foreign(name):
            self.asked.add(name)
            raise ModuleNotFoundError(f"No module named {name!r} (not part of Soil)", name=name)


def _watch(report: str) -> None:
    """Runs in Soil's engine before anything else (its sitecustomize.py)."""
    blocked = _Blocked()
    sys.meta_path.insert(0, blocked)

    def write() -> None:
        saengine, features = sys.modules.get("saengine"), sys.modules.get("saengine.features")
        found = {
            "package": getattr(saengine, "__file__", None),
            "asked": sorted(blocked.asked),
            "foreign": sorted(m for m in sys.modules if _foreign(m)),
            "all features loaded": getattr(features, "_LOADED", False),
        }
        Path(report).write_text(json.dumps(found), encoding="utf-8")

    atexit.register(write)


@pytest.fixture(scope="module")
def soil_only(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A source folder as Soil's own install has it: the shared files and Soil's."""
    source = tmp_path_factory.mktemp("soil-only")
    for file in PACKAGE.rglob("*"):
        if file.is_dir() or "__pycache__" in file.parts:
            continue
        place = file.relative_to(PACKAGE)
        # A data file belongs to the package it is in.
        module = _rule().module_name(file, PACKAGE) if file.suffix == ".py" else None
        if not _foreign(f"saengine.{module or '.'.join(place.parts[:-1])}".rstrip(".")):
            target = source / "saengine" / place
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(file, target)
    index = source / "saengine/features/index.json"
    entries = json.loads(index.read_text(encoding="utf-8")).items()
    index.write_text(json.dumps({i: m for i, m in entries if not _foreign(m)}), encoding="utf-8")
    (source / "sitecustomize.py").write_text(
        "import importlib.util, os\n"
        f"spec = importlib.util.spec_from_file_location('soil_alone', {__file__!r})\n"
        "module = importlib.util.module_from_spec(spec)\n"
        "spec.loader.exec_module(module)\n"
        "module._watch(os.environ['SOIL_REPORT'])\n",
        encoding="utf-8",
    )
    return source


class _Engine:
    """``python -m saengine.rpc``, as the workbench starts it."""

    def __init__(self, folder: Path, source: Path | None = None) -> None:
        self.report, self.log = folder / "soil-report.json", folder / "engine.log"
        env = {**os.environ, "PYTHONUTF8": "1", "SOIL_REPORT": str(self.report)}
        if source is not None:
            studio = REPO / "third_party/opensees-studio/src"
            env["PYTHONPATH"] = os.pathsep.join((str(source), str(studio)))
        self.calls = 0
        with self.log.open("wb") as log:
            self.process = subprocess.Popen(
                [sys.executable, "-u", "-m", "saengine.rpc"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
                env=env,
                cwd=folder,
            )

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self.process.stdin.close()
        try:
            self.process.wait(60)
        except subprocess.TimeoutExpired:
            self.process.kill()
            raise
        finally:
            self.process.stdout.close()

    def ask(self, method: str, params: dict) -> dict:
        """The whole response: ``result`` or ``error``."""
        self.calls += 1
        body = {"jsonrpc": "2.0", "id": self.calls, "method": method, "params": params}
        text = json.dumps(body).encode()
        self.process.stdin.write(b"Content-Length: %d\r\n\r\n" % len(text) + text)
        self.process.stdin.flush()
        while True:
            length = 0
            while line := self.process.stdout.readline().strip():
                name, _, value = line.partition(b":")
                if name.lower() == b"content-length":
                    length = int(value)
            assert length, f"{method}: the engine stopped\n{self.log.read_text('utf-8')[-4000:]}"
            answer = json.loads(self.process.stdout.read(length))
            if answer.get("id") == self.calls:
                return answer

    def result(self, method: str, params: dict) -> Any:
        answer = self.ask(method, params)
        assert "error" not in answer, (method, answer["error"])
        return answer["result"]


def _fill(template: Path) -> None:
    """Names the template's example borehole, which an import would leave out."""
    if template.suffix == ".csv":
        text = template.read_text(encoding="utf-8-sig")
        template.write_text(text.replace("EXAMPLE-1", "BH-9"), encoding="utf-8")
        return
    import openpyxl

    book = openpyxl.load_workbook(template)
    for cell in (c for sheet in book for row in sheet.iter_rows() for c in row):
        if cell.value == "EXAMPLE-1":
            cell.value = "BH-9"
    book.save(template)


def _calls(root: Path, out: Path) -> Iterator[tuple[str, dict]]:
    """Every soil and terrain method with its parameters. Each is called before the next is made,
    as some read the file another wrote."""

    def text(path: str) -> str:
        return (root / path).read_text(encoding="utf-8")

    soil = text("01 Soil Report/soil-report.json")
    project = {"projectRoot": str(root)}
    both = {"soilText": soil, "settingsText": text("02 Project Settings/project-settings.json")}
    size = {"b": 2000, "l": 2000}

    yield "soil/report", both
    yield "soil/siteResponse", {**both, **project}
    yield "soil/allowableBearing", {**both, **size, "x": 0, "y": 0, "foundingLevel": -1500}
    yield "soil/settlement", {"soilText": soil, "borehole": "BH-1", **size, "df": 1500, "q": 150}
    yield "soil/sources", both
    yield "soil/location", {**both, "bimText": text("06 BIM/bim.json")}
    plan, objects = text("05 Floor Plan/floor-plan.json"), text("04 Objects/objects.json")
    yield "soil/plotCheck", {"soilText": soil, "floorPlanText": plan, "objectsText": objects}

    for name in ("logs.csv", "logs.xlsx"):
        yield "soil/template", {"path": str(out / name)}
        _fill(out / name)
        yield "soil/import", {"path": str(out / name), "soilText": soil}
    for name in ("logs.ags", "logs.xml"):
        yield "soil/export", {"path": str(out / name), "soilText": soil}
        yield "soil/import", {"path": str(out / name), "soilText": soil}
    for kind in ("geojson", "gpkg"):
        file = str(out / f"site.{kind}")
        yield "soil/gisExport", {**project, "format": kind, "outPath": file}
        yield "soil/gisImport", {"path": file, "soilText": soil}
    yield "soil/qgisProgram", {}
    yield "soil/qgisCommand", {"program": "qgis", "filePath": str(out / "site.gpkg")}

    for panel in ("analysis", "bearingCheck", "settlementCheck", "characteristicBearing"):
        yield f"soil/{panel}", project
    yield "soil/earthPressure", project
    yield "soil/earthPressure", {**project, "kh": 0.12, "betaDeg": 5, "waterTableM": 2}
    yield "soil/plotPlanning", project
    yield "soil/sourcesCheck", project

    survey = out / "survey.xyz"
    points = [(x, y) for x in range(-10, 40, 5) for y in range(-10, 40, 5)]
    survey.write_text("\n".join(f"{x} {y} {0.1 * x + 0.05 * y}" for x, y in points))
    yield "office/terrainImport", {**project, "path": str(survey), "units": "m"}
    yield "office/terrainRecompute", project
    yield "office/terrainMesh", project


def _answers(engine: _Engine, folder: Path) -> tuple[list, dict]:
    # The same folders for both engines, as answers name the files they wrote.
    root, out = folder / "project", folder / "out"
    for old in (root, out):
        shutil.rmtree(old, ignore_errors=True)
    shutil.copytree(SAMPLE, root)
    out.mkdir()
    methods = [[name, engine.ask(name, params)] for name, params in _calls(root, out)]
    index = json.loads((PACKAGE / "features/index.json").read_text(encoding="utf-8"))
    mine = [i for i, module in index.items() if _owner(module.removeprefix("saengine.")) == "soil"]
    ribbon = {i: engine.ask("features/run", {"id": i, "projectRoot": str(root)}) for i in mine}
    for answer in (*(a for _, a in methods), *ribbon.values()):
        del answer["id"]
    return methods, ribbon


def test_single_app_serves_every_method() -> None:
    from saengine.rpc.server import create_server

    served = create_server().protocol.fm.features
    assert set(served) == {m for methods in METHODS.values() for m in methods}
    assert len(served) == 331


def test_soil_answers_the_same_without_the_other_programs(tmp_path: Path, soil_only: Path) -> None:
    with _Engine(tmp_path) as engine:
        full, full_ribbon = _answers(engine, tmp_path)
    with _Engine(tmp_path, soil_only) as engine:
        alone, alone_ribbon = _answers(engine, tmp_path)

    # Nothing of the others was needed, not even where an error would have been caught.
    report = json.loads(engine.report.read_text(encoding="utf-8"))
    assert Path(report["package"]).is_relative_to(soil_only)
    assert report["asked"] == []
    assert report["foreign"] == []
    # Each button loads its own module only, not every feature there is.
    assert not report["all features loaded"]

    assert {name for name, _ in full} == set(METHODS["soil"])
    for (name, expected), (_, got) in zip(full, alone, strict=True):
        assert got == expected, name
        # The full engine's answer is a real one, so being equal to it means something.
        assert "error" not in expected, (name, expected)
        if isinstance(expected["result"], dict):
            assert "error" not in expected["result"], (name, expected)
            assert not expected["result"].get("problems"), (name, expected["result"]["problems"])

    assert len(full_ribbon) == 215
    assert not [i for i, a in full_ribbon.items() if "error" in a]
    assert [i for i, a in full_ribbon.items() if alone_ribbon.get(i) != a] == []


def test_soil_refuses_the_methods_of_other_programs(tmp_path: Path, soil_only: Path) -> None:
    with _Engine(tmp_path, soil_only) as engine:
        others = {m for methods in METHODS.values() for m in methods}
        for method in sorted(others - {*METHODS["shared"], *METHODS["soil"]}):
            error = engine.ask(method, {}).get("error")
            assert error and error["code"] == -32601, method
            assert method in error["message"] and "not installed" in error["message"]
        # And goes on with its own work.
        assert engine.result("library/limits", {})["rules"]
        assert engine.result("codes/list", {})
    report = json.loads(engine.report.read_text(encoding="utf-8"))
    assert report["asked"] == [] and report["foreign"] == []


def test_archives_open_in_both_directions(tmp_path: Path, soil_only: Path) -> None:
    root = tmp_path / "project"
    shutil.copytree(SAMPLE, root)
    by_app, by_soil = tmp_path / "app.civil", tmp_path / "soil.civil"
    soil = {"name": "SAEngine Soil", "version": "7.0.0"}
    with _Engine(tmp_path) as app, _Engine(tmp_path, soil_only) as alone:
        project = {"projectRoot": str(root)}
        app.result("project/exportArchive", {**project, "outPath": str(by_app)})
        alone.result("project/exportArchive", {**project, "outPath": str(by_soil), "program": soil})
        core = app.result("saengine/info", {})["saengine"]
        for reader, archive in ((alone, by_app), (app, by_soil)):
            found = reader.result("project/inspectArchive", {"path": str(archive)})
            # Not "newer" either, whatever the program's own version is.
            assert found["ok"] and not found["problems"], found["problems"]
            manifest = found["manifest"]
            assert manifest["saengineVersion"] == core
            assert manifest.get("program") == (soil if archive == by_soil else None)
            # Only a program that has the parts' status can record it.
            assert any("status" in p for p in manifest["parts"]) == (archive == by_app)
            opened = reader.result(
                "project/importArchive",
                {"path": str(archive), "destParent": str(tmp_path), "name": archive.stem},
            )
            for name in ("01 Soil Report/soil-report.json", "06 BIM/bim.json"):
                assert (Path(opened["root"]) / name).read_bytes() == (root / name).read_bytes()
