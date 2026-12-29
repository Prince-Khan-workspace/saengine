# Splitting SAEngine into a suite: plan

Status: **approved by the owner** (2026-12-28). The repositories of section 4
exist since the same day; each page lists what its program does, what moves in and in what order.

Decided by the owner on 2026-12-28:

- SAEngine becomes several apps joined by a common project database and a hub.
- The apps are **fully separate programs**, not windows of one shared runtime.
- The owner's desktop hub wireframe (`saengine-desktop-wireframe.html`) is the guide for the app
  list and layout.
- The work happens in the GitHub organisation
  [Prince-Khan-workspace](https://github.com/orgs/Prince-Khan-workspace/repositories), in
  **separate repositories**. The suite moves to The-Studio-of-Sadiq once the owner is satisfied
  with it. Until then nothing new is pushed to The-Studio-of-Sadiq/SAEngine.

## 1. What was measured

| Finding | Number |
| --- | --- |
| Python packages in one import cycle | all 30 |
| Python commits since 2026-10-15 that touch two or more packages | 415 of 675 (61%) |
| Largest package: `features` (the ribbon's functions) | 234k lines, files prefixed by part |
| Imports from the shared core (`library`, `codes`, `project`) up into the apps | about 83 |
| Imports from one app into another, with the wireframe's apps | about 527, before `features` and the hub packages |
| Packages that name `bim.json` directly | 21; there is no single data-access layer |
| Our TypeScript files that use VS Code's own modules | 304 of 364 |
| Runtime files (Electron) in the 0.0.51 build | about 370 MB unpacked, before any of our code |

## 2. The programs

The Hub and 14 apps, as in the wireframe.

| Group | Program | Holds | Python packages today |
| --- | --- | --- | --- |
| | **Hub** | Projects, app launcher, settings; also part status, Run All, packages, updates, sharing | `pipeline`, `actions`, `office`, `automation` |
| Setup | **Soil** | 01 Soil Report, site map | `soil`, `gis` |
| Setup | **Codes** | 02 Project Settings: code pack, loads, hazard | the settings editor and tools; `codes` itself goes to the core |
| Setup | **Libraries** | 03 Materials, 04 Objects, section designer | part of `library` |
| Modeling | **Floor Plan** | 05 Floor Plan, architecture, DXF/DWG import | part of `library`, `importers` |
| Modeling | **3D BIM** | 06 BIM, IFC and Revit exchange | part of `library`, `importers` |
| MEP | **Plumbing** | Water supply, drainage | `plumbing` |
| MEP | **HVAC** | Zones, ducts, cooling loads | `hvac`, `environment` |
| MEP | **Electrical** | Circuits, panels | `electrical` |
| MEP | **Fire** | Sprinklers, standpipes, alarm | `fire` |
| MEP | **Coordination** | Clashes, systems | `mep` |
| Analysis | **FEM** | 08 FEM and member design | `fem`, `design`, `special` |
| Analysis | **Substructure** | 09 Substructure | `substructure` |
| Deliverables | **BOQ** | 10 BOQ | `boq` |
| Deliverables | **Drawings** | 11 Exports, sheets, reports, fabrication | `drawings`, `report`, `exporters`, `fabrication` |

- `features` is divided among the programs by its file prefixes.
- A part is edited in one program only. Others show it read-only with "Open in ...".
- From the wireframe: every program has its own tabs, the open project's name in the title bar and
  a Hub button.

## 3. What "fully separate" means

Each program has its own executable, installer, version number, updates and Python engine with only
the packages it needs. It installs and runs without the others, including without the Hub. A crash
in one does not close another.

They share two things:

1. **The project** (section 5).
2. **Source libraries, at build time.** Each program compiles in its own copy: the core (units,
   project format, code packs, sections), the structural calculations and the viewers.

## 4. The repositories

| Repository | Holds |
| --- | --- |
| `saengine` | Today's single app with its history. The untangling (stages 1 and 2) happens here; it shrinks as programs leave, and is archived at the end |
| `saengine-core` | Shared Python: units, project format, project store, code packs, sections, structural calculations |
| `saengine-shell` | Shared interface: the Code-OSS shell, project store client, viewers, ribbon, the build and installer scripts |
| `saengine-hub`, `saengine-soil`, ... | One per program in section 2 (15) |

- A program's repository names the exact released versions of `saengine-core` and `saengine-shell`
  it builds with. It takes a new version when it is ready to.
- The program repositories hold only a page until their code is ready to leave `saengine`; it then
  moves with the history of its files. Splitting before the imports are repaired would leave repositories that cannot build.
- The cost: today 61% of commits cross packages. Each such change becomes a release of the core and
  then an update in every program that needs it. Repairing the imports first is what lowers this.

## 5. The common database

The project folder stays the database, reached only through a **project store** library that every
program contains.

- The first program to open a project starts the store service for it; the others connect to it. It
  is the only writer, so two programs cannot overwrite each other. Co-editing (Yjs) runs through it.
- Every save gets a revision and tells the other open programs what changed.
- Programs update separately, so each file carries a format version. An older program opens a newer
  file read-only and says so. It never rewrites it.
- The files stay JSON, so existing projects, versions, sync and part locks keep working.

Built in stage 2: how it works, what goes through it and what does not yet is in
[project-store.md](project-store.md).

SQLite is not proposed now: it would break readable versions and per-part merging, and it is unsafe
on network shares. It can be added behind the store later.

## 6. The import rule

A program imports the shared libraries and never another program. The 527 app-to-app imports go one
of two ways:

- **Shared calculation:** moves into a library. Substructure's 123 imports from FEM and design are
  the largest group to sort, followed by those among the MEP packages.
- **Another program's answer:** read from the project as a published result with a schema. Drawings'
  119 imports from FEM and design should mostly go this way.

### The shared libraries (stage 1, 2026-12-28)

No shared module imports a program. The shared calculations moved out of the programs' packages;
nothing about them changed.

| Package | Holds |
| --- | --- |
| `codes`, `library`, `project`, `units`, `i18n`, `jobs` | Code packs, the part files' models, project files, units, background jobs |
| `structural` | Loads, combinations, the seismic, wind and snow rules, reading an analysis run's results |
| `design` | Member strength, detailing, bar schedules, footing strength, worksheets |
| `ground` | Soil profile, site class, bearing, settlement, piles |
| `geo` | Coordinates, plots, planning rules, hazard lookup |
| `services` | Tables, rooms and routes the MEP programs share; the holes services cut |
| `features` (the registry only) | How a ribbon function is found and run |

IFC writing is now 3D BIM's (`bim`), the bar proposal and steel sizing are FEM's, the phased bill is
BOQ's. 334 program-to-program imports are left, 156 of them from the Hub (Run All and the RPC server
call every program). Each is repaired when its program leaves.

### What a program may write

A separate program changes the main files of its own parts, and the single values of other parts that
its `program.json` names under `mayEdit`. The workbench refuses any other save, and so does the
engine (`saengine.project.ownership`): the engine's answer says which program to use, and nothing is
written. The single app and the Hub write every part. Besides the main files:

- **`11 Exports`** takes the output of every program.
- **Computed files**, such as the derivation record of the analysis model and the cached result
  tables in `08 FEM`, may be made again by any program that needs them. They carry the stamps of what
  they were made from and hold what FEM itself would write.
- **`05 Floor Plan/user-keynotes.json`** holds the project's keynotes and belongs to Drawings, although
  it lies in the floor plan's folder.

`scripts/split/compare_engines.py` lists what a program's engine wrote in the folders of other
programs, and fails when it was a main file.

Every program has the shared editing actions that change its own parts. Run All stays in the single
app; FEM's `run.step` runs the steps of `08 FEM`. The calculations of the service programs are checked
by the verification cases, which only the single app has: their own trees carry few tests.

## 7. The cost, and the shell

Fifteen programs that each carry the runtime come to about 5.5 GB unpacked for the full suite,
before our own code and Python. An engineer who installs three pays for three.

- **Now:** keep the current Code-OSS shell, each program built with only its own screens. 304 of our
  364 TypeScript files use VS Code's modules, so changing the shell means rewriting the interface.
- **At the pilot:** build Soil this way, measure its size, memory and start time, and only then
  decide whether a lighter shell is worth the rewrite.

## 8. Order of work

| Stage | Work | Gate |
| --- | --- | --- |
| 0 | Land `side/connected-features`; create `saengine` in the new organisation. CI fails on any new wrong-way import | Baseline recorded; the count can only fall |
| 1 | Clean the core and form the shared libraries | Core imports no app; full test suite passes |
| 2 | Project store | Two processes edit one project and lose nothing; old projects open and save unchanged |
| 3 | `saengine-core` and `saengine-shell`, then the pilot: **Hub** and **Soil** in their own repositories | Each installs, updates and runs alone; size, memory and start time are acceptable |
| 4 | Codes, Libraries, Floor Plan, 3D BIM | Sample Frame opens and edits as before |
| 5 | FEM, Substructure | Sample Frame gives the same results as before |
| 6 | BOQ, Drawings | Same quantities and sheets |
| 7 | Coordination, Plumbing, HVAC, Electrical, Fire | Same MEP results and clashes |

Today's single app keeps shipping until the last part has moved. A part is removed from it in the
release after its own program passes the gate. Soil is the pilot because it is the least tangled: it
has one import into another program.

## 9. Risks

1. **Worse to use.** Engineers move between model, analysis and design constantly. Selection and
   "show on model" must work between programs through the store.
2. **Fifteen releases to maintain.** The build and CI definition live in
   `saengine-shell` and every program uses them.
3. **Version mismatch** between programs on one project. Section 5's format versions handle this,
   and need tests from the start.
4. **Feature work re-tangles the code.** The CI rule in stage 0 has to come first.

## 10. Still open

Found on 2026-12-28 while writing the repository pages. The right column is a proposal.

| Question | Proposed |
| --- | --- |
| Where the command line, the Python API and the verification cases go | API to the core; command line to the Hub; verification stays in `saengine` until the end, then a repository of its own |
| Who owns `05 Structural Model/structure.json` | 3D BIM |
| Whether the AI assistant is only in the Hub | No: in the shell, so every program has it for its own part |
| Who shows the sun, daylight and road-noise studies | HVAC, which owns the `environment` package |
| Who writes `11 Exports` | Each program its own subfolder; Drawings the issued set |
| Who writes the MEP summary | One summary for each MEP program |
| How `07 MEP/mep.json` is divided | One file for each MEP program, converted when an old project is opened |
| Tools that appear twice | Snow drift in Codes, earth pressure in Substructure; the calculations in the core |
| Steel connection and fabrication tools | Connection design in FEM, fabrication in Drawings |

## 11. Outside review

GPT-5.6 Sol and GLM-5.2 reviewed an earlier outline (five apps on one shared runtime) on 2026-12-28.
Both advised against SQLite, which is adopted, and against a Hub app and more than three or four
apps, which the owner's decision overrides. They have not reviewed this version.
