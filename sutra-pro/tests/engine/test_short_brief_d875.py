"""D875 (P314): a short brief. Identity asks at most five questions, one card at a time with its options and with no model call between them,
and settles the rest as someone who does such work for a living. No live model: scripted replies."""
import json
import re

import pytest
from test_engine_patches import j2ft  # noqa: F401

QS = [{"question": f"Question {c}?", "options": [f"{c} one", f"{c} two"], "about": "detail"} for c in "ABC"]


def asked(j2ft, tmp_path, monkeypatch, questions):
    """A run whose Identity asks `questions` once: (the run, each intake handoff that came back)."""
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261224-100000-0001")
    back = []
    reply = {"say": "Before we start.", "enough": False, "next": "Requester", "questions": questions}

    def call(fn, fmt, task, mock, *a, **k):
        back.append(task)
        return json.loads(json.dumps(reply))
    monkeypatch.setattr(run, "call", call)
    run.post("user", "Make me something good.")
    run._run()
    return run, back


def say(run, text, **meta):
    run.post("user", text, **meta)
    run._run()


def test_each_question_is_its_own_card_and_code_asks_the_next(j2ft, tmp_path, monkeypatch):
    run, calls = asked(j2ft, tmp_path, monkeypatch, QS)
    assert run.paused["questions"] == [{"question": "Question A?", "options": ["A one (recommended)", "A two", j2ft.REST_FOR_ME]}]
    say(run, "Option 2")
    assert run.paused["questions"][0]["question"] == "Question B?" and "Question 2 of 3." in run.chat[-1]["text"]
    say(run, "something of my own")
    assert run.paused["questions"][0]["options"] == ["C one (recommended)", "C two"], "the last card leaves nothing to decide after it"
    assert len(calls) == 1 and not run.intake, "no model call while a question is left"
    say(run, "Option 1")
    assert run.intake == [{"asked": ["Question A?", "Question B?", "Question C?"], "answer": "1. A two\n2. something of my own\n3. C one"}]
    assert len(calls) == 2


def test_the_rest_is_left_to_the_team_with_one_click(j2ft, tmp_path, monkeypatch):
    run, calls = asked(j2ft, tmp_path, monkeypatch, [{"question": "Which name and address?", "options": []}] + QS[:2])
    say(run, "Option 3")
    assert run.intake[0]["answer"] == "1. A one\n2. B one\n3. You decide." and len(calls) == 2


def test_at_most_five_questions_in_all(j2ft, tmp_path, monkeypatch):
    seven = [{"question": f"Q{i}?", "options": ["yes", "no"]} for i in range(7)]
    run, calls = asked(j2ft, tmp_path, monkeypatch, seven)
    assert 1 + len(run.paused["rest"]) == j2ft.ASK_MAX == 5
    say(run, "Option 3")
    assert "Record the charter now" in calls[1], "five asked: the next turn writes the charter"
    assert not run.paused


def test_decide_for_me_answers_all_of_them_once_or_waits_for_all(j2ft, tmp_path, monkeypatch):
    run, _ = asked(j2ft, tmp_path, monkeypatch, QS)
    run.auto = True
    assert run._auto_pick()[0] == j2ft.AUTO_ASSUME
    say(run, j2ft.AUTO_ASSUME, auto=True)
    assert run.intake[0]["answer"] == "1. A one\n2. B one\n3. C one"
    held, _ = asked(j2ft, tmp_path / "held", monkeypatch, QS[:2] + [{**QS[2], "about": "money"}])
    held.auto = True
    assert held._auto_pick() is None, "one of them is the Requester's own"


def test_a_general_factor_needs_a_stage(j2ft):
    r = j2ft.j2_realization
    plan = {"stages": [], "unplaced": [], "open_facts": [], "workflows": [{"name": "Make it", "stage": "build"}],
            "factors": [{"name": "how it is kept", "source": "general", "why": "w", "stages": []}]}
    assert "R1: general factor 'how it is kept' is owned by no stage" in r.plan_faults(plan, {"done_when": []})


def test_the_planner_sees_the_quality_points(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261224-100000-0002")
    monkeypatch.setattr(j2ft.j2_types, "quality_of", lambda name: ["It reads well."])
    assert "- It reads well." in run._quality_note()
    monkeypatch.setattr(j2ft.j2_types, "quality_of", lambda name: [])
    assert run._quality_note() == ""


@pytest.mark.parametrize("word", ["agent", "website", "site", "page", "screen", "app", "dashboard", "software", "code"])
def test_the_new_wording_names_no_kind_of_work(j2ft, word):
    """The owner: the change must work for any goal, so what it tells the model names no kind of result."""
    intake = j2ft.OPEN_INTAKE.split("- First think")[1].split("List in facts")[0]
    quality = j2ft.j2_realization.QUALITY_TEXT.split("Keep at least two")[1].split("A done-when")[0]
    with open(j2ft.os.path.join(j2ft.J2_DIR, "adaptation.md"), encoding="utf-8") as f:
        general = f.read().split("- `general`: what generally")[1].split("- `research`")[0]
    assert not re.search(rf"\b{word}s?\b", intake + quality + general, re.I)
