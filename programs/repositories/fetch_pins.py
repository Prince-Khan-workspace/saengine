# SPDX-License-Identifier: AGPL-3.0-only
"""Fetches the repositories that this program is built from, at the commits of suite.lock.json.

    python scripts/fetch_pins.py

Each goes to ``.pins/<name>``, which git ignores: one commit without its history, and of its files
only ``scripts`` on disk. ``.pins/shell/scripts/split/assemble.py`` reads the others from git, so
the long paths of the workbench are written once, in the assembled tree.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCK = "suite.lock.json"


class PinError(Exception):
    """Something the caller must put right; its text says what."""


def git(folder: Path, *args: str) -> str:
    run = subprocess.run(
        ["git", "-C", str(folder), *args], capture_output=True, check=False, encoding="utf-8"
    )
    if run.returncode:
        raise PinError(f"git {args[0]} failed in {folder}: {run.stderr.strip()}")
    return run.stdout.strip()


def fetch(folder: Path, url: str, commit: str) -> bool:
    """Checks ``commit`` of ``url`` out in ``folder``; False when it was there already."""
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise PinError(f"{LOCK}: {commit} is not a full commit id.")
    if not url.startswith("https://"):
        raise PinError(f"{LOCK}: {url} is not an https address.")
    if (folder / ".git").exists():
        if edited := git(folder, "status", "--porcelain"):
            raise PinError(f"Files in {folder} were edited; make the change in saengine:\n{edited}")
        if git(folder, "rev-parse", "--revs-only", "HEAD") == commit:
            return False
    else:
        folder.mkdir(parents=True, exist_ok=True)
        git(folder, "init", "--quiet")
        git(folder, "config", "core.autocrlf", "false")
        git(folder, "sparse-checkout", "set", "--cone", "scripts")
    git(folder, "fetch", "--quiet", "--no-tags", "--depth=1", url, commit)
    if (got := git(folder, "rev-parse", "FETCH_HEAD^{commit}")) != commit:
        raise PinError(f"{url} gave {got} for {commit}.")
    git(folder, "checkout", "--quiet", "--detach", commit)
    return True


def fetch_all(root: Path = ROOT) -> None:
    lock = json.loads((root / LOCK).read_text(encoding="utf-8"))
    pins = root / ".pins"
    pins.mkdir(exist_ok=True)
    (pins / ".gitignore").write_text("*\n", encoding="utf-8")
    for name, pin in lock["repositories"].items():
        if name != lock["program"]:
            new = fetch(pins / name, pin["repository"], pin["commit"])
            print(f"{name} {pin['commit']} {'fetched' if new else 'was there'}")


if __name__ == "__main__":
    try:
        fetch_all()
    except PinError as error:
        sys.exit(str(error))
