"""What the right column of a run reads: one workflow in detail, and what the team decided without asking (D896)."""
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine.api import mount
from sutra_app.engine.host import export

FLOW = {"id": "W-2", "name": "refund rules", "purpose": "Says what goes back.", "status": "running", "cycle": 1, "outputs": ["rules.py"], "dependencies": ["W-1"],
        "how": {"model": "opus", "effort": "high", "template": "none", "skills": [], "reason": "It needs care."},
        "atoms": [{"id": "W-2.a1", "goal": "g", "how": {"kind": "llm", "steps": ["Write it.", "Test it."]},
                   "verification": [{"text": "all of it until a day before"}, {"text": "half after that"}, {"text": "two at once"}],
                   "results": [{"check": "all of it until a day before", "pass": False, "evidence": "first try"},
                               {"check": "all of it until a day before", "pass": True, "evidence": "12 tests"},
                               {"check": "half after that", "pass": False, "evidence": "gave 0"}]}]}


@pytest.fixture
def api(fake_services):
    fake_services.add_department("web")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, fake_services)
    client = TestClient(app, raise_server_exceptions=False)

    def of(files, path):
        ref = fake_services.add_run("web", files=files)
        return client.get(f"{path}{'&' if '?' in path else '?'}dept=web&run={ref.run_id}")
    return of


def files(**more):
    chat = [{"meta": True}, {"id": 1, "t": "10:00:01", "who": "user", "text": "Build it."}]
    return {"workflows.json": [{"id": "W-1", "name": "price", "status": "done", "atoms": [], "completion_check": "it adds up"}, FLOW],
            "chat.jsonl": "".join(json.dumps(x) + "\n" for x in chat), "rules.py": "a\nb\nc\n", **more}


def test_each_check_has_its_last_result_and_one_that_did_not_run_has_none(api):
    got = api(files(), "/api/workflow?id=W-2").json()
    assert got["checks"] == [{"text": "all of it until a day before", "met": True, "note": ""}, {"text": "half after that", "met": False, "note": "gave 0"},
                             {"text": "two at once", "met": None, "note": ""}]
    assert (got["purpose"], got["method"], got["lines"]) == ("Says what goes back.", "Write it. Test it.", {"rules.py": 3})
    assert (got["how"]["model"], got["how"]["effort"]) == ("opus", "high")


def test_a_workflow_without_checks_of_its_own_shows_the_planned_one(api):
    got = api(files(), "/api/workflow?id=W-1").json()
    assert got["checks"] == [{"text": "it adds up", "met": None, "note": ""}] and got["how"] is None and got["asked"] == []


def test_what_it_asked_and_was_asked_comes_from_the_board(api):
    board = {"schema": "board/1", "entries": [{"id": "Q-1", "asked_by": "W-2", "to": "W-1.a1", "question": "Is the tax in it?", "answer": "Yes.", "answered_by": "W-1", "status": "answered"},
                                              {"id": "Q-2", "asked_by": "W-3", "to": "W-2", "question": "In cents?", "status": "open"}, {"id": "Q-3", "asked_by": "W-3", "to": "W-1"}]}
    got = api(files(**{"board.json": board}), "/api/workflow?id=W-2").json()
    assert [(e["id"], e["answer"]) for e in got["asked"]] == [("Q-1", "Yes."), ("Q-2", None)]


def test_an_unknown_workflow_is_404_and_a_file_outside_the_run_is_not_read(api):
    assert api(files(), "/api/workflow?id=W-9").status_code == 404
    assert api(files(), "/api/workflow").status_code == 404
    out = {**FLOW, "outputs": ["../../secret.txt"]}
    assert api(files(**{"workflows.json": [out]}), "/api/workflow?id=W-2").json()["lines"] == {}


def test_a_file_that_the_record_names_outside_of_the_run_is_not_read(api, fake_services):
    outside = fake_services.data_dir / "departments" / "web" / "runs" / "secret.txt"
    outside.parent.mkdir(parents=True, exist_ok=True)
    outside.write_text("one\ntwo\n", encoding="utf-8")
    rows = "".join(json.dumps({"workflow": "W-2", "file": f, "size": 1}) + "\n" for f in ("rules.py", "../secret.txt"))
    assert api(files(**{"workflow_artifacts.jsonl": rows}), "/api/workflow?id=W-2").json()["lines"] == {"rules.py": 3, "../secret.txt": None}


PRICED = {"t": "10:00:05", "who": "priority", "text": "@W-2 Budget check: within limits.", "auto": True}      # a line of the Budget Manager: it answers nobody


def test_decisions_are_the_questions_the_team_answered_itself_and_what_the_plan_assumed(api):
    chat = [{"meta": True}, {"id": 2, "t": "10:00:02", "who": "identity", "text": "@Requester Which day starts a week?", "pause": "info"},
            {"id": 3, "t": "10:00:03", "who": "user", "text": "Option 1", "auto": True, "auto_label": "Monday"},
            {"id": 4, "t": "10:00:04", "who": "identity", "text": "Which colour?", "pause": "info"}, {**PRICED, "id": 5},
            {"id": 6, "t": "10:00:06", "who": "user", "text": "Blue"}, {**PRICED, "id": 7}, {"id": 8, "t": "10:00:08", "who": "user", "text": "Add a page", "auto": True},
            {"id": 9, "t": "10:00:09", "who": "identity", "text": "Send it now?", "pause": "send_approval"}, {**PRICED, "id": 10}]
    plan = {"plan": {"open_facts": [{"fact": "the opening hours", "workflow": "refund rules", "handling": "nine to five"}, {"fact": "the logo", "workflow": "price", "handling": ""}]}}
    got = api(files(**{"chat.jsonl": "".join(json.dumps(x) + "\n" for x in chat), "realization.json": plan}), "/api/decisions").json()["decisions"]
    assert got == [{"id": "answer-3", "kind": "answer", "t": "10:00:03", "text": "Monday", "about": "Which day starts a week?", "workflow": ""},
                   {"id": "fact-0", "kind": "fact", "t": "", "text": "nine to five", "about": "the opening hours", "workflow": "W-2"}]


def test_only_a_question_of_identity_is_answered_in_your_place(api):
    chat = [{"meta": True}, {"id": 2, "t": "10:00:02", "who": "priority", "text": "May it cost more?", "pause": "budget"}, {"id": 3, "t": "10:00:03", "who": "user", "text": "Yes", "auto": True}]
    assert api(files(**{"chat.jsonl": "".join(json.dumps(x) + "\n" for x in chat)}), "/api/decisions").json() == {"decisions": []}


def test_a_run_that_goes_on_shows_only_what_it_decided_itself(api, fake_services):
    """Finding 615: the records of the earlier run are copied into the new one, and its decisions were shown again after every further request."""
    asked = lambda n, answer: [{"id": n, "t": "10:00:02", "who": "identity", "text": f"Question {n}?", "pause": "info"},
                               {"id": n + 1, "t": "10:00:03", "who": "user", "text": "Option 1", "auto": True, "auto_label": answer}]
    text = lambda rows: "".join(json.dumps(x) + "\n" for x in rows)
    fact = lambda name: {"fact": name, "workflow": "price", "handling": f"{name} as usual"}
    old = [{"meta": True}, *asked(2, "Monday")]
    before = fake_services.add_run("web", files=files(**{"chat.jsonl": text(old), "realization.json": {"plan": {"open_facts": [fact("hours")]}}}))
    line = {"id": 4, "t": "10:00:04", "who": "system", "text": f"Continuing from run {before.run_id}: the team keeps its charter."}
    plan = {"plan": {"open_facts": [fact("hours"), fact("paper")]}}
    got = api(files(**{"chat.jsonl": text([*old, line, *asked(5, "A3")]), "realization.json": plan}), "/api/decisions").json()["decisions"]
    assert [(d["id"], d["text"]) for d in got] == [("answer-6", "A3"), ("fact-1", "paper as usual")]


def test_a_team_without_a_run_decided_nothing(fake_services):
    fake_services.add_department("web")
    app = FastAPI()
    mount(app, fake_services)
    client = TestClient(app, raise_server_exceptions=False)
    assert client.get("/api/decisions?dept=web").json() == {"decisions": []}
    assert client.get("/api/workflow?dept=web&id=W-1").status_code == 404


def test_a_file_that_was_changed_in_the_project_folder_is_read_as_it_is_there_and_nothing_else_of_the_folder_is(fake_services, tmp_path):
    fake_services.add_department("web")
    app = FastAPI()
    mount(app, fake_services)
    ref = fake_services.add_run("web", files={"price.py": "one\n", "rules.py": "same\n"})
    run_dir, folder = fake_services.data_dir / ref.dir, tmp_path / "project"
    folder.mkdir()
    export.export_run(run_dir, folder, ref.run_id, [{"file": "price.py", "deliverable": True}, {"file": "rules.py", "deliverable": True}])
    (run_dir / export.RECORD).write_text(json.dumps({"folder": str(folder)}), encoding="utf-8")
    (folder / "price.py").write_bytes(b"two\n")
    (folder / "secret.txt").write_text("no", encoding="utf-8")
    client = TestClient(app, raise_server_exceptions=False)

    def get(name):
        return client.get("/api/your-file", params={"dept": "web", "run": ref.run_id, "name": name})
    assert get("price.py").json() == {"name": "price.py", "text": "two\n"}
    assert [get(name).status_code for name in ("rules.py", "secret.txt", "../project/secret.txt", "")] == [404] * 4
    # the list lies in the folder of the project, where the programs of a team can write: a path in it that leads out is not read either
    (tmp_path / "outside.txt").write_text("no", encoding="utf-8")
    listed = folder.joinpath(*export.MANIFEST_PARTS)
    manifest = json.loads(listed.read_text(encoding="utf-8"))
    manifest["files"]["../outside.txt"] = "0" * 64
    listed.write_text(json.dumps(manifest), encoding="utf-8")
    assert "../outside.txt" in export.folder_changed(run_dir, ref.run_id)["files"] and get("../outside.txt").status_code == 404
