"""A builder call that is not a step gets no shell and no web unless the sandbox is on AND ready (D604).

Without the CLI sandbox nothing fences a command: on native Windows the grant never has it (`llm.grant_sandbox_flags`), on a Mac or Linux only with J2_SANDBOX=0
or a sandbox that is on but broken. A step of a project was already taken down to the file tools (D380, D386); a call that is not a step (a follow-up through
/api/say, a scheduled run, every run with nodes_v1 off) kept J2's whole list. Now it gets the step's list unless the grant says the sandbox is on and ready. The router
reads only `grant.sandbox`, `grant.sandbox_ready` and whether the call is a step. `llm.ask` builds both flags from one read of the sandbox state (see
tests/engine/test_llm_builder_grant_sandbox.py, which pins the Windows clause). The record of the call names what the program was really started with.
"""
from __future__ import annotations

import json
import os

import pytest

from sutra_app.connectors.claude import ClaudeConnector, run_tools_settings
from sutra_app.connectors.models import AskRequest, ConnectorConfig, RouteContext
from sutra_app.connectors.node_tools import NodeRights
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant

FULL_TOOLS = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")
FULL_ALLOW = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)")
PLAIN_TAG = CallTag(function="W-1", role="builder")
NODE_TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")
SHELL_AND_WEB = ("Bash", "PowerShell", "WebSearch", "WebFetch", "WebFetch(domain:*)")


def policy():
    return parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4}},
                         "defaults": {"order": ["claude"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2,
                                      "retry_delays_s": [2, 5], "repair_rounds": 2, "max_calls_per_request": 6, "fallback_on_invalid_json": False,
                                      "tool_profile": "none", "idle_timeout_s": 120}, "rules": [], "rates": {}})


@pytest.fixture
def folders(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return os.path.realpath(root / "out"), os.path.realpath(root)


def grant(folders, sandbox: bool, ready=None) -> ToolGrant:
    """`ready` follows `sandbox` unless a test says otherwise: the engine's two facts, `llm.grant_sandbox_flags`."""
    return ToolGrant(tools=FULL_TOOLS, allow=FULL_ALLOW, cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=sandbox,
                     sandbox_ready=sandbox if ready is None else ready)


def started(fake, tmp_path, given: ToolGrant, tag: CallTag, rights=None, *, via_ask=False):
    """The command line the Claude program was started with, and the call's tool record. `via_ask` goes in through `Router.ask`, not `complete`."""
    fake.sequence("ok_plain").reply(text="built")
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    router.node_rights = rights
    try:
        if via_ask:
            record = router.ask(AskRequest(system="s", user="build it", ctx=RouteContext(tag=tag), run_tools=given)).tool_record
        else:
            record = router.complete(CompletionRequest(system="s", user="build it", tag=tag, run_tools=given)).tool_record
    finally:
        router.close()
    return fake.model_calls("claude")[-1]["argv"], record


def value(argv, flag):
    return argv[argv.index(flag) + 1]


NARROWED = ["Read", "Glob", "Grep"]            # then the confined writes, whose rule names the folder


def narrowed_allow(folders):
    return [*NARROWED, f"Edit(/{folders[0]}/**)", "Edit(./**)"]


@pytest.mark.parametrize("sandbox, ready", [(False, False), (True, False), (False, True)], ids=["off", "on-but-not-ready", "ready-without-on"])
def test_a_call_that_is_not_a_step_without_a_ready_sandbox_gets_the_file_tools_only(fake, tmp_path, folders, sandbox, ready):
    """The bug: on main this call was started with Bash and WebFetch(domain:*), unfenced. `on-but-not-ready` is a sandbox that is on and broken (F1)."""
    argv, record = started(fake, tmp_path, grant(folders, sandbox, ready), PLAIN_TAG)
    offered = value(argv, "--tools").split(",")
    allowed = value(argv, "--allowedTools").split(" ")
    assert offered == ["Read", "Write", "Edit", "Glob", "Grep"]
    assert allowed == narrowed_allow(folders)
    for tool in SHELL_AND_WEB:
        assert tool not in offered and tool not in allowed
    assert json.loads(value(argv, "--settings"))["permissions"]["allow"] == allowed
    assert record["allowed"] == allowed                         # the record says what the program got, not what J2 asked for


def test_the_same_call_is_narrowed_exactly_as_a_step_without_the_sandbox(fake, tmp_path, folders):
    plain, _ = started(fake, tmp_path, grant(folders, sandbox=False), PLAIN_TAG)
    step, _ = started(fake, tmp_path, grant(folders, sandbox=False), NODE_TAG, NodeRights((0, 1), "none"))
    for flag in ("--tools", "--allowedTools", "--settings"):
        assert value(plain, flag) == value(step, flag)


def test_with_a_ready_sandbox_a_call_that_is_not_a_step_keeps_jobs_whole_list(fake, tmp_path, folders):
    argv, record = started(fake, tmp_path, grant(folders, sandbox=True), PLAIN_TAG)
    assert value(argv, "--tools") == ",".join(FULL_TOOLS)
    assert value(argv, "--allowedTools") == " ".join(FULL_ALLOW)
    assert record["allowed"] == list(FULL_ALLOW)


@pytest.mark.parametrize("sandbox", [False, True])
def test_a_step_is_narrowed_as_before_with_or_without_the_sandbox(fake, tmp_path, folders, sandbox):
    argv, record = started(fake, tmp_path, grant(folders, sandbox=sandbox), NODE_TAG, NodeRights((0, 1), "none"))
    allowed = narrowed_allow(folders)
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep"
    assert value(argv, "--allowedTools").split(" ") == allowed
    assert record["allowed"] == allowed


def test_the_router_returns_a_ready_plain_grant_as_the_very_same_object(folders):
    router = Router({}, policy(), sleep=lambda s: None)
    given = grant(folders, sandbox=True)
    assert router.tools_for(PLAIN_TAG, given) is given
    assert router.tools_for(PLAIN_TAG, None) is None
    narrowed = router.tools_for(PLAIN_TAG, grant(folders, sandbox=False))
    assert "Bash" not in narrowed.tools and narrowed.sandbox is False


def test_a_grant_that_says_nothing_about_readiness_is_not_ready(folders):
    """A grant built the old way (`sandbox=True` and no `sandbox_ready`) is narrowed: fail closed, not open."""
    router = Router({}, policy(), sleep=lambda s: None)
    old_way = ToolGrant(tools=FULL_TOOLS, allow=FULL_ALLOW, cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=True)
    assert old_way.sandbox_ready is False
    assert "Bash" not in router.tools_for(PLAIN_TAG, old_way).tools


@pytest.mark.parametrize("sandbox, ready, offered", [(False, False, "Read,Write,Edit,Glob,Grep"), (True, False, "Read,Write,Edit,Glob,Grep"), (True, True, ",".join(FULL_TOOLS))])
def test_router_ask_narrows_the_grant_just_as_complete_does(fake, tmp_path, folders, sandbox, ready, offered):
    """F7: `Router.ask` is a way in too; a builder grant that comes through it is not left as it came."""
    argv, _ = started(fake, tmp_path, grant(folders, sandbox, ready), PLAIN_TAG, via_ask=True)
    assert value(argv, "--tools") == offered
    via_complete, _ = started(fake, tmp_path, grant(folders, sandbox, ready), PLAIN_TAG)
    for flag in ("--tools", "--allowedTools", "--settings"):
        assert value(argv, flag) == value(via_complete, flag)


# ---- the sandbox is a decision, not a probe: the CLI is told to refuse to start without it (F1) ----------------------------------

def test_a_call_offered_a_shell_is_not_started_when_the_cli_cannot_start_its_sandbox(folders):
    settings = run_tools_settings(grant(folders, sandbox=True))
    assert settings["sandbox"]["failIfUnavailable"] is True and settings["sandbox"]["enabled"] is True


def test_a_call_with_the_file_tools_only_is_not_failed_for_a_sandbox_it_does_not_use(folders):
    """A step (file tools only) with the sandbox on is started exactly as before: no new key."""
    file_only = grant(folders, sandbox=True).model_copy(update={"tools": ("Read", "Edit", "Grep"), "allow": ("Read", "Grep", "Edit(./**)")})
    assert "failIfUnavailable" not in run_tools_settings(file_only)["sandbox"]
    assert "sandbox" not in run_tools_settings(grant(folders, sandbox=False))


def test_the_whole_list_of_a_ready_sandbox_goes_out_with_that_setting(fake, tmp_path, folders):
    argv, _ = started(fake, tmp_path, grant(folders, sandbox=True), PLAIN_TAG)
    assert json.loads(value(argv, "--settings"))["sandbox"]["failIfUnavailable"] is True


# ---- the record says what was granted (F5) ------------------------------------------------------------------------------------------

def test_the_record_says_the_tools_offered_and_whether_the_sandbox_was_asked_for(fake, tmp_path, folders):
    _, whole = started(fake, tmp_path, grant(folders, sandbox=True), PLAIN_TAG)
    _, cut = started(fake, tmp_path, grant(folders, sandbox=False), PLAIN_TAG)
    assert (whole["offered"], whole["sandboxed"]) == (list(FULL_TOOLS), True)
    assert (cut["offered"], cut["sandboxed"]) == (["Read", "Write", "Edit", "Glob", "Grep"], False)
    assert whole["allowed"] != cut["allowed"]                      # two rows with the same rules and a different fence can no longer look alike


# ---- narrowing keeps no rule that reaches outside the folder (F8) -------------------------------------------------------------------

@pytest.mark.parametrize("rule", ["Read(//**)", "Read(//etc/**)", "Read(~/.ssh/**)", "Read(../x/**)", "Grep(C:/Users/**)", "Read(a/../../b)"])
def test_a_read_rule_that_names_a_place_outside_the_folder_is_not_kept(folders, rule):
    from sutra_app.connectors.node_tools import narrow
    from sutra_app.orchestrator.builder_rights import NARROWEST
    given = grant(folders, sandbox=False).model_copy(update={"allow": (rule, *FULL_ALLOW)})
    kept = narrow(given, NARROWEST).allow
    assert rule not in kept and rule.split("(")[0] in kept         # the tool keeps its plain rule, which `blockReadsOutsideWorkingDirectories` bounds


@pytest.mark.parametrize("rule", ["Read(./docs/**)", "Read(docs/*.md)", "Read(/docs/**)", "Grep(src/**)"])
def test_a_rule_inside_the_folder_is_kept(folders, rule):
    from sutra_app.connectors.node_tools import narrow
    from sutra_app.orchestrator.builder_rights import NARROWEST
    given = grant(folders, sandbox=False).model_copy(update={"allow": (rule, *FULL_ALLOW)})
    assert rule in narrow(given, NARROWEST).allow
