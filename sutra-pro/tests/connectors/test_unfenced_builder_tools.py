"""A builder call that is not a step gets the file tools only unless the sandbox is on AND ready (D604; a ready call keeps the web, the sandbox fences commands and not WebFetch).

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
from sutra_app.connectors.tools.page_tools import TOOL as PAGE_CHECK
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


def rules(argv):
    """The grant's rules on the command line: what follows page_check, which every tools call is given first (D750)."""
    page_check, *allowed = value(argv, "--allowedTools").split(" ")
    assert page_check == PAGE_CHECK
    return allowed


NARROWED = ["Read", "Glob", "Grep"]            # then the confined writes, whose rule names the folder


def narrowed_allow(folders):
    return [*NARROWED, f"Edit(/{folders[0]}/**)", "Edit(./**)"]


@pytest.mark.parametrize("sandbox, ready", [(False, False), (True, False), (False, True)], ids=["off", "on-but-not-ready", "ready-without-on"])
def test_a_call_that_is_not_a_step_without_a_ready_sandbox_gets_the_file_tools_only(fake, tmp_path, folders, sandbox, ready):
    """The bug: on main this call was started with Bash and WebFetch(domain:*), unfenced. `on-but-not-ready` is a sandbox that is on and broken (F1)."""
    argv, record = started(fake, tmp_path, grant(folders, sandbox, ready), PLAIN_TAG)
    offered = value(argv, "--tools").split(",")
    allowed = rules(argv)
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
    assert rules(argv) == list(FULL_ALLOW)
    assert record["allowed"] == list(FULL_ALLOW)


def test_a_step_without_a_ready_sandbox_is_narrowed_as_before(fake, tmp_path, folders):
    argv, record = started(fake, tmp_path, grant(folders, sandbox=False), NODE_TAG, NodeRights((0, 1), "none"))
    allowed = narrowed_allow(folders)
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep"
    assert rules(argv) == allowed
    assert record["allowed"] == allowed


def test_a_step_with_a_ready_sandbox_keeps_the_whole_list_as_any_run_does(fake, tmp_path, folders):
    """D649 (R-1): a step is fenced by the sandbox, as an ordinary run is (D604), not narrowed to the file tools."""
    argv, record = started(fake, tmp_path, grant(folders, sandbox=True), NODE_TAG, NodeRights((0, 1), "none"))
    assert value(argv, "--tools") == ",".join(FULL_TOOLS) and record["allowed"] == list(FULL_ALLOW)
    assert json.loads(value(argv, "--settings"))["sandbox"]["failIfUnavailable"] is True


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
    """A step (taken down to the file tools by the router) with the sandbox on is started exactly as before: no new key."""
    file_only = grant(folders, sandbox=True).model_copy(update={"tools": ("Read", "Edit", "Grep"), "allow": ("Read", "Grep", "Edit(./**)"), "confined": True})
    assert "failIfUnavailable" not in run_tools_settings(file_only)["sandbox"]
    assert "sandbox" not in run_tools_settings(grant(folders, sandbox=False))


# ---- what a call holds is a fact the router sets, not a reading of tool names (D619) --------------------------------------------------

def test_the_file_tools_are_named_in_one_place():
    from sutra_app.connectors import workdir
    from sutra_app.orchestrator import builder_rights
    assert workdir.EDIT_TOOLS is builder_rights.WRITE_TOOLS
    assert set(workdir.READ_TOOLS) | set(workdir.EDIT_TOOLS) == {*builder_rights.READ_TOOLS, *builder_rights.LISTING_TOOLS, *builder_rights.WRITE_TOOLS}      # what a chat is given: none left out
    assert "LS" in builder_rights.LISTING_TOOLS and "LS" not in builder_rights.READ_TOOLS         # a step is not offered it (as before), but it is a tool the program runs itself
    assert not hasattr(builder_rights, "FILE_TOOLS"), "no list that sorts a grant's tools by name (D619)"


def test_the_settings_builder_reads_no_tool_name():
    """D619, a guard that the sort cannot come back as a list: `run_tools_settings` holds no quoted name of a tool and no list of them."""
    import inspect
    body = inspect.getsource(run_tools_settings)
    assert "FILE_TOOLS" not in body
    for name in ("Read", "Glob", "Grep", "LS", "Edit", "MultiEdit", "Write", "Bash", "WebFetch", "WebSearch"):
        assert f'"{name}"' not in body and f"'{name}'" not in body, name


@pytest.mark.parametrize("names", [("Read",), ("ReadFile", "WriteFile"), ("Bash",), ("Anything", "At", "All")])
def test_a_confined_call_is_never_failed_whatever_its_tools_are_called(folders, names):
    """The fact decides, not the word: a differently named tool of a call the router confined gets the settings a file tool gets."""
    given = grant(folders, sandbox=True).model_copy(update={"tools": names, "allow": names, "confined": True})
    assert "failIfUnavailable" not in run_tools_settings(given)["sandbox"]


@pytest.mark.parametrize("names", [("Read",), ("Read", "Edit", "Write"), ("Glob",), ("Bash",), ("Read", "WebFetch"), ("Task",)])
def test_a_call_that_is_not_confined_is_failed_without_a_sandbox_backend_even_when_it_holds_file_tools_only(folders, names):
    """A grant that says nothing about it is not confined (fail closed): a form's own file-only list, that the router did not narrow, gets the key too."""
    given = grant(folders, sandbox=True).model_copy(update={"tools": names, "allow": names})
    assert given.confined is False
    assert run_tools_settings(given)["sandbox"]["failIfUnavailable"] is True


@pytest.mark.parametrize("tools", [FULL_TOOLS, ("Read", "Bash", "WebFetch"), ("Bash",)])
def test_the_router_confines_every_grant_it_narrows_and_only_those(folders, tools, monkeypatch):
    from sutra_app.engine import winsandbox
    monkeypatch.setattr(winsandbox, "is_windows", lambda: False)      # a sandbox that is on but not ready: macOS or Linux (on Windows the web tools stay, D684)
    router = Router({}, policy(), sleep=lambda s: None)
    given = ToolGrant(tools=tools, allow=tools, cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=True, sandbox_ready=True)
    assert router.tools_for(PLAIN_TAG, given) is given and given.confined is False               # a ready sandbox keeps the whole list: not confined
    assert router.tools_for(NODE_TAG, given) is given                                           # D649: a step too
    narrowed = router.tools_for(NODE_TAG, given.model_copy(update={"sandbox_ready": False}))
    assert narrowed.confined is True and "Bash" not in narrowed.tools
    assert "failIfUnavailable" not in run_tools_settings(narrowed)["sandbox"]
    unready = router.tools_for(PLAIN_TAG, given.model_copy(update={"sandbox_ready": False}))
    assert unready.confined is True and "failIfUnavailable" not in run_tools_settings(unready)["sandbox"]


def test_a_step_through_the_connector_carries_no_failure_key_and_a_ready_call_does(fake, tmp_path, folders):
    unready = grant(folders, sandbox=True).model_copy(update={"sandbox_ready": False})      # D649: a ready step keeps the shell, so it fails closed too
    step, _ = started(fake, tmp_path, unready, NODE_TAG, NodeRights((0, 1), "none"))
    assert "failIfUnavailable" not in json.loads(value(step, "--settings"))["sandbox"]


@pytest.mark.parametrize("name", ["Bash", "PowerShell", "WebFetch", "WebSearch", "NotebookEdit", "Task"])
def test_any_other_tool_does(folders, name):
    other = grant(folders, sandbox=True).model_copy(update={"tools": ("Read", name), "allow": ("Read", name)})
    assert run_tools_settings(other)["sandbox"]["failIfUnavailable"] is True


def test_the_whole_list_of_a_ready_sandbox_goes_out_with_that_setting(fake, tmp_path, folders):
    argv, _ = started(fake, tmp_path, grant(folders, sandbox=True), PLAIN_TAG)
    assert json.loads(value(argv, "--settings"))["sandbox"]["failIfUnavailable"] is True


def test_a_ready_call_that_is_not_a_step_can_neither_write_nor_read_the_sandbox_runtimes_own_temp_folder(fake, tmp_path, folders):
    """SUT-73: the sandbox runtime leaves /tmp/claude writable by default; a non-step call that keeps the shell is fenced off it both ways,
    with the very list a real run uses (`j2.SANDBOX_DENY_WRITE`), not a second one."""
    from sutra_app.engine.j2 import SANDBOX_DENY_WRITE
    argv, _ = started(fake, tmp_path, grant(folders, sandbox=True), PLAIN_TAG)
    fs = json.loads(value(argv, "--settings"))["sandbox"]["filesystem"]
    assert SANDBOX_DENY_WRITE == ("/tmp/claude", "/private/tmp/claude")
    assert set(SANDBOX_DENY_WRITE) <= set(fs["denyWrite"])
    assert set(SANDBOX_DENY_WRITE) <= set(fs["denyRead"])


def test_a_step_with_the_file_tools_only_gets_no_new_denials(folders):
    """SUT-73 changes only a call that is not confined (D619); a confined call's settings (a step) stay as they were (D612 owns the step's shell)."""
    file_only = grant(folders, sandbox=True).model_copy(update={"tools": ("Read", "Edit", "Grep"), "allow": ("Read", "Grep", "Edit(./**)"), "confined": True})
    fs = run_tools_settings(file_only)["sandbox"]["filesystem"]
    assert "denyWrite" not in fs and "/tmp/claude" not in fs["denyRead"]


# ---- the record says what was granted (F5)------------------------------------------------------------------------------------------

def test_the_record_says_the_tools_offered_and_whether_the_sandbox_was_asked_for(fake, tmp_path, folders):
    _, whole = started(fake, tmp_path, grant(folders, sandbox=True), PLAIN_TAG)
    _, cut = started(fake, tmp_path, grant(folders, sandbox=False), PLAIN_TAG)
    assert (whole["offered"], whole["sandboxed"]) == (list(FULL_TOOLS), True)
    assert (cut["offered"], cut["sandboxed"]) == (["Read", "Write", "Edit", "Glob", "Grep"], False)
    assert whole["allowed"] != cut["allowed"]                      # two rows with the same rules and a different fence can no longer look alike


# ---- narrowing keeps only a rule whose path is spelled relative to the folder (F8; deny by default) -----------------------------------

NOT_RELATIVE = [
    "Read(//**)", "Read(//etc/**)", "Read(~/.ssh/**)", "Read(../x/**)", "Grep(C:/Users/**)", "Read(a/../../b)",      # the spellings of the first rule
    "Read(\\\\srv\\share\\x)", "Read(\\\\?\\C:\\x)", "Read(//srv/share/x)", "Read(\\\\)",                     # a UNC path, the extended-length form, a UNC path spelled with slashes
    "Read($HOME/x)", "Read(${HOME}/x)", "Read($HOME/..)", "Read(%USERPROFILE%/x)", "Read(%USERPROFILE%\\x)",               # a variable
    "Read(file:///etc/passwd)", "Read(file:x)", "Read(http://host/x)",                                                      # a URL
    "Read(//etc/**)x", "Read(//etc/**) ", "Read(x) y", "Read(./x)(//etc/**)", "Read(./x) (//etc/**)", "Read(./x)//etc)",    # text after the closing parenthesis, a second rule
    "Read(/docs/**)", "Read(\\docs)", "Read(/)", "Read(.\\..\\x)", "Read(x\\..\\..\\y)", "Read(..)", "Read(~)", "Read()", "Read( )", "Read(a;b)", "Read(a\x00b)", "Read(\u2215etc)",
    "Read(./x",                                                                                                              # not closed
    "Read(.. /x)", "Read(a/.. /b)", "Read(a/ ../b)", "Read(./x/.. )", "Read(a\\.. \\b)",                                   # a `..` step with a space at its end or its start: a program that trims it reads `..`
    "Read({/etc/passwd,x})", "Read(./{..,x}/y)", "Read(./x/{..}/y)", "Read(docs/*.{md,txt})",                              # a brace list: a step inside it is no step the `..` test sees (D604 review)
]


@pytest.mark.parametrize("rule", NOT_RELATIVE)
def test_a_read_rule_whose_path_is_not_spelled_relative_is_not_kept(folders, rule):
    from sutra_app.connectors.node_tools import narrow
    from sutra_app.orchestrator.builder_rights import NARROWEST
    given = grant(folders, sandbox=False).model_copy(update={"allow": (rule, *FULL_ALLOW)})
    kept = narrow(given, NARROWEST).allow
    assert rule not in kept and rule.split("(")[0].strip() in kept         # the tool keeps its plain rule, which `blockReadsOutsideWorkingDirectories` bounds


@pytest.mark.parametrize("rule", NOT_RELATIVE)
def test_the_relative_test_itself_says_no_to_each_of_them(rule):
    from sutra_app.connectors import node_tools
    assert node_tools._stays_inside(rule) is False


def test_a_tool_name_with_no_pattern_stays():
    from sutra_app.connectors import node_tools
    assert node_tools._stays_inside("Read") is True


@pytest.mark.parametrize("rule", ["Read(./docs/**)", "Read(docs/*.md)", "Grep(src/**)", "Read(.\\docs\\*.md)", "Read(**/*.py)", "Read(docs/a b/c-d_e.txt)", "Read(*)", "Read(./**)"])
def test_a_rule_inside_the_folder_is_kept(folders, rule):
    from sutra_app.connectors.node_tools import narrow
    from sutra_app.orchestrator.builder_rights import NARROWEST
    given = grant(folders, sandbox=False).model_copy(update={"allow": (rule, *FULL_ALLOW)})
    assert rule in narrow(given, NARROWEST).allow
