"""`GET /api/agent-counters`: what the function agents did, counted from the run's own files (D578).

Every run folder here is made of the rows a real engine run writes (the shapes of runs of the engine in mock mode: goal.json, chat.jsonl, conflicts.json,
workflows.json, realization.json, audits.json), with the one value a test is about set ON PURPOSE and said so in the test. The route only reads: nothing
here starts a run or calls a model, and the bodies are compared whole. `test_agent_counters_real_run.py` holds the other half: the same reader over a run
the vendored engine has just written."""
import json
import os
import shutil
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine import agent_counters
from sutra_app.engine.api import mount
from test_engine_api_scope import publish          # what the host writes for the team's current run (this folder has no __init__.py: pytest puts it on sys.path)

URL = "/api/agent-counters?dept=web"
NOTHING = {"identity": {"charter_items": None, "questions": None, "conflicts_decided": None},
           "adaptation": {"workflows_planned": None, "fixes_proposed": None, "assumptions": None},
           "audit": {"rounds": None, "sent_back": None}}


@pytest.fixture
def api(fake_services):
    svc = fake_services
    svc.add_department("web")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    return svc, TestClient(app, raise_server_exceptions=False)


def jsonl(*rows: dict) -> str:
    return "".join(json.dumps(r) + "\n" for r in rows)


META = {"meta": True, "run": "20261104-100004-7f3a", "output": None, "j2_fixes": 0, "mock": True}


def msg(n: int, who: str, text: str = "x", **more) -> dict:
    return {"id": n, "t": "10:00:0%d" % (n % 10), "who": who, "text": text, "step": 1, **more}


def ask(n: int, kind: str = "info") -> dict:
    """What `_ask_user` posts: Identity to the Requester, with the pause's kind."""
    return msg(n, "identity", "@Requester a question", act="ASK_REQUESTER", to_user=True, next="user", pause=kind)


def wf(ref: str, name: str, *, fixes=(), revises=None) -> dict:
    return {"id": ref, "proposal_id": None, "name": name, "covers": [], "fixes": list(fixes), "revises": revises, "status": "done", "kind": "build"}


def result(n: int, passed: bool) -> dict:
    return {"id": f"F-{n}", "criterion": f"item {n}", "verdict": "PASS" if passed else "NEEDS_REVISION", "item": n, "pass": passed}


def audit(cycle: int, version: int, *results: dict, **more) -> dict:
    return {"cycle": cycle, "version": version, "results": list(results), "extra_issues": [], "rubric": [], **more}


def conflict(n: int, resolved_by) -> dict:
    return {"id": f"C-{n}", "topic": "proposal", "between": ["adaptation", "priority"], "status": "settled", "resolved_by": resolved_by, "escalated_to_user": resolved_by == "identity_after_user"}


def full_files() -> dict:
    """A finished run, as a real one writes it, with every count different from its neighbours so a swap shows: 4 charter items (the charter once held a
    fifth the owner dropped: `charter_items` has 5), 2 questions, 3 conflicts of which Identity decided 2, 5 workflows of which 2 are fixes, 2 assumptions
    (and a third open fact with no handling), 3 done-when rows sent back over two rounds."""
    return {
        "goal.json": {"statement": "x", "done_when": ["a", "b", "c", "d"], "charter_items": ["a", "b", "c", "d", "e"], "to_be_confirmed": [{"criterion": "a", "fact": "f"}]},
        "chat.jsonl": jsonl(META, msg(1, "user"), ask(2, "info"), msg(3, "adaptation"), ask(4, "conflict"), msg(5, "audit")),
        "conflicts.json": [conflict(1, "agents"), conflict(2, "identity"), conflict(3, "identity_after_user")],
        "workflows.json": [wf("W-1", "Plan"), wf("W-2", "Build one"), wf("W-3", "Build two"),
                           wf("W-4", "Fix one", fixes=["F-1"], revises="W-2"), wf("W-5", "Fix two", fixes=["F-2"])],
        "realization.json": {"plan": {"workflows": [], "open_facts": [{"fact": "opening hours", "workflow": "Build one", "blocking": False, "handling": "assume 9 to 5"},
                                                                    {"fact": "the phone", "workflow": "Build two", "blocking": False, "handling": "leave it out"},
                                                                    {"fact": "the logo", "workflow": "Build two", "blocking": True, "handling": ""}]}},
        "audits.json": [audit(1, 5, result(1, False), result(2, False), result(3, True)), audit(2, 7, result(1, False), result(2, True), result(3, True))],
    }


def make(svc, files: dict, **more):
    return svc.add_run("web", files={**files, **more})


def run_url(ref) -> str:
    return f"{URL}&run={ref.run_id}"


# ---- the body ----------------------------------------------------------------------------------------------------------------------------------------
def test_a_finished_run_is_counted_exactly_from_its_files(api):
    svc, client = api
    ref = make(svc, full_files())
    got = client.get(run_url(ref))
    assert got.status_code == 200 and got.headers["content-type"].startswith("application/json")
    assert got.json() == {"identity": {"charter_items": 4, "questions": 2, "conflicts_decided": 2},
                          "adaptation": {"workflows_planned": 3, "fixes_proposed": 2, "assumptions": 2},
                          "audit": {"rounds": 2, "sent_back": 3}}


def test_the_body_is_the_closed_model_and_nothing_else(api):
    svc, client = api
    body = client.get(run_url(make(svc, full_files()))).json()
    assert agent_counters.AgentCounters.model_validate(body).model_dump(mode="json") == body
    assert set(body) == {"identity", "adaptation", "audit"}, "Priority and Coordination have no counter (D578)"


def test_the_charters_items_are_the_done_when_list_not_the_numbering_that_keeps_dropped_items(api):
    svc, client = api
    got = client.get(run_url(make(svc, full_files()))).json()
    assert got["identity"]["charter_items"] == 4, "charter_items holds 5 (a dropped item keeps its number); the charter as it stands is done_when"


def test_a_blank_charter_item_is_not_an_item(api):
    svc, client = api
    f = full_files()
    f["goal.json"]["done_when"] = ["a", "  ", "", "b"]
    assert client.get(run_url(make(svc, f))).json()["identity"]["charter_items"] == 2


# ---- Identity's questions ------------------------------------------------------------------------------------------------------------------------------
@pytest.mark.writes_undeclared_keys      # D622: a hand-made chat meta line (a `who` and a `pause` key on the meta line, to show the counter ignores it)
def test_a_question_is_an_identity_message_that_carries_a_pause(api):
    """Counted: Identity's two asks. Not counted: the user's own message with a pause key, another agent's, Identity's message without one (a wait posts none),
    Identity's with an empty one, and the meta line."""
    svc, client = api
    f = full_files()
    f["chat.jsonl"] = jsonl({**META, "who": "identity", "pause": "info"}, ask(1, "info"), ask(2, "limit"),
                            msg(3, "user", pause="info"), msg(4, "audit", pause="info"), msg(5, "identity", "no pause"), msg(6, "identity", pause=""))
    assert client.get(run_url(make(svc, f))).json()["identity"]["questions"] == 2


def test_a_run_that_has_spoken_and_asked_nothing_asked_zero_questions(api):
    svc, client = api
    f = full_files()
    f["chat.jsonl"] = jsonl(META, msg(1, "user"), msg(2, "identity"))
    assert client.get(run_url(make(svc, f))).json()["identity"]["questions"] == 0


def test_a_line_of_the_chat_that_is_not_json_is_skipped_not_fatal(api):
    svc, client = api
    f = full_files()
    f["chat.jsonl"] = jsonl(META, ask(1)) + "{ torn\n" + "[1, 2]\n" + jsonl(ask(2))
    assert client.get(run_url(make(svc, f))).json()["identity"]["questions"] == 2


# ---- the conflicts Identity decided ----------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("resolved_by,decided", [("agents", 0), ("identity", 1), ("identity_after_user", 1), ("default", 0), (None, 0)])
def test_only_a_conflict_identity_ruled_on_is_decided(api, resolved_by, decided):
    svc, client = api
    f = full_files()
    f["conflicts.json"] = [conflict(1, resolved_by)]
    assert client.get(run_url(make(svc, f))).json()["identity"]["conflicts_decided"] == decided


def test_no_conflicts_file_in_a_run_that_has_spoken_is_no_conflict_at_all(api):
    """The engine writes conflicts.json when the FIRST conflict opens, so a run that has talked and has no file had none: 0, not unknown."""
    svc, client = api
    f = full_files()
    del f["conflicts.json"]
    assert client.get(run_url(make(svc, f))).json()["identity"]["conflicts_decided"] == 0


def test_no_conflicts_file_in_a_run_that_has_not_spoken_is_unknown_not_zero(api):
    svc, client = api
    f = full_files()
    del f["conflicts.json"]
    f["chat.jsonl"] = jsonl(META)
    assert client.get(run_url(make(svc, f))).json()["identity"]["conflicts_decided"] is None
    del f["chat.jsonl"]
    assert client.get(run_url(make(svc, f))).json()["identity"]["conflicts_decided"] is None


def test_a_damaged_conflicts_file_is_unknown_not_zero(api):
    svc, client = api
    f = full_files()
    f["conflicts.json"] = "{ not json"
    assert client.get(run_url(make(svc, f))).json()["identity"]["conflicts_decided"] is None


# ---- Adaptation: the workflows it planned and the fixes it proposed, and what the plan assumed ---------------------------------------------------------
@pytest.mark.parametrize("row,fix", [(wf("W-9", "a"), False), (wf("W-9", "a", fixes=["F-1"]), True), (wf("W-9", "a", revises="W-2"), True),
                                      (wf("W-9", "a", fixes=["F-1"], revises="W-2"), True), (wf("W-9", "a", revises=""), False), (wf("W-9", "a", revises="  "), False)])
def test_a_workflow_that_repairs_a_finding_or_rewrites_another_is_a_fix_every_other_is_planned(api, row, fix):
    svc, client = api
    f = full_files()
    f["workflows.json"] = [wf("W-1", "Plan"), row]
    got = client.get(run_url(make(svc, f))).json()["adaptation"]
    assert (got["workflows_planned"], got["fixes_proposed"]) == ((1, 1) if fix else (2, 0))


def test_a_workflow_row_with_no_id_is_not_a_workflow(api):
    svc, client = api
    f = full_files()
    f["workflows.json"] = [wf("W-1", "Plan"), {"name": "no id"}, "text", {"id": "", "name": "empty"}]
    got = client.get(run_url(make(svc, f))).json()["adaptation"]
    assert (got["workflows_planned"], got["fixes_proposed"]) == (1, 0)


def test_no_workflows_file_means_neither_count_is_known(api):
    svc, client = api
    f = full_files()
    del f["workflows.json"]
    got = client.get(run_url(make(svc, f))).json()["adaptation"]
    assert (got["workflows_planned"], got["fixes_proposed"]) == (None, None)


def test_an_assumption_is_an_open_fact_the_plan_has_a_handling_for(api):
    """Two of the three open facts have a handling; 'the logo' has none, so the plan assumed nothing for it."""
    svc, client = api
    assert client.get(run_url(make(svc, full_files()))).json()["adaptation"]["assumptions"] == 2


def test_a_plan_with_no_open_facts_assumed_nothing_and_no_plan_is_unknown(api):
    svc, client = api
    f = full_files()
    f["realization.json"] = {"plan": {"workflows": [], "open_facts": []}}
    assert client.get(run_url(make(svc, f))).json()["adaptation"]["assumptions"] == 0
    f["realization.json"] = {"plan": {"workflows": []}}
    assert client.get(run_url(make(svc, f))).json()["adaptation"]["assumptions"] == 0, "the engine reads a plan with no open_facts as none"
    f["realization.json"] = {"plan": None}
    assert client.get(run_url(make(svc, f))).json()["adaptation"]["assumptions"] is None, "the plan is not made yet"
    del f["realization.json"]
    assert client.get(run_url(make(svc, f))).json()["adaptation"]["assumptions"] is None, "realization is off: nothing says what the plan assumed"


# ---- Audit: what it sent back -------------------------------------------------------------------------------------------------------------------------
def test_audit_sent_back_every_done_when_row_that_did_not_pass_in_every_round(api):
    """Round 1 failed items 1 and 2, round 2 failed item 1 again: an item that fails twice is sent back twice, 3 in all."""
    svc, client = api
    assert client.get(run_url(make(svc, full_files()))).json()["audit"]["sent_back"] == 3


def test_a_round_before_anything_was_built_and_a_recheck_are_not_audit_sending_anything_back(api):
    svc, client = api
    f = full_files()
    f["audits.json"] = [audit(0, 0, result(1, False), result(2, False)), audit(1, 5, result(1, False)), audit(2, 6, result(1, False), kind="recheck")]
    assert client.get(run_url(make(svc, f))).json()["audit"]["sent_back"] == 1, "only the round of version 5"


def test_a_row_with_no_pass_flag_is_not_counted_as_sent_back(api):
    svc, client = api
    f = full_files()
    f["audits.json"] = [audit(1, 5, {"id": "F-1", "verdict": "PASS"}, {"id": "F-2", "verdict": "NEEDS_REVISION", "pass": None}, result(3, False))]
    assert client.get(run_url(make(svc, f))).json()["audit"]["sent_back"] == 1


def test_audit_that_passed_everything_sent_nothing_back_and_no_audit_is_unknown(api):
    svc, client = api
    f = full_files()
    f["audits.json"] = [audit(1, 5, result(1, True), result(2, True))]
    assert client.get(run_url(make(svc, f))).json()["audit"]["sent_back"] == 0
    del f["audits.json"]
    assert client.get(run_url(make(svc, f))).json()["audit"]["sent_back"] is None, "Audit has not checked anything yet"


# ---- which run, which team, and what is not read --------------------------------------------------------------------------------------------------------
def test_the_current_run_is_read_when_no_run_is_asked_for_and_a_saved_run_when_it_is(api):
    svc, client = api
    old = make(svc, full_files())
    f = full_files()
    f["audits.json"] = [audit(1, 5, result(1, True))]
    live = make(svc, f)
    publish(svc, live, status="running")
    assert client.get(URL).json()["audit"]["sent_back"] == 0, "the live run"
    assert client.get(run_url(old)).json()["audit"]["sent_back"] == 3, "the saved run that was named"


def test_a_run_that_is_not_the_teams_is_404_and_a_bad_run_id_is_refused(api):
    svc, client = api
    make(svc, full_files())
    assert client.get(f"{URL}&run=j2-20261104-999999-ffff").status_code == 404
    assert client.get(f"{URL}&run=..%2F..").status_code in (400, 404)


def test_a_team_with_no_run_answers_all_unknown_not_404(api):
    _, client = api
    got = client.get(URL)
    assert (got.status_code, got.json()) == (200, NOTHING)


def test_a_run_with_none_of_the_files_answers_all_unknown(api):
    svc, client = api
    assert client.get(run_url(make(svc, {"unrelated.txt": "x"}))).json() == NOTHING


def test_an_unknown_team_is_404_and_a_team_is_always_required(api):
    _, client = api
    assert client.get("/api/agent-counters?dept=nobody").status_code == 404
    assert client.get("/api/agent-counters").status_code == 400


def test_a_file_that_is_a_link_out_of_the_run_folder_is_not_read(api, tmp_path):
    """The workflows file is a link to a file outside the run: it is not followed (the other counts are unaffected)."""
    svc, client = api
    ref = make(svc, {k: v for k, v in full_files().items() if k != "workflows.json"})
    outside = tmp_path / "outside.json"
    outside.write_text(json.dumps([wf("W-1", "Plan")]), encoding="utf-8")
    link = Path(svc.data_dir) / ref.dir / "workflows.json"
    try:
        os.symlink(outside, link)
    except OSError:
        pytest.skip("this machine cannot make a symbolic link")
    got = client.get(run_url(ref)).json()
    assert got["adaptation"]["workflows_planned"] is None and got["adaptation"]["fixes_proposed"] is None
    assert got["identity"]["charter_items"] == 4


def test_a_file_over_the_size_limit_is_not_read(api, monkeypatch):
    svc, client = api
    ref = make(svc, full_files())
    monkeypatch.setattr(agent_counters, "MAX_BYTES", 10)
    assert client.get(run_url(ref)).json() == NOTHING


def test_a_damaged_file_costs_only_its_own_counts(api):
    svc, client = api
    f = full_files()
    f["audits.json"] = "{ torn"
    f["goal.json"] = "[1, 2"
    got = client.get(run_url(make(svc, f))).json()
    assert got["audit"]["sent_back"] is None and got["identity"]["charter_items"] is None
    assert got["identity"]["questions"] == 2 and got["adaptation"]["workflows_planned"] == 3


def test_the_route_reads_only_it_starts_no_run_and_calls_no_model(api):
    svc, client = api
    ref = make(svc, full_files())
    before = sorted(str(p.relative_to(svc.data_dir)) for p in Path(svc.data_dir).rglob("*"))
    for _ in range(2):
        assert client.get(run_url(ref)).status_code == 200
    assert sorted(str(p.relative_to(svc.data_dir)) for p in Path(svc.data_dir).rglob("*")) == before, "no file was created or removed"
    assert svc.deliveries == [] and svc.stops == []
    assert client.post("/api/agent-counters?dept=web").status_code == 405, "GET only"


# ---- a run that goes on from an earlier one (finding 615) --------------------------------------------------------------------------------------------
def goes_on(svc, *, more: dict | None = None):
    """The earlier run of `full_files`, and a run that took over its files and then added `more`."""
    before = make(svc, full_files())
    line = msg(6, "system", f"Continuing from run {before.run_id}: the team keeps its charter, workflows, findings and files and treats your message as a change request.")
    files = full_files()
    files["chat.jsonl"] += jsonl(line)
    for name, rows in (more or {}).items():
        files[name] = files[name] + (jsonl(*rows) if name.endswith("l") else rows)
    return before, make(svc, files)


def test_a_run_that_goes_on_counts_nothing_that_the_earlier_one_did(api):
    svc, client = api
    before, ref = goes_on(svc)
    was, got = client.get(run_url(before)).json(), client.get(run_url(ref)).json()
    assert was["identity"] == {"charter_items": 4, "questions": 2, "conflicts_decided": 2} and was["audit"] == {"rounds": 2, "sent_back": 3}
    assert got == {"identity": {"charter_items": 4, "questions": 0, "conflicts_decided": 0},
                   "adaptation": {"workflows_planned": 0, "fixes_proposed": 0, "assumptions": 0}, "audit": {"rounds": 0, "sent_back": 0}}


def test_a_run_that_goes_on_counts_what_it_added(api):
    svc, client = api
    _, ref = goes_on(svc, more={"chat.jsonl": [ask(7)], "conflicts.json": [conflict(4, "identity")], "audits.json": [audit(3, 8, result(1, False))],
                                "workflows.json": [wf("W-6", "Poster"), wf("W-7", "Fix it", fixes=["F-3"])]})
    assert client.get(run_url(ref)).json() == {"identity": {"charter_items": 4, "questions": 1, "conflicts_decided": 1},
                                               "adaptation": {"workflows_planned": 1, "fixes_proposed": 1, "assumptions": 0}, "audit": {"rounds": 1, "sent_back": 1}}


def test_when_the_earlier_run_is_gone_only_its_questions_can_still_be_told_apart(api):
    svc, client = api
    before, ref = goes_on(svc, more={"chat.jsonl": [ask(7)]})
    shutil.rmtree(svc.data_dir / "departments" / "web" / "runs" / before.run_id)
    assert client.get(run_url(ref)).json() == {"identity": {"charter_items": 4, "questions": 1, "conflicts_decided": None},
                                               "adaptation": {"workflows_planned": None, "fixes_proposed": None, "assumptions": None}, "audit": {"rounds": None, "sent_back": None}}


def test_words_of_the_owner_do_not_make_a_run_go_on(api):
    svc, client = api
    files = full_files()
    files["chat.jsonl"] += jsonl(msg(6, "user", "Continuing from run j2-20261104-100004-7f3a: do it again"))
    assert client.get(run_url(make(svc, files))).json()["identity"]["questions"] == 2
