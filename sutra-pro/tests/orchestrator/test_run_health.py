"""Run health (D684): the read-only reading behind Settings > System overview and Agent diagnostics.

Findings come from the run's own records and say which; missing evidence is `unknown`, never a failure; a fault that was put right is
`recovered`; the same finding in two runs is one group that keeps both runs; the routes only read, respect the team listing and redact."""
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.orchestrator import run_health as rh
from sutra_app.orchestrator.api import diagnostics
from sutra_app.orchestrator.api.deps import install_error_handlers, redacted_response_class
from sutra_app.orchestrator.redact import Redactor

SECRET = "sk-test-secret-value-123456"


def jl(rows):
    return "".join(json.dumps(r) + "\n" for r in rows)


def write_run(root: Path, dept: str, run: str, files: dict) -> Path:
    d = root / "departments" / dept / "runs" / run
    d.mkdir(parents=True, exist_ok=True)
    for name, body in files.items():
        p = d / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(body if isinstance(body, str) else json.dumps(body), encoding="utf-8")
    return d


def turn(n, fn, label, start, end, result="ok", nxt=None, seq=0, calls=()):
    return [{"seq": seq, "at": start, "type": "turn.started", "data": {"turn_no": n, "function": fn, "kind": "x", "step": 1, "step_label": label, "cycle": 1}},
            {"seq": seq + 1, "at": end, "type": "turn.finished", "data": {"turn_no": n, "function": fn, "result": result, "next": nxt, "calls": list(calls), "messages": []}}]


def usage(fn, step, at, ok=True, model="claude-sonnet-5-5"):
    return {"t": "usage", "at": at, "fn": fn, "step": step, "provider": "claude", "model": model, "purpose": "agent_turn", "usd": 0.5,
            "tokens_in": 1000, "tokens_out": 100, "seconds": 3.0, "ok": ok, "call_ref": "r:1", "detail": None if ok else "stopped"}


def crashed_run(root: Path, dept="web", run="j2-20261201-100000-aaaa", outcome="Crashed: ValueError: web_app: missing conditions 3") -> Path:
    events = [{"t": "run.started", "at": "2026-12-01T10:00:00Z"}, {"t": "heartbeat", "at": "2026-12-01T10:00:01Z"},
              usage("identity", "J2.a", "2026-12-01T10:00:10Z"), usage("W-2", "J2.f", "2026-12-01T10:03:00Z", ok=False),
              {"t": "step", "at": "2026-12-01T10:02:00Z", "step": "W-2", "name": "Build store", "status": "running", "handoff": ["W-3"], "reads": []},
              {"t": "node", "at": "2026-12-01T10:03:01Z", "step": "W-2", "status": "fault", "detail": "pytest failed: 2 errors"},
              {"t": "step", "at": "2026-12-01T10:03:01Z", "step": "W-2", "name": "Build store", "status": "fault", "handoff": ["W-3"], "reads": []},
              {"t": "run.ended", "at": "2026-12-01T10:04:00Z", "status": "crashed", "outcome": outcome, "code": None}]
    trace = turn(1, "identity", "J2.a Enough information to work?", "2026-12-01T10:00:05Z", "2026-12-01T10:00:20Z", seq=1) + \
        [{"seq": 9, "at": "2026-12-01T10:04:00Z", "type": "run.error", "data": {"code": "crash", "message": "ValueError: web_app: missing conditions"}}]
    workflows = [{"id": "W-1", "name": "Spec", "proposal_id": "spec", "status": "done", "dependencies": [], "outputs": ["spec.md"]},
                 {"id": "W-2", "name": "Build store", "proposal_id": "store", "status": "failed", "dependencies": ["spec"], "outputs": ["store.py"]},
                 {"id": "W-3", "name": "Build app", "proposal_id": "app", "status": "registered", "dependencies": ["store"], "outputs": ["app.py"]}]
    return write_run(root, dept, run, {
        "events.jsonl": jl(events), "trace.jsonl": jl(trace), "workflows.json": workflows,
        "workflow_artifacts.jsonl": jl([{"workflow": "W-1", "file": "site/spec.md", "size": 10}]),
        "chat.jsonl": jl([{"meta": True, "provider": "claude", "model": "sonnet"}]), "run.stderr.log": "Traceback\nValueError: boom\n"})


def done_run(root: Path, dept="web", run="j2-20261202-100000-bbbb") -> Path:
    events = [{"t": "run.started", "at": "2026-12-02T10:00:00Z"}, usage("W-1", "J2.f", "2026-12-02T10:01:00Z"),
              {"t": "run.ended", "at": "2026-12-02T10:05:00Z", "status": "done", "outcome": "Done: the site is workable.", "code": None}]
    trace = turn(1, "W-1", "J2.f Coordination schedules, workflow agents build", "2026-12-02T10:00:30Z", "2026-12-02T10:02:00Z", seq=1)
    receipts = [{"atom": "W-1.a1", "check": "page parses", "pass": False, "attempt": 1, "evidence": "tags unbalanced", "expect": True},
                {"atom": "W-1.a1", "check": "page parses", "pass": True, "attempt": 2, "evidence": "ok", "expect": True}]
    return write_run(root, dept, run, {
        "events.jsonl": jl(events), "trace.jsonl": jl(trace), "receipts.jsonl": jl(receipts),
        "workflows.json": [{"id": "W-1", "name": "Page", "status": "done", "dependencies": [], "outputs": ["index.html"]}],
        "artifacts.json": {"rows": [{"name": "Web page", "file": "site/index.html", "deliverable": True, "workflows": ["W-1"], "sha256": "ab"}]},
        "workflow_artifacts.jsonl": jl([{"workflow": "W-1", "file": "site/index.html", "size": 100}]),
        "chat.jsonl": jl([{"meta": True, "provider": "claude", "model": "sonnet"}])})


def diag(d: Path, **kw):
    return rh.analyse(d, run_id=d.name, dept_id=d.parent.parent.name, project="Web", **kw)


def by_fp(result, prefix):
    return [f for f in result["findings"] if f["fingerprint"].startswith(prefix)]


# ---- one run -----------------------------------------------------------------------------------------------------------------------

def test_a_crash_is_confirmed_with_its_cause_evidence_and_the_tasks_it_left_undone(tmp_path):
    r = diag(crashed_run(tmp_path))
    crash = by_fp(r, "run-crashed:")[0]
    assert crash["kind"] == "confirmed" and crash["status_label"] == "Needs attention"
    assert "missing conditions" in crash["cause"]
    assert any(e.startswith("events.jsonl:") and "run.ended" in e for e in crash["evidence"])
    assert set(crash["workflows"]) == {"W-2", "W-3"}
    failed = by_fp(r, "task-failed")[0]
    assert failed["affected"][0]["id"] == "W-2" and "pytest failed" in failed["affected"][0]["detail"]
    assert failed["affected"][0]["downstream"] == ["W-3"] and "W-3" in failed["effect"]
    assert "run-crashed:" + crash["fingerprint"].split(":", 1)[1] in failed["related"]
    assert r["sources"]["stderr_tail"][-1] == "ValueError: boom"
    assert r["status_label"] == "Crashed" and r["counts"]["workflows_not_done"] == 2


def test_a_finished_run_with_a_retried_check_has_no_open_issue(tmp_path):
    r = diag(done_run(tmp_path), db_status="done")
    assert [f["kind"] for f in r["findings"] if f.get("overview", True)] == ["recovered"]
    assert by_fp(r, "check-retried")[0]["status_label"] == "Resolved"
    assert r["summary"].endswith("No open issues were found in its records.")
    art = r["artifacts"][0]
    assert art["life"] == {"planned": "ok", "made": "ok", "checked": "warn", "used": "na", "delivered": "ok"}
    assert rh.overview_row(r)["open_issues"] == 0


def test_missing_evidence_is_unknown_never_a_failure(tmp_path):
    d = done_run(tmp_path)
    (d / "workflows.json").write_text(json.dumps([{"id": "W-1", "name": "Page", "status": "done", "outputs": ["index.html", "notes.md"]}]))
    (d / "audits.json").write_text(json.dumps([{"cycle": 1, "results": [
        {"id": "F-1", "criterion": "Start works", "verdict": "BLOCKED_BY_EVIDENCE", "pass": False, "note": "no screenshot"}]}]))
    r = diag(d, db_status="done")
    unsure = by_fp(r, "output-unconfirmed")[0]
    assert unsure["kind"] == "unknown" and unsure["status_label"] == "Could not confirm" and unsure["files"] == ["notes.md"]
    assert "not shown to have failed" in unsure["effect"]
    assert by_fp(r, "audit-unconfirmed")[0]["kind"] == "unknown"
    assert not by_fp(r, "audit-failed") and not by_fp(r, "output-not-created")


def test_a_run_without_its_logs_has_record_gaps_and_no_stage_marked_failed(tmp_path):
    d = write_run(tmp_path, "web", "j2-20261203-100000-cccc", {"task.json": {"run_id": "x"}})
    r = diag(d, db_status="stopped")
    areas = {g["area"] for g in r["gaps"]}
    assert {"events.jsonl", "trace.jsonl"} <= areas
    assert by_fp(r, "run-end-not-recorded")[0]["kind"] == "unknown"
    assert all(s["verify"] in ("notreached", "na", "evidence") for s in r["stages"])
    assert not any(s["verify"] == "deviation" for s in r["stages"])


def test_stages_quote_what_each_step_is_meant_to_do_and_flag_a_redirect(tmp_path):
    d = done_run(tmp_path)
    (d / "trace.jsonl").write_text(jl(turn(1, "adaptation", "J2.b Adaptation proposes workflows", "2026-12-02T10:00:01Z", "2026-12-02T10:00:09Z",
                                           result="redirected", nxt="W-9", seq=1)))
    r = diag(d, db_status="done")
    b = next(s for s in r["stages"] if s["id"] == "J2.b")
    assert b["verify"] == "deviation" and "redirected" in b["finding"] and b["expected"].startswith("Adaptation proposes workflows")
    assert by_fp(r, "route-redirected")[0]["kind"] == "recovered"


def test_a_live_run_is_not_reported_as_unfinished(tmp_path):
    d = crashed_run(tmp_path)
    lines = [line for line in (d / "events.jsonl").read_text().splitlines() if "run.ended" not in line]
    (d / "events.jsonl").write_text("\n".join(lines) + "\n")
    (d / "workflows.json").write_text(json.dumps([{"id": "W-1", "name": "Spec", "status": "running", "outputs": []}]))
    r = diag(d, db_status="running")
    assert r["live"] and r["status_label"] == "Running"
    assert not by_fp(r, "run-end-not-recorded") and not by_fp(r, "task-not-run")


def test_reading_a_run_changes_nothing_in_its_folder(tmp_path):
    d = crashed_run(tmp_path)
    before = {p.name: (p.stat().st_mtime_ns, p.read_bytes()) for p in d.iterdir()}
    diag(d)
    rh.cached_analyse(d, run_id=d.name, dept_id="web", project="Web")
    assert {p.name: (p.stat().st_mtime_ns, p.read_bytes()) for p in d.iterdir()} == before


def test_the_cache_reads_a_run_again_when_a_file_changes(tmp_path):
    d = done_run(tmp_path)
    first = rh.cached_analyse(d, run_id=d.name, dept_id="web", project="Web", db_status="done")
    assert rh.cached_analyse(d, run_id=d.name, dept_id="web", project="Web", db_status="done") is first
    (d / "conditions.json").write_text(json.dumps([{"id": "N1", "text": "No JS errors", "met": False, "evidence": "1 error"}]))
    again = rh.cached_analyse(d, run_id=d.name, dept_id="web", project="Web", db_status="done")
    assert again is not first and by_fp(again, "condition-unmet")


# ---- across runs -------------------------------------------------------------------------------------------------------------------

def test_the_same_finding_in_two_runs_is_one_group_that_keeps_each_run(tmp_path):
    a = diag(crashed_run(tmp_path, run="j2-20261201-100000-aaaa", outcome="Crashed: ValueError: web_app: missing conditions 3"))
    b = diag(crashed_run(tmp_path, dept="app", run="j2-20261204-100000-dddd", outcome="Crashed: ValueError: web_app: missing conditions 7"),
             started_at="2026-12-04T10:00:00Z")
    c = diag(done_run(tmp_path), db_status="done")
    groups = rh.group_issues([rh.overview_row(x) for x in (a, b, c)])
    crash = next(g for g in groups if g["fingerprint"].startswith("run-crashed:"))
    assert [r["run_id"] for r in crash["runs"]] == ["j2-20261204-100000-dddd", "j2-20261201-100000-aaaa"]
    assert groups[0] is crash
    assert not any(g["kind"] == "recovered" for g in groups)


# ---- the routes --------------------------------------------------------------------------------------------------------------------

class Store:
    def __init__(self, depts, runs):
        self.depts, self.by = depts, runs

    def listing(self):
        return self.depts

    def runs(self, dept_id):
        return self.by.get(dept_id, [])


def ref(dept, run, status, started="2026-12-01T10:00:00Z"):
    return SimpleNamespace(run_id=run, dept_id=dept, dir=f"departments/{dept}/runs/{run}", status=status, started_at=started, ended_at=None)


@pytest.fixture
def client(tmp_path):
    crashed_run(tmp_path, outcome=f"Crashed: ValueError: token {SECRET} rejected")
    done_run(tmp_path)
    crashed_run(tmp_path, dept="secret-team", run="j2-20261205-100000-eeee")
    store = Store([SimpleNamespace(id="web", name="Web Studio")], {
        "web": [ref("web", "j2-20261202-100000-bbbb", "done", "2026-12-02T10:00:00Z"), ref("web", "j2-20261201-100000-aaaa", "crashed")],
        "secret-team": [ref("secret-team", "j2-20261205-100000-eeee", "crashed")]})
    redact = Redactor(None, environ={}, extra=[SECRET])
    app = FastAPI()
    app.state.services = SimpleNamespace(settings=SimpleNamespace(data_dir=tmp_path), departments=store, redact=redact)
    install_error_handlers(app, redacted_response_class(redact))
    app.include_router(diagnostics.build_router())
    return TestClient(app, base_url="http://127.0.0.1:8780", raise_server_exceptions=False)


def test_overview_groups_runs_under_their_project_and_ranks_the_top_issues(client):
    body = client.get("/api/diagnostics/overview").json()
    assert body["read_only"] is True
    assert [p["name"] for p in body["projects"]] == ["Web Studio"]
    assert [r["run_id"] for r in body["projects"][0]["runs"]] == ["j2-20261202-100000-bbbb", "j2-20261201-100000-aaaa"]
    assert body["totals"] == {"projects": 1, "projects_with_runs": 1, "runs": 2, "completed": 1, "attention": 1, "running": 0}
    assert len(body["top_issues"]) == 3 and body["top_issues"][0]["fingerprint"].startswith("run-crashed:")
    assert SECRET not in json.dumps(body) and "[redacted]" in json.dumps(body)


def test_the_run_route_reads_one_run_of_a_listed_team(client):
    body = client.get("/api/diagnostics/run", params={"dept": "web", "run": "j2-20261201-100000-aaaa"}).json()
    assert body["run_id"] == "j2-20261201-100000-aaaa" and body["project"] == "Web Studio" and body["read_only"] is True
    assert all("other_runs" in f for f in body["findings"])
    assert SECRET not in json.dumps(body)


@pytest.mark.parametrize("params", [{"dept": "secret-team", "run": "j2-20261205-100000-eeee"},       # a team the listing leaves out
                                    {"dept": "web", "run": "j2-20261205-100000-eeee"},               # another team's run
                                    {"dept": "web", "run": "j2-29990101-000000-ffff"}])
def test_the_run_route_refuses_what_the_listing_does_not_show(client, params):
    assert client.get("/api/diagnostics/run", params=params).status_code == 404


@pytest.mark.parametrize("params", [{"dept": "web", "run": "../../x"}, {"dept": "../web", "run": "j2-1"}, {"dept": "web"}])
def test_the_run_route_validates_its_parameters(client, params):
    assert client.get("/api/diagnostics/run", params=params).status_code in (400, 422)


@pytest.mark.parametrize("method", ["post", "put", "patch", "delete"])
def test_the_routes_only_read(client, method):
    for path in ("/api/diagnostics/overview", "/api/diagnostics/run?dept=web&run=j2-20261201-100000-aaaa"):
        assert getattr(client, method)(path).status_code == 405


def test_a_run_folder_outside_the_data_dir_is_not_read(tmp_path):
    services = SimpleNamespace(settings=SimpleNamespace(data_dir=tmp_path / "data"))
    with pytest.raises(Exception):
        diagnostics._run_dir(services, "../outside/runs/j2-1")
