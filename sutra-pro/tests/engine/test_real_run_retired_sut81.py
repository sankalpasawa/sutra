"""SUT-81 (D631, P154): a newer workflow's real run that checks every item an older one checks retires the older one, and Audit's
after_real_run names each item once. Made-up run and program: no network, no model, no real run's files."""
import copy

from test_engine_patches import FT, fresh_j2, inbox_run, j2ft, sort_run  # noqa: F401
from test_engine_patches import make_run, mock_mode  # noqa: F401
from test_run_blockers import TEST, audit_passes, checked_run, folder_run  # noqa: F401


def _two_real_runs(folder_run, old_checks, new_checks):
    """W-2 (older) and W-3 (newer, a copy of it): both done, neither has run, each with its own checks."""
    run = checked_run(folder_run)
    run.goal["item_checks"][TEST] = {"type": "real-run", "target": None}      # the item only a real run decides
    old = run._wf("W-2")
    new = copy.deepcopy(old)
    new.update(id="W-3", name="Check the folder again", section="W-3")
    old["real_run"]["checks"], new["real_run"]["checks"] = list(old_checks), list(new_checks)
    run.workflows.append(new)
    return run, old, new


def test_d631_a_newer_real_run_that_checks_the_same_items_retires_the_older_one(folder_run):
    run, old, new = _two_real_runs(folder_run, [2], [2])
    assert run._real_run_retired(old) == "W-3" and run._real_run_retired(new) is None
    assert run._awaiting_real_run(old) is False and run._awaiting_real_run(new) is True
    run._stamp_real_run_waiting()
    assert old["real_run_retired_by"] == "W-3" and old["awaiting_real_run"] is False
    assert run._real_run_items(pending=True).count(TEST) == 1, "the item waits for one real run, the newer one"
    assert run._real_run_next({}) is True
    assert run._ran_real_run("W-3") and not run._ran_real_run("W-2"), "the newer real run ran; the older one never runs"
    assert run._real_run_items(pending=True, own=True) == [] and not any("W-2" in x for x in run._real_run_open())
    assert run._real_run_next({}) is False, "nothing is left to run"


def test_d631_an_older_real_run_that_checks_more_stands_and_after_real_run_names_each_item_once(folder_run, monkeypatch):
    run, old, new = _two_real_runs(folder_run, [1, 2], [2])
    assert run._real_run_retired(old) is None, "the newer one does not check item 1, so the older one still runs"
    assert run._real_run_items(pending=True).count(TEST) == 2, "both real runs are to come for the item"
    run.cycle = 1
    audit_passes(run, monkeypatch)
    after = run.audits[-1]["after_real_run"]
    assert after.count(TEST) == 1 and len(after) == len(set(after)), after
