# SAEngine: Structural Analysis Engine
# Copyright (C) 2026 SAEngine contributors
# SPDX-License-Identifier: AGPL-3.0-only
"""The JSON-RPC methods that belong to no one program: the visual
programs and design studies, the office server's client, the assistant's code search, new projects
and the verification cases (registered by :mod:`saengine.rpc.host`).

- ``ai/searchCode`` ``{query, projectRoot?, limit?, docs?}`` -> ``{pack, query, found, passages,
  note}``: the code pack's passages (and the manual's) that best match a question, each with
  its clauses, for the AI assistant's code Q&A (``saengine.ai.knowledge``; in a worker thread)
- ``library/generateBuilding`` ``{spec, destParent, name?, overwrite?, site?}`` -> a new building
  project generated from its grids and storeys (``{root, name, notes, summary, settingsPatch,
  files}`` or ``{error}``; ``saengine.project.new_building``; in a worker thread)
- ``office/submit`` ``{projectRoot, server, token, steps?}`` -> ``{id}``, ``office/status`` /
  ``office/cancel`` ``{id}``, ``office/info`` ``{server, token}`` (``saengine.office.client``; only
  the server given is contacted)
- ``graph/nodeTypes``, ``graph/list`` / ``graph/create`` ``{projectRoot, name?}``, ``graph/check``
  ``{graph}``, ``graph/run`` ``{graph|path, projectRoot?, until?}`` (``saengine.automation.graph``)
- ``studies/list|start|status|cancel|apply`` ``{projectRoot, study|id, variant?}``
  (``saengine.automation.studies``)
"""

from __future__ import annotations

import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from saengine.jsonable import finite
from saengine.rpc.common import _pack_guard, _panel_json
from saengine.rpc.shared import _first_line


def ai_search_code(
    query: str, project_root: str | None = None, limit: int = 8, docs: bool = True
) -> dict[str, Any]:
    """The passages of the code pack in force (and the manual) that best match ``query``, each
    with its clauses (``saengine.ai.knowledge.search_code``): ``{pack, query, found, passages,
    note}``. The AI assistant answers code questions only from these; ``found`` False means the
    pack does not cover the question."""
    from saengine.ai.knowledge import search_code

    if not isinstance(query, str) or not query.strip():
        return {"ok": False, "message": "query is empty", "problems": ["query is empty"]}
    return search_code(query, project_root, limit, include_docs=docs)


def new_building(
    spec: dict[str, Any],
    dest_parent: str,
    name: str | None = None,
    overwrite: bool = False,
    site: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Integrator glue: a new building project from a grid and storeys
    (``saengine.project.new_building.create_building``, the generator of
    ``saengine.library.generator``): ``{root, name, notes, summary, settingsPatch, files}``, or
    ``{error}`` when the spec is not valid or the folder holds files already. ``site``: the soil
    report's site the new project starts with (its plot, the grid aligned with it)."""
    from saengine.project.new_building import NewBuildingError, create_building

    try:
        return create_building(spec, dest_parent, name, overwrite, site)
    except NewBuildingError as error:
        return {"error": str(error), "notes": []}


def verification_cases() -> dict[str, Any]:
    """List SAEngine verification benchmark cases."""
    from saengine.verification.cases import CASES

    return {
        "cases": [
            {
                "id": c.id,
                "title": c.title,
                "category": c.category,
                "fast": bool(getattr(c, "fast", False)),
                "description": c.description,
            }
            for c in CASES
        ]
    }


def verification_run(
    *,
    out_dir: str | None = None,
    ids: list[str] | None = None,
    fast_only: bool = True,
    pdf: bool = True,
) -> dict[str, Any]:
    """Run selected/fast verification cases and optionally compile ``verification-manual.pdf``."""
    from saengine.verification.run import _clean, render_pdf, run_all, write_json

    warnings: list[str] = []
    try:
        target_dir = Path(out_dir) if out_dir else Path(tempfile.mkdtemp(prefix="saengine-verify-"))
        target_dir.mkdir(parents=True, exist_ok=True)
        work_dir = target_dir / "work"
        cleaned_ids = [s.strip() for s in (ids or []) if s and s.strip()] or None
        data = _clean(
            run_all(work_dir, cleaned_ids, fast_only=bool(fast_only and cleaned_ids is None))
        )
        json_path = write_json(data, target_dir / "verification.json")
        pdf_path: str | None = None
        if pdf:
            try:
                pdf_bytes, typst_warnings = render_pdf(data)
                warnings.extend(typst_warnings)
                out_pdf = target_dir / "verification-manual.pdf"
                out_pdf.write_bytes(pdf_bytes)
                pdf_path = str(out_pdf)
            except Exception as pdf_err:  # noqa: BLE001
                warnings.append(f"PDF rendering skipped/failed: {_first_line(pdf_err)}")
        return finite(
            {
                "meta": data.get("meta") or {},
                "summary": data.get("summary") or {},
                "cases": data.get("cases") or [],
                "jsonPath": str(json_path),
                "pdfPath": pdf_path,
                "warnings": warnings,
                "problems": [],
            }
        )
    except Exception as error:  # noqa: BLE001
        return {
            "meta": {},
            "summary": {},
            "cases": [],
            "jsonPath": None,
            "pdfPath": None,
            "warnings": warnings,
            "problems": [_first_line(error)],
        }


@_pack_guard
def studies_batch_check(project_root: str) -> dict[str, Any]:
    """List SAEngine batch editing actions and check completeness across all 11 project folders."""
    from saengine import actions

    root = Path(project_root)
    notes: list[str] = []
    act_list = actions.list_actions()
    folders = [
        "01 Soil Report",
        "02 Project Settings",
        "03 Materials",
        "04 Objects",
        "05 Floor Plan",
        "06 BIM",
        "07 MEP",
        "08 FEM",
        "09 Substructure",
        "10 BOQ",
        "11 Exports",
    ]
    rows = [
        {
            "folder": f,
            "present": (root / f).is_dir(),
            "files": len(list((root / f).glob("*"))) if (root / f).is_dir() else 0,
        }
        for f in folders
    ]
    return _panel_json(
        {
            "summary": {
                "availableActions": len(act_list),
                "foldersPresent": sum(1 for r in rows if r["present"]),
                "totalFolders": len(rows),
            },
            "folders": rows,
            "notes": notes,
        }
    )


@_pack_guard
def studies_verification_status(project_root: str) -> dict[str, Any]:
    """List benchmark verification manual suites and check cached verification outputs."""

    root = Path(project_root)
    notes: list[str] = []
    cases_res = verification_cases()
    cases = cases_res.get("cases", []) if isinstance(cases_res, dict) else []
    report_dir = root / "11 Exports/Report"
    has_manual = any(report_dir.glob("*verif*")) if report_dir.is_dir() else False
    return _panel_json(
        {
            "summary": {"benchmarkCases": len(cases), "cachedManualExport": has_manual},
            "cases": cases[:40],
            "notes": notes,
        }
    )


def part_statuses(project_root: str) -> dict[str, Any] | None:
    """The sidebar's status of each part, recorded in an archive's manifest (as the CLI does)."""
    from saengine.pipeline.status import part_statuses
    from saengine.project.folder import ProjectError, open_project

    try:
        project = open_project(project_root)
        return {s.part: s.to_json() for s in part_statuses(project)}
    except (ProjectError, OSError, ValueError):
        return None


def register(server: Any) -> None:
    """Adds the single app's own methods."""
    from saengine.rpc.host import _in_worker, _plain, _versions_worker

    @server.feature("ai/searchCode")
    @_in_worker
    def _ai_search_code(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return ai_search_code(
            args["query"],
            args.get("projectRoot"),
            args.get("limit") or 8,
            args.get("docs") is not False,
        )

    @server.feature("library/generateBuilding")
    @_in_worker
    def _new_building(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return new_building(
            args["spec"],
            args["destParent"],
            args.get("name"),
            bool(args.get("overwrite")),
            args.get("site"),
        )

    def office_call(work: Callable[[dict[str, Any]], Any]) -> Callable[[Any], Any]:
        def run(params: Any) -> Any:
            from saengine.office.client import OfficeError

            try:
                return work(_plain(params))
            except OfficeError as error:
                return {"ok": False, "code": error.code, "message": str(error)}
            except (KeyError, OSError, ValueError) as error:
                return {"ok": False, "code": "failed", "message": str(error)}

        return run

    @server.feature("office/submit")
    @_in_worker
    def _office_submit(params: Any) -> Any:
        from saengine.office import client

        return office_call(
            lambda a: client.start_background(
                str(a["projectRoot"]), str(a["server"]), str(a["token"]), a.get("steps")
            )
        )(params)

    @server.feature("office/status")
    def _office_status(params: Any) -> Any:
        from saengine.office import client

        return office_call(lambda a: client.background_status(str(a["id"])))(params)

    @server.feature("office/cancel")
    def _office_cancel(params: Any) -> Any:
        from saengine.office import client

        return office_call(lambda a: client.background_cancel(str(a["id"])))(params)

    @server.feature("office/info")
    @_in_worker
    def _office_info(params: Any) -> Any:
        from saengine.office import client

        return office_call(lambda a: client.rpc(str(a["server"]), str(a["token"]), "office/info"))(
            params
        )

    @server.feature("graph/nodeTypes")
    def _graph_node_types(params: Any) -> dict[str, Any]:
        from saengine.automation.graph import node_types

        return node_types()

    @server.feature("graph/list")
    def _graph_list(params: Any) -> dict[str, Any]:
        from saengine.automation.graph import list_graphs

        return list_graphs(_plain(params)["projectRoot"])

    @server.feature("graph/create")
    def _graph_create(params: Any) -> dict[str, Any]:
        from saengine.automation.graph import GraphError, create_graph

        args = _plain(params)
        try:
            return create_graph(args["projectRoot"], str(args.get("name") or "Graph"))
        except (GraphError, OSError) as error:
            return {"error": str(error)}

    @server.feature("graph/check")
    def _graph_check(params: Any) -> dict[str, Any]:
        from saengine.automation.graph import check_graph

        return {"problems": check_graph(_plain(params)["graph"])}

    @server.feature("graph/run")
    @_in_worker  # may run Run All's steps (minutes)
    def _graph_run(params: Any) -> dict[str, Any]:
        from saengine.automation.graph import rpc_run

        return rpc_run(_plain(params))

    def study_call(work: Callable[[dict[str, Any]], Any]) -> Callable[[Any], Any]:
        def run(params: Any) -> Any:
            from saengine.automation.studies import StudyError

            try:
                return work(_plain(params))
            except (StudyError, KeyError, OSError) as error:
                return {"error": str(error)}

        return run

    @server.feature("studies/list")
    def _studies_list(params: Any) -> Any:
        from saengine.automation import studies

        return study_call(lambda a: studies.list_studies(a["projectRoot"]))(params)

    @server.feature("studies/start")
    def _studies_start(params: Any) -> Any:
        from saengine.automation import studies

        return study_call(lambda a: studies.start(a["projectRoot"], a["study"]))(params)

    @server.feature("studies/status")
    def _studies_status(params: Any) -> Any:
        from saengine.automation import studies

        return study_call(lambda a: studies.status(a["projectRoot"], str(a["id"])))(params)

    @server.feature("studies/cancel")
    def _studies_cancel(params: Any) -> Any:
        from saengine.automation import studies

        return study_call(lambda a: studies.cancel(a["projectRoot"], str(a["id"])))(params)

    @server.feature("studies/apply")
    @_versions_worker
    def _studies_apply(args: dict[str, Any]) -> Any:
        from saengine.automation import studies

        return study_call(
            lambda a: studies.apply_variant(
                a["projectRoot"], str(a["id"]), str(a["variant"]), a.get("author")
            )
        )(args)

    @server.feature("verification/cases")
    def _verification_cases(params: Any) -> dict[str, Any]:
        return verification_cases()

    @server.feature("verification/run")
    @_in_worker
    def _verification_run(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return verification_run(
            out_dir=args.get("outDir"),
            ids=args.get("ids"),
            fast_only=bool(args.get("fastOnly", True)),
            pdf=bool(args.get("pdf", True)),
        )

    @server.feature("studies/batchCheck")
    def _studies_batch_check(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return studies_batch_check(args["projectRoot"])

    @server.feature("studies/verificationStatus")
    def _studies_verification_status(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return studies_verification_status(args["projectRoot"])
