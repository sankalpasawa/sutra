"""D574: the owner's switch "run without the sandbox" on Windows, off by default: the stored setting, its one route, the effective-bypass rule, and what the
engine's environment gets.

Windows is made by patching `winsandbox.is_windows`; srt-win's answer by patching the probe's one process call (as tests/engine/test_sandbox_api.py does). Nothing
here starts an engine process, elevates or runs a model: the launcher's one start call is stood in for by a recorder.
"""
import asyncio
import json
import sqlite3

import pytest
from fastapi.testclient import TestClient

from sutra_app.config import DB_FILENAME, Settings
from sutra_app.engine import llm, winsandbox
from sutra_app.engine.api import sandbox as sandbox_api
from sutra_app.main import create_app
from sutra_app.orchestrator.models import RunSpec
from sutra_app.orchestrator.runs import ProcessLauncher
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
from sutra_app.orchestrator.testing.scripted import ScriptedConnector

BASE = "http://127.0.0.1:8780"
TOKEN = "bypass-token-0123456789abcdef"
HEADERS = {"X-Sutra-Token": TOKEN}
ON = {"on": True, "confirm": True}
OFF = {"on": False}
PUT = "/api/engine/sandbox/bypass"
STATES = (winsandbox.READY, winsandbox.NEEDS_SETUP, winsandbox.BROKEN, "off")


def make_app(tmp_path, launcher=None):
    env_file = tmp_path / "x.env"
    env_file.write_text("")
    settings = Settings.load({}, data_dir=tmp_path / "data", token=TOKEN, env_file=env_file, engine="fake", watch_ms=20, offline=False)
    return create_app(settings, connector=ScriptedConnector(), launcher=launcher if launcher is not None else FakeLauncher(lambda spec: []))


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for name in ("J2_SANDBOX", "J2_SANDBOX_CMD", "SUTRA_ELECTRON_NODE", "SUTRA_OFFLINE", "SUTRA_MOCK", "STUDIO_MOCK", winsandbox.UNFENCED_ENV):
        monkeypatch.delenv(name, raising=False)
    winsandbox.reset_cache()
    monkeypatch.setattr(winsandbox, "SETUP", winsandbox.Setup(lambda *a: pytest.fail("a setup was started")))
    yield
    winsandbox.reset_cache()


@pytest.fixture
def windows(monkeypatch):
    """Windows, the bundle fine; `says(state, reason, possible)` is what srt-win answers."""
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([r"C:\Sutra Pro\Sutra Pro.exe", r"C:\srt\srt.mjs"], None, "bundled srt 0.0.83, node 24.22.1"))

    def says(state, reason="the sandbox user is not set up on this PC", possible=True):
        monkeypatch.setattr(winsandbox, "_probe", lambda exe, runner: winsandbox.Probe(state, reason, possible, {}))
        winsandbox.reset_cache()
    return says


def stored(tmp_path) -> str | None:
    """The `meta` row of the switch, read straight from the database file (the app may be closed)."""
    conn = sqlite3.connect(tmp_path / "data" / DB_FILENAME)
    try:
        row = conn.execute("SELECT value FROM meta WHERE key = ?", (sandbox_api.BYPASS_KEY,)).fetchone()
    finally:
        conn.close()
    return None if row is None else row[0]


def refused(response, status, code):
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code, response.text
    return response.json()["error"]


# ---- the rule: setting AND Windows AND the sandbox on and not ready ------------------------------------------------------------------------------------

@pytest.mark.parametrize("windows_", [True, False])
@pytest.mark.parametrize("state", STATES)
@pytest.mark.parametrize("setting", [True, False])
def test_the_effective_bypass_over_the_whole_truth_table(windows_, state, setting):
    # mutation: `sandbox_bypass` drops `and bypass_possible(...)`, or BYPASS_STATES gains "ready" (red: a ready sandbox is bypassed)
    want = setting and windows_ and state in (winsandbox.NEEDS_SETUP, winsandbox.BROKEN)
    assert llm.sandbox_bypass(setting, state, windows=windows_) is want
    assert llm.bypass_possible(state, windows=windows_) is (windows_ and state in (winsandbox.NEEDS_SETUP, winsandbox.BROKEN))


def test_off_by_default_and_the_rule_reads_the_platform_when_it_is_not_given(monkeypatch):
    assert llm.sandbox_bypass(False, winsandbox.NEEDS_SETUP, windows=True) is False
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    assert llm.sandbox_bypass(True, winsandbox.BROKEN) is True
    monkeypatch.setattr(winsandbox, "is_windows", lambda: False)
    assert llm.sandbox_bypass(True, winsandbox.BROKEN) is False


# ---- the route -------------------------------------------------------------------------------------------------------------------------------------------

def test_the_switch_is_off_by_default_and_a_read_says_whether_it_could_be_turned_on(tmp_path, windows):
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        assert client.get("/api/engine/sandbox").json()["bypass"] == {"available": True, "on": False}
    assert stored(tmp_path) is None


def test_turning_it_on_needs_the_token_and_the_confirm_and_is_kept_by_the_server(tmp_path, windows):
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        refused(client.put(PUT, json=ON), 401, "bad_token")                                          # no token
        refused(client.put(PUT, json=ON, headers={"X-Sutra-Token": "wrong-token-wrong-token"}), 401, "bad_token")
        refused(client.put(PUT, json=ON, headers={**HEADERS, "Origin": "http://evil.example"}), 403, "bad_origin")      # another site
        assert stored(tmp_path) is None
        for body in ({"on": True}, {"on": True, "confirm": False}):                                  # no explicit yes
            error = refused(client.put(PUT, json=body, headers=HEADERS), 422, "validation")
            assert error["details"]["violations"][0]["path"] == "confirm" and error["details"]["violations"][0]["code"] == "confirm_needed"
        assert stored(tmp_path) is None
        got = client.put(PUT, json=ON, headers=HEADERS)
        assert got.status_code == 200 and got.json()["bypass"] == {"available": True, "on": True}
        assert got.json()["state"] == "needs_setup"            # the sandbox itself is still not ready: the switch does not pretend otherwise
    assert stored(tmp_path) == "1"
    with TestClient(make_app(tmp_path), base_url=BASE) as client:      # a new server over the same data folder: the choice survived
        assert client.get("/api/engine/sandbox").json()["bypass"] == {"available": True, "on": True}


@pytest.mark.parametrize("state, reason, possible", [
    (winsandbox.NEEDS_SETUP, "the sandbox user is not set up on this PC", True),
    (winsandbox.NEEDS_SETUP, "the Secondary Logon service is disabled on this PC, and the sandbox needs it", False),      # a PC that does not allow the setup
    (winsandbox.BROKEN, "srt-win.exe did not answer within 15 seconds", False),
])
def test_it_can_be_turned_on_wherever_the_sandbox_cannot_be_made_ready(tmp_path, windows, state, reason, possible):
    windows(state, reason, possible)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        assert client.put(PUT, json=ON, headers=HEADERS).json()["bypass"] == {"available": True, "on": True}


def test_turning_it_off_needs_no_confirmation_and_one_call(tmp_path, windows):
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        client.put(PUT, json=ON, headers=HEADERS)
        refused(client.put(PUT, json=OFF), 401, "bad_token")                                          # still the owner's click: a token
        assert stored(tmp_path) == "1"
        got = client.put(PUT, json=OFF, headers=HEADERS)
        assert got.status_code == 200 and got.json()["bypass"] == {"available": True, "on": False}
        assert stored(tmp_path) is None
        assert client.put(PUT, json=OFF, headers=HEADERS).status_code == 200      # and again: nothing to remove


@pytest.mark.parametrize("body", [{"on": "yes", "confirm": True}, {"on": 1, "confirm": True}, {"confirm": True}, {}, {"on": True, "confirm": "true"},
                                  {"on": True, "confirm": True, "x": 1}, {"on": False, "sandbox": False}, {"on": True, "confirm": True, "J2_SANDBOX": "0"}])
def test_the_body_is_closed_and_exact(tmp_path, windows, body):
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        refused(client.put(PUT, json=body, headers=HEADERS), 422, "validation")
        assert client.put(PUT, content=b"[1]", headers=HEADERS).status_code == 422      # not an object
        assert client.put(PUT, content=b"nope", headers=HEADERS).status_code == 422
        assert client.get("/api/engine/sandbox").json()["bypass"]["on"] is False
    assert stored(tmp_path) is None


def test_it_is_refused_on_a_computer_that_is_not_windows(tmp_path):
    # mutation: `set_bypass` drops the `not winsandbox.is_windows()` refusal (red: a Mac can store the switch)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        error = refused(client.put(PUT, json=ON, headers=HEADERS), 409, "not_windows")
        assert error["message"] == "Running without the sandbox is only for Windows; on this computer the sandbox is used as it is."
        assert client.get("/api/engine/sandbox").json()["bypass"] == {"available": False, "on": False}
        assert client.put(PUT, json=OFF, headers=HEADERS).status_code == 200       # taking it away is always allowed
    assert stored(tmp_path) is None


def test_it_is_refused_while_the_sandbox_is_ready_and_while_it_is_already_off(tmp_path, windows):
    # mutation: `set_bypass` drops the `state.state == "ready"` refusal (red: a ready sandbox can be switched off)
    windows(winsandbox.READY, "the sandbox user is set up", False)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        error = refused(client.put(PUT, json=ON, headers=HEADERS), 409, "sandbox_ready")
        assert error["message"] == "The sandbox is ready on this PC, so it is always used. There is nothing to switch off."
        assert client.get("/api/engine/sandbox").json()["bypass"] == {"available": False, "on": False}
        windows(winsandbox.NEEDS_SETUP)
        (tmp_path / "data").mkdir(exist_ok=True)
        (tmp_path / "data" / "engine.json").write_text('{"sandbox": false}')            # off on purpose: nothing to switch
        error = refused(client.put(PUT, json=ON, headers=HEADERS), 409, "sandbox_off")
        assert error["message"].startswith("The sandbox is already off on this PC: ")
    assert stored(tmp_path) is None


# ---- a ready sandbox is always used: the stored switch is removed, and asks again when the sandbox breaks ------------------------------------------------

def test_a_ready_probe_clears_the_stored_switch_and_a_later_break_asks_again(tmp_path, windows):
    # mutation: `settle_bypass` returns the stored value without removing it on `ready` (red: the switch comes back when the sandbox breaks again)
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        client.put(PUT, json=ON, headers=HEADERS)
        assert stored(tmp_path) == "1"
        windows(winsandbox.READY, "the sandbox user is set up", False)
        body = client.get("/api/engine/sandbox").json()
        assert body["state"] == "ready" and body["bypass"] == {"available": False, "on": False}
        assert stored(tmp_path) is None                                                       # cleared, not merely hidden
        windows(winsandbox.BROKEN, "srt-win.exe did not answer within 15 seconds", False)
        body = client.get("/api/engine/sandbox?fresh=1").json()
        assert body["state"] == "broken" and body["bypass"] == {"available": True, "on": False}      # it asks again: no silent unfenced run


def test_a_run_start_that_sees_ready_clears_it_too_and_the_engine_gets_nothing(tmp_path, windows):
    windows(winsandbox.NEEDS_SETUP)
    launcher = ProcessLauncher(environ={"PATH": "/bin"})
    with TestClient(make_app(tmp_path, launcher), base_url=BASE) as client:
        client.put(PUT, json=ON, headers=HEADERS)
        windows(winsandbox.READY, "the sandbox user is set up", False)
        assert asyncio.run(launcher._unfenced(spec())) is False
        assert stored(tmp_path) is None


def test_a_switch_found_on_a_computer_that_is_not_windows_is_removed(tmp_path, windows, monkeypatch):
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        client.put(PUT, json=ON, headers=HEADERS)
        monkeypatch.setattr(winsandbox, "is_windows", lambda: False)            # the data folder was carried to a Mac
        assert client.get("/api/engine/sandbox").json()["bypass"] == {"available": False, "on": False}
        assert stored(tmp_path) is None


# ---- the engine's environment ----------------------------------------------------------------------------------------------------------------------------

def spec() -> RunSpec:
    return RunSpec.model_validate({"run_id": "j2-20261207-100000-aaaa", "task_id": "tsk_000000000001", "dept_id": "web", "dept_label": "Web", "user_text": "hi"})


def started_env(monkeypatch, launcher, tmp_path) -> dict:
    """The environment `ProcessLauncher.start` hands to the engine process (the spawn itself is a recorder)."""
    seen = {}

    async def spawn(*argv, env, **kw):
        seen.update(argv=list(argv), env=env)

        class Proc:
            pid = 4242
        return Proc()
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    run_dir = tmp_path / "run"
    run_dir.mkdir(exist_ok=True)
    asyncio.run(launcher.start(spec(), run_dir))
    return seen["env"]


def test_the_environment_has_j2_sandbox_0_and_the_marker_exactly_when_the_switch_is_in_force(tmp_path):
    # mutation: `environment` sets J2_SANDBOX whatever `unfenced` says, or only one of the two names (red)
    launcher = ProcessLauncher(environ={"PATH": "/bin", "J2_SANDBOX": "1", "SUTRA_RUN_UNFENCED": "1", "SUTRA_DATA_DIR": "/d"})
    env = launcher.environment(spec(), unfenced=True)
    assert (env["J2_SANDBOX"], env["SUTRA_RUN_UNFENCED"]) == ("0", "1")
    for plain in (launcher.environment(spec()), launcher.environment(spec(), unfenced=False)):
        assert "J2_SANDBOX" not in plain and "SUTRA_RUN_UNFENCED" not in plain, "a stray value of the server's own environment is not passed on"
        assert plain["SUTRA_DATA_DIR"] == "/d"


def test_no_setting_and_no_extra_variable_can_give_the_engine_the_sandbox_names():
    # mutation: `child_environment` stops skipping OWNER_ONLY_NAMES in its settings / `extra` loop (red: a task setting or a test's extra turns the sandbox off)
    from sutra_app.orchestrator.runs import OWNER_ONLY_NAMES, child_environment
    assert set(OWNER_ONLY_NAMES) == {"J2_SANDBOX", "SUTRA_RUN_UNFENCED"}
    env = child_environment({"J2_SANDBOX": "0", "SUTRA_RUN_UNFENCED": "1", "J2_BUDGET": "9"}, {"PATH": "/bin"}, {"J2_SANDBOX": "0", "SUTRA_RUN_UNFENCED": "1", "SUTRA_X": "y"})
    assert env == {"PATH": "/bin", "J2_BUDGET": "9", "SUTRA_X": "y"}
    launcher = ProcessLauncher(environ={"PATH": "/bin"}, extra_env={"J2_SANDBOX": "0", "SUTRA_RUN_UNFENCED": "1"})
    assert "J2_SANDBOX" not in launcher.environment(spec()) and "SUTRA_RUN_UNFENCED" not in launcher.environment(spec())


@pytest.mark.parametrize("windows_, state, setting, want", [
    (True, winsandbox.NEEDS_SETUP, True, True),
    (True, winsandbox.BROKEN, True, True),
    (True, winsandbox.NEEDS_SETUP, False, False),
    (True, winsandbox.BROKEN, False, False),
    (True, winsandbox.READY, True, False),
    (True, winsandbox.READY, False, False),
    (True, "off", True, False),
    (True, "off", False, False),
    (False, "ready", True, False),
    (False, "ready", False, False),
])
def test_a_started_engine_gets_j2_sandbox_0_exactly_for_that_row_of_the_truth_table(tmp_path, monkeypatch, windows_, state, setting, want):
    # mutation: `bind_launcher` is not called in `mount` (red: the owner's switch never reaches the engine), or `unfenced` ignores the stored setting (red)
    monkeypatch.setattr(winsandbox, "is_windows", lambda: windows_)
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([r"C:\srt\srt.mjs"], None, "bundled srt 0.0.83, node 24.22.1"))
    if state != "ready" or windows_:
        monkeypatch.setattr(winsandbox, "_probe", lambda exe, runner: winsandbox.Probe(state if state != "off" else winsandbox.NEEDS_SETUP, "x", True, {}))
    (tmp_path / "data").mkdir()
    if state == "off":
        (tmp_path / "data" / "engine.json").write_text('{"sandbox": false}')
    launcher = ProcessLauncher(environ={"PATH": "/bin"})
    with TestClient(make_app(tmp_path, launcher), base_url=BASE) as client:
        client.get("/api/engine/sandbox")               # opens the store
        if setting:
            sandbox_api._meta_set(client.app.state.services, sandbox_api.BYPASS_KEY, "1")      # stored by hand: the route would refuse some of these rows
        env = started_env(monkeypatch, launcher, tmp_path)
    assert ("J2_SANDBOX" in env) is want and ("SUTRA_RUN_UNFENCED" in env) is want
    if want:
        assert (env["J2_SANDBOX"], env["SUTRA_RUN_UNFENCED"]) == ("0", "1")


def test_the_launcher_is_given_the_question_only_when_it_can_ask_it(tmp_path):
    # mutation: `mount` does not call `sandbox.bind_launcher(services)` (red)
    launcher = ProcessLauncher(environ={"PATH": "/bin"})
    make_app(tmp_path, launcher)
    assert callable(launcher.sandbox_bypass)
    (tmp_path / "other").mkdir()
    make_app(tmp_path / "other", FakeLauncher(lambda spec: []))      # a test double with no such attribute is left alone (no error)


def test_a_question_that_cannot_be_answered_is_no_and_the_sandbox_stays_on(tmp_path, monkeypatch):
    launcher = ProcessLauncher(environ={"PATH": "/bin"})
    launcher.sandbox_bypass = lambda: (_ for _ in ()).throw(RuntimeError("the store is locked"))
    assert asyncio.run(launcher._unfenced(spec())) is False
    assert "J2_SANDBOX" not in started_env(monkeypatch, launcher, tmp_path)


def test_a_reviewer_node_on_the_light_host_is_never_asked_and_never_unfenced():
    launcher = ProcessLauncher(environ={"PATH": "/bin"})
    launcher.sandbox_bypass = lambda: pytest.fail("the light host runs no program: it is never asked")
    light = RunSpec.model_validate({**json.loads(spec().model_dump_json(by_alias=True)), "node": {
        "id": "nd_" + "a" * 12, "project_id": "prj_" + "b" * 12, "role": "reviewer", "runtime": "light", "grants_id": "gr_" + "c" * 12}})
    assert asyncio.run(launcher._unfenced(light)) is False


def test_the_token_never_reaches_the_engine_environment_of_an_unfenced_run(tmp_path):
    launcher = ProcessLauncher(environ={"PATH": "/bin", "SUTRA_TOKEN": TOKEN, "ANTHROPIC_API_KEY": "sk-x"})
    env = launcher.environment(spec(), unfenced=True)
    assert "SUTRA_TOKEN" not in env and not [n for n in env if "TOKEN" in n or "KEY" in n]


# ---- the words of the way out name the switch, not an environment variable ------------------------------------------------------------------------------

def test_the_refusal_of_a_real_run_names_the_switch(monkeypatch):
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([r"C:\srt\srt.mjs"], None, "bundled srt 0.0.83, node 24.22.1"))
    monkeypatch.setattr(winsandbox, "_probe", lambda exe, runner: winsandbox.Probe(winsandbox.NEEDS_SETUP, "x", True, {}))
    winsandbox.reset_cache()
    text = llm.real_run_refusal(mock=False)
    assert text.endswith("Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data")
    assert "J2_SANDBOX" not in text and "J2_SANDBOX" not in llm.CHECK_HINT
