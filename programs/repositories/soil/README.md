# SAEngine Soil

The engineer enters or imports the boreholes of a site investigation here, with their strata, SPT records, samples and laboratory tests, and places them on a site map. The program works out layer parameters, site class, bearing pressure, settlement and liquefaction screening from them. Other programs use these values, for example for the seismic site class and the foundation design.

> **Status: 0.1.0; no release yet.** The code is edited in
> [saengine](https://github.com/Prince-Khan-workspace/saengine), where today's single program (alpha) stays until the
> split is finished, and exported to this repository with its history. The [plan](https://github.com/Prince-Khan-workspace/saengine/blob/f75a99410f8332e6855b68352e86024010f46715/docs/app-split-plan.md) says what follows. The setup is built by hand as a file of a workflow run; it is not signed.

| Branch | Holds |
| --- | --- |
| `source` | The program's own files, exported from `saengine`, and nothing else |
| `main` | `source`, with this page, [CONTRIBUTING.md](CONTRIBUTING.md), the checks, and [suite.lock.json](suite.lock.json) with the commits of the core and the shell it is built from |

Neither is ever force-pushed: a build names the commits it was made from.

## Build it

This repository holds only what is Soil's own. A build puts it together with the shared [core](https://github.com/Prince-Khan-workspace/saengine-core) and [shell](https://github.com/Prince-Khan-workspace/saengine-shell), at the commits of `suite.lock.json`. It needs git with the full history of this repository, and Python 3.12.

```console
python scripts/fetch_pins.py
python .pins/shell/scripts/split/assemble.py --program soil --checkout . --out ../soil-tree
```

The first fetches the two into `.pins`. The second makes the source tree of the program in a new folder outside this one; `split.json` there says which commits it is made from. In that tree:

```console
python -m pip install -c scripts/installer/constraints.txt -e third_party/opensees-studio -e "python[dev]"
cd python
python -m pytest -q tests/test_soil.py
```

The setup needs Windows, Node.js (the version in `workbench/.nvmrc`) and Visual Studio 2022 with the C++ tools: `npm ci` in `workbench/build` and `workbench`, then `scripts/build-installer.ps1`. The **CI** workflow does all of it when it is started by hand with **setup** ticked, and keeps the setup as a file of the run.

## Tabs

| Tab | What is on it |
| --- | --- |
| **Boreholes** | Borehole list and log sheet (details, strata, SPT and samples), the log and strata views, CSV, Excel, AGS4 and DIGGS import and export, and the site map with the plot, the planning check, terrain and GeoJSON or GeoPackage exchange. The wireframe has no separate map tab. |
| **Tests** | Grain size, consolidation, triaxial and direct shear entry with their curves, the field and laboratory test calculators, CPT and profile tools, and the soil chemistry checks. |
| **Bearing** | The bearing pressure table, settlement, pile and subgrade parameters, earth pressure calculators, the geotechnical design notes and the soil report tools. |
| **Seismic** | Site class from the SPT profile, liquefaction screening, spectra tools and the 1D site response analysis. |

## What the code already does

The calculations that other programs also need are in the core. The single app has the same code.

- Imports borehole logs from CSV and Excel tables and writes a template to fill in; AGS4 and DIGGS XML files are read and written by the neighbouring ags.py and diggs.py. ([importer.py](python/src/saengine/soil/importer.py))
- Reduces laboratory results (grain size, consolidation, triaxial, direct shear, unconfined compression) to the values the calculations use. ([lab.py](https://github.com/Prince-Khan-workspace/saengine-core/blob/main/python/src/saengine/ground/lab.py))
- Works out the site class of a borehole from its SPT profile with the classification table of the active code pack. ([site_class.py](https://github.com/Prince-Khan-workspace/saengine-core/blob/main/python/src/saengine/ground/site_class.py))
- Computes the net allowable bearing pressure of a spread footing at a borehole as the lower of a shear failure limit and a settlement limit. ([bearing.py](https://github.com/Prince-Khan-workspace/saengine-core/blob/main/python/src/saengine/ground/bearing.py))
- Screens the SPT profile for liquefaction with a published SPT procedure or the one given by the code pack. ([liquefaction.py](https://github.com/Prince-Khan-workspace/saengine-core/blob/main/python/src/saengine/ground/liquefaction.py))
- Runs an equivalent-linear 1D site response analysis of a borehole's soil column in the frequency domain. ([site_response.py](python/src/saengine/soil/site_response.py))
- Groups the layers of the boreholes into strata across the site and draws fence sections through them. ([stratigraphy.py](https://github.com/Prince-Khan-workspace/saengine-core/blob/main/python/src/saengine/ground/stratigraphy.py))
- Shows the site, boreholes and plot on a map with online tiles, and draws a plain coordinate grid when tiles are not available. ([soilMapView.ts](workbench/src/vs/workbench/contrib/saengineSoil/browser/soilMapView.ts))
- Builds a terrain surface from survey data (GeoTIFF, XYZ text or DXF) and works out the cut and fill of the building platform. ([terrain.py](python/src/saengine/gis/terrain.py))

## Project files

**Edits or publishes**

- 01 Soil Report/soil-report.json (boreholes, tests, site and plot)
- 01 Soil Report/terrain.json (survey surface and platform cut and fill)
- 01 Soil Report/exports/ (compiled report, design note, KML and data files); GeoJSON and GeoPackage files go to 11 Exports by default
- To be added: a published soil result with a schema, holding site class, layer parameters, bearing pressures and location, for the programs that today call the soil code directly

**Reads, never edits**

| What | From |
| --- | --- |
| Code pack choice, seismic values, construction type and the list of ground motion records in 02 Project Settings/project-settings.json | [SAEngine Codes](https://github.com/Prince-Khan-workspace/saengine-codes) |
| Building outline, height and floor areas in 06 BIM/bim.json, for the site map and the planning check | [SAEngine 3D BIM](https://github.com/Prince-Khan-workspace/saengine-bim) |
| Grid and members in 05 Floor Plan/floor-plan.json, to fit the grid to the plot and find members outside it | [SAEngine Floor Plan](https://github.com/Prince-Khan-workspace/saengine-floorplan) |
| Code pack tables, units and the soil report data model | [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core) |

## The work, in order

Done: the wrong-way imports of this program are repaired, the shared calculations are in the core, and Soil is assembled from its own files and the two shared repositories. It may change five values of 02 Project Settings until Codes exists: site location, seismic zone coefficient, wind speed, allowable bearing pressure and code pack.

1. Define the published soil result and its format version, and change its readers to use it.
2. Move the helpers that other programs' screens still import from this one (26 imports by Coordination, 5 by Substructure and 3 by others) into [SAEngine Shell](https://github.com/Prince-Khan-workspace/saengine-shell).
3. Take the terrain import and cut and fill form out of the shared Office Tools editor.
4. Record the size, memory use and start time of the installed program, since Soil is one of the two pilot programs.
5. Publish a first release.

## Done when

- [ ] The program installs, opens a project and edits the soil report on a computer with no other SAEngine program installed.
- [ ] The import check reports no import from soil code into another program, and the soil and GIS tests pass in this repository.
- [ ] The Sample Frame project gives the same site class, bearing table and settlements as the single app.
- [ ] With Codes open on the same project, a changed borehole updates the site class shown there without restarting either program.

## What has to be untangled first

Nothing in this program's code: the 10 imports that reached into another program are repaired.

<details>
<summary>Code that is here</summary>

| Path | What |
| --- | --- |
| [`programs/soil`](programs/soil) | What makes a build Soil: name, parts, icons, extensions, Python packages and the list of its screens |
| [`python/src/saengine/soil`](python/src/saengine/soil) | Borehole import and export, AGS4 and DIGGS, and the site response analysis |
| [`python/src/saengine/gis`](python/src/saengine/gis) | Site map data, terrain and GIS file exchange |
| [`python/src/saengine/features`](python/src/saengine/features) | The ribbon functions for tests, bearing, earth pressure, seismic, site, profile, report and design, and for terrain surfaces |
| [`python/src/saengine/rpc/programs/soil.py`](python/src/saengine/rpc/programs/soil.py) | The requests of Soil's window |
| [`workbench/src/vs/workbench/contrib/saengineSoil`](workbench/src/vs/workbench/contrib/saengineSoil) | Soil report editor, log sheet, strata view, map view and data panels |
| [`python/tests`](python/tests) | Tests of the soil calculations, import, laboratory, map and exchange code, with known answers |
| [`docs/manual/01-soil-report.md`](docs/manual/01-soil-report.md) | User manual chapter |

</details>

## Not here

- Footing, mat, pile and retaining wall design: in [SAEngine Substructure](https://github.com/Prince-Khan-workspace/saengine-substructure)
- Choice of code pack, seismic and wind settings: in [SAEngine Codes](https://github.com/Prince-Khan-workspace/saengine-codes)
- Soil springs in the analysis model: in [SAEngine FEM](https://github.com/Prince-Khan-workspace/saengine-fem)
- Earthwork quantities in the bill: in [SAEngine BOQ](https://github.com/Prince-Khan-workspace/saengine-boq)

## The suite

| | |
| --- | --- |
| Shared | [Core](https://github.com/Prince-Khan-workspace/saengine-core) · [Shell](https://github.com/Prince-Khan-workspace/saengine-shell) |
| Hub | [Hub](https://github.com/Prince-Khan-workspace/saengine-hub) |
| Setup | **Soil** · [Codes](https://github.com/Prince-Khan-workspace/saengine-codes) · [Libraries](https://github.com/Prince-Khan-workspace/saengine-libraries) |
| Modeling | [Floor Plan](https://github.com/Prince-Khan-workspace/saengine-floorplan) · [3D BIM](https://github.com/Prince-Khan-workspace/saengine-bim) |
| MEP | [Plumbing](https://github.com/Prince-Khan-workspace/saengine-plumbing) · [HVAC](https://github.com/Prince-Khan-workspace/saengine-hvac) · [Electrical](https://github.com/Prince-Khan-workspace/saengine-electrical) · [Fire](https://github.com/Prince-Khan-workspace/saengine-fire) · [Coordination](https://github.com/Prince-Khan-workspace/saengine-coordination) |
| Analysis | [FEM](https://github.com/Prince-Khan-workspace/saengine-fem) · [Substructure](https://github.com/Prince-Khan-workspace/saengine-substructure) |
| Deliverables | [BOQ](https://github.com/Prince-Khan-workspace/saengine-boq) · [Drawings](https://github.com/Prince-Khan-workspace/saengine-drawings) |

The programs install and run separately. They work on the same project folder.

## Licence

AGPL-3.0. See [LICENSE](LICENSE).
