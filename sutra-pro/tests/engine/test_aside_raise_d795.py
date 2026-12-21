"""D795 (P278, R-131): pulse-slack-30 (j2-20261221-154414-f991). The Requester wanted to add $100 while the team worked; the only way was
to wait for the question at the limit. Now Identity's note reply sees the budget and returns raise, the amount the Requester asked for (the
model reads it, code has no word list); code adds it as an approved raise and posts the new limit."""
from sutra_app.engine import j2 as engine
from sutra_app.engine.run_budget import RunBudget


def run_with(tmp_path, monkeypatch, reply, usd=30.0):
    monkeypatch.setattr(engine, "USD_BUDGET", usd)
    run = engine.J2Run(run_dir=tmp_path / "runs" / "j2-20261221-154414-f991")
    run.usd = RunBudget(usd)
    run.status = "running"
    seen = {}
    monkeypatch.setattr(engine, "_ask", lambda tag, system, user, *a, **k: seen.setdefault("user", user) and reply)
    return run, seen


def test_a_note_that_asks_for_more_raises_the_dollar_limit_and_says_so(tmp_path, monkeypatch):
    run, seen = run_with(tmp_path, monkeypatch, '{"say": "Done: I added $100.", "change": null, "answers": false, "raise": 100}')
    run._aside_reply("raise the budget by 100 dollars")
    assert "THE BUDGET: limit $30" in seen["user"]
    assert run.usd_limit == 130.0 and run.usd_raises[-1]["from"] == 30.0
    said = [m["text"] for m in run.chat if m["who"] == "identity"]
    assert any("new limit $130" in t for t in said) and said[-1].endswith("Done: I added $100.")


def test_no_raise_asked_changes_nothing(tmp_path, monkeypatch):
    run, _ = run_with(tmp_path, monkeypatch, '{"say": "The team is building.", "change": null, "answers": false, "raise": null}')
    run._aside_reply("how is it going?")
    assert run.usd_limit == 30.0 and run.usd_raises == []


def test_a_raise_far_above_the_limit_waits_for_the_limit_question(tmp_path, monkeypatch):
    run, _ = run_with(tmp_path, monkeypatch, '{"say": "That is large; confirm it at the limit.", "raise": 10000}')
    run._aside_reply("add 10000")
    assert run.usd_limit == 30.0 and run.usd_raises == []
