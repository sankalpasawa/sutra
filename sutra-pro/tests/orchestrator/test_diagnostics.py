"""Run reports: a read-only reading of the recorded runs.

The reader builds every number from the tasks rows and the run folder, says "not recorded" (None) instead of 0, keeps recovered attempts and
missing evidence apart from open failures, never reads a prompt or a reply, and writes nothing."""
import asyncio
import json
import shutil
from datetime import datetime
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from orchestrator.test_chart_store import Env

from sutra_app.orchestrator import diagnostics, run_before
from sutra_app.orchestrator.api import diagnostics as diagnostics_api
from sutra_app.orchestrator.api.deps import install_error_handlers, redacted_response_class
from sutra_app.orchestrator.diagnostics import diagnose_run, fingerprint, overview, read_folder
from sutra_app.orchestrator.redact import Redactor
from sutra_app.orchestrator.run_tries import stopped_by
from sutra_app.orchestrator.services import Services

SECRET_PROMPT = "PROMPT-TEXT-THAT-MUST-NOT-LEAVE-THE-FOLDER"


def _write_run(folder: Path, *, status: str = "done", failed_call: bool = True, retry_ok: bool = True, audit_pass: bool = False) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    events = [
        {"t": "run.started", "at": "2026-12-01T10:00:00Z"},
        {"t": "heartbeat", "at": "2026-12-01T10:00:01Z"},
        {"t": "node", "at": "2026-12-01T10:00:02Z", "fn": "identity", "status": "running", "detail": "reading the brief"},
        {"t": "usage", "at": "2026-12-01T10:00:10Z", "fn": "identity", "step": "J2.a", "atom": "a-1", "provider": "claude", "model": "claude-sonnet-5-5",
         "purpose": "agent_turn", "usd": 0.5, "tokens_in": 1000, "tokens_out": 200, "seconds": 8.0, "ok": True},
        {"t": "step", "at": "2026-12-01T10:01:00Z", "step": "W-1", "name": "build", "status": "running", "handoff": ["W-2"]},
    ]
    if failed_call:
        events.append({"t": "usage", "at": "2026-12-01T10:02:00Z", "fn": "W-1", "step": "W-1", "atom": "a-2", "provider": "claude", "model": "claude-opus-5-6",
                       "purpose": "agent_turn", "usd": None, "tokens_in": None, "tokens_out": None, "seconds": 3.0, "ok": False})
    if retry_ok:
        events.append({"t": "usage", "at": "2026-12-01T10:03:00Z", "fn": "W-1", "step": "W-1", "atom": "a-2", "provider": "claude", "model": "claude-opus-5-6",
                       "purpose": "agent_turn", "usd": 1.25, "tokens_in": 4000, "tokens_out": 900, "seconds": 30.0, "ok": True})
    events.append({"t": "run.ended", "at": "2026-12-01T10:10:00Z", "status": status, "outcome": "finished"})
    lines = "\n".join(json.dumps(e) for e in events) + '\n{"t": "usage", "at": "2026-12-01T10:1'      # a line still being written
    (folder / "events.jsonl").write_text(lines, encoding="utf-8")
    (folder / "calls.jsonl").write_text(json.dumps({"id": 1, "prompt": SECRET_PROMPT, "raw": SECRET_PROMPT}) + "\n", encoding="utf-8")
    (folder / "workflows.json").write_text(json.dumps([
        {"id": "W-1", "name": "build", "status": "done", "how": {"model": "opus"}, "calls_used": 2, "retries_used": 1, "outputs": ["app/index.html"]},
        {"id": "W-2", "name": "docs", "status": "held", "how": {"model": "haiku"}, "calls_used": 0, "retries_used": 0, "outputs": []},
    ]), encoding="utf-8")
    (folder / "summary.json").write_text(json.dumps({"status": status, "validator_rejections": [], "limits_hit": [], "budget": {"usd": {"limit": 20.0}}}), encoding="utf-8")
    (folder / "timing.json").write_text(json.dumps({"wall_seconds": 600.0, "by_step": [{"name": "W-1", "seconds": 33.0, "calls": 2}], "by_agent": []}), encoding="utf-8")
    (folder / "audits.json").write_text(json.dumps([{"cycle": 1, "version": 1, "results": [
        {"id": "F-1", "criterion": "The page loads", "verdict": "PASS", "pass": True},
        {"id": "F-2", "criterion": "The form sends", "verdict": "PASS" if audit_pass else "FAIL", "pass": audit_pass, "note": "no handler"},
    ], "rubric": [], "extra_issues": []}]), encoding="utf-8")
    (folder / "artifacts.json").write_text(json.dumps({"rows": [{"name": "index", "file": "app/index.html", "deliverable": True, "workflows": ["W-1"]}]}), encoding="utf-8")
    return folder


def _task(status: str = "done", **kw) -> dict:
    return {"id": "tsk_000000000001", "dept_id": "web", "title": "Landing page", "status": status, "run_id": "j2-20261201-100000-aaaa",
            "outcome": "finished", "created_at": 1, "started_at": 100, "ended_at": 700, **kw}


# ---- the record of one run -----------------------------------------------------------------------------------------------------------

def test_one_run_is_read_into_calls_totals_workflows_checks_and_artifacts(tmp_path):
    d = diagnose_run(_task(), "Web", _write_run(tmp_path / "run"))
    assert [c["ok"] for c in d["model_calls"]] == [True, False, True]
    assert d["totals"]["calls_ok"] == 2 and d["totals"]["calls_incomplete"] == 1
    assert d["totals"]["tokens_in"] == 5000 and d["totals"]["usd"] == pytest.approx(1.75) and d["totals"]["wall_seconds"] == 600.0
    assert d["kpis"]["cost_cap_usd"] == 20.0 and d["kpis"]["cost_pct_of_cap"] == 9
    w1 = next(w for w in d["workflows"] if w["id"] == "W-1")
    assert w1["planned_model"] == "opus" and w1["models_used"] == ["opus"] and w1["off_plan_models"] == [] and w1["calls"] == 2 and w1["incomplete"] == 1
    assert [c["pass"] for c in d["checks"]] == [True, False] and d["audit"]["all_pass"] is False
    assert d["artifacts"][0]["lifecycle"] == ["Expected", "Created", "Delivered"] and d["missing_artifacts"] == []
    assert [s["label"] for s in d["path"]] == ["Request understood", "Work planned", "Work built", "Quality reviewed", "Run finished", "Result delivered"]
    assert d["timeline"] and all(r["kind"] not in ("heartbeat", "usage") for r in d["timeline"])


@pytest.mark.parametrize("status, missing", [("running", []), ("waiting_user", []), ("done", ["app/index.html"]), ("stopped", ["app/index.html"])])
def test_a_file_is_missing_only_after_the_run_has_ended(tmp_path, status, missing):
    folder = _write_run(tmp_path / "run")
    (folder / "artifacts.json").unlink()      # the engine writes it at the end
    d = diagnose_run(_task(status), "Web", folder)
    assert [m["name"] for m in d["missing_artifacts"]] == missing
    assert ("expected_output_missing" in [f["rule"] for f in d["findings"]]) is bool(missing)


def test_only_the_budget_that_the_owner_gave_counts_as_raised(tmp_path):
    folder = _write_run(tmp_path / "run")
    summary = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
    summary["budget"]["raises"] = [{"by": 40, "code": True, "why": "code top-up from dollars left"}, {"by": 200, "code": True, "why": "the Requester's dollar raise at $0.05 per credit"},
                                   {"by": 40, "code": True, "why": "code top-up from dollars left"}, {"by": 100, "why": "approved"}]
    (folder / "summary.json").write_text(json.dumps(summary), encoding="utf-8")
    assert diagnose_run(_task(), "Web", folder)["budget"]["raises"] == 2


def test_the_run_summary_fields_plan_work_item_times_budget_and_request(tmp_path):
    folder = _write_run(tmp_path / "run")
    summary = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
    summary.update({"budget": {"usd": {"limit": 20.0}, "used": 120, "granted": 400, "raises": [{"by": 100}]}, "links": {"priority->W": 3, "bad": "x"},
                    "validator_rejections": [{"workflow": "research", "reason": "no test check"}],
                    "realization": {"proposal_brief": [{"name": "build", "stage": "build", "goal": "Make the page"},
                                                       {"name": "research", "stage": "research", "goal": "Look at rivals"},
                                                       {"name": "spec", "stage": "product", "goal": "Write the spec"}],
                                    "proposed": {"not_proposed": ["spec"]}, "rounds": 2}})
    (folder / "summary.json").write_text(json.dumps(summary), encoding="utf-8")
    (folder / "report.json").write_text(json.dumps({"events": [{"agent": "validator", "type": "refused", "detail": "no test check", "cycle": 1}]}), encoding="utf-8")
    d = diagnose_run(_task(user_text="Build a landing page"), "Web", folder)
    assert d["run"]["request"] == "Build a landing page"
    assert d["budget"] == {"credits_used": 120, "credits_granted": 400, "usd_used": None, "usd_limit": 20.0, "raises": 1}
    assert d["links"] == {"priority->W": 3}
    outcome = {s["name"]: s["outcome"] for s in d["plan"]["suggested"]}
    assert outcome == {"build": "completed", "research": "left_out", "spec": "not_proposed", "docs": "not_started"}
    assert d["plan"]["review_counts"] == {"refused": 1} and d["plan"]["rounds"] == 2
    w1 = d["workflow_times"]["W-1"]
    assert w1["start"] == "2026-12-01T10:01:00Z" and w1["end"] is None and w1["duration_s"] is None     # never reached a finished state: unknown, not 0
    assert w1["model_seconds"] == 30.0                                                                    # only the call that finished


def test_findings_keep_recovered_attempts_and_open_failures_apart(tmp_path):
    d = diagnose_run(_task(), "Web", _write_run(tmp_path / "run"))
    by_rule = {f["rule"]: f for f in d["findings"]}
    assert by_rule["model_call_incomplete"]["kind"] == "recovered" and by_rule["model_call_incomplete"]["status"] == "Resolved"
    assert by_rule["build_retries"]["kind"] == "recovered"
    assert by_rule["review_failed_checks"]["kind"] == "confirmed" and "F-2" in by_rule["review_failed_checks"]["actual"]
    assert by_rule["planned_work_not_run"]["kind"] == "confirmed" and "W-2" in by_rule["planned_work_not_run"]["actual"]
    assert by_rule["review_failed_checks"]["fingerprint"] == fingerprint("review_failed_checks", "audit")


def test_a_call_that_never_recovered_is_not_verified_and_a_stop_is_not_called_a_defect(tmp_path):
    d = diagnose_run(_task("stopped"), "Web", _write_run(tmp_path / "run", status="stopped", retry_ok=False, audit_pass=True))
    by_rule = {f["rule"]: f for f in d["findings"]}
    assert by_rule["model_call_incomplete"]["kind"] == "unknown"
    assert by_rule["run_stopped"]["kind"] == "info" and "not show that the stop itself was a Sutra defect" in by_rule["run_stopped"]["impact"]
    assert "review_failed_checks" not in by_rule
    assert d["path"][4] == {"id": "run", "label": "Run stopped", "tone": "bad", "state": "Stopped", "note": "The run was stopped before it finished."}


def test_what_is_not_recorded_is_none_and_a_gap_never_zero(tmp_path):
    d = diagnose_run(_task("crashed"), "Web", tmp_path / "missing")
    assert d["run"]["folder"] is False and d["model_calls"] == []
    assert d["totals"]["tokens_in"] is None and d["totals"]["usd"] is None and d["kpis"]["cost_usd"] is None
    assert any(g["area"] == "Run folder" for g in d["gaps"])
    assert {f["rule"] for f in d["findings"]} >= {"run_process_crash", "telemetry_incomplete"}


def test_a_malformed_file_is_a_gap_and_a_half_written_line_is_skipped(tmp_path):
    folder = _write_run(tmp_path / "run")
    (folder / "summary.json").write_text("{not json", encoding="utf-8")
    rec = read_folder(folder)
    assert rec["summary.json"] is None and any(g["source"] == "summary.json" for g in rec["_gaps"])
    assert any("could not be read" in g["text"] for g in rec["_gaps"] if g["source"] == "events.jsonl")


def test_a_prompt_or_a_reply_is_never_read(tmp_path):
    d = diagnose_run(_task(), "Web", _write_run(tmp_path / "run"))
    assert SECRET_PROMPT not in json.dumps(d)


def test_the_overview_groups_runs_by_team_and_the_same_problem_across_runs(tmp_path):
    a = diagnose_run(_task(), "Web", _write_run(tmp_path / "a"))
    b = diagnose_run(_task(id="tsk_000000000002", run_id="j2-b"), "Web", _write_run(tmp_path / "b"))
    o = overview([a, b])
    assert o["metrics"]["projects"] == 1 and o["metrics"]["runs"] == 2 and o["metrics"]["completed"] == 2
    assert len(o["projects"][0]["runs"]) == 2
    review = next(g for g in o["top_issues"] if g["key"] == "review_failed_checks")
    assert {r["task_id"] for r in review["runs"]} == {"tsk_000000000001", "tsk_000000000002"}
    assert all(g["severity"] in ("high", "medium", "low", "info") for g in o["top_issues"]) and len(o["top_issues"]) <= 3


def test_need_attention_counts_serious_open_issues_not_a_plain_stop(tmp_path):
    # stopped by the owner, the review passed, every call finished: a stop is not a defect
    calm = diagnose_run(_task(status="stopped", id="tsk_000000000003", run_id="j2-c"), "Web",
                        _write_run(tmp_path / "c", status="stopped", failed_call=False, audit_pass=True))
    assert [f["rule"] for f in calm["findings"] if f["status"] == "Needs attention" and f["severity"] in ("high", "medium")] == []
    failing = diagnose_run(_task(), "Web", _write_run(tmp_path / "f"))                   # the final review failed: a high finding
    assert overview([calm])["metrics"]["need_attention"] == 0
    assert overview([calm, failing])["metrics"]["need_attention"] == 1


def test_a_run_card_has_short_plain_points_without_engine_wording(tmp_path):
    d = diagnose_run(_task(), "Web", _write_run(tmp_path / "p"))
    card = overview([d])["projects"][0]["runs"][0]
    assert 3 <= len(card["points"]) <= 5
    assert all(len(p) <= 90 for p in card["points"]), card["points"]
    assert card["points"][0] == "Finished, and the result was delivered."
    assert any(p.startswith("Final review: ") for p in card["points"])
    assert not any("W-" in p or "F-" in p or "/" in p for p in card["points"]), "no work-item ids, check ids or paths"


# ---- the routes ----------------------------------------------------------------------------------------------------------------------

@pytest.fixture
def env(db, settings, clock, events):
    return Env(db, settings, clock, events).build()


def _client(env, settings, clock) -> TestClient:
    app = FastAPI()
    app.state.services = Services(settings=settings, version="test", db=env.db, redact=Redactor(None, environ={}), clock=clock)
    install_error_handlers(app, redacted_response_class(Redactor(None, environ={})))
    app.include_router(diagnostics_api.build_router())
    return TestClient(app, base_url="http://127.0.0.1:8780", raise_server_exceptions=False)


def _seed(env, settings) -> Path:
    home = env.one("SELECT home_dir FROM departments WHERE id = 'web'")
    env.sql("INSERT INTO tasks(id, dept_id, title, user_text, status, run_id, outcome, created_at, started_at, ended_at) "
            "VALUES ('tsk_000000000001','web','Landing page','u','done','j2-20261201-100000-aaaa','finished',1,100,700)")
    return _write_run(Path(settings.data_dir) / home / "runs" / "j2-20261201-100000-aaaa")


def _snapshot(env, folder: Path) -> tuple:
    files = sorted((p.name, p.stat().st_size, p.stat().st_mtime_ns) for p in folder.iterdir())
    return env.one("SELECT count(*) FROM tasks"), env.one("SELECT group_concat(status) FROM tasks"), files


def test_the_routes_answer_from_the_real_rows_and_folders_and_write_nothing(env, settings, clock):
    folder = _seed(env, settings)
    client = _client(env, settings, clock)
    before = _snapshot(env, folder)
    o = client.get("/api/diagnostics/overview")
    assert o.status_code == 200, o.text
    body = o.json()
    assert body["metrics"]["runs"] == 1 and body["projects"][0]["team_id"] == "web"
    r = client.get("/api/diagnostics/runs/tsk_000000000001")
    assert r.status_code == 200 and r.json()["run"]["run_id"] == "j2-20261201-100000-aaaa"
    assert SECRET_PROMPT not in r.text and r.json()["run"]["team_gone"] is False
    assert _snapshot(env, folder) == before
    env.sql("UPDATE departments SET hidden_at = 1 WHERE id = 'web'")
    assert client.get("/api/diagnostics/runs/tsk_000000000001").json()["run"]["team_gone"] is True                        # D896: its project was deleted, so the report offers no way into it


def test_the_reports_of_the_runs_that_ended_are_read_ahead_once_and_a_broken_one_holds_up_no_other(env, settings, clock, monkeypatch):
    folder = _seed(env, settings)
    for n, status in ((2, "running"), (3, "crashed")):
        _write_run(folder.parent / f"j2-20261201-10000{n}-aaaa")
        env.sql("INSERT INTO tasks(id, dept_id, title, user_text, status, run_id, outcome, created_at, started_at, ended_at) "
                f"VALUES ('tsk_00000000000{n}','web','Landing page','u','{status}','j2-20261201-10000{n}-aaaa','finished',{n},100,700)")
    read, real = [], diagnostics.diagnose_run

    def counted(task, *rest):
        read.append(task["id"][-1])
        if read == ["3"]:
            raise ValueError("a record nobody expected")
        return real(task, *rest)
    monkeypatch.setattr(diagnostics, "diagnose_run", counted)
    monkeypatch.setattr(diagnostics_api, "READ_AHEAD_AFTER_S", 0)
    monkeypatch.setattr(diagnostics_api, "READ_AHEAD_PAUSE_S", 0)
    client = _client(env, settings, clock)
    asyncio.run(diagnostics_api.read_ahead(client.app))
    assert len(client.app.state.results._read) == 2                                                                        # the shelf of results is read too, for Find and the Library
    assert read == ["3", "1"]                                                                                              # the newest first, and the one that is at work is left alone
    assert client.get("/api/diagnostics/runs/tsk_000000000001").status_code == 200 and read == ["3", "1"]


def test_an_unknown_run_is_404_a_bad_id_422_and_a_bad_limit_422(env, settings, clock):
    client = _client(env, settings, clock)
    assert client.get("/api/diagnostics/runs/tsk_999999999999").json()["error"]["code"] == "not_found"
    assert client.get("/api/diagnostics/runs/not a id").status_code in (404, 422)
    assert client.get("/api/diagnostics/overview?limit=0").status_code == 422
    assert client.get("/api/diagnostics/overview").json()["metrics"]["runs"] == 0


# ---- tries, checks and why a run ended (the run report) -------------------------------------------------------------------------------

def _receipt(atom: str, attempt: int, check: str, ok, evidence: str = "", **kw) -> dict:
    return {"atom": atom, "attempt": attempt, "check": check, "pass": ok, "evidence": evidence, "t": f"2026-12-01T10:0{attempt}:00", **kw}


def _write_tries(folder: Path) -> Path:
    _write_run(folder)
    good, bad = {"pass": True}, {"pass": False}
    (folder / "workflows.json").write_text(json.dumps([
        {"id": "W-1", "name": "hours", "status": "done", "retries_used": 0, "how": {"template": "read-a-table"}, "atoms": [{"id": "W-1.a1", "attempts": 1, "results": [good, good]}]},
        {"id": "W-2", "name": "pay", "status": "done", "retries_used": 0, "atoms": [{"id": "W-2.a1", "attempts": 2, "results": [good, good, {"pass": None}]}]},
        {"id": "W-3", "name": "page", "status": "failed", "atoms": [{"id": "W-3.a1", "attempts": 1, "results": [bad]}]},
        {"id": "W-4", "name": "compare", "status": "held", "atoms": [{"id": "W-4.a1", "attempts": None, "results": []}]},
        {"id": "W-5", "name": "old page", "status": "superseded", "atoms": [{"id": "W-5.a1", "attempts": 1, "results": [bad]}]},
    ]), encoding="utf-8")
    rows = [_receipt("W-1.a1", 1, "hours are there", True), _receipt("W-2.a1", 1, "long classes", False, "75 minutes became 1 hour"),
            _receipt("W-2.a1", 1, "a check that was wrong", False, recheck="check corrected"), _receipt("W-2.a1", 2, "long classes", True), "half a line"]
    (folder / "receipts.jsonl").write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")
    return folder


def test_tries_come_from_the_attempts_and_the_checks_that_sent_the_work_back(tmp_path):
    d = diagnose_run(_task(), "Web", _write_tries(tmp_path / "run"))
    by_id = {w["id"]: w for w in d["workflows"]}
    assert [by_id[k]["tries"] for k in ("W-1", "W-2", "W-3", "W-4")] == [1, 2, 1, None]
    assert by_id["W-2"]["tests"] == {"passed": 2, "failed": 0, "not_run": 1} and by_id["W-4"]["tests"] is None
    assert by_id["W-2"]["sent_back"] == [{"check": "long classes", "evidence": "75 minutes became 1 hour", "attempt": 1}] and by_id["W-1"]["sent_back"] == []
    assert by_id["W-1"]["template"] == "read-a-table" and by_id["W-2"]["template"] is None
    assert [(r["workflow"], r["pass"], r["at"]) for r in d["check_runs"]][:2] == [("W-1", True, "2026-12-01T10:01:00"), ("W-2", False, "2026-12-01T10:01:00")]


def test_the_card_counts_first_tries_waits_and_failed_checks_and_leaves_out_what_was_replaced(tmp_path):
    card = overview([diagnose_run(_task(), "Web", _write_tries(tmp_path / "run"))])["projects"][0]["runs"][0]
    assert card["first_try"] == {"passed": 1, "of": 3} and card["workflows"] == 4 and card["failed_checks"] == 1
    assert card["waited_seconds"] == 0 and card["stopped_by"] is None                              # its events hold the states of Identity: it did not wait
    bare = overview([diagnose_run(_task("crashed"), "Web", tmp_path / "missing")])["projects"][0]["runs"][0]
    assert bare["first_try"] is None and bare["stopped_by"] == "fault"


@pytest.mark.parametrize("status, outcome, why", [
    ("stopped", "Stopped: budget reached, $15.02 of $15", "budget"), ("stopped", "stopped by you", "you"), ("stopped", "Stopped: stopped on request", "you"),
    ("crashed", "the app was closed while it ran", "closed"), ("crashed", "Crashed: Claude is signed out", "signed_out"),
    ("crashed", "Crashed: ServerError: Can't reach the API server (ENOTFOUND)", "offline"), ("crashed", "Crashed: KeyError: 'atom'", "fault"),
    ("stopped", "something nobody foresaw", None), ("done", "budget reached", None), ("running", "", None)])
def test_why_a_run_ended_is_read_from_its_own_words(status, outcome, why):
    assert stopped_by(status, outcome) == why


@pytest.mark.parametrize("mark, outcome, why", [
    ("app", "Stopped: stopped on request", "closed"), ("owner", "Stopped: stopped on request", "you"), ("system", "Stopped: stopped on request", None),
    ("app", "Stopped: budget reached, $59.10 of $59", "budget"), ("owner", "Stopped: KeyError: 'atom'", "you"), ("owner", "Stopped: budget reached, $5 of $5", "budget")])
def test_a_stop_of_the_apps_own_is_never_told_as_yours(mark, outcome, why):
    assert stopped_by("stopped", outcome, mark) == why


def test_the_report_of_a_run_that_the_closing_app_stopped_says_so(env, settings, clock):
    _seed(env, settings)
    env.sql("UPDATE tasks SET status = 'stopped', outcome = 'Stopped: stopped on request', settings_json = '{\"_stopped_by\": \"app\"}'")
    client = _client(env, settings, clock)
    assert client.get("/api/diagnostics/runs/tsk_000000000001").json()["run"]["stopped_by"] == "closed"
    assert client.get("/api/diagnostics/overview").json()["projects"][0]["runs"][0]["stopped_by"] == "closed"


def test_the_reviewers_last_words_and_the_questions_to_you(tmp_path):
    folder = _write_run(tmp_path / "run")
    said = [{"t": "say", "who": "audit", "text": "first"}, {"t": "say", "who": "identity", "text": "no"}, {"t": "say", "who": "audit", "text": " The sum is right. "}]
    with (folder / "events.jsonl").open("a", encoding="utf-8") as f:
        f.write("\n" + "\n".join(json.dumps(e) for e in said))
    d = diagnose_run(_task(), "Web", folder)
    assert d["review_note"] == "The sum is right." and d["run"]["questions"] is None              # the summary of this run has no list of questions
    summary = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
    (folder / "summary.json").write_text(json.dumps({**summary, "questions_to_user": [{"kind": "send"}]}), encoding="utf-8")
    assert diagnose_run(_task(), "Web", folder)["run"]["questions"] == 1


def test_a_builders_own_state_carries_its_workflow(tmp_path):
    folder = _write_run(tmp_path / "run")
    with (folder / "events.jsonl").open("a", encoding="utf-8") as f:
        f.write("\n" + json.dumps({"t": "node", "at": "2026-12-01T10:02:00Z", "step": "W-1", "status": "fault", "detail": "held"}))
    assert [(r["who"], r["status"]) for r in diagnose_run(_task(), "Web", folder)["timeline"]][-1] == ("W-1", "fault")


# ---- one truth for a run: how long, how long it waited, what it cost ------------------------------------------------------------------

def _events(folder: Path, *rows: dict) -> None:
    (folder / "events.jsonl").write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")


def _asks(at: str, status: str = "waiting_on_you") -> dict:
    return {"t": "node", "at": f"2026-12-01T{at}Z", "fn": "identity", "status": status}


STARTED = {"t": "run.started", "at": "2026-12-01T10:00:00Z", "seed": "none"}
ENDED = {"t": "run.ended", "at": "2026-12-01T14:00:00Z", "status": "stopped"}


@pytest.mark.parametrize("last", [[ENDED], [_asks("13:59:57", "idle"), ENDED]])
def test_the_wait_that_is_open_when_the_run_ends_counts_until_the_end(tmp_path, last):
    folder = _write_run(tmp_path / "run", status="stopped")
    _events(folder, STARTED, _asks("10:10:00"), _asks("10:12:00", "running"), _asks("11:00:00"), *last)
    (folder / "timing.json").write_text(json.dumps({"wall_seconds": 3600.0, "requester_wait_seconds": 120.0, "checks_seconds": 7.0}), encoding="utf-8")
    (folder / "summary.json").write_text(json.dumps({"questions_to_user": [{"kind": "send"}]}), encoding="utf-8")
    d = diagnose_run(_task("stopped"), "Web", folder)
    assert d["totals"]["wall_seconds"] == 14400 and d["totals"]["requester_wait_seconds"] == pytest.approx(120 + 10800, abs=3)
    assert d["totals"]["checks_seconds"] == 7.0 and d["waits"][0] == {"from": "2026-12-01T10:10:00Z", "to": "2026-12-01T10:12:00Z"}
    assert d["run"]["questions"] == 2                                                             # the one that nobody answered is a question too


def test_the_programs_own_run_is_told_from_its_record_and_a_link_out_of_the_folder_is_not_read(tmp_path):
    folder = _write_run(tmp_path / "run")
    (folder / "run_output").mkdir()
    times = {"started_at": "2026-12-01T10:04:00", "ended_at": "2026-12-01T10:09:00"}
    for name, rec in (("rr-W-1-1", {"workflow": "W-1", **times, "dry_run": True}), ("rr-W-1-2", {"workflow": "W-1", **times}), ("rr-W-1-3", {"workflow": "W-1", "started_at": None})):
        (folder / "run_output" / f"{name}.json").write_text(json.dumps(rec), encoding="utf-8")
    (tmp_path / "out.json").write_text(json.dumps({"workflow": "W-9", **times}), encoding="utf-8")
    links = ("run_output/rr-W-1-1.json", "run_output/rr-W-1-2.json", "run_output/rr-W-1-3.json", "run_output/gone.json", "run_output/../../out.json", "../out.json", None)
    (folder / "receipts.jsonl").write_text("\n".join(json.dumps({"type": "real_run", "t": "2026-12-01T10:09:01", "run_output": x}) for x in links), encoding="utf-8")
    own = {"workflow": "W-1", "from": times["started_at"], "to": times["ended_at"]}
    assert diagnose_run(_task(), "Web", folder)["program_runs"] == [{**own, "practice": True}, {**own, "practice": False}]
    assert diagnose_run(_task(), "Web", None)["program_runs"] == []


def test_a_run_that_broke_off_ends_at_its_last_sign_of_life_and_one_that_goes_on_has_no_end(tmp_path):
    folder = _write_run(tmp_path / "run")
    _events(folder, STARTED, {"t": "heartbeat", "at": "2026-12-01T10:30:00Z"})
    broken = diagnose_run(_task("crashed", ended_at=999999), "Web", folder)
    assert broken["totals"]["wall_seconds"] == 1800 and broken["run"]["ended"] == "2026-12-01T10:30:00Z"
    assert broken["totals"]["requester_wait_seconds"] is None                                      # no state of Identity, and timing.json does not say
    live = diagnose_run(_task("running", ended_at=None), "Web", folder)
    assert live["totals"]["wall_seconds"] == 1800 and live["run"]["ended"] is None


def _with_budget(folder: Path, **usd) -> Path:
    (folder / "summary.json").write_text(json.dumps({"budget": {"usd": usd}}), encoding="utf-8")
    return folder


def test_the_amount_is_what_the_engine_counted_with_what_it_set_aside_for_calls_that_were_cut_off(tmp_path):
    folder = _with_budget(_write_run(tmp_path / "run"), used=3.75, limit=4.0)
    totals = diagnose_run(_task(), "Web", folder)["totals"]
    assert totals["usd"] == 3.75 and totals["set_aside_usd"] == pytest.approx(2.0)
    assert overview([diagnose_run(_task(), "Web", folder)])["projects"][0]["runs"][0]["usd"] == 3.75
    early = diagnose_run(_task(), "Web", _with_budget(folder, used=1.0, limit=4.0))["totals"]     # an early engine did not count every call
    assert early["usd"] == pytest.approx(1.75) and early["set_aside_usd"] is None


def test_a_call_that_was_cut_off_and_told_its_price_counts(tmp_path):
    folder = _write_run(tmp_path / "run")
    _events(folder, STARTED, {"t": "usage", "at": "2026-12-01T10:02:00Z", "fn": "W-1", "step": "W-1", "model": "claude-opus-5-6", "usd": 0.5, "seconds": 3.0, "ok": False}, ENDED)
    d = diagnose_run(_task(), "Web", folder)
    assert d["totals"]["usd"] == 0.5 and d["models"][0]["usd"] == 0.5 and d["stages"][0]["usd"] == 0.5 and d["workflows"][0]["usd"] == 0.5


# ---- a run that goes on from an earlier one --------------------------------------------------------------------------------------------

def _local(iso: str) -> str:
    return datetime.fromisoformat(iso).astimezone().replace(tzinfo=None).isoformat()


def _continued(root: Path) -> Path:
    """The earlier run built W-1 and W-2 and asked one thing; this one built W-3, asked nothing, and ended before its last check."""
    before = _write_run(root / "j2-20261130-090000-aaaa")
    atoms = lambda wid, tries: [{"id": f"{wid}.a1", "attempts": tries, "results": [{"pass": True}, {"pass": tries == 1}]}]
    old = [{"id": "W-1", "name": "read", "status": "done", "atoms": atoms("W-1", 2), "outputs": ["read.txt"]}, {"id": "W-2", "name": "sum", "status": "failed", "atoms": atoms("W-2", 3)}]
    summary = {"run": "20261130-090000-aaaa", "questions_to_user": [{"kind": "send"}], "budget": {"used": 100, "granted": 400, "usd": {"used": 9.0, "limit": 20.0}},
               "audits": [{"cycle": 1, "verdicts": []}], "realization": {"proposal_brief": [{"name": "read"}, {"name": "never built"}]}}
    (before / "summary.json").write_text(json.dumps(summary), encoding="utf-8")
    (before / "workflows.json").write_text(json.dumps(old), encoding="utf-8")
    folder = _write_run(root / "j2-20261201-100000-aaaa")                                          # its audits.json is the copy of the earlier one
    _events(folder, {**STARTED, "seed": "rehydrated"},
            {"t": "say", "at": "2026-12-01T10:00:01Z", "who": "system", "text": "Continuing from run j2-20261130-090000-aaaa: the team keeps its charter."},
            {"t": "step", "at": "2026-12-01T10:00:01Z", "step": "W-1", "status": "filed"}, {"t": "step", "at": "2026-12-01T10:01:00Z", "step": "W-3", "status": "running"},
            {"t": "usage", "at": "2026-12-01T10:02:00Z", "fn": "W-3", "step": "W-3", "usd": 1.5, "ok": True}, {**ENDED, "at": "2026-12-01T10:05:00Z"})
    (folder / "workflows.json").write_text(json.dumps([*old, {"id": "W-3", "name": "page", "status": "done", "atoms": atoms("W-3", 1), "outputs": ["page.html"]}]), encoding="utf-8")
    (folder / "summary.json").write_text(json.dumps({**summary, "run": "20261201-100000-aaaa", "budget": {"used": 130, "granted": 400, "usd": {"used": 1.5, "limit": 20.0}},
                                                     "done_when": [{"item": 1, "criterion": "x", "pass": False}]}), encoding="utf-8")
    check = lambda atom, at: {"atom": atom, "check": "c", "pass": False, "attempt": 1, "t": _local(at)}
    (folder / "receipts.jsonl").write_text("\n".join(json.dumps(r) for r in [check("W-1.a1", "2026-11-30T09:10:00+00:00"), check("W-3.a1", "2026-12-01T10:03:00+00:00")]), encoding="utf-8")
    files = [{"file": "read.txt", "time": _local("2026-12-01T10:00:00+00:00"), "workflows": ["W-1"]}, {"file": "page.html", "time": _local("2026-12-01T10:04:00+00:00"), "workflows": ["W-3"]}]
    (folder / "artifacts.json").write_text(json.dumps({"rows": files}), encoding="utf-8")
    return folder


def test_what_the_stop_of_a_run_cut_off_is_told_as_stopped_and_not_as_failed(tmp_path):
    folder = _write_tries(tmp_path / "run")
    cut = {"id": "W-3", "name": "page", "status": "failed", "covers": [2], "cycle": 1, "failure": ["no_build", "- your last call was stopped before it finished: the model router was closed"]}
    (folder / "workflows.json").write_text(json.dumps([{"id": "W-1", "name": "hours", "status": "done"}, cut]), encoding="utf-8")
    d = diagnose_run(_task("stopped"), "Web", folder)
    assert [w["status"] for w in d["workflows"]] == ["done", "stopped"]
    assert "workflow_failed" not in {f["rule"] for f in d["findings"]} and "W-3" in next(f["workflow"] for f in d["findings"] if f["rule"] == "planned_work_not_run")
    (folder / "workflows.json").write_text(json.dumps([cut, {"id": "W-5", "name": "change", "status": "done", "covers": [2], "cycle": 2}]), encoding="utf-8")
    d = diagnose_run(_task("done"), "Web", folder)
    assert [w["status"] for w in d["workflows"]] == ["superseded", "done"] and not {"workflow_failed", "planned_work_not_run"} & {f["rule"] for f in d["findings"]}


def test_planned_work_that_several_shared_after_a_stop_was_done(tmp_path):
    folder = _write_tries(tmp_path / "run")
    cut = {"id": "W-1", "name": "page", "status": "failed", "covers": [1, 2], "cycle": 1, "failure": ["no_build", "- your last call was stopped before it finished: stopped"]}
    half = [{"id": f"W-{n}", "name": f"half {n}", "status": "done", "covers": [n - 1], "cycle": 2} for n in (2, 3)]
    for flows, ended, status in (([cut, *half], "done_with_open_items", "superseded"), ([cut, half[0]], "done_with_open_items", "stopped"), ([cut, half[0]], "done", "superseded")):
        (folder / "workflows.json").write_text(json.dumps(flows), encoding="utf-8")
        d = diagnose_run(_task(ended), "Web", folder)
        assert d["workflows"][0]["status"] == status and ("planned_work_not_run" in {f["rule"] for f in d["findings"]}) == (status == "stopped")


def test_a_run_that_goes_on_counts_what_it_did_itself_and_names_the_run_before_it(tmp_path):
    task = _task("stopped", runs={"j2-20261130-090000-aaaa": {"id": "tsk_000000000009", "started_at": 5}})
    d = diagnose_run(task, "Web", _continued(tmp_path))
    assert d["run"]["goes_on_from"] == {"run_id": "j2-20261130-090000-aaaa", "task_id": "tsk_000000000009", "started_at": 5, "there": 1, "built": 1}
    assert [w["taken_over"] for w in d["workflows"]] == [True, True, False]
    assert [r["workflow"] for r in d["check_runs"]] == ["W-3"] and [a["file"] for a in d["artifacts"]] == ["page.html"] and d["missing_artifacts"] == []
    assert d["run"]["questions"] == 0 and d["audit"] is None and d["checks"] == [] and d["done_when"][0]["pass"] is None
    assert d["budget"]["credits_used"] is None and d["totals"]["usd"] == 1.5 and d["timing"]["by_step"] == [] and d["totals"]["checks_seconds"] is None
    assert [s["name"] for s in d["plan"]["suggested"]] == ["page"]
    assert not {"workflow_failed", "review_failed_checks", "build_retries"} & {f["rule"] for f in d["findings"]}
    card = overview([d])["projects"][0]["runs"][0]
    assert card["first_try"] == {"passed": 1, "of": 1} and card["workflows"] == 1 and card["failed_checks"] == 0


def test_without_the_folder_of_the_run_before_it_nobody_says_how_many_questions_it_asked(tmp_path):
    folder = _continued(tmp_path)
    shutil.rmtree(tmp_path / "j2-20261130-090000-aaaa")
    d = diagnose_run(_task("stopped"), "Web", folder)
    assert d["run"]["questions"] is None and d["run"]["goes_on_from"]["there"] == 1 and d["run"]["goes_on_from"]["task_id"] is None


def test_a_run_that_only_got_the_files_of_an_earlier_one_began_anew():
    said = {"t": "say", "who": "system", "text": "Continuing from run j2-20261130-090000-aaaa: the team keeps its charter."}
    events = lambda seed: {"events.jsonl": [{"t": "run.started", "seed": seed}, said]}
    assert run_before.goes_on_from(events("rehydrated")) == "j2-20261130-090000-aaaa" and run_before.goes_on_from(events("files")) is None


def test_a_run_that_broke_off_before_its_own_summary_shows_nothing_of_the_earlier_one(tmp_path):
    folder = _continued(tmp_path)
    shutil.copy(tmp_path / "j2-20261130-090000-aaaa" / "summary.json", folder / "summary.json")      # the copy that it began with
    rec = {"events.jsonl": [], "summary.json": json.loads((folder / "summary.json").read_text(encoding="utf-8"))}
    assert run_before.own_record(rec, folder, "j2-20261130-090000-aaaa")["summary.json"] == {"done_when": []}


def test_what_this_run_worked_on_again_was_not_taken_over():
    flow = {"id": "W-1", "status": "done"}
    assert run_before.taken_over(flow, [{"t": "step", "step": "W-1", "status": "filed"}, {"t": "usage", "fn": "W-2", "step": "W-2"}, {"t": "step", "step": "W-2", "status": "running"}])
    assert not run_before.taken_over(flow, [{"t": "usage", "fn": "W-1"}]) and not run_before.taken_over(flow, [{"t": "step", "step": "W-1", "status": "running"}])
    assert not run_before.taken_over({"id": "W-1", "status": "running"}, [])                          # it was not finished


# ---- the last check: the Reviewer decides, and a point has one of four words ------------------------------------------------------------

def _audit(folder: Path, all_pass, *verdicts: tuple) -> dict:
    rows = [{"id": f"F-{i}", "item": i, "criterion": f"point {i}", "verdict": v, "pass": p} for i, (v, p) in enumerate(verdicts, 1)]
    (folder / "audits.json").write_text(json.dumps([{"cycle": 1, "all_pass": all_pass, "results": rows, "extra_issues": [{"title": "a remark", "verdict": "PASS_WITH_WARNING"}]}]), encoding="utf-8")
    (folder / "summary.json").write_text(json.dumps({"done_when": [{"item": r["item"], "criterion": r["criterion"], "pass": r["pass"]} for r in rows]}), encoding="utf-8")
    return diagnose_run(_task(), "Web", folder)


def test_the_word_of_the_reviewer_decides_and_a_remark_is_no_fault(tmp_path):
    d = _audit(_write_run(tmp_path / "run"), True, ("PASS", True), ("PASS_WITH_WARNING", True))
    assert d["audit"]["all_pass"] is True and [c["state"] for c in d["checks"]] == ["passed", "remark", "remark"]
    assert not [f for f in d["findings"] if f["rule"].startswith("review_")]


def test_a_point_that_could_not_be_checked_is_not_a_point_that_is_wrong(tmp_path):
    folder = _write_run(tmp_path / "run")
    d = _audit(folder, False, ("PASS", True), ("BLOCKED_BY_EVIDENCE", False), ("TO_BE_CONFIRMED", False))
    assert [c["state"] for c in d["checks"]][:3] == ["passed", "unchecked", "unchecked"] and [p["state"] for p in d["done_when"]] == ["passed", "unchecked", "unchecked"]
    assert {f["rule"]: f["status"] for f in d["findings"] if f["rule"].startswith("review_")} == {"review_could_not_check": "Not verified"}
    both = {f["rule"]: f["actual"] for f in _audit(folder, False, ("NEEDS_REVISION", False), ("BLOCKED_BY_EVIDENCE", False))["findings"]}
    assert both["review_failed_checks"] == "F-1: point 1" and both["review_could_not_check"] == "F-2: point 2"
