"""D807 (P277, R-130): pulse-slack-30 (j2-20261221-154414-f991). The Requester's note about the signed-in `claude -p` reached Identity while
it was asking where the Anthropic key is; Identity's aside reply said it understood, yet the question card stayed open and the run stayed
paused. Now the reply sees the open question, the model says whether the note answers it, and code then goes on with the note as the
answer, as a click would. Code decides nothing about the words."""
from sutra_app.engine import j2 as engine

NOTE = "No API key: Pulse Lite calls the signed-in claude -p for every judgment."


def paused_run(tmp_path, monkeypatch):
    run = engine.J2Run(run_dir=tmp_path / "runs" / "j2-20261221-154414-f991")
    run.paused = {"kind": "fact", "questions": [{"question": "Where should Pulse Lite get the Anthropic key?", "options": []}],
                  "to": "identity", "handoff": {}, "msg": 1, "about": None}
    run.status, run.done = "waiting", True
    seen = {}
    monkeypatch.setattr(engine, "_ask", lambda tag, system, user, *a, **k: seen.setdefault("user", user) and seen["reply"])
    started = []
    monkeypatch.setattr(engine.threading, "Thread", lambda target=None, **k: type("T", (), {"start": lambda s: started.append(target)})())
    return run, seen, started


def test_a_note_that_answers_the_open_question_lets_the_run_go_on_with_it(tmp_path, monkeypatch):
    run, seen, started = paused_run(tmp_path, monkeypatch)
    seen["reply"] = '{"say": "Your note answers my question, so I take it as your answer.", "change": null, "answers": true}'
    run._aside_reply(NOTE)
    assert "Where should Pulse Lite get the Anthropic key?" in seen["user"] and "YOUR OPEN QUESTION" in seen["user"]
    assert run.status == "running" and run.woke == NOTE and not run.done
    assert started == [run._run_safe]
    assert run.chat[-1]["who"] == "identity" and "take it as your answer" in run.chat[-1]["text"]


def test_a_note_that_does_not_answer_it_leaves_the_question_open(tmp_path, monkeypatch):
    run, seen, started = paused_run(tmp_path, monkeypatch)
    seen["reply"] = '{"say": "Thanks. I still need to know where the key is.", "change": null, "answers": false}'
    run._aside_reply("How far along is the team?")
    assert run.status == "waiting" and run.paused and started == [] and "woke" not in run.__dict__


def test_without_an_open_question_the_reply_is_not_shown_one_and_answers_does_nothing(tmp_path, monkeypatch):
    run, seen, started = paused_run(tmp_path, monkeypatch)
    run.paused, run.status = None, "running"
    seen["reply"] = '{"say": "The team is building.", "change": null, "answers": true}'
    run._aside_reply("How far along is the team?")
    assert "YOUR OPEN QUESTION" not in seen["user"] and started == [] and "woke" not in run.__dict__


def test_a_question_answered_meanwhile_is_not_answered_twice(tmp_path, monkeypatch):
    run, seen, started = paused_run(tmp_path, monkeypatch)
    p = run.paused
    run.paused = dict(p)      # the Requester clicked an option, and a new pause came up, while Identity was writing
    assert run._aside_answers(p, NOTE) is False and started == [] and run.status == "waiting"
