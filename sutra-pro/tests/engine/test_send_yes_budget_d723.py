"""D723 (P222, R-79), from Pulse Lite run j2-20261216-094029-0531: the owner said yes to the send, code ran the real run (exit 0, Kaivan
got the DM), and Audit's reading of it was refused by the budget. That answer is taken outside the turn loop, so the budget stop was
not caught there: the run ended "Stopped: BudgetReached: ..." with no question. It is now asked, as a budget stop in a turn is."""
from test_engine_patches import inbox_run, j2ft  # noqa: F401

Q = {"question": "Send it for real now?", "options": ["Yes, send it", "No, don't send"]}


def test_p222_a_budget_stop_after_the_send_yes_asks_to_raise_the_budget(inbox_run, j2ft, monkeypatch):
    run = inbox_run

    def judge_refused(r):
        raise j2ft.llm.BudgetReached(28.45, 29.95, need=1.68)

    monkeypatch.setattr(run, "_goal_done", judge_refused)
    run.paused = {"kind": "send_approval", "to": "identity", "questions": [Q], "handoff": {"send_approval": "W-18", "r": {}}}
    run.chat.append({"who": "user", "text": "Option 1"})
    run._run()                                                    # before P222 the BudgetReached left _run
    assert run.paused and run.paused["handoff"].get("budget_stop")
    assert run.outcome == "Stopped: budget reached, $28.45 of $29.95."
