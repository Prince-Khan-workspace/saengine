# SAEngine: Structural Analysis Engine
# Copyright (C) 2026 SAEngine contributors
# SPDX-License-Identifier: AGPL-3.0-only
"""Each program's JSON-RPC methods stand on their own (docs/app-split-plan.md): with only its own
file of ``saengine.rpc.programs`` and the other programs' modules impossible to import, the engine
starts and serves the shared methods and the program's."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).parents[2]
#: Every method of the single app, by the file that serves it.
METHODS = json.loads((REPO / "python/tests/data/rpc-methods.json").read_text(encoding="utf-8"))
PROGRAMS = sorted(set(METHODS) - {"shared"})


def _serve(program: str) -> None:
    """Prints the methods of an engine that has only ``program`` (run in a process of its own)."""
    spec = importlib.util.spec_from_file_location(
        "check_imports", REPO / "scripts/ci/check_imports.py"
    )
    rule = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(rule)
    mine = rule.owner(f"rpc.programs.{program}")

    class Blocked:
        def find_spec(self, name: str, path=None, target=None) -> None:
            package, _, module = name.partition(".")
            if package == "saengine" and rule.owner(module) not in (rule.SHARED, mine):
                raise ModuleNotFoundError(f"{name} is not part of {program}", name=name)

    sys.meta_path.insert(0, Blocked())
    from saengine.rpc import host, programs

    own = importlib.import_module(f"saengine.rpc.programs.{program}")
    programs.installed = lambda: [own]
    served = host.create_server().protocol.fm.features
    if hasattr(own, "warm"):
        own.warm()
    print(json.dumps(sorted(served)))


def test_every_program_file_is_listed() -> None:
    from saengine.rpc import programs

    assert sorted(p.__name__.rpartition(".")[2] for p in programs.installed()) == PROGRAMS


@pytest.mark.parametrize("program", PROGRAMS)
def test_a_program_serves_its_own_methods_alone(program: str) -> None:
    run = subprocess.run(
        [sys.executable, __file__, program], capture_output=True, text=True, check=False
    )
    assert run.returncode == 0, run.stderr[-3000:]
    assert json.loads(run.stdout) == sorted({*METHODS["shared"], *METHODS[program]})


if __name__ == "__main__":
    _serve(sys.argv[1])
