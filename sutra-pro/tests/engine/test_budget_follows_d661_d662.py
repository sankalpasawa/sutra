"""D661 (P180, R-32) and D662 (P181, R-11), from run j2-20261214-111441-e754.

D661: W-13's builder saw its envelope (time_limit_minutes 20, retry_limit 2) and made them Pulse's own run limits, so the first
30-day read stopped in the first mailbox. A builder's brief no longer carries the envelope; code still enforces it.
D662: a project step had $60 left and 3 of its 100 credits, so Adaptation proposed no more fixes. A step's credits now follow
its dollars, as in dollar mode."""
from test_engine_patches import inbox_run, j2ft  # noqa: F401


def _mode(run, monkeypatch, step_usd):
    """The fixture's run reads the globals of its own (reloaded) j2 module."""
    g = type(run)._top_up.__globals__
    monkeypatch.setitem(g, "USD_BUDGET", None)
    monkeypatch.setitem(g, "STEP_USD", step_usd)


def test_a_builder_is_not_shown_its_envelope(inbox_run):
    w = {"id": "W-1", "name": "guard", "purpose": "p", "outputs": ["guard.py"], "completion_check": "c", "atoms": [],
         "envelope": {"money_limit": 4, "model_call_limit": 11, "time_limit_minutes": 20, "retry_limit": 2, "stop_loss": "s"}}
    brief, calls, retries = inbox_run._build_start(w)
    assert "envelope" not in brief and "time_limit_minutes" not in str(brief)
    assert (calls, retries) == (11, 2)      # still enforced by code


def test_a_steps_credits_follow_its_dollars(inbox_run, monkeypatch):
    _mode(inbox_run, monkeypatch, 100.0)
    inbox_run.usd_limit, inbox_run.usd_used = 100.0, 40.0
    inbox_run.budget, inbox_run.spent = 100, 97
    assert inbox_run._top_up(10) is True and inbox_run.budget > 100


def test_no_dollar_limit_no_top_up(inbox_run, monkeypatch):
    _mode(inbox_run, monkeypatch, None)
    inbox_run.budget, inbox_run.spent = 100, 97
    assert inbox_run._top_up(10) is False and inbox_run.budget == 100
