"""D565: the five function agents, the planner and the judge keep their Claude session when the engine setting `keep_sessions` is on.

What is proved, through `llm.ask`, the engine's real seam, the router and the fake Claude CLI (never a model):

- with the switch OFF every call kind runs with the argv it always had (`--no-session-persistence`, no `--session-id`), in a private temporary folder, and records no session;
- with it ON the seven kinds (identity, adaptation, priority, coordination, audit, planner, judge) run with `--session-id <uuid>` and without `--no-session-persistence`, every other
  flag the same, in a folder of their own below the run folder (`agent-sessions/<kind>`), and `llm.LAST_META` names the session the CLI reported and that folder relative to the run folder;
- the other one-shots (summary, reviewer, template, a builder's call on the section path, a change planner) stay one-shot with the switch on;
- a call that works in the owner's folder keeps nothing (the CLI would key its file by that folder), and neither does a call Codex answers or a call made offline;
- a call that carries MCP tools keeps its session and keeps its guards (`--restricted`, `dontAsk`).
"""
from __future__ import annotations

import os
import uuid

import pytest

from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.codex import CodexConnector
from sutra_app.connectors.engine_port import RouterPort
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.connectors.workdir import WorkFolder
from sutra_app.engine import llm
from sutra_app.engine.port import CallTag

OFF_ARGV = ["-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "the system", "--tools", "",
            "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence"]
KINDS = {                       # the seven kinds D565 keeps: the tag `llm.ask` is called under, and the folder below `agent-sessions/` each runs in
    "identity": dict(function="identity", purpose="agent_turn"),
    "adaptation": dict(function="adaptation", purpose="agent_turn"),
    "priority": dict(function="priority", purpose="agent_turn"),
    "coordination": dict(function="coordination", purpose="agent_turn"),
    "audit": dict(function="audit", purpose="agent_turn"),
    "planner": dict(function="adaptation", role="planner", purpose="plan"),
    "judge": dict(function="adaptation", role="judge", purpose="judge"),
}
STAYS_ONE_SHOT = {              # every other one-shot of the engine
    "summary": dict(function="summariser", purpose="summary"),
    "reviewer": dict(function="reviewer", purpose="review"),
    "template": dict(function="template", purpose="template"),
    "a builder on the section path": dict(function="W-3", role="builder", purpose="agent_turn"),
    "the change planner": dict(function="adaptation", role="planner", purpose="change"),
    "a call with no function": dict(purpose="agent_turn"),
}


def policy():
    return parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4},
                                                     "codex": {"model": "gpt-5.6-luna", "max_concurrency": 2, "sandbox": "read-only"}},
                         "defaults": {"order": ["claude", "codex"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2,
                                      "retry_delays_s": [2, 5], "repair_rounds": 2, "max_calls_per_request": 6, "fallback_on_invalid_json": False,
                                      "tool_profile": "none", "idle_timeout_s": 120}, "rules": [], "rates": {}})


def value(argv, flag):
    return argv[argv.index(flag) + 1]


class Rig:
    """A run folder, a router over the fake CLIs and the engine's `llm` configured on them, the way the host does it."""

    def __init__(self, fake, tmp_path, monkeypatch, *names, tools=()):
        self.fake = fake
        self.cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
        makers = {"claude": lambda: ClaudeConnector(self.cfg), "codex": lambda: CodexConnector(self.cfg, sandbox="read-only")}
        self.router = Router({n: makers[n]() for n in names}, policy(), sleep=lambda s: None)
        self.run_dir = tmp_path / "run"
        self.run_dir.mkdir()
        self.real_run = os.path.realpath(self.run_dir)
        self.port = RouterPort(self.router, mock=False, tag=CallTag(run_id="j2-20261207-100000-ab12", dept_id="web"), tools=tools)
        monkeypatch.delenv(llm.KEEP_ENV, raising=False)
        llm.configure(self.port, mock=False, base_tag=CallTag(run_id="j2-20261207-100000-ab12", dept_id="web"), run_dir=self.run_dir)

    def ask(self, **tag):
        """One `llm.ask` the way the engine makes it, under a tag; the reply text."""
        with llm.tagged(**tag):
            return llm.ask("the system", "the user", lambda: "scripted", effort="high")

    def calls(self, cli="claude"):
        return self.fake.model_calls(cli)

    def close(self):
        self.router.close()


@pytest.fixture
def make(fake, tmp_path, monkeypatch):
    rigs = []

    def build(*names, **kw):
        rigs.append(Rig(fake, tmp_path, monkeypatch, *names, **kw))
        return rigs[-1]

    yield build
    for r in rigs:
        r.close()
    llm.configure()                                  # the module goes back to what a fresh process has
    llm.LAST_META.clear()


# ---- the switch is off: nothing changes ------------------------------------------------------------------------------------------

@pytest.mark.parametrize("switch", [None, "0", "", "true", "yes"])
@pytest.mark.parametrize("kind", list(KINDS))
def test_with_the_switch_off_every_kind_runs_with_the_argv_it_always_had(make, monkeypatch, kind, switch):
    """Only "1" turns it on: any other value is off, and off is byte for byte the one-shot of D549."""
    rig = make("claude")
    if switch is not None:
        monkeypatch.setenv(llm.KEEP_ENV, switch)
    rig.fake.sequence("ok_plain").reply(text="ok")
    rig.ask(**KINDS[kind])
    call, = rig.calls()
    assert call["argv"] == OFF_ARGV
    assert not os.path.realpath(call["cwd"]).startswith(rig.real_run + os.sep), "the private temporary folder, not the run's"
    assert not (rig.run_dir / "agent-sessions").exists(), "no folder is made for a call that keeps nothing"
    assert "session" not in llm.LAST_META and "session_cwd" not in llm.LAST_META


# ---- the switch is on ------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("kind", list(KINDS))
def test_with_the_switch_on_every_kind_keeps_its_session_in_a_folder_of_the_run(make, monkeypatch, kind):
    rig = make("claude")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    rig.fake.sequence("ok_plain").reply(text="ok")
    rig.ask(**KINDS[kind])
    call, = rig.calls()
    argv = call["argv"]
    assert argv[:-2] == OFF_ARGV[:-1], "every flag is what it was: only the last one changes"
    assert argv[-2] == "--session-id" and "--no-session-persistence" not in argv and "--resume" not in argv
    assert str(uuid.UUID(argv[-1])) == argv[-1]
    folder = os.path.join(rig.real_run, "agent-sessions", kind)
    assert os.path.realpath(call["cwd"]) == folder and os.path.isdir(folder)
    assert llm.LAST_META["session"] == argv[-1], "the session the CLI reported, which is the one it was asked for"
    assert llm.LAST_META["session_cwd"] == os.path.join("agent-sessions", kind)
    assert llm.kept_session(llm.LAST_META) == {"cwd": os.path.join("agent-sessions", kind), "session": argv[-1]}


def test_a_call_with_a_json_schema_keeps_its_session_too(make, monkeypatch):
    """The router's second text path (a call that carries a schema, native or prompted) builds its plan itself: it must ask the same."""
    rig = make("claude")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    rig.fake.sequence("ok_structured").reply(json={"answer": "yes"})
    with llm.tagged(**KINDS["judge"]):
        llm.ask("the system", "the user", lambda: "scripted", effort="high", json_mode=True, schema={"type": "object", "properties": {"answer": {"type": "string"}}})
    call, = rig.calls()
    argv = call["argv"]
    assert "--json-schema" in argv and "--no-session-persistence" not in argv
    assert os.path.realpath(call["cwd"]) == os.path.join(rig.real_run, "agent-sessions", "judge") and value(argv, "--session-id") == llm.LAST_META["session"]


def test_two_calls_of_one_kind_share_a_folder_and_never_a_session(make, monkeypatch):
    rig = make("claude")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    rig.fake.sequence("ok_plain", "ok_plain").reply(text="ok")
    rig.ask(**KINDS["audit"])
    rig.ask(**KINDS["audit"])
    first, second = rig.calls()
    assert first["cwd"] == second["cwd"] and value(first["argv"], "--session-id") != value(second["argv"], "--session-id")


@pytest.mark.parametrize("kind", list(STAYS_ONE_SHOT))
def test_with_the_switch_on_every_other_one_shot_stays_one_shot(make, monkeypatch, kind):
    rig = make("claude")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    rig.fake.sequence("ok_plain").reply(text="ok")
    rig.ask(**STAYS_ONE_SHOT[kind])
    call, = rig.calls()
    assert call["argv"] == OFF_ARGV
    assert not (rig.run_dir / "agent-sessions").exists() and "session" not in llm.LAST_META


def test_a_builders_tools_call_is_not_touched(make, monkeypatch, tmp_path):
    """D549 keeps it on its own, with its own grant and its own folder: the switch neither adds nor removes anything."""
    rig = make("claude")
    out = rig.run_dir / "out"
    out.mkdir()
    rig.fake.sequence("ok_plain", "ok_plain").reply(text="ok")
    tools = {"tools": ["Write"], "allow": ["Write"], "cwd": str(out), "root": str(rig.run_dir), "usd": 1.0, "log_chars": 50}
    argvs = []
    for switch in ("0", "1"):
        monkeypatch.setenv(llm.KEEP_ENV, switch)
        with llm.tagged(function="W-3", role="builder", purpose="agent_turn"):
            llm.ask("the system", "the user", lambda: "scripted", effort="high", tools=tools)
        last = rig.calls()[-1]["argv"]
        argvs.append(["<uuid>" if a == value(last, "--session-id") else a for a in last])
    assert argvs[0] == argvs[1] and argvs[0].count("--session-id") == 1 and "--no-session-persistence" not in argvs[0]
    assert not (rig.run_dir / "agent-sessions").exists()


# ---- what keeps nothing, even with the switch on ------------------------------------------------------------------------------------

def test_a_call_in_the_owners_folder_keeps_nothing_because_the_cli_keys_its_file_by_that_folder(make, monkeypatch, tmp_path):
    rig = make("claude")
    project = tmp_path / "project"
    project.mkdir()
    rig.router.folders = WorkFolder(rig.cfg.data_dir, rig.cfg.resolved_work_root())
    rig.router.folders.set(str(project), access="read")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    rig.fake.sequence("ok_plain").reply(text="ok")
    rig.ask(function="identity", purpose="agent_turn", workspace="read")
    call, = rig.calls()
    assert "--no-session-persistence" in call["argv"] and "--session-id" not in call["argv"]
    assert os.path.realpath(call["cwd"]) == os.path.realpath(project), "it worked in the owner's folder, as it always did"
    assert "session" not in llm.LAST_META and "session_cwd" not in llm.LAST_META


def test_a_call_with_no_folder_of_the_owners_beside_a_team_that_has_one_still_keeps_its_session(make, monkeypatch, tmp_path):
    """The folder is per call: the tag asks for none (`workspace` none), so the call is the plain one even in a team that has a folder."""
    rig = make("claude")
    project = tmp_path / "project"
    project.mkdir()
    rig.router.folders = WorkFolder(rig.cfg.data_dir, rig.cfg.resolved_work_root())
    rig.router.folders.set(str(project), access="read")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    rig.fake.sequence("ok_plain").reply(text="ok")
    rig.ask(**KINDS["priority"])
    call, = rig.calls()
    assert "--session-id" in call["argv"] and os.path.realpath(call["cwd"]) == os.path.join(rig.real_run, "agent-sessions", "priority")


def test_a_call_codex_answers_keeps_nothing_and_is_what_it_was(fake, make, monkeypatch):
    """Codex has no equivalent (D565): Claude is signed out here, so the call falls to Codex; its command line is the one it has with the switch off."""
    fake.auth(claude="signed_out")
    rig = make("claude", "codex")
    rig.fake.sequence("ok_plain").reply(text="ok")
    rig.ask(**KINDS["identity"])
    off, = rig.calls("codex")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    rig.ask(**KINDS["identity"])
    on = rig.calls("codex")[-1]
    private = lambda argv: ["<private folder>" if "_oneshot" in a else a for a in argv]      # each one-shot has a folder of its own
    assert private(on["argv"]) == private(off["argv"]) and "<private folder>" in private(on["argv"]) and not rig.calls("claude")
    assert "session" not in llm.LAST_META and "session_cwd" not in llm.LAST_META, "the row of this call names no session"


def test_offline_nothing_is_kept(make, monkeypatch):
    rig = make("claude")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    llm.configure(rig.port, mock=True, base_tag=CallTag(run_id="j2-20261207-100000-ab12"), run_dir=rig.run_dir)
    assert llm.keep_sessions_on() is False
    assert llm._keep_for(CallTag(function="identity")) is None


def test_with_no_run_folder_named_nothing_is_kept(make, monkeypatch):
    rig = make("claude")
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    llm.configure(rig.port, mock=False, base_tag=CallTag(run_id="j2-20261207-100000-ab12"))
    rig.fake.sequence("ok_plain").reply(text="ok")
    rig.ask(**KINDS["identity"])
    call, = rig.calls()
    assert call["argv"] == OFF_ARGV


# ---- a call that carries MCP tools -------------------------------------------------------------------------------------------------

def test_a_call_with_mcp_tools_keeps_its_session_and_keeps_its_guards(make, monkeypatch):
    """A node's function agent has the app's read tools. They do not depend on the working folder, so its session is kept in the run's folder; the guards of that call
    (`--restricted`, `dontAsk`, the one allowed tool pattern, `--strict-mcp-config`) are what they were."""
    rig = make("claude", tools=("sutra",))
    monkeypatch.setenv(llm.KEEP_ENV, "1")
    rig.fake.sequence("ok_plain").reply(text="ok")
    rig.ask(**KINDS["identity"])
    call, = rig.calls()
    argv = call["argv"]
    assert "--session-id" in argv and "--no-session-persistence" not in argv
    assert "--restricted" in argv and value(argv, "--permission-mode") == "dontAsk" and value(argv, "--permission-prompts") == "none"
    assert value(argv, "--allowedTools") == "mcp__sutra__*" and "--strict-mcp-config" in argv and "--mcp-config" in argv
    assert "--safe-mode" not in argv, "the CLI's safe mode switches MCP servers off: a call whose tools are MCP's does not take it"
    assert os.path.realpath(call["cwd"]) == os.path.join(rig.real_run, "agent-sessions", "identity")
