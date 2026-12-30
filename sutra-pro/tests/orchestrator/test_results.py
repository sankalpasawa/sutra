"""`GET /api/results`: what the teams made, all projects together, read from what each run recorded. Every project, run and file below is made up."""
import json

import pytest
from fastapi.testclient import TestClient
from orchestrator.test_projects_adopt import BASE, make_app
from orchestrator.vault_rig import NOW, add_task, hide_dept, make_run, seed_org

from sutra_app.orchestrator import results

RUNS = [f"j2-2026120{n}-100000-aa{n}" for n in range(1, 6)]


@pytest.fixture
def made(tmp_path):
    app, _connector = make_app(tmp_path)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        seed_org(services.db, [("web", "Web"), ("shop", "Shop"), ("gone", "Gone")])
        yield client, services.db, services.settings.data_dir


def rows(client):
    answer = client.get("/api/results")
    assert answer.status_code == 200, answer.text
    return answer.json()


def row(kind, file, form="agent"):
    return {"kind": "type", "type": kind, "name": kind, "label": kind.replace("_", " ").capitalize(), "form": form, "file": file, "deliverable": True, "depends_on": []}


def test_a_run_is_one_row_with_its_files_its_checks_and_its_project(made):
    client, db, data = made
    add_task(db, "tsk_000000000001", "web", RUNS[0], "Count the pages", created_at=NOW)
    make_run(data, "web", RUNS[0], artifacts=[row("page_counter", "page_counter\\count.py")], files={
        "page_counter/count.py": "print(1)", "page_counter/README.md": "How", "page_counter/.env": "x", "page_counter/node_modules/a/i.js": "x",
        "goal.json": json.dumps({"title": "A counter of pages"}),
        "workflows.json": json.dumps([{"id": "W-1", "status": "done"}, {"id": "W-2", "status": "failed"}, {"id": "W-0", "status": "failed", "superseded_by": "W-1"}]),
        "summary.json": json.dumps({"done_when": [{"criterion": "it counts", "pass": True}, {"criterion": "it is quick", "pass": False}]})})
    found, = rows(client)
    assert {k: found[k] for k in ("team", "team_name", "task", "run", "status", "title", "file_count")} == {
        "team": "web", "team_name": "Web", "task": "tsk_000000000001", "run": RUNS[0], "status": "done", "title": "A counter of pages", "file_count": 2}
    part, = found["parts"]
    assert part["type"] == "page_counter" and part["is_program"] is True
    assert part["files"] == [{"path": "page_counter/count.py", "bytes": 8}, {"path": "page_counter/README.md", "bytes": 3}], "what a tool fetched and hidden files are not what the team made"
    assert found["checks"] == {"workflows": {"passed": 1, "of": 2}, "asked": {"passed": 1, "of": 2}, "unchecked": 0}
    assert client.get(f"/api/artifact?dept=web&run={RUNS[0]}&name=page_counter/count.py").status_code == 200, "a path is the name the file is opened by"


def test_a_workflow_that_the_stop_cut_off_is_not_missing_when_another_one_did_its_work(made):
    client, db, data = made
    cut = {"id": "W-1", "status": "failed", "covers": [1], "cycle": 1, "failure": ["no_build", "- your last call was stopped before it finished: the model router was closed"]}
    add_task(db, "t-1", "web", RUNS[0], "Count the pages", created_at=NOW)
    make_run(data, "web", RUNS[0], artifacts=[row("note", "note/plan.md")], files={"note/plan.md": "x", "workflows.json": json.dumps([cut, {"id": "W-2", "status": "done", "covers": [1], "cycle": 2}])})
    assert rows(client)[0]["checks"]["workflows"] == {"passed": 1, "of": 1}


def test_a_workflow_that_the_stop_cut_off_is_not_missing_when_several_share_its_work_or_nothing_is_open(made):
    client, db, data = made
    cut = {"id": "W-1", "status": "failed", "covers": [1, 2], "cycle": 1, "failure": ["no_build", "- your last call was stopped before it finished: stopped"]}
    half = [{"id": f"W-{n}", "status": "done", "covers": [n - 1], "cycle": 2} for n in (2, 3)]
    for n, (flows, status) in enumerate([([cut, *half], "done_with_open_items"), ([cut, half[0]], "done_with_open_items"), ([cut, half[0]], "done")]):
        add_task(db, f"t-{n}", "web", RUNS[n], f"Task {n}", created_at=NOW + n * 100)
        make_run(data, "web", RUNS[n], artifacts=[row("note", "note/plan.md")], files={"note/plan.md": "x", "workflows.json": json.dumps(flows), "summary.json": json.dumps({"status": status})})
    assert {r["title"]: r["checks"]["workflows"] for r in rows(client)} == {"Task 0": {"passed": 2, "of": 2}, "Task 1": {"passed": 1, "of": 2}, "Task 2": {"passed": 1, "of": 1}}


def test_every_project_is_in_it_the_newest_first_and_what_is_no_result_is_not(made):
    client, db, data = made
    for n, (dept, status) in enumerate([("web", "done"), ("shop", "done_with_open_items"), ("web", "running"), ("gone", "done"), ("shop", "stopped")]):
        add_task(db, f"t-{n}", dept, RUNS[n], f"Task {n}", status=status, created_at=NOW + n * 100)
        make_run(data, dept, RUNS[n], files={"note/plan.md": "x"} if n != 4 else {}, artifacts=[row("note", "note/plan.md")])
    hide_dept(db, "gone")
    assert [(r["title"], r["status"]) for r in rows(client)] == [("Task 1", "done_with_open_items"), ("Task 0", "done")], "one still going, one of a deleted project, one that left no file"
    assert rows(client)[0]["checks"] == {"workflows": None, "asked": None, "unchecked": 0}, "what a run did not record is not a zero"


def test_a_run_whose_record_is_odd_takes_no_other_run_off_the_shelf(made, caplog):
    client, db, data = made
    for n, files in enumerate([{"summary.json": '{"done_when": 3}'}, {"workflows.json": "3"}, {}]):
        add_task(db, f"t-{n}", "web", RUNS[n], f"Task {n}", created_at=NOW + n * 100)
        make_run(data, "web", RUNS[n], files={"note/plan.md": "x", **files}, artifacts=[row("note", "note/plan.md")])
    assert [r["title"] for r in rows(client)] == ["Task 2"]
    assert RUNS[0] in caplog.text and RUNS[1] in caplog.text, "which run it is stands in the log"


def test_what_is_a_file_only_by_name_is_left_out_and_the_others_stay(made, monkeypatch):
    """`nul`, which Git Bash makes on Windows for `2>nul`, and a link whose target is gone: neither can be measured."""
    client, db, data = made
    add_task(db, "tsk_000000000001", "web", RUNS[0], "Task")
    make_run(data, "web", RUNS[0], files={"note/plan.md": "x"}, artifacts=[row("note", "note/plan.md")])
    real = results.os.walk
    monkeypatch.setattr(results.os, "walk", lambda top: ((here, dirs, [*files, "nul", "gone"]) for here, dirs, files in real(top)))
    found, = rows(client)
    assert [f["path"] for f in found["parts"][0]["files"]] == ["note/plan.md"]


def test_a_row_follows_its_run_when_the_run_is_resumed(made):
    client, db, data = made
    add_task(db, "tsk_000000000001", "web", RUNS[0], "Task")
    make_run(data, "web", RUNS[0], files={"note/plan.md": "x"}, artifacts=[row("note", "note/plan.md")])
    assert rows(client)[0]["checks"]["asked"] is None
    make_run(data, "web", RUNS[0], files={"summary.json": json.dumps({"done_when": [{"pass": True}]})})
    assert rows(client)[0]["checks"]["asked"] == {"passed": 1, "of": 1}


def test_a_point_nobody_looked_at_is_not_missing(made):
    client, db, data = made
    for n, verdicts in enumerate([[None, None, None], [True, False, None, None]]):
        add_task(db, f"t-{n}", "web", RUNS[n], f"Task {n}", created_at=NOW - n * 100)
        make_run(data, "web", RUNS[n], artifacts=[row("note", "note/plan.md")], files={
            "note/plan.md": "x", "summary.json": json.dumps({"done_when": [{"criterion": f"point {i}", "pass": v} for i, v in enumerate(verdicts)]})})
    nobody, some = (r["checks"] for r in rows(client))
    assert (nobody["asked"], nobody["unchecked"]) == (None, 3)
    assert (some["asked"], some["unchecked"]) == ({"passed": 1, "of": 2}, 2)


def test_nothing_made_yet_is_an_empty_list(made):
    client, _db, _data = made
    assert rows(client) == []
