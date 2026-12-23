"""D842: run j2-20261222-081715-eeb0's planner sent two replies that were not readable JSON; both were thrown away, the run went on with
an empty plan (0 workflows) and spent $4.19. A reply is now read more tolerantly, kept when it still cannot be read, asked for again
with the error and its place, and a run with no plan stops. Offline only: made-up data, no model."""

import pytest
from test_engine_patches import FT, inbox_run, j2ft  # noqa: F401  (fixtures used by name)

from sutra_app.engine import j2_realization, llm
from sutra_app.library.replies import extract_json

GOAL = {"statement": "A list of open threads", "done_when": ["The list names every open thread"]}
BAD = '{"factors": ["a "quoted" word"], "workflows": []}'


@pytest.mark.parametrize("text,want", [
    (r'{"pattern": "^\d+\s$", "ok": "a\nb"}', {"pattern": r"^\d+\s$", "ok": "a\nb"}),
    (r'{"path": "D:\Work\\x", "u": "\u00e9 \user"}', {"path": r"D:\Work\x", "u": "\u00e9 \\user"}),
    ('{"text": "line one\nline\ttwo"}', {"text": "line one\nline\ttwo"}),
    ('{"signals": ["facts_given":"yes", "open:no", "known" : "no"], "a": "b"}', {"signals": ["facts_given:yes", "open:no", "known:no"], "a": "b"}),
    ('```json\n{"body": "a {b}\n```\nc", "n": 1}\n```', {"body": "a {b}\n```\nc", "n": 1}),
])
def test_the_slips_of_a_long_reply_are_read(text, want):
    assert extract_json(text) == want


def test_an_error_names_its_place_in_the_reply():
    with pytest.raises(ValueError):
        extract_json(BAD)
    why = j2_realization.unreadable(BAD)
    assert "line 1, column 18" in why and "quoted" in why
    assert j2_realization.unreadable("no object here") == "no JSON object in reply"


def replies(monkeypatch, *texts):
    """llm.ask answers with texts in turn (the last one again); returns the user texts it was sent."""
    sent, left = [], list(texts)

    def ask(system, user, mock, **kw):
        sent.append(user)
        return left.pop(0) if len(left) > 1 else left[0]
    monkeypatch.setattr(llm, "ask", ask)
    return sent


def test_an_unreadable_plan_is_asked_for_again_with_the_error_and_the_reply(monkeypatch):
    sent = replies(monkeypatch, BAD, '{"workflows": [{"name": "a"}]}')
    kept = []
    s = j2_realization.Session(lambda m: None, lambda *a: kept.append(a))
    assert s.ask_plan("s", "THE TASK", None) == {"workflows": [{"name": "a"}]}
    assert sent[0] == "THE TASK" and sent[1].startswith("THE TASK") and "line 1, column 18" in sent[1] and BAD in sent[1]
    assert "must be a list" not in sent[1]
    assert [(who, raw) for who, raw, _ in kept] == [("adaptation", BAD)] and s.calls == 2


def test_a_plan_that_never_reads_or_names_no_workflow_raises(monkeypatch):
    replies(monkeypatch, BAD)
    with pytest.raises(j2_realization.NoPlan) as e:
        j2_realization.plan_goal({**GOAL, "brief": True}, log=lambda m: None)
    assert e.value.calls == j2_realization.PLAN_TRIES and "readable JSON" in str(e.value)
    sent = replies(monkeypatch, "{}")
    with pytest.raises(j2_realization.NoPlan):
        j2_realization.plan_goal({**GOAL, "brief": True}, log=lambda m: None)
    assert len(sent) == 2      # the plan, and once more with its faults named; no judge call


def test_the_run_keeps_the_replies_and_stops(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    monkeypatch.setattr(run, "real", None, raising=False)
    run.goal = dict(run.goal or GOAL)

    def plan_goal(goal, keep=None, **kw):
        for _ in range(2):
            keep("adaptation", BAD, "Expecting ',' delimiter at line 1")
        raise j2ft.j2_realization.NoPlan("no reply of 3 was readable JSON", 3)
    monkeypatch.setattr(j2ft.j2_realization, "plan_goal", plan_goal)
    before, calls = len(run.chat), run.calls
    assert run._realization_plan({"kind": "propose"}) is None
    assert run.turn is None and run.outcome.startswith("Stopped: the planner gave no plan") and run.calls == calls + 3
    for n in (1, 2):
        with open(f"{run.dir}/planner_reply_{n}.txt", encoding="utf-8") as f:
            assert f.read() == BAD
    said = [m["text"] for m in run.chat[before:]]
    assert any("planner_reply_1.txt" in t and "delimiter" in t for t in said)
    n = len(run.chat)
    run._plan_progress("  adaptation: 95s (reply was not JSON)")
    assert len(run.chat) == n


def test_a_pair_is_joined_only_inside_a_list():
    for text in ('{"a": "b": "c"}', '{"a": ["k": 1]}', '{"a": ["k": {"b": 1}]}'):
        with pytest.raises(ValueError):
            extract_json(text)
