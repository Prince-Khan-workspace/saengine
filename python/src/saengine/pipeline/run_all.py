"""The headless Run All: the app's Run All without the workbench.

The same steps, in the same order, reading and writing the same files as the workbench's
``RunAllService`` (``contrib/saengineFem/electron-browser/runAll.ts``), so that after
``saengine run-all`` the app's part list shows the results as current:

0. ``bim``: builds ``06 BIM/bim.json`` from the floor plan (or the structural model) when it was
   never built or its source changed; a model without members stops here ("nothing to
   analyse");
1. ``derive``: derives ``08 FEM/model.osmodel`` (with ``pushover.osmodel``, ``thermal.json`` and
   ``ssi.json``) when it is not derived yet or a source changed (``deriveAnalysisModel``);
2. ``analysis``: runs every analysis case with OpenSees Studio's runner
   (``python -m opensees_studio.run``, as ``FemSolverService.startRun``) into
   ``08 FEM/model.results``, unless the results were computed from the same model (the stamp
   kept in ``analysis-inputs.json``: a model derived again from a change the analysis does not
   take, such as bars or the engineer's name, keeps them);
3. ``ssi``: on soil springs (``08 FEM/ssi.json``), the fixed-base run and the comparison;
4. ``substructure``: moves the building model's footings into a placeholder
   ``substructure.json``, gives foundations without bars the minimum mesh, designs the
   foundations (``saengine.substructure.run.design_foundations``), writes
   ``09 Substructure/substructure.results/summary.json``. Before the design checks, which read
   the substructure file too: the bars it adds would otherwise make the kept checks stale and
   the report check every member again;
5. ``design``: the RC design checks, writing ``08 FEM/model.results/design-summary.json``. A
   run that checks nothing fails the step (it is not "0 pass, 0 fail");
   ``pushover``: when the settings ask for pushovers, runs ``08 FEM/pushover.osmodel`` into
   ``pushover.results`` (unless current), or says why there is no pushover model (W4B-3);
6. ``mep``: the coordination of 7 MEP, its plumbing, HVAC (never starting EnergyPlus: its cached
   loads when they match, else the estimate), electrical and fire checks, writing
   ``07 MEP/mep.results/summary.json``;
7. ``boq``: measures ``10 BOQ/boq.json`` when it is out of date (or waits for tank designs that
   the plumbing step has just made);
8. ``report``: builds ``11 Exports/report.pdf``;
9. ``drawings``: the structural drawings of ``11 Exports/Drawings``
   (:mod:`saengine.pipeline.drawings`), drawn again when a set was generated before and is out
   of date, with the design checks of step 4. A project whose drawings were never generated
   skips it (generating them takes from seconds to minutes: the engineer starts the first set
   from the Exports page or with ``--steps drawings``, which always draws them).

As in the app, a step that cannot be done fails, and the steps that need it are not run
(``notRun``, saying which step they wait for); the others still run. A failed step also removes
the summary it would have written, so the part list never shows the previous run's verdict as
current. The backend calls are the RPC handlers themselves (:mod:`saengine.rpc.handlers`), called in
this process; the summaries are written by :mod:`saengine.pipeline.summaries`, the Python twin of
the TypeScript writers.

What cannot be matched headlessly: the app first saves the editors' unsaved changes (the command
line reads the files as saved), and it writes the bill through the editor's text model, which
keeps the file's line endings: :func:`_write_like_text_model` does the same.
"""

from __future__ import annotations

import json
import threading
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

from saengine.codes import context as code_context
from saengine.fire.summary import fire_failures, fire_summary_file, has_fire
from saengine.library.bim import floor_plan_current, source_stamp
from saengine.library.costing import parse_boq
from saengine.pipeline import summaries as S
from saengine.pipeline.analysis_run import (  # noqa: F401 - other modules import them from here
    HISTORY_FILE,
    PUSHOVER_FILE,
    STEP_IDS,
    STEP_LABELS,
    STEPS,
    StepFailure,
    StepResult,
    _case_type,
    _derive,
    _relative,
    missing_hazard,
    run_analysis,
)
from saengine.pipeline.run_state import (  # noqa: F401 - other modules import them from here
    DERIVATION_INPUTS,
    DERIVATION_SOURCES,
    FACES_FILE,
    SSI_FILE,
    THERMAL_FILE,
    analysis_inputs_stamp,
    derivation_state,
    keep_analysis_inputs,
    mep_has_content,
    results_current,
    results_folder,
)
from saengine.pipeline.status import (  # noqa: F401 - other modules import them from here
    PartStatus,
    boq_source_stamp,
    part_statuses,
    recorded_stamp,
)
from saengine.pipeline.steps import (  # noqa: F401 - other modules import them from here
    STEP_NEEDS,
    STEP_STATUSES,
    STEP_SUMMARIES,
    Progress,
    RunAllResult,
    _analysis,
    _design,
    _problems_only,
    _pushover,
    _remove_summary,
    _seismic_design_ahead,
    _ssi,
    _summary,
    normalise_steps,
    pushover_asked,
    pushover_early_stops,
    pushover_not_derived,
    run_steps,
)
from saengine.project.folder import Project, base_of, open_project, read_text, write_text
from saengine.project.saving import like_file

#: ``BOQ_SOURCES``: (part, label, required, optional).
BOQ_SOURCES = (
    ("bim", "Building Model", True, False),
    ("objects", "Object Types", True, False),
    ("materials", "Materials", True, False),
    ("substructure", "Substructure", False, False),
    ("mep", "MEP", False, False),
    ("settings", "Ground Level (Project Settings)", False, True),
    ("architecture", "Architecture", False, True),
)
TANK_BARS_PENDING = "its bars are not measured: it has no current design"


def _handlers():
    from saengine.rpc import handlers

    return handlers


# ─────────────────────────────── 0: building model ───────────────────────────────


def bim_members(text: str | None) -> int:
    """``bimMembers``: the elements of a building model (0 for a placeholder or an unreadable
    file)."""
    try:
        value = json.loads(text) if text else None
    except ValueError:
        return 0
    elements = value.get("elements") if isinstance(value, dict) else None
    return len(elements) if isinstance(elements, list) else 0


def _plot_checks(project: Project, floor_plan_text: str) -> list[dict[str, Any]]:
    """The floor plan's members outside the soil report's plot or in its setbacks
    (``saengine.geo.plot``), written as the floor plan's checks (each one fails) when the site
    has a plot."""
    from saengine.geo.plot import encroachments, part_check_counts
    from saengine.ground.report import parse
    from saengine.pipeline.status import write_part_checks

    soil_text = project.text("soil")
    report = parse(soil_text) if soil_text else None
    if report is None or isinstance(report, list):
        return []
    found = encroachments(report.site, floor_plan_text, project.text("objects"))
    if found["plot"] is None:
        return []
    write_part_checks(
        project, "floorPlan", part_check_counts(found), ("floorPlan", "soil", "objects")
    )
    return found["warnings"]


def _bim(project: Project, step: StepResult) -> None:
    upstream = "structure" if project.type == "structure" else "floorPlan"
    source = project.text(upstream)
    current = project.text("bim")
    try:
        document = json.loads(current) if current else None
    except ValueError:
        document = None
    recorded = recorded_stamp(document, upstream)
    if source is None:
        raise StepFailure(
            f"{'The structural model' if upstream == 'structure' else 'The floor plan'} could not be read."
        )
    if recorded is not None and (
        recorded == source_stamp(source)
        if upstream == "structure"
        else floor_plan_current(recorded, source)
    ):
        step.status = "skipped"
        step.message = "The building model is up to date."
    else:
        handlers = _handlers()
        result = (
            handlers.generate_building_from_structure(source, current)
            if upstream == "structure"
            else handlers.generate_building(source, current)
        )
        if not result.get("text"):
            raise StepFailure(
                "; ".join(result.get("problems") or ["The building model could not be built."])
            )
        write_text(project.file("bim"), result["text"], base_of(project.file("bim"), current))
        step.outputs.append(_relative(project, project.file("bim")))
        current = result["text"]
        step.status = "ok"
        step.message = "Building model built."
    members = bim_members(current)
    step.counts = {"elements": members}
    if upstream == "floorPlan":
        outside = _plot_checks(project, source)
        if outside:
            step.counts["plotWarnings"] = len(outside)
            step.message += (
                f" {len(outside)} member(s) outside the plot or in its setbacks: "
                + "; ".join(w["message"].rstrip(".") for w in outside[:3])
                + ("; ..." if len(outside) > 3 else ".")
            )
    if not members:
        # G3: nothing to analyse, so nothing after it means anything ("0 pass, 0 fail").
        raise StepFailure(
            "Nothing to analyse: the building model has no members. Draw the grids, columns "
            "and beams in 5 Floor Plan first."
        )


# ─────────────────────────────── 5: substructure ───────────────────────────────


def _substructure(project: Project, step: StepResult, add_bars: bool) -> dict[str, Any] | None:
    root = str(project.root)
    migration = _handlers().substructure_ensure(root)
    problems = migration.get("problems") if isinstance(migration, dict) else None
    if problems:
        raise StepFailure(" ".join(map(str, problems)))
    resource = project.file("substructure")
    text = read_text(resource)
    if text is None:
        step.message = "There is no substructure file."
        return None
    kind, document = S.parse_substructure(text)
    if kind == "error":
        raise StepFailure(document)
    if kind == "placeholder" or not document["foundations"]:
        step.message = "There are no foundations to design."
        return None
    # U3: the whole Run All gives foundations without bars the minimum mesh before checking them
    # (``design_foundations``); a check or a chosen step only checks what is saved.
    handlers = _handlers()
    raw = handlers.substructure_design(root) if add_bars else handlers.substructure_report(root)
    if add_bars:
        text = read_text(resource) or text
        kind, document = S.parse_substructure(text)
        if kind != "document":
            raise StepFailure(document if kind == "error" else "The substructure was emptied.")
    if (
        isinstance(raw, dict)
        and isinstance(raw.get("problems"), list)
        and raw["problems"]
        and raw.get("foundations") is None
        and raw.get("substructure") is None
    ):  # orThrow
        raise StepFailure(" ".join(map(str, raw["problems"])))
    report = S.substructure_report_summary(raw)
    if report is None:
        raise StepFailure("The foundation design is not available.")
    file = S.substructure_summary_file(document, raw)
    target = resource.parent / S.SUBSTRUCTURE_SUMMARY_FILE
    write_text(target, S.summary_text(file))
    step.outputs.append(_relative(project, target))
    step.status = "ok"
    step.counts = {k: file[k] for k in ("foundations", "checked", "passed", "failed",
                                        "maxUtilisation", "governing")}  # fmt: skip
    # R1-5: the one count (foundation_counts), "n of N", as the part list says it.
    step.message = (
        f"foundations {file['checked']} of {file['total']} checked in full: "
        f"{file['passed']} pass, {file['failed']} fail"
    )
    # W4C-41: the foundations the design skipped say why.
    reasons: dict[str, list[str]] = {}
    for s in raw.get("skipped") or []:
        if s.get("type") != "tieBeam" and s.get("reason"):
            reasons.setdefault(str(s["reason"]), []).append(str(s.get("id", "")))
    for reason, ids in reasons.items():
        step.message += f"; not checked: {_short_list(ids)} ({reason})"
    others = file.get("others")
    if others and (others["failed"] or others["actions"]):
        # W4B-6: the excavations, slopes and walls are said too, apart from the foundations.
        step.counts["others"] = others
        step.message += f"; other checks {others['checked']}: {others['failed']} fail"
        if others["failing"]:
            step.message += f" ({_short_list(others['failing'])})"
        if others["actions"]:
            step.message += f"; action needed: {_short_list(others['actions'])}"
        if others["failed"] or others["actions"]:
            step.status = "warning"
    summary = S.record(raw.get("summary"))
    added = [str(f) for f in summary.get("barsAdded") or []]
    if added:
        step.status = "warning"
        step.counts["barsAdded"] = added
        step.message += f"; minimum bars given to {', '.join(added)}: review them"
    # N-U3: without qa the bearing is not checked, so what sizes the footings is unconfirmed.
    no_qa = list(file.get("bearingUnchecked") or [])
    if no_qa:
        step.status = "warning"
        step.counts["bearingUnchecked"] = no_qa
        step.message += (
            f"; bearing not checked for {_short_list(no_qa)} (no qa): their sizes are not "
            "confirmed; enter qa in 1 Soil Report or Project Settings, Foundation"
        )
    total = file.get("total") or 0
    not_checked = max(0, total - (file.get("checked") or 0) - len(no_qa))
    if file.get("status") == "incomplete" and (not_checked or file.get("unsupported")):
        step.status = "warning"
        if not_checked:
            step.message += f"; {not_checked} of {file['total']} not checked"
        if file.get("unsupported"):
            step.message += f"; no foundation under {_short_list(file['unsupported'])}"
    # N-G1: failing or unchecked foundations never end as a clean step.
    step.counts["notChecked"] = not_checked + len(no_qa)
    if file["failed"] or report["failed"] or step.counts["notChecked"]:
        step.status = "warning"
    return report


def _short_list(ids: Iterable[Any], limit: int = 3) -> str:
    """``shortList`` of runAll.ts: "F-A1, F-A2, F-B1 and 9 more"."""
    names = [str(i) for i in ids]
    if len(names) <= limit:
        return ", ".join(names)
    return f"{', '.join(names[:limit])} and {len(names) - limit} more"


# ─────────────────────────────── 6: MEP ───────────────────────────────


def _mep(project: Project, step: StepResult) -> dict[str, Any] | None:
    resource = project.file("mep")
    text = read_text(resource)
    if text is None:
        step.message = "There is no MEP file."
        return None
    kind, document = S.parse_mep(text)
    if kind == "error":
        raise StepFailure(document)
    with_plumbing = kind == "document" and S.has_plumbing(document)
    with_hvac = kind == "document" and S.has_hvac(document)
    with_electrical = kind == "document" and S.has_electrical(document)
    with_fire = kind == "document" and has_fire(document)
    if kind == "placeholder" or (
        not any(document[k] for k in ("equipment", "openings", "shafts", "ifcModels"))
        and not (with_plumbing or with_hvac or with_electrical or with_fire)
    ):
        step.message = "There is nothing to check in 07 MEP."
        return None
    texts = project.texts(S.MEP_SOURCE_PARTS)
    root = str(project.root)
    handlers = _handlers()
    raw = handlers.mep_report(root, None, text)
    _problems_only(raw, ("equipment", "openings", "clashes"))
    if not isinstance(raw, dict):
        raise StepFailure("The MEP coordination checks are not available.")
    checked: dict[str, Any] = {"mep": raw}
    if with_plumbing:
        plumbing = handlers.plumbing_report(root, text)
        _problems_only(plumbing, ("demand", "checks"))
        if not isinstance(plumbing, dict):
            raise StepFailure("The plumbing checks are not available.")
        checked["plumbing"] = plumbing
    if with_hvac:
        hvac = handlers.hvac_report(root, text)
        _problems_only(hvac, ("zones", "air"))
        if not isinstance(hvac, dict):
            raise StepFailure("The HVAC checks are not available.")
        checked["hvac"] = hvac
    if with_electrical:
        electrical = handlers.electrical_report(root, text)
        _problems_only(electrical, ("demand", "checks"))
        if not isinstance(electrical, dict):
            raise StepFailure("The electrical checks are not available.")
        checked["electrical"] = electrical
    if with_fire:
        fire = handlers.fire_report(root, text)
        _problems_only(fire, ("requirements", "checks"))
        if not isinstance(fire, dict):
            raise StepFailure("The fire checks are not available.")
        checked["fire"] = fire
    file = S.mep_summary_file(document, raw, text, texts)
    if "plumbing" in checked:
        file["plumbing"] = S.plumbing_summary_file(document, checked["plumbing"])
    if "hvac" in checked:
        file["hvac"] = S.hvac_summary_file(document, checked["hvac"])
    if "electrical" in checked:
        file["electrical"] = S.electrical_summary_file(document, checked["electrical"])
    if "fire" in checked:
        file["fire"] = fire_summary_file(document, checked["fire"])
    target = resource.parent / S.MEP_SUMMARY_FILE
    write_text(target, S.summary_text(file))
    step.outputs.append(_relative(project, target))
    step.status = "ok"
    counts: dict[str, Any] = {
        "openingsFailed": file["openingsFailed"],
        "openingsPartial": file["openingsPartial"],
        "clashesOpen": file["clashesOpen"],
    }
    parts = [f"MEP: failing openings {file['openingsFailed']}, open clashes {file['clashesOpen']}"]
    if "plumbing" in checked:
        failures = S.plumbing_failures(checked["plumbing"])
        counts["plumbingFailed"] = failures["items"]
        counts["floorsLow"] = failures["floorsLow"]
        parts.append(
            f"plumbing: failing checks {failures['items']}, floors below the minimum pressure "
            f"{failures['floorsLow']}"
        )
    if "hvac" in checked:
        hvac = checked["hvac"]
        missing = S.openings_to_add(S.record(hvac.get("air")))
        counts["hvacFailed"] = S.hvac_failures(hvac)
        counts["hvacOpeningsToAdd"] = missing
        counts["hvacLoadsCalculated"] = S.hvac_calculated(hvac) is not False
        line = f"HVAC: failing checks {counts['hvacFailed']}, openings to add {missing}"
        if S.hvac_calculated(hvac) is False:
            line += ", loads not calculated: run Calculate Loads"
        parts.append(line)
    if "electrical" in checked:
        missing = S.openings_to_add(checked["electrical"])
        counts["electricalFailed"] = S.electrical_failures(checked["electrical"])
        counts["electricalOpeningsToAdd"] = missing
        parts.append(
            f"electrical: failing checks {counts['electricalFailed']}, openings to add {missing}"
        )
    if "fire" in checked:
        missing = S.openings_to_add(checked["fire"])
        counts["fireFailed"] = fire_failures(checked["fire"])
        counts["fireOpeningsToAdd"] = missing
        parts.append(f"fire: failing checks {counts['fireFailed']}, sleeves to add {missing}")
    step.counts = counts
    step.message = " · ".join(parts)
    return checked


# ─────────────────────────────── 7: BOQ ───────────────────────────────


def changed_boq_sources(document: dict[str, Any] | None, texts: dict[str, str | None]) -> list[str]:
    """``changedSources``: the source parts whose text differs from the one the bill was
    measured from."""
    changed = []
    for part, _, required, optional in BOQ_SOURCES:
        recorded = recorded_stamp(document, part)
        if optional and recorded is None:
            continue
        text = texts.get(part)
        if text is None:
            if required or recorded is not None:
                changed.append(part)
        # The bill passed along: its materials stamp covers only the ids it records.
        elif recorded != boq_source_stamp(part, text, document):
            changed.append(part)
    from saengine.pipeline.status import architecture_has_content

    if recorded_stamp(document, "architecture") is None and architecture_has_content(
        texts.get("architecture")
    ):
        changed.append("architecture")
    return changed


def awaits_tank_designs(document: dict[str, Any] | None) -> bool:
    notes = document.get("notes") if document else None
    return isinstance(notes, list) and any(
        isinstance(n, str) and TANK_BARS_PENDING in n for n in notes
    )


def _boq(project: Project, step: StepResult, tanks_designed: bool) -> bool:
    resource = project.file("boq")
    texts = project.texts([part for part, *_ in BOQ_SOURCES])
    current_text = read_text(resource)
    if current_text is None:
        raise StepFailure(f"The bill of quantities could not be read: {resource} does not exist.")
    current = parse_boq(current_text)
    changed = changed_boq_sources(current, texts)
    if not changed and not (tanks_designed and awaits_tank_designs(current)):
        step.message = "BOQ up to date"
        return False
    missing = [
        label for part, label, required, _ in BOQ_SOURCES if required and texts.get(part) is None
    ]
    if missing:
        raise StepFailure(f"{', '.join(missing)} could not be read.")
    result = _handlers().compute_boq(
        texts["bim"],
        texts["objects"],
        texts["materials"],
        texts.get("substructure"),
        texts.get("settings"),
        texts.get("mep"),
        str(project.root),
        texts.get("architecture"),
    )
    if not isinstance(result, dict) or not result.get("text"):
        problems = (result or {}).get("problems") or []
        raise StepFailure("; ".join(problems) or "The bill could not be measured.")
    # As the bill's editor saves it: in the file's line endings and with its byte order mark.
    write_text(resource, like_file(resource, result["text"]), base_of(resource, current_text))
    step.outputs.append(_relative(project, resource))
    step.status = "ok"
    step.counts = {"changed": changed, "items": len(json.loads(result["text"]).get("items", []))}
    step.message = "BOQ updated"
    return True


# ─────────────────────────────── 8: report ───────────────────────────────


def _report(project: Project, step: StepResult) -> Path:
    result = _handlers().build_report(str(project.root))
    if not isinstance(result, dict):
        raise StepFailure("The report builder returned no result.")
    if result.get("problems"):
        raise StepFailure(" ".join(map(str, result["problems"])))
    if not isinstance(result.get("path"), str) or not result["path"]:
        raise StepFailure("The report builder did not say where it wrote the report.")
    path = Path(result["path"])
    step.outputs.append(_relative(project, path))
    step.status = "ok"
    step.counts = {"pages": result.get("pages"), "warnings": len(result.get("warnings") or [])}
    step.message = "report written"
    return path


# ─────────────────────────────── 9: drawings ───────────────────────────────


def _drawings(
    project: Project, step: StepResult, design_report: dict[str, Any] | None, asked: bool
) -> None:
    from saengine.pipeline.drawings import DrawingsError, generate, list_drawings

    if project.type != "building":
        step.message = "no drawings: a special structure has no building model"
        return
    current = list_drawings(project.root)
    if not asked and not current["sheets"]:
        step.message = "drawings not generated yet (11 Exports, Drawings; or --steps drawings)"
        return
    if not asked and not current["stale"]:
        step.message = "drawings up to date"
        return
    try:
        answer = generate(project.root, design_report=design_report)
    except DrawingsError as error:
        raise StepFailure(str(error)) from error
    for sheet in answer["sheets"]:
        if sheet.get("dxf"):
            step.outputs.append(_relative(project, Path(sheet["dxf"])))
    if answer.get("pdf"):
        step.outputs.append(_relative(project, Path(answer["pdf"])))
    step.status = "ok"
    step.counts = {
        "sheets": len(answer["sheets"]),
        "bbsKg": (answer.get("bbs") or {}).get("total"),
        "warnings": len(answer.get("problems") or []),
    }
    errors = [
        p
        for p in answer.get("problems") or []
        if isinstance(p, dict) and p.get("severity") == "error"
    ]
    step.counts["toResolve"] = len(errors)
    step.message = f"{len(answer['sheets'])} drawing sheets"
    if errors:
        step.message += f" ({len(errors)} check(s) to resolve before issue)"


# ─────────────────────────────── the run ───────────────────────────────


def run_all(
    root: str | Path | Project,
    steps: Iterable[str] | None = None,
    progress: Progress | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> RunAllResult:
    """Run All on the project at ``root`` (its folder or ``.saengine`` file): ``steps`` (ids of
    :data:`STEP_IDS`; default all) in Run All's order. ``progress`` is called at the start of
    each step and with the solver's progress. A step that cannot be done fails; the steps that
    need it (:data:`STEP_NEEDS`) are ``notRun``, the others still run, as in the app.
    ``should_stop``: asked before each step; True stops the run there (and a cancelled RPC
    request stops the step in progress where it checks), the rest are ``notRun`` and the
    result is ``cancelled``."""
    project = root if isinstance(root, Project) else open_project(root)
    # The project's own code packs (02 Project Settings/code-packs) are found while it runs.
    with code_context.project(project.root):
        return _run_all(project, steps, progress, should_stop)


def _run_all(
    project: Project,
    steps: Iterable[str] | None,
    progress: Progress | None,
    should_stop: Callable[[], bool] | None = None,
) -> RunAllResult:
    ahead: list[threading.Thread] = []
    try:
        return _run_steps(project, steps, progress, ahead, should_stop)
    finally:
        # Never left running past Run All (a step that failed before the design, say).
        for thread in ahead:
            thread.join()


def _run_steps(
    project: Project,
    steps: Iterable[str] | None,
    progress: Progress | None,
    ahead: list[threading.Thread],
    should_stop: Callable[[], bool] | None = None,
) -> RunAllResult:
    wanted = normalise_steps(steps)
    analysed = _seismic_design_ahead(project, ahead) if "design" in wanted else None
    # The drawings are drawn when asked for by name, else only to keep a generated set current.
    drawings_asked = steps is not None and "drawings" in wanted
    # The minimum foundation bars are written only by the whole Run All (not by ``check``).
    add_bars = steps is None
    tanks_designed = False
    design_report: dict[str, Any] | None = None

    def do(step: StepResult, report: Callable[[str | None], None]) -> None:
        nonlocal tanks_designed, design_report
        match step.id:
            case "bim":
                _bim(project, step)
            case "derive":
                _derive(project, step)
            case "analysis":
                _analysis(project, step, report, analysed)
            case "ssi":
                _ssi(project, step)
            case "design":
                for thread in ahead:
                    thread.join()
                design_report = _design(project, step)
            case "pushover":
                _pushover(project, step, report)
            case "substructure":
                _substructure(project, step, add_bars)
            case "mep":
                checked = _mep(project, step)
                tanks_designed = bool(checked and "plumbing" in checked)
            case "boq":
                _boq(project, step, tanks_designed)
            case "report":
                _report(project, step)
            case "drawings":
                _drawings(project, step, design_report, drawings_asked)

    return run_steps(project, [StepResult(s) for s in wanted], do, progress, should_stop)
