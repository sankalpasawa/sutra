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


# ---- review of 0.17.4 (wide, lenses t56-57 and ui): the activity line says the same as the part, and a done revision takes over the checks it replaced

def named(wid, status, sec, name, **flags):
    return {**row(wid, status, sec, **flags), "name": name}


def chat(*ids):
    return [{"id": n, "who": w, "text": f"{w} did it", "t": "09:0%d" % n} for n, w in enumerate(ids, 1)]


def test_the_activity_line_for_a_build_that_waits_for_its_real_run_is_not_finished():
    snap = {"workflows": [named("W-1", "done", "a", "Build the menu"), named("W-2", "done", "b", "Build the hours", awaiting_real_run=True),
                          named("W-3", "done", "c", "Build the map", checks_failed=["W-3.a1"])], "chat": chat("W-1", "W-2", "W-3")}
    got = [x["text"] for x in j2_studio.stream(snap)]
    assert got == ["finished the menu.", "built the hours, waiting for its real run.", "built the map, but its checks failed."], got


def test_a_flag_with_no_words_of_its_own_still_does_not_say_finished(monkeypatch):
    monkeypatch.setattr(j2_studio, "UNSETTLED", j2_studio.UNSETTLED + ("a_future_flag",))
    snap = {"workflows": [named("W-1", "done", "a", "Build the menu", a_future_flag=True)], "chat": chat("W-1")}
    assert [x["text"] for x in j2_studio.stream(snap)] == ["built the menu, but it is not settled."]


def revised(original_flags, revision_status="done", revision_flags=None, link="fix_of"):
    return [row("W-1", "done", "a", **original_flags), {**row("W-2", revision_status, "b", **(revision_flags or {})), link: "W-1"}]


@pytest.mark.parametrize("link", ["fix_of", "revises"])
def test_a_done_revision_takes_over_the_checks_the_original_failed(link):
    wfs = revised({"checks_failed": ["W-1.a1"]}, link=link)
    assert j2_studio.taken_over(wfs[0], wfs) is wfs[1]
    assert not j2_studio.flagged(wfs[0], wfs) and j2_studio.flagged(wfs[0])      # with the run's rows, and without them
    snap = {"workflows": wfs, "chat": chat("W-1", "W-2")}
    assert j2_studio.parts(snap)[0]["checks_failed"] is False
    assert [x["text"] for x in j2_studio.stream(snap)][0].startswith("finished ")


@pytest.mark.parametrize("status", ["registered", "running", "failed", "superseded"])
def test_a_revision_that_is_not_done_takes_nothing_over(status):
    wfs = revised({"checks_failed": ["W-1.a1"]}, revision_status=status)
    assert j2_studio.taken_over(wfs[0], wfs) is None and j2_studio.flagged(wfs[0], wfs)


def test_a_revision_does_not_take_over_the_wait_for_a_real_run():
    """The original still carries the planned real run (D603: a revision needs none of its own): its wait stays."""
    wfs = revised({"awaiting_real_run": True, "checks_failed": ["W-1.a1"]})
    assert j2_studio.flagged(wfs[0], wfs) and j2_studio.parts({"workflows": wfs})[0]["awaiting_real_run"] is True


def test_the_taking_over_revision_is_the_latest_done_one():
    wfs = revised({"checks_failed": ["W-1.a1"]}) + [{**row("W-3", "done", "c"), "fix_of": "W-1"}]
    assert j2_studio.taken_over(wfs[0], wfs) is wfs[2]
    assert j2_studio.taken_over(wfs[1], wfs) is None and j2_studio.taken_over({"id": ""}, wfs) is None


def test_a_row_with_no_id_is_taken_over_by_nothing():
    assert j2_studio.taken_over({}, [{"id": "W-2", "status": "done", "fix_of": None, "revises": None}]) is None


def test_the_run_template_record_counts_done_by_the_same_rule(tmp_path):
    """`run_artifacts` (the record a saved run template keeps for a stage): a done row that wears a flag, or whose checks failed, is not a done one."""
    import json
    from sutra_app.engine import j2_template_lib
    run = tmp_path / "j2-20261210-120000-ab12"
    (run / "site").mkdir(parents=True)
    (run / "site" / "index.html").write_text("<html></html>")
    ids = ["W-1", "W-2", "W-3", "W-4", "W-5"]
    rows = [row("W-1", "done", "a"), row("W-2", "done", "b", awaiting_real_run=True), row("W-3", "done", "c", checks_failed=["W-3.a1"]),
            row("W-4", "failed", "d"), {**row("W-5", "done", "e"), "fix_of": "W-3"}]
    (run / "workflows.json").write_text(json.dumps(rows))
    (run / "artifacts.json").write_text(json.dumps({"rows": [{"type": "website", "workflows": ids}]}))
    got = next(a for a in j2_template_lib.run_artifacts(str(run)) if a["type"] == "website")
    assert got["checks"]["workflows"] == {"done": 3, "of": 5}, got["checks"]      # W-1, W-3 (W-5 replaced its checks) and W-5; W-2 waits, W-4 failed
