# Contributing to SAEngine Core

By contributing you agree that your contribution is licensed under the [GNU AGPL-3.0-only](LICENSE). The [code of conduct](https://github.com/Prince-Khan-workspace/saengine/blob/main/CODE_OF_CONDUCT.md) of `saengine` applies here too.

## Where to make a change

The code here is edited in [saengine](https://github.com/Prince-Khan-workspace/saengine), the repository of the single app, until that app retires. Send the pull request there. The maintainer exports it to this repository: the branch `source` gets the commit, and `main` merges `source`. An export is refused when one of these files was changed here.

This page, the README and the workflows are in `saengine` too, in `programs/repositories/core`. Issues about what is in this repository are welcome here.

Never force-push `source` or `main`: programs are built from their commits.

## Claiming an issue (mandatory)

- **Assign the issue to yourself before you start**, or ask in it to be assigned, and say in a short comment what you will do.
- **An assigned issue is taken.** Pick an unassigned one, or ask the assignee in the issue before you help.
- **AI agents working for the maintainer** assign every issue they take to the maintainer's account, [@princekhan7748](https://github.com/princekhan7748), when they start.
- **Unassign yourself** with a comment if you stop.

## The import rule

The core never imports a program, inside functions neither. When a program needs a calculation of another one, it moves here. `scripts/ci/check_imports.py` checks it here, and in `saengine` with every program present.

A test here uses only the core. One that needs a program belongs to that program.

## The repository is public

No client data, real project files, secrets, personal paths or e-mail addresses. Cite building codes by clause and page and paraphrase them; do not copy their text or tables. Nothing asks which code is in use: values, methods and clause texts come from the code pack.
