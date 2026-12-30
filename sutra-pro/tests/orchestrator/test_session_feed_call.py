"""`GET /api/chats/{sid}/transcript?call=N` (S-ENGINE-PERSIST, D549; D565): the Claude session that one call of an engine agent kept: a builder's tools call, and (with the engine
setting `keep_sessions` on) a function agent's turn.

The row of the call in `calls.jsonl` names `tools.session` and `tools.cwd` (the builder's folder, or the function agent's `agent-sessions/<agent>`, relative to the run folder). The feed
reads `<projects>/<the real cwd with every non-alphanumeric character turned into "-">/<session>.jsonl`, and only when the folder lies inside the run folder and the
session is a plain id. Every refusal is planted: a real file sits where an unguarded reader would find it, so a refusal that fails to refuse reads it.
"""
import json
import os
import shutil

import pytest
from orchestrator.test_session_feed_api import CLAUDE_FIXTURE, claude_home, env, error_of, url  # noqa: F401  (env and claude_home are fixtures)
from orchestrator.test_session_feed_engine import call as call_row
from orchestrator.test_tasks import tenv  # noqa: F401  (a fixture that `env` needs)

from sutra_app.orchestrator.vault.transcripts import encode_cwd

SESSION = "5a1c0f3e-0000-4000-8000-000000000012"
CALL = 12


def build(env, *, session=SESSION, cwd="out", fn="W-3", with_tools=True, call_id=CALL) -> None:
    """Write `calls.jsonl` with the call's row (and a decoy of another agent with the same id) and the Claude file where the CLI would have put it."""
    extra = {"tools": {"cwd": cwd, "session": session, "calls": [], "files_written": []}} if with_tools else {}
    env.write(call_row(call_id, fn, **extra) + call_row(call_id + 1, fn))
    folder = env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / "out"))
    folder.mkdir(parents=True, exist_ok=True)
    shutil.copy(CLAUDE_FIXTURE, folder / f"{SESSION}.jsonl")


def feed(env, sid, query):
    return env.client.get(url(sid, query))


def test_a_call_reads_the_claude_session_it_kept(env):
    build(env)
    page = feed(env, env.w3, f"call={CALL}&limit=200").json()
    assert page["source"] == "claude" and page["reason"] == "" and page["provider_session_id"] == SESSION
    assert page["agent"]["name"] == "W-3" and page["agent"]["kind"] == "step"
    assert page["resume"] == {"cwd": os.path.realpath(env.run_dir / "out"), "session_id": SESSION}, "the whole path: the row names the folder only from inside the run"
    kinds = [e["kind"] for e in page["events"]]
    assert "user" in kinds and "assistant" in kinds, kinds
    assert all(e["raw"].get("sessionId") == "u-0001" for e in page["events"] if e["kind"] == "user"), "the records of the file, not the rows of calls.jsonl"
    assert page["meta"]["model"] == "claude-fixture-1" and page["size"] > 0


def test_the_download_of_a_call_is_its_session_file(env):
    build(env)
    response = feed(env, env.w3, f"call={CALL}&format=jsonl")
    assert response.status_code == 200 and response.headers["content-disposition"] == "attachment; filename=session.jsonl"
    rows = [json.loads(line) for line in response.text.splitlines()]
    assert rows and rows[0]["type"] == "queue-operation" and not any(r.get("fn") for r in rows)


def test_a_cursor_pages_the_session_of_a_call(env):
    build(env)
    newest = feed(env, env.w3, f"call={CALL}&limit=2").json()
    older = feed(env, env.w3, f"call={CALL}&limit=2&before={newest['prev_before']}").json()
    assert len(newest["events"]) == 2 and older["events"] and older["events"][-1]["end"] <= newest["events"][0]["off"]


def test_the_call_parameter_on_a_chat_session_is_422_validation(env):
    error = error_of(feed(env, env.chat, f"call={CALL}"), 422, "validation")
    assert "call" in json.dumps(error["details"])
    error_of(feed(env, env.chat, f"call={CALL}&format=jsonl"), 422, "validation")
    error_of(feed(env, env.w3, "call=-1"), 422, "validation")
    error_of(feed(env, env.w3, f"call={CALL}&after=1&before=2"), 422, "validation")


def test_an_unknown_session_is_404_before_the_call_is_looked_at(env):
    error_of(feed(env, "cs_000000000fff", f"call={CALL}"), 404, "not_found")


def test_a_call_the_agent_never_made_is_404_and_another_agents_call_is_not_its_own(env):
    build(env)
    assert error_of(feed(env, env.w3, "call=99"), 404, "not_found")["message"] == "that call was not found"
    error_of(feed(env, env.w4, f"call={CALL}"), 404, "not_found")                      # the row is W-3's: W-4 has no call 12


def test_a_call_that_kept_no_session_is_a_page_with_a_reason(env):
    build(env, with_tools=False)
    page = feed(env, env.w3, f"call={CALL}")
    assert page.status_code == 200
    body = page.json()
    assert (body["source"], body["reason"], body["events"]) == ("none", "file_missing", [])


def test_a_run_with_no_calls_file_is_a_page_with_a_reason(env):
    body = feed(env, env.w3, f"call={CALL}").json()
    assert (body["source"], body["reason"], body["events"]) == ("none", "no_calls", [])


@pytest.mark.parametrize("session", [f"sub/../{SESSION}", f"../{SESSION}", "..", "a/b", f"{SESSION}/../{SESSION}", "x\x00y", ""])
def test_a_session_that_is_not_a_plain_id_is_refused(env, session):
    """`sub/../<uuid>` resolves to the real file INSIDE the folder: only the plain-id rule stops it."""
    build(env, session=session)
    body = feed(env, env.w3, f"call={CALL}").json()
    assert (body["source"], body["reason"], body["events"], body["provider_session_id"]) == ("none", "file_missing", [], None)


@pytest.mark.parametrize("cwd", ["../outside", "../../outside", "/abs/outside"])
def test_a_builder_folder_outside_the_run_folder_is_refused(env, cwd):
    """The Claude file of the OUTSIDE folder exists, under the name the CLI would give it: it is not read."""
    build(env, cwd=cwd)
    outside = os.path.realpath(os.path.join(env.run_dir, cwd)) if not os.path.isabs(cwd) else cwd
    planted = env.claude_dir.parent / encode_cwd(outside)
    planted.mkdir(parents=True, exist_ok=True)
    shutil.copy(CLAUDE_FIXTURE, planted / f"{SESSION}.jsonl")
    shutil.rmtree(env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / "out")))      # nothing is left under the run's own folder name
    body = feed(env, env.w3, f"call={CALL}").json()
    assert (body["source"], body["reason"], body["events"]) == ("none", "file_missing", [])


def test_a_builder_folder_that_is_a_link_out_of_the_run_folder_is_refused(env, tmp_path):
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    os.symlink(elsewhere, env.run_dir / "linked")
    build(env, cwd="linked")
    planted = env.claude_dir.parent / encode_cwd(os.path.realpath(elsewhere))
    planted.mkdir(parents=True, exist_ok=True)
    shutil.copy(CLAUDE_FIXTURE, planted / f"{SESSION}.jsonl")
    shutil.rmtree(env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / "out")))
    body = feed(env, env.w3, f"call={CALL}").json()
    assert (body["source"], body["events"]) == ("none", [])


def test_a_session_file_that_is_a_link_is_refused(env, tmp_path):
    build(env)
    folder = env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / "out"))
    target = tmp_path / "other.jsonl"
    shutil.move(folder / f"{SESSION}.jsonl", target)
    os.symlink(target, folder / f"{SESSION}.jsonl")
    body = feed(env, env.w3, f"call={CALL}").json()
    assert (body["source"], body["reason"]) == ("none", "file_missing")


def test_a_secret_is_scrubbed_from_the_session_of_a_call(env):
    build(env)
    folder = env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / "out"))
    secret = "ghp_" + "a" * 36
    with open(folder / f"{SESSION}.jsonl", "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"type": "user", "sessionId": "u-0001", "timestamp": "2026-12-01T10:05:00.000Z", "message": {"role": "user", "content": f"token {secret}"}}) + "\n")
    body = feed(env, env.w3, f"call={CALL}&limit=200")
    assert secret not in body.text and "token " in body.text


# ---- D565: a function agent's turn keeps its session in `agent-sessions/<agent>` -----------------------------------------------------------

FN_CWD = "agent-sessions/identity"
FN_CALL = 21


def build_function(env, *, session=SESSION, cwd=FN_CWD, with_tools=True) -> None:
    """The row of identity's call (and another agent's row with the same id as a decoy) and the Claude file where the CLI keys it: by the real path of the agent's folder."""
    extra = {"tools": {"cwd": cwd, "session": session}} if with_tools else {}
    env.write(call_row(FN_CALL, "identity", **extra) + call_row(FN_CALL, "audit", **extra) + call_row(FN_CALL + 1, "identity"))
    folder = env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / FN_CWD))
    folder.mkdir(parents=True, exist_ok=True)
    shutil.copy(CLAUDE_FIXTURE, folder / f"{SESSION}.jsonl")


def test_a_function_agents_call_reads_the_claude_session_it_kept(env):
    build_function(env)
    page = feed(env, env.identity, f"call={FN_CALL}&limit=200").json()
    assert page["source"] == "claude" and page["reason"] == "" and page["provider_session_id"] == SESSION
    assert page["agent"]["name"] == "identity" and page["agent"]["kind"] == "function"
    kinds = [e["kind"] for e in page["events"]]
    assert "user" in kinds and "assistant" in kinds, kinds
    assert all(e["raw"].get("sessionId") == "u-0001" for e in page["events"] if e["kind"] == "user"), "the records of the file, not the rows of calls.jsonl"


def test_the_download_of_a_function_agents_call_is_its_session_file(env):
    build_function(env)
    response = feed(env, env.identity, f"call={FN_CALL}&format=jsonl")
    assert response.status_code == 200 and response.headers["content-disposition"] == "attachment; filename=session.jsonl"
    assert json.loads(response.text.splitlines()[0])["type"] == "queue-operation"


def test_a_function_agents_call_that_kept_no_session_is_a_page_with_a_reason(env):
    """The switch was off when it ran (its row has no `tools`), or Codex answered it, or it ran in the owner's folder."""
    build_function(env, with_tools=False)
    body = feed(env, env.identity, f"call={FN_CALL}").json()
    assert (body["source"], body["reason"], body["events"]) == ("none", "file_missing", [])


def test_another_agents_call_is_not_a_function_agents(env):
    """Audit's row has the same id and the same `tools` as identity's: each agent reads only its own row, so the builder W-3 has no call 21."""
    build_function(env)
    error_of(feed(env, env.w3, f"call={FN_CALL}"), 404, "not_found")
    assert feed(env, env.identity, f"call={FN_CALL}").json()["agent"]["name"] == "identity"


@pytest.mark.parametrize("cwd", ["../outside", "../../outside", "/abs/outside", "agent-sessions/../../outside"])
def test_a_function_agents_folder_outside_the_run_folder_is_refused(env, cwd):
    """The Claude file of the OUTSIDE folder exists, under the name the CLI would give it: it is not read."""
    build_function(env, cwd=cwd)
    outside = os.path.realpath(os.path.join(env.run_dir, cwd)) if not os.path.isabs(cwd) else cwd
    planted = env.claude_dir.parent / encode_cwd(outside)
    planted.mkdir(parents=True, exist_ok=True)
    shutil.copy(CLAUDE_FIXTURE, planted / f"{SESSION}.jsonl")
    shutil.rmtree(env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / FN_CWD)))
    body = feed(env, env.identity, f"call={FN_CALL}").json()
    assert (body["source"], body["reason"], body["events"]) == ("none", "file_missing", [])


def test_a_function_agents_folder_that_is_a_link_out_of_the_run_folder_is_refused(env, tmp_path):
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    os.symlink(elsewhere, env.run_dir / "agent-sessions-link")
    build_function(env, cwd="agent-sessions-link")
    planted = env.claude_dir.parent / encode_cwd(os.path.realpath(elsewhere))
    planted.mkdir(parents=True, exist_ok=True)
    shutil.copy(CLAUDE_FIXTURE, planted / f"{SESSION}.jsonl")
    shutil.rmtree(env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / FN_CWD)))
    body = feed(env, env.identity, f"call={FN_CALL}").json()
    assert (body["source"], body["events"]) == ("none", [])


def test_a_function_agents_folder_written_absolute_is_refused_even_when_it_lies_inside_the_run_folder(env):
    """The row says where the CLI ran, relative to the run folder (G10): an absolute path is not that, though the real file sits exactly where it points."""
    build_function(env, cwd=str(env.run_dir / FN_CWD))
    assert os.path.isfile(env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / FN_CWD)) / f"{SESSION}.jsonl")
    body = feed(env, env.identity, f"call={FN_CALL}").json()
    assert (body["source"], body["reason"], body["events"]) == ("none", "file_missing", [])


@pytest.mark.parametrize("session", [f"../{SESSION}", "a/b", ".."])
def test_a_function_agents_session_that_is_not_a_plain_id_is_refused(env, session):
    build_function(env, session=session)
    body = feed(env, env.identity, f"call={FN_CALL}").json()
    assert (body["source"], body["reason"], body["events"], body["provider_session_id"]) == ("none", "file_missing", [], None)


# ---- a call that is still running (D891) -------------------------------------------------------------------------------------------------

def running(env, *, session=SESSION, cwd="out", call_id=CALL, agent="W-3") -> None:
    entry = {"call": call_id, "since": 1.0, "step": 3, "text": "", "tool": "", "tools": 0, "session": session, "cwd": cwd}
    (env.run_dir / "agent_live.json").write_text(json.dumps({"schema": "agent-live/1", "at": 1.0, "agents": {agent: entry}}), encoding="utf-8")


def test_a_running_call_reads_its_session_before_it_has_a_row_and_follows_it(env):
    build(env, call_id=1)                                         # call 1 ended; call 12 runs and has no row
    running(env)
    page = feed(env, env.w3, f"call={CALL}&limit=200").json()
    assert (page["source"], page["live"], page["provider_session_id"]) == ("claude", True, SESSION) and page["events"]
    path = env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / "out")) / f"{SESSION}.jsonl"
    with open(path, "ab") as fh:
        fh.write(json.dumps({"type": "user", "message": {"role": "user", "content": "newest"}}).encode() + b"\n")
    more = feed(env, env.w3, f"call={CALL}&after={page['next_after']}").json()
    assert [e["raw"]["message"]["content"] for e in more["events"]] == ["newest"] and more["live"] is True


def test_the_first_call_of_a_run_is_read_before_calls_jsonl_exists(env):
    build(env)
    env.calls.unlink()
    running(env)
    assert feed(env, env.w3, f"call={CALL}").json()["source"] == "claude"


def test_a_running_call_whose_file_is_not_written_yet_is_a_live_page_with_a_reason(env):
    running(env)
    page = feed(env, env.w3, f"call={CALL}").json()
    assert (page["source"], page["reason"], page["events"], page["live"]) == ("none", "file_missing", [], True)


def test_only_the_agents_own_running_call_of_a_live_run_is_read(env):
    build(env, call_id=1)
    running(env)
    error_of(feed(env, env.w3, "call=99"), 404, "not_found")
    error_of(feed(env, env.w4, f"call={CALL}"), 404, "not_found")
    env.t.projector.mark_ended(env.task, "crashed", "killed")                    # a killed run leaves its entry behind: it is not running
    error_of(feed(env, env.w3, f"call={CALL}"), 404, "not_found")


@pytest.mark.parametrize("session, cwd", [(f"sub/../{SESSION}", "out"), ("..", "out"), (None, "out"), (7, "out"), (SESSION, "../outside"), (SESSION, "/abs/outside"), (SESSION, ""), (SESSION, None)])
def test_a_running_call_passes_the_same_guards(env, session, cwd):
    build(env, call_id=1)
    running(env, session=session, cwd=cwd)
    if isinstance(cwd, str) and cwd.startswith(("..", "/")):
        folder = env.claude_dir.parent / encode_cwd(os.path.realpath(os.path.join(env.run_dir, cwd)))
        shutil.move(env.claude_dir.parent / encode_cwd(os.path.realpath(env.run_dir / "out")), folder)
    body = feed(env, env.w3, f"call={CALL}").json()
    assert (body["source"], body["reason"], body["events"]) == ("none", "file_missing", [])
