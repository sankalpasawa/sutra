"""D700 (P207, R-40): a run counted in dollars says dollars to the owner. Run 5fef's chat said "Code added 12360 work credits from the dollars
left" and "Budget 6260/22453 used", numbers that mean nothing to the owner; a run counted in credits says what it said before."""
from test_engine_patches import FT, inbox_run, j2ft  # noqa: F401  (fixtures used by name)

from sutra_app.engine.fnodes.registry import _BUDGET_USED_RE


def test_a_dollar_run_says_what_is_spent_in_dollars_and_no_credit_top_up_line(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    monkeypatch.setattr(j2ft, "USD_BUDGET", 99.93)
    run.usd_used, run.usd_limit, run.spent, run.budget = 55.63, 99.93, 6260, 22453
    assert run._spent_words() == "Spent $55.63 of $99.93"
    assert run._money_of({"cost": 220}) == ""
    read = _BUDGET_USED_RE.search(f"within limits. {run._spent_words()}. Runs now.")
    assert read and (read["usd"], read["limit"]) == ("55.63", "99.93"), "the step's check reads the same sentence"
    monkeypatch.setattr(run, "_usd_credits", lambda usd: 50_000)
    before = len(run.chat)
    run._top_up()
    assert run.budget == 56_260 and len(run.chat) == before, "the top-up is bookkeeping: an event, no chat line"


def test_a_credit_run_says_credits_as_before(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    monkeypatch.setattr(j2ft, "USD_BUDGET", None)
    monkeypatch.setattr(j2ft, "STEP_USD", None)
    run.spent, run.budget = 120, 400
    assert run._spent_words() == "Budget 120/400 used" and run._money_of({"cost": 30}) == "money 30, "
