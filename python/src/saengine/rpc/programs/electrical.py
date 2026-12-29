# SAEngine: Structural Analysis Engine
# Copyright (C) 2026 SAEngine contributors
# SPDX-License-Identifier: AGPL-3.0-only
"""Electrical's JSON-RPC methods (registered by :mod:`saengine.rpc.host`).

- ``mep/electricalReport`` ``{projectRoot, mepText?}`` -> the electrical coordination report
- ``mep/electricalProposeEquipment`` ``{projectRoot, mepText?}`` -> ``{equipment, notes}``
- ``mep/electricalOpenings`` ``{projectRoot, mepText?}`` -> ``{openings, notes}`` still missing
- ``mep/electricalUses`` ``{}`` -> ``{uses}`` the default pack's Table 8.1.17's rows
"""

from __future__ import annotations

from typing import Any

from saengine.jsonable import finite
from saengine.rpc.common import _load_mep_and_context, register_mep_systems
from saengine.rpc.shared import _first_line


def electrical_report(project_root: str, mep_text: str | None = None) -> dict[str, Any]:
    """The electrical report of 7 MEP (``saengine.electrical.report.electrical_report``: demand,
    substation, generator, rooms, risers, trays, lightning protection), JSON-safe; never
    raises."""
    from saengine.electrical.report import electrical_report as report

    try:
        return report(project_root, mep_text)
    except Exception as error:  # noqa: BLE001
        return {"problems": [f"the electrical report failed: {_first_line(error)}"]}


def electrical_propose_equipment(project_root: str, mep_text: str | None = None) -> dict[str, Any]:
    """The electrical equipment SAEngine proposes (07 MEP ``electrical.equipment``, ``sized``):
    ``{equipment, notes}`` or ``{problems}``."""
    result = electrical_report(project_root, mep_text)
    if "equipment" not in result:
        return {"problems": result.get("problems") or ["no electrical report"]}
    return {"equipment": result["equipment"], "notes": result.get("notes", [])}


def electrical_openings(project_root: str, mep_text: str | None = None) -> dict[str, Any]:
    """The openings the risers and trays still need (07 MEP openings no opening of 07 MEP
    already gives): ``{openings, notes}`` or ``{problems}``."""
    result = electrical_report(project_root, mep_text)
    if "openings" not in result and "summary" not in result:
        return {"problems": result.get("problems") or ["no electrical report"]}
    notes = [n for n in result.get("notes", []) if isinstance(n, str) and "opening" in n]
    return {"openings": result.get("openings", []), "notes": notes}


def electrical_uses() -> dict[str, Any]:
    """The code pack's occupancies of minimum load densities (W/m²; the default pack's Part 8 Table 8.1.17
    in the default pack):
    ``{uses: [{key, label, nonAc, ac, source}]}``."""
    from saengine.codes import context as code_context
    from saengine.services.electrical_tables import USES

    return {
        "uses": [
            {"key": u.key, "label": u.label, "nonAc": u.non_ac, "ac": u.ac,
             "source": code_context.source_ref("electrical", "uses")}
            for u in USES.values()
        ]
    }  # fmt: skip


def electrical_cable_size(
    project_root: str | None = None,
    *,
    mode: str = "project",
    design_current_a: float = 32.0,
    length_m: float = 30.0,
    phases: int = 1,
    installation_method: str = "C",
    insulation: str = "PVC",
    conductor: str = "Cu",
    ambient_c: float = 35.0,
    grouped_circuits: int = 1,
    vd_limit_pct: float = 4.0,
    nominal_voltage: float | None = None,
) -> dict[str, Any]:
    """Cable sizing & voltage drop check: project circuit schedule OR standalone calculator."""
    from saengine.codes import context as code_context
    from saengine.codes.report_clauses import in_force

    if mode == "calculator":
        from saengine.electrical.cables import size_cable

        try:
            ctx = (
                in_force(project_root)
                if project_root
                else code_context.using(code_context.pack_for())
            )
            with ctx:
                sized = size_cable(
                    float(design_current_a),
                    float(length_m),
                    phases=int(phases) if int(phases) in (1, 3) else 1,
                    conductor=conductor,
                    insulation=insulation,
                    method=installation_method,
                    ambient_temp=float(ambient_c),
                    grouped_circuits=max(1, int(grouped_circuits)),
                    vd_limit_pct=float(vd_limit_pct),
                    voltage=float(nominal_voltage) if nominal_voltage else None,
                )
            notes = [sized["note"]] if sized.get("note") else []
            return finite({"mode": "calculator", "result": sized, "notes": notes, "problems": []})
        except Exception as error:  # noqa: BLE001
            return {
                "mode": "calculator",
                "result": None,
                "notes": [],
                "problems": [_first_line(error)],
            }

    if not project_root:
        return {
            "mode": "project",
            "boards": [],
            "circuits": [],
            "notes": [],
            "problems": ["No project folder given."],
        }
    from saengine.electrical.report import electrical_report

    try:
        report = electrical_report(project_root)
    except Exception as error:  # noqa: BLE001
        return {
            "mode": "project",
            "boards": [],
            "circuits": [],
            "notes": [],
            "problems": [_first_line(error)],
        }
    boards = list(report.get("boards") or [])
    circuits = [
        {**c, "board": b["id"], "story": b.get("story")}
        for b in boards
        for c in b.get("circuits") or []
    ]
    return finite(
        {
            "mode": "project",
            "boards": boards,
            "circuits": circuits,
            "shortCircuit": report.get("shortCircuit"),
            "failingVd": list(report.get("failingVoltageDrop") or []),
            "notes": list(report.get("notes") or []),
            "problems": list(report.get("problems") or []),
        }
    )


def electrical_lighting(
    project_root: str,
    *,
    luminaire_type: str | None = None,
    maintenance_factor: float | None = None,
    work_plane_m: float | None = None,
    reflectance: str | None = None,
) -> dict[str, Any]:
    """Run lumen-method interior lighting design even when electrical.lighting isn't enabled yet."""
    from saengine.codes.report_clauses import in_force
    from saengine.electrical.lighting import lighting_design
    from saengine.electrical.risers import Frame
    from saengine.library.mep import Electrical, LightingSettings

    try:
        with in_force(project_root) as pack_problems:
            ctx = _load_mep_and_context(project_root)
            mep = ctx["mep"]
            elec = mep.electrical or Electrical()
            base_cfg = elec.lighting or LightingSettings()
            cfg = base_cfg.model_copy(
                update={
                    "enabled": True,
                    **({"luminaireType": luminaire_type} if luminaire_type else {}),
                    **(
                        {"maintenanceFactor": float(maintenance_factor)}
                        if maintenance_factor is not None
                        else {}
                    ),
                    **({"workPlaneM": float(work_plane_m)} if work_plane_m is not None else {}),
                    **({"reflectance": reflectance} if reflectance else {}),
                }
            )
            mep_mod = mep.model_copy(
                update={"electrical": elec.model_copy(update={"lighting": cfg})}
            )
            frame = Frame.of(ctx["bim"], ctx["objects"])
            out = lighting_design(mep_mod, ctx["building"], ctx["rooms"], frame.slab_thickness)
            notes: list[str] = []
            if elec.lighting is None or not elec.lighting.enabled:
                notes.append(
                    "Computed using Lighting Designer defaults (07 MEP electrical.lighting is not yet saved)."
                )
            stories = list((out.get("stories") or {}).values())
            return finite(
                {
                    "rooms": out.get("rooms") or [],
                    "stories": stories,
                    "circuits": out.get("circuits") or [],
                    "luminaireCount": len(out.get("luminaires") or []),
                    "totalKw": round(sum(s.get("kw") or 0.0 for s in stories), 3),
                    "notes": notes,
                    "problems": [*pack_problems, *ctx["problems"]],
                }
            )
    except Exception as error:  # noqa: BLE001
        return {
            "rooms": [],
            "stories": [],
            "circuits": [],
            "notes": [],
            "problems": [_first_line(error)],
        }


def warm() -> None:
    """Imports ahead of the editor's first report."""
    import contextlib

    # Only a head start: when it fails, the report says what is missing.
    with contextlib.suppress(Exception):
        import saengine.electrical.report  # noqa: F401


def register(server: Any) -> None:
    """Adds Electrical's methods."""
    from saengine.rpc.host import _in_worker, _plain

    register_mep_systems(server)

    @server.feature("mep/electricalReport")
    def _electrical_report(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return electrical_report(args["projectRoot"], args.get("mepText"))

    @server.feature("mep/electricalProposeEquipment")
    def _electrical_propose_equipment(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return electrical_propose_equipment(args["projectRoot"], args.get("mepText"))

    @server.feature("mep/electricalOpenings")
    def _electrical_openings(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return electrical_openings(args["projectRoot"], args.get("mepText"))

    @server.feature("mep/electricalUses")
    def _electrical_uses(params: Any) -> dict[str, Any]:
        return electrical_uses()

    # U3: domain engine RPC endpoints exposed through ribbon panels.
    @server.feature("mep/electricalCableSize")
    @_in_worker
    def _mep_electrical_cable_size(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return electrical_cable_size(
            args.get("projectRoot"),
            mode=str(args.get("mode") or "project"),
            design_current_a=float(args.get("designCurrentA") or 32.0),
            length_m=float(args.get("lengthM") or 30.0),
            phases=int(args.get("phases") or 1),
            installation_method=str(args.get("installationMethod") or "C"),
            insulation=str(args.get("insulation") or "PVC"),
            conductor=str(args.get("conductor") or "Cu"),
            ambient_c=float(args.get("ambientC") or 35.0),
            grouped_circuits=int(args.get("groupedCircuits") or 1),
            vd_limit_pct=float(args.get("vdLimitPct") or 4.0),
            nominal_voltage=args.get("nominalVoltage"),
        )

    @server.feature("mep/electricalLighting")
    @_in_worker
    def _mep_electrical_lighting(params: Any) -> dict[str, Any]:
        args = _plain(params)
        return electrical_lighting(
            args["projectRoot"],
            luminaire_type=args.get("luminaireType"),
            maintenance_factor=args.get("maintenanceFactor"),
            work_plane_m=args.get("workPlaneM"),
            reflectance=args.get("reflectance"),
        )
