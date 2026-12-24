"""D874: an engine call keeps its prompt in Anthropic's cache for five minutes, not the hour a Claude subscription gets by default. An hour costs 2x the input price to write, five minutes
1.25x, and an engine call's prompt is rarely read again. A chat keeps the hour. Evidence from the shipped CLI (2.1.357; no model call was made): its own text for the setting says "5m" or "1h",
unset is one hour on a subscription, and "The CLAUDE_CODE_PROMPT_CACHE_TTL environment variable takes precedence". The tests build the command and read its environment; nothing is started."""
from __future__ import annotations

import asyncio
import os
import uuid

import pytest

from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ISOLATION_ENV, ONESHOT_CACHE_ENV, ClaudeConnector
from sutra_app.connectors.codex import CodexConnector
from sutra_app.connectors.env import PASS_NAMES
from sutra_app.connectors.errors import CallCancelledError
from sutra_app.connectors.models import AskRequest, AuthStatus, ConnectorConfig, Message, RouteContext, SessionSpec
from sutra_app.connectors.orchestrator_port import AsyncConnector
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.process import ExitInfo
from sutra_app.connectors.router import Router
from sutra_app.engine.port import CallTag, CompletionRequest, SessionKeep, ToolGrant

TTL = "CLAUDE_CODE_PROMPT_CACHE_TTL"
ENGINE = RouteContext(tag=CallTag(run_id="j2-1", function="coordination"))


class Recording:
    """Stands where a connector's `build_command` is: keeps each call's environment and stops the call there, so no process starts (and the tests run on every platform)."""

    def __init__(self, conn):
        self.real, self.envs = conn.build_command, []
        conn.build_command = self

    def __call__(self, plan):
        self.envs.append(self.real(plan).env)
        raise CallCancelledError("stopped: the command was built", provider="claude")


@pytest.fixture
def make(tmp_path):
    def build(cls=ClaudeConnector, extra_env=None):
        return cls(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work", extra_env=extra_env or {}))
    return build


def envs_of(conn, *calls):
    """The environment of the command each of `calls` built."""
    seen = Recording(conn)
    for call in calls:
        with pytest.raises(CallCancelledError):
            call()
    conn.build_command = seen.real
    assert len(seen.envs) == len(calls)
    return seen.envs


POLICY = parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4}},
                       "defaults": {"order": ["claude"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2, "retry_delays_s": [2, 5],
                                    "repair_rounds": 2, "max_calls_per_request": 6, "fallback_on_invalid_json": False, "tool_profile": "none", "idle_timeout_s": 120},
                       "rules": [], "rates": {}})
SIGNED_IN = AuthStatus(provider="claude", installed=True, signed_in=True, version="2.1.357", checked_at=0.0)


def folder_grant(tmp_path, **more):
    folder = tmp_path / "run" / "out"
    folder.mkdir(parents=True, exist_ok=True)
    return ToolGrant(tools=("Read", "Write", "Edit"), allow=("Read",), cwd=os.path.realpath(folder), root=os.path.realpath(folder.parent), usd=0.5, log_chars=10, **more)


def test_the_setting_is_five_minutes_and_is_never_inherited_from_a_shell():
    assert ONESHOT_CACHE_ENV == {TTL: "5m"} and TTL not in PASS_NAMES


def test_an_engine_call_has_it_through_the_engines_own_way_in(make):
    conn = make()
    router = Router({"claude": conn}, POLICY, sleep=lambda s: None)
    conn.auth_status = lambda **kw: SIGNED_IN
    try:
        envs = envs_of(conn, lambda: router.complete(CompletionRequest(system="s", user="schedule", tag=ENGINE.tag)), lambda: conn.call_text("plan", ctx=ENGINE))
    finally:
        router.close()
    assert [env[TTL] for env in envs] == ["5m", "5m"]


def test_a_builder_has_it_also_when_it_keeps_or_resumes_its_session(make, tmp_path):
    conn = make()
    for resume in (None, str(uuid.uuid4())):
        plan = conn._oneshot_plan("build", system="s", kind="text", model=None, effort="high", timeout=60, ctx=ENGINE, images=(), tools=(), schema=None, partials=False,
                                  spent=0.0, run_tools=folder_grant(tmp_path, resume=resume))
        cmd = conn.build_command(plan)
        assert plan.persist and plan.resume == (resume is not None) and ("--resume" in cmd.argv) == (resume is not None)
        assert cmd.env[TTL] == "5m"


def test_a_function_agent_that_keeps_its_session_has_it(make, tmp_path):
    folder = tmp_path / "run" / "sessions"
    folder.mkdir(parents=True)
    conn, keep = make(), SessionKeep(cwd=os.path.realpath(folder), root=os.path.realpath(folder.parent))
    assert envs_of(conn, lambda: conn.call_text("decide", ctx=ENGINE, keep=keep))[0][TTL] == "5m"


def test_a_chat_turn_keeps_the_clis_own_hour(make):
    conn = make()
    state = conn.start(SessionSpec(session_id="cs_ttl1", system="You are a chat."))
    assert TTL not in envs_of(conn, lambda: conn.send(state, Message(role="user", text="hello")))[0]


def test_the_one_shot_calls_of_a_chat_keep_it_too(make):
    """The one-shot calls outside the engine: the org chat agent's stages and a question to one agent (`agent_ask`) carry their chat's session id."""
    conn = make()
    conn.auth_status = lambda **kw: SIGNED_IN
    router = Router({"claude": conn}, POLICY, sleep=lambda s: None)
    schema = {"type": "object", "properties": {"answer": {"type": "string"}}, "required": ["answer"], "additionalProperties": False}
    try:
        envs = envs_of(conn, lambda: asyncio.run(AsyncConnector(router).call_json("plan it", schema=schema, context={"purpose": "chat_plan", "session_id": "cs_org"})),
                       lambda: router.ask(AskRequest(user="why?", kind="text", ctx=RouteContext(tag=CallTag(run_id="j2-1", function="audit", purpose="agent_chat"), session_id="cs_audit"))))
    finally:
        router.close()
    assert not any(TTL in env for env in envs)


def test_a_probe_does_not_have_it(make):
    conn, seen = make(), []
    conn.runner.run = lambda cmd, **kw: seen.append(cmd.env) or ExitInfo(returncode=0, reason="exit", stderr_tail="", seconds=0.0, pid=0)
    conn.version()
    conn.probe_auth()
    assert seen and not any(TTL in env for env in seen) and TTL not in conn._env()


def test_extra_env_wins_and_the_isolation_settings_still_cannot_be_changed(make):
    conn = make(extra_env={TTL: "1h", "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "0"})
    env = envs_of(conn, lambda: conn.call_text("one shot", ctx=ENGINE))[0]
    assert env[TTL] == "1h"
    assert {k: env[k] for k in ISOLATION_ENV} == ISOLATION_ENV


def test_codex_is_unchanged(make):
    conn = make(cls=CodexConnector)
    conn.auth_status = lambda **kw: SIGNED_IN.model_copy(update={"provider": "codex", "method": "chatgpt", "billing": "subscription"})
    cmd = conn.build_command(TurnPlan(prompt="p", ctx=ENGINE, model="gpt-5", workdir=str(conn._private_dir("oneshot"))))
    assert TTL not in cmd.env
