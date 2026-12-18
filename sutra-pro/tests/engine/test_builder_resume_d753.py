"""D753 / P247: a tools builder's retry was a new Claude session that started from nothing (task again, plus the failed checks); the session
was saved (--session-id, D549) but never continued. Now a retry continues it (--resume) and is sent only what is new; a session that could
not be continued is dropped. Made-up run and replies: no network, no model."""
import os
import uuid
from pathlib import Path

from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.models import ConnectorConfig, RouteContext
from sutra_app.engine.port import ToolGrant
from test_engine_patches import FT, j2ft  # noqa: F401
from test_pulse_blockers import BLOCKED, PROFILE, wf

SID = str(uuid.uuid4())


def _run(j2ft, tmp_path, monkeypatch, replies, fail_first=False):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261218-130000-d753")
    run._apply_output(FT)
    run.goal, run.budget = {"statement": "profile the mail", "done_when": [PROFILE], "charter_items": [PROFILE]}, 100
    os.makedirs(run._out_dir(), exist_ok=True)
    w = wf("W-1", "Profile the real data", "running")
    run.workflows = [w]
    j2ft.add_workflow_agent("W-1")
    sent = []

    def call(fn, fmt, prompt, mock, **kw):
        sent.append((prompt, (kw.get("tools") or {}).get("resume")))
        run.__dict__.setdefault("builder_sessions", {})[fn] = SID      # what _call_steps records from the CLI's reply
        if fail_first and len(sent) == 2:
            raise RuntimeError("No conversation found with session ID")
        r = replies[min(len(sent), len(replies)) - 1]
        if r.get("write"):
            (Path(run._out_dir()) / "notes").mkdir(exist_ok=True)
            (Path(run._out_dir()) / "notes" / "W-1.md").write_text("# Profile\n")
        return {"say": "@Coordination done", "human_output": "I wrote it.", "atom_human_output": "The profile.",
                **{k: v for k, v in r.items() if k != "write"}}
    run.call = call
    run._run_tools(w, {"id": "W-1", "name": w["name"], "outputs": w["outputs"]}, 3)
    return sent


BLOCK = {"blocked": True, "blocked_reason": BLOCKED}
DONE = {"blocked": False, "blocked_reason": None, "write": True}


def test_a_retry_continues_the_builders_session_with_only_what_is_new(j2ft, tmp_path, monkeypatch):
    sent = _run(j2ft, tmp_path, monkeypatch, [BLOCK, DONE])
    (first, r1), (second, r2) = sent
    assert r1 is None and r2 == SID
    assert first.startswith("YOU ARE") and second.startswith("ATTEMPT 2 OF") and "YOUR WORKFLOW" not in second


def test_a_session_that_cannot_be_continued_is_dropped_and_the_next_attempt_starts_afresh(j2ft, tmp_path, monkeypatch):
    sent = _run(j2ft, tmp_path, monkeypatch, [BLOCK, DONE, DONE], fail_first=True)
    assert [r for _, r in sent][:2] == [None, SID]
    assert len(sent) == 3 and sent[2][0].startswith("YOU ARE"), "after the failed resume, the whole task again"


def test_the_cli_is_told_to_resume_that_session(tmp_path):
    out = tmp_path / "run" / "out"
    out.mkdir(parents=True)
    grant = ToolGrant(tools=("Read",), allow=("Read",), cwd=str(out), root=str(out.parent), usd=0.5, log_chars=10, resume=SID)
    conn = ClaudeConnector(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work"))
    plan = conn._oneshot_plan("u", system="s", kind="text", model=None, effort="high", timeout=60, ctx=RouteContext(), images=(),
                              tools=(), schema=None, partials=False, spent=0.0, run_tools=grant)
    argv = list(conn.build_command(plan).argv)
    assert argv[argv.index("--resume") + 1] == SID and "--session-id" not in argv
    fresh = conn.build_command(conn._oneshot_plan("u", system="s", kind="text", model=None, effort="high", timeout=60, ctx=RouteContext(),
                                                  images=(), tools=(), schema=None, partials=False, spent=0.0,
                                                  run_tools=grant.model_copy(update={"resume": "not-a-uuid"}))).argv
    assert "--resume" not in fresh and "--session-id" in fresh
