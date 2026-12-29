# SAEngine Core

The shared Python library that the Hub and the 14 programs build with. It gives them the project file models, units, code packs, section properties, project archive and versions, the project store, and the structural, soil and design calculations that more than one program needs. It has no window of its own, and each program names the exact commit it is built with.

> **Status: in use, no release yet.** The code is edited in
> [saengine](https://github.com/Prince-Khan-workspace/saengine), where today's single program (alpha) stays until the
> split is finished, and exported to this repository with its history. The [plan](https://github.com/Prince-Khan-workspace/saengine/blob/f75a99410f8332e6855b68352e86024010f46715/docs/app-split-plan.md) says what follows.

| Branch | Holds |
| --- | --- |
| `source` | The files exported from `saengine`, and nothing else. Programs are built from commits of this branch |
| `main` | `source`, with this page, [CONTRIBUTING.md](CONTRIBUTING.md) and the checks of this repository |

Neither is ever force-pushed: the programs name commits of `source`.

## Work with it

Needs Python 3.12.

```console
python -m pip install -e third_party/opensees-studio -e "python[dev]"
cd python
python -m pytest -q
```

`python scripts/ci/check_imports.py --update` checks that nothing here imports a program; the checks of `saengine` do the same with every program present. It also takes the imports between programs, which are not here, off its list: do not commit that change.

## What the code already does

The single app and the separate programs run this code.

- Stores and computes in SI, and converts values to US customary units where they are printed or typed if the project asks for it. ([units.py](python/src/saengine/units.py))
- Finds code packs in the built-in, user and project folders, merges a pack with the one it extends, and lists a faulty pack with its problems. ([registry.py](python/src/saengine/codes/registry.py))
- Holds 52 built-in design code packs as JSON tables, with BNBC 2020 as the default. Many are short packs that extend another one, and some list values still to be checked before design. ([packs](python/src/saengine/codes/packs))
- Generates the JSON Schemas and default file contents that the editors use from the Python models of the project's part files. ([export.py](python/src/saengine/library/export.py))
- Computes area, moments of inertia and torsion constant of object profiles from their dimensions, and keeps the answers in a cache. ([sections.py](python/src/saengine/library/sections.py))
- Checks materials, objects, floor plan and member load values against one rule file that blocks impossible values and warns about unusual ones. ([guardrails.py](python/src/saengine/library/guardrails.py))
- Keeps a project's version history in a git repository inside the project folder: save, compare, restore and mark as issued. ([versions.py](python/src/saengine/project/versions.py))
- Syncs a project's versions through an office folder or a self-hosted git server; a shared folder also carries part locks and presence. ([share.py](python/src/saengine/project/share.py))
- Saves the part files of a project for every program that has it open: a save based on older content is refused, files saved together are all saved or none, and the other programs are told. ([project-store.md](docs/project-store.md))
- Writes, checks and unpacks a whole project as one .civil archive with a manifest and checksums. ([archive.py](python/src/saengine/project/archive.py))

## Project files

**Edits or publishes**

- No project part of its own: each part file is edited by the program that owns it
- The project store writes the part files, on behalf of the program that owns the part
- The version history in the project's .git folder, and .civil archives
- For developers: the JSON Schemas, defaults and guardrail limits that [SAEngine Shell](https://github.com/Prince-Khan-workspace/saengine-shell) and the programs use

## The work, in order

Done: the file models and shared calculations are here with their tests, no shared module imports a program, the project store has one writer per open project, and the files keep their history. SAEngine Soil and the Hub's engine are put together from commits of this repository.

1. Decide where the command line, the Python API and the verification cases go; they are still in `saengine`.
2. Define schemas for the results that programs publish to each other.
3. Move the few tests that need another program's modules to that program; [pyproject.toml](python/pyproject.toml) lists them.
4. Publish a first numbered release.
5. Take over from `saengine` as the place where this code is edited, once the single app retires.

## Done when

- [x] The import check finds no import from the core into any program.
- [ ] The core installs and its tests pass without any program's code present.
- [x] Two processes edit one project through the store and no edit is lost.
- [ ] Existing projects open and save unchanged, and an older reader opens a newer file read-only.

## What has to be untangled first

Nothing in the shared code: the 63 imports that reached into a program are repaired, and the checks fail on a new one.

<details>
<summary>Code that is here</summary>

| Path | What |
| --- | --- |
| [`python/src/saengine/units.py`](python/src/saengine/units.py) | Unit kinds, conversion and display units |
| [`python/src/saengine/codes`](python/src/saengine/codes) | Code pack tables, registry, validation, trust and the built-in packs |
| [`python/src/saengine/library`](python/src/saengine/library) | The part file models, guardrails, sections, building generator and schema export |
| [`python/src/saengine/project`](python/src/saengine/project) | Archive, versions, differences, sharing and new project creation |
| [`python/src/saengine/store`](python/src/saengine/store) | The project store |
| [`python/src/saengine/structural`](python/src/saengine/structural) | Loads, combinations, the seismic, wind and snow rules, reading an analysis run's results |
| [`python/src/saengine/design`](python/src/saengine/design) | Member strength, detailing, bar schedules, footing strength and worksheets |
| [`python/src/saengine/ground`](python/src/saengine/ground) | Soil profile, site class, bearing, settlement, piles and laboratory reduction |
| [`python/src/saengine/geo`](python/src/saengine/geo) | Coordinate systems, plots, planning rules, towns and hazard lookup |
| [`python/src/saengine/services`](python/src/saengine/services) | Tables, rooms and routes that the MEP programs share |
| [`python/src/saengine/i18n`](python/src/saengine/i18n) | The language of reports and drawings, English or Bangla |
| [`python/src/saengine/features`](python/src/saengine/features) | The registry that describes and runs the ribbon's functions; the functions themselves are in their programs |
| [`python/src/saengine/rpc`](python/src/saengine/rpc) | The server that a program's window talks to, with the methods every program has |
| [`python/tests`](python/tests) | The tests of all this |
| [`third_party/opensees-studio`](third_party/opensees-studio) | The analysis model and ground motion library (AGPL-3.0) |
| [`workbench/resources/saengine/samples`](workbench/resources/saengine/samples) | The Sample Frame project, which the tests also use |

</details>

## Not here

- The desktop shell, ribbon and viewers: in [SAEngine Shell](https://github.com/Prince-Khan-workspace/saengine-shell)
- Project launcher, part status and Run All: in [SAEngine Hub](https://github.com/Prince-Khan-workspace/saengine-hub)
- The settings editor for codes, loads and hazard: in [SAEngine Codes](https://github.com/Prince-Khan-workspace/saengine-codes)
- The materials, objects and section designer screens: in [SAEngine Libraries](https://github.com/Prince-Khan-workspace/saengine-libraries)
- Running the analysis and the member design screens: in [SAEngine FEM](https://github.com/Prince-Khan-workspace/saengine-fem)

## The suite

| | |
| --- | --- |
| Shared | **Core** · [Shell](https://github.com/Prince-Khan-workspace/saengine-shell) |
| Hub | [Hub](https://github.com/Prince-Khan-workspace/saengine-hub) |
| Setup | [Soil](https://github.com/Prince-Khan-workspace/saengine-soil) · [Codes](https://github.com/Prince-Khan-workspace/saengine-codes) · [Libraries](https://github.com/Prince-Khan-workspace/saengine-libraries) |
| Modeling | [Floor Plan](https://github.com/Prince-Khan-workspace/saengine-floorplan) · [3D BIM](https://github.com/Prince-Khan-workspace/saengine-bim) |
| MEP | [Plumbing](https://github.com/Prince-Khan-workspace/saengine-plumbing) · [HVAC](https://github.com/Prince-Khan-workspace/saengine-hvac) · [Electrical](https://github.com/Prince-Khan-workspace/saengine-electrical) · [Fire](https://github.com/Prince-Khan-workspace/saengine-fire) · [Coordination](https://github.com/Prince-Khan-workspace/saengine-coordination) |
| Analysis | [FEM](https://github.com/Prince-Khan-workspace/saengine-fem) · [Substructure](https://github.com/Prince-Khan-workspace/saengine-substructure) |
| Deliverables | [BOQ](https://github.com/Prince-Khan-workspace/saengine-boq) · [Drawings](https://github.com/Prince-Khan-workspace/saengine-drawings) |

The programs install and run separately. They work on the same project folder.

## Licence

AGPL-3.0. See [LICENSE](LICENSE).
