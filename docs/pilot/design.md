# Stage 3 design (adopted)

ONE SOURCE, ONE PATH LIST, ONE ASSEMBLE STEP

`saengine` stays the only place where this code is edited until the single app retires. The new repositories receive exports and are pinned by commit. A program is built from an assembled tree: shell + core + the program's own files, in today's folder layout, plus the program's definition. The assembled tree looks like `saengine` with the other programs missing. So the existing build scripts work on it, and it can be tested in `saengine`'s own CI before anything is pushed elsewhere. No second build system, no namespace packages and no package registry.

1. PATH LIST. One file, scripts/split/paths.json, says which paths belong to core, shell, soil and hub (old names included, for history). Three tools read it: check_imports, the assemble step and the export. They cannot drift apart.

2. PROGRAM DEFINITION. programs/<id>/ holds:
   - product keys that differ: name 'SAEngine Soil', new AppIds, mutex, protocol, data folders, releasesUrl, setupName, and a saengineProgram block (id, owned parts, home part);
   - icons, extension keep-list, Python project file;
   - two small list files, saengine.programs.common.ts and saengine.programs.desktop.ts.
   workbench.common.main.ts and workbench.desktop.main.ts import those two files in place of today's saengine lines. In `saengine` they list every program; the Soil tree gets Soil's. The loader, HTML, checksums and build/next stay as they are.
   saengineProgram is in product.json so that the window, the shared process (store hello) and the build all see it. Without it, the program owns every part: today's behaviour.

3. ASSEMBLE. scripts/split/assemble.py --program soil --out <new folder>. It takes files from the current checkout, or from the three pinned repositories, merges product.json, copies icons and lists, filters features/index.json to the modules present, and commits the result locally so that the git-tracked-files and clean-tree checks work. It never writes into the source checkout. The real commits go into the About page and the source offer.

4. PYTHON. Small moves with re-exports, then a shared RPC host in the core with programs/soil.py and one file for all the rest. The host registers what it finds, so the single app keeps its 331 methods. `python -m saengine.rpc` does not change. opensees-studio gets openseespy and h5py as an extra. Soil installs numpy, scipy, shapely, pyproj, dulwich, pygls, pydantic, openpyxl, ezdxf, pillow and opensees-studio's base: about 300 MB of packages by the engine report, against about 870 MB.

5. SCREENS. Move the hidden couplings out of saengineFem, cut the 11 shared-to-program imports, and add a TypeScript import check. The ribbon loads only the catalogue groups of owned parts and skips buttons whose command does not exist. Soil opens on the soil report. Parts it does not own open on a read-only page with 'Open in ...'. The store client refuses to change them, except to create a missing file. The refusal must come before the 'save directly' fallback in ProjectStoreContribution.write.

6. HUB. It stays plain Electron and gets its own small engine (core + pipeline.status + a two-command entry point) and its own copy of Sample Frame. Its approved page requires it to create a project with no other program present, so running without an engine would not pass. It watches the active project's files for status and does not connect to the store.

7. REPOSITORIES. Export with git fast-export and excludes, layout unchanged. Each new repository has a generated `source` branch and a `main` that merges it and adds its own files. The shell export leaves out every program's screens; its own list files are empty. Soil's repository holds its Python, its screens, tests, programs/soil and suite.lock.json with the core and shell commits. The Hub's is the same, for core and the shell's installer scripts. Never force-push.

ORDER: A0 first. Then A1 to A4 in the single app; each is safe to ship there. Then B1 to B3 build Soil and the Hub from `saengine`, and C1 proves the gate on a clean runner. Only then D1 and D2 move them to their own repositories and repeat C1 from there. Problems then show up before anything public depends on them.

CAN BE LEFT FOR LATER WITHOUT FAILING THE GATE
- Splitting the remaining RPC methods, features and catalogue by program (only Soil's part and 'the rest' now).
- The 36 imports from other programs into Soil's screens: needed when Soil leaves the single app, not to build Soil.
- The published soil result and BOQ/FEM/Drawings reading it.
- Selection and 'show on model' between programs, co-editing across programs. This is on the shell page's list but not in the plan's stage 3 gate; say so there.
- AI in Soil (open question 10), Model Explorer, package manager, terrain survey import. Without the last one, Soil can only recompute an existing terrain; state it in the release notes, or take the small panel addition in A3.
- Finding programs in a custom install folder, removing the sessions window, dropping scipy, a lighter shell.

CANNOT BE LEFT: the store process on uninstall and update; the program name in the store hello; setup names and AppIds; read-only parts; Soil's two edits of Project Settings; the Hub's own engine, installer and update check.

DECISIONS FOR THE OWNER
1. May Soil edit site location, wind, zone, allowable bearing and code pack until Codes exists? Proposed: yes, as a named exception written in the program definition, because Soil alone is otherwise stuck on the defaults.
2. Publishing the exports to the public core, shell, soil and hub repositories, and later the first releases. The builds only make drafts.
3. The Hub's size: about 290 MB of packages with New Project's member sizing (hub report's figure), or about 70 MB with empty projects only.
4. Installing the test setups on this PC. Until then the measurements come from a CI runner.

## Decided by the coordinator
- Soil may edit, as a NAMED exception in its program definition, only these Project Settings values until Codes exists: site.location, zoneCoefficient, windSpeed, foundation.allowableBearing and the code pack. Everything else outside its part is read-only.
- The Hub engine includes member sizing for New Project.
- Nothing is installed on this PC; installs are tested on a CI runner.
- Nobody pushes, publishes, tags or merges except the coordinator.

## Corrections to the maps
- screens: 'Soil edits another program's part' in ONE place. There are TWO. Besides editBearingOverride (soilEditor.ts:795-843), applyCodeSite (soilEditor.ts from about :3001, edit at :3020; button 'Apply to Project Settings' in soilMapView.ts:189) writes site.location, zoneCoefficient and windSpeed into 02 Project Settings. If only the first is replaced, the map button breaks on save as soon as part ownership is enforced.
- screens step 4: the program definition is 'a small constant set by the entry list', and the store's hello must send that name. These do not fit together. The hello is sent by projectStoreService.ts:199, which runs in the shared process (sharedProcessMain.ts:440, :533), and that process never loads the workbench entry list. The identity must be a product.json key, which every process and the build can read. product.overrides.json already works for running from source (bootstrap-meta.ts:22-26, only with VSCODE_DEV).
- engine: 'in a Soil-only engine these [7] panels would fail'. The cause is right, but the symptom matters. I ran them with the other programs blocked. Only soil_earth_pressure raises. The other six return normally with problems=['BLOCKED saengine.plumbing'], because they catch every exception. A test that only checks for 'no exception' would pass on a broken engine. The split test must compare answers with the full engine's.
- history: 'Soil alone has no RPC server' because rpc imports the other programs. It does start. With fem, substructure, boq, all MEP, drawings, report, pipeline, actions, office, openseespy, h5py, gmsh, ifcopenshell, sectionproperties and others blocked, create_server() registered all 331 methods (engine's reading is right). The split is needed to keep program code out of the core, to stop the MEP warm-up (server.py main) and to refuse foreign methods cleanly. It is not needed to make the server start.
- build: opensees-studio can perhaps be skipped, saengine installed with --no-deps and pip check skipped. Rejected. Site response and records need opensees_studio.core (structural/spectral_matching.py:58; structural/records.py:219, 232, 268, 388, 470). The base dependencies of third_party/opensees-studio/pyproject.toml:22-29 include h5py, openseespy and openseespywin. Moving those three to an extra keeps pip check working in bundle-python.ps1.
- build: steps a-d (prune extensions and Python, no TypeScript work) 'give a measurable Soil installer first'. That would be the single app with every screen under another name. It is a useful trial of the packaging, but its size, memory and start time must not be reported as the pilot's, and it does not meet the plan's 'only its own screens'.
- history: the path lists are not ready to freeze. The Soil list leaves out features/studies_site.py, while engine and the Soil page give it to Soil (it writes 01 Soil Report/terrain.json, studies_site.py:58). The core list leaves out features/studies_common.py (used by studies_site.py:20 and exports_exchange), features/export.py and the RPC host, which does not exist yet. check_imports.py:84 and :115 still file export under drawings and studies_ under fem. By history's own rule a later path addition changes the published commit ids, so the repairs must come before the first export.
- history: exports contrib/saengineSoil to the Soil repository AND all of workbench to the shell. That puts Soil's screens in two repositories and every other program's screens in the shell, against the shell page's 'no engineering screens'. It is avoidable: git fast-export accepts ':(exclude)path'. I tried it on workbench/contrib without saengineFem and saengineMep: 8 s, 604 commits, both folders absent. I did not re-test id stability with excludes.
- history: extend_path is a required repair and 'not tried yet'. engine did try it, with two source folders and all 215 features. It is also not needed for the pilot if the build puts core and program files into one source tree, as proposed here.
- screens: a second pair of entry files with changes to build/next/index.ts, workbench.ts and eslint is presented as the way. The esbuild in/out claim is correct (build/next/index.ts, entryPoints [{in,out}]), but none of that is needed. product.json and the icons must be replaced in a separate checkout anyway, so the same step can replace two small list files. The lint rule for the entry files still needs a look.
- history and build: the project store's CI is failing or in progress. Out of date: run 52282524608 on d9530fb4 (side/project-store) completed with success. The branch is 3 commits ahead of workspace/beta and 0 behind.
- engine and history propose different fixes for features/index.json (one index file per owner, merged along __path__). For the pilot neither is needed. Correcting run.__module__ in soil_feature_utils.register_tab and filtering index.json to the modules present when the tree is assembled is enough.
- Confirmed, so the design may rest on them: the 11 shared-to-program TypeScript imports, three of them to femAnalysisRunner; soil commands, saengine.engine.request and the Python/map/QGIS settings registered in saengineFem.contribution.ts:38-140, 381-450, 959-996, 1080; the double registration of saengine.soil.openInQgis (saengineSoil.contribution.ts:228 and saengineFem.contribution.ts:993); the dead commands saengine.project.showSoil and saengine.ribbon.openSection.*; the setup-name regex (updateCheck.ts:20); release.yml starting only on Pre-Alpha-v*; status.py:22, :128, :352 importing fem.derive and boq.quantities for small text-stamp functions; library/sections.py:27-29 importing sectionproperties at module level; the Hub having no engine, installer or update check.

## Gaps
- STORE PROCESS OUTLIVES ITS PROGRAM. The store runs as <first program>\resources\python\python.exe (store/client.py:36-46, cwd in the same folder) and serves the other programs too. If Soil started it and Soil is then uninstalled while another program has the project open, that python.exe is still running from Soil's folder and the folder cannot be fully removed. An update has CloseApplications=force (code.iss:67) and deletes resources\python first (:104); I expect it to end the process and the other client to start its own store, but nobody tested this. The uninstaller has no such step for Python (only the tunnel program, :1603-1606). This directly touches 'installs, updates and runs alone'.
- STORE VERSION SKEW. Clients send protocol 1, but service.py _serve does not compare it, and the service that runs is the version of whichever program opened the project first. Separately updated programs need a rule before the first release: additive changes only, plus a clear refusal of an unknown protocol.
- VERSIONS AND SHARING FROM TWO PROCESSES. The per-project versions lock is a threading.Lock inside one engine (server.py:457-482). Soil and SAEngine open on one project have two engines. The history itself is safe (set_if_equals, versions.py:809), but the git index rewrite and the packing every 20 versions are not coordinated. Whether share sync, part locks and heartbeats treat two programs of one engineer as one person was not looked at.
- FILES OUTSIDE THE STORE. 01 Soil Report/terrain.json, the soil exports and GIS files are written directly (gis/terrain.py:593, studies_common.py:78). They are not in WATCHED (store/files.py:37-51). Two programs writing them have no conflict check. Acceptable in the pilot only because Soil is meant to be the one writer; the single app's Office Tools can still write terrain.json.
- SOIL ALONE CANNOT SET THE CODE PACK OR SITE LOCATION. The approved rule makes Project Settings Codes' part, and Codes does not exist yet. With Soil only, a new project keeps the default pack and town, and the site class and spectra use them. The owner must choose: a named exception for site.location, zoneCoefficient, windSpeed, foundation.allowableBearing and the pack until Codes ships, or read-only with that limit stated.
- PROOF OF 'UPDATES ALONE'. The check ignores drafts (updateCheck.ts pickUpdate) and the release workflow only makes drafts. A real update needs two published releases in a public repository, which only the owner can authorise. It can be proven without publishing: product.json is read at run time, so a test can point an installed copy's releasesUrl at a local server with a higher version. Whether the request service accepts a local http address was not tested.
- SIGNING. The setups are unsigned. The project notes say Smart App Control blocks unsigned setups and that SignPath refused the certificate. Two more unsigned installers multiply this. The gate can pass on a clean CI runner and still fail on an engineer's PC.
- SHARED USER FOLDER. User code packs and the trust list are kept in %APPDATA%\SAEngine (codes/trust.py:34-35, codes/registry.py:7) and the section cache in %LOCALAPPDATA%\SAEngine (library/sections.py:144-152) whatever the program. This is useful sharing, but it is also the single app's own user-data folder. Decide it knowingly, and check that removing the single app does not delete it.
- ASSEMBLED BUILDS HAVE NO SINGLE COMMIT. bundle-python.ps1 ships only files that git tracks, and build-installer.ps1 marks a dirty tree and stamps one commit for the source offer. A tree put together from core, shell and Soil needs its own local commit for the first two, and the three real commit ids in the About page and the AGPL source offer.
- MIXED LIFE WITH THE SINGLE APP. The installed app here is 0.0.53, which has no store and writes directly. The store notices this within about a second, but Soil 0.1 beside an older SAEngine is the normal case for users during the change and is in nobody's test list.
- NOT CHECKED BY ME: no build, installer, app start, type check or pip install was run. I did not verify the size and memory figures, the 137-file closure after the cuts, the Hub timings, which extensions the shell needs, that upstream chat behaves without Copilot, the 230 soil tests, the stable-id result, or Electron running from a renamed electron.exe. The sessions window (22 MB, checksummed) stays in Soil until someone checks whether it can go. I did not read code.iss in full, nor how share locks work.

## Work packages

### A0 Merge the project store
Repo saengine; depends on []

Merge side/project-store into beta in the workspace remote. CI run 52282524608 passed on d9530fb4; beta has nothing the branch lacks. All later work and every export starts from beta. The coordinator does this under the user's own instruction; it is not part of this read-only task.

VERIFY: The CI run on the merge commit is green, and python/src/saengine/store exists on workspace/beta.

### A1 Python repairs
Repo saengine; depends on ['A0']

Moves with a re-export at the old path, no change in results. (1) plumbing/project.py finite() to a shared module; use it in rpc/u6d_handlers.py:27 and rpc/handlers.py. (2) substructure/earth_pressure.py into ground under a new name (u6d_handlers.py:228). (3) The stamp functions and constants of fem/derive.py (mep_stamp :263, CODE_TABLES_KEY :335, code_tables_of :352, code_settings_stamp :361, objects_stamp :389) and boq/quantities.py materials_stamp :3287 into a shared project/stamps.py; pipeline/status.py uses it. (4) library/sections.py: import sectionproperties inside the functions that need it. (5) third_party/opensees-studio/pyproject.toml: openseespy, openseespywin and h5py to an extra 'run', requested by python/pyproject.toml. (6) soil_feature_utils.register_tab sets run.__module__ to the handler's module; regenerate features/index.json. (7) check_imports.py OWNERS: studies_site to soil; studies_common and features.export to shared. (8) store/service.py: refuse an unknown protocol with a clear message; write the additive-only rule in docs/project-store.md.

VERIFY: Full test suite and import check in CI; the baseline count falls and never rises. A new test blocks every other program and the unwanted packages, calls all soil methods and the 215 soil and terrain features on a copy of Sample Frame, and compares each ANSWER with the full engine's, because broken panels return 'problems' instead of raising. Part status is identical before and after on Sample Frame and on a project with FEM results, a bill and exports. The bundled single app still passes pip check.

### A2 Engine host by program
Repo saengine; depends on ['A1']

New shared rpc/host.py (converter, workers, job wrapper, versions lock, stdin/stdout, main) and rpc/shared.py (saengine/*, library/check and limits, codes, hazard, archive, versions, share, features). Package rpc/programs/ with soil.py (14 soil methods, 7 panels, 3 office/terrain*) and rest.py (everything else, with the MEP warm-up). The host registers the program files it finds. rpc/server.py and rpc/handlers.py stay as thin re-exports, because 64 test files name them. project/exportArchive gets the part statuses through a hook and works without them. saengine.__version__ becomes the core's version; the program's name and version are passed separately into the archive. Method names on the wire do not change.

VERIFY: A test pins the set of 331 method names in the single app. With only shared and soil files present, the real server process starts over stdio, answers every soil method, refuses a foreign method with a clear error and does not load the MEP modules. The archive opens in both directions between the single app and a Soil-only engine.

### A3 Screens: shared code free of programs
Repo saengine; depends on ['A0']

In workbench/src/vs/workbench. (1) resolvePython and the saengine.python.path setting into a shared module; use it in projectBackend, projectStore, saengineComponents, FemAnalysisRunner. (2) saengine.engine.request, library.check, library.limits, checkPythonRuntime and restartEngine into saengineProject/electron-browser. (3) The soil commands and map/QGIS settings into saengineSoil/electron-browser/soilBackend.contribution.ts; give the QGIS bridge its own id, which also repairs the ribbon button. (4) New Project wizard, structural import, Revit link, u3Panels, Exports and drawing preview registrations, Run All title-bar item and F5 out of the shared contributions into a file only the full program list imports; shared ids and modelEditors.css to saengineProject. (5) The two list files saengine.programs.common.ts and saengine.programs.desktop.ts, imported by the two main files; lint rule for them. (6) A TypeScript import check beside check_imports.py: no shared folder imports a program, no new program-to-program import. Optional small addition: survey import fields in Soil's existing terrainProfile panel, calling office/terrainImport.

VERIFY: Type check, lint and workbench unit tests in CI; the new import check reports 0 shared-to-program imports. Walk the single app once: Soil report, map, Open in QGIS from ribbon and map, New Project, Run All, Exports, start page. List every saengine.* command registered before and after: only the renamed QGIS bridge may differ.

### A4 Program identity, owned parts and setup names
Repo saengine; depends on ['A3']

(1) saengineProgram and saengineUpdate.setupName in product.json, defaults equal to today. (2) projectStoreService.ts:199 sends the program's name. (3) Ribbon: only catalogue groups of owned parts are registered; buildRibbonGroups skips saengine.* items whose command is not registered; the generator writes the Soil groups to a file of their own while tabs and scope types stay complete. (4) ProjectWindowContribution opens the program's home part instead of the plan. (5) Parts not owned: read-only page made from PlaceholderEditor with 'Open in ...'; ProjectStoreContribution.write refuses a change before any direct-save fallback, but still allows base 'absent'. (6) Soil's editBearingOverride and applyCodeSite follow the ownership rule or the owner's named exception. (7) Hub button in the title bar, hidden in the single app; it starts the Hub with a cleaned environment. (8) A plain New Project on the start page that needs no engine wizard. (9) updateCheck.ts, saengineComponents.ts, build-installer.ps1, release.py and smoke-test.ps1 use setupName. (10) code.iss: publisher URLs and version from definitions, no file types for a program that wants none, and the uninstaller ends python.exe processes running from its own resources\python folder.

VERIFY: Unit tests: with no saengineProgram the behaviour is as before; with the Soil definition only Home, the nine soil tabs and a short project tab show; saving bim.json is refused, creating a missing bim.json is allowed; both settings edits behave as decided. updateCheck tests: Soil ignores a SAEngine setup and the reverse. A single-app test build has the same setup name and AppId as 0.0.54.

### B1 Path list, assemble step and per-program build
Repo saengine; depends on ['A2', 'A4']

scripts/split/paths.json and scripts/split/assemble.py as in the design; programs/soil/ (product keys with new AppIds, icon, art, extension keep-list, Python project file, list files). build-installer.ps1, bundle-python.ps1, smoke_model.py, write_notices.py and gulp-packaging-fixes.cjs take what differs from the program definition: Python list and modules to test, viewer bundles required or not, extensions deleted after gulp (Copilot must be built first and then removed), local source maps and unused locales removed. Real commits of core, shell and program are passed for the version stamp and source offer. A manual workflow job builds one program from an assembled tree on windows-2022. Fix the tag trigger in release.yml (Alpha-v*).

VERIFY: In CI, assemble Soil from the current commit: no file of another program is in the tree, the import checks pass on it, type check passes, and the soil tests pass there with only Soil's Python packages installed. The job produces SAEngine-Soil-x64-user-setup-<version>.exe with its .sha256. The unchanged command still builds the single app.

### B2 Hub engine
Repo saengine; depends on ['A1', 'B1']

A small entry point in pipeline with only `status` and `new-building`, printing the same JSON as saengine.cli today and without loading the action catalogue or ezdxf. programs/hub/ with the Python list: pydantic, numpy, shapely, scipy, sectionproperties, concreteproperties, dulwich if needed. Path-list entries for pipeline/__init__.py, pipeline/status.py, the entry point and Sample Frame.

VERIFY: With only shared modules and pipeline.status present and nothing else installed: status equals the full engine's on Sample Frame and on a project with results; new-building works for concrete frame, walls, flat slab, steel and mat footings, and with a second code pack. Each project it creates passes the full engine's validation.

### B3 Hub program: own engine, installer, updates
Repo saengine-hub; depends on ['B2']

src/engine.js and main.js: use the bundled engine and sample first, the SAEngine folder only to open parts that are not separate yet. projects.js: leave *.saengine-tmp out of the stamp. Watch the active project's folder with a delay and refresh its status. Accept a project folder at first start and from a second instance. AppUserModelId; update check with the workbench's rules (own repository, SHA-256, download only on a click). Pack: Electron's files renamed to 'SAEngine Hub.exe', app files, engine; a short Inno script with its own AppId into Programs\SAEngine Hub. CI for tests and a manual installer job.

VERIFY: node --test, with new tests for the stamp, argument handling, engine choice and update choice. On a clean Windows runner without SAEngine: install, start, create a project, see its status, uninstall and find the folder gone.

### C1 Gate test and measurements
Repo saengine; depends on ['B1', 'B3']

A job on a clean Windows runner that uses the finished setups. Alone: Soil only (new project, borehole, soil report, map without network, reopen) and Hub only. Together: single app, Hub and Soil installed; three folders and three uninstall entries; Hub starts Soil on its project; a save in Soil changes the Hub's tile untouched; Hub killed, Soil still saves. Store: Soil starts the store, a second program connects, then Soil is updated and later uninstalled; the other keeps saving and Soil's folder is gone. Soil beside an older SAEngine 0.0.53 on one project. Two engines saving versions at once. Update: point the installed product's releasesUrl at a local server with a newer version and take the update. Record installer size, installed size, memory with a project open, and start time three times each, beside the single app on the same runner.

VERIFY: Every step passes from a script, with the log and figures kept as a run artefact and written into docs/perf and the plan. The single app's own smoke test still passes. Site class, bearing table and settlements of Sample Frame are the same in Soil and the single app.

### D1 First export of core and shell
Repo saengine-core, saengine-shell; depends on ['C1']

scripts/split/export.py: git fast-export with the frozen path list and excludes into a scratch repository, layout unchanged, old names included. It stops if the published `source` is not an ancestor of the new export. `main` merges `source` and adds README status, pyproject, CI, AGENTS and CONTRIBUTING (edit in saengine; issue-assignment rule). Core: shared Python, RPC host, opensees-studio, shared tests with Sample Frame. Shell: workbench without any program's screens and with empty list files, fem-viewer, build and installer scripts. Search the exported content for secrets and copyrighted tables first. The first push needs the owner's yes: the repositories are public.

VERIFY: Exporting twice gives the same commit ids, and a later commit gives a descendant (repeat this with excludes, on the machine that will run it). Core CI: import check, tests with only the core installed, a store test on Windows. Shell CI: type check and a start with the empty program.

### D2 Soil and Hub from their own repositories
Repo saengine-soil, saengine-hub; depends on ['D1']

Export Soil (python soil, gis, features/soil*, studies_site, rpc/programs/soil.py, its tests, manual chapter, contrib/saengineSoil, programs/soil) and the Hub's engine files. suite.lock.json with the full commit of core and shell; a fetch script checks them; assemble runs from the fetched folders instead of from saengine. Build workflows make draft releases only. Update the repository pages and docs/app-split-plan.md: what is done, the measured figures, what was left for later.

VERIFY: The Soil tree assembled from the pinned repositories equals the one assembled from the same saengine commit, file by file, apart from the commit stamps. C1 passes again with setups built in the two repositories. After the owner publishes a first and second release, a real update is taken once in each program. Then stop: stage 4 is not started.

## What the Hub (already written, scratchpad/hub-pilot, branch pilot) needs from B2
- A folder with python\python.exe, passed as `npm run pack -- --engine <folder> --sample <Sample Frame>`; it lands in resources/engine.
- `python -I -m saengine.pipeline.hub status <root> --json` and `... new-building <spec.json> <folder> --json`. Stdout holds only the JSON document: `status` has `parts` and `next`; `new-building` has `newBuilding.root` and `newBuilding.notes`. Failures in `error`, or as a plain last line on stderr.
- `status` writes nothing into the project; temporary files end in .saengine-tmp. It should be fast: its run time is the delay on a tile.
- Compiled bytecode, and the licence files of Python and its packages, in the folder.
