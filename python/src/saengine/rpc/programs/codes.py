# SAEngine: Structural Analysis Engine
# Copyright (C) 2026 SAEngine contributors
# SPDX-License-Identifier: AGPL-3.0-only
"""Codes' JSON-RPC methods (registered by :mod:`saengine.rpc.host`)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from saengine.jsonable import finite
from saengine.rpc.common import register_soil_sources, register_validation, soil_sources
from saengine.rpc.shared import _first_line, _read_text


def settings_hazard_summary(project_root: str) -> dict[str, Any]:
    """Derived seismic & wind parameters, soil sources, and available online hazard providers."""
    from saengine.geo import hazard_lookup
    from saengine.library.settings import ProjectSettings, default_project_settings, derived

    root = Path(project_root)
    settings_text = _read_text(root / "02 Project Settings/project-settings.json")
    soil_text = _read_text(root / "01 Soil Report/soil-report.json")
    notes: list[str] = []
    problems: list[str] = []
    try:
        if settings_text:
            try:
                settings = ProjectSettings.model_validate_json(settings_text)
            except Exception as exc:  # noqa: BLE001
                problems.append(f"Project settings validation: {_first_line(exc)}")
                settings = default_project_settings()
        else:
            settings = default_project_settings()
            notes.append(
                "Using default project settings (02 Project Settings/project-settings.json not found)."
            )
        der = derived(settings)
        sources = soil_sources(soil_text, settings_text)
        offers = hazard_lookup.offers(settings_text, soil_text, str(root))
        return finite(
            {
                "derived": der,
                "sources": sources,
                "offers": offers,
                "notes": notes,
                "problems": problems,
            }
        )
    except Exception as error:  # noqa: BLE001
        return {
            "derived": {},
            "sources": {},
            "offers": {},
            "notes": notes,
            "problems": [_first_line(error)],
        }


def settings_towns(project_root: str | None = None) -> dict[str, Any]:
    """List towns from the active code pack's hazard tables (seismic zone Z and wind speed V)."""
    from saengine.codes.report_clauses import in_force
    from saengine.geo import towns

    try:
        ctx = in_force(project_root) if project_root else None
        if ctx is not None:
            with ctx as pack_problems:
                rows = towns.towns()
                return finite({"towns": rows, "problems": list(pack_problems)})
        return finite({"towns": towns.towns(), "problems": []})
    except Exception as error:  # noqa: BLE001
        return {"towns": [], "problems": [_first_line(error)]}


def register(server: Any) -> None:
    """Adds Codes' methods."""
    from saengine.rpc.host import _plain

    register_validation(server)
    register_soil_sources(server)

    @server.feature("settings/hazardSummary")
    def _settings_hazard_summary(params: Any) -> dict[str, Any]:
        return settings_hazard_summary(_plain(params)["projectRoot"])

    @server.feature("settings/towns")
    def _settings_towns(params: Any) -> dict[str, Any]:
        return settings_towns((_plain(params) or {}).get("projectRoot"))
