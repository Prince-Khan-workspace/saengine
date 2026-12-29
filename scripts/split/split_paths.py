# SPDX-License-Identifier: AGPL-3.0-only
"""Which program of the suite a file belongs to, read from paths.json (docs/app-split-plan.md).

An entry is a file, a folder ending in "/", or the start of a path ending in "*"; the longest entry
that matches a file decides. The groups are the shared ``core`` and ``shell``, the 3D view of the
programs that show it (``viewer3d``), one per program that is built on its own, and ``saengine`` for
what only the single app has.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from pathlib import Path

LIST = Path(__file__).with_name("paths.json")
SINGLE_APP = "saengine"
MUST_BE_LISTED = "mustBeListed"


class UnknownFile(ValueError):
    """A file that no entry covers, or that needs an entry of its own and has none."""


def matches(entry: str, path: str) -> bool:
    if entry.endswith("*"):
        return path.startswith(entry[:-1])
    return path.startswith(entry) if entry.endswith("/") else path == entry


class PathList:
    def __init__(self, data: dict) -> None:
        self.programs: dict[str, list[str]] = data["programs"]
        self.paths: dict[str, list[str]] = data["paths"]
        self.old: dict[str, list[str]] = data.get("old", {})
        self._entries: dict[str, str] = {}
        for groups in (self.paths, self.old, {MUST_BE_LISTED: data.get(MUST_BE_LISTED, [])}):
            for group, entries in groups.items():
                for entry in entries:
                    if entry in self._entries:
                        raise ValueError(f"{entry} is listed twice")
                    self._entries[entry] = group
        # The longest first: "a/b*" and "a/bc" both beat "a/".
        self._order = sorted(self._entries, key=lambda e: len(e.rstrip("*")), reverse=True)

    def owner(self, path: str) -> str:
        """The group that ``path`` (from the root, with forward slashes) belongs to."""
        entry = next((e for e in self._order if matches(e, path)), None)
        if entry is None or self._entries[entry] == MUST_BE_LISTED:
            raise UnknownFile(f"{path} belongs to no program: add it to scripts/split/paths.json")
        return self._entries[entry]

    def files(self, program: str, paths: Iterable[str]) -> list[str]:
        """Those of ``paths`` that are in the tree of ``program``."""
        groups = set(self.programs[program])
        return [path for path in paths if self.owner(path) in groups]


def load(file: Path = LIST) -> PathList:
    return PathList(json.loads(file.read_text(encoding="utf-8")))
