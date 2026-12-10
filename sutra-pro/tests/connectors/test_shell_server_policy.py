"""A policy an organisation sends the program outranks the call's settings: shown with the real program, a server policy that allows one domain let the confined shell reach it (D612, fix round 4).

So the shell is closed when the program holds such a policy (its own copy, in the configuration folder of the environment it is started with) and when its sign-in is one a policy can be sent to, which covers the
call before the first copy exists. Every doubt is a no.
"""
from __future__ import annotations

import json
import os
import sys

import pytest

from sutra_app.connectors import claude as claude_module
from sutra_app.connectors import shell_gate
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.errors import InvalidRequestError
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.node_tools import NodeRights, narrow
from sutra_app.connectors.router import Router
from sutra_app.connectors.shell_gate import closed_by_host, facts_from_host, program_accepts, sign_in_takes_no_server_policy
from sutra_app.connectors.shell_settings import CLI_KEYS
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant
from tests.connectors.test_node_builder_tools import policy

TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")
FULL = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")
NETWORK = {"sandbox": {"network": {"allowedDomains": ["localhost"]}}}
PERSONAL = {"loggedIn": True, "authMethod": "claude.ai", "apiProvider": "firstParty", "subscriptionType": "max"}


@pytest.fixture
def folders(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return os.path.realpath(root / "out"), os.path.realpath(root)


@pytest.fixture
def config(tmp_path):
    folder = tmp_path / "config"
    folder.mkdir()
    return folder


@pytest.fixture
def no_machine_policy(monkeypatch):
    monkeypatch.setattr(shell_gate, "_managed_policy", lambda plat: False)
    monkeypatch.delenv(shell_gate.ENV_SWITCH, raising=False)
    monkeypatch.delenv("J2_SANDBOX", raising=False)


def grant_for(folders):
    return ToolGrant(tools=FULL, allow=FULL, cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=True, sandbox_ready=True)


def program(tmp_path):
    path = tmp_path / "claude-stand-in"
    path.write_bytes(" ".join(CLI_KEYS).encode())
    return str(path)


def facts(tmp_path, env, report, monkeypatch):
    """The gate's facts on a host where everything else offers: only the policy copy in `env` and the sign-in `report` vary."""
    asked: list = []

    def capture(argv, env=None):
        asked.append((argv, env))
        return report if isinstance(report, str) else json.dumps(report, indent=2)
    monkeypatch.setattr(shell_gate, "_capture", capture)
    got = facts_from_host(exe=program(tmp_path), keys=CLI_KEYS, environ={}, child=env, platform="linux", run=lambda argv: 0, which=lambda n: "/x/" + n, peers=lambda plat: True)
    return got, asked


def test_a_server_policy_in_the_childs_configuration_folder_closes_the_shell(tmp_path, folders, config, no_machine_policy, monkeypatch):
    env = {"CLAUDE_CONFIG_DIR": str(config)}
    here = narrow(grant_for(folders), NodeRights((0, 1), "none"), shell_ok=True)
    assert facts(tmp_path, env, PERSONAL, monkeypatch)[0].managed_policy is False
    assert closed_by_host(here, {}, "linux", lambda p: True, child=env) == ""
    (config / "remote-settings.json").write_text(json.dumps(NETWORK), encoding="utf-8")
    got, asked = facts(tmp_path, env, PERSONAL, monkeypatch)
    assert got.managed_policy is True and asked == [], "the program is not even asked"
    assert closed_by_host(here, {}, "linux", lambda p: True, child=env) == "managed_policy"


def test_the_default_configuration_folder_is_the_childs_home(tmp_path, monkeypatch, no_machine_policy):
    home = tmp_path / "home"
    (home / ".claude").mkdir(parents=True)
    env = {"HOME": str(home)}
    assert shell_gate._server_policy(env) is False
    (home / ".claude" / "remote-settings.json").write_text(json.dumps(NETWORK), encoding="utf-8")
    assert shell_gate._server_policy(env) is True and facts(tmp_path, env, PERSONAL, monkeypatch)[0].managed_policy is True


@pytest.mark.parametrize("content, closed", [("{}", False), (" {} \n", False), ("", True), ("{", True), ("[]", True), ("null", True), ('{"permissions": {}}', True), ("\udcff", True)])
def test_only_an_empty_object_is_no_policy(config, content, closed):
    (config / "remote-settings.json").write_bytes(content.encode("utf-8", "surrogateescape"))
    assert shell_gate._server_policy({"CLAUDE_CONFIG_DIR": str(config)}) is closed


def test_a_copy_that_cannot_be_read_or_a_folder_that_cannot_be_told_is_a_policy(config, tmp_path):
    (config / "remote-settings.json").mkdir()
    assert shell_gate._server_policy({"CLAUDE_CONFIG_DIR": str(config)}) is True
    (tmp_path / "a-file").write_text("x", encoding="utf-8")
    assert shell_gate._server_policy({"CLAUDE_CONFIG_DIR": str(tmp_path / "a-file")}) is True
    for relative in ("", "conf", "./conf"):
        assert shell_gate._server_policy({"CLAUDE_CONFIG_DIR": relative}) is True, relative
    for name in ("CLAUDE_CODE_MANAGED_SETTINGS_PATH", "CLAUDE_CODE_REMOTE_SETTINGS_PATH"):
        assert shell_gate._server_policy({"CLAUDE_CONFIG_DIR": str(tmp_path / "nowhere"), name: "/x.json"}) is True, name
    assert shell_gate._server_policy({"CLAUDE_CONFIG_DIR": str(tmp_path / "nowhere")}) is False


# ---- before the first copy exists: the sign-in --------------------------------------------------------------------------------------------

@pytest.mark.parametrize("change, offered", [
    ({}, True), ({"subscriptionType": "pro"}, True),
    ({"subscriptionType": "enterprise"}, False), ({"subscriptionType": "team"}, False), ({"subscriptionType": None}, False), ({"subscriptionType": "a-new-plan"}, False),
    ({"authMethod": "api_key"}, False), ({"authMethod": "oauth_token"}, False), ({"apiProvider": "gateway"}, False), ({"loggedIn": False}, False), ({"apiKeySource": "/login managed key"}, False),
])
def test_only_a_personal_plan_that_no_organisation_can_send_settings_to_gets_a_shell(tmp_path, config, no_machine_policy, monkeypatch, change, offered):
    got, asked = facts(tmp_path, {"CLAUDE_CONFIG_DIR": str(config)}, {**PERSONAL, **change}, monkeypatch)
    assert got.managed_policy is not offered, change
    (argv, env), = asked
    assert argv[1:] == ["--setting-sources", "", "auth", "status", "--json"] and env == {"CLAUDE_CONFIG_DIR": str(config)}, "the child's environment: the sign-in the call would use"


@pytest.mark.parametrize("report", ["", "not json", "[]", '"max"'])
def test_no_answer_about_the_sign_in_is_a_no(tmp_path, config, no_machine_policy, monkeypatch, report):
    assert facts(tmp_path, {"CLAUDE_CONFIG_DIR": str(config)}, report, monkeypatch)[0].managed_policy is True
    assert sign_in_takes_no_server_policy(str(tmp_path / "no-such-program"), {}) is False


def test_the_connector_asks_the_program_it_is_about_to_start_for_its_sign_in(fake, tmp_path, folders, no_machine_policy, monkeypatch, peers_unreadable):
    """A grant the router passed is still held to the sign-in by the connector: an API key sign-in (an organisation can send it settings) starts no model call."""
    monkeypatch.setattr(claude_module, "program_knows", lambda exe, keys: True)
    monkeypatch.setattr(claude_module, "program_accepts", lambda exe, settings, env=None: True)
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    router.node_rights = NodeRights((0, 1), "none")
    router.shell_facts = lambda: shell_gate.ShellFacts("linux", False, None, True, True, False, True)
    router.shell_accepts = lambda grant: True
    monkeypatch.setattr(claude_module, "closed_by_host", lambda grant, **kw: closed_by_host(grant, {}, "linux", **kw))
    monkeypatch.setattr(shell_gate, "sign_in_takes_no_server_policy", lambda exe, env=None, run=None: False)
    try:
        with pytest.raises(InvalidRequestError, match="managed_policy"):
            router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    finally:
        router.close()
    assert fake.model_calls("claude") == []


def test_the_routers_facts_are_read_under_the_environment_the_connector_starts_the_program_with(fake, tmp_path, monkeypatch):
    connector = ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))
    router = Router({"claude": connector}, policy(), sleep=lambda s: None)
    seen: dict = {}
    monkeypatch.setattr(shell_gate, "facts_from_host", lambda **kw: seen.update(kw) or shell_gate.ShellFacts())
    try:
        router._shell_facts_now()
    finally:
        router.close()
    assert seen["child"] == connector._env()


# ---- the program's probe is not answered from another configuration ---------------------------------------------------------------------------

def test_a_yes_of_the_programs_probe_is_not_reused_for_another_configuration_folder_or_policy(tmp_path, folders, config):
    exe = program(tmp_path)
    settings = {"sandbox": {"enabled": True, "allowUnsandboxedCommands": False, "autoAllowBashIfSandboxed": True}}
    calls: list = []

    def run(argv, env=None):
        calls.append(env)
        return json.dumps({"enabled": True, "strictMode": True, "autoAllowBashIfSandboxed": True, "policyLocked": False})
    shell_gate._ACCEPTS.clear()
    env = {"CLAUDE_CONFIG_DIR": str(config)}
    assert program_accepts(exe, settings, env, run) and program_accepts(exe, settings, env, run) and len(calls) == 1
    assert program_accepts(exe, settings, {"CLAUDE_CONFIG_DIR": str(tmp_path / "other")}, run) and len(calls) == 2
    (config / "remote-settings.json").write_text(json.dumps(NETWORK), encoding="utf-8")
    assert program_accepts(exe, settings, env, run) and len(calls) == 3
    assert program_accepts(exe, settings, {**env, "HOME": str(tmp_path)}, run) and len(calls) == 4
