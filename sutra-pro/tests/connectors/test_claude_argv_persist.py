"""D549: ONLY a builder tools call keeps its Claude session (S-ENGINE-PERSIST); D565: and a one-shot that asks to (`keep`), the five function agents, the planner and the judge.

What is proved: the command line of a call with a tools grant carries `--session-id <uuid>` and no `--no-session-persistence`; every other one-shot
(the planner, the judge, the summary, a JSON call, an owner's folder call) is byte for byte what it was; two tools calls never share an id; the record of the
call (`TurnResult.tool_record["session"]`) is the session id the CLI's own result line reports (not the one the plan asked for).

D565: a one-shot that asks to keep its session (an `engine.port.SessionKeep`: a folder strictly inside the run folder) has exactly the command line of the same call without
it but for the last flag (`--session-id <uuid>` for `--no-session-persistence`) and runs in that folder; with no `keep` the command line is pinned to the byte below
(`OFF_ARGV`); a call in the owner's folder, a folder that is not inside the run folder, and Codex are each refused or left as they were.
"""
from __future__ import annotations

import json
import os
import uuid

import pytest

from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector, ClaudeParser
from sutra_app.connectors.codex import CodexConnector
from sutra_app.connectors.errors import InvalidRequestError
from sutra_app.connectors.models import ConnectorConfig, Message, RouteContext, SessionSpec
from sutra_app.connectors.process import ExitInfo
from sutra_app.engine.port import SessionKeep, ToolGrant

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


# ---- D565: a one-shot that asks to keep its session ---------------------------------------------------------------------------

OFF_ARGV = ["-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "s", "--tools", "",
            "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence"]


def run_folder(tmp_path, name="identity"):
    root = tmp_path / "run"
    folder = root / "agent-sessions" / name
    folder.mkdir(parents=True, exist_ok=True)
    return SessionKeep(cwd=str(folder), root=str(root))


def test_a_one_shot_with_no_keep_is_pinned_to_the_byte(fake, conn):
    """The switch off: `llm.ask` sends no `keep`, and this is the whole command line of a plain one-shot, as it was before D565."""
    fake.sequence("ok_plain", "ok_structured").reply(text="ok")
    conn.call_text("plan it", system="s")
    conn.call_json("judge it", system="s", schema={"type": "object", "properties": {"answer": {"type": "string"}}})
    text, structured = (c["argv"] for c in fake.model_calls("claude"))
    assert text == OFF_ARGV
    assert "--no-session-persistence" in structured and "--session-id" not in structured and "--resume" not in structured


def test_a_one_shot_that_keeps_its_session_differs_in_the_last_flag_and_in_its_folder(fake, conn, tmp_path):
    keep = run_folder(tmp_path)
    fake.sequence("ok_plain").reply(text="ok")
    conn.call_text("plan it", system="s", keep=keep)
    call, = fake.model_calls("claude")
    argv = call["argv"]
    assert argv[:-2] == OFF_ARGV[:-1] and argv[-2] == "--session-id"
    assert str(uuid.UUID(argv[-1])) == argv[-1], "a fresh uuid, the form the Claude CLI takes"
    assert os.path.realpath(call["cwd"]) == os.path.realpath(keep.cwd), "the CLI runs in the run's folder, so it keys the file by that folder's real path"


def test_two_kept_one_shots_never_share_a_session_id(fake, conn, tmp_path):
    keep = run_folder(tmp_path)
    fake.sequence("ok_plain", "ok_plain")
    conn.call_text("one", system="s", keep=keep)
    conn.call_text("two", system="s", keep=keep)
    ids = [value(c["argv"], "--session-id") for c in fake.model_calls("claude")]
    assert len(ids) == 2 and ids[0] != ids[1]


def test_a_one_shot_in_the_owners_folder_keeps_nothing_even_when_it_asked(fake, conn, tmp_path):
    """The CLI would key the file by the owner's folder (its working folder), where nothing can read it from the run's: it runs as it always did."""
    owner = tmp_path / "owner"
    owner.mkdir()
    fake.sequence("ok_plain").reply(text="ok")
    conn.call_text("read it", system="s", folder=str(owner), keep=run_folder(tmp_path))
    call, = fake.model_calls("claude")
    assert "--no-session-persistence" in call["argv"] and "--session-id" not in call["argv"]
    assert os.path.realpath(call["cwd"]) == os.path.realpath(owner)


def test_a_one_shot_with_mcp_tools_keeps_its_session_with_the_guards_it_had(fake, conn, tmp_path):
    fake.sequence("ok_plain").reply(text="ok")
    conn.call_text("ask the app", system="s", tools=["sutra"], keep=run_folder(tmp_path))
    argv, = (c["argv"] for c in fake.model_calls("claude"))
    assert "--session-id" in argv and "--no-session-persistence" not in argv
    assert "--restricted" in argv and value(argv, "--permission-mode") == "dontAsk" and value(argv, "--allowedTools") == "mcp__sutra__*"
    assert "--safe-mode" not in argv, "safe mode switches the CLI's MCP servers off: its tools would stop working"


@pytest.mark.parametrize("where", ["elsewhere", "the run folder itself", "missing", "a link out of the run folder"])
def test_a_folder_that_is_not_inside_the_run_folder_is_refused_before_anything_starts(fake, conn, tmp_path, where):
    keep = run_folder(tmp_path)
    root = tmp_path / "run"
    (tmp_path / "elsewhere").mkdir()
    os.symlink(tmp_path / "elsewhere", root / "link")
    cwd = {"elsewhere": tmp_path / "elsewhere", "the run folder itself": root, "missing": root / "agent-sessions" / "nobody",
           "a link out of the run folder": root / "link"}[where]
    with pytest.raises(InvalidRequestError, match="needs a folder inside the run folder"):
        conn.call_text("plan it", system="s", keep=SessionKeep(cwd=str(cwd), root=keep.root))
    assert fake.model_calls("claude") == [], "no process was started"


def test_codex_answers_a_one_shot_that_asked_to_keep_its_session_as_it_always_did(fake, tmp_path):
    codex = CodexConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)), sandbox="read-only")
    fake.sequence("ok_plain").reply(text="ok")
    codex.call_text("plan it", system="s")
    codex.call_text("plan it", system="s", keep=run_folder(tmp_path))
    plain, asked = (c for c in fake.model_calls("codex"))
    private = lambda argv: ["<private folder>" if "_oneshot" in a else a for a in argv]
    assert private(asked["argv"]) == private(plain["argv"])
    assert "_oneshot" in os.path.realpath(asked["cwd"]), "Codex ran in its own private folder, not the run's"


def test_the_record_of_a_kept_one_shot_is_its_session_and_nothing_else(tmp_path):
    turn = finish(plan_of(tmp_path, persist=True, provider_session_id=PLAN_ID))
    assert turn.tool_record == {"session": RESULT_ID}, "the id the CLI reported, not the one the plan asked for"
    lines = [LINES[0], {**LINES[1], "session_id": None}]
    assert finish(plan_of(tmp_path, persist=True, provider_session_id=PLAN_ID), lines).tool_record == {"session": RESULT_ID}
    assert finish(plan_of(tmp_path)).tool_record is None, "a one-shot that did not keep one has no record"
