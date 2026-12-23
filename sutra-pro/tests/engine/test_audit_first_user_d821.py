"""D820, D821 (P299): Pulse v29 passed Audit, then an outside review found 26 problems none of the checklist items named (a false all-clear when
Slack fails, double sends). Audit now uses the result as its first real users would and tries to break it (D820, audit.md), and a high or critical
extra issue it files stops done until it is fixed or the Requester accepts it (D821). Audits written before say nothing (serious_extras), so a saved
run keeps the verdict it ended with."""
import pytest

from sutra_app.engine.fnodes.registry import workable_problems
from test_engine_patches import j2, make_run, mock_mode  # noqa: F401  (fixtures)

ITEM = {"id": "F-1", "item": 1, "criterion": "The digest lists what needs each person.", "verdict": "PASS", "pass": True, "note": "ran it"}


def extra(severity, verdict="NEEDS_REVISION", text="When Slack cannot be read, the DM says nothing needs them."):
    return {"id": "F-2", "criterion": text, "verdict": verdict, "severity": severity, "note": "stopped Slack, ran it"}


def audit(*extras, serious=True, **more):
    return {"output": None, "version": 1, "results": [ITEM], "rubric": [], "conditions": [], "extra_issues": list(extras),
            **({"serious_extras": True} if serious else {}), **more}


@pytest.mark.parametrize("severity", ["high", "critical"])
def test_a_serious_extra_issue_stops_done(j2, severity):
    a = audit(extra(severity))
    assert j2.workable(a) == [f"extra issue F-2 (NEEDS_REVISION, {severity}): When Slack cannot be read, the DM says nothing needs them."]
    assert workable_problems(a) == j2.workable(a)


@pytest.mark.parametrize("x", [extra("medium"), extra("low"), extra("high", "PASS_WITH_WARNING"), extra(None)])
def test_a_minor_or_passing_extra_issue_does_not(j2, x):
    assert j2.workable(audit(x)) == [] == workable_problems(audit(x))


def test_an_audit_written_before_keeps_its_verdict(j2):
    assert j2.workable(audit(extra("critical"), serious=False)) == []


def test_accepted_by_its_text_or_id_it_no_longer_stops_done(j2):
    x = extra("high")
    assert j2.workable(audit(x, accepted=[x["criterion"]])) == [] == j2.workable(audit(x, accepted=["F-2"]))


def test_when_the_requester_finishes_with_open_items_a_serious_extra_issue_is_accepted_too(make_run):
    run = make_run()
    run.audits = [audit(extra("critical"), extra("low", text="The header could be shorter."))]
    run._accept_open()
    assert "When Slack cannot be read, the DM says nothing needs them." in run.accepted and "The header could be shorter." not in run.accepted


def test_a_fix_of_an_extra_issue_is_told_what_the_issue_is(make_run):
    run = make_run()
    run.audits = [audit(extra("critical"))]
    found = run._fix_findings({"fixes": ["F-2"]})
    assert [f["criterion"] for f in found] == ["When Slack cannot be read, the DM says nothing needs them."] and found[0]["severity"] == "critical"


def test_audit_is_told_to_be_the_first_user_and_try_to_break_it(j2):
    import os
    text = open(os.path.join(os.path.dirname(j2.__file__), "agents", "j2", "audit.md"), encoding="utf-8").read()
    assert "## Be its first real user" in text and "Try to make it fail the way real use will" in text
    assert "A high or critical extra issue stops done" in text and "Passing a result because every listed item passes." in text
