"""D694: the owner's Continue on a project that stopped. Each step that did not finish gets a new attempt that continues its old run
from its folder (`seed_from` is the old attempt's run, as is `parent_run_id`), and the project runs again. Run e3d7 (Pulse) stopped at
$59 with its work nearly done, and there was no way to go on from where it stopped."""
import json

import pytest
from orchestrator.projects_rig import PRig  # noqa: F401

from sutra_app.orchestrator.errors import AppError


@pytest.fixture
def rig(db, settings, clock, events):
    return PRig(db, settings, clock, events, max_runs=5, max_live=10)


def stopped_project(rig, steps):
    reservation, tasks = rig.request(steps)
    rig.start()
    for task_id in tasks.values():
        if rig.t.status(task_id) == "starting":
            rig.go(task_id)
    rig.t.run(rig.projects.stop(reservation.project_id))
    for task_id in tasks.values():
        if rig.t.status(task_id) not in ("stopped", "cancelled", "crashed", "done"):
            rig.finish(task_id, status="stopped", outcome="stopped by you")
    assert rig.project(reservation.project_id)["status"] == "stopped"
    return reservation.project_id, tasks


def seed_of(rig, task_id):
    return json.loads(rig.sql("SELECT settings_json FROM tasks WHERE id = ?", task_id).fetchone()["settings_json"] or "{}").get("_seed_from")


def test_a_stopped_project_continues_each_step_from_its_own_run(rig):
    pid, tasks = stopped_project(rig, [("a1", "web", []), ("a2", "sales", [])])
    old = rig.t.row(tasks["a1"])
    rig.t.run(rig.projects.continue_project(pid))
    [new] = [rig.t.row(n["task_id"]) for n in rig.sql("SELECT task_id FROM agent_nodes WHERE project_id = ? AND role = 'worker' AND attempt = 2", pid).fetchall()
             if rig.t.row(n["task_id"]).parent_task_id == old.id]
    assert rig.project(pid)["status"] == "running" and new.id != old.id
    assert new.parent_task_id == old.id and seed_of(rig, new.id) == old.run_id          # the host continues the old run (seed_from == parent_run_id)
    assert [r["action"] for r in rig.audit("project.continued")] == ["project.continued"]


@pytest.mark.parametrize("whole", [True, False])
@pytest.mark.parametrize("names", ["abc", "cba"])
def test_steps_that_wait_for_each_other_go_on_one_after_the_other(rig, monkeypatch, names, whole):
    """D896: a step that waited for the stopped one named its old task, was cancelled in the moment it was made, and the project said "Working" for ever. Whether it did so was
    left to the order of the random ids."""
    ids = iter(f"nd_{letter * 12}" for letter in names)
    monkeypatch.setattr(rig.t.ids, "node_id", lambda: next(ids))
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", ["a1"]), ("a3", "ops", ["a2"])])
    pid = reservation.project_id
    rig.start()
    rig.go(tasks["a1"])
    if whole:
        rig.t.run(rig.projects.stop(pid))
    else:
        rig.t.run(rig.t.service.stop(tasks["a1"]))
    if rig.t.status(tasks["a1"]) != "stopped":
        rig.finish(tasks["a1"], status="stopped", outcome="stopped by you")
    assert [rig.t.status(tasks[ref]) for ref in ("a2", "a3")] == ["cancelled", "cancelled"] and rig.project(pid)["status"] != "running"

    rig.t.run(rig.projects.continue_project(pid))
    for ref, waiting in (("a1", ["a2", "a3"]), ("a2", ["a3"]), ("a3", [])):
        now = {r["plan_ref"]: r["task_id"] for r in rig.sql("SELECT plan_ref, task_id FROM agent_nodes WHERE project_id = ? AND role = 'worker'", pid).fetchall()}
        assert [rig.t.status(now[r]) for r in waiting] == ["blocked"] * len(waiting)
        rig.start()
        rig.go(now[ref])
        rig.finish(now[ref])
    assert rig.project(pid)["status"] == "done"


@pytest.mark.parametrize("status, outcome", [("crashed", "the app was closed while it ran"), ("stopped", "the app was closed")])
@pytest.mark.parametrize("planned", [True, False])
def test_a_step_that_the_closing_of_the_app_cut_off_goes_on_without_being_asked(rig, status, outcome, planned):
    """D896: closing the app in the evening cost each team of a project its plan and all that it had built. A new attempt that nobody asked for keeps them like the owner's Continue,
    and the project's story says whether there was anything to keep."""
    _, tasks = rig.request([("a1", "web", []), ("a2", "sales", [])])
    rig.start()
    rig.go(tasks["a1"])
    old = rig.t.row(tasks["a1"])
    if planned:
        for name in ("goal.json", "workflows.json"):
            (rig.t.run_dir(old.id) / name).write_text("{}", encoding="utf-8")
    rig.sql("UPDATE tasks SET status = ?, outcome = ? WHERE id = ?", status, outcome, old.id)
    rig.t.run(rig.projects.reconcile_projects())
    [row] = rig.audit("node.restarted")
    assert seed_of(rig, row["ref"]) == old.run_id and rig.t.row(row["ref"]).parent_task_id == old.id
    assert row["reason"] == f"the app was closed while it ran. {'It goes on with what it has' if planned else 'It had no plan yet, so it begins again'}"


def test_a_step_that_broke_off_by_itself_is_made_again_from_the_start(rig):
    """D694: going on from the state that broke it would break it again, and the one new attempt would be spent."""
    _, tasks = rig.request([("a1", "web", []), ("a2", "sales", [])])
    rig.start()
    rig.go(tasks["a1"])
    rig.finish(tasks["a1"], status="crashed", outcome="Crashed: KeyError: 'atom'")
    [row] = rig.audit("node.retry")
    assert "KeyError" in row["reason"] and seed_of(rig, row["ref"]) is None


def test_a_step_whose_results_were_refused_is_made_again_from_the_start(rig):
    """It had ended by itself: going on from it would hand in the same results."""
    _, tasks = rig.request([("a1", "web", []), ("a2", "sales", [])])
    rig.start()
    rig.go(tasks["a1"])
    rig.finish(tasks["a1"], status="done", handoff=False)
    [row] = rig.audit("node.retry")
    assert "its results were not accepted" in row["reason"] and seed_of(rig, row["ref"]) is None


def test_a_project_that_still_runs_or_finished_cannot_be_continued(rig):
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", [])])
    rig.start()
    with pytest.raises(AppError):
        rig.t.run(rig.projects.continue_project(reservation.project_id))
