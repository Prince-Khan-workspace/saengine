# SAEngine Shell

The shared desktop interface that the Hub and the 14 programs build with. It gives them the Code-OSS shell, ribbon, common editor frames, project services, viewers, theme, and the build and installer scripts. Each program compiles in its own copy with only its own screens.

> **Status: in use, no release yet.** The code is edited in
> [saengine](https://github.com/Prince-Khan-workspace/saengine), where today's single program (alpha) stays until the
> split is finished, and exported to this repository with its history. The [plan](https://github.com/Prince-Khan-workspace/saengine/blob/f75a99410f8332e6855b68352e86024010f46715/docs/app-split-plan.md) says what follows.

| Branch | Holds |
| --- | --- |
| `source` | The files exported from `saengine`, and nothing else. Programs are built from commits of this branch |
| `main` | `source`, with this page, [CONTRIBUTING.md](CONTRIBUTING.md) and the checks of this repository |

Neither is ever force-pushed: the programs name commits of `source`.

## Work with it

The shell is not a program: a program's repository puts its own screens and the core beside it with [assemble.py](scripts/split/assemble.py), and builds that. To run or build one, start from [SAEngine Soil](https://github.com/Prince-Khan-workspace/saengine-soil). On `main` the two lists of a program's screens, `workbench/src/vs/workbench/saengine.programs.*.ts`, are empty, so that the shell can be type checked alone.

```console
cd packages/fem-viewer
npm ci && npm run build && npm test
cd ../..
python scripts/ci/check_ts_imports.py --update
```

The last one checks that no shared file imports a program. It also takes the imports between programs, which are not here, off its list: do not commit that change. The [workflow](.github/workflows/ci.yml) shows how the type check is run.

## What the code already does

The single app and the separate programs run this code.

- Draws a ribbon that shows tabs and buttons for the active editor, from a catalogue of tabs, groups and buttons. ([ribbonRegistry.ts](workbench/src/vs/workbench/contrib/saengineRibbon/browser/ribbonRegistry.ts))
- Shows a ribbon tool's inputs, results, tables and notes in one common panel, and can fill inputs from the selected member. ([engineDataPanelEditor.ts](workbench/src/vs/workbench/contrib/saengineProject/browser/engineDataPanelEditor.ts))
- Knows the open project and its part folders, and restores a protected folder or main file that is deleted. ([saengineProjectService.ts](workbench/src/vs/workbench/services/saengineProject/browser/saengineProjectService.ts))
- Shares one selected member, storey, grid line, object type or MEP item between the plan, 3D views, tables, explorer and properties. ([modelSelection.ts](workbench/src/vs/workbench/services/saengineProject/common/modelSelection.ts))
- Lets several engineers edit one part file at the same time through a Yjs relay that one of them hosts on the office network. ([coEditingRelay.ts](workbench/src/vs/platform/saengine/node/coEditingRelay.ts))
- Draws analysis models and results in 3D, with section cuts, measuring and hiding of elements. ([index.ts](packages/fem-viewer/src/index.ts))
- Saves through the project store of the core, and shows the parts that a program does not own read-only. ([projectStoreService.ts](workbench/src/vs/platform/saengine/node/projectStoreService.ts))
- Shows Saved, Unsaved changes, Saving or Save failed in the status bar, and saves automatically by default. ([saveStatus.contribution.ts](workbench/src/vs/workbench/contrib/saengineSaveStatus/browser/saveStatus.contribution.ts))
- Builds the Windows installer of the single app or of one program with a bundled Python, and can include EnergyPlus, LibreCAD and LibreDWG as optional components. ([build-installer.ps1](scripts/build-installer.ps1))

## Project files

**Edits or publishes**

- No project part of its own: editors save the part of the program they belong to
- For developers: the shell source, viewer packages, and the build and installer scripts the programs use

**Reads, never edits**

| What | From |
| --- | --- |
| JSON Schemas, defaults and guardrail limits, generated for the editors | [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core) |
| The descriptions of ribbon tools: id, title, part and input fields | [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core) |
| Project files, revisions and change notices, through the project store | [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core) |

## The work, in order

Done: no shared file imports a program, and a check keeps it so. A program names its screens in two list files and its parts, name, icons, extensions and Python packages in `programs/<id>/program.json`. The project store client is here, and the installer scripts take one program's definition.

1. Move the helpers that other programs' screens still import from Soil, Libraries and FEM into common shell code, each when its program leaves the single app.
2. Divide the rest of the ribbon catalogue by program; Soil's groups have a file of their own.
3. Carry the selection and "show on model" between programs through the project store.
4. Start the shell with an empty test program in the checks.
5. Measure the size, memory and start time of the first programs, and decide whether a lighter shell is worth it.
6. Publish a first numbered release.

## Done when

- [ ] The shell builds and starts with an empty test program and no engineering screens.
- [x] No shell folder imports a program's folder.
- [ ] The same scripts build an installer for the Hub and one for Soil, and both can be installed side by side.
- [ ] A selection made in one program reaches another program that has the same project open.

## What has to be untangled first

Nothing in the shared interface: the 11 imports that reached into a program are repaired, and the checks fail on a new one.

<details>
<summary>Code that is here</summary>

| Path | What |
| --- | --- |
| [`workbench`](workbench) | The Code-OSS fork with its theme and Bangla language pack, without the screens of any program |
| [`workbench/src/vs/platform/saengine`](workbench/src/vs/platform/saengine) | The project store client, co-editing, package download, local AI tool server and process services |
| [`workbench/src/vs/workbench/services/saengineProject`](workbench/src/vs/workbench/services/saengineProject) | Project, selection, part status, display unit and job services |
| [`workbench/src/vs/workbench/contrib/saengineRibbon`](workbench/src/vs/workbench/contrib/saengineRibbon) | The ribbon with its tabs |
| [`workbench/src/vs/workbench/contrib/saengineProject`](workbench/src/vs/workbench/contrib/saengineProject) | The common editor frame, tool panels, theme, tables, start page, overview and project flows |
| [`workbench/src/vs/workbench/contrib/saengineModel`](workbench/src/vs/workbench/contrib/saengineModel) | Model explorer and properties views |
| [`workbench/src/vs/workbench/contrib/saengineSaveStatus`](workbench/src/vs/workbench/contrib/saengineSaveStatus) | Save status |
| [`workbench/src/vs/workbench/contrib/saengineFeedback`](workbench/src/vs/workbench/contrib/saengineFeedback) | The bug report and feedback form and the opt-in diagnostics |
| [`workbench/src/vs/workbench/contrib/saengineUpdate`](workbench/src/vs/workbench/contrib/saengineUpdate) | The update check and component states |
| [`packages/fem-viewer`](packages/fem-viewer) | The 3D viewer for building and analysis models |
| [`scripts/split`](scripts/split) | Which file belongs to which repository, and the tool that puts a program's tree together |
| [`scripts/build-installer.ps1`](scripts/build-installer.ps1) | The installer build |
| [`scripts/installer`](scripts/installer) | The parts the installer build uses: bundled Python, optional components, notices and smoke tests |

</details>

## Not here

- Project file models, units and code packs: in [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core)
- Project launcher and part status across the suite: in [SAEngine Hub](https://github.com/Prince-Khan-workspace/saengine-hub)
- Borehole editor and site map: in [SAEngine Soil](https://github.com/Prince-Khan-workspace/saengine-soil)
- Floor plan editor and the 2D CAD editor package (packages/cad-editor): in [SAEngine Floor Plan](https://github.com/Prince-Khan-workspace/saengine-floorplan)
- The viewer included with exported web models (packages/web-viewer): in [SAEngine Drawings](https://github.com/Prince-Khan-workspace/saengine-drawings)
- Analysis and result screens, which use the 3D viewer package: in [SAEngine FEM](https://github.com/Prince-Khan-workspace/saengine-fem)

## The suite

| | |
| --- | --- |
| Shared | [Core](https://github.com/Prince-Khan-workspace/saengine-core) · **Shell** |
| Hub | [Hub](https://github.com/Prince-Khan-workspace/saengine-hub) |
| Setup | [Soil](https://github.com/Prince-Khan-workspace/saengine-soil) · [Codes](https://github.com/Prince-Khan-workspace/saengine-codes) · [Libraries](https://github.com/Prince-Khan-workspace/saengine-libraries) |
| Modeling | [Floor Plan](https://github.com/Prince-Khan-workspace/saengine-floorplan) · [3D BIM](https://github.com/Prince-Khan-workspace/saengine-bim) |
| MEP | [Plumbing](https://github.com/Prince-Khan-workspace/saengine-plumbing) · [HVAC](https://github.com/Prince-Khan-workspace/saengine-hvac) · [Electrical](https://github.com/Prince-Khan-workspace/saengine-electrical) · [Fire](https://github.com/Prince-Khan-workspace/saengine-fire) · [Coordination](https://github.com/Prince-Khan-workspace/saengine-coordination) |
| Analysis | [FEM](https://github.com/Prince-Khan-workspace/saengine-fem) · [Substructure](https://github.com/Prince-Khan-workspace/saengine-substructure) |
| Deliverables | [BOQ](https://github.com/Prince-Khan-workspace/saengine-boq) · [Drawings](https://github.com/Prince-Khan-workspace/saengine-drawings) |

The programs install and run separately. They work on the same project folder.

## Licence

AGPL-3.0. See [LICENSE](LICENSE).
