"""D549: ONLY a builder tools call keeps its Claude session (S-ENGINE-PERSIST).

What is proved: the command line of a call with a tools grant carries `--session-id <uuid>` and no `--no-session-persistence`; every other one-shot
(the planner, the judge, the summary, a JSON call, an owner's folder call) is byte for byte what it was; two tools calls never share an id; the record of the
call (`TurnResult.tool_record["session"]`) is the session id the CLI's own result line reports (not the one the plan asked for).
"""
from __future__ import annotations

import json
import uuid

import pytest

from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector, ClaudeParser
from sutra_app.connectors.models import ConnectorConfig, Message, RouteContext, SessionSpec
from sutra_app.connectors.process import ExitInfo
from sutra_app.engine.port import ToolGrant

PLAN_ID = "11111111-1111-4111-8111-111111111111"
RESULT_ID = "22222222-2222-4222-8222-222222222222"


def value(argv, flag):
    return argv[argv.index(flag) + 1]


def grant(tmp_path) -> ToolGrant:
    (tmp_path / "run" / "out").mkdir(parents=True, exist_ok=True)
    return ToolGrant(tools=("ToolA",), allow=("ToolA",), cwd=str(tmp_path / "run" / "out"), root=str(tmp_path / "run"), usd=0.5, log_chars=10)


@pytest.fixture
def conn(fake, tmp_path):
    return ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))


def test_a_tools_call_asks_for_a_session_id_and_keeps_its_file(fake, conn, tmp_path):
    fake.sequence("ok_plain")
    conn.call_text("build it", system="s", run_tools=grant(tmp_path))
    argv, = (c["argv"] for c in fake.model_calls("claude"))
    assert "--no-session-persistence" not in argv and "--resume" not in argv
    assert argv.count("--session-id") == 1
    assert str(uuid.UUID(value(argv, "--session-id"))) == value(argv, "--session-id"), "a fresh uuid, the form the Claude CLI takes"


def test_two_tools_calls_never_share_a_session_id(fake, conn, tmp_path):
    fake.sequence("ok_plain", "ok_plain")
    conn.call_text("one", system="s", run_tools=grant(tmp_path))
    conn.call_text("two", system="s", run_tools=grant(tmp_path))
    ids = [value(c["argv"], "--session-id") for c in fake.model_calls("claude")]
    assert len(ids) == 2 and ids[0] != ids[1]


def test_every_other_one_shot_keeps_the_flag_and_has_no_session_id(fake, conn, tmp_path):
    fake.sequence("ok_plain", "ok_structured", "ok_plain")
    conn.call_text("plan it", system="s")                                                   # the planner / summary: a text one-shot
    conn.call_json("judge it", system="s", schema={"type": "object", "properties": {"answer": {"type": "string"}}})     # the judge: a JSON one-shot
    folder = tmp_path / "owner"
    folder.mkdir()
    conn.call_text("read it", system="s", folder=str(folder))                               # a one-shot in the owner's folder
    argvs = [c["argv"] for c in fake.model_calls("claude")]
    assert len(argvs) == 3
    for argv in argvs:
        assert "--no-session-persistence" in argv and "--session-id" not in argv and "--resume" not in argv


def test_a_chat_turn_is_unchanged(fake, conn):
    fake.sequence("ok_plain")
    state = conn.start(SessionSpec(session_id="cs_one", system="You are a chat."))
    conn.send(state, Message(role="user", text="hello"))
    argv, = (c["argv"] for c in fake.model_calls("claude"))
    assert "--no-session-persistence" not in argv and argv.count("--session-id") == 1 and state.provider_session_id == value(argv, "--session-id")


# ---- the record of the call ---------------------------------------------------------------------------------------------------

LINES = [
    {"type": "system", "subtype": "init", "session_id": RESULT_ID, "model": "sonnet"},
    {"type": "result", "subtype": "success", "is_error": False, "result": "done", "total_cost_usd": 0.02, "session_id": RESULT_ID,
     "permission_denials": [], "usage": {"input_tokens": 1, "output_tokens": 1}},
]


def finish(plan: TurnPlan, lines=LINES):
    parser = ClaudeParser(plan)
    for line in lines:
        parser.feed(json.dumps(line))
    return parser.finish(ExitInfo(returncode=0, reason="exit", stderr_tail="", seconds=0.1, pid=1))


def plan_of(tmp_path, **kw) -> TurnPlan:
    return TurnPlan(prompt="u", ctx=RouteContext(), model="sonnet", effort="high", **kw)


def test_the_tool_record_names_the_session_the_cli_reported(tmp_path):
    turn = finish(plan_of(tmp_path, run_tools=grant(tmp_path), persist=True, provider_session_id=PLAN_ID))
    assert turn.tool_record["session"] == RESULT_ID != PLAN_ID


def test_a_result_without_a_session_falls_back_to_the_init_line(tmp_path):
    lines = [LINES[0], {**LINES[1], "session_id": None}]
    assert finish(plan_of(tmp_path, run_tools=grant(tmp_path), persist=True, provider_session_id=PLAN_ID), lines).tool_record["session"] == RESULT_ID


def test_a_call_without_a_grant_has_no_record_at_all(tmp_path):
    assert finish(plan_of(tmp_path)).tool_record is None
