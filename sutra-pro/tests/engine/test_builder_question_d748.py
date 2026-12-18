"""D748 (P243): a tools builder's format has the board's question field, as a page or document builder's has with the board on, and an
answered question is added to its next attempts' task; a question for the Requester goes to Identity. Made-up run and replies: no network,
no model."""
from test_builder_retry_sut77 import _build
from test_engine_patches import FT, j2ft  # noqa: F401
from test_pulse_blockers import BLOCKED

QUESTION = {"to": "requester", "about": "the mailbox", "text": "Which Gmail label holds the invoices?"}


def test_a_tools_builder_may_ask_with_or_without_the_board(j2ft, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_BOARD", raising=False)
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261217-120000-d748")
    fmt = run._tools_fmt()
    assert '"question"' in fmt and fmt.endswith("}") and fmt.startswith(run.TOOLS_FMT[:-1])


def test_its_next_attempt_has_the_answer(j2ft, tmp_path, monkeypatch):
    asked = []

    def answered(self, asker, question, attempt, role=None):
        asked.append((asker["id"], question["text"]))
        return {"id": "Q-1", "status": "answered", "answered_by": "identity", "answer": "The label is Invoices/2026."}
    monkeypatch.setattr(j2ft.J2Run, "_ask_board", answered)
    run, w, prompts = _build(j2ft, tmp_path, monkeypatch, [{"blocked": True, "blocked_reason": BLOCKED, "question": QUESTION},
                                                            {"blocked": False, "blocked_reason": None, "write": True}])
    assert asked == [("W-1", QUESTION["text"])]
    assert len(prompts) == 2 and w["status"] == "done"
    assert "The label is Invoices/2026." in prompts[1] and "The label is Invoices/2026." not in prompts[0]


def test_a_question_for_the_requester_goes_to_identity(j2ft, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_BOARD", raising=False)
    run, w, prompts = _build(j2ft, tmp_path, monkeypatch, [{"blocked": False, "blocked_reason": None, "write": True, "question": QUESTION}])
    assert run.board_asks and QUESTION["text"] in run.board_asks[0]["question"]
