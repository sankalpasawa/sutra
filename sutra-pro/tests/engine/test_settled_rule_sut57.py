"""SUT-57 (D614, P136): "settled" is one rule, for the run summary, the part counters and the web counters.

Disha's review of the first version: the summary counted a workflow that waits for its real run out of `done`, while the studio's part counters
still counted it, so "N of M parts built" and the summary disagreed. D598's `checks_failed` had the same gap. Now `j2_studio.UNSETTLED` names the
flags code stamps on a done workflow that is not a clean finish, `flagged(x)` reads them on a row or a part, and `CODE_FLAGS` (what no agent's state
shows) is the same tuple. No model, no network.
"""
import sys

import pytest
from test_engine_patches import j2ft, make_run, mock_mode, sort_run  # noqa: F401
from test_run_blockers import checked_run, folder_run  # noqa: F401  (fixtures and helpers)

from sutra_app.engine import j2, j2_studio


def row(wid, status, sec, **flags):
    return {"id": wid, "name": f"Build {wid}", "section": sec, "status": status, "cost": 1, "charged": True, "calls_used": 0, "retries_used": 0, **flags}


def snapshot(flag):
    """One clean done part, one done part that wears `flag`, one failed part."""
    return {"workflows": [row("W-1", "done", "a"), row("W-2", "done", "b", **{flag: True}), row("W-3", "failed", "c")]}


def studio_of(run):
    """The studio module the run itself uses (the fixtures load the engine afresh, so it is not the one imported above)."""
    return sys.modules[type(run).__module__].j2_studio


def counts(run, snap):
    run.workflows = list(snap["workflows"])
    studio = studio_of(run)
    return (run._metrics()["workflows"]["done"], studio.build(snap)["done"],
            studio.deliverable_record(snap, None, {"form": "page"})["check"]["parts_done"])


def test_the_two_flags_are_the_engines_own_and_the_agents_state_strips_the_same_tuple():
    assert j2_studio.UNSETTLED == ("awaiting_real_run", "checks_failed")
    assert j2.CODE_FLAGS is j2_studio.UNSETTLED


@pytest.mark.parametrize("flag", j2_studio.UNSETTLED)
def test_unsettled_is_one_rule_for_the_summary_and_both_part_counters(flag, folder_run):
    run = checked_run(folder_run)
    assert counts(run, snapshot(flag)) == (1, 1, 1)


def test_a_clean_snapshot_counts_every_done_part(folder_run):
    run = checked_run(folder_run)
    snap = {"workflows": [row("W-1", "done", "a"), row("W-2", "done", "b"), row("W-3", "failed", "c")]}
    assert counts(run, snap) == (2, 2, 2)


def test_a_new_flag_is_covered_without_editing_the_counters(folder_run, monkeypatch):
    """The two counters and the summary read UNSETTLED, not the two names: a future flag is one edit."""
    run = checked_run(folder_run)
    monkeypatch.setattr(studio_of(run), "UNSETTLED", j2_studio.UNSETTLED + ("a_future_flag",))
    assert counts(run, snapshot("a_future_flag")) == (1, 1, 1)


def test_the_summary_counts_each_kind_apart(folder_run):
    run = checked_run(folder_run)
    run.workflows = [row("W-1", "done", "a"), row("W-2", "done", "b", checks_failed=["W-2.a1"]), row("W-3", "done", "c", checks_failed=["W-3.a1"])]
    summary = run._metrics()["workflows"]
    assert (summary["done"], summary["built_checks_failed"], summary["built_waiting_real_run"], summary["registered"]) == (1, 2, 0, 3), summary


def test_flagged_reads_a_row_and_a_part_alike():
    assert j2_studio.flagged({"checks_failed": ["x"]}) and j2_studio.flagged({"awaiting_real_run": True})
    assert not j2_studio.flagged({}) and not j2_studio.flagged({"checks_failed": [], "awaiting_real_run": False})
