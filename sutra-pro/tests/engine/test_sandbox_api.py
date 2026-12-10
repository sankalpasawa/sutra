"""D571: GET /api/engine/sandbox, POST /api/engine/sandbox/setup, PUT /api/engine/sandbox/prompt on a real app (offline connector, no model call).

Windows is made by patching `winsandbox.is_windows`; srt-win's answer by patching the probe's one process call; the install by a fake spawn that
records its argv and environment. Nothing here elevates, installs or starts a process of srt.
"""
import time

import pytest
from fastapi.testclient import TestClient

from sutra_app.config import Settings
from sutra_app.connectors import builder_shell
from sutra_app.engine import llm, winsandbox
from sutra_app.main import create_app
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
from sutra_app.orchestrator.testing.scripted import ScriptedConnector

BASE = "http://127.0.0.1:8780"
TOKEN = "sandbox-token-0123456789abcdef"
HEADERS = {"X-Sutra-Token": TOKEN}
SETUP = llm.SETUP_HINT
CHECK = llm.CHECK_HINT


def make_app(tmp_path):
    env_file = tmp_path / "x.env"
    env_file.write_text("")
    settings = Settings.load({}, data_dir=tmp_path / "data", token=TOKEN, env_file=env_file, engine="fake", watch_ms=20, offline=False)
    return create_app(settings, connector=ScriptedConnector(), launcher=FakeLauncher(lambda spec: []))


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for name in ("J2_SANDBOX", "J2_SANDBOX_CMD", "SUTRA_ELECTRON_NODE", "SUTRA_OFFLINE", "SUTRA_MOCK", "STUDIO_MOCK"):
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
    asked = []

    def says(state, reason="the sandbox user is not set up on this PC", possible=True):
        monkeypatch.setattr(winsandbox, "_probe", lambda exe, runner: asked.append(1) or winsandbox.Probe(state, reason, possible, {}))
        winsandbox.reset_cache()
    says.asked = asked
    return says


def test_a_mac_reads_its_sandbox_and_has_nothing_to_set_up_or_to_say_about_builders(tmp_path):
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        body = client.get("/api/engine/sandbox").json()
    assert body["schema"] == "engine-sandbox/1" and body["state"] in ("ready", "broken")
    assert body["builder_note"] is None and body["setup_possible"] is False and body["prompt"] == "ask"
    assert body["setup"] == {"phase": "idle", "sentence": None, "exit": None}


def test_windows_that_needs_setup_is_said_in_plain_words_with_the_way_out(tmp_path, windows, monkeypatch):
    windows(winsandbox.NEEDS_SETUP)
    monkeypatch.setattr(builder_shell, "closed", lambda: True)      # D628: what a computer where the builder shell is off answers
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        got = client.get("/api/engine/sandbox")
    assert got.status_code == 200 and got.headers["cache-control"] == "no-store"
    assert got.json() == {"schema": "engine-sandbox/1", "platform": "win32", "state": "needs_setup", "reason": "The sandbox needs one-time setup on this PC.",
                          "hint": SETUP, "setup_possible": True, "setup": {"phase": "idle", "sentence": None, "exit": None}, "prompt": "ask",
                          "builder_note": "Builder commands on this PC are not fenced.", "builder_shell": {"offered": False, "line": builder_shell.OFF_LINE},
                          "bypass": {"available": True, "on": False}}


@pytest.mark.parametrize("state, reason, possible, want_state, want_reason, want_hint, want_possible", [
    (winsandbox.READY, "the sandbox user is set up", False, "ready", "The sandbox is ready on this PC.", "", False),
    (winsandbox.NEEDS_SETUP, "the Secondary Logon service is disabled on this PC, and the sandbox needs it", False, "needs_setup",
     "The sandbox needs one-time setup on this PC. This PC does not allow it: the Secondary Logon service is disabled on this PC, and the sandbox needs it.", CHECK, False),
    (winsandbox.BROKEN, "srt-win.exe did not answer within 15 seconds", False, "broken", "The sandbox is broken: srt-win.exe did not answer within 15 seconds.", CHECK, False),
])
def test_every_state_has_its_words_and_setup_is_possible_only_when_it_could_work(tmp_path, windows, state, reason, possible, want_state, want_reason, want_hint, want_possible):
    windows(state, reason, possible)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        body = client.get("/api/engine/sandbox").json()
    assert (body["state"], body["reason"], body["hint"], body["setup_possible"]) == (want_state, want_reason, want_hint, want_possible)


def test_off_on_purpose_is_off_and_never_offers_setup(tmp_path, windows, monkeypatch):
    windows(winsandbox.NEEDS_SETUP)
    monkeypatch.setenv("J2_SANDBOX", "0")
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        body = client.get("/api/engine/sandbox").json()
    assert (body["state"], body["reason"], body["setup_possible"]) == ("off", "The sandbox is off because J2_SANDBOX=0 is set.", False)


def test_the_engine_json_sandbox_switch_is_read_as_a_new_run_would_read_it(tmp_path, windows):
    windows(winsandbox.NEEDS_SETUP)
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "engine.json").write_text('{"sandbox": false}')
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        assert client.get("/api/engine/sandbox").json()["state"] == "off"


def test_check_again_asks_srt_win_again_and_a_plain_read_uses_what_it_knows(tmp_path, windows):
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        client.get("/api/engine/sandbox")
        client.get("/api/engine/sandbox")
        assert len(windows.asked) == 1
        client.get("/api/engine/sandbox?fresh=1")
        assert len(windows.asked) == 2
        windows(winsandbox.READY, "the sandbox user is set up", False)
        assert client.get("/api/engine/sandbox").json()["state"] == "ready"


def test_not_now_is_kept_by_the_server_and_survives_a_restart(tmp_path, windows):
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        assert client.put("/api/engine/sandbox/prompt", json={"answer": "not_now"}).status_code in (401, 403)      # no token
        assert client.get("/api/engine/sandbox").json()["prompt"] == "ask"
        put = client.put("/api/engine/sandbox/prompt", json={"answer": "not_now"}, headers=HEADERS)
        assert put.status_code == 200 and put.json()["prompt"] == "not_now" and put.json()["state"] == "needs_setup"
        assert put.json()["setup_possible"] is True      # the card and Settings still offer it
    with TestClient(make_app(tmp_path), base_url=BASE) as client:      # a new server over the same data folder
        assert client.get("/api/engine/sandbox").json()["prompt"] == "not_now"


@pytest.mark.parametrize("body", [{"answer": "yes"}, {"answer": "not_now", "x": 1}, {}, {"answer": 3}])
def test_the_prompt_takes_only_not_now(tmp_path, windows, body):
    windows(winsandbox.NEEDS_SETUP)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        got = client.put("/api/engine/sandbox/prompt", json=body, headers=HEADERS)
        assert got.status_code == 422 and got.json()["error"]["code"] == "validation"
        assert client.get("/api/engine/sandbox").json()["prompt"] == "ask"


def wait_for(client, phase):
    for _ in range(200):
        body = client.get("/api/engine/sandbox").json()
        if body["setup"]["phase"] == phase:
            return body
        time.sleep(0.02)
    raise AssertionError(client.get("/api/engine/sandbox").json())


def recording(monkeypatch, code=0, tail=""):
    calls = []
    monkeypatch.setattr(winsandbox, "SETUP", winsandbox.Setup(lambda argv, env, timeout: calls.append((argv, env)) or (code, tail, "", False)))
    return calls


def test_the_setup_is_started_by_the_click_once_runs_windows_install_and_never_by_itself(tmp_path, windows, monkeypatch):
    windows(winsandbox.NEEDS_SETUP)
    calls = recording(monkeypatch, 0)
    monkeypatch.setenv("SUTRA_ELECTRON_NODE", r"C:\Sutra Pro\Sutra Pro.exe")
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        client.get("/api/engine/sandbox")
        assert calls == []      # a read never starts it
        assert client.post("/api/engine/sandbox/setup").status_code in (401, 403)
        assert calls == []      # nor does a call without the token
        got = client.post("/api/engine/sandbox/setup", headers=HEADERS)
        assert got.status_code == 202
        windows(winsandbox.READY, "the sandbox user is set up", False)      # what the probe says once the install ran
        body = wait_for(client, "done")
    assert len(calls) == 1
    argv, env = calls[0]
    assert argv == [r"C:\Sutra Pro\Sutra Pro.exe", r"C:\srt\srt.mjs", "windows-install"] and env["ELECTRON_RUN_AS_NODE"] == "1"
    assert body["setup"] == {"phase": "done", "sentence": "The sandbox is set up. Windows asked for permission once and will not ask again.", "exit": 0}
    assert body["state"] == "ready"


def test_a_second_click_while_it_runs_starts_nothing_more(tmp_path, windows, monkeypatch):
    import threading
    windows(winsandbox.NEEDS_SETUP)
    gate, calls = threading.Event(), []

    def spawn(argv, env, timeout):
        calls.append(argv)
        gate.wait(10)
        return 0, "", "", False
    monkeypatch.setattr(winsandbox, "SETUP", winsandbox.Setup(spawn))
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        assert client.post("/api/engine/sandbox/setup", headers=HEADERS).status_code == 202
        again = client.post("/api/engine/sandbox/setup", headers=HEADERS)
        assert again.status_code == 200 and again.json()["setup"]["phase"] == "running"
        assert again.json()["setup"]["sentence"] == "Setting up the sandbox. Windows will ask for permission once; this can take a few minutes."
        gate.set()
        wait_for(client, "done")
    assert len(calls) == 1


def test_a_setup_cancelled_at_the_windows_prompt_counts_as_not_now(tmp_path, windows, monkeypatch):
    windows(winsandbox.NEEDS_SETUP)
    recording(monkeypatch, 2, "Install cancelled at the UAC prompt. Nothing changed.\n")
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        client.post("/api/engine/sandbox/setup", headers=HEADERS)
        body = wait_for(client, "cancelled")
        assert body["setup"]["sentence"] == "Setup was cancelled at the Windows prompt. Nothing was changed on this PC."
        assert body["prompt"] == "not_now" and body["state"] == "needs_setup" and body["setup_possible"] is True      # asked again only through the card or Settings


def test_a_pc_that_refuses_the_setup_is_never_asked_again(tmp_path, windows, monkeypatch):
    windows(winsandbox.NEEDS_SETUP)
    recording(monkeypatch, 18)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        client.post("/api/engine/sandbox/setup", headers=HEADERS)
        body = wait_for(client, "blocked")
        sentence = "This PC does not allow it: the Secondary Logon service is turned off, and the sandbox needs it. A work or school PC often blocks this."
        assert body["setup"]["sentence"] == sentence and body["setup_possible"] is False and body["hint"] == CHECK
        assert body["reason"] == f"The sandbox needs one-time setup on this PC. {sentence}"
        again = client.post("/api/engine/sandbox/setup", headers=HEADERS)
        assert again.status_code == 409 and again.json()["error"]["code"] == "setup_not_possible"
    with TestClient(make_app(tmp_path), base_url=BASE) as client:      # and not after a restart either
        assert client.get("/api/engine/sandbox").json()["setup_possible"] is False


def test_setup_is_refused_where_it_would_not_help(tmp_path, windows, monkeypatch):
    calls = recording(monkeypatch, 0)
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        windows(winsandbox.READY, "the sandbox user is set up", False)
        ready = client.post("/api/engine/sandbox/setup", headers=HEADERS)
        assert ready.status_code == 200 and ready.json()["state"] == "ready"
        windows(winsandbox.BROKEN, "srt-win.exe is missing", False)
        broken = client.post("/api/engine/sandbox/setup", headers=HEADERS)
        assert broken.status_code == 409 and broken.json()["error"] == {"code": "setup_not_available", "message": "The sandbox is broken: srt-win.exe is missing.", "details": {}}
        windows(winsandbox.NEEDS_SETUP, "no", False)
        assert client.post("/api/engine/sandbox/setup", headers=HEADERS).json()["error"]["code"] == "setup_not_possible"
    assert calls == []


def test_setup_is_refused_on_a_mac_and_a_bundle_that_cannot_start_says_why(tmp_path, windows, monkeypatch):
    calls = recording(monkeypatch, 0)
    windows(winsandbox.NEEDS_SETUP)
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([], "the bundled sandbox runtime is missing at C:\\srt", ""))
    with TestClient(make_app(tmp_path), base_url=BASE) as client:
        got = client.post("/api/engine/sandbox/setup", headers=HEADERS)
        assert got.status_code == 409 and got.json()["error"]["code"] == "setup_not_available"
        monkeypatch.setattr(winsandbox, "is_windows", lambda: False)
        mac = client.post("/api/engine/sandbox/setup", headers=HEADERS)
        assert mac.status_code == 409 and mac.json()["error"] == {"code": "not_windows", "message": "The one-time setup is only for Windows; this computer does not need it.", "details": {}}
    assert calls == []
