# The Hub's engine

The Hub's window is plain Electron and edited in this repository. The states of a project's parts
and new projects come from a small Python engine with two commands, `status` and `new-building`
(`python/src/saengine/pipeline/hub.py`).

| What | Where |
| --- | --- |
| The engine's own files: `python`, `programs/hub` | Here, exported from [saengine](https://github.com/Prince-Khan-workspace/saengine), where they are edited |
| The shared calculations and project files | [saengine-core](https://github.com/Prince-Khan-workspace/saengine-core), at the commit in [suite.lock.json](../suite.lock.json) |
| The scripts that put it together and bundle Python | [saengine-shell](https://github.com/Prince-Khan-workspace/saengine-shell), at the commit in the same file. None of its interface is in the engine |

## Build it

On Windows, with Python 3.12, Node.js 22 or later, git and the full history of this repository:

```powershell
python scripts\fetch_pins.py
python .pins\shell\scripts\split\assemble.py --program hub --checkout . --out ..\hub-tree
powershell -ExecutionPolicy Bypass -File .pins\shell\scripts\installer\build-engine.ps1 -Tree ..\hub-tree -OutDir ..\hub-engine
npm ci
npm run pack -- --engine ..\hub-engine\engine --sample "..\hub-tree\workbench\resources\saengine\samples\Sample Frame"
npm run setup
```

On GitHub, run the workflow **Engine** by hand. Then run **CI** by hand with **setup** ticked, the
id of the first run as `engine_run`, and `Prince-Khan-workspace/saengine-hub` as
`engine_repository`.

`split.json` in the assembled tree and `THIRD_PARTY_NOTICES.txt` in the engine name the commits it
was made from.
