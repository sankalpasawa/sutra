"""Review round 6 of the builder's shell (D612): the gate's bypass test, the probe's cache, the connector's own look at the host, and the isolation flags of a confined call's argv. No model is called."""
from __future__ import annotations

import json
import os

import pytest

from sutra_app.connectors import claude as claude_module, shell_gate
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.errors import InvalidRequestError
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.node_tools import NodeRights, narrow
from sutra_app.connectors.router import Router
from sutra_app.connectors.shell_gate import ShellFacts, closed_by_host, decide, program_accepts
from sutra_app.connectors.shell_settings import builder_shell_settings
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant
from tests.connectors.test_node_builder_tools import policy

pytestmark = pytest.mark.usefixtures("peers_unreadable")      # these test the other conditions of the shell (D612); the key probe has its own tests

TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")
FULL = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")
GOOD = {"statusVersion": 3, "policyLocked": False, "enabled": True, "enabledSource": "policy", "strictMode": True, "autoAllowBashIfSandboxed": True, "filesystemPolicy": "strict"}


def facts(**kw):
    return ShellFacts(**{"platform": "darwin", "killed": False, "j2_sandbox": None, "backend": True, "program": True, "managed_policy": False, "peers_hidden": True, **kw})


@pytest.fixture
def folders(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return os.path.realpath(root / "out"), os.path.realpath(root)


def grant_for(folders):
    return ToolGrant(tools=FULL, allow=(*FULL, "WebFetch(domain:*)"), cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=True, sandbox_ready=True)


# ---- the bypass test reads J2_SANDBOX as the engine does ----------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("value", ["0", "off", "false", "no", "2", " 1", "1 ", "yes", "disabled"])
def test_any_value_the_engine_reads_as_sandbox_off_closes_the_gate(folders, value):
    """`llm.sandbox_state` treats every value but unset, empty and "1" as a sandbox that is off; the gate must not offer a shell on stale ready flags for 'off' or 'false'."""
    assert decide(grant_for(folders), TAG, facts(j2_sandbox=value)).reason == "sandbox_bypassed"


@pytest.mark.parametrize("value", [None, "", "1"])
def test_the_values_the_engine_reads_as_sandbox_on_leave_the_gate_to_the_other_conditions(folders, value):
    assert decide(grant_for(folders), TAG, facts(j2_sandbox=value)).offered is True


# ---- the probe's answer stands for a while only --------------------------------------------------------------------------------------------------------------------------

@pytest.fixture
def clock(monkeypatch):
    shell_gate._ACCEPTS.clear()
    now = [1000.0]
    monkeypatch.setattr(shell_gate, "_now", lambda: now[0])
    yield now
    shell_gate._ACCEPTS.clear()


@pytest.fixture
def settings(tmp_path, folders):
    (tmp_path / "data").mkdir()
    grant = narrow(grant_for(folders), NodeRights((0, 1), "none"), shell_ok=True)
    return builder_shell_settings(grant, data_dir=str(tmp_path / "data"), env_file=str(tmp_path / "data" / ".env"))


@pytest.fixture
def exe(tmp_path):
    path = tmp_path / "claude"
    path.write_text("#!/bin/sh\n", encoding="utf-8")
    path.chmod(0o755)
    return str(path)


def asked(replies, calls):
    """A runner that gives the next reply of `replies` each time it is called ('' is a probe that failed or timed out)."""
    def run(argv, env=None):
        calls.append(argv)
        out = replies.pop(0)
        return out if isinstance(out, str) else json.dumps(out) + "\n"
    return run


def test_a_probe_that_failed_once_is_asked_again_and_does_not_keep_the_shell_off(exe, settings, clock):
    """Round 6: a first probe that timed out (answer '') used to be remembered as 'no' for the life of the process."""
    calls: list = []
    run = asked(["", GOOD], calls)
    assert program_accepts(exe, settings, run=run) is False
    assert program_accepts(exe, settings, run=run) is False and len(calls) == 1, "within the window the no stands: the probe is not started for every call"
    clock[0] += 3600      # an hour later, not for the life of the process
    assert program_accepts(exe, settings, run=run) is True and len(calls) == 2


def test_a_yes_is_looked_at_again_so_a_policy_locked_since_closes_the_shell(exe, settings, clock):
    calls: list = []
    run = asked([GOOD, {**GOOD, "policyLocked": True}], calls)
    assert program_accepts(exe, settings, run=run) is True
    assert program_accepts(exe, settings, run=run) is True and len(calls) == 1
    clock[0] += 24 * 3600      # a day later
    assert program_accepts(exe, settings, run=run) is False and len(calls) == 2


# ---- the connector looks at the host itself ------------------------------------------------------------------------------------------------------------------------------

def connector_router(fake, tmp_path, monkeypatch):
    monkeypatch.setattr(claude_module, "program_knows", lambda exe, keys: True)
    monkeypatch.setattr(claude_module, "program_accepts", lambda exe, settings, env=None: True)
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    router.node_rights = NodeRights((0, 1), "none")
    router.shell_facts = lambda: facts()                  # the router was told: nothing is wrong (a hand-made path to the connector)
    router.shell_accepts = lambda grant: True
    return router


@pytest.mark.parametrize("name, value, reason", [(shell_gate.ENV_SWITCH, "0", "kill_switch"), ("J2_SANDBOX", "off", "sandbox_bypassed")])
def test_the_connector_refuses_a_confined_grant_the_switch_or_the_bypass_closes_even_when_the_router_said_yes(fake, tmp_path, folders, monkeypatch, name, value, reason):
    router = connector_router(fake, tmp_path, monkeypatch)
    monkeypatch.setenv(name, value)
    try:
        with pytest.raises(InvalidRequestError, match=reason):
            router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    finally:
        router.close()
    assert fake.model_calls("claude") == []


def test_the_connector_refuses_a_managed_policy_and_a_folder_that_is_not_plain(fake, tmp_path, folders, monkeypatch):
    router = connector_router(fake, tmp_path, monkeypatch)
    monkeypatch.setattr(shell_gate, "_managed_policy", lambda plat: True)
    try:
        with pytest.raises(InvalidRequestError, match="managed_policy"):
            router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    finally:
        router.close()
    assert fake.model_calls("claude") == []
    here = narrow(grant_for(folders), NodeRights((0, 1), "none"), shell_ok=True)
    monkeypatch.setattr(shell_gate, "_managed_policy", lambda plat: False)
    assert closed_by_host(here, {}, "darwin") == ""
    assert closed_by_host(here.model_copy(update={"cwd": folders[1]}), {}, "darwin") == "folder_not_plain"       # the run folder itself is no builder's folder
    assert closed_by_host(here, {"J2_SANDBOX": "false"}, "darwin") == "sandbox_bypassed"
    assert closed_by_host(here, {shell_gate.ENV_SWITCH: "off"}, "darwin") == "kill_switch"
    assert closed_by_host(here, {}, "win32") == "windows"


# ---- the isolation flags of a confined call are pinned --------------------------------------------------------------------------------------------------------------

def value(argv, flag):
    return argv[argv.index(flag) + 1]


def test_a_confined_call_is_started_with_every_flag_that_keeps_the_builders_own_files_from_configuring_the_program(fake, tmp_path, folders, monkeypatch):
    """Round 6: with the real program, hooks, an apiKeyHelper and MCP servers planted in the builder's `.claude/` or `.mcp.json` ran on the host when these flags were left out. The settings sources are none,
    the MCP servers are only the ones the call names, and the file tools are fenced to the working folder; the sandbox settings are the ones sent, whole."""
    fake.sequence("ok_plain").reply(text="built")
    router = connector_router(fake, tmp_path, monkeypatch)
    monkeypatch.delenv(shell_gate.ENV_SWITCH, raising=False)
    monkeypatch.delenv("J2_SANDBOX", raising=False)
    monkeypatch.setattr(shell_gate, "_managed_policy", lambda plat: False)
    try:
        router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    finally:
        router.close()
    argv, = (c["argv"] for c in fake.model_calls("claude"))
    assert value(argv, "--setting-sources") == "", argv
    assert "--strict-mcp-config" in argv and "--restricted" in argv and "--safe-mode" in argv and "--disable-slash-commands" in argv
    assert value(argv, "--permission-mode") == "dontAsk" and value(argv, "--permission-prompts") == "none"
    sent = json.loads(value(argv, "--settings"))
    assert sent["sandbox"]["enabled"] is True and sent["sandbox"]["failIfUnavailable"] is True and sent["sandbox"]["allowUnsandboxedCommands"] is False
    assert sent["sandbox"]["network"] == {"strictAllowlist": True, "allowedDomains": []}
    assert "Bash" in value(argv, "--tools").split(",") and not {"WebFetch", "WebSearch"} & set(value(argv, "--tools").split(","))


# ---- a survivor that left the folder is found by the call's token -------------------------------------------------------------------------------------------------

import subprocess
import sys
import time
from types import SimpleNamespace

from sutra_app.connectors import shell_sweep


def orphan_that_left(env, folder):
    """A process the way a shell leaves it (started by a launcher that exits, in a session of its own, so it belongs to init and not to this test), which moved to `/` at once: the folder test cannot find it."""
    code = "import os, time; os.chdir('/'); time.sleep(120)"
    launcher = ("import subprocess,sys; p=subprocess.Popen([sys.executable,'-c',%r],cwd=%r,start_new_session=True,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);print(p.pid)" % (code, str(folder)))
    return int(subprocess.run([sys.executable, "-c", launcher], capture_output=True, text=True, check=True, timeout=20, env=env).stdout.strip())


def alive(pid):
    try:
        os.kill(pid, 0)
        state = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return False
    return bool(state) and not state.startswith("Z")


def gone(pid, seconds=10.0):
    end = time.time() + seconds
    while time.time() < end:
        if not alive(pid):
            return True
        time.sleep(0.05)
    return False


def test_a_survivor_that_moved_to_the_root_is_ended_by_the_calls_token_and_another_calls_is_not(tmp_path):
    folder = tmp_path / "run" / "out"
    folder.mkdir(parents=True)
    mine, other = "a1b2c3d4e5f60718293a4b5c6d7e8f90", "00112233445566778899aabbccddeeff"
    pid_mine = orphan_that_left({**os.environ, shell_sweep.TOKEN_ENV: mine}, folder)
    pid_other = orphan_that_left({**os.environ, shell_sweep.TOKEN_ENV: other}, folder)         # a concurrent call of the same run, also moved away
    pid_plain = orphan_that_left({**os.environ}, folder)                                        # nothing to do with any call
    try:
        time.sleep(0.5)
        assert shell_sweep.reap(str(folder)) == [], "without the token the folder test finds nothing: all three left it"
        killed = shell_sweep.reap(str(folder), token=mine)
        assert pid_mine in killed and pid_other not in killed and pid_plain not in killed
        assert gone(pid_mine) and alive(pid_other) and alive(pid_plain)
    finally:
        for pid in (pid_mine, pid_other, pid_plain):
            try:
                os.kill(pid, 9)
            except OSError:
                pass


@pytest.mark.parametrize("token", ["", "short", "ZZZZZZZZZZZZZZZZZZZZ", "a1b2c3d4e5f60718xxxxxxxxxxxxxxxx"])
def test_a_token_that_could_match_every_process_matches_none(token):
    assert shell_sweep._with_token(token) == set()


def test_the_router_gives_a_call_with_a_shell_its_own_token_and_the_connector_puts_it_in_the_environment(fake, tmp_path, folders, monkeypatch):
    fake.sequence("ok_plain").reply(text="built").reply(text="built")
    router = connector_router(fake, tmp_path, monkeypatch)
    monkeypatch.delenv(shell_gate.ENV_SWITCH, raising=False)
    monkeypatch.delenv("J2_SANDBOX", raising=False)
    monkeypatch.setattr(shell_gate, "_managed_policy", lambda plat: False)
    seen = []
    real = shell_sweep.reap
    monkeypatch.setattr(shell_sweep, "reap", lambda folder, **kw: (seen.append(kw.get("token")), real(folder, **kw))[1])
    try:
        for _ in range(2):
            router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    finally:
        router.close()
    assert len(seen) == 2 and all(isinstance(t, str) and len(t) == 32 for t in seen) and seen[0] != seen[1], seen
    envs = [c.get("env_keys") for c in fake.model_calls("claude")]
    assert all(shell_sweep.TOKEN_ENV in keys and claude_module.SUBPROCESS_SCRUB in keys for keys in envs), envs
