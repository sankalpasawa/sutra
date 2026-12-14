"""D651 (P171): a gap the judge names on inputs, by another workflow's exact name in the plan, is wired by code (R-8). Run
j2-20261214-061735-8948: build_email_tracker scored 0.60, weakest inputs, "operating_design and build_sample_data are not in inputs_from"."""
from sutra_app.engine import j2_realization as R

MISSING = "its approach uses the operating design's direction rule and its tests use the sample fixtures, but operating_design and build_sample_data are not in inputs_from"


def plan(*rows):
    return {"workflows": [dict(r) for r in rows]}


def test_the_named_workflows_are_wired_and_nothing_else():
    p = plan({"name": "operating_design"}, {"name": "build_sample_data"}, {"name": "build_sample"},
             {"name": "build_email_tracker", "inputs_from": ["build_gmail_client"]}, {"name": "build_gmail_client"})
    wired = R.wire_inputs(p, {"build_email_tracker": {"score": 0.6, "weakest": "inputs", "missing": [MISSING]},
                              "operating_design": {"score": 0.95, "weakest": None, "missing": []}})
    assert wired == ["build_email_tracker"]
    assert p["workflows"][3]["inputs_from"] == ["build_gmail_client", "operating_design", "build_sample_data"]      # "build_sample" is not named whole


def test_no_loop_and_no_change_when_the_weakest_check_is_not_inputs():
    p = plan({"name": "build_pulse_runner", "inputs_from": ["build_settings_learning"]}, {"name": "build_settings_learning"})
    text = "Check (d) needs a sample-mode run, but the runner is built by build_pulse_runner. That workflow is not in inputs_from"
    assert R.wire_inputs(p, {"build_settings_learning": {"weakest": "inputs", "missing": [text]}}) == []      # the runner reads from it
    assert R.wire_inputs(p, {"build_settings_learning": {"weakest": "done_test", "missing": ["build_pulse_runner"]}}) == []
    assert "inputs_from" not in p["workflows"][1]
