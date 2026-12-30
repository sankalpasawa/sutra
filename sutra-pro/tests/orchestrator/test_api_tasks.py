"""Task and run routes (ORCH-6): shapes validated against the response models, the token on POSTs, status codes and error bodies."""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from orchestrator.test_tasks import TEnv, pick, tenv  # noqa: F401  (tenv is a fixture)

from sutra_app.orchestrator.api import tasks as tasks_api
from sutra_app.orchestrator.api.deps import install_error_handlers, redacted_response_class
from sutra_app.orchestrator.errors import MAX_REQUEST_CHARS, AppError
from sutra_app.orchestrator.models import RunRef, TaskOut
from sutra_app.orchestrator.redact import Redactor
from sutra_app.orchestrator.services import Services

TOKEN = "X-Sutra-Token"


def make_client(t: TEnv, *, wired: bool = True) -> TestClient:
    app = FastAPI()
    services = Services(settings=t.settings, version="test", db=t.db, redact=Redactor(None, environ={}))
    if wired:
        services.tasks = t.service
    app.state.services = services
    install_error_handlers(app, redacted_response_class(Redactor(None, environ={})))
    app.include_router(tasks_api.build_router())
    return TestClient(app, base_url="http://127.0.0.1:8780", raise_server_exceptions=False)


@pytest.fixture
def client(tenv):
    return make_client(tenv)


@pytest.fixture
def auth(tenv):
    return {TOKEN: tenv.settings.token}


def error_of(response, status, code):
    assert response.status_code == status, response.text
    body = response.json()
    assert set(body) == {"error"} and body["error"]["code"] == code and set(body["error"]) == {"code", "message", "details"}
    return body["error"]


def test_post_task_needs_the_token(client):
    error_of(client.post("/api/tasks", json={"dept_id": "web", "text": "hi"}), 401, "bad_token")
    error_of(client.post("/api/tasks", json={"dept_id": "web", "text": "hi"}, headers={TOKEN: "wrong-token-wrong-token"}), 401, "bad_token")
    error_of(client.post("/api/tasks/tsk_000000000001/stop"), 401, "bad_token")
    error_of(client.post("/api/tasks/tsk_000000000001/retry"), 401, "bad_token")


def test_post_task_creates_and_starts_it(client, auth, tenv):
    response = client.post("/api/tasks", json={"dept_id": "web", "text": "  Build the menu page  ", "settings": {"J2_OUTPUT": "prd"}}, headers=auth)
    assert response.status_code == 201, response.text
    task = TaskOut.model_validate(response.json())
    assert (task.dept_id, task.dept_name, task.title, task.status) == ("web", "Web", "Build the menu page", "starting")
    assert task.run_id and (tenv.run_dir(task.id) / "task.json").exists()
    assert tenv.row(task.id).settings == {"J2_OUTPUT": "prd"}


def test_post_task_stores_a_credential_in_its_words_and_title_replaced(client, auth, tenv):
    leak = "sk-proj-REPRO1234567890abcdefghij"
    tenv.service.redact = Redactor(None, environ={"MY_API_TOKEN": "hunter2hunter2"}, extra=[tenv.settings.token])
    body = {"dept_id": "web", "text": f"deploy with {leak} and {tenv.settings.token}", "title": f"title {leak}"}
    response = client.post("/api/tasks", json=body, headers=auth)
    assert response.status_code == 201, response.text
    row = tenv.row(response.json()["id"])
    assert row.user_text == "deploy with [redacted:openai-key] and [redacted]" and row.title == "title [redacted:openai-key]"
    stored = "\n".join(tenv.db.conn().iterdump()) + (tenv.run_dir(row.id) / "task.json").read_text()
    assert leak not in stored and tenv.settings.token not in stored


def test_a_request_that_is_too_long_is_refused_in_plain_words_and_one_that_just_fits_is_taken(client, auth, tenv):
    for text in ("x" * 111_800, "x" * 200_000):
        refused = error_of(client.post("/api/tasks", json={"dept_id": "web", "text": text}, headers=auth), 422, "validation")
        assert refused["message"] == f"Your request has {len(text):,} letters. 100,000 fit. Put the long part into a file."
        with pytest.raises(AppError, match="100,000 fit"):                     # what `POST /api/say` calls (Start): it was "shape refused a 'work_task' payload: user_text: ..."
            tenv.service.deliver_to_department("web", text, start=True)
    assert tenv.db.conn().execute("SELECT (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM chat_messages WHERE role = 'user')").fetchone()[0] == 0
    assert client.post("/api/tasks", json={"dept_id": "web", "text": "x" * MAX_REQUEST_CHARS}, headers=auth).status_code == 201


def test_a_long_request_after_a_stopped_run_is_not_refused_for_the_words_of_the_run_before(client, auth, tenv):
    first = client.post("/api/tasks", json={"dept_id": "web", "text": "A page for a bike shop. " * 50}, headers=auth).json()
    tenv.projector.mark_ended(first["id"], "stopped", "stopped")
    pick(tenv, first["id"])
    made = tenv.service.deliver_to_department("web", "y" * MAX_REQUEST_CHARS)
    assert tenv.row(made.task_id).user_text == "y" * MAX_REQUEST_CHARS


def test_post_task_title_scope_and_follows(client, auth, tenv):
    first = client.post("/api/tasks", json={"dept_id": "web", "text": "one", "title": "My title", "scope_id": "menu"}, headers=auth).json()
    assert (first["title"], first["scope_node_id"]) == ("My title", "menu")
    tenv.projector.mark_ended(first["id"], "done", "ok")
    second = client.post("/api/tasks", json={"dept_id": "web", "text": "two", "follows": first["id"]}, headers=auth).json()
    assert tenv.row(second["id"]).seed_from == first["run_id"] and second["parent_task_id"] == first["id"]


# ---- D475 ("Start from this"): the route continues only a run that finished -------------------------------------------------------------------
@pytest.mark.parametrize("ended", ["done", "done_with_open_items"])
def test_follows_continues_a_run_that_ended_done_or_done_with_open_items(client, auth, tenv, ended):
    first = client.post("/api/tasks", json={"dept_id": "web", "text": "one"}, headers=auth).json()
    tenv.projector.mark_ended(first["id"], ended, "ok")
    response = client.post("/api/tasks", json={"dept_id": "web", "text": "Make the heading shorter", "follows": first["id"]}, headers=auth)
    assert response.status_code == 201, response.text
    second = TaskOut.model_validate(response.json())
    assert (second.parent_task_id, second.status, second.dept_id) == (first["id"], "starting", "web")
    row = tenv.row(second.id)
    assert row.seed_from == first["run_id"] and row.user_text == "Make the heading shorter"          # the run to continue from, and the owner's words


@pytest.mark.parametrize("ended", ["stopped", "crashed", "cancelled"])
def test_follows_is_refused_as_not_continuable_in_plain_words_for_a_run_that_did_not_finish(client, auth, tenv, ended):
    first = client.post("/api/tasks", json={"dept_id": "web", "text": "one"}, headers=auth).json()
    tenv.projector.mark_ended(first["id"], ended, "x")
    before = len(client.get("/api/tasks").json())
    error = error_of(client.post("/api/tasks", json={"dept_id": "web", "text": "two", "follows": first["id"]}, headers=auth), 409, "not_continuable")
    assert error["message"] == "This run didn't finish, so it can't be continued. Start a new run instead."
    assert len(client.get("/api/tasks").json()) == before, "nothing was created"


def test_follows_is_refused_as_busy_while_the_followed_run_is_still_going(client, auth, tenv):
    first = client.post("/api/tasks", json={"dept_id": "web", "text": "one"}, headers=auth).json()
    assert first["status"] == "starting"
    error = error_of(client.post("/api/tasks", json={"dept_id": "web", "text": "two", "follows": first["id"]}, headers=auth), 409, "busy")
    assert error["message"].startswith("That run has not finished yet, so there is nothing to continue from.")
    assert [t["id"] for t in client.get("/api/tasks", params={"dept_id": "web"}).json()] == [first["id"]]


def test_start_from_a_finished_run_never_starts_a_second_run_beside_a_live_one(client, auth, tenv):
    """The team already has a live run: the continued one is accepted and waits its turn (one live task per team). It starts only when the live one has ended."""
    done = client.post("/api/tasks", json={"dept_id": "web", "text": "one"}, headers=auth).json()
    tenv.projector.mark_ended(done["id"], "done", "ok")
    live = client.post("/api/tasks", json={"dept_id": "web", "text": "another piece of work"}, headers=auth).json()
    assert live["status"] == "starting"
    response = client.post("/api/tasks", json={"dept_id": "web", "text": "Make the heading shorter", "follows": done["id"]}, headers=auth)
    assert response.status_code == 201, response.text
    queued = TaskOut.model_validate(response.json())
    assert (queued.status, queued.run_id, queued.parent_task_id) == ("queued", None, done["id"])            # no run folder, no process
    running = [t["id"] for t in client.get("/api/tasks", params={"dept_id": "web"}).json() if t["status"] in ("starting", "running", "waiting_user")]
    assert running == [live["id"]], "the team still has exactly one live run"
    assert tenv.run(tenv.service.start_ready()) == [] and tenv.status(queued.id) == "queued"                # asking again starts nothing
    tenv.projector.mark_ended(live["id"], "done", "ok")
    assert tenv.run(tenv.service.start_ready()) == [queued.id] and tenv.status(queued.id) == "starting"     # the live one ended: now it starts
    assert tenv.row(queued.id).seed_from == done["run_id"]


def test_follows_of_another_teams_task_is_still_the_services_validation_error(client, auth, tenv):
    other = client.post("/api/tasks", json={"dept_id": "sales", "text": "one"}, headers=auth).json()
    tenv.projector.mark_ended(other["id"], "stopped", "x")          # even a stopped one: the 409 is only for a task of the same team
    error_of(client.post("/api/tasks", json={"dept_id": "web", "text": "two", "follows": other["id"]}, headers=auth), 422, "validation")


@pytest.mark.parametrize("body,status,code", [
    ({"dept_id": "web", "text": "x", "settings": {"J2_SEND_MODE": "live"}}, 422, "validation"),
    ({"dept_id": "web", "text": "x", "settings": {"J2_BUDGET": "0"}}, 422, "validation"),
    ({"dept_id": "web", "text": "x", "scope_id": "leads"}, 422, "validation"),
    ({"dept_id": "web", "text": "x", "follows": "tsk_000000000999"}, 422, "validation"),
    ({"dept_id": "web", "text": "x", "extra": 1}, 422, "validation"),
    ({"dept_id": "web", "text": ""}, 422, "validation"),
    ({"dept_id": "web"}, 422, "validation"),
    ({"dept_id": "nowhere", "text": "x"}, 404, "not_found"),
])
def test_post_task_refusals(client, auth, body, status, code):
    error_of(client.post("/api/tasks", json=body, headers=auth), status, code)


def test_list_and_get(client, auth, tenv):
    a = client.post("/api/tasks", json={"dept_id": "web", "text": "one"}, headers=auth).json()
    b = client.post("/api/tasks", json={"dept_id": "sales", "text": "two"}, headers=auth).json()
    rows = [TaskOut.model_validate(r) for r in client.get("/api/tasks").json()]
    assert [r.id for r in rows] == [b["id"], a["id"]]                                          # newest first
    assert [r["id"] for r in client.get("/api/tasks", params={"dept_id": "web"}).json()] == [a["id"]]
    assert [r["id"] for r in client.get("/api/tasks", params={"status": "starting", "limit": 1}).json()] == [b["id"]]
    assert client.get("/api/tasks", params={"status": "nonsense"}).status_code == 422
    assert client.get("/api/tasks", params={"limit": 0}).status_code == 422
    assert client.get(f"/api/tasks/{a['id']}").json()["id"] == a["id"]
    error_of(client.get("/api/tasks/tsk_000000000999"), 404, "not_found")


def test_get_run_is_a_run_ref(client, auth, tenv):
    task = client.post("/api/tasks", json={"dept_id": "web", "text": "one"}, headers=auth).json()
    ref = RunRef.model_validate(client.get(f"/api/runs/{task['run_id']}").json())
    assert (ref.task_id, ref.dept_id, ref.status, ref.dir) == (task["id"], "web", "starting", f"departments/web/runs/{task['run_id']}")
    error_of(client.get("/api/runs/j2-20990101-000000-0000"), 404, "not_found")


def test_stop_and_retry(client, auth, tenv):
    task = client.post("/api/tasks", json={"dept_id": "web", "text": "one"}, headers=auth).json()
    stopped = client.post(f"/api/tasks/{task['id']}/stop", headers=auth)
    assert stopped.status_code == 200 and (stopped.json()["status"], stopped.json()["outcome"]) == ("stopped", "stopped by you")
    error_of(client.post(f"/api/tasks/{task['id']}/stop", headers=auth), 409, "busy")
    error_of(client.post("/api/tasks/tsk_000000000999/stop", headers=auth), 404, "not_found")
    retried = client.post(f"/api/tasks/{task['id']}/retry", headers=auth)
    assert retried.status_code == 201
    new = TaskOut.model_validate(retried.json())
    assert (new.parent_task_id, new.status) == (task["id"], "starting") and new.id != task["id"]
    error_of(client.post(f"/api/tasks/{new.id}/retry", headers=auth), 409, "busy")           # it is running: nothing to retry
    error_of(client.post("/api/tasks/tsk_000000000999/retry", headers=auth), 404, "not_found")


def test_an_unwired_service_is_500_internal(tenv):
    unwired = make_client(tenv, wired=False)
    error_of(unwired.get("/api/tasks"), 500, "internal")
    error_of(unwired.post("/api/tasks", json={"dept_id": "web", "text": "x"}, headers={TOKEN: tenv.settings.token}), 500, "internal")


def test_post_routes_are_guarded_by_require_token():
    guarded = {(sorted(r.methods)[0], r.path) for r in tasks_api.router.routes
               if any(d.call.__name__ == "require_token" for d in r.dependant.dependencies) or "GET" not in r.methods}
    assert guarded == {("POST", "/api/tasks"), ("POST", "/api/tasks/{task_id}/stop"), ("POST", "/api/tasks/{task_id}/retry"),
                       ("POST", "/api/tasks/{task_id}/continue"),      # D699
                       ("PUT", "/api/tasks/{task_id}/choice")}
    assert all(any(d.call.__name__ == "require_token" for d in r.dependant.dependencies) for r in tasks_api.router.routes if "GET" not in r.methods)
