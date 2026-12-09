"""A builder call that is not a step gets no shell and no web when the sandbox is off (D604).

Without the CLI sandbox nothing fences a command: on native Windows the grant never has it (`llm.sandbox_on() and not winsandbox.is_windows()`), on a Mac
or Linux only with J2_SANDBOX=0 or a sandbox program that is not there. A step of a project was already taken down to the file tools (D380, D386); a call
that is not a step (a follow-up through /api/say, a scheduled run, every run with nodes_v1 off) kept J2's whole list. Now it gets the step's list when the
grant says sandbox false; with the sandbox on it is left as J2 asked. The router reads only `grant.sandbox` and whether the call is a step. Windows is made
here by building the grant with sandbox false, exactly as `llm.py` builds it there. The record of the call names what the program was really started with.
"""
from __future__ import annotations

import json
import os

import pytest

from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.models import ConnectorConfig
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


def grant(folders, sandbox: bool) -> ToolGrant:
    return ToolGrant(tools=FULL_TOOLS, allow=FULL_ALLOW, cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=sandbox)


def started(fake, tmp_path, given: ToolGrant, tag: CallTag, rights=None):
    """The command line the Claude program was started with, and the call's tool record."""
    fake.sequence("ok_plain").reply(text="built")
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    router.node_rights = rights
    try:
        result = router.complete(CompletionRequest(system="s", user="build it", tag=tag, run_tools=given))
    finally:
        router.close()
    return fake.model_calls("claude")[-1]["argv"], result.tool_record


def value(argv, flag):
    return argv[argv.index(flag) + 1]


def test_a_call_that_is_not_a_step_without_the_sandbox_gets_the_file_tools_only(fake, tmp_path, folders):
    """The bug: on main this call was started with Bash and WebFetch(domain:*), unfenced."""
    argv, record = started(fake, tmp_path, grant(folders, sandbox=False), PLAIN_TAG)
    offered = value(argv, "--tools").split(",")
    allowed = value(argv, "--allowedTools").split(" ")
    assert offered == ["Read", "Write", "Edit", "Glob", "Grep"]
    assert allowed == ["Read", "Glob", "Grep", f"Edit(/{folders[0]}/**)", "Edit(./**)"]
    for tool in SHELL_AND_WEB:
        assert tool not in offered and tool not in allowed
    assert json.loads(value(argv, "--settings"))["permissions"]["allow"] == allowed
    assert record["allowed"] == allowed                         # the record says what the program got, not what J2 asked for


def test_the_same_call_is_narrowed_exactly_as_a_step_without_the_sandbox(fake, tmp_path, folders):
    plain, _ = started(fake, tmp_path, grant(folders, sandbox=False), PLAIN_TAG)
    step, _ = started(fake, tmp_path, grant(folders, sandbox=False), NODE_TAG, NodeRights((0, 1), "none"))
    for flag in ("--tools", "--allowedTools", "--settings"):
        assert value(plain, flag) == value(step, flag)


def test_with_the_sandbox_a_call_that_is_not_a_step_keeps_jobs_whole_list(fake, tmp_path, folders):
    argv, record = started(fake, tmp_path, grant(folders, sandbox=True), PLAIN_TAG)
    assert value(argv, "--tools") == ",".join(FULL_TOOLS)
    assert value(argv, "--allowedTools") == " ".join(FULL_ALLOW)
    assert record["allowed"] == list(FULL_ALLOW)


@pytest.mark.parametrize("sandbox", [False, True])
def test_a_step_is_narrowed_as_before_with_or_without_the_sandbox(fake, tmp_path, folders, sandbox):
    argv, record = started(fake, tmp_path, grant(folders, sandbox=sandbox), NODE_TAG, NodeRights((0, 1), "none"))
    allowed = ["Read", "Glob", "Grep", f"Edit(/{folders[0]}/**)", "Edit(./**)"]
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep"
    assert value(argv, "--allowedTools").split(" ") == allowed
    assert record["allowed"] == allowed


def test_the_router_returns_a_sandboxed_plain_grant_as_the_very_same_object(folders):
    router = Router({}, policy(), sleep=lambda s: None)
    given = grant(folders, sandbox=True)
    assert router.tools_for(PLAIN_TAG, given) is given
    assert router.tools_for(PLAIN_TAG, None) is None
    narrowed = router.tools_for(PLAIN_TAG, grant(folders, sandbox=False))
    assert "Bash" not in narrowed.tools and narrowed.sandbox is False


def test_j2s_record_of_the_call_reads_the_grant_the_program_was_started_with():
    """P127 (D604): `_tool_record` writes LAST_META's `allowed` (the connector's report of the narrowed grant) and falls back to J2's own list."""
    from pathlib import Path
    from sutra_app.engine import j2
    src = (Path(__file__).resolve().parents[2] / "sutra_app" / "engine" / "j2.py").read_text(encoding="utf-8")
    assert 'return {"allowed": granted_rules(m, tools),' in src
    asked = {"allow": FULL_ALLOW}
    assert j2.granted_rules({"allowed": ["Read", "Edit(./**)"]}, asked) == ["Read", "Edit(./**)"]
    assert j2.granted_rules({}, asked) == list(FULL_ALLOW)
