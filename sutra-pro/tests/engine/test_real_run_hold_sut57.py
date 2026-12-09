"""SUT-57 (D613, P135): a workflow whose own checks did not pass is not given its real run.

Disha's review of the first version asked: a done workflow with `checks_failed` can still get its live run, is that intended? No: it is an
omission. `_real_run_next` picked any `done` workflow with a `real_run` and no receipt row, and nothing read the atoms, so a program that failed
its own tests ran on the Requester's real data. The hold reads the atoms' own status (`failed`, `escalated`), not D598's `checks_failed` list
(a snapshot written when the build ended). No model, no network, no real run.
"""
import copy

import pytest
from test_engine_patches import j2ft, make_run, mock_mode, sort_run  # noqa: F401
from test_run_blockers import add_row, audited, checked_run, folder_run, receipts  # noqa: F401  (fixtures and helpers)

from sutra_app.engine import j2 as engine


@pytest.fixture
def started(monkeypatch):
    """What `_real_run_next` starts, recorded: the run itself, its questions and its guards are other tests' concern."""
    seen = []

    def arm(run):
        monkeypatch.setattr(run, "_real_run_once", lambda w: seen.append(w["id"]))
        monkeypatch.setattr(run, "_real_data_held", lambda w, r: False)
        monkeypatch.setattr(run, "_send_held", lambda w, r: False)
        monkeypatch.setattr(run, "_env_stops_real_run", lambda w, rr: False)
        monkeypatch.setattr(run, "_goal_done", lambda r: None)
        return run
    arm.seen = seen
    return arm


def atom(run, wid="W-2", status="escalated"):
    a = run._wf(wid)["atoms"][0]
    a["status"] = status
    return a


def test_a_done_workflow_whose_atom_failed_does_not_start_its_real_run(folder_run, started):
    run = started(checked_run(folder_run))
    atom(run, status="escalated")
    assert run._checks_open(run._wf("W-2")) == ["W-2.a1"]
    assert run._real_run_next({}) is False and started.seen == []
    atom(run, status="passed")      # the control: the same run, its check passed
    assert run._real_run_next({}) is True and started.seen == ["W-2"]


@pytest.mark.parametrize("status,held", [("failed", True), ("escalated", True), ("passed", False), (None, False), ("could not run", False)])
def test_only_the_engines_two_states_of_a_check_that_did_not_pass_hold(folder_run, started, status, held):
    """A check that could not run, or has no status, is P59's (`_unchecked` stops every real run): not held here."""
    run = started(checked_run(folder_run))
    a = atom(run, status=status)
    if status is None:
        a.pop("status")
    assert bool(run._checks_open(run._wf("W-2"))) is held
    assert run._real_run_next({}) is (not held)


def test_the_hold_reads_the_atom_by_the_engines_own_function_not_by_a_copy_of_its_statuses(folder_run, monkeypatch):
    """Review of 0.17.3: `_checks_open` listed ("failed", "escalated") itself. It asks `j2_schema.atom_status` now, so a change of what an atom that
    did not pass is changes the hold with it: an atom the function calls `verify_failed` is held on whatever its stored status says, and one it
    does not is not, even when it says "failed" (here, a failed try of a workflow that is still running and has tries left)."""
    import sys
    run = checked_run(folder_run)
    mod = sys.modules[type(run).__module__]
    w = run._wf("W-2")
    w["atoms"][0]["status"] = "odd"      # no status the engine writes: a copy of the two names would not hold it
    monkeypatch.setattr(mod.j2_schema, "atom_status", lambda a, wf=None, ended=False: "verify_failed" if a.get("status") == "odd" else "open")
    assert run._checks_open(w) == [w["atoms"][0]["id"]]
    w["atoms"][0]["status"] = "failed"      # the old copy would hold this one
    assert run._checks_open(w) == []


def test_a_failed_try_of_a_running_workflow_with_tries_left_is_not_a_check_that_did_not_pass(folder_run):
    """The engine's rule (atom_status) for an atom of a workflow that is still running: failed with tries left is open, not `verify_failed`.
    `_checks_open` is asked about done workflows, where this does not arise, so the answer for them is unchanged (the parametrized test above)."""
    run = checked_run(folder_run)
    w = run._wf("W-2")
    w["atoms"][0]["status"], w["atoms"][0]["attempts"], w["status"] = "failed", 1, "running"
    assert run._checks_open(w) == []


def test_the_read_question_does_not_list_a_held_run(folder_run, monkeypatch):
    run = checked_run(folder_run)
    second = copy.deepcopy(run._wf("W-2"))
    second.update(id="W-3", name="Check the folder again")
    second["atoms"][0]["id"] = "W-3.a1"
    run.workflows.append(second)
    asked = []
    monkeypatch.setattr(run, "_ask_user", lambda text, *a, **k: asked.append((text, k.get("handoff"))))
    atom(run, "W-2", "escalated")
    run._ask_read({})
    text, handoff = asked[-1]
    assert handoff[engine.READ_APPROVAL] == ["W-3"], handoff
    assert "W-3:" in text and "W-2:" not in text, text


def test_an_unjudged_real_run_is_not_held(folder_run, started):
    """P51: its run already ran and only Audit's call is owed: the hold is for runs that have not started."""
    run = started(checked_run(folder_run))
    atom(run, status="escalated")
    run.real_run_unjudged["W-2"] = ({}, {}, {})
    assert run._real_run_next({}) is True and started.seen == ["W-2"]


def test_the_ending_names_why_the_real_run_did_not_run(folder_run):
    run = checked_run(folder_run)
    assert "W-2's real run has not run" in run._real_run_open()      # no atom open: as before, no cause named
    assert not any("checks did not pass" in x for x in run._real_run_open())
    atom(run, status="escalated")
    run._wf("W-2")["atoms"].append({"id": "W-2.a2", "status": "failed"})
    assert [x for x in run._real_run_open() if x.startswith("W-2")] == [
        "W-2's real run has not run: its build's checks did not pass (W-2.a1, W-2.a2)"]


def test_the_ending_is_done_with_open_items_naming_the_cause(folder_run, monkeypatch):
    """Through `_goal_done`: the run does not wait for a run that will not start, and does not end "Done:"."""
    run = checked_run(folder_run)
    audited(run)
    monkeypatch.setattr(run, "_milestone", lambda r: False)
    monkeypatch.setattr(run, "_real_run_once", lambda w: pytest.fail("the real run must not start"))
    atom(run, status="escalated")
    run._goal_done({"say": "ready"})
    assert run.outcome.startswith("Done with open items"), run.outcome
    assert "W-2's real run has not run: its build's checks did not pass (W-2.a1)" in run.outcome, run.outcome


def test_a_check_wrong_fix_releases_the_hold(folder_run, started):
    """The same run, stateful: the atom passes after Adaptation's CHECK_WRONG (or a later build): the next call runs it."""
    run = started(checked_run(folder_run))
    a = atom(run, status="escalated")
    assert run._real_run_next({}) is False
    a["status"] = "passed"
    assert run._real_run_next({}) is True and started.seen == ["W-2"]


def test_a_superseded_workflow_never_blocks_its_fix(folder_run, started):
    run = started(checked_run(folder_run))
    atom(run, "W-2", "escalated")
    fix = copy.deepcopy(run._wf("W-2"))
    fix.update(id="W-3", name="Check the folder, fixed", status="done")
    fix["atoms"][0].update(id="W-3.a1", status="passed")
    run._wf("W-2")["status"] = "superseded"
    run.workflows.append(fix)
    assert run._real_run_next({}) is True and started.seen == ["W-3"]


def test_a_superseded_workflow_is_never_run_in_place_of_its_fix(folder_run, started):
    """Its atoms passed and it has no receipt: only `done` is run, so the fix is (the hold is not what keeps the old one out)."""
    run = started(checked_run(folder_run))
    atom(run, "W-2", "passed")
    fix = copy.deepcopy(run._wf("W-2"))
    fix.update(id="W-3", name="Check the folder, fixed", status="done")
    fix["atoms"][0].update(id="W-3.a1", status="passed")
    run._wf("W-2")["status"] = "superseded"
    run.workflows.append(fix)
    assert run._real_run_next({}) is True and started.seen == ["W-3"]


def test_the_hold_reads_the_atoms_not_d598s_list(folder_run, started):
    run = started(checked_run(folder_run))
    atom(run, status="passed")
    run._wf("W-2")["checks_failed"] = ["W-2.a1"]      # a stale snapshot: the atom passed since
    assert run._real_run_next({}) is True and started.seen == ["W-2"]
    started.seen.clear()
    run2 = started(checked_run(folder_run))
    atom(run2, status="escalated")
    run2._wf("W-2")["checks_failed"] = []      # the list is empty, the atom is not
    assert run2._real_run_next({}) is False and started.seen == []
