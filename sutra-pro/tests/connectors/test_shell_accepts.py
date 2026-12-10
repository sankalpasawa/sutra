"""The program must take the exact settings of a builder's shell (D612, review round 4, gate finding 2).

The `claude` program drops the WHOLE settings object, without a word, when one value has a type it does not expect (observed with 2.1.308: `failIfUnavailable: "yes"` gave `enabled: false`). The keys are then still in
its bytes, `program_knows` says yes, and the shell would run with no sandbox block. The gate therefore asks the program itself, for the very settings of the call, what sandbox it will run (`claude sandbox status`,
no model call), and offers the shell only when the answer shows what the settings ask for. Nothing here starts a model.
"""
from __future__ import annotations

import copy
import json
import logging
import os
import shutil
import subprocess
import sys

import pytest

from sutra_app.connectors import claude as claude_module
from sutra_app.connectors import shell_gate
from sutra_app.connectors.claude import ClaudeConnector, run_tools_settings
from sutra_app.connectors.errors import InvalidRequestError
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.node_tools import NodeRights, narrow
from sutra_app.connectors.router import Router
from sutra_app.connectors.shell_gate import ShellFacts, program_accepts
from sutra_app.connectors import shell_settings
from sutra_app.connectors.shell_settings import builder_shell_settings
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant
from tests.connectors.test_node_builder_tools import policy

pytestmark = pytest.mark.usefixtures("peers_unreadable")      # these test the other conditions of the shell (D612); the key probe has its own tests

TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")
YES = ShellFacts(platform="darwin", killed=False, j2_sandbox=None, backend=True, program=True, managed_policy=False, peers_hidden=True)
FULL = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")

GOOD = {"statusVersion": 3, "policyLocked": False, "enabled": True, "enabledSource": "policy", "strictMode": True, "autoAllowBashIfSandboxed": True, "filesystemPolicy": "strict"}


@pytest.fixture(autouse=True)
def fresh_cache():
    shell_gate._ACCEPTS.clear()
    yield
    shell_gate._ACCEPTS.clear()


@pytest.fixture
def folders(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return os.path.realpath(root / "out"), os.path.realpath(root)


def grant_for(folders):
    """What the engine asks for (every tool, the web too); the router narrows it."""
    return ToolGrant(tools=FULL, allow=(*FULL, "WebFetch(domain:*)"), cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=True, sandbox_ready=True)


def narrowed_for(folders):
    """What a call that is offered the shell is started with: the grant narrowed to the step's rights, marked `confined_shell`."""
    return narrow(grant_for(folders), NodeRights((0, 1), "none"), shell_ok=True)


@pytest.fixture
def settings(tmp_path, folders):
    (tmp_path / "data").mkdir()
    return builder_shell_settings(narrowed_for(folders), data_dir=str(tmp_path / "data"), env_file=str(tmp_path / "data" / ".env"))


@pytest.fixture
def exe(tmp_path):
    path = tmp_path / "claude"
    path.write_text("#!/bin/sh\n", encoding="utf-8")
    path.chmod(0o755)
    return str(path)


def answering(status, calls=None):
    """A runner that answers as the program's `sandbox status` does: one JSON line (after whatever else it printed)."""
    def run(argv, env=None):
        if calls is not None:
            calls.append((argv, env))
        return "a warning line\n" + (status if isinstance(status, str) else json.dumps(status)) + "\n"
    return run


# ---- program_accepts --------------------------------------------------------------------------------------------------------------------

def test_the_program_is_asked_for_its_status_with_the_exact_settings_and_no_other_settings_source(exe, settings):
    calls = []
    assert program_accepts(exe, settings, {"HOME": "/h"}, run=answering(GOOD, calls)) is True
    argv, env = calls[0]
    assert argv[:3] == [os.path.realpath(exe), "--setting-sources", ""] and argv[3] == "--settings" and json.loads(argv[4]) == settings and argv[5:] == ["sandbox", "status"]
    assert env == {"HOME": "/h"}


@pytest.mark.parametrize("change", [{"enabled": False}, {"strictMode": False}, {"autoAllowBashIfSandboxed": False}, {"policyLocked": True}, {"enabled": "true"}, {"enabled": 1}, {"strictMode": 1}, {"autoAllowBashIfSandboxed": 1}, {"strictMode": None}])
def test_a_status_that_does_not_show_what_the_settings_ask_for_is_refused(exe, settings, change):
    assert program_accepts(exe, settings, run=answering({**GOOD, **change})) is False


@pytest.mark.parametrize("reply", ["", "not json at all", "[1, 2]", "null", "{}", '{"enabled": true'])
def test_an_answer_that_is_not_the_one_json_line_of_a_status_is_refused(exe, settings, reply):
    assert program_accepts(exe, settings, run=answering(reply)) is False


def test_what_the_status_must_show_comes_from_the_settings_themselves(exe, settings):
    """The status must show the sandbox on, strict mode on and the settings' own auto-allow value: settings that ask for unsandboxed commands, or that do not ask for the sandbox, are not accepted, whatever the status says."""
    loose = copy.deepcopy(settings)
    loose["sandbox"]["enabled"] = False
    assert program_accepts(exe, loose, run=answering({**GOOD, "enabled": False})) is False
    unsandboxed = copy.deepcopy(settings)
    unsandboxed["sandbox"]["allowUnsandboxedCommands"] = True
    assert program_accepts(exe, unsandboxed, run=answering(GOOD)) is False        # round 5, finding 3: not accepted whatever the status says (here it shows strict mode on): the probe never takes its expectation from a weak request
    assert program_accepts(exe, unsandboxed, run=answering({**GOOD, "strictMode": False})) is False
    assert program_accepts(exe, {"permissions": {}}, run=answering(GOOD)) is False and program_accepts(exe, {"sandbox": "on"}, run=answering(GOOD)) is False


def test_settings_that_do_not_say_whether_bash_is_auto_allowed_are_not_taken_for_a_status_that_does_not_either(exe, settings):
    """`status.get(key) is value` is true for two missing keys: the probe must not take silence for agreement."""
    silent = copy.deepcopy(settings)
    del silent["sandbox"]["autoAllowBashIfSandboxed"]
    assert program_accepts(exe, silent, run=answering({k: v for k, v in GOOD.items() if k != "autoAllowBashIfSandboxed"})) is False


def test_a_program_that_cannot_be_found_or_run_is_refused(tmp_path, settings):
    assert program_accepts(str(tmp_path / "nope"), settings, run=answering(GOOD)) is False
    assert program_accepts("", settings, run=answering(GOOD)) is False
    broken = tmp_path / "broken"
    broken.write_text("not a program", encoding="utf-8")
    assert program_accepts(str(broken), settings) is False                                                        # the real runner: it cannot start it


def status_script(tmp_path, status, code=0):
    path = tmp_path / "fake-claude"
    path.write_text("#!/bin/sh\ncat <<'EOF'\n%s\nEOF\nexit %d\n" % (json.dumps(status), code), encoding="utf-8")
    path.chmod(0o755)
    return str(path)


def test_the_real_runner_takes_the_programs_last_line_and_only_when_it_exits_cleanly(tmp_path, settings):
    assert program_accepts(status_script(tmp_path, GOOD), settings) is True
    shell_gate._ACCEPTS.clear()
    assert program_accepts(status_script(tmp_path, GOOD, code=3), settings) is False                              # a program that failed has not said what it will do
    shell_gate._ACCEPTS.clear()
    assert program_accepts(status_script(tmp_path, {**GOOD, "enabled": False}), settings) is False


def test_the_answer_is_remembered_per_program_file_and_per_shape_of_the_settings_not_per_folder(tmp_path, exe, settings, folders):
    calls = []
    run = answering(GOOD, calls)
    assert program_accepts(exe, settings, run=run) and program_accepts(exe, settings, run=run) and len(calls) == 1
    other = copy.deepcopy(settings)                                                                              # another run: other folder names, the same shape
    other["sandbox"]["filesystem"]["allowWrite"] = [str(tmp_path / "another" / "out")]
    other["sandbox"]["filesystem"]["allowRead"] = [str(tmp_path / "another" / "out")]
    assert program_accepts(exe, other, run=run) and len(calls) == 1
    wrong = copy.deepcopy(settings)                                                                              # a value of another TYPE is another shape: asked again
    wrong["sandbox"]["failIfUnavailable"] = "yes"
    assert program_accepts(exe, wrong, run=answering({**GOOD, "enabled": False}, calls)) is False and len(calls) == 2
    extra = copy.deepcopy(settings)
    extra["sandbox"]["filesystem"]["denyRead"].append("/x")                                                        # one more entry of the same type: the same shape
    assert program_accepts(exe, extra, run=run) and len(calls) == 2
    odd = copy.deepcopy(settings)
    odd["sandbox"]["filesystem"]["denyRead"].append(7)                                                             # an entry of another type inside a list is another shape
    assert program_accepts(exe, odd, run=answering({**GOOD, "enabled": False}, calls)) is False and len(calls) == 3
    with open(exe, "a", encoding="utf-8") as handle:
        handle.write("# a new build\n")                                                                          # a program file of another size is asked again
    assert program_accepts(exe, settings, run=run) and len(calls) == 4
    stat = os.stat(exe)
    os.utime(exe, ns=(stat.st_atime_ns, stat.st_mtime_ns + 5_000_000_000))                                        # the same size and another time: asked again
    assert program_accepts(exe, settings, run=run) and len(calls) == 5
    before = os.stat(exe)
    with open(exe, "a", encoding="utf-8") as handle:
        handle.write("# more\n")
    os.utime(exe, ns=(before.st_atime_ns, before.st_mtime_ns))                                                    # another size and the same time: asked again
    assert program_accepts(exe, settings, run=run) and len(calls) == 6


def test_a_refusal_is_remembered_too_and_the_cache_is_bounded(tmp_path, exe, settings, monkeypatch):
    calls = []
    assert program_accepts(exe, settings, run=answering({**GOOD, "enabled": False}, calls)) is False
    assert program_accepts(exe, settings, run=answering(GOOD, calls)) is False and len(calls) == 1
    monkeypatch.setattr(shell_gate, "_KNOWS_KEPT", 2)
    for n in range(5):
        shaped = copy.deepcopy(settings)
        shaped["sandbox"]["extra%d" % n] = 1
        program_accepts(exe, shaped, run=answering(GOOD))
    assert len(shell_gate._ACCEPTS) <= 2


@pytest.mark.skipif(not shutil.which("claude"), reason="the claude program is not installed here")
def test_the_real_program_takes_the_exact_settings_and_drops_a_wrong_typed_object(settings):
    """No model call: `claude sandbox status`. The exact settings of a builder's shell are accepted; the same settings with one value of the wrong type are dropped whole, which is what this probe exists to see."""
    exe = shutil.which("claude")
    assert program_accepts(exe, settings) is True
    wrong = copy.deepcopy(settings)
    wrong["sandbox"]["failIfUnavailable"] = "yes"
    assert program_accepts(exe, wrong) is False
    wrong = copy.deepcopy(settings)
    wrong["sandbox"]["network"]["allowedDomains"] = "none"
    assert program_accepts(exe, wrong) is False


# ---- the router: no sandbox shown means no shell -------------------------------------------------------------------------------------------

@pytest.fixture
def router(fake, tmp_path, monkeypatch):
    monkeypatch.setattr(claude_module, "program_knows", lambda exe, keys: True)
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    router.node_rights = NodeRights((0, 1), "none")
    router.shell_facts = lambda: YES
    yield router
    router.close()


def test_a_program_that_does_not_take_the_settings_leaves_the_builder_with_the_file_tools_and_the_reason_in_the_record(fake, router, folders, caplog):
    fake.sequence("ok_plain").reply(text="built").reply(text="built")
    router.shell_accepts = lambda grant: False
    with caplog.at_level(logging.INFO, logger="sutra_app.connectors.router"):
        got = router.tools_for(TAG, grant_for(folders))
    assert "Bash" not in got.tools and got.confined_shell is False and got.shell_verdict == "program_rejects_settings" and got.shell_verdict in shell_gate.REASONS
    lines = [r.getMessage() for r in caplog.records if r.getMessage().startswith("builder shell")]
    assert lines == ["builder shell: not offered (program_rejects_settings)"]                                      # said once, and never "offered" first
    router.shell_accepts = lambda grant: True
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="sutra_app.connectors.router"):
        got = router.tools_for(TAG, grant_for(folders))
    assert "Bash" in got.tools and got.confined_shell is True and got.shell_verdict == "offered"
    assert [r.getMessage() for r in caplog.records if r.getMessage().startswith("builder shell")] == ["builder shell: offered"]


def test_a_router_built_as_the_app_builds_it_asks_the_real_connector_and_so_the_program(fake, tmp_path, folders, monkeypatch):
    """No stub on the router's own question: the default is wired to the claude connector, whose answer is the program's."""
    monkeypatch.setattr(claude_module, "program_knows", lambda exe, keys: True)
    answer = {"ok": False}
    monkeypatch.setattr(claude_module, "program_accepts", lambda exe, settings, env=None: answer["ok"])
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    router.node_rights = NodeRights((0, 1), "none")
    router.shell_facts = lambda: YES
    try:
        assert "Bash" not in router.tools_for(TAG, grant_for(folders)).tools
        answer["ok"] = True
        assert "Bash" in router.tools_for(TAG, grant_for(folders)).tools
    finally:
        router.close()


def test_the_router_asks_the_program_only_for_a_call_that_would_get_a_shell(router, folders):
    asked = []
    router.shell_accepts = lambda grant: asked.append(grant) or True
    router.shell_facts = lambda: ShellFacts()                                                                      # the gate says no
    router.tools_for(TAG, grant_for(folders))
    no_shell = grant_for(folders).model_copy(update={"tools": ("Read", "Write"), "allow": ("Read", "Write")})
    router.shell_facts = lambda: YES
    router.tools_for(TAG, no_shell)
    assert asked == []


def test_the_default_question_goes_to_the_claude_connector_and_is_closed_without_one(fake, tmp_path, folders, monkeypatch):
    asked = []
    connector = ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))
    monkeypatch.setattr(claude_module, "program_accepts", lambda exe, settings, env=None: asked.append((exe, settings, env)) or True)
    router = Router({"claude": connector}, policy(), sleep=lambda s: None)
    try:
        grant = narrowed_for(folders)
        assert router._shell_accepts_now(grant) is True
        exe, settings, env = asked[0]
        assert exe == connector.cfg.claude_exe and settings == run_tools_settings(grant, data_dir=connector.cfg.data_dir, env_file=claude_module.default_env_file(), work_root=connector.cfg.resolved_work_root(),
                                                                                    call_tmp=shell_settings.call_tmp_place())      # the shape of a real call's settings, temp folder included
        assert env == connector._env()
        assert connector.shell_settings_accepted(grant.model_copy(update={"tools": (*grant.tools, "WebFetch")})) is False       # settings that would not confine are no settings the program has to take
        monkeypatch.setattr(claude_module, "program_accepts", lambda exe, settings, env=None: False)
        assert router._shell_accepts_now(grant) is False
    finally:
        router.close()
    assert Router({}, policy(), sleep=lambda s: None)._shell_accepts_now(narrowed_for(folders)) is False


# ---- the connector: a second look, in the one place that starts the program -------------------------------------------------------------------

def test_the_connector_starts_nothing_when_the_program_does_not_take_the_settings(fake, tmp_path, folders, monkeypatch):
    monkeypatch.setattr(claude_module, "program_knows", lambda exe, keys: True)
    monkeypatch.setattr(claude_module, "program_accepts", lambda exe, settings, env=None: False)
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    router.node_rights = NodeRights((0, 1), "none")
    router.shell_facts = lambda: YES
    router.shell_accepts = lambda grant: True                                                                      # the router was told yes (a hand-made path to the connector)
    try:
        with pytest.raises(InvalidRequestError, match="takes the sandbox settings as they are sent"):
            router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    finally:
        router.close()
    assert fake.model_calls("claude") == []

