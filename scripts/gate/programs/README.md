# Gate test of the separate programs

Decides whether SAEngine Soil and SAEngine Hub can be published: it installs their setups on a clean
Windows machine and works with them as a person would, over the DevTools protocol. Each step passes,
fails or is skipped with a reason, and the next one runs in any case. The result is `passed` only when
no step was skipped, else `incomplete`. Without the setup of today's SAEngine the test fails;
`--without-saengine` leaves it out on purpose.

**On GitHub:** Actions > CI > Run workflow, choose the branch, tick **programs**. The run builds both
setups (`programs-soil`, `programs-hub`), then tests them (`programs-gate`). The table with every step
and the measured sizes, start times and memory is in the summary of the run; screenshots and logs are
in the artifact `gate-results`. Setups run only there: `gate.mjs` refuses them anywhere but on a
GitHub-hosted runner.

**On your computer**, without running a setup: put unpacked programs (`VSCode-win32-x64` of Soil,
`dist/SAEngine Hub`) as `stock/SAEngine Soil` and `stock/SAEngine Hub` into an empty folder, and today's
SAEngine as `stock/SAEngine` if you want its steps too.

    node answers.mjs <python of the full engine> "<Sample Frame>" reference.json
    node gate.mjs --home <that folder> --reference reference.json --out <new folder>

The programs run with that folder as their user folder. The test changes the copies there so that they
register nothing in Windows, and "installs" by moving them. What only real setups can show is skipped.

| Group | What it proves |
| --- | --- |
| Soil alone | install, start without the Hub, new project, borehole, answers equal to the full engine's, the page's site class, settlement and bearing tables too, map without a network, reopen, uninstall |
| Hub alone | install, start, new project with its own engine, the state of each part |
| Together | own folders and entries, the Hub starts Soil, a save in Soil reaches the Hub's tile, Soil outlives the Hub, one project open in Soil and today's SAEngine |
| Two engines | versions of one project saved by two engines at once: none is lost, and Soil says in plain words when the other was in its way |
| Figures | setup and installed size, start time, memory, three runs each |
| Update | a local server offers a newer version: found, a wrong SHA-256 refused, the right one downloaded, started and installed |
| Store | another program goes on saving while Soil, whose Python serves the project, is replaced and removed |
| End | the Hub is uninstalled while open, and closes when asked (its setup's log says so, as in the update); the projects and today's SAEngine stay |

The newer setup is the same build with a higher version stamp. It says nothing about a change between
two different builds. The server answers like GitHub does: a page may read the list of releases, but
not the files of a release.

| File | |
| --- | --- |
| `gate.mjs` | the steps |
| `answers.mjs` | the soil answers of an engine, to compare |
| `published.mjs` | downloads today's published SAEngine and checks its SHA-256 |
| `store_client.py` | the other program that shares a project |
| `lib/` | `cdp` (a window), `soil`, `hub` (what one does in them), `engine`, `updates` (the server), `windows` (installs, processes), `local` (without setups), `report` |
