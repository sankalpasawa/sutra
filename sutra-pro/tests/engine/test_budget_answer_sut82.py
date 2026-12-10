"""D634 (SUT-82): the dollar question reads a bare number as dollars and says the raise back; a project step's options name dollars, so
what the option says is what is applied."""
import pytest
from test_engine_patches import fresh_j2


@pytest.fixture
def step_j2(tmp_path):
    """A project step's run: its dollars come as J2_STEP_USD (D489), with no J2_USD_BUDGET."""
    with fresh_j2(tmp_path / "step-env", J2_STEP_USD="40") as mod:
        yield mod


def stopped(mod, tmp_path):
    run = mod.J2Run(run_dir=tmp_path / "runs" / "j2-20261210-100000-0d63")
    run.usd_used = 39.9
    run._budget_stop(mod.llm.BudgetReached(39.9, 40.0, need=0.5))
    p, run.paused = run.paused, None
    run.decisions.append({"kind": p["kind"], "asked": [p["questions"][0]["question"]], "answer": ""})
    return run, p


@pytest.mark.parametrize("text, usd", [("80", 80.0), ("+20", 20.0), ("12.50", 12.5), ("1,000", 1000.0), ("$80", 80.0),
                                       ("Add $10 and keep going", 10.0), ("2", None), ("80 please", None), ("add 30", None), ("", None)])
def test_d634_a_bare_number_is_dollars_and_a_single_digit_stays_an_option(step_j2, text, usd):
    assert step_j2.stated_usd(text) == usd


def test_d634_a_project_steps_option_names_dollars_not_credits(step_j2, tmp_path):
    assert step_j2.USD_BUDGET is None and step_j2.STEP_USD == 40.0
    run, p = stopped(step_j2, tmp_path)
    text = step_j2.numbered(p["questions"])
    assert "[adds $" in text and "work credits" not in text, text


def test_d634_a_typed_80_is_added_and_said_back_with_the_new_limit(step_j2, tmp_path):
    run, p = stopped(step_j2, tmp_path)
    before = run.usd_limit
    run._budget_answer(p["handoff"], p["questions"][0], "80")
    assert run.decisions[-1]["budget_added"] == 80.0 and run.usd_limit == pytest.approx(before + 80)
    said = [m["text"] for m in run.chat if m["who"] == "identity" and m.get("to_user")]
    assert said[-1] == f"Adding $80: new limit {step_j2.fmt_usd(before + 80)} (API price).", said
