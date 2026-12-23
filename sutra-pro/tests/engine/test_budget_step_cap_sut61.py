"""CHARACTERIZATION of today's behaviour for SUT-61 (D600). These tests pin what the engine does now; they are NOT a statement of what it
should do. If a later change adds a raise-or-stop question for a step's credits, these tests are meant to fail and be rewritten with it.

The ticket (a 0.16.2 project step, run j2-20261208-123459-024f; the run folder was not available, so none of this was checked against it):
the step's credits ran out "without asking the Requester to raise or stop", and the project page kept saying "Working". The triage could not
prove the mechanism, so this file reproduces the owner's scenario with the mock engine and records what happens. Setup, as the orchestrator
makes a project step (`orchestrator/tasks.py:760`): `J2_BUDGET` = `J2_BUDGET_CAP` = the slice (82 here), so `budget_room` is 0 (`j2.py:87-89`);
`J2_FORCE_AUDIT_FAIL=1` fails three items; the first cycle spends exactly 70, so 12 credits are left. D810: no rate card; each workflow costs
Adaptation's own estimate.

What the mock engine does (j2.py lines are those of this commit):
  * Priority's grant needs more than the 12 left (26): `_register` hands off to `_over_budget` (j2.py:11047, :11078), which says "Over budget ...
    You decide: raise the budget or stop." and asks Identity (`_identity_limit`, j2.py:8841). The Requester IS asked. The question has no
    "Add N work credits" option: `room` is 0 (j2.py:8855), so `add` is 0 (j2.py:8858), and "Keep going" is withheld for a limit that names the
    credits it needs. Only "Leave out ..." and "Finish as it is" remain. That is D320(b) (no raise card for a step's credits), by design;
    the chat line before the question still says "raise the budget or stop".
  * D810: grants below a rate-card floor are no longer refused (there is no card), so that second path is gone.
  * Not reproduced: a silent idle (the run never stopped without a status of `waiting` in any variant tried) and a silent end without a question
    in a full run. The one silent end the code has is `_finish_only_option` (j2.py:8986-8993): when "Leave out" is empty and a site exists the lone
    option "Finish as it is" is applied with a system line and no question. The third test pins it by calling `_identity_limit` directly, as
    `budget_cap()` in tests/engine/legacy/j2_flow_test.py does; a full run that reaches it (every failing item core) was not built.
So whether the reporter's step ended on one of these or stalled somewhere else (the host, the project page) is NOT explained by this file.

Mock engine only, one brief, one fake browser: no network, no model. A real planner may grant differently."""
import pytest
from test_engine_patches import BREW_LAB, fresh_j2, mock_mode, say  # noqa: F401

SLICE = 60      # D809: the one path's offline run needs 76 credits; at 60 its step runs out with work still to fund (the website run's 82)


@pytest.fixture
def step_j2(tmp_path):
    """J2 as a project step makes it: the budget is the slice and so is the cap, and Audit fails three items."""
    with fresh_j2(tmp_path, J2_BUDGET=SLICE, J2_BUDGET_CAP=SLICE, J2_FORCE_AUDIT_FAIL="1") as mod:      # D810: the library, schema and board switches it also set went
        yield mod


def new_run(j2, tmp_path):
    return j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261104-100004-7f3a")


def test_sut61_characterization_a_step_with_12_credits_left_and_grants_over_them_is_asked_with_no_raise_option(step_j2, tmp_path):
    j2 = step_j2
    run = new_run(j2, tmp_path)
    say(run, BREW_LAB)
    assert run.spent <= SLICE and run.budget == SLICE and j2.budget_room(run.budget) == 0      # D809: the one path's own numbers
    assert run.status == "waiting"
    assert run.paused and run.paused["kind"] == "limit", "the Requester is asked: the step does not idle and does not end on its own"
    question = run.paused["questions"][0]
    assert question["question"].startswith(("The team needs your decision.", "Some parts don't fit in the work you approved.",
                                             "The work you approved is used up."))      # D810: the mock proposes its whole plan, Priority cuts it
    assert [o.split(" ")[0] for o in question["options"]] == ["Leave", "Finish"]
    assert question["options"][0].startswith("Leave out item") and question["options"][1].startswith("Finish as it is")
    assert not any(o.startswith(("Add ", "Keep going")) for o in question["options"]), "no raise for a step's credits (D320 b)"
    assert "budget" not in question, "and no amount rides on the question"
    assert run.outcome.startswith("Paused: Identity is waiting on the Requester")


# D810: test_sut61_characterization_grants_below_the_rate_card_floor_end_in_a_repeat_question_with_no_raise_option retired: there is no rate card, so no floor refuses a grant


def test_sut61_characterization_with_no_credits_left_to_fund_a_part_a_step_finishes_without_a_question(step_j2, tmp_path):
    """The one silent end the code has (j2.py:8986-8993, `_finish_only_option`): the credits left fund no workflow, there is no room to add, "Leave
    out" is empty, and a site exists, so "Finish as it is" is applied with a system line and the run ends with no question and no `pause`.
    D320(b) makes this the designed end of a step's credits. Pinned so that a change to it is deliberate."""
    j2 = step_j2
    run = new_run(j2, tmp_path)
    run.set_output("website")
    run.sites = ["<!doctype html><p>v1</p>"]
    run.spent = run.budget      # not one credit left (D810: no rate card, so one credit is the least a workflow costs)
    assert j2.budget_room(run.budget) == 0
    before = len(run.chat)
    run._identity_limit({"reason": "Out of budget", "out_of_budget": True})
    said = [m["text"] for m in run.chat[before:] if m["who"] == "system"]
    assert any(t.startswith("Only one option was possible (Finish as it is") for t in said), said
    assert not run.paused, "no question was asked"
    assert run.outcome.startswith("Done with open items: shipped as is as the only option")
