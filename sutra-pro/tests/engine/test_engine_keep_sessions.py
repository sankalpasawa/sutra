"""D565 (P95): the engine's side of "the function agents, the planner and the judge keep their Claude session, behind a switch".

Four things, none of them a model call:

- the setting: `keep_sessions` is an engine setting, off by default, editable, with the app's own variable `SUTRA_KEEP_SESSIONS`, and the host carries it from `engine.json` to the
  process environment `llm` reads;
- `llm.ask`: with the switch on, the seven kinds (the five function agents' turns, the planner, the judge) ask their port to keep the session in `<run>/agent-sessions/<kind>`, every other
  call asks nothing, and the session the connector reports reaches `LAST_META`;
- the patch (P95): the row of such a call in `calls.jsonl` names it (`tools: {cwd, session}`, the two keys a builder's row has and the transcript route reads), and a call that kept
  nothing has no `tools`, as before;
- the builder's row is the builder's, whatever else `LAST_META` holds.
"""
import json
import os
from pathlib import Path

import pytest

from sutra_app.engine import llm
from sutra_app.engine.host import loop
from sutra_app.engine.port import CallTag, CompletionResult, PortInfo, PreflightResult
from sutra_app.engine.spec import EDITABLE_FIELDS, ENV_NAMES, LOCKED_FIELDS, EngineSettings
from test_engine_patches import j2, make_run, mock_mode  # noqa: F401  (fixtures)

SESSION = "44444444-4444-4444-8444-444444444444"
FOLDER = "agent-sessions/identity"

KINDS = {
    "identity": dict(function="identity", purpose="agent_turn"),
    "adaptation": dict(function="adaptation", purpose="agent_turn"),
    "priority": dict(function="priority", purpose="agent_turn"),
    "coordination": dict(function="coordination", purpose="agent_turn"),
    "audit": dict(function="audit", purpose="agent_turn"),
    "planner": dict(function="adaptation", role="planner", purpose="plan"),
    "judge": dict(function="adaptation", role="judge", purpose="judge"),
}


# ---- the setting -------------------------------------------------------------------------------------------------------------------

def test_keep_sessions_is_an_engine_setting_off_by_default_and_editable():
    assert EngineSettings().keep_sessions is False
    assert "keep_sessions" in EDITABLE_FIELDS and "keep_sessions" not in LOCKED_FIELDS
    assert EngineSettings().to_env()["SUTRA_KEEP_SESSIONS"] == "0"


def test_its_variable_is_the_one_llm_reads_and_the_app_s_own():
    assert ENV_NAMES["keep_sessions"] == llm.KEEP_ENV == "SUTRA_KEEP_SESSIONS"
    assert {name for name, var in ENV_NAMES.items() if not var.startswith("J2_")} == {"keep_sessions"}, "the only engine setting that is not J2_*"


@pytest.mark.parametrize("layer, expected", [("env", True), ("global", True), ("department", True)])
def test_every_layer_of_the_engine_settings_can_turn_it_on(layer, expected):
    env = {"SUTRA_KEEP_SESSIONS": "1"} if layer == "env" else {}
    global_file = {"keep_sessions": True} if layer == "global" else None
    dept_file = {"keep_sessions": True} if layer == "department" else None
    got = EngineSettings.layered(env, global_file, dept_file, {})
    assert got.keep_sessions is expected and got.to_env()["SUTRA_KEEP_SESSIONS"] == "1"


def test_a_word_that_is_neither_on_nor_off_is_an_error_naming_the_variable():
    from sutra_app.engine.spec import SettingsError
    with pytest.raises(SettingsError, match="SUTRA_KEEP_SESSIONS"):
        EngineSettings.layered({"SUTRA_KEEP_SESSIONS": "sometimes"}, None, None, {})


# ---- llm.ask: which calls ask to keep their session ----------------------------------------------------------------------------------

class Recorder:
    """A live-looking port: keeps each request and answers with a connector's record of a kept session (or none)."""

    def __init__(self, record=None):
        self.requests, self.record = [], record
        self._info = PortInfo(provider="claude", model="sonnet", mock=False)

    def describe(self):
        return self._info

    def preflight(self):
        return PreflightResult(ok=True, message="ok", providers=[])

    def complete(self, req, on_progress=None):
        self.requests.append(req)
        return CompletionResult(text="reply", tool_record=self.record)

    def close(self):
        pass


@pytest.fixture
def live(llm_reset, clean_env, tmp_path):
    """`llm` configured on a Recorder, with a run folder, switch on."""
    run = tmp_path / "run"
    run.mkdir()
    port = Recorder({"session": SESSION})
    llm.configure(port, mock=False, base_tag=CallTag(run_id="j2-x", dept_id="web"), run_dir=run)
    clean_env.setenv("SUTRA_KEEP_SESSIONS", "1")
    port.run = run
    return port


def ask(**tag):
    with llm.tagged(**tag):
        return llm.ask("sys", "user", lambda: "scripted")


@pytest.mark.parametrize("kind", list(KINDS))
def test_each_kind_asks_to_keep_its_session_in_a_folder_of_its_own(live, kind):
    ask(**KINDS[kind])
    req, = live.requests
    root = os.path.realpath(live.run)
    assert (req.keep.cwd, req.keep.root) == (os.path.join(root, "agent-sessions", kind), root)
    assert os.path.isdir(req.keep.cwd) and oct(os.stat(req.keep.cwd).st_mode & 0o777) == "0o700"
    assert llm.LAST_META["session"] == SESSION and llm.LAST_META["session_cwd"] == f"agent-sessions/{kind}"


@pytest.mark.parametrize("tag", [dict(function="summariser", purpose="summary"), dict(function="reviewer", purpose="review"),
                                 dict(function="template", purpose="template"), dict(function="W-3", role="builder", purpose="agent_turn"),
                                 dict(function="adaptation", role="planner", purpose="change"), dict(purpose="agent_turn"),
                                 dict(function="chat_agent", purpose="chat")])
def test_every_other_call_asks_for_nothing(live, tag):
    ask(**tag)
    req, = live.requests
    assert req.keep is None and "session" not in llm.LAST_META and not (live.run / "agent-sessions").exists()


@pytest.mark.parametrize("switch", [None, "0", "", "on", "true", "yes", "2"])
def test_only_a_one_switches_it_on(live, clean_env, switch):
    if switch is None:
        clean_env.delenv("SUTRA_KEEP_SESSIONS")
    else:
        clean_env.setenv("SUTRA_KEEP_SESSIONS", switch)
    ask(**KINDS["identity"])
    assert live.requests[0].keep is None and not (live.run / "agent-sessions").exists()


def test_a_builders_tools_call_is_left_to_its_own_grant(live, tmp_path):
    out = live.run / "out"
    out.mkdir()
    tools = {"tools": ["Write"], "allow": ["Write"], "cwd": str(out), "root": str(live.run), "usd": 1.0, "log_chars": 50}
    with llm.tagged(**KINDS["identity"]):
        llm.ask("sys", "user", lambda: "scripted", tools=tools)
    req, = live.requests
    assert req.keep is None and req.run_tools is not None


def test_a_connector_that_kept_nothing_leaves_no_session_in_the_meta(live):
    live.record = None                                  # Codex answered, or the call ran in the owner's folder: the record has no session
    ask(**KINDS["identity"])
    assert live.requests[0].keep is not None            # it asked...
    assert "session" not in llm.LAST_META and "session_cwd" not in llm.LAST_META      # ...and nothing was kept


def test_a_record_that_names_no_session_is_no_session(live):
    live.record = {"session": ""}
    ask(**KINDS["identity"])
    assert llm.kept_session(llm.LAST_META) is None


def test_a_run_with_no_folder_named_keeps_nothing(live):
    llm.configure(live, mock=False, base_tag=CallTag(run_id="j2-x"))
    ask(**KINDS["identity"])
    assert live.requests[0].keep is None


def test_a_folder_that_cannot_be_made_keeps_nothing_and_the_call_goes_on(live, monkeypatch):
    def refuse(*args, **kw):
        raise PermissionError("no")
    monkeypatch.setattr(llm.os, "makedirs", refuse)
    assert ask(**KINDS["identity"]) == "reply"
    assert live.requests[0].keep is None


def test_offline_nothing_is_kept(live):
    llm.configure(live, mock=True, base_tag=CallTag(run_id="j2-x"), run_dir=live.run)
    assert llm.keep_sessions_on() is False
    ask(**KINDS["identity"])
    assert live.requests[0].keep is None


def test_configure_forgets_the_run_folder_of_the_run_before(live):
    llm.configure()
    assert llm._RUN_DIR is None


@pytest.mark.parametrize("meta, expected", [
    ({"session": SESSION, "session_cwd": FOLDER}, {"cwd": FOLDER, "session": SESSION}),
    ({"session": SESSION}, None), ({"session_cwd": FOLDER}, None), ({"session": "", "session_cwd": FOLDER}, None),
    ({"session": SESSION, "session_cwd": ""}, None), ({"session": 7, "session_cwd": FOLDER}, None), ({}, None)])
def test_the_row_of_a_kept_call_names_a_session_only_when_it_has_both_halves(meta, expected):
    assert llm.kept_session(meta) == expected


# ---- the host carries the setting and the run folder ----------------------------------------------------------------------------------

def test_engine_json_to_a_kept_session_through_the_host(tmp_path, data_dir, make_run_dir, llm_reset, clean_env):
    """`<data>/engine.json` says `keep_sessions`; the host reads it when the run starts, exports it and names its run folder to `llm`; the next call of an agent asks to keep."""
    run = make_run_dir()
    (data_dir / "engine.json").write_text(json.dumps({"keep_sessions": True}), encoding="utf-8")
    port = Recorder({"session": SESSION})
    saved = dict(os.environ)
    try:
        host = loop.Host(loop._parse(["--run-dir", str(run)]), lambda **kw: port)
        host._locate()
        host._read_task()
        host._settings_and_env()
        host._make_port()
        assert os.environ["SUTRA_KEEP_SESSIONS"] == "1" and json.loads((run / "settings.json").read_text())["keep_sessions"] is True
        ask(**KINDS["audit"])
    finally:
        os.environ.clear()
        os.environ.update(saved)
    req, = port.requests
    assert req.keep.cwd == os.path.join(os.path.realpath(run), "agent-sessions", "audit") and req.keep.root == os.path.realpath(run)


def test_without_the_setting_the_host_changes_nothing_for_a_call(tmp_path, data_dir, make_run_dir, llm_reset, clean_env):
    run = make_run_dir()
    port = Recorder({"session": SESSION})
    saved = dict(os.environ)
    try:
        host = loop.Host(loop._parse(["--run-dir", str(run)]), lambda **kw: port)
        host._locate()
        host._read_task()
        host._settings_and_env()
        host._make_port()
        assert os.environ["SUTRA_KEEP_SESSIONS"] == "0"
        ask(**KINDS["audit"])
    finally:
        os.environ.clear()
        os.environ.update(saved)
    assert port.requests[0].keep is None and not (run / "agent-sessions").exists()


# ---- P95: the row of the call ------------------------------------------------------------------------------------------------------------

def one_call(run, fn, put):
    """One function agent's call in mock mode; `put` is what the model call leaves in `llm.LAST_META` (a mock reply runs after `ask` clears it)."""
    def mock():
        llm.LAST_META.update(put)
        return json.dumps({"say": "ok"})
    run._apply_output("website")
    return run.call(fn, '{"say": str}', "go", mock)


def stored(run):
    return json.loads((Path(run.dir) / "calls.jsonl").read_text().splitlines()[-1])


def test_the_row_of_a_call_that_kept_its_session_names_it_as_a_builders_row_does(j2, make_run):
    run = make_run()
    run.post("user", "go")
    one_call(run, "identity", {"session": SESSION, "session_cwd": FOLDER})
    assert run.call_log[-1]["tools"] == {"cwd": FOLDER, "session": SESSION}
    assert stored(run)["tools"] == {"cwd": FOLDER, "session": SESSION}, "calls.jsonl is what the session feed reads"


@pytest.mark.parametrize("put", [{}, {"session": SESSION}, {"session_cwd": FOLDER}, {"session": None, "session_cwd": FOLDER}])
def test_a_call_that_kept_nothing_has_no_tools_in_its_row(j2, make_run, put):
    run = make_run()
    run.post("user", "go")
    one_call(run, "identity", put)
    assert "tools" not in run.call_log[-1] and "tools" not in stored(run)


def test_a_builders_row_stays_the_builders_whatever_the_meta_holds(j2, make_run):
    run = make_run()
    run.post("user", "go")
    run._apply_output("website")
    cwd = Path(run.dir) / "out"
    cwd.mkdir(parents=True, exist_ok=True)
    tools = {"tools": ["Write"], "allow": ["Write"], "cwd": str(cwd), "root": str(run.dir), "usd": 1.0, "log_chars": 200, "max_files": 50, "max_bytes": 1_000_000}

    def mock():
        (cwd / "build.py").write_text("print('built')\n")
        llm.LAST_META.update(tool_calls=[{"n": 1, "name": "Write", "input": {"file_path": "build.py"}, "ok": True}], session=SESSION, session_cwd="agent-sessions/other")
        return json.dumps({"say": "built"})
    run.call("identity", '{"say": str}', "build it", mock, tools=tools)
    tools_row = stored(run)["tools"]
    assert tools_row["session"] == SESSION and tools_row["cwd"] == "out", "the builder's folder, not the one the meta names"
    assert tools_row["calls"] and "files_written" in tools_row
