"""System overview and Agent diagnostics (Settings): a read-only reading of the recorded runs.

The reader builds every number from the tasks rows and the run folder, says "not recorded" (None) instead of 0, keeps recovered attempts and
missing evidence apart from open failures, never reads a prompt or a reply, and writes nothing."""
import json
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from orchestrator.test_chart_store import Env

from sutra_app.orchestrator.api import diagnostics as diagnostics_api
from sutra_app.orchestrator.api.deps import install_error_handlers, redacted_response_class
from sutra_app.orchestrator.diagnostics import diagnose_run, fingerprint, overview, read_folder
from sutra_app.orchestrator.redact import Redactor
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
    assert SECRET_PROMPT not in r.text
    assert _snapshot(env, folder) == before


def test_an_unknown_run_is_404_a_bad_id_422_and_a_bad_limit_422(env, settings, clock):
    client = _client(env, settings, clock)
    assert client.get("/api/diagnostics/runs/tsk_999999999999").json()["error"]["code"] == "not_found"
    assert client.get("/api/diagnostics/runs/not a id").status_code in (404, 422)
    assert client.get("/api/diagnostics/overview?limit=0").status_code == 422
    assert client.get("/api/diagnostics/overview").json()["metrics"]["runs"] == 0
