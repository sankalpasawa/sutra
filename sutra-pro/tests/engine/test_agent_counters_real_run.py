"""The counters route over runs the ENGINE wrote (D578): the contract between what J2 writes and what `/api/agent-counters` reads.

Each test makes a fresh run with the vendored engine in this process (mock mode: no model is called), reads it through the route, and compares every
count with what the engine ITSELF says about the same run in `report.json` (`metrics`: its own totals of the audits, the workflows, the Requester's
questions and the conflicts) and with the rows it wrote. A change in the way the engine writes goal.json, chat.jsonl, conflicts.json, workflows.json,
realization.json or audits.json that the reader no longer understands turns these red.

Run one: a website brief with the mock's forced Audit failure (`J2_FORCE_AUDIT_FAIL`): Audit sends item 1 back once and Adaptation registers a fix for it.
Run two: a vague brief with Decide for me on: Identity asks (and Decide for me answers) an `info` question and a `conflict` question, and rules on the conflict
after the answer."""
import json
from pathlib import Path
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_engine_host import BREW_LAB, QUIET, VAGUE, CountingPort, Running, j2   # noqa: F401  (the fixture and helpers of the host tests)

from sutra_app.engine import agent_counters
from sutra_app.engine.api import mount


def make_port(*, sink, mock, task, paths):
    return CountingPort(usage_sink=sink)


def written(run_dir: Path, name: str):
    text = (run_dir / name).read_text(encoding="utf-8")
    return [json.loads(x) for x in text.splitlines() if x.strip()] if name.endswith(".jsonl") else json.loads(text)


def read_through_the_route(fake_services, run_dir: Path) -> dict:
    svc = fake_services
    svc.add_department("web")
    svc.runs.append(SimpleNamespace(run_id=run_dir.name, task_id="tsk_000000000000", dept_id="web", dir=f"departments/web/runs/{run_dir.name}", status="done"))
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    got = TestClient(app, raise_server_exceptions=False).get(f"/api/agent-counters?dept=web&run={run_dir.name}")
    assert got.status_code == 200
    body = got.json()
    assert agent_counters.AgentCounters.model_validate(body).model_dump(mode="json") == body
    return body


def test_a_run_whose_audit_failed_once_and_got_a_fix(j2, make_run_dir, fake_services):
    run_dir = make_run_dir(user_text=BREW_LAB, settings={"J2_MEMORY": "0", "J2_REALIZATION": "1", "J2_FORCE_AUDIT_FAIL": "1"})
    assert Running(run_dir, "--mock", make_port=make_port).wait(60) == 0
    body = read_through_the_route(fake_services, run_dir)

    metrics = written(run_dir, "report.json")["metrics"]
    goal, workflows = written(run_dir, "goal.json"), written(run_dir, "workflows.json")
    assert body == {"identity": {"charter_items": 7, "questions": 0, "conflicts_decided": 0},
                    "adaptation": {"workflows_planned": 8, "fixes_proposed": 1, "assumptions": 0},
                    "audit": {"rounds": 2, "sent_back": 1}}, "the run is what the test below says it is"
    # the same numbers, from the engine's own totals of the same run
    assert body["identity"]["charter_items"] == len(goal["done_when"])
    assert body["identity"]["questions"] == metrics["requester_questions"]["total"] - metrics["requester_questions"]["by_kind"].get("wait", 0)
    assert body["identity"]["conflicts_decided"] == sum(c["resolved_by"] in ("identity", "identity_after_user") for c in metrics["conflicts"]["list"])
    assert body["adaptation"]["workflows_planned"] + body["adaptation"]["fixes_proposed"] == metrics["workflows"]["registered"] == len(workflows)
    assert body["audit"]["rounds"] == len(metrics["audits"])
    assert body["audit"]["sent_back"] == sum(a["fail"] for a in metrics["audits"]), "Audit's own count of the items it failed, round by round"
    fix = next(w for w in workflows if w["fixes"])
    assert (fix["fixes"], fix.get("fix_of")) == (["F-1"], "W-2"), "the one fix is the workflow that repairs the finding Audit raised (D840: a folder has no sections to take over, so fix_of names it)"


def test_a_run_where_identity_asked_the_owner_and_ruled_on_a_conflict(j2, make_run_dir, clean_env, fake_services):
    clean_env.setenv("J2_DECIDE_FOR_ME", "1")
    run_dir = make_run_dir(user_text=VAGUE[0], settings=QUIET)
    assert Running(run_dir, "--mock", make_port=make_port).wait(60) == 0
    body = read_through_the_route(fake_services, run_dir)

    metrics = written(run_dir, "report.json")["metrics"]
    kinds = metrics["requester_questions"]["by_kind"]
    # D841 review F2: the offline team's dispute is neutral and Identity rules it by the charter's standards, so the owner is asked once
    # (the brief's facts) and no conflict question is put to them
    assert kinds == {"info": 1}, "the run is what the test below says it is: one question, and a conflict Identity rules itself"
    assert body["identity"]["questions"] == metrics["requester_questions"]["total"] == 1
    asked = [m for m in written(run_dir, "chat.jsonl") if m.get("who") == "identity" and m.get("pause")]
    assert [m["pause"] for m in asked] == ["info"] and body["identity"]["questions"] == len(asked)
    rulings = {c["id"]: c["resolved_by"] for c in metrics["conflicts"]["list"]}
    # D840: the one path's offline run has the one conflict Identity rules on after the owner answers; the website run's second one (the
    # phone-layout dispute with Audit, settled by the agents) came from its page audit, which is gone
    assert rulings == {"C-1": "identity"}, "Identity ruled on the conflict by the charter (D841 review F2: no question to the owner)"
    assert body["identity"]["conflicts_decided"] == 1
    assert body["adaptation"]["workflows_planned"] + body["adaptation"]["fixes_proposed"] == metrics["workflows"]["registered"]
    assert body["audit"]["sent_back"] == sum(a["fail"] for a in metrics["audits"])
