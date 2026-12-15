"""D667 (P183, R-35): the plan judge is shown the Requester's brief. Run j2-20261214-143319-2585: charter item 21 said "covers
all 7 sections in the brief"; the judge saw only the charter, scored HANDOFF 0.00 and asked what "the four failure cases" were."""
from sutra_app.engine import j2_realization

GOAL = {"statement": "Pulse", "done_when": ["HANDOFF covers the four failure cases in the brief"]}


def test_the_judge_sees_the_brief_when_it_is_given():
    task = j2_realization.judge_task({**GOAL, "requester_brief": "5. When something goes wrong: no digest arrived"}, {}, {}, {})
    assert "REQUESTER'S BRIEF" in task and "no digest arrived" in task


def test_no_brief_no_line():
    assert "REQUESTER'S BRIEF" not in j2_realization.judge_task(GOAL, {}, {}, {})
