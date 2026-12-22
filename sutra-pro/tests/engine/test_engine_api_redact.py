"""A planted secret never leaves in any body (work package E4, ENG-11, engine design 7.2, D71): every text reply goes through
`services.redact`; PNG and DOCX are raw. The routes are walked in live and saved mode over a run that holds the secret in its
chat, its calls, its page, its documents and its settings."""
import json
import os
import shutil
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine import views
from sutra_app.engine.api import mount
from sutra_app.engine.spec import EngineSettings
from sutra_app.orchestrator.redact import Redactor

pytestmark = pytest.mark.writes_undeclared_keys      # D622: the run folders here are hand-made around a planted secret (a goal.json whose only key is `goal`), not the engine's writing

SECRET = "PLANTED-SECRET-VALUE-12345"
LIVE_SECRET = "fake-token-0123456789"      # in the live fixture's audit tool line
LIVE_FIXTURE = os.path.join(os.path.dirname(__file__), "..", "ui", "fixtures", "live", "agent_live.json")
TOKEN = {"X-Sutra-Token": "fake-token-fake-token-0123"}
GET_PATHS = ["/api/state", "/api/runs", "/api/call?id=1", "/api/preview?atom=a", "/api/docs", "/api/map", "/api/plan",      # D785 (F1): no template library routes
             "/api/artifacts", "/api/agent?who=identity", "/api/artifacts/tree", "/api/artifact?name=prd.md",
             "/api/artifact?name=site/v1.html", "/api/story", "/api/board", "/api/audits", "/api/refs", "/file/prd.md", "/site/latest",
             "/site/v1", "/api/engine/settings", "/api/runlist", "/api/changes", "/view?name=site/v1.html"]


@pytest.fixture
def api(fake_services):
    svc = fake_services
    svc.secrets = [SECRET, LIVE_SECRET]
    chat = [{"id": 1, "who": "user", "text": f"my key is {SECRET}"}]
    ref = svc.add_run("web", files={
        "chat.jsonl": json.dumps({"meta": True, "run": "x", "output": "prd"}) + "\n" + json.dumps(chat[0]) + "\n",
        "calls.jsonl": json.dumps({"id": 1, "fn": "identity", "reply": f"saw {SECRET}", "prompt": SECRET, "system": "s", "raw": SECRET}) + "\n",
        "summary.json": {"output_type": "prd", "brief": f"brief {SECRET}"}, "goal.json": {"goal": f"goal {SECRET}"},
        "documents.json": {"prd": {"workflows": []}},      # D591, D785: a run made before D472 opens as its files (served by /api/artifact)
        "site/v1.html": f"<p>{SECRET}</p>", "prd.md": f"# {SECRET}", "prd.docx": b"PK\x03" + SECRET.encode(),
        "site/shots/v1.png": b"\x89PNG" + SECRET.encode()})
    folder = svc.data_dir / ref.dir
    snap = views.idle_snapshot(EngineSettings(), views.MemoryPaths(str(folder / "l"), str(folder / "p")), ref.run_id)
    (folder / "snapshot.json").write_text(json.dumps({**snap, "status": "waiting", "saved": None, "chat": chat, "outcome": SECRET}))
    shutil.copy(LIVE_FIXTURE, folder / "agent_live.json")      # D453: the agents at work now (FR-11)
    (folder / "live.json").write_text(json.dumps({**views.EMPTY_LIVE, "pid": os.getpid(), "sites": 1, "output": "website", "doc": False}))
    (svc.data_dir / "departments" / "web" / "engine.json").write_text(json.dumps({"test_email": SECRET, "budget": 7}))
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    return SimpleNamespace(svc=svc, ref=ref, client=TestClient(app, raise_server_exceptions=False))


def test_no_text_reply_of_any_route_contains_the_planted_secret(api):
    redacted = 0
    for path in GET_PATHS:
        for query in ("dept=web", f"dept=web&run={api.ref.run_id}"):
            got = api.client.get(path + ("&" if "?" in path else "?") + query)
            assert got.status_code in (200, 404), (path, query)
            assert SECRET.encode() not in got.content, (path, query)
            assert SECRET not in "".join(got.headers.values()), (path, query)
            redacted += b"[redacted]" in got.content
    assert redacted >= 10, "the secret must really have been in the data the routes read"


def test_the_routes_that_show_the_chat_the_call_and_the_page_redact_them(api):
    assert "[redacted]" in api.client.get("/api/state?dept=web").json()["chat"][0]["text"]
    assert "[redacted]" in api.client.get(f"/api/call?dept=web&id=1&run={api.ref.run_id}").json()["reply"]
    assert api.client.get("/view?dept=web&name=site/v1.html").text == "<p>[redacted]</p>"      # D785: the old page is a file of the run
    assert api.client.get(f"/api/artifact?dept=web&name=prd.md&run={api.ref.run_id}").text == "# [redacted]"
    assert api.client.get("/api/engine/settings?dept=web").json()["department"]["test_email"] == "[redacted]"


def test_png_and_docx_are_sent_raw_and_unchanged(api):
    run = f"dept=web&run={api.ref.run_id}"
    assert api.client.get(f"/api/artifact?name=site/shots/v1.png&{run}").content == b"\x89PNG" + SECRET.encode()      # D785: no /shot/
    assert api.client.get(f"/api/artifact?name=prd.docx&{run}").content == b"PK\x03" + SECRET.encode()


def test_refusals_and_write_answers_are_redacted_too(api):
    api.svc.secrets = ["empty", "dept_required", "not_found", "bad json"]
    for got, word in ((api.client.post("/api/say?dept=web", json={}, headers=TOKEN), "empty"), (api.client.get("/api/state"), "dept_required"),
                      (api.client.get("/api/state?dept=zz"), "not_found")):
        assert word not in got.text and "[redacted]" in got.text


def test_the_orchestrators_redactor_hides_environment_secrets_in_every_reply(api):
    api.svc.redact = Redactor(environ={"MY_API_KEY": "sk-live-abcdef123456", "HOME": "/Users/x"})
    run = api.ref
    (api.svc.data_dir / run.dir / "site" / "v1.html").write_text("<p>sk-live-abcdef123456 at /Users/x</p>")
    got = api.client.get("/view?dept=web&name=site/v1.html")      # D785: the old page is a file of the run
    assert got.text == "<p>[redacted] at /Users/x</p>"
    (api.svc.data_dir / "departments" / "web" / "engine.json").write_text(json.dumps({"test_slack_target": "sk-live-abcdef123456"}))
    assert "sk-live" not in api.client.get("/api/engine/settings?dept=web").text


def test_a_live_state_carries_the_live_agents_and_a_saved_one_does_not(api):
    """D453 (FR-2, FR-5b, FR-7): the page's one poll carries agent_live.json, redacted; the chat is still only what chat.jsonl holds."""
    got = api.client.get("/api/state?dept=web")
    body = got.json()
    assert set(body["live"]) == {"identity", "adaptation", "W-2", "audit", "agent"}
    assert {k: body["live"]["W-2"][k] for k in ("tool", "since", "step")} == {"tool": "Reading src/a.py", "since": 1793786400.0, "step": 6}
    assert LIVE_SECRET not in got.text and body["live"]["audit"]["tool"] == "Reading .env ([redacted])"
    assert len(body["chat"]) == 1 and not any("text" in e for e in body["live"].values())      # R1-3: the page never shows an agent's text
    assert "live" not in api.client.get(f"/api/state?dept=web&run={api.ref.run_id}").json()
