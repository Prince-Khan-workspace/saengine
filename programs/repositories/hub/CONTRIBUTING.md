# Contributing to SAEngine Hub

By contributing you agree that your contribution is licensed under the [GNU AGPL-3.0-only](LICENSE). The [code of conduct](https://github.com/Prince-Khan-workspace/saengine/blob/main/CODE_OF_CONDUCT.md) of `saengine` applies here too.

## Where to make a change

The Hub's window (`src`, `ui`, `assets`, `test`, `scripts/pack.mjs`, `scripts/setup.mjs`, `scripts/hub.iss`, `package.json`) is edited here. Its engine (`python`, `programs/hub`) is edited in [saengine](https://github.com/Prince-Khan-workspace/saengine), the repository of the single app, until that app retires. Send the pull request there. The maintainer exports it to this repository: the branch `source` gets the commit, and `main` merges `source`. An export is refused when one of these files was changed here.

This page, [docs/engine.md](docs/engine.md), `scripts/fetch_pins.py` and the workflow `engine.yml` are in `saengine` too, in `programs/repositories`; the README and `ci.yml` are only here. Issues about what is in this repository are welcome here.

Never force-push `source` or `main`: programs are built from their commits.

## Claiming an issue (mandatory)

- **Assign the issue to yourself before you start**, or ask in it to be assigned, and say in a short comment what you will do.
- **An assigned issue is taken.** Pick an unassigned one, or ask the assignee in the issue before you help.
- **AI agents working for the maintainer** assign every issue they take to the maintainer's account, [@princekhan7748](https://github.com/princekhan7748), when they start.
- **Unassign yourself** with a comment if you stop.

## The import rule

The Hub's engine imports the shared core and itself, never another program. The Hub's window reads what other programs publish in the project and starts them; it needs none of them to run.

## The lock file

`suite.lock.json` names the commits of the shared repositories that this program is built from.

- Every commit is a full id on the branch `source` of its repository, never a branch or a tag.
- `scripts/split/repository.py` in `saengine` writes it: `--update-pins` takes what the shared repositories have published last. Without it the pins stay, so a new core or shell comes in only on purpose.
- The entry of this repository itself is the commit of `source` that `main` has merged. Do not edit it.

## The repository is public

No client data, real project files, secrets, personal paths or e-mail addresses. Cite building codes by clause and page and paraphrase them; do not copy their text or tables. Nothing asks which code is in use: values, methods and clause texts come from the code pack.
