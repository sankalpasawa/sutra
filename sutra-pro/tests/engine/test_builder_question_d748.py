"""D748 (P243): with the board on (J2_BOARD=1) a tools builder's format gets the board's question field, as a page or document builder's
already has, and an answered question is added to its next attempts' task. Board off: the format and the flow are as before. Made-up run
and replies: no network, no model."""
from test_builder_retry_sut77 import _build
from test_engine_patches import FT, j2ft  # noqa: F401
from test_pulse_blockers import BLOCKED

QUESTION = {"to": "requester", "about": "the mailbox", "text": "Which Gmail label holds the invoices?"}


def test_board_off_the_format_is_as_before(j2ft, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_BOARD", raising=False)
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261217-120000-d748")
    assert run._tools_fmt() == run.TOOLS_FMT


def test_board_on_a_tools_builder_may_ask_and_its_next_attempt_has_the_answer(j2ft, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_BOARD", "1")
    run0 = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261217-120001-d748")
    fmt = run0._tools_fmt()
    assert '"question"' in fmt and fmt.endswith("}") and fmt.startswith(run0.TOOLS_FMT[:-1])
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
