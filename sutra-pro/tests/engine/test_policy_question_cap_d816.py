"""D816 (P295, R-150): pulse-slack-32 (22 Dec, 18:01-18:03) — Adaptation sent Identity 8 POLICY_QUESTIONs in one proposal round, each
"I propose no new work", and Identity answered each (about $1 a turn). Identity now answers at most POLICY_ANSWERS_MAX in a round; the
next reply is taken as Adaptation's proposal and goes to Priority. No model (mock mode)."""
from test_engine_patches import inbox_run, j2ft  # noqa: F401  (fixtures used by name)


def test_after_two_rulings_the_next_question_is_a_proposal_not_a_third_turn_of_identity(inbox_run, j2ft, monkeypatch):
    run, seen = inbox_run, []

    def call(fn, fmt, *a, **k):
        seen.append(fn)
        if fn == "adaptation":
            return {"say": "@Identity I propose no new work. Close the run?", "act": "POLICY_QUESTION", "about": "charter",
                    "workflows": [], "next": "identity"}
        return {"say": "@Adaptation Yes: close it, nothing new.", "answer": "Close it.", "user_question": None}

    monkeypatch.setattr(run, "call", call)
    run._handoff("adaptation", kind="propose", why="The Requester said: build nothing new.")
    for _ in range(6):
        if run.turn == "adaptation":
            run._turn_adaptation(run.handoff)
        elif run.turn == "identity" and run.handoff.get("kind") == "question":
            run._identity_question(run.handoff)
        else:
            break
    assert j2ft.POLICY_ANSWERS_MAX == 2
    assert seen.count("identity") == 2 and seen.count("adaptation") == 3, seen
    assert run.turn != "identity" or run.handoff.get("kind") != "question"
    assert any(e["type"] == "invalid_move" and "taken as Adaptation's proposal" in str(e.get("detail") or e) for e in run.events)


def test_a_new_proposal_round_starts_its_own_count(inbox_run, monkeypatch):
    run = inbox_run
    monkeypatch.setattr(run, "call", lambda fn, fmt, *a, **k: {"say": "@Adaptation Proceed.", "answer": "Proceed.", "user_question": None})
    run._identity_question({"frm": "adaptation", "question": "q", "resume": {"to": "adaptation", "handoff": {"kind": "propose", "why": "x"}}})
    assert run.handoff.get("answered") == 1
    run._identity_question({"frm": "adaptation", "question": "q", "resume": {"to": "adaptation", "handoff": {**run.handoff}}})
    assert run.handoff.get("answered") == 2
