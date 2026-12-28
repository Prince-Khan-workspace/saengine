"""The ribbon buttons' features (saengine.features) on a small project that has been analysed.

:mod:`test_features_registry` runs them on a sample without results, where every results window
stops at "Run the analysis first", so a window that reads the results wrongly passes there. Here
the results exist: one bay, one storey, every static case, the modal case and the response
spectrum, solved and design-checked by Run All's own steps, so that the combinations, the
spectrum combinations and the envelope form.

Every feature that needs a project runs, not only those that look like results windows: some
read the results themselves, others through the design checks, the report or the drawings, and
a rule on imports or names misses windows of the second kind (tried: it missed the drawings,
the exports and some FEM windows). Nothing is left out for being slow either: no other test
runs the PDF, HTML, Word and drawing exports of an analysed project."""

from __future__ import annotations

import ast
import contextlib
import functools
import importlib
import json
import shutil
import sys
import types
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from test_fem_derive import OBJECTS, PLAN, SETTINGS

from saengine import features
from saengine.fem import result_tables
from saengine.library import default_material_library
from saengine.pipeline import design_mode
from saengine.pipeline.run_all import run_all

# ─────────────────────────────── the analysed project ───────────────────────────────


def _bars(kind: str, **counts: int) -> dict[str, Any]:
    return {
        "material": "B420DWR",
        "cover": 40,
        "longitudinal": [{"position": p, "count": n, "dia": 20} for p, n in counts.items()],
        "transverse": {"type": kind, "dia": 10, "spacing": 100, "legs": 2},
    }


@pytest.fixture(scope="module")
def analysed(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """The bay of test_fem_derive as a project folder, built, analysed and designed."""
    root = tmp_path_factory.mktemp("analysed") / "Bay"
    objects = OBJECTS.model_dump(mode="json", by_alias=True, exclude_none=True)
    bars = {
        "column": _bars("tie", perimeter=8),
        "beam": _bars("stirrup", top=3, bottom=3),
    }
    for item in objects["objects"]:
        if item["kind"] in bars:
            item["reinforcement"] = bars[item["kind"]]
    files = {
        "Bay.saengine": json.dumps({"schema": 1, "name": "Bay"}),
        "02 Project Settings/project-settings.json": SETTINGS.model_dump_json(
            by_alias=True, exclude_none=True
        ),
        "03 Materials/materials.json": default_material_library().model_dump_json(
            by_alias=True, exclude_none=True
        ),
        "04 Objects/objects.json": json.dumps(objects),
        "05 Floor Plan/floor-plan.json": PLAN.model_dump_json(by_alias=True, exclude_none=True),
    }
    for relative, content in files.items():
        path = root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    done = run_all(root, steps=["bim", "derive", "analysis", "design"])
    # The design may find members too weak (a warning); a step that failed has no results.
    assert {s.status for s in done.steps} <= {"ok", "warning"}, [s.message for s in done.steps]
    return root


def test_the_project_has_every_kind_of_result(analysed: Path) -> None:
    fem = analysed / "08 FEM"
    results = result_tables.table_index(fem / "model.results", fem / "model.osmodel")["results"]
    assert {"case", "combination", "spectrum"} <= {e["group"] for e in results}
    tables = {t["id"] for e in results for t in e["tables"]}
    assert "envelope" in tables, sorted(tables)
    report = design_mode.kept_report(fem / "model.results", fem / "model.osmodel")
    assert report is not None and report["elements"], "no current design checks"


# ─────────────────────────────── names that do not exist ───────────────────────────────

_FEATURES = "/saengine/features/"

# Names an engine answer rightly leaves out: "problems" is there only when the call failed (asking
# for it is how a window finds out), the others only when the project has a version history.
OPTIONAL = frozenset({"problems", "branch", "ahead", "behind"})


def _features_frame(depth: int) -> types.FrameType | None:
    frame = sys._getframe(depth + 1)
    return frame if _FEATURES in frame.f_code.co_filename.replace("\\", "/") else None


class _Record(dict[str, Any]):
    """An engine record that notes a window's ``.get()`` of a name it does not have. ``known``:
    the names of the records in the same list, as some of them leave out an optional one."""

    known: frozenset[str] = frozenset()
    misread: set[tuple[str, str]]

    def get(self, key: Any, default: Any = None) -> Any:
        if self and key not in self and key not in self.known and key not in OPTIONAL:
            frame = _features_frame(1)
            if frame is not None:
                where = f"{Path(frame.f_code.co_filename).stem}.{frame.f_code.co_qualname}"
                self.misread.add((where, str(key)))
        return super().get(key, default)


def _recorded(value: Any, misread: set[tuple[str, str]], known: frozenset[str]) -> Any:
    if type(value) is dict:
        record = _Record((k, _recorded(v, misread, frozenset())) for k, v in value.items())
        record.known, record.misread = known, misread
        return record
    if type(value) in (list, tuple):
        names = frozenset(k for v in value if type(v) is dict for k in v)
        return type(value)(_recorded(v, misread, names) for v in value)
    return value


def _import_what_the_features_import() -> None:
    """Many windows import the engine inside their function; the functions they will find there
    can be replaced only once the module is loaded."""
    for source in Path(features.__file__).parent.glob("*.py"):
        for node in ast.walk(ast.parse(source.read_text(encoding="utf-8"))):
            if isinstance(node, ast.ImportFrom) and (node.module or "").startswith("saengine"):
                for name in (node.module, *(f"{node.module}.{a.name}" for a in node.names)):
                    with contextlib.suppress(ModuleNotFoundError):  # a function, not a module
                        importlib.import_module(str(name))


@contextlib.contextmanager
def _recording(misread: set[tuple[str, str]]) -> Iterator[None]:
    """The records a feature module gets from a function of the engine note its misreads; the
    engine's own calls are untouched."""
    _import_what_the_features_import()

    def recorder(function: types.FunctionType) -> Any:
        @functools.wraps(function)
        def call(*args: Any, **kwargs: Any) -> Any:
            out = function(*args, **kwargs)
            return _recorded(out, misread, frozenset()) if _features_frame(1) else out

        return call

    replaced: dict[types.FunctionType, Any] = {}
    with pytest.MonkeyPatch.context() as patch:
        for name, module in list(sys.modules.items()):
            if module is None or not name.startswith("saengine."):
                continue
            for attribute, value in list(vars(module).items()):
                if (
                    isinstance(value, types.FunctionType)
                    and value.__module__.startswith("saengine.")
                    and not value.__module__.startswith("saengine.features")
                    and not hasattr(value, "__wrapped__")
                ):
                    if value not in replaced:
                        replaced[value] = recorder(value)
                    patch.setattr(module, attribute, replaced[value])
        yield


def test_the_recorder_sees_a_misread_name() -> None:
    rows = _recorded([{"id": 1, "note": "x"}, {"id": 2}, {}], misread := set(), frozenset())
    window = "for r in rows: r.get('id'), r.get('note'), r.get('memberId')"
    exec(compile(window, "saengine/features/window.py", "exec"), {"rows": rows})  # noqa: S102
    assert misread == set()  # not a file of the features folder
    exec(compile(window, "/saengine/features/window.py", "exec"), {"rows": rows})  # noqa: S102
    assert misread == {("window.<module>", "memberId")}


# ─────────────────────────────── every feature ───────────────────────────────


def _stamps(root: Path) -> dict[str, tuple[int, int]]:
    out = {}
    for path in root.rglob("*"):
        if path.is_file():
            stat = path.stat()
            out[path.relative_to(root).as_posix()] = (stat.st_mtime_ns, stat.st_size)
    return out


def _restore(root: Path, source: Path, before: dict[str, tuple[int, int]]) -> None:
    """Undoes what a feature wrote, so that no feature depends on those that ran before it."""
    now = _stamps(root)
    for relative in now.keys() - before.keys():
        (root / relative).unlink()
    for relative, stamp in before.items():
        if now.get(relative) != stamp:
            (root / relative).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source / relative, root / relative)


# Separate pytest processes can share the shards (-k "shard0-", ...); each builds the project.
SHARDS = 8


@pytest.fixture(scope="module", params=range(SHARDS), ids=lambda n: f"shard{n}-")
def outcome(
    request: pytest.FixtureRequest, analysed: Path, tmp_path_factory: pytest.TempPathFactory
) -> tuple[list[tuple[str, str]], set[tuple[str, str]]]:
    """(the features that failed, the names misread) of one shard."""
    root = tmp_path_factory.mktemp("shard") / "Bay"
    shutil.copytree(analysed, root)
    before = _stamps(root)
    failures: list[tuple[str, str]] = []
    misread: set[tuple[str, str]] = set()
    ids = [f["id"] for f in features.describe() if features.REGISTRY[f["id"]].requires_project]
    with _recording(misread):
        for feature_id in ids[request.param :: SHARDS]:
            try:
                json.dumps(features.run(feature_id, str(root), {}), allow_nan=False)
            except Exception as error:  # noqa: BLE001 - every failure is reported together
                failures.append((feature_id, repr(error)[:160]))
            _restore(root, analysed, before)
    return failures, misread


def test_every_feature_runs_on_an_analysed_project(outcome) -> None:
    failures, _ = outcome
    assert not failures, "\n".join(f"{i}: {error}" for i, error in failures)


def test_no_window_reads_a_name_the_engine_does_not_give(outcome) -> None:
    _, misread = outcome
    assert not misread, "\n".join(f"{where}: {name}" for where, name in sorted(misread))
