"""D634 (SUT-79): one figure for a project's dollars. A raise the Requester approves inside a step's run raises the project's own limit
(`projects.budget_usd`, what the Conductor stops on and every step's call cap reads) by the same amount, so the run goes on."""
import pytest
from orchestrator.projects_rig import PRig  # noqa: F401

from sutra_app.engine.events import EventError, say_event

BASE = 1793786400
LATER = BASE + 5000


@pytest.fixture
def rig(db, settings, clock, events):
    return PRig(db, settings, clock, events, max_runs=5, max_live=10)


def running(rig):
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", [])])
    rig.start()
    for task_id in tasks.values():
        if rig.t.status(task_id) == "starting":
            rig.go(task_id)
    rig.sql("UPDATE projects SET budget_usd = 40.0 WHERE id = ?", reservation.project_id)
    rig.sql("UPDATE tasks SET last_event_at = ?", BASE + 5)
    return reservation.project_id, tasks


def spend(rig, task_id, usd):
    rig.sql("INSERT INTO usage_ledger(at, provider, purpose, task_id, usd) VALUES (?, 'claude', 'agent_turn', ?, ?)", LATER, task_id, usd)


def raised(rig, task_id, say_id, old, new):
    rig.t.write_events(task_id, say_event(id=say_id, who="system", text="Budget raised on the Requester's approval.", usd_raise={"from": old, "to": new}))
    rig.t.drain(task_id)


def test_d634_a_raise_past_the_project_limit_keeps_the_run_going(rig):
    project_id, tasks = running(rig)
    raised(rig, tasks["a1"], 7, 39.94, 59.94)      # the step started with the $39.94 the project had left; the owner approved +$20
    assert rig.project(project_id)["budget_usd"] == pytest.approx(60.0)
    spend(rig, tasks["a1"], 45.0)      # past the $40 the project was set, inside the $60 it has now
    assert rig.t.run(rig.projects.tick(now=BASE + 15))["stopped"] == [] and rig.audit("trigger.project_usd") == []
    rig.t.drain(tasks["a1"])      # the same line read again raises nothing twice
    assert rig.project(project_id)["budget_usd"] == pytest.approx(60.0)
    spend(rig, tasks["a2"], 16.0)      # past the raised limit: still a limit
    assert rig.t.run(rig.projects.tick(now=BASE + 20))["stopped"] == [project_id]


def test_d634_a_project_with_no_dollar_limit_keeps_none_and_a_bad_raise_is_refused(rig):
    project_id, tasks = running(rig)
    rig.sql("UPDATE projects SET budget_usd = NULL WHERE id = ?", project_id)
    raised(rig, tasks["a1"], 8, 10.0, 30.0)
    assert rig.project(project_id)["budget_usd"] is None
    for bad in ({"from": 30.0, "to": 10.0}, {"from": 1.0}, {"from": True, "to": 2.0}, "20"):
        with pytest.raises(EventError):
            say_event(id=9, who="system", text="x", usd_raise=bad)
    assert "usd_raise" not in say_event(id=9, who="system", text="x")      # a line with no raise keeps its bytes
