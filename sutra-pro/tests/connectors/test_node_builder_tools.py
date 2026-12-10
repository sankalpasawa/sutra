"""A step's builder tools are never wider than its grant (D380).

J2's builder asks for the whole Claude tool list. For an ordinary run that stays. For a call whose tag names a node of a project the router takes it down to what the node's frozen
grant allows, before the program is started: the real command line (made by the Claude connector, started as the fake CLI) carries the narrowed list, and an ordinary call carries
the full one. Codex runs no builder tools at all; what it can and cannot do is pinned at the end.
"""
from __future__ import annotations

import json
import os

import pytest

from sutra_app.connectors import node_tools
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.codex import CodexConnector
from sutra_app.connectors.errors import NoProviderError
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.node_tools import NARROWEST, NodeRights
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.connectors.workroot import default_work_root
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant

pytestmark = pytest.mark.usefixtures("peers_unreadable")      # these test the other conditions of the shell (D612); the key probe has its own tests

FULL_TOOLS = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")
FULL_ALLOW = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)")
NODE_TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")


def policy():
    return parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4},
                                                     "codex": {"model": "gpt-5.6-luna", "max_concurrency": 2, "sandbox": "read-only"}},
                         "defaults": {"order": ["claude", "codex"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2,
                                      "retry_delays_s": [2, 5], "repair_rounds": 2, "max_calls_per_request": 6, "fallback_on_invalid_json": False,
                                      "tool_profile": "none", "idle_timeout_s": 120}, "rules": [], "rates": {}})


def value(argv, flag):
    return argv[argv.index(flag) + 1]


@pytest.fixture
def folders(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return os.path.realpath(root / "out"), os.path.realpath(root)


def builder_grant(folders, sandbox: bool = False) -> ToolGrant:
    return ToolGrant(tools=FULL_TOOLS, allow=FULL_ALLOW, cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=sandbox, sandbox_ready=sandbox)


def rig(fake, tmp_path, rights, *names):
    cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
    makers = {"claude": lambda: ClaudeConnector(cfg), "codex": lambda: CodexConnector(cfg, sandbox="read-only")}
    router = Router({n: makers[n]() for n in (names or ("claude",))}, policy(), sleep=lambda s: None)
    router.node_rights = rights
    return router


def run(router, grant, tag):
    return router.complete(CompletionRequest(system="s", user="build it", tag=tag, run_tools=grant))


def command_of(fake):
    call, = fake.model_calls("claude")
    return call["argv"]


# ---- the command line the program is started with ------------------------------------------------------------------------------------

def test_a_step_with_the_default_grant_is_started_with_reads_and_writes_in_its_own_folder_only(fake, tmp_path, folders):
    fake.sequence("ok_plain").reply(text="built")
    router = rig(fake, tmp_path, NodeRights((0, 1), "none"))
    try:
        run(router, builder_grant(folders), NODE_TAG)
        argv = command_of(fake)
    finally:
        router.close()
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep"
    allowed = value(argv, "--allowedTools").split(" ")
    assert allowed == ["Read", "Glob", "Grep", f"Edit(/{folders[0]}/**)", "Edit(./**)"]
    for tool in ("Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)"):
        assert tool not in value(argv, "--tools").split(",") and tool not in allowed
    settings = json.loads(value(argv, "--settings"))
    assert settings["permissions"]["allow"] == allowed and settings["permissions"]["blockReadsOutsideWorkingDirectories"] is True


def test_an_ordinary_call_keeps_the_whole_list(fake, tmp_path, folders):
    """No node in the tag and a router that was not made for a node, with the sandbox: byte for byte what J2 asked for (without it, D604: the file tools only)."""
    for rights in (None,):
        fake.sequence("ok_plain").reply(text="built")
        router = rig(fake, tmp_path, rights)
        try:
            run(router, builder_grant(folders, sandbox=True), CallTag(function="W-1", role="builder"))
        finally:
            router.close()
        argv = fake.model_calls("claude")[-1]["argv"]
        assert value(argv, "--tools") == ",".join(FULL_TOOLS)
        assert value(argv, "--allowedTools") == " ".join(FULL_ALLOW)
        assert json.loads(value(argv, "--settings"))["permissions"]["allow"] == list(FULL_ALLOW)


def test_a_step_whose_rights_are_not_known_gets_the_narrowest_list(fake, tmp_path, folders):
    fake.sequence("ok_plain").reply(text="built")
    router = rig(fake, tmp_path, None)
    try:
        run(router, builder_grant(folders), NODE_TAG)
        argv = command_of(fake)
    finally:
        router.close()
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep" and "Bash" not in value(argv, "--allowedTools")


@pytest.mark.parametrize("rights", [
    NodeRights((0, 1, 2, 3), "git_reads"),                          # tier 3 is the four git reads of the owner's folder, not a shell
    NodeRights((0, 1, 2, 3, 4), "git_reads"),                       # tier 4 is "Read GitHub, read only": it opens NO web tool (D386)
    NodeRights((0, 1, 3, 4), "sandboxed_builder"),                  # a level that does not exist: whatever a stored grant says, there is no shell level in the code (D387, m8)
    NodeRights((0, 1, 2, 3, 4), "shell"),
])
def test_no_grant_opens_the_shell_or_the_web_for_a_builder_call(fake, tmp_path, folders, rights):
    fake.sequence("ok_plain").reply(text="built")
    router = rig(fake, tmp_path, rights)
    try:
        run(router, builder_grant(folders), NODE_TAG)
        argv = command_of(fake)
    finally:
        router.close()
    offered = value(argv, "--tools").split(",")
    allowed = value(argv, "--allowedTools").split(" ")
    assert offered == ["Read", "Write", "Edit", "Glob", "Grep"]
    for name in ("Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)"):
        assert name not in offered and name not in allowed and not any(a.startswith(name + "(") for a in allowed if name != "WebFetch(domain:*)")


# ---- the pure rule -------------------------------------------------------------------------------------------------------------

def test_a_tool_the_rule_does_not_name_is_never_offered(folders):
    odd = ToolGrant(tools=("Read", "Task", "TodoWrite", "mcp__x"), allow=("Read", "Task"), cwd=folders[0], root=folders[1], usd=0.5, log_chars=10)
    narrowed = node_tools.narrow(odd, NodeRights((0, 1, 2, 3, 4), "git_reads"))
    assert narrowed.tools == ("Read",) and narrowed.allow == ("Read",)


def test_the_narrowed_grant_is_a_copy_and_the_engines_own_is_untouched(folders):
    grant = builder_grant(folders)
    narrowed = node_tools.narrow(grant, NARROWEST)
    assert grant.tools == FULL_TOOLS and grant.allow == FULL_ALLOW
    assert (narrowed.cwd, narrowed.root, narrowed.usd, narrowed.log_chars, narrowed.sandbox) == (grant.cwd, grant.root, grant.usd, grant.log_chars, grant.sandbox)


def test_the_words_of_the_grant_line_are_true_for_each_case_and_no_shell_level_exists_in_the_code():
    from sutra_app.orchestrator import builder_rights
    assert not hasattr(builder_rights, "SHELL_LEVELS") and not hasattr(builder_rights, "owner_words") and not hasattr(NodeRights(), "shell")
    assert node_tools.words(NARROWEST) == "own folder; shell if verified; no web"      # D612: a condition, never a claim that a shell exists
    assert node_tools.words(NodeRights((0, 1, 4), "none")) == "own folder; shell if verified; no web"


# ---- D592, D612: the shell, only when the host verified the call ------------------------------------------------------------------------

def sandboxed_grant(folders) -> ToolGrant:
    return builder_grant(folders).model_copy(update={"sandbox": True, "sandbox_ready": True})


@pytest.mark.parametrize("rights", [NARROWEST, NodeRights((0, 1), "none"), NodeRights((0, 1, 2, 3, 4), "git_reads")])
def test_a_verified_step_gets_the_shell_marked_confined_and_still_no_web(folders, rights):
    """D592 (SUT-55): a builder whose shell the host verified may run commands, so it can run the tests of what it writes. The web stays closed, and so does the network the
    sandbox opens only for a WebFetch domain rule: no such rule survives. D612: the grant is marked `confined_shell`, the one fact the connector keys its shell settings on."""
    narrowed = node_tools.narrow(sandboxed_grant(folders), rights, shell_ok=True)
    assert narrowed.tools == ("Read", "Write", "Edit", "Glob", "Grep", "Bash") and narrowed.confined_shell is True
    assert narrowed.confined is False, "D619 x D612: a call that kept a shell is not the file-tools-only call `confined` means (its shell is fenced by the sandbox)"
    assert "Bash" in narrowed.allow and narrowed.sandbox is True
    for name in ("WebSearch", "WebFetch"):
        assert name not in narrowed.tools and not any(a.split("(", 1)[0] == name for a in narrowed.allow)


@pytest.mark.parametrize("sandbox,ready", [(False, False), (True, False), (True, True)])
def test_a_sandboxed_grant_alone_never_gets_the_shell(folders, sandbox, ready):
    """D612: `ToolGrant.sandbox` (even `sandbox_ready`) is not the verdict; only `shell_ok` is. D592 offered the shell on `sandbox` alone."""
    grant = builder_grant(folders).model_copy(update={"sandbox": sandbox, "sandbox_ready": ready})
    for rights in (NARROWEST, NodeRights((0, 1, 2, 3, 4), "shell")):
        narrowed = node_tools.narrow(grant, rights)
        assert "Bash" not in narrowed.tools and "Bash" not in narrowed.allow and narrowed.confined_shell is False and narrowed.confined is True      # D619: no shell kept, so only the rights table's tools


def test_a_grant_whose_engine_list_never_had_the_shell_does_not_gain_one(folders):
    odd = ToolGrant(tools=("Read", "Write"), allow=("Read", "Write"), cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=True, sandbox_ready=True)
    narrowed = node_tools.narrow(odd, NARROWEST, shell_ok=True)
    assert "Bash" not in narrowed.tools and narrowed.confined_shell is False and narrowed.confined is True


def test_a_step_with_a_verified_shell_is_started_with_confined_settings(fake, tmp_path, folders, monkeypatch):
    """The real command line: the shell is offered and allowed, and the settings are the confined ones (`failIfUnavailable`, no network, the read fence), not today's."""
    from sutra_app.connectors import claude as claude_module, shell_gate
    monkeypatch.setattr(claude_module, "program_knows", lambda exe, keys: True)
    monkeypatch.setattr(claude_module, "program_accepts", lambda exe, settings, env=None: True)
    fake.sequence("ok_plain").reply(text="built")
    fake.vars["FAKE_LOG_ENV"] = "CLAUDE_CODE_TMPDIR"
    router = rig(fake, tmp_path, NodeRights((0, 1), "none"))
    router.shell_facts = lambda: shell_gate.ShellFacts(platform="darwin", killed=False, j2_sandbox=None, backend=True, program=True, managed_policy=False, peers_hidden=True)
    router.shell_accepts = lambda grant: True
    try:
        run(router, sandboxed_grant(folders), NODE_TAG)
        argv = command_of(fake)
    finally:
        router.close()
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep,Bash"
    allowed = value(argv, "--allowedTools").split(" ")
    assert "Bash" in allowed and not any(a.startswith("WebFetch") or a == "WebSearch" for a in allowed)
    settings = json.loads(value(argv, "--settings"))
    sandbox = settings["sandbox"]
    assert sandbox["enabled"] is True and sandbox["failIfUnavailable"] is True and sandbox["allowUnsandboxedCommands"] is False
    assert sandbox["network"] == {"strictAllowlist": True, "allowedDomains": []} and settings["permissions"]["deny"] == ["WebFetch", "WebSearch"]
    # the program's temp folder of this call (review round 9): the one the program was told of, allowed beside the builder's own folder, and gone after the call
    call_tmp = fake.model_calls("claude")[0]["env_values"]["CLAUDE_CODE_TMPDIR"]
    assert os.path.dirname(call_tmp) == os.path.realpath("/tmp") and os.path.basename(call_tmp).startswith("sp-") and not os.path.exists(call_tmp)
    assert sandbox["filesystem"]["allowWrite"] == [folders[0], call_tmp] == sandbox["filesystem"]["allowRead"]
    assert "~/" in sandbox["filesystem"]["denyRead"] and os.path.realpath("/tmp") in sandbox["filesystem"]["denyRead"]
    # the connector hands the settings ITS OWN work root and data folder (not the defaults): a configured, non-default work root must be unreadable from the shell too
    cfg = fake.config_kwargs(tmp_path)
    denied = sandbox["filesystem"]["denyRead"]
    assert os.path.realpath(cfg["work_root"]) in denied and os.path.realpath(cfg["data_dir"]) in denied
    assert os.path.realpath(cfg["work_root"]) != os.path.realpath(default_work_root(cfg["data_dir"]))      # the test would prove nothing if the two were the same


def test_a_sandboxed_step_with_no_verdict_is_started_without_the_shell(fake, tmp_path, folders):
    """The fake program cannot be verified (its bytes lack the settings keys): the real gate says no, the call still runs, with the file tools of D386 and today's settings."""
    fake.sequence("ok_plain").reply(text="built")
    router = rig(fake, tmp_path, NodeRights((0, 1), "none"))
    try:
        run(router, sandboxed_grant(folders), NODE_TAG)
        argv = command_of(fake)
    finally:
        router.close()
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep" and "Bash" not in value(argv, "--allowedTools")
    settings = json.loads(value(argv, "--settings"))
    assert "failIfUnavailable" not in settings["sandbox"] and settings["sandbox"]["filesystem"]["denyRead"][0] == "~/"      # D604 (0.17.4): the home folder first, then what the app withholds (data folder, .env, credential stores); no shell's settings (no network block)
    assert "network" not in settings["sandbox"]


# ---- Codex ---------------------------------------------------------------------------------------------------------------------

def test_a_builder_tools_call_of_a_step_never_reaches_codex(fake, tmp_path, folders):
    """Codex cannot filter per tool, so it is never given the builder tools call: with Claude unusable the call fails and no Codex program is started."""
    fake.auth(claude="signed_out")
    router = rig(fake, tmp_path, NodeRights((0, 1), "none"), "claude", "codex")
    try:
        with pytest.raises(NoProviderError):
            run(router, builder_grant(folders), NODE_TAG)
        assert not fake.model_calls("codex") and not fake.model_calls("claude")
    finally:
        router.close()


def test_a_codex_step_with_a_read_folder_runs_in_the_read_only_sandbox(fake, tmp_path):
    """What Codex CAN do for a step whose grant only reads: its sandbox is read-only (no file is written, no network). What it cannot do: narrow a write to a path (D342)."""
    from sutra_app.connectors.workdir import Folder
    fake.sequence("ok_plain").reply(text="ok")
    cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
    work = tmp_path / "owner"
    work.mkdir()
    CodexConnector(cfg, sandbox="read-only").call_text("look", folder=Folder(str(work), edit=False))
    argv = fake.model_calls("codex")[-1]["argv"]
    assert value(argv, "-s") == "read-only" and "workspace-write" not in argv and "danger-full-access" not in " ".join(argv)


# ---- the whole way: the node block of task.json, the port spec, the router, the command line (D387, m1) -----------------------------------

def test_the_port_made_from_a_nodes_spec_narrows_every_builder_call_even_one_whose_tag_lost_the_node(fake, tmp_path, folders):
    """`port_from_config` sets the router's rights from `PortSpec.node_tiers`: delete that line and this fails. The tag is not what the narrowing hangs on in a node's own process."""
    from sutra_app.connectors import engine_port
    from sutra_app.engine.port import PortSpec
    fake.sequence("ok_plain").reply(text="built")
    spec = PortSpec(mock=False, connector="claude", run_id="j2-20261120-100000-aaaa", dept_id="web", data_dir=str(tmp_path / "data"), node_tiers=(0, 1, 4), node_commands="git_reads")
    port = engine_port.port_from_config(spec, ConnectorConfig(**fake.config_kwargs(tmp_path)))
    try:
        assert port.router.node_rights == NodeRights((0, 1, 4), "git_reads")
        port.complete(CompletionRequest(system="s", user="build it", tag=CallTag(function="W-1", role="builder"), run_tools=builder_grant(folders)))     # no node in the tag
        argv = command_of(fake)
    finally:
        port.close()
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep" and "Bash" not in value(argv, "--allowedTools")


def test_the_port_of_an_ordinary_run_has_no_rights_and_keeps_the_whole_list(fake, tmp_path, folders):
    from sutra_app.connectors import engine_port
    from sutra_app.engine.port import PortSpec
    fake.sequence("ok_plain").reply(text="built")
    spec = PortSpec(mock=False, connector="claude", run_id="j2-20261120-100000-aaaa", dept_id="web", data_dir=str(tmp_path / "data"))
    port = engine_port.port_from_config(spec, ConnectorConfig(**fake.config_kwargs(tmp_path)))
    try:
        assert port.router.node_rights is None
        port.complete(CompletionRequest(system="s", user="build it", tag=CallTag(function="W-1", role="builder"), run_tools=builder_grant(folders, sandbox=True)))
        argv = command_of(fake)
    finally:
        port.close()
    assert value(argv, "--tools") == ",".join(FULL_TOOLS)


# ---- the spelling of the confining rule (D387, m2) -----------------------------------------------------------------------------------------

@pytest.mark.parametrize("path, absolute", [
    ("/private/tmp/x/out", "Edit(//private/tmp/x/out/**)"),
    ("/Users/A (work)/data[1]/out", "Edit(//Users/A \\(work\\)/data\\[1\\]/out/**)"),         # a folder called (work) or [1] is not a pattern
    ("/srv/a*b?/out", "Edit(//srv/a\\*b\\?/out/**)"),
    ("C:\\Users\\Me\\data\\out", "Edit(//c/Users/Me/data/out/**)"),                           # the Windows spelling of the program: //c/...
    ("C:/Users/Me/out", "Edit(//c/Users/Me/out/**)"),
])
def test_the_absolute_rule_is_spelled_for_the_system_and_escapes_what_a_rule_reads_as_syntax(path, absolute):
    assert node_tools.confined_rules(path) == [absolute, "Edit(./**)"], "the relative rule is the one that confines, and it is always there and always last"


def test_a_folder_with_glob_characters_reaches_the_command_line_escaped(fake, tmp_path):
    fake.sequence("ok_plain").reply(text="built")
    out = os.path.realpath(tmp_path / "A (work)" / "run" / "out")
    os.makedirs(out)
    grant = ToolGrant(tools=FULL_TOOLS, allow=FULL_ALLOW, cwd=out, root=os.path.dirname(out), usd=0.5, log_chars=10)
    router = rig(fake, tmp_path, NodeRights((0, 1), "none"))
    try:
        run(router, grant, NODE_TAG)
        allowed = value(command_of(fake), "--allowedTools")
    finally:
        router.close()
    assert allowed.endswith("Edit(./**)") and "Edit(//" in allowed and "A \\(work\\)" in allowed


def test_a_codex_call_of_a_step_with_no_folder_is_read_only_whatever_the_policy_sandbox_says(fake, tmp_path):
    """m9: the policy may say workspace-write for Codex; a call that names a node and has no folder of the owner's must still be read-only. An ordinary call keeps the policy's sandbox."""
    from sutra_app.connectors.models import RouteContext
    cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
    fake.sequence("ok_plain").reply(text="ok")
    connector = CodexConnector(cfg, sandbox="workspace-write")
    connector.call_text("review", ctx=RouteContext(tag=CallTag(function="audit", node_id="nd_0123456789ab", node_role="reviewer")))
    assert value(fake.model_calls("codex")[-1]["argv"], "-s") == "read-only"
    fake.sequence("ok_plain").reply(text="ok")
    connector.call_text("ordinary", ctx=RouteContext(tag=CallTag(function="audit")))
    assert value(fake.model_calls("codex")[-1]["argv"], "-s") == "workspace-write"


def test_a_node_whose_block_carries_no_tiers_still_gets_a_router_made_for_a_node(fake, tmp_path, folders):
    """m-8: 'made for a node' follows the node block, not the tiers in it."""
    from sutra_app.connectors import engine_port
    from sutra_app.engine.port import PortSpec
    fake.sequence("ok_plain").reply(text="built")
    spec = PortSpec(mock=False, connector="claude", run_id="j2-20261120-100000-aaaa", dept_id="web", data_dir=str(tmp_path / "data"), node=True)
    port = engine_port.port_from_config(spec, ConnectorConfig(**fake.config_kwargs(tmp_path)))
    try:
        assert port.router.node_rights is not None
        port.complete(CompletionRequest(system="s", user="build it", tag=CallTag(function="W-1", role="builder"), run_tools=builder_grant(folders)))
        argv = command_of(fake)
    finally:
        port.close()
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep" and "Bash" not in value(argv, "--allowedTools")
