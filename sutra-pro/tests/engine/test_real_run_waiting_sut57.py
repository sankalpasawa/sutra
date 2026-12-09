"""SUT-57 (D597, P115): a workflow with a planned real run is "done" at once, and its output may be a stub.

The reporter's run (0.16.2; its folder is not on disk) ended with notes/data_profile.md saying "NOT PROFILED" and
output/preview_digest.md saying "NOT RUN YET" in a run that counted 18 of 19 workflows done. A builder may not run its script on the
Requester's files, so a file that needs the real data is a stub until the real run. The stored status stays `done` (the real run only
starts for a `done` workflow) but a derived flag says the workflow is built and waits for its real run. The word-marker gate of the
first version (P116) is withdrawn (D597). No model, no network, no real run.
"""
import json
import shutil
from pathlib import Path

import pytest
from test_engine_patches import j2ft, make_run, mock_mode, sort_run  # noqa: F401
from test_run_blockers import add_row, checked_run, folder_run, receipts  # noqa: F401  (fixtures and helpers)

from sutra_app.engine import j2

CONDITIONS = Path(j2.__file__).parent / "conditions"
STUBS = {"notes/data_profile.md": "# Data profile\n\nNOT PROFILED\n", "output/preview_digest.md": "Digest\n\nNOT RUN YET\n",
         "pulse.py": "placeholder = 1\n", "README.md": "A placeholder here.\n"}


def write(run, files):
    for name, text in files.items():
        p = Path(run._out_dir()) / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")


def stored(run):
    return json.loads((Path(run.dir) / "workflows.json").read_text())


def waiting(run, wid="W-2"):
    run.save("workflows.json", run.workflows)
    return next(w for w in stored(run) if w["id"] == wid).get("awaiting_real_run")


# ---- (A) the derived state

def test_a_done_workflow_with_a_real_run_and_no_receipt_is_waiting_and_stays_done(folder_run):
    run = checked_run(folder_run)
    assert waiting(run) is True
    w2 = next(w for w in stored(run) if w["id"] == "W-2")
    assert w2["status"] == "done" and w2["real_run"]
    assert "awaiting_real_run" not in next(w for w in stored(run) if w["id"] == "W-1")      # no real run: no flag at all


def test_a_workflow_that_is_not_done_is_not_waiting(folder_run):
    run = checked_run(folder_run)
    run._wf("W-2")["status"] = "failed"
    assert waiting(run) is False


@pytest.mark.parametrize("row,flag", [({}, False),                                                         # ran, exit 0, Audit PASS
                                      ({"ran": False, "exit": None, "audit": None}, True),                  # refused (_dry_run_refused's row)
                                      ({"exit": 1}, True),                                                  # ran and failed
                                      ({"not_judged": "the budget refused Audit's call"}, True),
                                      ({"audit": "NEEDS_REVISION"}, True)])                                 # ran, Audit said no
def test_a_passing_receipt_clears_it_and_a_refused_or_failed_one_does_not(folder_run, row, flag):
    run = checked_run(folder_run)
    assert waiting(run) is True
    kw = {"audit": "PASS", **row}
    add_row(run, "W-2", [2], **kw)
    assert waiting(run) is flag
    assert run._ran_real_run("W-2") is True      # a row exists in every case: that is why "ran" is not the reading
    assert run._real_run_passed("W-2") is (not flag)


def test_real_run_next_still_finds_the_waiting_workflow(folder_run, monkeypatch):
    run, seen = checked_run(folder_run), []
    assert waiting(run) is True
    monkeypatch.setattr(run, "_real_run_once", lambda w: seen.append(w["id"]))
    monkeypatch.setattr(run, "_real_data_held", lambda w, r: False)
    monkeypatch.setattr(run, "_send_held", lambda w, r: False)
    monkeypatch.setattr(run, "_env_stops_real_run", lambda w, rr: False)
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    assert run._real_run_next({}) is True and seen == ["W-2"]      # the stored status is still the one the run looks for


def test_the_run_end_net_re_saves_a_cleared_flag(folder_run, monkeypatch):
    run = checked_run(folder_run)
    assert waiting(run) is True
    add_row(run, "W-2", [2])      # the real run passed after the last write of workflows.json
    assert next(w for w in stored(run) if w["id"] == "W-2")["awaiting_real_run"] is True      # the file is stale
    run.post("user", "go on")
    monkeypatch.setattr(run, "_reopen", lambda: None)
    monkeypatch.setattr(run, "_handoff", lambda *a, **k: None)      # no turn: the run goes straight to its end
    monkeypatch.setattr(run, "_plan_or_stop", lambda: True)
    run.turn, run.paused = None, None
    for w in run.workflows:      # the summary the run writes at its end reads these
        w.setdefault("calls_used", 0), w.setdefault("retries_used", 0)
    run._run()
    assert next(w for w in stored(run) if w["id"] == "W-2")["awaiting_real_run"] is False


def test_metrics_count_a_waiting_workflow_apart_from_done(folder_run):
    run = checked_run(folder_run)
    summary = run._metrics()["workflows"]
    assert summary["done"] == 1 and summary["built_waiting_real_run"] == 1 and summary["registered"] == 2, summary
    add_row(run, "W-2", [2])
    summary = run._metrics()["workflows"]
    assert summary["done"] == 2 and summary["built_waiting_real_run"] == 0, summary


def test_the_flag_stays_out_of_what_the_agents_read(folder_run):
    run = checked_run(folder_run)
    run.save("workflows.json", run.workflows)
    assert run._wf("W-2")["awaiting_real_run"] is True
    for blind in (False, True):      # Identity's state (blind) and every other agent's
        seen = json.loads(run.state("identity" if blind else "adaptation"))["workflows"]
        assert seen and all("awaiting_real_run" not in w for w in seen)


def test_studio_part_carries_awaiting_real_run():
    from sutra_app.engine import j2_studio
    rows = [{"id": "W-1", "name": "Build pulse", "section": "s", "status": "done", "awaiting_real_run": True},
            {"id": "W-2", "name": "Write notes", "section": "t", "status": "done"},
            {"id": "W-3", "name": "Build more", "section": "u", "status": "running", "awaiting_real_run": True}]
    parts = {p["sec"]: p for p in j2_studio.parts({"workflows": rows})}
    assert parts["s"]["awaiting_real_run"] is True and parts["s"]["st"] == "done"      # the status is not touched
    assert parts["t"]["awaiting_real_run"] is False
    assert parts["u"]["awaiting_real_run"] is False      # only a done part waits
