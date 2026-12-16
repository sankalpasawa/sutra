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


def test_a_project_that_still_runs_or_finished_cannot_be_continued(rig):
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", [])])
    rig.start()
    with pytest.raises(AppError):
        rig.t.run(rig.projects.continue_project(reservation.project_id))
