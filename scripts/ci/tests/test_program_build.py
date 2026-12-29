# SPDX-License-Identifier: AGPL-3.0-only
"""Tests of the build scripts in the tree of one program of the suite: what differs from the
single app comes from its program.json and split.json.

python -m pytest -q scripts/ci/tests
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
SOURCES = REPO / "scripts/installer/copyleft-sources.json"
URL = "https://github.com/Prince-Khan-workspace/saengine"


def load(path: str):
    spec = importlib.util.spec_from_file_location(Path(path).stem + "_program", REPO / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


notices = load("scripts/installer/write_notices.py")
release = load("scripts/ci/release.py")


def tree(folder: Path, program: str, commits: dict[str, str], modified: bool = False) -> Path:
    folder.mkdir()
    text = (REPO / f"programs/{program}/program.json").read_text(encoding="utf-8")
    (folder / "program.json").write_text(text, encoding="utf-8")
    source = {"repository": URL, "commit": commits["core"], "modified": modified}
    split = {"program": program, "source": source, "commits": commits}
    (folder / "split.json").write_text(json.dumps(split), encoding="utf-8")
    return folder


def header(folder: Path, dists: set[str]) -> str:
    return notices.program_header(folder, "0.1.0", "3.12.10", dists, SOURCES, "The-sources")


def test_notices_of_soil_name_only_what_it_ships(tmp_path: Path) -> None:
    folder = tree(tmp_path / "soil", "soil", {"core": "a" * 40, "shell": "a" * 40})
    text = header(folder, {"saengine", "opensees-studio", "pyproj", "numpy"})
    assert text.startswith("SAEngine Soil 0.1.0 - third-party notices\n")
    assert URL in text and f"(commit {'a' * 40})" in text and "--program soil" in text
    assert "Electron: its licence" in text and "resources/python" in text
    assert "PROJ 9.8" in text and "opensees-studio are AGPL-3.0" in text
    for other in ("OpenSeesPy", "wntr", "FreeCAD", "gmsh", "viewer bundles", "The-sources"):
        assert other not in text, other


def test_notices_of_the_hubs_engine(tmp_path: Path) -> None:
    folder = tree(tmp_path / "hub", "hub", {"core": "a" * 40, "hub": "b" * 40}, modified=True)
    text = header(folder, {"saengine", "cytriangle", "shapely"})
    assert f"commits core {'a' * 40}, hub {'b' * 40}, with uncommitted changes" in text
    assert "Code - OSS" not in text and "1. A self-contained CPython 3.12.10" in text
    assert "cytriangle 3.0.2: LGPL-3.0" in text and "in the folder The-sources" in text
    assert "GEOS" in text and "gmsh" not in text


def test_notices_of_a_program_built_from_pins_name_every_repository(tmp_path: Path) -> None:
    commits = {"core": "a" * 40, "shell": "b" * 40, "soil": "c" * 40}
    folder = tree(tmp_path / "soil", "soil", commits)
    split = json.loads((folder / "split.json").read_text(encoding="utf-8"))
    split["source"] = {"repository": f"{URL}-soil", "commit": "c" * 40, "modified": False}
    split["repositories"] = {name: f"{URL}-{name}" for name in commits}
    (folder / "split.json").write_text(json.dumps(split), encoding="utf-8")
    text = header(folder, {"saengine"})
    for name, commit in commits.items():
        assert f"    {URL}-{name} (commit {commit})\n" in text
    assert f"In a checkout of {URL}-soil at its commit\n    python scripts/fetch_pins.py\n" in text
    assert ".pins/shell/scripts/split/assemble.py --program soil --checkout . --out" in text
    assert "--commit <commit>" not in text and "{" not in text


def test_single_apps_header_has_every_note() -> None:
    for note in notices.NOTES.values():
        assert notices.HEADER.count(note) == 1


@pytest.mark.parametrize("program", ["soil", "hub"])
def test_a_program_lists_modules_and_extensions_that_exist(program: str) -> None:
    text = (REPO / f"programs/{program}/program.json").read_text(encoding="utf-8")
    definition = json.loads(text)
    for name in definition["python"]["modules"]:
        if name.startswith("saengine."):
            place = REPO / "python/src" / name.replace(".", "/")
            assert place.with_suffix(".py").is_file() or (place / "__init__.py").is_file(), name
    for name in definition["extensions"]:
        assert (REPO / f"workbench/extensions/{name}/package.json").is_file(), name
    for name in definition["viewers"]:
        assert (REPO / f"packages/{name}/package.json").is_file(), name


def test_notices_of_a_window_have_the_licences_that_no_file_has(tmp_path: Path) -> None:
    folder = tree(tmp_path / "soil", "soil", {"core": "a" * 40})
    (folder / "workbench").mkdir()
    package = folder / "workbench/package.json"
    shutil.copy(REPO / "workbench/package.json", package)
    version = json.loads(package.read_text(encoding="utf-8"))["dependencies"][notices.COPILOT_SDK]
    head, text = header(folder, {"saengine"}), "".join(notices.program_window_section(folder))
    assert "LICENSE.electron.txt" not in head and 'under "GitHub Copilot SDK"' in head
    assert "Copyright (c) Electron contributors\nCopyright (c) 2013-2020 GitHub Inc.\n" in text
    assert f"GitHub Copilot SDK {version} " in text and "\nCopyright GitHub, Inc.\n" in text
    assert text.count("Permission is hereby granted") == 2 and "{" not in text

    package.write_text('{"dependencies": {}}', encoding="utf-8")
    assert "Copilot" not in header(folder, {"saengine"})
    assert len(notices.program_window_section(folder)) == 1
    hub = tree(tmp_path / "hub", "hub", {"core": "a" * 40})
    assert notices.program_window_section(hub) == []


@pytest.mark.skipif(not shutil.which("powershell"), reason="needs Windows PowerShell")
def test_the_engine_build_replaces_only_folders_it_made(tmp_path: Path) -> None:
    folder = tree(tmp_path / "hub", "hub", {"core": "a" * 40})
    work, out = tmp_path / "work", tmp_path / "out"
    mine = work / "python/mine.txt"
    mine.parent.mkdir(parents=True)
    mine.write_text("not committed", encoding="utf-8")

    def build() -> str:
        script = REPO / "scripts/installer/build-engine.ps1"
        command = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script)]
        command += ["-Tree", str(folder), "-OutDir", str(out), "-WorkDir", str(work)]
        done = subprocess.run(command, check=False, capture_output=True, text=True, timeout=120)
        assert done.returncode != 0
        return "".join((done.stdout + done.stderr).split())

    assert "Refusingtowritein" in build()
    assert mine.is_file() and not out.exists()

    # Its own folder is taken: it gets as far as the download, which is a wrong file here.
    (work / ".saengine-engine").write_text("", encoding="ascii")
    bundle = (REPO / "scripts/installer/bundle-python.ps1").read_text(encoding="utf-8")
    archive = work / "cache" / re.search(r"\$PbsAsset = '(.+)'", bundle)[1]
    archive.parent.mkdir()
    archive.write_bytes(b"wrong")
    assert "SHA-256mismatch" in build()
    assert (out / ".saengine-engine").is_file()


@pytest.mark.parametrize("ships", [False, True])
def test_release_files_of_a_program(tmp_path: Path, ships: bool) -> None:
    folder = tree(tmp_path / "soil", "soil", {"core": "a" * 40})
    (folder / "workbench").mkdir()
    product = {"saengineUpdate": {"setupName": "SAEngine-Soil"}}
    (folder / "workbench/product.json").write_text(json.dumps(product), encoding="utf-8")
    sample = folder / release.SAMPLE
    sample.mkdir(parents=True)
    (sample / "Sample.saengine").write_text("{}", encoding="utf-8")
    name = "SAEngine-Soil-x64-user-setup-0.1.0.exe"
    (folder / "dist").mkdir()
    (folder / "dist" / name).write_bytes(b"setup")
    digest = hashlib.sha256(b"setup").hexdigest()
    (folder / "dist" / f"{name}.sha256").write_text(f"{digest} *{name}\n", encoding="ascii")
    out = tmp_path / "out/assets"
    with pytest.raises(release.ReleaseError, match="THIRD_PARTY_NOTICES"):
        release.collect_assets("", "0.1.0", out, repo=folder)
    (folder / "VSCode-win32-x64").mkdir()
    # The gate test's newer setup is built in the same tree afterwards.
    sources = "SAEngine-Soil-0.1.1-third-party-sources"
    text = header(folder, {"saengine", "gmsh"} if ships else {"saengine"})
    text = text.replace("The-sources", sources)
    assert (sources in text) == ships
    (folder / "VSCode-win32-x64/THIRD_PARTY_NOTICES.txt").write_text(text, encoding="utf-8")
    expected = [name, f"{name}.sha256", "Sample.Frame.zip"]
    if ships:
        with pytest.raises(release.ReleaseError, match="third-party-sources is missing"):
            release.collect_assets("", "0.1.0", out, repo=folder)
        published = folder / "dist/SAEngine-Soil-0.1.0-third-party-sources"
        published.mkdir()
        (published / "README.txt").write_text("sources", encoding="utf-8")
        expected.insert(2, f"{published.name}.zip")
    assets, notes = release.collect_assets("", "0.1.0", out, repo=folder)
    assert [a.name for a in assets] == expected
    text = notes.read_text(encoding="utf-8")
    assert name in text and digest in text and "EnergyPlus" not in text
