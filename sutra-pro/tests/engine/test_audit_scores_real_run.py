"""The scores route over a run the ENGINE wrote (D569): the contract between what J2 writes and what `/api/audit-scores` reads.

`tests/fixtures/audit_scores/mock-run` is a trimmed copy of one run of the engine in mock mode; this test makes a fresh one every time, with the
vendored engine in this process, so a change in the way the engine writes realization.json, workflows.json, audits.json or artifacts.json that the
reader no longer understands turns it red. Mock mode: no model is called. The mock judge marks every workflow 0.95 and the mock Audit passes every item."""
import json
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_engine_host import BREW_LAB, QUIET, CountingPort, Running, j2   # noqa: F401  (the fixture and helpers of the host tests)

from sutra_app.engine import audit_scores
from sutra_app.engine.api import mount


def test_the_reader_understands_a_run_the_engine_just_wrote(j2, make_run_dir, fake_services):
    run_dir = make_run_dir(user_text=BREW_LAB, settings={**QUIET, "J2_REALIZATION": "1"})     # realization: the judge marks each planned workflow

    def make(*, sink, mock, task, paths):
        return CountingPort(usage_sink=sink)
    assert Running(run_dir, "--mock", make_port=make).wait() == 0

    written = {name: json.loads((run_dir / name).read_text(encoding="utf-8")) for name in ("realization.json", "workflows.json", "audits.json")}
    assert written["realization.json"]["plan_confidence"] == 0.95 and len(written["workflows.json"]) == 8, "the run is what the test below says it is"

    svc = fake_services
    svc.add_department("web")
    # the run the host just wrote, as the orchestrator's run list would name it (conftest.py is not importable by name: the suite has several)
    svc.runs.append(SimpleNamespace(run_id=run_dir.name, task_id="tsk_000000000000", dept_id="web", dir=f"departments/web/runs/{run_dir.name}", status="done"))
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    body = TestClient(app, raise_server_exceptions=False).get(f"/api/audit-scores?dept=web&run={run_dir.name}").json()

    assert audit_scores.AuditScores.model_validate(body).model_dump(mode="json") == body
    assert body["workflow"] == {"score": 0.95, "gate": 0.8, "passed": True}
    assert [(s["ref"], s["name"], s["score"], s["passed"]) for s in body["steps"]] == [
        (w["id"], w["name"], 0.95, True) for w in written["workflows.json"]], "every workflow the run registered, each with the mark the judge gave its name"
    covered = {w["id"]: w["covers"] for w in written["workflows.json"]}
    assert {s["ref"]: [i["item"] for i in s["items"]] for s in body["steps"]} == covered, "a workflow's items are the ones it covers, which Audit judged"
    assert all(i == {"item": i["item"], "verdict": "PASS", "passed": True} for s in body["steps"] for i in s["items"])
    named = json.loads((run_dir / "deliverables.json").read_text(encoding="utf-8"))["deliverables"][0]      # D840: the run's folder
    assert body["files"] and all(f["path"].replace("\\", "/").startswith(named + "/") for f in body["files"]), body["files"]
    first = body["files"][0]["path"].replace("\\", "/")      # D840: a file of the run's folder (there is no site/index.html)
    made_by = next(r["workflows"] for r in json.loads((run_dir / "artifacts.json").read_text(encoding="utf-8"))["rows"] if r["file"] == first)
    assert made_by and body["files"][0]["items"] == sorted({i for ref in made_by for i in covered[ref]}), "a file's items are those of the workflows artifacts.json says wrote it"
