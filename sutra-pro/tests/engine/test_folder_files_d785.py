"""D785 (S4b): on the one path a workflow owns FILES, the outputs it writes in the deliverable's folder, never a page or a section of
one, and nothing code writes defaults to index.html.

3. Code-made proposals (cheapest fit, a plan row's missing outputs) write the deliverable's own entry; an atom's agent_output names the
   workflow's own files; a grep-count that names no file reads none.
"""
import json
import os

import pytest

from test_engine_patches import fresh_j2

NAME, LABEL = "photo_renamer", "Photo renamer"
GOAL = {"statement": "A script that renames photos by the date each was taken.", "audience": "a photographer",
        "done_when": ["The script renames every photo in a folder by its date", "A test proves the renaming", "It never deletes a file"]}


@pytest.fixture(scope="module")
def j2f(tmp_path_factory):
    base = tmp_path_factory.mktemp("j2-folder-files")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod:
        mod.j2_types.declare(NAME, LABEL)
        mod._data_type.cache_clear()
        yield mod


@pytest.fixture
def run(j2f, tmp_path):
    r = j2f.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-100000-0001")
    os.makedirs(r.dir, exist_ok=True)
    r._apply_output(NAME)
    r.goal = json.loads(json.dumps(GOAL))
    return r


# ---- 3. no index.html default
def test_code_proposes_new_work_in_the_deliverables_folder_never_in_index_html(run):
    assert run.folder and not run.doc
    wfs = run._cheapest_fit()["workflows"]
    assert [w["name"] for w in wfs] == ["Build item 1", "Build item 2", "Build item 3"]
    assert all(w["outputs"] == [f"{NAME}/*"] for w in wfs), [w["outputs"] for w in wfs]
    assert "index.html" not in json.dumps(wfs)


def test_a_plan_rows_missing_outputs_are_the_deliverables_entry(run):
    w = {"name": "Renamer"}
    run._fill_from_plan(w, {"name": "Renamer", "goal": "rename", "done_test": "the test passes", "covers": [1]}, ["outputs"])
    assert w["outputs"] == [f"{NAME}/*"]
    w = {"name": "Notes"}
    run._fill_from_plan(w, {"name": "Notes", "goal": "notes", "done_test": "written", "covers": []}, ["outputs"])
    assert w["outputs"] == ["artifacts/notes.md"]


def test_an_atoms_agent_output_names_the_workflows_own_files_on_a_folder(j2f):
    w = {"id": "W-1", "name": "Renamer", "section": "W-1", "outputs": [f"{NAME}/rename.py", f"{NAME}/test_rename.py"]}
    a = {"id": "W-1.a1", "expected_output": []}
    out = j2f.build_agent_output(w, a, 1, "", [], None, 0, False, None)
    assert out["files"] == w["outputs"] and "site/index.html" not in json.dumps(out)
    doc = j2f.build_agent_output(w, a, 1, "## Findings\n\nx", [], None, 2, True, "project.md")
    assert doc["files"] == ["site/v2.md", "project.md"] and doc["kind"] == "doc"


def test_a_grep_count_that_names_no_file_reads_none(j2f, tmp_path):
    (tmp_path / "index.html").write_text("<section id='menu'></section>", encoding="utf-8")
    r = j2f.run_check({"type": "grep-count", "target": "menu", "expect": 1}, str(tmp_path), "", False)
    assert r["pass"] is False and "no file" in r["evidence"], r
    named = j2f.run_check({"type": "grep-count", "target": "menu", "expect": 1, "file": "index.html"}, str(tmp_path), "", False)
    assert named["pass"] is True, named

