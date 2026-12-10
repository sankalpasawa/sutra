"""D630: the owner deletes a multi-team plan: `DELETE /api/projects/{id}` HIDES it. The plan leaves `GET /api/projects` and nothing of it is erased; a plan that has not ended is refused, so a running
plan is never orphaned; the write needs the launch token and the route does not exist while SUTRA_NODES_V1 is off."""
import json

import pytest
from fastapi.testclient import TestClient
from orchestrator.projects_rig import PRig
from orchestrator.test_projects_adopt import BASE, HEADERS, make_app

from sutra_app.orchestrator.errors import Busy, NotFound

STEPS = [("a1", "ops", []), ("a2", "hr", ["a1"])]


@pytest.fixture
def rig(db, settings, clock, events):
    return PRig(db, settings, clock, events)


def ended(rig, **kw):
    """A plan that was stopped before anything ran: it has ended and no task of it is open."""
    reservation, tasks = rig.request(STEPS, **kw)
    rig.t.run(rig.projects.stop(reservation.project_id))
    return reservation.project_id, tasks


def listed(rig, **kw):
    return [p.id for p in rig.projects.list_projects(**kw)]


def mark(rig, project_id):
    """The record of a delete: the `meta` row of the plan, None when there is none."""
    row = rig.sql("SELECT value FROM meta WHERE key = ?", f"phidden:{project_id}").fetchone()
    return None if row is None else json.loads(row["value"])


def counts(rig):
    return {table: rig.sql(f"SELECT count(*) FROM {table}").fetchone()[0] for table in ("projects", "agent_nodes", "tasks", "chat_messages", "node_messages")}


def test_a_deleted_plan_leaves_the_list_and_every_row_of_it_stays(rig, events):
    project_id, tasks = ended(rig, title="Build Pulse")
    other, _ = ended(rig, request_id="req-2", title="Another")
    before, audit_before = counts(rig), len(rig.audit())
    assert mark(rig, project_id) is None
    events.batches.clear()

    started = rig.t.clock.now()
    rig.projects.hide(project_id)

    assert listed(rig) == [other] and listed(rig, status="stopped") == [other] and listed(rig, request_id="req-1") == []
    assert counts(rig) == before                                                                       # nothing is erased
    assert rig.project(project_id)["title"] == "Build Pulse" and rig.project(project_id)["status"] == "stopped"
    assert rig.projects.get(project_id).title == "Build Pulse" and rig.projects.snapshot(project_id)["nodes"]          # its page still reads (Work links to it)
    assert all(rig.node_of(task_id) is not None for task_id in tasks.values())
    assert len(rig.audit()) == audit_before                                                            # no audit action of its own (every action needs words on the old page)
    assert mark(rig, project_id)["v"] == 1 and started <= mark(rig, project_id)["at"] <= rig.t.clock.now() and mark(rig, other) is None
    assert [e.data for e in events.events if e.type == "project.updated"] == [{"project_id": project_id, "status": "stopped"}]      # an open window reads the list again


def test_the_pages_stay_full_after_a_delete(rig):
    """The filter is in the database, not after the page: a page of `limit` has `limit` plans while there are that many left."""
    made = [ended(rig, request_id=f"req-{i}")[0] for i in range(1, 5)]
    rig.projects.hide(made[2])
    first, second = listed(rig, limit=2), listed(rig, limit=2, offset=2)
    assert len(first) == 2 and len(second) == 1 and sorted(first + second) == sorted(made[:2] + made[3:])


def test_a_running_plan_is_refused_and_nothing_of_it_changes(rig):
    reservation, tasks = rig.request(STEPS, title="Build Pulse")
    rig.start()
    rig.go(tasks["a1"])
    assert rig.project(reservation.project_id)["status"] == "running"
    with pytest.raises(Busy, match="Build Pulse is not finished. Stop it first, then delete it."):
        rig.projects.hide(reservation.project_id)
    assert listed(rig) == [reservation.project_id] and mark(rig, reservation.project_id) is None
    assert rig.t.row(tasks["a1"]).status == "running"                                                  # the run goes on, still on the list where it can be stopped


@pytest.mark.parametrize("status", ["planning", "awaiting_approval", "running", "reviewing"])
def test_every_status_that_has_not_ended_is_refused(rig, status):
    project_id, _ = ended(rig)
    with rig.t.db.tx() as tx:
        tx.conn.execute("UPDATE projects SET status = ? WHERE id = ?", (status, project_id))
    with pytest.raises(Busy, match="Stop it first"):
        rig.projects.hide(project_id)
    assert listed(rig) == [project_id]


def test_an_ended_plan_whose_step_is_still_open_is_refused(rig):
    """The stop ladder marks the plan stopped first and ends the agents after: in between, the run is not over."""
    reservation, tasks = rig.request(STEPS, title="Build Pulse")
    rig.start()
    rig.go(tasks["a1"])
    with rig.t.db.tx() as tx:
        tx.conn.execute("UPDATE projects SET status = 'stopped' WHERE id = ?", (reservation.project_id,))
    with pytest.raises(Busy, match="Build Pulse is still stopping. Try again in a moment."):
        rig.projects.hide(reservation.project_id)
    assert listed(rig) == [reservation.project_id]


def test_an_open_question_of_an_ended_plan_is_answered_no_with_the_delete(rig):
    project_id, tasks = ended(rig)
    node = rig.node_of(tasks["a1"])["id"]
    with rig.t.db.tx() as tx:
        rig.store.open_approval(tx, project_id=project_id, node_id=node, tier=2, request={"kind": "system", "item": "unknown", "level": "write", "late": 1, "nodes": [node]},
                                expires_at=tx.now() + 3600, client_id=f"system:late:{project_id}")
        rig.projects.sync_cards(tx, project_id)
    assert len(rig.store.approvals(project_id, status="open")) == 1
    rig.projects.hide(project_id)
    assert rig.store.approvals(project_id, status="open") == []
    assert rig.sql("SELECT count(*) FROM chat_messages WHERE kind = 'card' AND src_ref LIKE 'approval:%' AND answered_by IS NULL").fetchone()[0] == 0


def test_a_plan_that_is_not_there_or_deleted_already_is_not_found(rig):
    with pytest.raises(NotFound):
        rig.projects.hide("prj_" + "0" * 12)
    project_id, _ = ended(rig)
    rig.projects.hide(project_id)
    first = mark(rig, project_id)
    rig.t.clock.advance(60)
    with pytest.raises(NotFound):
        rig.projects.hide(project_id)
    assert mark(rig, project_id) == first                                                              # the second try moved nothing


# ---- the route ------------------------------------------------------------------------------------------------------------------------

PLAN = "prj_0a1b2c3d4e5f"


def seed(services, status):
    with services.db.tx() as tx:
        tx.conn.execute("INSERT INTO projects(id, request_id, title, status, created_at) VALUES (?, 'req-9', 'Build Pulse', ?, ?)", (PLAN, status, tx.now()))


def test_the_route_needs_the_token_hides_an_ended_plan_and_answers_404_the_second_time(tmp_path):
    app, _connector = make_app(tmp_path, nodes_v1=True)
    with TestClient(app, base_url=BASE) as client:
        seed(app.state.services, "done")
        assert client.delete(f"/api/projects/{PLAN}").status_code == 401
        assert client.delete(f"/api/projects/{PLAN}", headers={"X-Sutra-Token": "wrong"}).status_code == 401
        assert [p["id"] for p in client.get("/api/projects").json()] == [PLAN]                         # a refused write changed nothing
        gone = client.delete(f"/api/projects/{PLAN}", headers=HEADERS)
        assert (gone.status_code, gone.json()) == (200, {"hidden": True})
        assert client.get("/api/projects").json() == []
        assert client.get(f"/api/projects/{PLAN}").status_code == 200                                  # the data is still read
        assert client.delete(f"/api/projects/{PLAN}", headers=HEADERS).status_code == 404
        assert client.delete("/api/projects/prj_" + "0" * 12, headers=HEADERS).status_code == 404


def test_the_route_answers_409_with_a_sentence_for_a_plan_that_has_not_ended(tmp_path):
    app, _connector = make_app(tmp_path, nodes_v1=True)
    with TestClient(app, base_url=BASE) as client:
        seed(app.state.services, "running")
        refused = client.delete(f"/api/projects/{PLAN}", headers=HEADERS)
        assert refused.status_code == 409
        assert refused.json()["error"]["message"] == "Build Pulse is not finished. Stop it first, then delete it."
        assert [p["id"] for p in client.get("/api/projects").json()] == [PLAN]


def test_the_route_does_not_exist_while_the_nodes_are_off(tmp_path):
    app, _connector = make_app(tmp_path)
    with TestClient(app, base_url=BASE) as client:
        assert client.delete(f"/api/projects/{PLAN}", headers=HEADERS).status_code in (404, 405)
        assert client.delete(f"/api/projects/{PLAN}").status_code in (404, 405)
