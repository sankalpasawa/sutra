"""SUT-57 (D597, P115, P116): a workflow with a planned real run is "done" at once, and its output may be a stub.

The reporter's run (0.16.2; its folder is not on disk) ended with notes/data_profile.md saying "NOT PROFILED" and
output/preview_digest.md saying "NOT RUN YET" in a run that counted 18 of 19 workflows done. A builder may not run its script on the
Requester's files, so a file that needs the real data is a stub until the real run. Two halves are tested: (A) the stored status stays
`done` (the real run only starts for a `done` workflow) but a derived flag says the workflow is built and waits for its real run, and
(B) a gate condition reads the files the charter lists for words that say they were not run. No model, no network, no real run.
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


# ---- (B) the condition

def stub_condition(run):
    """C-condition `no-placeholder-files` as the folder run's conditions give it (the agent form's C6)."""
    got = [c for c in run._conditions("") if c["check"] == "no-placeholder-files"]
    assert len(got) == 1, got
    return got[0]


def test_no_placeholder_files_flags_a_listed_stub(folder_run):
    run = folder_run()
    write(run, STUBS)
    run.goal["files"] = ["notes/data_profile.md", "output/preview_digest.md", "pulse.py", "README.md"]
    c = stub_condition(run)
    assert c["met"] is False
    assert "notes/data_profile.md says 'not profiled'" in c["evidence"] and "output/preview_digest.md says 'not run yet'" in c["evidence"]
    assert "pulse.py" not in c["evidence"]      # the extension is not in the condition's list: code says "placeholder" in code
    assert "README.md says 'placeholder'" in c["evidence"]
    run.goal["files"] = ["pulse.py"]
    assert stub_condition(run)["met"] is True
    write(run, {"unlisted.md": "NOT PROFILED"})      # a stub in a file the charter does not list is ignored
    run.goal["files"] = ["notes/data_profile.md"]
    write(run, {"notes/data_profile.md": "Profile of 12 columns.\n"})
    assert stub_condition(run)["met"] is True
    run.goal["files"] = []
    assert stub_condition(run)["met"] is True and "lists no files" in stub_condition(run)["evidence"]


def test_no_placeholder_files_markers_are_data(folder_run, j2ft, monkeypatch, tmp_path):
    run = folder_run()
    write(run, STUBS)
    run.goal["files"] = ["notes/data_profile.md"]
    assert stub_condition(run)["met"] is False
    copy = tmp_path / "conditions"
    shutil.copytree(CONDITIONS, copy)
    data = json.loads((copy / "agent.json").read_text())
    next(c for c in data["conditions"] if c["check"] == "no-placeholder-files")["markers"] = ["zzz"]
    (copy / "agent.json").write_text(json.dumps(data))
    monkeypatch.setattr(j2ft, "CONDITIONS_DIR", str(copy))
    assert stub_condition(run)["met"] is True      # the words are in the JSON, not in code


def test_the_stub_of_a_real_run_that_has_not_passed_is_skipped_until_it_passed(folder_run):
    run = checked_run(folder_run)
    write(run, STUBS)
    run._wf("W-2")["outputs"] = ["output/preview_digest.md"]
    run.goal["files"] = ["notes/data_profile.md", "output/preview_digest.md"]
    c = stub_condition(run)
    assert c["met"] is False and "notes/data_profile.md" in c["evidence"]      # the other stub is not a real run's: still a fault
    assert "not checked, they come from a real run that has not passed: output/preview_digest.md" in c["evidence"]
    run.goal["files"] = ["output/preview_digest.md"]
    assert stub_condition(run)["met"] is True and "has not passed" in stub_condition(run)["evidence"]
    add_row(run, "W-2", [2], ran=False, exit=None, audit=None)      # refused: still skipped
    assert stub_condition(run)["met"] is True
    add_row(run, "W-2", [2])      # passed: the file is checked like any other
    c = stub_condition(run)
    assert c["met"] is False and "output/preview_digest.md says 'not run yet'" in c["evidence"]


def test_the_stub_condition_blocks_workable_on_the_general_path(folder_run, j2ft, monkeypatch):
    run = folder_run()
    monkeypatch.setattr(run, "_general", lambda: True)      # the path that demotes every condition that is not a gate to a warning
    write(run, STUBS)
    run.goal["files"] = ["notes/data_profile.md"]
    c = stub_condition(run)
    assert c["met"] is False and c.get("severity") != "warn" and j2ft.blocks(c)


def test_the_conditions_files_carry_it():
    expect = ["not run yet", "not profiled", "no real data in this file", "placeholder", "to be generated"]
    for name, cid in (("agent.json", "C6"), ("notes.json", "C5")):
        c = next(x for x in json.loads((CONDITIONS / name).read_text())["conditions"] if x["id"] == cid)
        assert (c["check"], c["gate"], c["charter_field"], c["markers"]) == ("no-placeholder-files", True, "files", expect), name
        assert c["extensions"] == [".md", ".txt", ".csv", ".json"]
