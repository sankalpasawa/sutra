"""SUT-57 (D613, P135): a workflow whose own checks did not pass is not given its real run.

Disha's review of the first version asked: a done workflow with `checks_failed` can still get its live run, is that intended? No: it is an
omission. `_real_run_next` picked any `done` workflow with a `real_run` and no receipt row, and nothing read the atoms, so a program that failed
its own tests ran on the Requester's real data. The hold reads the atoms' own status (`failed`, `escalated`), not D598's `checks_failed` list
(a snapshot written when the build ended). No model, no network, no real run.
"""
import copy
import sys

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


# ---- review of 0.17.4 (wide, lens t56-57, P1): a fix that passes releases the hold of the workflow it replaced. The state is built the way the
# engine builds it: the revision goes through `_register`, which is where a folder run loses `revises` (no section to take over) and writes `fix_of`.

def register_revision(folder_run, run, over="W-2"):
    p = folder_run.check(run, name=f"Revise {over}", fixes=(), checks=(2,))
    p.pop("real_run")
    p.update(revises=over, estimated_resources={"money": 8}, covers=[])
    reg, refused, _ = run._register([p])
    assert not refused and len(reg) == 1, refused
    return reg[0]


def test_the_engine_records_which_workflow_a_revision_replaces_also_without_a_section(folder_run):
    run = checked_run(folder_run)
    w3 = register_revision(folder_run, run)
    assert w3["revises"] is None and w3["fix_of"] == "W-2"      # a folder run has no section for it to take over; the planner's statement is kept
    assert "fix_of" not in run._wf("W-2") and "fix_of" not in run._wf("W-1")


def test_a_passing_revision_releases_the_hold_of_the_escalated_original(folder_run, started):
    run = started(checked_run(folder_run))
    atom(run, status="escalated")
    w3 = register_revision(folder_run, run)
    assert run._real_run_next({}) is False and started.seen == []      # the fix has not been built yet: still held
    w3["status"] = "done"
    w3["atoms"][0]["status"] = "escalated"
    assert run._checks_open(run._wf("W-2")) == ["W-3.a1"] and run._real_run_next({}) is False      # it failed too: held, naming ITS atom
    w3["atoms"][0]["status"] = "passed"
    assert run._checks_open(run._wf("W-2")) == []
    assert run._real_run_open() == ["W-2's real run has not run"]      # the line the end of the run reads: not the stale cause
    assert run._real_run_next({}) is True and started.seen == ["W-2"]      # W-2 carries the planned real run; the fix is built, it runs


def test_the_latest_revision_decides_and_a_revision_of_a_revision_counts(folder_run, started):
    run = started(checked_run(folder_run))
    atom(run, status="escalated")
    w3 = register_revision(folder_run, run)
    w3["status"] = "done"
    w3["atoms"][0]["status"] = "escalated"
    w4 = register_revision(folder_run, run, "W-3")      # W-3 failed too; W-4 fixes it
    w4["status"] = "done"
    w4["atoms"][0]["status"] = "passed"
    assert run._checks_open(run._wf("W-2")) == [] and run._real_run_next({}) is True and started.seen == ["W-2"]


def test_a_revision_that_is_not_done_never_releases_it(folder_run, started):
    run = started(checked_run(folder_run))
    atom(run, status="escalated")
    w3 = register_revision(folder_run, run)
    for status in ("registered", "running", "failed"):
        w3["status"] = status
        w3["atoms"][0]["status"] = "passed"
        assert run._checks_open(run._wf("W-2")) == ["W-2.a1"] and run._real_run_next({}) is False


def test_the_summary_does_not_count_the_flag_of_an_original_a_done_revision_took_over(folder_run):
    run = checked_run(folder_run)
    w2 = run._wf("W-2")
    w2["checks_failed"] = ["W-2.a1"]
    assert run._metrics()["workflows"]["built_checks_failed"] == 1
    w3 = register_revision(folder_run, run)
    w3["status"] = "done"
    summary = run._metrics()["workflows"]
    # W-1 and W-3 are settled; W-2 still waits for its real run, which the revision does not take over
    assert (summary["built_checks_failed"], summary["done"], summary["built_waiting_real_run"]) == (0, 2, 1), summary


# ---- second review of the real-run hold (D613, P135/P136, amended again): the chain of revisions is walked, through a failed one, once, and the
# summary, the part and the hold read the same row.

def revise(folder_run, run, over, status, atom_status="passed"):
    w = register_revision(folder_run, run, over)
    w["status"] = status
    w["atoms"][0]["status"] = atom_status
    return w


def test_a_fix_chain_through_a_failed_revision_releases_the_original(folder_run, started):
    """W-2 done with an escalated atom, W-3 revises W-2 and ends failed, W-4 revises W-3 and ends done with passing atoms."""
    run = started(checked_run(folder_run))
    atom(run, status="escalated")
    revise(folder_run, run, "W-2", "failed", "escalated")
    assert run._checks_open(run._wf("W-2")) == ["W-2.a1"] and run._real_run_next({}) is False      # the fix failed and nothing replaced it: held
    revise(folder_run, run, "W-3", "done", "passed")
    assert run._checks_open(run._wf("W-2")) == []
    assert run._real_run_next({}) is True and started.seen == ["W-2"]      # W-2 carries the planned real run; its chain ends in a program that passes
    assert run._real_run_open() == ["W-2's real run has not run"]


def test_the_latest_done_revision_of_a_chain_with_a_failed_link_decides(folder_run, started):
    run = started(checked_run(folder_run))
    atom(run, status="escalated")
    revise(folder_run, run, "W-2", "failed", "escalated")
    revise(folder_run, run, "W-3", "done", "escalated")      # the one that finally got built has a check that did not pass
    assert run._checks_open(run._wf("W-2")) == ["W-4.a1"] and run._real_run_next({}) is False and started.seen == []


def test_a_loop_in_the_revision_links_ends_the_walk(folder_run, started):
    run = started(checked_run(folder_run))
    atom(run, status="escalated")
    w3 = revise(folder_run, run, "W-2", "done", "passed")
    run._wf("W-2")["fix_of"] = w3["id"]      # W-2 replaces W-3 and W-3 replaces W-2
    run._wf("W-3")["revises"] = run._wf("W-3")["id"]      # and W-3 replaces itself
    assert run._checks_open(run._wf("W-2")) == [] and run._checks_open(w3) == ["W-2.a1"]      # each reads the other's atoms; neither loops


def test_the_summary_the_part_and_the_hold_read_the_same_row_when_a_done_revisions_atom_escalates_later(folder_run):
    """W-3 fixed W-2 and its build ended clean (its `checks_failed` list is empty); an atom of W-3 escalates after that. The list is a snapshot,
    the atom is live: the hold, the run summary, the part's flag and the activity line all name W-3 as not settled."""
    run = checked_run(folder_run)
    atom(run, status="escalated")
    run._wf("W-2")["checks_failed"] = ["W-2.a1"]
    w3 = revise(folder_run, run, "W-2", "done", "passed")
    w3["checks_failed"] = []
    studio = sys.modules[type(run).__module__].j2_studio
    before = run._metrics()["workflows"]
    assert (before["built_checks_failed"], before["done"]) == (0, 2) and not run._checks_open(run._wf("W-2"))
    w3["atoms"][0]["status"] = "escalated"      # it escalated after the build ended
    after = run._metrics()["workflows"]
    assert run._checks_open(run._wf("W-2")) == ["W-3.a1"]
    assert (after["built_checks_failed"], after["done"]) == (2, 1), after      # W-2 (through its revision) and W-3 itself; only the clean W-1 is settled
    snap = {"workflows": run._all_wfs(), "chat": []}
    parts = {p["workflows"][-1]: p for p in studio.build(snap)["parts"]}
    assert (parts["W-1"]["checks_failed"], parts["W-2"]["checks_failed"], parts["W-3"]["checks_failed"]) == (False, True, True), parts
    assert studio.flagged(run._wf("W-2"), run._all_wfs()) and studio.flagged(w3, run._all_wfs()) and not studio.flagged(run._wf("W-1"), run._all_wfs())


def test_the_list_follows_an_atom_that_escalates_after_the_build_ended_on_every_write_of_the_rows(folder_run):
    run = checked_run(folder_run)
    w2 = run._wf("W-2")
    assert not w2.get("checks_failed")
    w2["atoms"][0]["status"] = "escalated"
    run.save("workflows.json", run.workflows)      # any write of the rows
    assert w2["checks_failed"] == ["W-2.a1"] and not run._wf("W-1").get("checks_failed")
    run.save("workflows.json", run.workflows)
    assert w2["checks_failed"] == ["W-2.a1"]      # once, not again


@pytest.mark.parametrize("status", ["registered", "held", "running", "failed", "unfunded"])
def test_the_list_is_only_kept_for_a_done_row(folder_run, status):
    run = checked_run(folder_run)
    w2 = run._wf("W-2")
    w2["status"] = status
    w2["atoms"][0]["status"] = "escalated"
    run.save("workflows.json", run.workflows)
    assert not w2.get("checks_failed")


def test_a_try_that_will_be_retried_is_not_added(folder_run):
    run = checked_run(folder_run)
    w2 = run._wf("W-2")
    w2["atoms"][0].update(status="failed", attempts=1)
    w2["status"] = "running"
    assert run._stamp_checks_failed() is False and not w2.get("checks_failed")
