"""Batch 6: a wait for the Requester that a timer ends (P83 D507), a reminder that lets the run go on (P84 D508), a grant over the
budget asked at once (P85 D509), several questions kept whole (P86 D510), a stopped run's report (D511). Made-up runs, scripted
model replies, no network."""
import json
import time

from test_engine_patches import j2ft  # noqa: F401

ITEM = "Pulse has run on the real mailboxes and Slack."


def fresh(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261203-180000-0001")
    run.request = "Build Pulse and run it on my real mail."
    run.goal = {"statement": "Pulse", "done_when": [ITEM], "facts": []}
    run.status = "waiting"
    return run


def started_runs(run, monkeypatch):
    """The run thread wake starts, as what it would read (`woke`); nothing else runs."""
    seen = []
    monkeypatch.setattr(run, "_run_safe", lambda **k: seen.append(run.__dict__.get("woke")))
    return seen


def settle(seen, n):
    for _ in range(200):
        if len(seen) >= n:
            return
        time.sleep(0.01)


# ---- D507 (P83): "still running" is a wait, not another check; a set time ends it
def test_p83_still_going_waits_with_no_check_and_a_timer_resumes_identity(j2ft, tmp_path, monkeypatch):
    run = fresh(j2ft, tmp_path)
    monkeypatch.setattr(j2ft, "WAIT_MINUTES", 30)
    reply = {"to_requester": "Understood: we'll wait until you write back.", "to_agents": "@Audit Check the folder again.",
             "clause": "done_when", "confirmed": [], "still_to_be_confirmed": [], "instruction_to_adaptation": None,
             "next": "Audit", "wait": True}
    fmts = []
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, mock, **k: (fmts.append(fmt), dict(reply))[1])
    run._identity_hears_requester({"kind": "requester_answered", "answer": "It is still running.", "asked": ["Paste what it printed."]})
    assert '"wait": bool' in fmts[0]
    assert run.turn is None and run.paused["kind"] == "wait" and run.paused["questions"] == []
    assert run.chat[-1]["text"].endswith(reply["to_requester"]) and not any("@Audit" in m["text"] for m in run.chat)
    assert "wait" in j2ft.AUTO_ASK and run._auto_pick() is None
    seen, until = started_runs(run, monkeypatch), run.paused["until"]
    assert run.wake(until - 1) is False and not seen
    assert run.wake(until) is True
    settle(seen, 1)
    assert seen == ["(Code: no message from the Requester in 30 minutes since they said it was still going.)"]
    assert "No message from you in 30 minutes" in run.chat[-1]["text"]


def test_p83_a_reply_that_does_not_wait_goes_on_as_before(j2ft, tmp_path, monkeypatch):
    run = fresh(j2ft, tmp_path)
    reply = {"to_requester": "Thanks.", "to_agents": "@Audit Check it.", "clause": "done_when", "confirmed": [],
             "still_to_be_confirmed": [], "instruction_to_adaptation": None, "next": "Audit"}
    monkeypatch.setattr(run, "call", lambda *a, **k: dict(reply))
    run._identity_hears_requester({"kind": "requester_answered", "answer": "It finished.", "asked": ["Paste it."]})
    assert run.turn == "audit" and not run.paused


# ---- D508 (P84): a question still open after a set time is reminded; a fact question lets the run go on, once
def test_p84_an_open_fact_question_is_reminded_and_the_run_goes_on_once(j2ft, tmp_path, monkeypatch):
    run = fresh(j2ft, tmp_path)
    monkeypatch.setattr(j2ft, "REMIND_MINUTES", 60)
    q = [{"question": "What did the test run print when it ended?", "kind": "fact"}]
    run._ask_user("We need one thing from you.", q, "fact", handoff={"kind": "requester_answered"})
    until = run.paused["until"]
    assert until > time.time() + 3500
    seen = started_runs(run, monkeypatch)
    assert run.wake(until - 1) is False
    assert run.wake(until) is True
    settle(seen, 1)
    assert seen[0].startswith("Not yet (code: no answer after 60 minutes)")
    assert run.chat[-1]["who"] == "identity" and "still open after 60 minutes" in run.chat[-1]["text"] \
        and "goes on with the work that doesn't need your answer" in run.chat[-1]["text"]
    run.paused, run.status = None, "waiting"
    run._ask_user("We still need it.", q, "fact", handoff={"kind": "requester_answered"})      # the same question again
    p = run.paused
    assert run.wake(p["until"]) is True and run.paused is p and p["until"] is None and len(seen) == 1
    assert "The run waits for your answer." in run.chat[-1]["text"]
    assert run.wake(time.time() + 10 ** 6) is False      # reminded once


def test_p84_a_question_that_is_not_a_fact_is_only_reminded(j2ft, tmp_path, monkeypatch):
    run = fresh(j2ft, tmp_path)
    monkeypatch.setattr(j2ft, "REMIND_MINUTES", 60)
    run._ask_user("Raise or stop?", [{"question": "Raise the budget or stop?", "options": ["Raise", "Stop"]}], "limit",
                  handoff={"kind": "limit"})
    seen, p = started_runs(run, monkeypatch), run.paused
    assert run.wake(p["until"]) is True and run.paused is p and not seen
    monkeypatch.setattr(j2ft, "REMIND_MINUTES", 0)
    run.paused = None
    run._ask_user("Raise or stop?", [{"question": "Raise the budget or stop?", "options": ["Raise", "Stop"]}], "limit",
                  handoff={"kind": "limit"})
    assert "until" not in run.paused and run.wake(time.time() + 10 ** 6) is False      # off: no timer


# ---- D509 (P85): a grant over the budget is said with its numbers and asked at once, never refused into a repeat
def test_p85_a_grant_over_the_budget_left_asks_to_raise_or_stop(j2ft, tmp_path, monkeypatch):
    run = fresh(j2ft, tmp_path)
    monkeypatch.setattr(j2ft, "USD_BUDGET", None)
    run.budget, run.spent = 100, 0
    table = [{"name": "Write Problem", "cost": 100, "covers": [1]}, {"name": "Write Users", "cost": 48, "covers": [1]}]
    env = lambda w: {"name": w["name"], "envelope": {"money_limit": w["cost"], "model_call_limit": 2, "time_limit_minutes": 10,  # noqa: E731
                                                     "retry_limit": 1, "stop_loss": "stop"}}
    replies = {"priority": {"say": "@Adaptation Granted (148 of 100 left).", "decision": "GRANT",
                            "workflows": [env(w) for w in table], "next": "Adaptation"},
               "identity": {"say": "The plan costs more than the budget left.", "question": "Raise the budget or stop?"}}
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: json.loads(json.dumps(replies[fn])))
    run._turn_priority({"kind": "propose", "table": table, "why": "x"})
    assert run.turn == "identity" and run.handoff["kind"] == "limit" and run.handoff["budget_needed"] == 48
    assert run.handoff["reason"] == "Out of budget: the granted work needs 148 work credits and the budget has 100 left."
    assert run.handoff["resume"] == {"to": "priority", "handoff": {"kind": "propose", "table": table}}
    assert "needs 148 work credits and the budget has 100 left" in run.chat[-1]["text"]
    assert not any("Treated as REFUSE" in m["text"] for m in run.chat)
    run._identity_limit(run.handoff)
    q = run.paused["questions"][0]
    assert run.paused["kind"] == "limit" and q.get("budget") and q["budget"][0] >= 48


# ---- D510 (P86): several questions in one message keep their own words and question marks
def test_p86_several_questions_are_kept_whole_one_per_line(j2ft, tmp_path):
    run = fresh(j2ft, tmp_path)
    run._ask_user("Two things.", [{"question": "Is that Terminal window still busy, or is it back at the prompt?", "kind": "fact"},
                                  {"question": "Which folder did you start it in?", "kind": "fact"}], "fact",
                  handoff={"kind": "requester_answered"})
    assert run.paused["questions"][0]["question"] == ("Please send these:\n1. Is that Terminal window still busy, or is it "
                                                      "back at the prompt?\n2. Which folder did you start it in?")
    assert ";" not in run.paused["questions"][0]["question"]


# ---- D511: a stopped run's report says it stopped
def test_d511_a_stop_rewrites_the_report_from_the_last_pause(j2ft, tmp_path):
    from sutra_app.engine.host import loop
    run = fresh(j2ft, tmp_path)
    run.outcome = "Paused: Identity is waiting on the Requester (J2.g: a fact only the Requester knows)."
    run._make_report(review=False)
    run.outcome = "Stopped: stopped on request"
    host, traces = loop.Host.__new__(loop.Host), []
    host.run, host.trace = run, lambda t, d=None: traces.append(t)
    loop.Host._write_stopped_report(host)
    report = json.loads((run_dir(run) / "report.json").read_text(encoding="utf-8"))
    assert report["metrics"]["outcome"] == "Stopped: stopped on request" and not traces
    assert "Stopped before the end, so the reviewer did not run." in (run_dir(run) / "report.md").read_text(encoding="utf-8")


def test_d507_the_host_tick_hands_the_run_its_timer():
    from types import SimpleNamespace

    from sutra_app.engine.host import loop
    host, traces = loop.Host.__new__(loop.Host), []
    host.trace = lambda t, d=None: traces.append(t)
    loop.Host._wake(host, SimpleNamespace(wake=lambda: True))
    loop.Host._wake(host, SimpleNamespace())      # a run with no timers
    assert traces == ["run.woke"]


def run_dir(run):
    from pathlib import Path
    return Path(run.dir)
