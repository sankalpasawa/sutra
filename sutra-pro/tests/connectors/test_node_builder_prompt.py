"""A step's builder is told the truth about its tools (D601, SUT-55 part 1).

The router takes the builder's tools of a step of a project down to file tools (D380, D387: no shell, no web), but J2's own prompt for the builder says to run commands, run the test and use the
network. The router now appends one note to the SYSTEM prompt of such a call, built from the grant it really sends. These tests pin the words, and that the note is in the prompt the CLI is
started with (the real command line, made by the Claude connector, started as the fake CLI); a grant that holds a shell, an ordinary run and a call with no tools are left byte for byte as they were.
"""
from __future__ import annotations

import os
from pathlib import Path

import pytest

from sutra_app.connectors import egress, node_tools
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.node_tools import NodeRights, tool_note
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant

FULL_TOOLS = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")
FULL_ALLOW = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)")
FILE_TOOLS = ("Read", "Write", "Edit", "Glob", "Grep")
NODE_TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")
ENGINE_TEXT = "engine text: you are a builder; run it with exactly: python -m pytest"


def policy():
    return parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4}},
                         "defaults": {"order": ["claude"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2,
                                      "retry_delays_s": [2, 5], "repair_rounds": 2, "max_calls_per_request": 6, "fallback_on_invalid_json": False,
                                      "tool_profile": "none", "idle_timeout_s": 120}, "rules": [], "rates": {}})


def value(argv, flag):
    return argv[argv.index(flag) + 1]


def system_of(argv) -> str:
    """The system prompt the CLI was started with: inline, or the text of the private file it was put in."""
    if "--system-prompt-file" in argv:
        return Path(value(argv, "--system-prompt-file")).read_text(encoding="utf-8")
    return value(argv, "--system-prompt")


@pytest.fixture
def folders(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return os.path.realpath(root / "out"), os.path.realpath(root)


def grant_of(folders, tools=FULL_TOOLS, allow=FULL_ALLOW) -> ToolGrant:
    return ToolGrant(tools=tuple(tools), allow=tuple(allow), cwd=folders[0], root=folders[1], usd=0.5, log_chars=10)


def started(fake, tmp_path, folders, *, rights, tag=NODE_TAG, grant="full", system=ENGINE_TEXT):
    """One call through `Router.complete`; the argv of the program that was started. The system prompt is read while the call's private file still exists."""
    fake.sequence("ok_plain").reply(text="built")
    cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
    router = Router({"claude": ClaudeConnector(cfg)}, policy(), sleep=lambda s: None)
    router.node_rights = rights
    try:
        router.complete(CompletionRequest(system=system, user="build it", tag=tag, run_tools=grant_of(folders) if grant == "full" else grant))
        call, = fake.model_calls("claude")
    finally:
        router.close()
    return call["argv"]


# ---- the pure note ---------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("tools, names, writes, no_web, empty", [
    (FILE_TOOLS, "Read, Glob, Grep, Write, Edit", True, True, False),                    # what a step of a project gets
    (("Read", "Glob", "Grep"), "Read, Glob, Grep", False, True, False),                   # a read-only grant does not claim to write
    (FILE_TOOLS + ("Bash",), "", True, True, True),                                       # a shell: the old text stays true, no note
    (("Read", "Bash", "WebSearch"), "", False, False, True),
    (("Read", "Write", "WebFetch"), "Read, Write", True, False, False),                   # no shell but a web tool: the note does not say there is no web
])
def test_the_note_follows_the_tools_the_grant_holds(folders, tools, names, writes, no_web, empty):
    note = tool_note(grant_of(folders, tools, tools))
    if empty:
        assert note == ""
        return
    assert f"You have file tools only: {names}." in note
    assert "You cannot run any command" in note
    assert ("You can write and edit files only inside your own working folder." in note) is writes
    assert ("You cannot write or edit any file." in note) is (not writes)
    assert ("You have no web search or fetch." in note) is no_web
    assert ("Edit" in names) is ("Edit" in tools)


def test_every_load_bearing_sentence_is_in_the_note(folders):
    note = tool_note(grant_of(folders, FILE_TOOLS, FILE_TOOLS))
    for phrase in ("overrides any line above or in your task", "the host runs it itself after your call", "pass when the host runs them", "Do not say that you ran anything",
                   "checked by the host, not by you", "verified by the owner's real run, not by you", "you have no credential"):
        assert phrase in note, phrase
    for old in ("run it with exactly", "has not passed", "You may use the network"):      # the lines of the engine's prompt it replaces are never repeated
        assert old not in note


def test_the_note_is_plain_text_that_the_egress_scan_leaves_alone(folders):
    for tools in (FILE_TOOLS, ("Read", "Glob", "Grep"), ("Read", "Write", "WebFetch")):
        note = tool_note(grant_of(folders, tools, tools))
        assert egress.scan(note, replace=True)[0] == note and egress.scan(note)[1] == {}
        assert note.isascii() and len(note) < 1400 and "{" not in note and "}" not in note


def test_the_note_is_not_a_field_of_the_grant(folders):
    """The note is made from the grant; nothing is added to it, and narrowing is untouched."""
    assert "system" not in ToolGrant.model_fields and "note" not in ToolGrant.model_fields
    narrowed = node_tools.narrow(grant_of(folders), NodeRights((0, 1), "none"))
    assert narrowed.tools == FILE_TOOLS and tool_note(narrowed) == tool_note(grant_of(folders, FILE_TOOLS, FILE_TOOLS))


# ---- the prompt the builder is started with --------------------------------------------------------------------------------------

@pytest.mark.parametrize("rights", [
    NodeRights((0, 1), "none"),
    NodeRights((0, 1, 2, 3), "git_reads"),
    NodeRights((0, 1, 3, 4), "sandboxed_builder"),               # a level that does not exist in the code: still file tools only (D387)
    NodeRights((0, 1, 2, 3, 4), "shell"),
])
def test_a_narrowed_step_call_carries_the_note_in_the_system_prompt_the_cli_receives(fake, tmp_path, folders, rights):
    argv = started(fake, tmp_path, folders, rights=rights)
    offered = value(argv, "--tools").split(",")
    assert offered == list(FILE_TOOLS) and "Bash" not in offered
    system = system_of(argv)
    assert system == ENGINE_TEXT + "\n\n" + tool_note(grant_of(folders, FILE_TOOLS, FILE_TOOLS))
    assert system.startswith(ENGINE_TEXT) and "You cannot run any command" in system


def test_a_step_with_no_rights_known_is_told_too(fake, tmp_path, folders):
    argv = started(fake, tmp_path, folders, rights=None)               # the node is in the tag: the narrowest list, and the note that says so
    assert "You have file tools only: Read, Glob, Grep, Write, Edit." in system_of(argv)


def test_a_call_with_no_system_text_gets_the_note_alone(fake, tmp_path, folders):
    argv = started(fake, tmp_path, folders, rights=NodeRights((0, 1), "none"), system="")
    assert system_of(argv) == tool_note(grant_of(folders, FILE_TOOLS, FILE_TOOLS))


def test_the_port_of_a_node_adds_the_note_even_when_the_tag_lost_the_node(fake, tmp_path, folders):
    """The router flag, not the tag, decides in a step's own process (as for the narrowing)."""
    from sutra_app.connectors import engine_port
    from sutra_app.engine.port import PortSpec
    fake.sequence("ok_plain").reply(text="built")
    spec = PortSpec(mock=False, connector="claude", run_id="j2-20261120-100000-aaaa", dept_id="web", data_dir=str(tmp_path / "data"), node_tiers=(0, 1, 4), node_commands="git_reads")
    port = engine_port.port_from_config(spec, ConnectorConfig(**fake.config_kwargs(tmp_path)))
    try:
        port.complete(CompletionRequest(system=ENGINE_TEXT, user="build it", tag=CallTag(function="W-1", role="builder"), run_tools=grant_of(folders)))
        call, = fake.model_calls("claude")
    finally:
        port.close()
    assert system_of(call["argv"]).endswith(tool_note(grant_of(folders, FILE_TOOLS, FILE_TOOLS)))


def test_a_call_whose_grant_holds_a_shell_gets_its_system_prompt_unchanged(fake, tmp_path, folders, monkeypatch):
    """The note follows the grant that is sent: were a shell ever offered (a later decision), the old text is true again and nothing is added."""
    monkeypatch.setattr(node_tools, "allowed_tools", lambda rights: (*FILE_TOOLS, "Bash"))
    argv = started(fake, tmp_path, folders, rights=NodeRights((0, 1), "none"))
    assert "Bash" in value(argv, "--tools").split(",")
    assert system_of(argv) == ENGINE_TEXT


def test_an_ordinary_call_is_byte_for_byte_what_the_engine_sent(fake, tmp_path, folders):
    argv = started(fake, tmp_path, folders, rights=None, tag=CallTag(function="W-1", role="builder"))
    assert value(argv, "--tools") == ",".join(FULL_TOOLS)
    assert system_of(argv) == ENGINE_TEXT


def test_a_call_with_no_tools_grant_is_left_alone(fake, tmp_path, folders):
    """A planner or Audit call of a step's process has no builder tools: the note about file tools would be false there."""
    argv = started(fake, tmp_path, folders, rights=NodeRights((0, 1), "none"), grant=None)
    assert system_of(argv) == ENGINE_TEXT and "You have file tools only" not in system_of(argv)


def test_the_note_does_not_change_the_budget_clamp_or_the_tools(fake, tmp_path, folders):
    argv = started(fake, tmp_path, folders, rights=NodeRights((0, 1), "none"))
    assert value(argv, "--max-budget-usd") == "0.5" and value(argv, "--tools") == "Read,Write,Edit,Glob,Grep"
