"""The calculations two programs share: the copies and re-exports that must stay the same."""

from __future__ import annotations

from importlib import import_module


def test_the_listed_verification_cases_are_the_cases():
    from saengine.library.verification_cases import cases
    from saengine.verification.cases import CASES

    fields = ("id", "title", "category", "description", "fast")
    listed = [tuple(getattr(case, f) for f in fields) for case in cases()]
    assert listed == [tuple(getattr(case, f) for f in fields) for case in CASES], (
        "Write python/src/saengine/library/data/verification-cases.json again from CASES."
    )


def test_the_names_that_moved_are_the_same_objects():
    from saengine.design import steel_members
    from saengine.drawings.sheets import model, steel
    from saengine.fabrication import export, nc_export
    from saengine.pipeline import (
        detailing_inputs,
        drawings,
        exports,
        ifc_export,
        run_state,
    )

    assert model.SteelMember is steel_members.SteelMember
    assert steel.steel_members is steel_members.steel_members
    assert export.export_nc is nc_export.export_nc
    assert drawings.DrawingsError is detailing_inputs.DrawingsError
    assert exports.ExportError is ifc_export.ExportError
    # The package's "run_all" is the function: the module is asked for by name.
    run_all = import_module("saengine.pipeline.run_all")
    assert run_all.derivation_state is run_state.derivation_state
