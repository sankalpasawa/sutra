"""D705 (P212, R-59): run 5fef was a project step (J2_STEP_USD) whose credits P181 tops up from its dollars, past J2_BUDGET_CAP, so the
cap's room was below 0 and the limit question offered "Add -22353 work credits (the most allowed) ... [adds $0]". The owner chose it and nothing
was added. A raise of 0 or less is never offered; keep going says the dollars left."""
from test_engine_patches import fresh_j2  # noqa: F401


def test_a_step_past_its_credit_cap_is_offered_keep_going_with_the_dollars_left_never_a_negative_raise(tmp_path):
    with fresh_j2(tmp_path / "step", J2_STEP_USD="100", J2_BUDGET="100", J2_BUDGET_CAP="100") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-050943-5fef")
        run.set_output("website")
        run.sites = ["<!doctype html><p>v1</p>"]
        run.budget, run.spent, run.usd_limit, run.usd_used = 22453, 7120, 99.93, 94.0
        assert j2.budget_room(run.budget) < 0
        run._identity_limit({"reason": "The same problem came back four times in a row."})
        options = run.paused["questions"][0]["options"]
        assert not any("work credits" in o or "-22353" in o for o in options), options
        assert any(o.startswith("Keep going with the $5.93 left:") for o in options), options
        assert all(b >= 0 for b in run.paused["questions"][0].get("budget") or [0])
