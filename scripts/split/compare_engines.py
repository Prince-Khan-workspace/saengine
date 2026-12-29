# SPDX-License-Identifier: AGPL-3.0-only
"""Compares the engine of an assembled tree with the full engine of this checkout.

    python scripts/split/compare_engines.py --program fem --tree <folder>
        --project <folder> --work <folder>

Both engines (``python -m saengine.rpc``) get the same calls on a fresh copy of the project at the
same place: every method of the program (python/tests/data/rpc-methods.json), then every ribbon
function whose module the tree has. The answers and the files written must be the same. The tree's
engine runs without the packages its pyproject.toml does not ask for, and what it asks for in vain
is listed. What differs is run a second time in the full engine: if that differs from itself too
(a time, a temporary name), it is listed as unstable and not as a fault.

A program writes only its own parts (saengine.project.ownership): an answer that refuses to change
another program's part is listed apart, and so is every file the tree's engine wrote in the folder
of a part that is not the program's (11 Exports takes every program's output). A main file of such a part is a fault, unless the program's
"mayEdit" names values in it.

A method gets the usual parameters (GENERAL). The ones that need others are in
``programs/<id>/engine-calls.json``: ``{"calls": [[method, {parameters}], ...], "skip": {method:
reason}, "files": {path: text}}``, called in that order before the rest, with the files written
first. In it ``$ROOT``, ``$OUT``, ``$MODEL``, ``$RESULTS`` and ``$REPO`` (this checkout) stand for
the folders, ``{"$text": path}`` for a file's text, and ``{"$answer":
method, "at": "a.0.b"}`` for (a value of) an earlier answer.
"""

from __future__ import annotations

import argparse
import contextlib
import hashlib
import io
import json
import os
import queue
import re
import shutil
import stat
import subprocess
import sys
import threading
import time
import tomllib
import zipfile
import zlib
from collections.abc import Callable
from importlib import metadata
from pathlib import Path
from typing import Any
from xml.etree.ElementTree import canonicalize

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "python/src"))

from saengine.project.ownership import PROGRAMS, part_of
from saengine.store.files import is_part_file

METHODS = REPO / "python/tests/data/rpc-methods.json"
STUDIO = "third_party/opensees-studio"
TEXTS = {
    "soilText": "01 Soil Report/soil-report.json",
    "settingsText": "02 Project Settings/project-settings.json",
    "materialsText": "03 Materials/materials.json",
    "objectsText": "04 Objects/objects.json",
    "floorPlanText": "05 Floor Plan/floor-plan.json",
    "architectureText": "05 Floor Plan/architecture.json",
    "bimText": "06 BIM/bim.json",
    "mepText": "07 MEP/mep.json",
    "loadsText": "08 FEM/loads.json",
    "substructureText": "09 Substructure/substructure.json",
    "boqText": "10 BOQ/boq.json",
    "ratesText": "10 BOQ/rates.json",
}
#: Times and one-off names, which differ from run to run.
VOLATILE = re.compile(
    rb"\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d)?(\.\d+)?(Z|[+-]\d\d:?\d\d)?|D:\d{14}[^)]*"
    rb'|"(seconds|elapsed|elapsedSeconds|duration|mtime|modifiedMs|generatedAt)": ?[\d.e+-]+'
    rb"|tmp[a-z0-9_]{8}"
)
#: The same in a DXF file: its times as Julian dates, and its GUIDs.
VOLATILE_DXF = re.compile(
    rb"(?m)^(246\d{4}\.\d+|\{[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}\})\r?$"
)
#: A stream of a PDF file, with the length before it.
PDF_STREAM = re.compile(rb"/Length \d+|stream\r?\n(.*?)\r?\nendstream", re.DOTALL)


def closure(pyproject: Path, studio: Path) -> set[str]:
    """The distributions a pyproject.toml brings, with what they need in turn."""
    from packaging.requirements import Requirement
    from packaging.utils import canonicalize_name

    def project(file: Path) -> dict:
        return tomllib.loads(file.read_text(encoding="utf-8"))["project"]

    todo = [Requirement(r) for r in project(pyproject)["dependencies"]]
    done: set[tuple[str, frozenset]] = set()
    while todo:
        ask = todo.pop()
        name, extras = canonicalize_name(ask.name), frozenset(ask.extras)
        if (name, extras) in done:
            continue
        done.add((name, extras))
        if name == "opensees-studio":
            ours = project(studio)
            needs = list(ours["dependencies"])
            for extra in extras:
                needs += ours["optional-dependencies"][extra]
        else:
            try:
                needs = metadata.requires(name) or []
            except metadata.PackageNotFoundError:
                print(f"not installed here: {ask}")
                continue
        for need in map(Requirement, needs):
            marks = [{"extra": extra} for extra in (extras or {""})]
            if need.marker is None or any(need.marker.evaluate(m) for m in marks):
                todo.append(need)
    return {name for name, _ in done}


def unwanted(tree: Path) -> list[str]:
    """The installed packages that the tree's program does not bring."""
    from packaging.utils import canonicalize_name

    wanted = closure(tree / "python/pyproject.toml", tree / STUDIO / "pyproject.toml")
    return sorted(
        name
        for name, dists in metadata.packages_distributions().items()
        if not wanted & {canonicalize_name(d) for d in dists}
        and name not in ("saengine", "opensees_studio", "pip", "setuptools", "pkg_resources")
        and not name.startswith("_")
    )


WATCH = """
import atexit, json, os, sys
_gone, _asked = set(json.loads(os.environ["SAENGINE_WITHOUT"])), set()
class _First:
    def find_spec(self, name, path=None, target=None):
        if name.partition(".")[0] in _gone:
            _asked.add(name.partition(".")[0])
            raise ModuleNotFoundError(f"No module named {name!r}", name=name)
class _Last:
    def find_spec(self, name, path=None, target=None):
        if name.startswith("saengine."):
            _asked.add(name)
sys.meta_path.insert(0, _First())
sys.meta_path.append(_Last())
def _write():
    where = getattr(sys.modules.get("saengine"), "__file__", None)
    with open(os.environ["SAENGINE_REPORT"], "a", encoding="utf-8") as file:
        file.write(json.dumps({"saengine": where, "asked": sorted(_asked)}) + "\\n")
atexit.register(_write)
"""


class Engine:
    """``python -m saengine.rpc``, as the workbench starts it."""

    def __init__(self, source: Path, work: Path, name: str, without: list[str]) -> None:
        self.source, self.report = source, work / f"{name}.jsonl"
        self.log = work / f"{name}.log"
        watch = work / "watch"
        watch.mkdir(exist_ok=True)
        (watch / "sitecustomize.py").write_text(WATCH, encoding="utf-8")
        self.report.unlink(missing_ok=True)
        places = (watch, source / "python/src", source / STUDIO / "src")
        self.env = {
            **os.environ,
            "PYTHONUTF8": "1",
            "PYTHONHASHSEED": "0",  # the order of a set shows in some files
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONPATH": os.pathsep.join(map(str, places)),
            "SAENGINE_WITHOUT": json.dumps(without),
            "SAENGINE_REPORT": str(self.report),
        }
        self.work, self.calls, self.process = work, 0, None

    def start(self) -> None:
        with self.log.open("ab") as log:
            self.process = subprocess.Popen(
                [sys.executable, "-u", "-m", "saengine.rpc"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
                env=self.env,
                cwd=self.work,
            )
        self.answers: queue.Queue = queue.Queue()
        threading.Thread(target=self._read, args=(self.process, self.answers), daemon=True).start()

    @staticmethod
    def _read(process: subprocess.Popen, answers: queue.Queue) -> None:
        while True:
            length = 0
            while line := process.stdout.readline().strip():
                name, _, value = line.partition(b":")
                if name.lower() == b"content-length":
                    length = int(value)
            if not length:
                answers.put(None)
                return
            answers.put(json.loads(process.stdout.read(length)))

    def ask(self, method: str, params: dict, timeout: float) -> dict:
        if self.process is None:
            self.start()
        self.calls += 1
        body = {"jsonrpc": "2.0", "id": self.calls, "method": method, "params": params}
        text = json.dumps(body).encode()
        try:
            self.process.stdin.write(b"Content-Length: %d\r\n\r\n" % len(text) + text)
            self.process.stdin.flush()
            end = time.monotonic() + timeout
            while True:
                answer = self.answers.get(timeout=max(0.1, end - time.monotonic()))
                if answer is None:
                    raise OSError("the engine stopped")
                if answer.get("id") == self.calls:
                    if data := (answer.get("error") or {}).get("data"):
                        data.pop("traceback", None)  # it names the folders of the code
                    return {k: v for k, v in answer.items() if k in ("result", "error")}
        except (queue.Empty, OSError) as error:
            self.process.kill()
            self.process.wait()
            self.process = None  # the next call starts a new one
            return {"stopped": str(error) or f"no answer in {timeout:.0f} s"}

    def close(self) -> None:
        if self.process is not None:
            self.process.stdin.close()
            try:
                self.process.wait(60)
            except subprocess.TimeoutExpired:
                self.process.kill()
            self.process = None


def plain(data: bytes) -> bytes:
    return VOLATILE.sub(b"*", data)


def respelt(xml: bytes) -> bytes:
    return plain(canonicalize(xml, rewrite_prefixes=True).encode())


def unpacked(match: re.Match[bytes]) -> bytes:
    if match[1] is None:
        return b""
    try:
        return zlib.decompress(match[1])
    except zlib.error:
        return match[1]


def digest(file: Path) -> str:
    """The content without the times in it; of a zip file, of its members."""
    data = file.read_bytes()
    if data[:4] == b"PK\x03\x04":
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            members = [(n, archive.read(n)) for n in sorted(archive.namelist())]
        # With lxml installed, openpyxl writes the same XML in another spelling.
        spelt = (".xml", ".rels", ".vml")
        data = b"".join(
            name.encode() + (respelt(member) if name.endswith(spelt) else plain(member))
            for name, member in members
        )
    elif data[:5] == b"%PDF-":
        data = PDF_STREAM.sub(unpacked, data).partition(b"\nxref")[0]
    elif file.suffix.lower() == ".dxf":
        data = VOLATILE_DXF.sub(b"*", data)
    return hashlib.sha256(plain(data)).hexdigest()


def at(value: Any, path: str) -> Any:
    for key in filter(None, path.split(".")):
        value = value[int(key)] if isinstance(value, list) else value[key]
    return value


def writable(remove: Callable, path: str, _error: Exception) -> None:
    """Delete a read-only file too: the immutable backup of the Vault is one."""
    with contextlib.suppress(OSError):
        os.chmod(path, stat.S_IWRITE)
        remove(path)


class Session:
    """One pass of an engine over the calls, on its own fresh copy of the project."""

    def __init__(self, args: argparse.Namespace, engine: Engine) -> None:
        self.args, self.engine = args, engine
        #: File -> its text, written before the first call.
        self.extra: dict[str, str] = args.files
        self.root, self.out = args.work / "project", args.work / "out"

    def fresh(self) -> None:
        for old in (self.root, self.out):
            for _ in range(30):  # what an engine started may hold a file for a moment longer
                shutil.rmtree(old, onexc=writable)
                if not old.exists():
                    break
                time.sleep(1)
        shutil.copytree(self.args.project, self.root)
        self.out.mkdir()
        models = sorted((self.root / "08 FEM").glob("*.osmodel"))
        self.model = models[0] if models else self.root / "08 FEM/analysis-model.osmodel"
        self.results = self.model.with_suffix(".results")
        for name, text in self.extra.items():
            file = Path(self.fill(name, {}))
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding="utf-8")

    def general(self) -> dict[str, Any]:
        texts = {k: self.root / p for k, p in TEXTS.items()}
        return {
            "projectRoot": str(self.root),
            "projectPath": str(self.model),
            "path": str(self.model),
            "outDir": str(self.results),
            "modelFolder": str(self.model.parent),
            **{k: p.read_text(encoding="utf-8") for k, p in texts.items() if p.is_file()},
        }

    def fill(self, value: Any, answers: dict[str, Any]) -> Any:
        if isinstance(value, dict):
            if "$text" in value:
                file = Path(self.fill(value["$text"], answers))
                return (self.root / file).read_text(encoding="utf-8")
            if "$answer" in value:
                return at(answers[value["$answer"]]["result"], value.get("at", ""))
            return {k: self.fill(v, answers) for k, v in value.items()}
        if isinstance(value, list):
            return [self.fill(v, answers) for v in value]
        if isinstance(value, str):
            for name, place in (("$ROOT", self.root), ("$OUT", self.out),
                                ("$MODEL", self.model), ("$RESULTS", self.results),
                                ("$REPO", REPO.as_posix())):  # fmt: skip
                value = value.replace(name, str(place))
        return value

    def files(self) -> dict[str, str]:
        found = {}
        for folder in (self.root, self.out):
            for file in sorted(folder.rglob("*")):
                if file.is_file() and ".git" not in file.parts:
                    found[f"{folder.name}/{file.relative_to(folder).as_posix()}"] = digest(file)
        return found

    def run(self, calls: list[tuple[str, dict]]) -> tuple[list[dict], dict[str, str]]:
        self.fresh()
        self.before = self.files()
        said, last = [], {}
        for number, (method, extra) in enumerate(calls):
            began = time.monotonic()
            try:
                params = {**self.general(), **self.fill(extra, last)}
                if method == "features/run":
                    params = {"projectRoot": str(self.root), **extra}
                answer = self.engine.ask(method, params, self.args.timeout)
            except (KeyError, IndexError, OSError, TypeError) as error:
                answer = {"not called": f"{type(error).__name__}: {error}"}
            last[method] = answer
            said.append(answer)
            took = time.monotonic() - began
            if took > 20:
                print(f"  {number + 1}/{len(calls)} {extra.get('id', method)}: {took:.0f} s")
        found = self.files()
        self.engine.close()
        return said, found


def foreign_part(program: str, path: str) -> str | None:
    """The part of another program that ``path`` ("project/<folder>/...") is in."""
    folder, _, inside = path.partition("/")
    part = part_of(inside) if folder == "project" else None
    return None if part in PROGRAMS[program].parts else part


def text_of(answer: dict) -> bytes:
    return plain(json.dumps(answer, sort_keys=True, ensure_ascii=False).encode("utf-8"))


def label(call: tuple[str, dict], number: int) -> str:
    return call[1].get("id") if call[0] == "features/run" else f"{call[0]} #{number + 1}"


def first_difference(a: Any, b: Any, where: str = "") -> str:
    if isinstance(a, dict) and isinstance(b, dict):
        for key in [*a, *(k for k in b if k not in a)]:
            if a.get(key) != b.get(key):
                return first_difference(a.get(key), b.get(key), f"{where}.{key}")
    if isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for i, (x, y) in enumerate(zip(a, b, strict=True)):
            if x != y:
                return first_difference(x, y, f"{where}.{i}")
    return f"{where}: {json.dumps(a)[:200]} | {json.dumps(b)[:200]}"


def compare(name: str, args: argparse.Namespace, calls: list, without: list[str]) -> dict:
    """Runs ``calls`` in both engines and says what differs."""
    print(f"{name}: {len(calls)} calls")

    def session(source: Path, who: str, out: list[str]) -> tuple[list[dict], dict[str, str]]:
        ran = Session(args, Engine(source, args.work, f"{name}-{who}", out))
        answers = ran.run(calls)
        if who == "alone":
            before.update(ran.before)
        return answers

    before: dict[str, str] = {}
    full, full_files = session(REPO, "full", [])
    alone, alone_files = session(args.tree, "alone", without)
    # What the program wrote in the folders of other programs' parts.
    outside = sorted(p for p in alone_files.keys() | before.keys()
                     if alone_files.get(p) != before.get(p)
                     and foreign_part(args.program, p) not in (None, "exports"))  # fmt: skip
    may_edit = PROGRAMS[args.program].may_edit
    faults = [p for p in outside if is_part_file(p.partition("/")[2])
              and foreign_part(args.program, p) not in may_edit]  # fmt: skip
    different = [i for i, a in enumerate(full) if text_of(a) != text_of(alone[i])]
    paths = sorted(p for p in full_files.keys() | alone_files.keys()
                   if full_files.get(p) != alone_files.get(p))  # fmt: skip
    unstable: list[str] = []
    if different or paths:
        print(f"  {len(different)} answers and {len(paths)} files differ: the full engine again")
        again, again_files = session(REPO, "again", [])
        unstable = [label(calls[i], i) for i in different if text_of(again[i]) != text_of(full[i])]
        unstable += [p for p in paths if again_files.get(p) != full_files.get(p)]
    # A button that links to another program's feature says so there (saengine.features.link).
    elsewhere = [
        label(calls[i], i)
        for i in different
        if re.search(r"is a tool of .*Open the project there", str(alone[i].get("result")))
    ]
    refused = [
        label(calls[i], i)
        for i in different
        if re.search(r"only reads .*Nothing was changed there", str(alone[i]))
    ]
    lines = (args.work / f"{name}-alone.jsonl").read_text(encoding="utf-8").splitlines()
    reports = [json.loads(line) for line in lines]
    places = {r["saengine"] for r in reports if r["saengine"]}
    foreign = [p for p in places if not Path(p).is_relative_to(args.tree)]
    failed = {}
    for i, answer in enumerate(full):
        result = answer.get("result")
        problem = next((answer[k] for k in ("error", "stopped", "not called") if k in answer), None)
        if problem is None and isinstance(result, dict):
            problem = result.get("error") or result.get("problems")
        if problem:
            failed[label(calls[i], i)] = str(problem)[:300]
    return {
        "calls": len(calls),
        "same": len(calls) - len(different),
        "different": {
            label(calls[i], i): first_difference(full[i], alone[i])
            for i in different
            if label(calls[i], i) not in (*unstable, *elsewhere, *refused)
        },
        "links to another program": elsewhere,
        "refused, another program's part": refused,
        "different files": [
            p for p in paths if p not in unstable and not foreign_part(args.program, p)
        ],
        "files of other programs that differ": [
            p for p in paths if p not in unstable and foreign_part(args.program, p)
        ],
        "written in other programs' folders": outside,
        "main files of other programs written": faults,
        "unstable in the full engine too": unstable,
        "files compared": len(full_files),
        "asked for in vain": sorted({m for r in reports for m in r["asked"]}),
        "engine from elsewhere": foreign,
        "error or problems in the full engine": failed,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--program", required=True)
    parser.add_argument("--tree", required=True, type=Path, help="made by assemble.py")
    parser.add_argument("--project", required=True, type=Path, help="copied, never changed")
    parser.add_argument("--work", required=True, type=Path, help="a folder this may fill")
    parser.add_argument("--only", choices=("methods", "ribbon"))
    parser.add_argument("--match", default="", help="only calls whose name matches this pattern")
    parser.add_argument("--timeout", type=float, default=900, help="seconds for one call")
    args = parser.parse_args()
    for name in ("tree", "project", "work"):
        setattr(args, name, Path(os.path.abspath(getattr(args, name))))
    args.work.mkdir(parents=True, exist_ok=True)

    chosen = REPO / f"programs/{args.program}/engine-calls.json"
    own = json.loads(chosen.read_text(encoding="utf-8")) if chosen.is_file() else {}
    skip, args.files = own.get("skip", {}), own.get("files", {})
    methods = json.loads(METHODS.read_text(encoding="utf-8"))[args.program]
    listed = [(m, p) for m, p in own.get("calls", [])]
    named = {m for m, _ in listed} | skip.keys()
    index = json.loads((args.tree / "python/src/saengine/features/index.json").read_text("utf-8"))
    package = args.tree / "python/src/saengine/rpc/programs"
    if not (package / f"{args.program}.py").is_file():
        parser.error(f"{args.tree} has no engine of {args.program}")
    stages = {
        "methods": [*listed, *((m, {}) for m in methods if m not in named)],
        "ribbon": [("features/run", {"id": i}) for i in sorted(index)],
    }
    without = unwanted(args.tree)
    print("without:", ", ".join(without))
    found, bad = {}, False
    for name, calls in stages.items():
        calls = [c for c in calls if re.search(args.match, c[1].get("id", c[0]))]
        if (args.only and name != args.only) or not calls:
            continue
        found[name] = compare(name, args, calls, without)
        bad |= bool(found[name]["different"] or found[name]["different files"]
                    or found[name]["main files of other programs written"]
                    or found[name]["engine from elsewhere"])  # fmt: skip
    text = json.dumps({"program": args.program, "skipped": skip, **found}, indent=1)
    (args.work / "comparison.json").write_text(text + "\n", encoding="utf-8")
    print(text)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
