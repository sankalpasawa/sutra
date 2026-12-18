"""What the Claude CLI could read by itself, closed for every call kind (D564: a new project is its own world).

Besides the prompt, the CLI can pick up (a) CLAUDE.md files of the user, of the working folder and of every folder above it, and (b) its own auto-memory (`~/.claude/projects/<folder>/memory`, what
the owner's own Claude Code sessions wrote about other projects). Evidence from the shipped CLI (2.1.308; no model call was made): `--help` says `--setting-sources` lists "the setting sources to load
(user, project, local)" and `--safe-mode` starts with "all customizations (CLAUDE.md ...) disabled"; the binary's CLAUDE.md loaders (user, project, `.claude/rules`, CLAUDE.local.md) run only for an enabled
setting source, and its auto-memory switch (`CLAUDE_CODE_DISABLE_AUTO_MEMORY`) is the only one that does not depend on a setting source or on `--restricted`. So: `--setting-sources ""` on EVERY call
(closes the files), `--restricted` for a call with a folder or tools and for a builder (D750: no longer `--safe-mode`, which turns off page_check's MCP server too), and the two variables of `ISOLATION_ENV` on every child
(closes auto-memory, and CLAUDE.md for any CLI that no longer honours the flag). The tests pin the argv and the environment of each kind of call against the fake CLI.
"""
from __future__ import annotations

import os

import pytest
from pydantic import BaseModel

from sutra_app.connectors.claude import ISOLATION_ENV, ClaudeConnector
from sutra_app.connectors.env import PASS_NAMES
from sutra_app.connectors.models import ConnectorConfig, Message, SessionSpec
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant

NAMES = set(ISOLATION_ENV)


class Answer(BaseModel):
    answer: str


@pytest.fixture
def make(fake, tmp_path):
    def build(*scenarios, extra_env=None):
        fake.sequence(*scenarios)
        kwargs = fake.config_kwargs(tmp_path)
        kwargs["extra_env"] = {**kwargs.get("extra_env", {}), **(extra_env or {})}
        return ClaudeConnector(ConnectorConfig(**kwargs))
    return build


def value(argv, flag):
    return argv[argv.index(flag) + 1]


def test_the_two_switches_are_the_ones_the_shipped_cli_reads():
    assert ISOLATION_ENV == {"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1"}
    assert not NAMES & set(PASS_NAMES)                              # they are set by the connector, never inherited from a shell


def test_the_child_environment_holds_both_and_an_owner_setting_cannot_turn_them_off(fake, make):
    conn = make("ok_plain", extra_env={"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "0", "HTTPS_PROXY": "http://proxy.invalid:3128"})
    env = conn._env()
    assert env["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] == "1" and env["CLAUDE_CODE_DISABLE_CLAUDE_MDS"] == "1"
    assert env["HTTPS_PROXY"] == "http://proxy.invalid:3128"        # the rest of the allowlist and the gateway settings are as they were
    assert not [k for k in env if k.startswith("SUTRA_")]


def test_every_kind_of_call_runs_with_the_environment_and_without_the_user_project_or_local_settings(fake, make, tmp_path):
    conn = make("ok_plain", "ok_structured", "ok_plain", "ok_plain", "ok_plain")
    conn.call_text("one shot", system="S")                                           # a planner, a function agent
    conn.call_json("one shot json", schema=Answer, system="S")                       # the same, with a native schema
    state = conn.start(SessionSpec(session_id="cs_iso1", system="You are a chat."))   # a direct chat: created, then resumed
    conn.send(state, Message(role="user", text="hello"))
    conn.send(state, Message(role="user", text="again"))
    conn.call_text("look", tools=("sutra",))                                         # a call with app tools
    calls = fake.model_calls("claude")
    assert len(calls) == 5
    for call in calls:
        assert NAMES <= fake.visible_env_keys(call), call["argv"]
        assert value(call["argv"], "--setting-sources") == "" and "--strict-mcp-config" in call["argv"] and "--disable-slash-commands" in call["argv"]
        assert "--bare" not in call["argv"]                                           # --bare would also drop the sign-in (it reads only an API key), so it is not the way
        assert call["cwd"] and os.path.realpath(call["cwd"]).startswith(os.path.realpath(tmp_path))      # never the owner's home, never a folder that has files of another project


def test_a_builder_runs_restricted_and_in_safe_mode_with_the_environment(fake, tmp_path):
    fake.sequence("ok_plain").reply(text="built")
    cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
    router = Router({"claude": ClaudeConnector(cfg)}, parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4}},
                    "defaults": {"order": ["claude"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2, "retry_delays_s": [2, 5],
                                 "repair_rounds": 2, "max_calls_per_request": 6, "fallback_on_invalid_json": False, "tool_profile": "none", "idle_timeout_s": 120},
                    "rules": [], "rates": {}}), sleep=lambda s: None)
    folder = tmp_path / "run" / "out"
    folder.mkdir(parents=True)
    grant = ToolGrant(tools=("Read", "Write", "Edit", "Glob", "Grep"), allow=("Read", "Glob", "Grep"), cwd=os.path.realpath(folder), root=os.path.realpath(folder.parent), usd=0.5, log_chars=10)
    try:
        router.complete(CompletionRequest(system="s", user="build it", tag=CallTag(function="W-1", role="builder"), run_tools=grant))
    finally:
        router.close()
    call, = fake.model_calls("claude")
    argv = call["argv"]
    assert NAMES <= fake.visible_env_keys(call)
    # settings, CLAUDE.md, the owner's skills, plugins and hooks: all off. D750: no `--safe-mode`, which also turns off page_check's MCP server; CLAUDE.md
    # stays closed twice (`--setting-sources ""` and CLAUDE_CODE_DISABLE_CLAUDE_MDS), and other MCP servers by `--strict-mcp-config`
    assert value(argv, "--setting-sources") == "" and "--restricted" in argv and "--strict-mcp-config" in argv and "--safe-mode" not in argv
