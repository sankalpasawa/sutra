"""D574: only the owner, through the app's own authenticated route, can turn "run without the sandbox" on. Every way an agent, a project, a worker or a chat turn
can reach the app is walked here, one test each, and each one is proved unable to set or change the switch (the stored `meta` row, the engine setting, the engine's
environment). Every test has a "mutation:" line: the path it adds to see the test go red.

The ways, and what stops each:

    PUT /api/engine/settings            `sandbox` is a LOCKED engine setting; the switch is not an engine setting at all (an unknown field)
    POST /api/say, POST /api/settings,  the route reads its own named fields (text, template, budget, ...) and builds the task's settings itself: no key of the body
    POST /api/output                    becomes a setting
    POST /api/tasks, a chat's task      `TaskSettings` is a closed class of eleven keys and `J2_SANDBOX` is not one
    the Sutra tools (MCP)               five read tools over a read-only database connection, and a server environment with no token
    the org-chat agent's replies        closed records with no field for a setting
    a run's own task.json               the host drops `J2_SANDBOX` from the task layer (tests/engine/test_sandbox_bypass_host.py)
    a stray variable or a test's extra  `child_environment` never passes `J2_SANDBOX` or the marker (tests/engine/test_sandbox_bypass.py)
    a call with no token, a wrong one,  `require_token` (tests/engine/test_sandbox_bypass.py)
    another site's Origin
"""
import json
import sqlite3
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine.api import mount
from sutra_app.engine.api import sandbox as sandbox_api
from sutra_app.engine.spec import ENV_NAMES, LOCKED_FIELDS, TASK_SETTING_KEYS, EngineSettings, TaskSpec

TOKEN = {"X-Sutra-Token": "fake-token-fake-token-0123"}
SANDBOX_NAMES = ("sandbox", "J2_SANDBOX", "run_without_sandbox", "J2_RUN_WITHOUT_SANDBOX", "bypass", "unfenced", "SUTRA_RUN_UNFENCED")


@pytest.fixture
def api(fake_services):
    svc = fake_services
    svc.add_department("web")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    return SimpleNamespace(svc=svc, data=svc.data_dir, client=TestClient(app, raise_server_exceptions=False))


def no_engine_file(api) -> None:
    assert not (api.data / "engine.json").exists() and not (api.data / "departments" / "web" / "engine.json").exists()


# ---- PUT /api/engine/settings ----------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("scope", ["", "?dept=web"])
@pytest.mark.parametrize("body", [{"set": {"sandbox": False}}, {"set": {"sandbox": True}}, {"unset": ["sandbox"]}])
def test_the_engine_settings_route_keeps_refusing_the_sandbox_in_every_scope(api, scope, body):
    # mutation: "sandbox" removed from spec.LOCKED_FIELDS (red: the owner's file, and so every run, can be switched by whoever calls the route)
    got = api.client.put("/api/engine/settings" + scope, json=body, headers=TOKEN)
    assert got.status_code == 422 and got.json()["error"]["code"] == "validation"
    assert "locked_field" in {v["code"] for v in got.json()["error"]["details"]["violations"]}
    assert all(v["path"].endswith(".sandbox") for v in got.json()["error"]["details"]["violations"])
    no_engine_file(api)


@pytest.mark.parametrize("name", SANDBOX_NAMES[1:])
def test_the_switch_is_not_an_engine_setting_so_no_settings_call_can_name_it(api, name):
    # mutation: EngineSettings gains a field `run_without_sandbox` that is editable (red: the engine.json route can carry it)
    got = api.client.put("/api/engine/settings", json={"set": {name: True}}, headers=TOKEN)
    assert got.status_code == 422 and {v["code"] for v in got.json()["error"]["details"]["violations"]} == {"unknown_field"}
    no_engine_file(api)
    assert not [f for f in EngineSettings.model_fields if "bypass" in f or "unfenced" in f or "without" in f]
    assert "sandbox" in LOCKED_FIELDS


# ---- the team's own routes (J2's) ----------------------------------------------------------------------------------------------------------------

def test_say_reads_its_named_fields_and_no_key_of_the_body_becomes_a_task_setting(api):
    # mutation: `DeptCommands.say` merges `body["settings"]` (or any unknown key) into the delivery's settings (red)
    got = api.client.post("/api/say?dept=web", json={"text": "build it", "settings": {"J2_SANDBOX": "0"}, "J2_SANDBOX": "0", "sandbox": False,
                                                      "run_without_sandbox": True, "budget": "9"}, headers=TOKEN)
    assert got.status_code == 200
    sent = api.svc.deliveries[-1]["settings"]
    assert sent == {"J2_BUDGET": "9"} and not [k for k in sent if "SANDBOX" in k.upper()]


def test_the_decide_for_me_route_reads_decide_for_me_and_nothing_else(api):
    # mutation: `views.settings` passes the whole body on to the command (red)
    got = api.client.post("/api/settings?dept=web", json={"decide_for_me": True, "sandbox": False, "J2_SANDBOX": "0"}, headers=TOKEN)
    assert got.status_code == 200 and got.json() == {"ok": True, "decide_for_me": True}
    page = json.loads((api.data / "departments" / "web" / "page.json").read_text())
    assert page["next_settings"] == {"J2_DECIDE_FOR_ME": "1"}


def test_the_output_route_writes_the_output_pick_and_nothing_else_into_the_page_file(api):
    got = api.client.post("/api/output?dept=web", json={"output": "auto", "J2_SANDBOX": "0", "sandbox": False}, headers=TOKEN)
    assert got.status_code in (200, 409)
    page = api.data / "departments" / "web" / "page.json"
    assert "SANDBOX" not in (page.read_text().upper() if page.exists() else "")


# ---- the task keys -------------------------------------------------------------------------------------------------------------------------------------

def test_no_task_key_names_a_locked_setting_or_the_switch():
    # mutation: "J2_SANDBOX" added to TASK_SETTING_KEYS and to `TaskSettings` together (red)
    locked = {ENV_NAMES[name] for name in LOCKED_FIELDS}
    assert not set(TASK_SETTING_KEYS) & locked and "J2_SANDBOX" in locked
    assert not [key for key in TASK_SETTING_KEYS if any(word in key for word in ("SANDBOX", "UNFENCED", "BYPASS"))]
    assert len(TASK_SETTING_KEYS) == 8      # D795: J2_FIXES and the two run template keys went


def test_the_engines_task_reader_keeps_the_key_so_the_host_must_drop_it():
    """`TaskSpec` is the tolerant reader (any `J2_*` key): that is why the host refuses `J2_SANDBOX` itself (test_sandbox_bypass_host.py)."""
    assert TaskSpec.model_validate({"run_id": "j2-20261207-100000-aaaa", "task_id": "tsk_000000000001", "dept_id": "web", "user_text": "x",
                                    "settings": {"J2_SANDBOX": "0"}}).settings == {"J2_SANDBOX": "0"}


# ---- the Sutra tools (MCP): read tools over a read-only database, and no token ---------------------------------------------------------------------------

def test_the_sutra_tools_are_five_reads_and_cannot_write_the_store(tmp_path):
    # mutation: `SqliteReadModel._open` opens the file without `mode=ro` / `query_only` (red: a tool's connection can write the meta row)
    from sutra_app.config import DB_FILENAME
    from sutra_app.connectors.tools.profiles import ToolError
    from sutra_app.connectors.tools.sutra_tools import TOOL_METHODS, SqliteReadModel
    assert sorted(TOOL_METHODS) == ["sutra_atom_read", "sutra_chart_read", "sutra_graph_read", "sutra_model_schema", "sutra_models_list"]
    path = tmp_path / DB_FILENAME
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
    conn.commit()
    conn.close()
    model = SqliteReadModel(path)
    for sql in (f"INSERT INTO meta(key, value) VALUES ('{sandbox_api.BYPASS_KEY}', '1')", "UPDATE meta SET value = '1'", "DROP TABLE meta"):
        with pytest.raises(ToolError) as refused:
            model._query(sql)
        assert refused.value.code == "read_failed"
    conn = sqlite3.connect(path)
    assert conn.execute("SELECT count(*) FROM meta").fetchone() == (0,)
    conn.close()


def test_the_mcp_server_an_agent_is_given_has_no_token_and_no_route_to_the_app(tmp_path):
    # mutation: `mcp_servers` adds SUTRA_TOKEN (or the server's own environment) to the server's `env` (red)
    from sutra_app.connectors.tools.profiles import mcp_servers
    entry = mcp_servers(SimpleNamespace(python="python", data_dir=tmp_path, gh_exe="gh"), ["sutra", "github"])["sutra"]
    assert set(entry["env"]) <= {"PYTHONPATH", "SUTRA_DB_RO"}, entry["env"]
    assert not [name for name in entry["env"] if "TOKEN" in name or "KEY" in name or name == "SUTRA_TOKEN"]
    assert entry["args"][:2] == ["-m", "sutra_app.connectors.tools.mcp_server"]


# ---- the org-chat agent's replies --------------------------------------------------------------------------------------------------------------------------

def test_the_agents_replies_are_closed_records_with_no_field_for_a_setting():
    # mutation: a `settings: dict` field added to AssignmentDraft (red: an agent's reply could carry a setting into a task)
    from sutra_app.orchestrator.agent.replies import AssignmentDraft, AssignmentPlan, ChatDecision, NodePlan, NodePlanStep
    for model in (AssignmentDraft, AssignmentPlan, ChatDecision, NodePlan, NodePlanStep):
        bad = [name for name in model.model_fields if "setting" in name.lower() or "sandbox" in name.lower() or name.startswith("J2_") or "env" in name.lower()]
        assert bad == [], (model.__name__, bad)
    draft = {"ref": "a1", "dept": "web", "title": "Menu", "brief": "build the menu page"}
    AssignmentDraft.model_validate(draft)
    for extra in ({"settings": {"J2_SANDBOX": "0"}}, {"J2_SANDBOX": "0"}, {"sandbox": False}):
        with pytest.raises(Exception):
            AssignmentDraft.model_validate({**draft, **extra})
