# SPDX-License-Identifier: AGPL-3.0-only
"""Tests of the tool that exports one repository's files with their history (scripts/split/export.py).

python -m pytest -q scripts/ci/tests
"""

from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "split" / "export.py"
spec = importlib.util.spec_from_file_location("split_export", SCRIPT)
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)

PATHS = {
    "programs": {},
    "mustBeListed": ["app/new*"],
    "paths": {
        "core": ["lib/"],
        "shell": ["app/", "app/[x].txt"],
        "soil": ["app/soil/"],
        "saengine": ["docs/", "app/fem/", "app/shared/fem*"],
    },
    # What moved between groups: app/fem/style.css to the shell, lib/ifc.py out of the core.
    "old": {
        "shell": ["app/fem/style.css"],
        "core": ["app/soil/bearing.py"],
        "saengine": ["lib/ifc.py", "lib/vendor"],
    },
}


def git(folder: Path, *args: str) -> str:
    who = ["-c", "user.name=Test", "-c", "user.email=test@example.invalid"]
    command = ["git", "-C", str(folder), *who, "-c", "core.autocrlf=false", *args]
    return subprocess.run(command, capture_output=True, check=True, encoding="utf-8").stdout.strip()


def commit(folder: Path, message: str, files: dict[str, str | None]) -> str:
    """Commits ``files``, path to content; None deletes the file."""
    for name, content in files.items():
        path = folder / name
        if content is None:
            path.unlink()
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
    git(folder, "add", "--all")
    git(folder, "commit", "--quiet", "-m", message)
    return git(folder, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    folder = tmp_path / "saengine"
    folder.mkdir()
    git(folder, "init", "--quiet", "--initial-branch=main")
    start = {
        "lib/a.py": "a\n",
        "lib/ifc.py": "ifc\n",
        "app/main.ts": "main\n",
        "app/[x].txt": "a name with signs git reads as a pattern\n",
        "app/m\u00fc laut.txt": "a name that is not ASCII\n",
        "app/fem/fem.ts": "fem\n",
        "app/fem/style.css": "style\n",
        "app/shared/femPanel.ts": "panel\n",
        "app/shared/list.ts": "list\n",
        "app/soil/soil.ts": "soil\n",
        "app/soil/bearing.py": "bearing\n",
        "docs/plan.md": "plan\n",
        "lib/vendor": "a file here, a folder of the core later\n",
    }
    commit(folder, "one", start)
    moves = {
        "app/fem/style.css": None,
        "app/shared/style.css": "style\n",
        "app/soil/bearing.py": None,
        "lib/bearing.py": "bearing\n",
        "lib/ifc.py": None,
        "docs/ifc.py": "ifc\n",
        "lib/vendor": None,
    }
    commit(folder, "two: files move between the groups", moves)
    commit(folder, "three", {"lib/vendor/v.py": "v\n"})
    commit(folder, "four: only a document", {"docs/plan.md": "new plan\n"})
    return folder


@pytest.fixture
def run(repo: Path, tmp_path: Path):
    """Exports a group to a new folder."""
    empty = tmp_path / "published"
    empty.mkdir()
    git(empty, "init", "--quiet", "--bare")
    made = []

    def export(group, ref="HEAD", published=empty, data=PATHS, first=None):
        out = tmp_path / f"out{len(made)}"
        made.append(out)
        paths = tool.split_paths.PathList(data)
        first = published == empty if first is None else first
        tool.export(group, out, repo=repo, ref=ref, published=published, first=first, paths=paths)
        return out

    return export


def tip(out: Path) -> str:
    return git(out, "rev-parse", "source")


def files(out: Path, ref: str = "source") -> set[str]:
    listing = git(out, "-c", "core.quotePath=false", "ls-tree", "-r", "--name-only", ref)
    return set(listing.splitlines())


def test_the_longest_entry_decides_and_no_file_is_in_two(run, repo):
    trees = {group: files(run(group)) for group in ("core", "shell", "soil")}
    assert trees == {
        "core": {"lib/a.py", "lib/bearing.py", "lib/vendor/v.py"},
        "shell": {
            "app/main.ts",
            "app/[x].txt",
            "app/m\u00fc laut.txt",
            "app/shared/list.ts",
            "app/shared/style.css",
        },
        "soil": {"app/soil/soil.ts"},
    }


def test_old_names_carry_the_history(run):
    core, shell, soil = run("core"), run("shell"), run("soil")
    assert files(core, "source~2") == {"lib/a.py", "app/soil/bearing.py"}
    assert git(core, "log", "--follow", "--format=%s", "--", "lib/bearing.py").count("\n") == 1
    # An old name of the shell below a folder of another program, which stays out.
    assert "app/fem/style.css" in files(shell, "source~1")
    assert not {"app/fem/fem.ts", "app/shared/femPanel.ts"} & files(shell, "source~1")
    # A commit that touched nothing of a group is not in its history.
    assert git(core, "rev-list", "--count", "source") == "3"
    assert git(soil, "log", "--format=%s", "source") == "one"


def test_the_same_commit_gives_the_same_ids(run, repo):
    before = {group: tip(run(group)) for group in ("core", "shell", "soil")}
    git(repo, "tag", "a-tag")
    git(repo, "config", "i18n.commitEncoding", "latin1")
    assert {group: tip(run(group)) for group in before} == before


def test_a_later_commit_goes_on_top(run, repo, capsys):
    first = run("core", ref="HEAD~3")
    second = run("core", published=first)
    assert "goes on top" in capsys.readouterr().out
    # Safe: a new file in a listed folder, and an entry for a path that never was.
    commit(repo, "five", {"lib/new.py": "new\n", "tools/t.py": "t\n"})
    data = {**PATHS, "paths": {**PATHS["paths"], "core": ["lib/", "tools/"]}}
    third = run("core", published=second, data=data)
    assert git(third, "merge-base", tip(second), "source") == tip(second)
    assert "tools/t.py" in files(third)


def test_a_merge_keeps_the_commits_of_both_sides(run, repo):
    """Also when its result equals one side, which git's default history follows alone."""
    git(repo, "branch", "side")
    commit(repo, "on main", {"lib/a.py": "b\n"})
    first = run("core")
    git(repo, "checkout", "--quiet", "side")
    commit(repo, "the same on the side", {"lib/a.py": "b\n"})
    commit(repo, "and more", {"lib/a.py": "c\n"})
    git(repo, "checkout", "--quiet", "main")
    git(repo, "merge", "--quiet", "-X", "theirs", "-m", "merge", "side")
    assert (repo / "lib/a.py").read_text(encoding="utf-8") == "c\n"
    second = run("core", published=first)
    subjects = git(second, "log", "--format=%s", "source").splitlines()
    assert {"on main", "the same on the side", "and more", "merge"} <= set(subjects)


def test_a_changed_owner_of_published_files_is_refused(run, tmp_path):
    published = run("core")
    old = {**PATHS["old"], "core": [], "soil": ["app/soil/bearing.py"]}
    with pytest.raises(tool.ExportError, match="Do not force-push") as error:
        run("core", published=published, data={**PATHS, "old": old})
    assert tip(published) in str(error.value)
    # What was refused is there to look at, but not as the branch to push.
    refused = tmp_path / "out1"
    assert git(refused, "for-each-ref", "--format=%(refname:short)") == "unchecked"


def test_an_older_commit_and_a_commit_made_by_hand_are_refused(run, repo, tmp_path):
    published = run("core")
    with pytest.raises(tool.ExportError, match="Refused"):
        run("core", ref="HEAD~3", published=published)
    clone = tmp_path / "clone"
    git(tmp_path, "clone", "--quiet", "--branch", "source", str(published), str(clone))
    commit(clone, "by hand", {"lib/a.py": "edited\n"})
    with pytest.raises(tool.ExportError, match="by hand"):
        run("core", published=clone)


def test_a_published_repository_without_source_is_only_right_at_first(run, repo):
    published = run("core")
    git(published, "update-ref", "-d", "refs/heads/source")
    with pytest.raises(tool.ExportError, match="has no branch source.*restore it"):
        run("core", published=published)
    run("core", published=published, first=True)


def test_a_relative_folder_counts_from_the_current_one(run, tmp_path, monkeypatch, capsys):
    published = run("core")
    monkeypatch.chdir(tmp_path)
    run("core", published=Path(published.name))
    out = capsys.readouterr().out
    assert f"{published} has it already" in out and "do not push it" in out


def test_only_what_beta_has_is_exported(repo, tmp_path, monkeypatch, capsys):
    """Against the published repositories: the commit, the path list and the tool are all kept."""
    commit(repo, "the tool", {f"docs/{Path(name).name}": "tool\n" for name in tool.DECIDES})
    for name in ("saengine", "saengine-core"):
        git(tmp_path, "init", "--quiet", "--bare", f"github/{name}.git")
    monkeypatch.setattr(tool, "SOURCE_URL", (tmp_path / "github/saengine").as_uri())
    monkeypatch.setattr(tool, "REPO", repo)
    monkeypatch.setattr(tool, "DECIDES", [f"docs/{Path(name).name}" for name in tool.DECIDES])

    def export(ref="HEAD"):
        out = tmp_path / f"out-{len(list(tmp_path.iterdir()))}"
        paths = tool.split_paths.PathList(PATHS)
        return tool.export("core", out, repo=repo, ref=ref, first=True, paths=paths)

    def push():
        git(repo, "push", "--quiet", str(tmp_path / "github/saengine.git"), "HEAD:beta")

    with pytest.raises(tool.ExportError, match="has no branch beta"):
        export()
    push()
    decided = git(repo, "rev-parse", "HEAD")
    export()
    assert f"are those of {decided}" in capsys.readouterr().out

    commit(repo, "only here", {"lib/a.py": "local\n"})
    with pytest.raises(tool.ExportError, match="is not in beta.*squash"):
        export()
    export("HEAD~1")
    commit(repo, "a list that is only here", {"docs/paths.json": "changed\n"})
    with pytest.raises(tool.ExportError, match="is not in beta"):
        export("HEAD~2")
    push()
    export()
    (repo / "docs/paths.json").write_text("not committed\n", encoding="utf-8")
    with pytest.raises(tool.ExportError, match=r"(?s)not committed.*docs/paths\.json"):
        export()


def test_a_path_without_an_owner_is_refused(run, repo):
    commit(repo, "a new part", {"app/newPart/n.ts": "n\n"})
    commit(repo, "gone again", {"app/newPart/n.ts": None})
    with pytest.raises(tool.ExportError, match="app/newPart/n.ts"):
        run("shell")


def test_a_published_repository_that_cannot_be_read_stops_it(run, tmp_path):
    with pytest.raises(tool.AssembleError, match="ls-remote"):
        run("core", published=tmp_path / "nowhere")
    assert not (tmp_path / "out0").exists()


def test_what_it_does_not_export(run, repo, tmp_path):
    with pytest.raises(tool.ExportError, match="no repository"):
        run("saengine")
    (tmp_path / "out1").mkdir()
    (tmp_path / "out1" / "file").write_text("mine", encoding="utf-8")
    with pytest.raises(tool.ExportError, match="not a new or empty"):
        run("core")
    shallow = tmp_path / "shallow"
    git(tmp_path, "clone", "--quiet", "--depth=1", repo.as_uri(), str(shallow))
    with pytest.raises(tool.ExportError, match="unshallow"):
        tool.export("core", tmp_path / "out9", repo=shallow)
