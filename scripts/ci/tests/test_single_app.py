# SPDX-License-Identifier: AGPL-3.0-only
"""Tests of what only the single app's repository has: its workflows, the check of the verification
pack and its setup name. The tests of the scripts that every program gets are in test_ci_scripts.py.

python -m pytest -q scripts/ci/tests
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
CI = REPO / "scripts" / "ci"


def load(path: Path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[path.stem] = module
    spec.loader.exec_module(module)
    return module


checker = load(CI / "check_verification.py")


def test_setup_name() -> None:
    release = load(CI / "release.py")
    assert release.setup_name(release.REPO) == "SAEngine"


# ── check_verification.py ───────────────────────────────────────────────────────────────────


def case(case_id: str, *quantities: tuple[str, bool], error: str | None = None) -> dict:
    return {
        "id": case_id,
        "error": error,
        "pass": all(ok for _, ok in quantities),
        "quantities": [
            {"name": n, "pass": ok, "saengine": 1, "reference": 1, "ratio": 1.0, "tolerance": 0.01}
            for n, ok in quantities
        ],
    }


def test_expected_failure_list_matches_the_test() -> None:
    assert checker.load_expected() == checker.known_issues_of_test()


def test_known_failures_pass_the_check() -> None:
    expected = {"A9": {"tip a", "tip b"}}
    pack = {"cases": [case("A1", ("x", True)), case("A9", ("tip a", False), ("tip b", False))]}
    assert checker.check(pack, expected, expected) == ([], [])


def test_regressions_and_fixes_are_reported() -> None:
    expected = {"A9": {"tip a"}, "Z1": {"gone"}}
    pack = {
        "cases": [
            case("A1", ("x", False)),
            case("A2", ("y", True), error="boom"),
            case("A9", ("tip a", True)),
        ]
    }
    errors, notices_ = checker.check(pack, expected, {"A9": {"tip a"}})
    assert len(errors) == 4  # the lists differ, A1 fails, A2 errors, Z1 is stale
    assert any("A1" in e for e in errors) and any("boom" in e for e in errors)
    assert any("Z1" in e and "stale" in e for e in errors)
    assert any("now passes" in n for n in notices_)
    assert not any("Z1" in n for n in notices_)


def test_a_stale_case_alone_fails_the_check() -> None:
    expected = {"A9": {"tip a"}}
    pack = {"cases": [case("A1", ("x", True))]}
    errors, _ = checker.check(pack, expected, expected)
    assert errors and "A9" in errors[0]


def test_verification_step_does_not_stop_the_job() -> None:
    """The pack exits 1 while A9 fails; CI must leave the decision to the checker."""
    import yaml

    workflow = yaml.safe_load((REPO / ".github" / "workflows" / "ci.yml").read_text("utf-8"))
    steps = workflow["jobs"]["python"]["steps"]
    names = [s.get("name") for s in steps]
    pack = steps[names.index("Verification pack (quick run)")]
    check = steps[names.index("Check the verification pack against the expected failures")]
    assert pack["run"].rstrip().endswith("|| true") or pack.get("continue-on-error")
    assert "if" not in check or "always()" in check["if"]


# ── the workflows ───────────────────────────────────────────────────────────────────────────


def test_workflows_are_well_formed() -> None:
    pytest.importorskip("yaml")
    workflows = load(CI / "check_workflows.py")
    files = sorted((REPO / ".github" / "workflows").glob("*.yml"))
    assert [f.name for f in files] == ["ci.yml", "release.yml"]
    assert [p for f in files for p in workflows.check_workflow(f)] == []
