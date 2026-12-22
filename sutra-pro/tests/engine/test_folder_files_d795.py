"""D795 (S4b): on the one path a workflow owns FILES, the outputs it writes in the deliverable's folder, never a page or a section of
one, and nothing code writes defaults to index.html.

3. Code-made proposals (cheapest fit, a plan row's missing outputs) write the deliverable's own entry; an atom's agent_output names the
   workflow's own files; a grep-count that names no file reads none.
4. A revision takes over the files of what it revises, code's own fix revises a failed folder workflow, the register post, the
   lanes and a board answer speak of files, and "only you can close what's left" fires on a folder too.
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


# ---- 4. a folder workflow owns its files, not a section
def done_wf(j2f, wid="W-1", status="done", **kw):
    w = {"id": wid, "name": "Renamer", "status": status, "section": wid, "agent": f"{wid} Builder", "cost": 12, "cycle": 1,
         "outputs": [f"{NAME}/rename.py", f"{NAME}/test_rename.py"], "completion_check": "the test passes", "covers": [1], **kw}
    w["atoms"] = [{**j2f.mock_atom(w), "id": f"{wid}.a1", "status": "escalated"}]
    return w


def test_a_revision_on_a_folder_takes_over_the_files_of_what_it_revises(j2f, run):
    """J190: on a folder self.sections is empty, so every revision lost its "revises" at registration."""
    src = done_wf(j2f)
    run.workflows = [src]
    assert run._takes_over("W-2", src) == ("W-2", "W-1")
    run.workflows.append({**done_wf(j2f, "W-2", status="registered"), "revises": "W-1"})
    assert run._takes_over("W-3", src) == ("W-3", None), "W-2 already rewrites W-1's files"
    assert run._takes_over("W-3", None) == ("W-3", None)


def test_code_fixes_a_failed_folder_workflow_by_revising_it_not_by_new_work(j2f, run):
    """J172: _code_fix skipped every folder workflow (its section is in no section table) and fell to the cheapest fit."""
    run.workflows = [done_wf(j2f)]
    r = run._code_fix()
    assert [w["name"] for w in r["workflows"]] == ["Revise W-1 Renamer"] and r.get("code_fix") is True
    w = r["workflows"][0]
    assert w["revises"] == "W-1" and w["outputs"] == [f"{NAME}/rename.py", f"{NAME}/test_rename.py"] and "sections" not in w


def test_the_register_post_says_a_folder_workflow_writes_its_files(j2f, run):
    """J183: every folder workflow "owned the <name> section" in the validator's post."""
    text = run._owns({**done_wf(j2f, "W-2", status="registered"), "revises": "W-1"})
    assert text == f"W-2 Builder writes {NAME}/rename.py and {NAME}/test_rename.py (rewrites what W-1 wrote)"
    assert "section" not in run._owns(done_wf(j2f))


def test_a_builders_lane_says_what_it_builds_not_a_section(j2f):
    """J066: the lane read "writing section W-1: Renamer" and carried a section key."""
    w = done_wf(j2f, status="running")
    lane = next(x for x in j2f.lanes([], [w], "W-1", "W-1", "running", None, 6, None) if x["id"] == "W-1")
    assert lane["doing"] == "building W-1: Renamer" and "section" not in lane["progress"]


def test_a_folder_workflow_answers_a_board_question_about_its_files_with_no_section_to_correct(j2f, run, monkeypatch):
    """J234: any workflow was asked for an artifact_update of "its own section"; on a folder there is none to correct."""
    seen = {}

    def call(who, fmt, task, mock, **kw):
        seen.update(who=who, fmt=fmt, task=task)
        return json.loads(mock())
    monkeypatch.setattr(run, "call", call)
    target = done_wf(j2f)
    reply = run._board_answer({"about": "rename.py", "question": "Which date does it read?"}, "W-2 Builder", "workflow", target)
    assert reply == {"answer": "not recorded"} and seen["who"] == "W-1"
    assert "artifact_update" not in seen["fmt"] and "SECTION" not in seen["task"] and f"{NAME}/rename.py" in seen["task"]


def test_only_the_requester_can_close_what_is_left_on_a_folder_too(run):
    """J138: the limit needed a render check (mechanical.available), which a folder audit never has, so it never fired."""
    tbc = {"id": "F-1", "criterion": "The photos' time zone", "verdict": "TO_BE_CONFIRMED", "pass": False}
    ok = {"id": "F-2", "criterion": "A test proves the renaming", "verdict": "PASS", "pass": True}
    last = {"results": [tbc, ok], "rubric": [], "mechanical": {}, "form": "folder"}
    assert run._only_tbc(["done-when item 1"], last) is True
    other = {**ok, "verdict": "NEEDS_REVISION", "pass": False}
    assert run._only_tbc(["x"], {**last, "results": [tbc, other]}) is False
    assert run._only_tbc([], last) is False
