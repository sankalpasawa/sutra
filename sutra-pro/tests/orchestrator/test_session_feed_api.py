"""`GET /api/chats/{sid}/transcript` (S-BE2, D544): the route of the session feed, for a Claude chat and for an engine agent's chat.

Two apps: a small one over the task environment of `test_tasks` (a live run with step and function sessions, the engine source), and the whole app of `create_app`
(the route is mounted last in `main.ROUTERS`, a Claude chat is read from a temporary `CLAUDE_CONFIG_DIR`, and the launch token is a secret only the app knows).
Every exact URL is written out; nothing here starts a run or a model call.
"""
import json
import os
import shutil

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from orchestrator.test_session_feed_engine import ENV_SECRET, FIXTURES, GOLDEN, Rig, utc  # noqa: F401  (utc is a fixture)
from orchestrator.test_tasks import tenv  # noqa: F401  (tenv is a fixture)

from sutra_app import main
from sutra_app.config import Settings
from sutra_app.main import create_app
from sutra_app.orchestrator import session_feed
from sutra_app.orchestrator.api import session_feed as session_feed_api
from sutra_app.orchestrator.api.deps import install_error_handlers, redacted_response_class
from sutra_app.orchestrator.redact import Redactor
from sutra_app.orchestrator.services import Services
from sutra_app.orchestrator.session_feed import page_of_claude
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
from sutra_app.orchestrator.testing.scripted import ScriptedConnector

CLAUDE_FIXTURE = FIXTURES / "chat-claude.jsonl"
CLAUDE_UUID = "u-0001"
BASE = "http://127.0.0.1:8780"
LAUNCH_TOKEN = "launch-token-0123456789abcdef"


def error_of(response, status, code):
    assert response.status_code == status, response.text
    body = response.json()
    assert set(body) == {"error"} and body["error"]["code"] == code and set(body["error"]) == {"code", "message", "details"}
    return body["error"]


@pytest.fixture
def claude_home(tmp_path, monkeypatch):
    """The folder `CLAUDE_CONFIG_DIR` names: the route reads Claude's files only from its `projects/`."""
    home = tmp_path / "claude-home"
    (home / "projects" / "-work-x").mkdir(parents=True)
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(home))
    return home / "projects" / "-work-x"


@pytest.fixture
def env(tenv, claude_home):  # noqa: F811
    """The small app (engine and Claude sessions of one world) and its rig; `redact` knows `ENV_SECRET`, as the real one knows the environment's secrets."""
    rig = Rig(tenv, Redactor(environ={"FIXTURE_API_TOKEN": ENV_SECRET}).scrub)
    app = FastAPI()
    services = Services(settings=tenv.settings, version="test", db=tenv.db, redact=Redactor(None, environ={"FIXTURE_API_TOKEN": ENV_SECRET}))
    services.chats, services.tasks = tenv.chats, tenv.service
    app.state.services = services
    install_error_handlers(app, redacted_response_class(services.redact))
    app.include_router(session_feed_api.build_router())
    rig.client = TestClient(app, base_url=BASE, raise_server_exceptions=False)
    rig.chat = tenv.one("SELECT chat_session_id FROM graph_nodes WHERE id = 'web'")             # the team's own chat: not an agent's
    rig.claude_dir = claude_home
    return rig


def url(sid: str, query: str = "") -> str:
    return f"/api/chats/{sid}/transcript" + (f"?{query}" if query else "")


# ---- the refusals -----------------------------------------------------------------------------------------------------------------------

def test_unknown_session_is_404_not_found(env):
    error = error_of(env.client.get(url("cs_000000000fff")), 404, "not_found")
    assert error["message"] == "that chat was not found"
    error_of(env.client.get(url("cs_000000000fff", "format=jsonl")), 404, "not_found")
    error_of(env.client.get(url("cs_000000000fff", "after=0")), 404, "not_found")


def test_a_session_without_a_turn_is_200_source_none_with_a_reason(env):
    page = env.client.get(url(env.chat))
    assert page.status_code == 200 and page.headers["content-type"].startswith("application/json")
    body = page.json()
    assert (body["session_id"], body["source"], body["reason"], body["events"], body["provider_session_id"], body["live"]) == (env.chat, "none", "no_turn_yet", [], None, False)
    assert set(body) == {"session_id", "source", "reason", "agent", "live", "provider_session_id", "resume", "events", "next_after", "prev_before", "size", "reset", "skipped", "meta",
                         "live_call", "truncated", "run_live", "messages"}
    other = env.client.get(url(env.w3)).json()                                   # an agent that has made no call: a page too
    assert (other["source"], other["reason"], other["events"]) == ("none", "no_calls", [])


def test_both_cursors_is_422_validation(env):
    for sid in (env.w3, env.chat):
        error = error_of(env.client.get(url(sid, "after=1&before=2")), 422, "validation")
        assert "not both" in json.dumps(error["details"])
    error_of(env.client.get(url("cs_000000000fff", "after=1&before=2")), 422, "validation")     # the query is refused before the session is looked up


@pytest.mark.parametrize("query", ["after=-1", "before=-1", "after=x", "limit=0", "limit=201", "q=" + "x" * 201, "format=xml"])
def test_a_bad_query_is_422_validation(env, query):
    error_of(env.client.get(url(env.w3, query)), 422, "validation")
    error_of(env.client.get(url(env.chat, query)), 422, "validation")


def test_a_bad_session_id_is_refused_and_no_write_method_exists(env):
    error_of(env.client.get("/api/chats/" + "a" * 121 + "/transcript"), 422, "validation")
    assert env.client.post(url(env.w3)).status_code == 405                      # a read: no write method exists


# ---- the engine source and the Claude source, through the route ----------------------------------------------------------------------

def test_an_engine_chat_is_served_from_its_calls_and_pages_by_byte_offset(env):
    shutil.copy(FIXTURES / "calls-engine.jsonl", env.calls)
    shutil.copy(FIXTURES / "agent_live.json", env.run_dir / "agent_live.json")
    first = env.client.get(url(env.w3, "limit=1")).json()
    assert (first["source"], first["live"], [e["raw"]["id"] for e in first["events"]], first["live_call"]["call"]) == ("engine", True, [6], 7)
    older = env.client.get(url(env.w3, f"before={first['prev_before']}&limit=5")).json()
    assert [e["raw"]["id"] for e in older["events"]] == [3] and older["next_after"] == first["prev_before"] and older["meta"] is None
    newer = env.client.get(url(env.w3, f"after={first['next_after']}")).json()
    assert newer["events"] == [] and newer["next_after"] == first["next_after"]
    found = env.client.get(url(env.w3, "q=opening")).json()
    assert [e["raw"]["id"] for e in found["events"]] == [6]


def test_a_claude_chat_is_served_from_its_file_and_the_route_is_the_library_page(env):
    env.t.chats.set_provider(env.chat, "claude", "sonnet", CLAUDE_UUID, work_folder="/work/x")
    shutil.copy(CLAUDE_FIXTURE, env.claude_dir / f"{CLAUDE_UUID}.jsonl")
    wire = env.client.get(url(env.chat, "limit=200")).json()
    library = page_of_claude(env.t.db, env.chat, projects_dir=env.claude_dir.parent, scrub=env.scrub, limit=200)
    assert wire["source"] == "claude" and wire == json.loads(json.dumps(library)) and wire["resume"] == {"cwd": "/work/x", "session_id": CLAUDE_UUID}
    assert wire["live"] is False and ENV_SECRET not in json.dumps(wire)
    start = env.client.get(url(env.chat, "before=0")).json()
    assert start["events"] == [] and start["prev_before"] is None


def test_golden_claude_page_and_engine_page_match_the_checked_in_json(env, utc):  # noqa: F811
    shutil.copy(FIXTURES / "calls-engine.jsonl", env.calls)
    env.stamp()
    shutil.copy(FIXTURES / "agent_live.json", env.run_dir / "agent_live.json")
    wire = json.dumps(env.client.get(url(env.w3, "limit=200")).json(), indent=2, ensure_ascii=False) + "\n"
    if os.environ.get("UPDATE_GOLDEN") == "1":
        GOLDEN.parent.mkdir(parents=True, exist_ok=True)
        GOLDEN.write_text(wire, encoding="utf-8")
    assert GOLDEN.read_text(encoding="utf-8") == wire
    page = json.loads(wire)
    assert [e["raw"]["id"] for e in page["events"]] == [3, 6] and page["events"][0]["cut"] is True and page["live_call"]["tool"] == "Read"
    assert ENV_SECRET not in wire and page["events"][0]["raw"]["tools"]["calls"][1]["name"] == "Bash"
    env.t.chats.set_provider(env.chat, "claude", "sonnet", CLAUDE_UUID, work_folder="/work/x")
    shutil.copy(CLAUDE_FIXTURE, env.claude_dir / f"{CLAUDE_UUID}.jsonl")
    claude = env.client.get(url(env.chat, "limit=200")).json()                  # the Claude page has the shape of the Claude golden: same keys, in the same order
    golden_claude = json.loads((GOLDEN.parent / "page-claude.json").read_text(encoding="utf-8"))
    assert list(claude) == list(page) == list(golden_claude)


# ---- the download -----------------------------------------------------------------------------------------------------------------------

def test_jsonl_download_is_one_redacted_record_per_line_and_flags_truncation(env, monkeypatch):
    env.t.chats.set_provider(env.chat, "claude", "sonnet", CLAUDE_UUID, work_folder="/work/x")
    shutil.copy(CLAUDE_FIXTURE, env.claude_dir / f"{CLAUDE_UUID}.jsonl")
    shutil.copy(FIXTURES / "calls-engine.jsonl", env.calls)
    for sid, ids in ((env.chat, None), (env.identity, [1, 4])):
        response = env.client.get(url(sid, "format=jsonl"))
        assert response.status_code == 200 and response.headers["content-type"].startswith("application/x-ndjson")
        assert response.headers["content-disposition"] == "attachment; filename=session.jsonl" and "x-truncated" not in response.headers
        rows = [json.loads(line) for line in response.text.splitlines()]
        assert rows and ENV_SECRET not in response.text and "api-request-blob" not in response.text
        if ids:
            assert [r["id"] for r in rows] == ids and all(r["fn"] == "identity" for r in rows)
    for sid, cap in ((env.chat, 3000), (env.identity, 500)):
        monkeypatch.setattr(session_feed, "JSONL_BYTES", cap)
        cut = env.client.get(url(sid, "format=jsonl"))
        assert cut.headers["x-truncated"] == "1" and 0 < len(cut.content) <= cap
    env.write(b"")
    nothing = env.client.get(url(env.w4, "format=jsonl"))                         # an agent with no calls: an empty file, 200
    assert (nothing.status_code, nothing.content) == (200, b"")


# ---- the whole app ---------------------------------------------------------------------------------------------------------------------

def test_the_response_never_contains_an_env_secret(tmp_path, claude_home):
    assert main.ROUTERS[-1] is session_feed_api                                    # mounted last: the byte-pinned document of `chat` and `chat_v2` is not touched
    settings = Settings.load({}, data_dir=tmp_path / "data", token=LAUNCH_TOKEN, env_file=tmp_path / "none.env", engine="fake", offline=True, watch_ms=20)
    app = create_app(settings, connector=ScriptedConnector(), launcher=FakeLauncher())
    with TestClient(app, base_url=BASE, raise_server_exceptions=False) as client:
        sid = client.get("/api/chats").json()[0]["id"]
        assert client.get(url(sid)).json()["reason"] == "no_turn_yet"
        # the launch token is a secret only the app's redactor knows; it sits in the folder the chat ran in, a field no record scrub touches
        app.state.services.chats.set_provider(sid, "claude", "sonnet", CLAUDE_UUID, work_folder=f"/work/{LAUNCH_TOKEN}")
        record = {"type": "user", "timestamp": "2026-12-01T10:00:00.000Z", "message": {"role": "user", "content": f"hi {LAUNCH_TOKEN}"}}
        (claude_home / f"{CLAUDE_UUID}.jsonl").write_text(json.dumps(record) + "\n", encoding="utf-8")
        response = client.get(url(sid))
        body = response.json()
        assert response.status_code == 200 and body["source"] == "claude" and body["resume"]["cwd"] == "/work/[redacted]"
        assert body["events"][0]["raw"]["message"]["content"] == "hi [redacted]"
        assert LAUNCH_TOKEN not in response.text
        assert client.get(url(sid, "format=jsonl")).text.count(LAUNCH_TOKEN) == 0
