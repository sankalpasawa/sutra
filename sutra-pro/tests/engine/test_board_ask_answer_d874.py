"""D874 (P314): a builder's question on the board gets an answer and the builder goes on. A workflow not built yet answers from its
recorded plan; an answer nobody could give ("not mine", "not recorded") takes Identity's path, and Identity's answer (or the Requester's,
when Identity asks them) is stored on the Q-n entry; the same question to the same target is answered from the board with no new call;
a blocked builder whose question was answered on its last attempt gets one more attempt, once; and board.json is written on every change.
Made-up runs and replies: no network, no model."""
import json
from pathlib import Path

from sutra_app.engine import j2_board, views
from sutra_app.library import wire
from test_builder_retry_sut77 import _build
from test_engine_patches import FT, j2ft  # noqa: F401
from test_pulse_blockers import BLOCKED, wf

RATES = {"to": "W-2", "about": "the rates file", "text": "Which file will hold the exchange rates, and in what currency?"}


def _run(j2ft, tmp_path, answers):
    """W-1 (running, its atom asking), W-2 (registered: not built yet), W-3 (running). Every answer-only call is recorded and
    answered from `answers` in turn (the last one repeats). Returns (run, the answer calls)."""
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261223-120000-d874")
    run._apply_output(FT)
    run.workflows = [wf("W-1", "Report script", "running"), wf("W-2", "Rates module", "registered"), wf("W-3", "Summary", "running")]
    run.workflows[1]["purpose"] = "Write rates.json with the day's EUR rates for the report"
    for wid in ("W-1", "W-2", "W-3"):
        j2ft.add_workflow_agent(wid)
    asked = []

    def call(fn, fmt, prompt, mock, **kw):
        assert kw.get("answer_only"), "only the board's answer calls run here"
        asked.append((fn, prompt))
        return {"answer": answers[min(len(asked), len(answers)) - 1]}
    run.call = call
    run.atom = "W-1.a1"
    return run, asked


# mutation: put back "the target workflow isn't built yet" -> red
def test_a_workflow_not_built_yet_answers_from_its_plan(j2ft, tmp_path):
    run, asked = _run(j2ft, tmp_path, ["rates.json, in EUR."])
    e = run._ask_board(run.workflows[0], RATES, 1)
    assert e["status"] == "answered" and e["answer"] == "rates.json, in EUR." and e["answered_by"] == "W-2", e
    assert e["answered_from"] == {"workflow": "W-2", "version": None}
    assert [fn for fn, _ in asked] == ["W-2"]
    assert "Write rates.json with the day's EUR rates" in asked[0][1] and '"plan"' in asked[0][1], "its plan is what it answers from"


def test_a_built_workflow_is_still_asked_without_its_plan(j2ft, tmp_path):
    run, asked = _run(j2ft, tmp_path, ["rates.json, in EUR."])
    run.workflows[1]["status"] = "done"
    run._ask_board(run.workflows[0], RATES, 1)
    assert '"plan"' not in asked[0][1], "a done workflow's prompt is as before"


# mutation: route only an empty answer -> red
def test_an_answer_nobody_could_give_goes_to_identity(j2ft, tmp_path):
    run, _ = _run(j2ft, tmp_path, ["Not mine to settle. The charter names the file."])
    e = run._ask_board(run.workflows[0], RATES, 1)
    assert e["status"] == j2_board.ROUTED and e["answer"] is None, e
    assert run.board_asks == [{"frm": "W-1", "question": f"Q-1 (the rates file): {RATES['text']}"}]
    assert any("could not answer it, so it goes to Identity" in m["text"] for m in run.chat)


def test_not_recorded_goes_to_identity_too(j2ft, tmp_path):
    run, _ = _run(j2ft, tmp_path, ["not recorded"])
    assert run._ask_board(run.workflows[0], RATES, 1)["status"] == j2_board.ROUTED and len(run.board_asks) == 1


def _identity(run, reply):
    run.call = lambda fn, fmt, prompt, mock, **kw: reply
    run._identity_question({"frm": "W-1", "question": run.board_asks[0]["question"],
                            "resume": {"to": "coordination", "handoff": {"kind": "schedule"}}})


# mutation: drop _board_settle from _identity_question -> red
def test_identitys_answer_is_stored_on_the_entry(j2ft, tmp_path):
    run, _ = _run(j2ft, tmp_path, ["not mine"])
    e = run._ask_board(run.workflows[0], RATES, 1)
    _identity(run, {"say": "@W-1 Builder rates.json, in EUR.", "clause": "rules", "answer": "rates.json, in EUR.", "user_question": None})
    assert e["status"] == "answered" and e["answer"] == "rates.json, in EUR." and e["answered_by"] == "identity", e
    assert e["answered_from"] == {"function": "identity"}


# mutation: drop the board_waiting line -> red
def test_when_identity_asks_the_requester_their_answer_is_stored(j2ft, tmp_path):
    run, _ = _run(j2ft, tmp_path, ["not mine"])
    e = run._ask_board(run.workflows[0], RATES, 1)
    _identity(run, {"say": "Which currency should the report use?", "clause": "", "answer": None,
                    "user_question": {"question": "Which currency should the report use?", "options": ["EUR", "USD"]}})
    assert run.paused and e["status"] == j2_board.ROUTED and run.board_waiting == ("Q-1", run.paused["msg"])
    assert run._board_requester_answered({"msg": -1}, "EUR") is None and e["status"] == j2_board.ROUTED, "another pause's answer is not it"
    run.board_waiting = ("Q-1", run.paused["msg"])
    assert run._board_requester_answered(run.paused, "EUR") is e
    assert e["status"] == "answered" and e["answer"] == "EUR" and e["answered_by"] == "requester", e


def test_the_run_hands_the_requesters_answer_to_the_board():
    """The one line in _run that does it (a whole run resumed from a pause is the flow tests' job)."""
    src = Path(__file__).resolve().parents[2].joinpath("sutra_app", "engine", "j2.py").read_text(encoding="utf-8")
    run_src = src.split("    def _run(self):", 1)[1].split("\n    def ", 1)[0]
    assert 'self._board_requester_answered(p, d.get("picked") or last_user)' in run_src


# mutation: drop same_answered from _ask_board -> red
def test_the_same_question_again_is_answered_from_the_board_with_no_call(j2ft, tmp_path):
    run, asked = _run(j2ft, tmp_path, ["rates.json, in EUR."])
    run._ask_board(run.workflows[0], RATES, 1)
    run.atom = "W-3.a1"
    again = run._ask_board(run.workflows[2], {**RATES, "text": "  which FILE will hold the exchange rates and in what currency "}, 1)
    assert len(asked) == 1, "no second answer call"
    assert again["status"] == "answered" and again["answer"] == "rates.json, in EUR." and again["answered_by"] == "W-2", again
    assert run.board["entries"][0]["used_by"] == ["W-3.a1"]


def test_a_question_in_other_words_is_asked(j2ft, tmp_path):
    run, asked = _run(j2ft, tmp_path, ["rates.json, in EUR."])
    run._ask_board(run.workflows[0], RATES, 1)
    run.atom = "W-3.a1"
    run._ask_board(run.workflows[2], {**RATES, "text": "Where are the rates kept?"}, 1)
    assert len(asked) == 2


def test_one_question_per_atom_still_holds(j2ft, tmp_path):
    run, asked = _run(j2ft, tmp_path, ["rates.json, in EUR."])
    run._ask_board(run.workflows[0], RATES, 1)
    second = run._ask_board(run.workflows[0], RATES, 2)
    assert second["status"] == "refused" and len(asked) == 1


# mutation: drop _save_board -> red
def test_board_json_is_written_on_every_change_and_is_board_1(j2ft, tmp_path):
    run, _ = _run(j2ft, tmp_path, ["rates.json, in EUR.", "not mine"])
    run._ask_board(run.workflows[0], RATES, 1)
    path = Path(run.dir) / "board.json"
    assert [e["id"] for e in json.loads(path.read_text())["entries"]] == ["Q-1"]
    run.atom = "W-3.a1"
    run._ask_board(run.workflows[2], {**RATES, "text": "Where are the rates kept?"}, 1)
    saved = json.loads(path.read_text())
    assert [(e["id"], e["status"]) for e in saved["entries"]] == [("Q-1", "answered"), ("Q-2", j2_board.ROUTED)]
    wire.BoardDoc.model_validate(saved)


ANSWERED = {"id": "Q-1", "status": "answered", "answered_by": "W-2", "answer": "rates.json, in EUR."}


def _answered(j2ft, monkeypatch, asked):
    def ask(self, asker, question, attempt, role=None):
        asked.append(attempt)
        return ANSWERED
    monkeypatch.setattr(j2ft.J2Run, "_ask_board", ask)


# mutation: drop the extra attempt -> red
def test_a_blocked_builder_answered_on_its_last_attempt_gets_one_more(j2ft, tmp_path, monkeypatch):
    asked = []
    _answered(j2ft, monkeypatch, asked)
    blocked = {"blocked": True, "blocked_reason": BLOCKED}
    run, w, prompts = _build(j2ft, tmp_path, monkeypatch, [blocked, blocked, {**blocked, "question": RATES},
                                                            {"blocked": False, "blocked_reason": None, "write": True}])
    assert asked == [3] and len(prompts) == 4 and w["status"] == "done", (asked, len(prompts), w["status"])
    assert "ATTEMPT 4 OF 4" in prompts[3] and "rates.json, in EUR." in prompts[3]
    assert any(e["type"] == "board_extra_attempt" for e in run.events)


def test_the_extra_attempt_comes_once(j2ft, tmp_path, monkeypatch):
    asked = []
    _answered(j2ft, monkeypatch, asked)
    blocked = {"blocked": True, "blocked_reason": BLOCKED, "question": RATES}
    run, w, prompts = _build(j2ft, tmp_path, monkeypatch, [{"blocked": True, "blocked_reason": BLOCKED}] * 2 + [blocked])
    assert len(prompts) == 4 and w["status"] == "failed" and w["failure"][0] == "parked", (len(prompts), w["status"], w.get("failure"))


def test_a_blocked_builder_whose_question_was_not_answered_is_parked_as_before(j2ft, tmp_path, monkeypatch):
    monkeypatch.setattr(j2ft.J2Run, "_ask_board", lambda self, *a, **kw: {"id": "Q-1", "status": j2_board.ROUTED})
    blocked = {"blocked": True, "blocked_reason": BLOCKED, "question": RATES}
    run, w, prompts = _build(j2ft, tmp_path, monkeypatch, [blocked])
    assert len(prompts) == 3 and w["status"] == "failed" and w["failure"][0] == "parked"


# ---- the part panel's questions (views.record)
def test_a_parts_record_lists_the_questions_its_workflows_asked_or_were_asked(monkeypatch):
    board = {"schema": "board/1", "entries": [
        {"id": "Q-1", "asked_by": "W-1", "to": "W-2", "question": "Which file?", "answer": "rates.json", "answered_by": "W-2", "status": "answered", "cycle": 1},
        {"id": "Q-2", "asked_by": "W-3", "to": "W-2.a1", "question": "What currency?", "answer": None, "answered_by": None, "status": j2_board.ROUTED},
        {"id": "Q-3", "asked_by": "W-3", "to": "audit", "question": "Is it checked?", "answer": None, "answered_by": None, "status": "refused"}]}
    monkeypatch.setattr(views, "_board_doc", lambda ctx: board)
    monkeypatch.setattr(views.j2_studio, "parts", lambda snap: [{"sec": "rates", "workflows": ["W-2"]}, {"sec": "report", "workflows": ["W-1"]}])
    got = views._part_questions(None, {}, "rates")
    assert [q["id"] for q in got] == ["Q-1", "Q-2"]
    assert got[0] == {"id": "Q-1", "asked_by": "W-1", "to": "W-2", "question": "Which file?", "answer": "rates.json", "answered_by": "W-2",
                      "status": "answered"}
    assert [q["id"] for q in views._part_questions(None, {}, "report")] == ["Q-1"]
    assert views._part_questions(None, {}, "nothing") == []


# ---- the team's log ("Worked for 12m"): a question is a question, not a finished part
# mutation: drop the `board` branch of j2_studio.stream -> red; drop board="ask" or board="answer" from _ask_board -> red
def test_the_teams_log_says_asked_and_answered(j2ft, tmp_path, monkeypatch):
    run, _ = _run(j2ft, tmp_path, ["rates.json, in EUR."])
    run._ask_board(run.workflows[0], RATES, 1)
    monkeypatch.setattr(views.j2_studio, "parts", lambda snap: [{"sec": "report", "name": "Report script", "person": "dev", "workflows": ["W-1"]},
                                                                {"sec": "rates", "name": "Rates module", "person": "kabir", "workflows": ["W-2"]}])
    lines = views.j2_studio.stream({"workflows": run.workflows, "chat": run.chat})
    assert [(x.get("who"), x["text"]) for x in lines] == [("dev", "sent a question to rates module."),
                                                          ("kabir", "answered a question from report script.")], lines


def test_audits_answer_on_the_board_is_not_an_audit(monkeypatch):
    monkeypatch.setattr(views.j2_studio, "parts", lambda snap: [])
    chat = [{"id": 1, "who": "audit", "text": "@W-1 Builder Q-1: the list has two items.", "board": "answer"},
            {"id": 2, "who": "adaptation", "text": "@W-1 Builder Q-2: one file.", "board": "answer"},
            {"id": 3, "who": "audit", "text": "Audit 1 is done."}]
    lines = views.j2_studio.stream({"chat": chat, "audits": [{"results": [{"verdict": "PASS"}]}]})
    assert lines[0]["who"] == "nora" and lines[0]["text"] == "answered a question from the team."
    assert "who" not in lines[1] and lines[1]["text"] == "answered a question from the team.", "Adaptation stays backstage, by its role"
    assert lines[2]["text"] == "checked everything on your list: all 1 good.", "the audit still reads its own result"


# mutation: drop "questions" from views.record -> red; drop _save_board -> red
def test_a_finished_run_still_shows_its_questions(j2ft, tmp_path, monkeypatch):
    """The board as the run saved it, read back through the two routes the page uses: `GET /api/board` and `GET /api/record`."""
    run, _ = _run(j2ft, tmp_path, ["rates.json, in EUR."])
    run._ask_board(run.workflows[0], RATES, 1)
    ctx = views.RunCtx("saved", run.run_id, str(run.dir), str(tmp_path / "runs"), None, None)
    monkeypatch.setattr(views.j2, "saved_snapshot_dir", lambda *a: {"workflows": run.workflows})
    monkeypatch.setattr(views.j2_studio, "parts", lambda snap: [{"sec": "report", "workflows": ["W-1"]}])
    monkeypatch.setattr(views.j2_studio, "record", lambda snap, sec: {"sec": sec})
    monkeypatch.setattr(views, "_part_how", lambda *a: [])
    board = json.loads(views.board(ctx, {}).body)
    assert [(e["id"], e["answer"]) for e in board["entries"]] == [("Q-1", "rates.json, in EUR.")]
    rec = json.loads(views.record(ctx, {"sec": "report"}).body)
    assert [(q["id"], q["status"]) for q in rec["questions"]] == [("Q-1", "answered")]
