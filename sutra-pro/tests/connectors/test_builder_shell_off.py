"""D628: where a sandboxed command can read the environment of the owner's other programs, no builder call is given a shell, whatever the provider, and the builder keeps its file tools.

The probe is faked here (`closed` / `open` below, at `shell_gate.peers_hidden`); the probe itself is `test_builder_shell_probe.py`, the real programs are `test_builder_shell_real_program.py`. The model programs are
the fakes: nothing here calls a model.
"""
from __future__ import annotations

import os

import pytest

from sutra_app.connectors import builder_shell, shell_gate
from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.codex import NO_SHELL_FLAGS, CodexConnector
from sutra_app.connectors.engine_port import builder_tools_line, port_from_config
from sutra_app.connectors.errors import FlagUnsupportedError
from sutra_app.connectors.models import AskRequest, ConnectorConfig, RouteContext
from sutra_app.connectors.node_tools import NARROWEST, narrow
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.connectors.workdir import Folder, grounding_text
from sutra_app.engine.port import CallTag, CompletionRequest, PortSpec, ToolGrant

TOOLS = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")
ALLOW = (*TOOLS, "WebFetch(domain:*)")
FILE_TOOLS = "Read,Write,Edit,Glob,Grep"
BUILDER = CallTag(function="W-1", role="builder")
AUDIT = CallTag(function="audit", purpose="agent_turn")


def _probe(monkeypatch, answer):
    shell_gate._PEERS.clear()
    monkeypatch.setattr(shell_gate, "peers_hidden", answer)


@pytest.fixture
def closed(monkeypatch):
    _probe(monkeypatch, lambda platform, *a, **k: False)


@pytest.fixture
def opened(monkeypatch):
    _probe(monkeypatch, lambda platform, *a, **k: True)


@pytest.fixture
def folders(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return os.path.realpath(root / "out"), os.path.realpath(root)


def ready(folders, **kw) -> ToolGrant:
    """The grant the engine sends on a computer whose sandbox is on and ready: J2's whole list."""
    return ToolGrant(**{"tools": TOOLS, "allow": ALLOW, "cwd": folders[0], "root": folders[1], "usd": 0.5, "log_chars": 10, "sandbox": True, "sandbox_ready": True, **kw})


def policy(*names):
    return parse_policy({"version": 1, "providers": {n: {"model": "sonnet" if n == "claude" else "gpt-5.6-luna", "max_concurrency": 4} for n in names},
                         "defaults": {"order": list(names), "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 1, "retry_delays_s": [1],
                                      "repair_rounds": 0, "max_calls_per_request": 4, "fallback_on_invalid_json": False, "tool_profile": "none", "idle_timeout_s": 120},
                         "rules": [], "rates": {}})


class Store:
    """The owner's working folder as the router reads it."""

    def __init__(self, path, edit):
        self.found = Folder(str(path), edit=edit)

    def team_grant(self, dept_id):
        return self.found


def router_of(fake, tmp_path, name):
    cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
    connector = ClaudeConnector(cfg) if name == "claude" else CodexConnector(cfg)
    return Router({name: connector}, policy(name), sleep=lambda s: None)


def call(fake, tmp_path, name, tag, *, run_tools=None, folder=None):
    """(argv, stdin or system prompt, tool record) of one engine call through the router."""
    fake.sequence("ok_plain").reply(text="built")
    router = router_of(fake, tmp_path, name)
    if folder is not None:
        router.folders = folder
    try:
        record = router.complete(CompletionRequest(system="SYSTEM", user="build it", tag=tag, run_tools=run_tools)).tool_record
    finally:
        router.close()
    seen = fake.model_calls(name)[-1]
    argv = seen["argv"]
    said = seen["stdin"] if name == "codex" else argv[argv.index("--system-prompt") + 1] if "--system-prompt" in argv else seen["files"]["--system-prompt-file"]["content"]
    return argv, said, record


def value(argv, flag):
    return argv[argv.index(flag) + 1]


# ---- the tools builder (Claude) ---------------------------------------------------------------------------------------------------

def test_a_ready_sandbox_is_not_enough_the_builder_gets_the_file_tools_and_no_web(fake, tmp_path, folders, closed):
    argv, _, record = call(fake, tmp_path, "claude", BUILDER, run_tools=ready(folders))
    assert value(argv, "--tools") == FILE_TOOLS
    assert not [rule for rule in value(argv, "--allowedTools").split(" ") if rule.split("(")[0] in ("Bash", "WebFetch", "WebSearch")]
    assert record["offered"] == FILE_TOOLS.split(",")


def test_where_the_probe_shows_the_read_is_refused_the_builder_keeps_the_whole_list(fake, tmp_path, folders, opened):
    argv, _, _ = call(fake, tmp_path, "claude", BUILDER, run_tools=ready(folders))
    assert value(argv, "--tools") == ",".join(TOOLS)


def test_a_probe_that_raises_is_no_shell(folders, monkeypatch):
    def broken(platform, *a, **k):
        raise RuntimeError("the probe broke")
    _probe(monkeypatch, broken)
    assert builder_shell.closed() is True and "Bash" not in builder_shell.hold_grant(ready(folders)).tools


def test_no_plan_can_carry_a_builder_shell_past_the_gate(tmp_path, folders, closed):
    """A caller that never asks the router, the connector's own plan and command line: the plan itself takes the shell off."""
    plan = TurnPlan(prompt="u", ctx=RouteContext(tag=BUILDER), system="s", model="sonnet", effort="high", run_tools=ready(folders))
    assert plan.shell is False and "Bash" not in plan.run_tools.tools and plan.run_tools.confined
    argv = list(ClaudeConnector(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work")).build_command(plan).argv)
    assert value(argv, "--tools") == FILE_TOOLS
    untagged = TurnPlan(prompt="u", ctx=RouteContext(), model="sonnet", effort="high", run_tools=ready(folders))
    assert "Bash" not in untagged.run_tools.tools, "builder tools make it a builder call, whatever its tag says"


def test_an_unfenced_shell_never_passes_the_plan_even_where_the_probe_is_open(folders, opened):
    for given in (ready(folders, sandbox=False, sandbox_ready=False), ready(folders, sandbox_ready=False)):
        assert "Bash" not in TurnPlan(prompt="u", ctx=RouteContext(tag=BUILDER), run_tools=given).run_tools.tools


def test_no_environment_variable_opens_it(folders, closed, monkeypatch):
    for name in ("SUTRA_BUILDER_SHELL", "SUTRA_WORKER_SANDBOX", "J2_SANDBOX", "J2_AGENT_TOOLS"):
        monkeypatch.setenv(name, "1")
    assert builder_shell.closed() is True and "Bash" not in builder_shell.hold_grant(ready(folders)).tools


# ---- a builder in the owner's folder (no builder tools: the section path, a project's report) -------------------------------------------------

@pytest.mark.parametrize("edit", [True, False])
def test_a_builder_in_the_owners_folder_gets_no_git_commands_either(fake, tmp_path, closed, edit):
    owner = tmp_path / "owner"
    owner.mkdir()
    tag = BUILDER.model_copy(update={"workspace": "edit" if edit else "read"})
    argv, said, _ = call(fake, tmp_path, "claude", tag, folder=Store(owner, edit))
    assert "Bash" not in value(argv, "--tools").split(",") and "Bash" not in value(argv, "--allowedTools")
    assert "Bash" in value(argv, "--disallowedTools").split(",")
    assert ("Edit" in value(argv, "--tools").split(",")) is edit
    assert "git state" not in said and ("cannot run any command" if edit else "cannot run a command") in said


def test_audit_and_the_owners_chat_keep_their_git_reads(fake, tmp_path, closed):
    """Not a builder's call: unchanged (what these can read is reported, not changed here)."""
    owner = tmp_path / "owner"
    owner.mkdir()
    argv, said, _ = call(fake, tmp_path, "claude", AUDIT.model_copy(update={"workspace": "inspect", "team_workspace": "edit"}), folder=Store(owner, True))
    assert "Bash" in value(argv, "--tools").split(",") and "Bash(git diff:*)" in value(argv, "--allowedTools")
    assert "no builder can run a command here" in said, "but it is told what the builders can do"
    chat = TurnPlan(prompt="u", ctx=RouteContext(tag=CallTag(purpose="chat")), model="sonnet", folder=Folder(str(owner), edit=True), oneshot=False, provider_session_id="x")
    assert chat.shell is True and chat.folder.commands is True


def test_with_the_probe_open_a_builder_in_the_folder_is_as_before(fake, tmp_path, opened):
    owner = tmp_path / "owner"
    owner.mkdir()
    argv, said, _ = call(fake, tmp_path, "claude", BUILDER.model_copy(update={"workspace": "edit"}), folder=Store(owner, True))
    assert "Bash" in value(argv, "--tools").split(",") and "git state (status, diff, log, show)" in said
    assert grounding_text(Folder(str(owner), team="edit")).count("git status, diff, log and show") == 1


# ---- Codex: its program brings its own shell ------------------------------------------------------------------------------------

def test_a_codex_builder_call_is_started_with_its_shell_off(fake, tmp_path, closed):
    argv, _, _ = call(fake, tmp_path, "codex", BUILDER)
    assert " ".join(NO_SHELL_FLAGS) in " ".join(argv)
    assert [argv[i + 1] for i, a in enumerate(argv) if a == "--disable"] == ["shell_tool", "unified_exec"] and 'web_search="disabled"' in argv
    asked = [c for c in fake.calls("codex") if c["argv"][:2] == ["features", "list"]]
    assert asked and "--disable" in asked[-1]["argv"], "the program was asked, with those flags, before the call"


def test_a_codex_call_that_is_not_a_builders_and_a_codex_builder_where_the_probe_is_open_are_unchanged(fake, tmp_path, monkeypatch):
    _probe(monkeypatch, lambda platform, *a, **k: False)
    assert "--disable" not in call(fake, tmp_path / "a", "codex", AUDIT)[0]
    _probe(monkeypatch, lambda platform, *a, **k: True)
    assert "--disable" not in call(fake, tmp_path / "b", "codex", BUILDER)[0]


@pytest.mark.parametrize("answer", ["ignores", "removed", "empty", "fails"])
def test_a_codex_that_does_not_confirm_its_shell_is_off_is_not_started(fake, tmp_path, closed, answer):
    fake.set(FAKE_CODEX_FEATURES=answer)
    router = router_of(fake, tmp_path, "codex")
    try:
        with pytest.raises(FlagUnsupportedError):
            router.complete(CompletionRequest(system="s", user="build it", tag=BUILDER))
    finally:
        router.close()
    assert fake.model_calls("codex") == []


def test_a_codex_builder_that_cannot_read_the_folder_without_a_shell_is_told_so(fake, tmp_path, closed):
    owner = tmp_path / "owner"
    owner.mkdir()
    (owner / "AGENTS.md").write_text("PROJECT RULE ONE", encoding="utf-8")
    _, said, _ = call(fake, tmp_path, "codex", BUILDER.model_copy(update={"workspace": "edit"}), folder=Store(owner, True))
    assert "cannot open, list or search the files there" in said and "say that you are blocked" in said
    assert "You can read, list and search" not in said and "PROJECT RULE ONE" in said, "the project's own instructions are still given as text"


# ---- what the engine and the owner are told -------------------------------------------------------------------------------------

def port(tmp_path, **spec):
    base = dict(mock=False, run_id="j2-20261210-000000-ab12", dept_id="web", data_dir=str(tmp_path / "data"))
    return port_from_config(PortSpec(**{**base, **spec}), ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work"))


def test_the_port_says_whether_a_builder_has_a_shell_and_why_not(tmp_path, monkeypatch):
    here = port(tmp_path)
    node = port(tmp_path / "n", node=True, project_id="prj_0123456789ab")
    try:
        _probe(monkeypatch, lambda platform, *a, **k: True)
        assert here.builder_shell(BUILDER) is True and here.builder_shell_note() == ""
        assert node.builder_shell(BUILDER) is False and here.builder_shell(BUILDER.model_copy(update={"node_id": "nd_0123456789ab"})) is False      # D380: a step never had one
        _probe(monkeypatch, lambda platform, *a, **k: False)
        assert here.builder_shell(BUILDER) is False and here.builder_shell_note() == builder_shell.OFF_LINE
    finally:
        here.close()
        node.close()


def test_the_startup_line_says_it(tmp_path, monkeypatch):
    _probe(monkeypatch, lambda platform, *a, **k: False)
    assert builder_tools_line(None, offline=False).endswith(builder_shell.OFF_LINE)
    assert builder_shell.OFF_LINE not in builder_tools_line(None, offline=True)
    _probe(monkeypatch, lambda platform, *a, **k: True)
    assert builder_shell.OFF_LINE not in builder_tools_line(None, offline=False)


def test_a_computer_with_no_sandbox_to_try_is_closed(monkeypatch):
    """Windows: nothing can be probed there, so nothing is shown, so no shell. Nothing is started to find that out."""
    shell_gate._PEERS.clear()
    monkeypatch.setattr(builder_shell.sys, "platform", "win32")
    monkeypatch.setattr(shell_gate.subprocess, "Popen", lambda *a, **k: pytest.fail("a probe was started"))
    assert builder_shell.closed() is True
    shell_gate._PEERS.clear()


def test_the_router_narrows_what_comes_through_ask_too(fake, tmp_path, folders, closed):
    fake.sequence("ok_plain").reply(text="built")
    router = router_of(fake, tmp_path, "claude")
    try:
        router.ask(AskRequest(system="s", user="build it", ctx=RouteContext(tag=BUILDER), run_tools=ready(folders)))
        assert router.tools_for(BUILDER, ready(folders)) == narrow(ready(folders), NARROWEST)
    finally:
        router.close()
    assert value(fake.model_calls("claude")[-1]["argv"], "--tools") == FILE_TOOLS
