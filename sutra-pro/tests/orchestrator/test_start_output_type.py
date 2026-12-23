"""D517: the Start screen's "What should we make?" rides the owner's FIRST request, on both routes the screen sends through: `POST /api/projects` (`StartBody.output`) and `POST /api/chats/cs_org/messages`
(`ChatPost.output`, the route the screen switches to when the brief carries files or a budget amount).

The pick is kept with the owner's line in `chat_messages.meta_json.$.output`, read back when the tasks are made, and written as `J2_OUTPUT` of EVERY task the request makes, exactly as `J2_BUDGET` is
(A1, A2). It is not `set_output` (`POST /api/output`): that refuses once the team has a message, and the planner posts the owner's line in the transaction that makes the task.

Each test names the mutation that turns it red. A body or a stored row is compared whole, never searched for a substring."""
import json

import pytest
from fastapi.testclient import TestClient
from orchestrator.test_api_start_project import CLIENT, script, settle
from orchestrator.test_chat_agent import decide, draft
from orchestrator.test_projects_adopt import BASE, HEADERS, make_app, rows
from orchestrator.test_scripted_conversation import ORG, answered, asked, convo  # noqa: F401  (`convo` is the fixture)


def start(client, **extra):
    return client.post("/api/projects", json={"client_id": CLIENT, "text": "A page and a quote", **extra}, headers=HEADERS)


def settings_of_tasks(services) -> list[dict]:
    return [json.loads(r["settings_json"] or "{}") for r in rows(services, "SELECT settings_json FROM tasks ORDER BY created_at, id")]


# ---- the body is closed ---------------------------------------------------------------------------------------------------------------

BAD = ["prd", "nonesuch", "a_name_of_the_right_shape", "Website", "web site", "", 7, True, ["website"],
       "website", "documents"]      # D840: no form is offered; the engine names the deliverable, and only a host output can be pinned


def test_a_type_the_picker_cannot_offer_is_422_on_the_project_route_and_stores_nothing(tmp_path):
    """`output` is `auto` or a type of the engine's own list marked `pin` (what `GET /api/engine/settings` `output_types` offers). `prd` exists but is never offered; `nonesuch` does not exist."""
    # mutation: make StartBody's `_a_type_that_exists` (api/projects.py) `return value` instead of `return known_output(value)` -> "prd", "nonesuch" and "a_name_of_the_right_shape" answer 202 and this test goes red
    app, _connector = make_app(tmp_path, nodes_v1=True)
    with TestClient(app, base_url=BASE) as client:
        for bad in BAD:
            sent = start(client, output=bad)
            assert sent.status_code == 422, (bad, sent.status_code)
            assert sent.json()["error"]["code"] == "validation", (bad, sent.text)
        assert rows(app.state.services, "SELECT id FROM chat_messages WHERE role = 'user'") == []


@pytest.mark.parametrize("output", BAD)
def test_a_type_the_picker_cannot_offer_is_422_on_the_chat_route_and_stores_nothing(convo, output):  # noqa: F811
    # mutation: make ChatPost's `_a_type_that_exists` (models.py) `return value` instead of `return known_output(value)` -> "prd", "nonesuch" and "a_name_of_the_right_shape" are stored (202) and those cases go red
    before = convo.one("SELECT count(*) FROM chat_messages")
    response = convo.post(ORG, "A website for my cafe", output=output)
    assert response.status_code == 422 and response.json()["error"]["code"] == "validation", response.text
    assert convo.one("SELECT count(*) FROM chat_messages") == before


def test_the_types_of_the_pick_list_and_auto_are_accepted_and_kept_as_sent(tmp_path):
    """`project` is what the picker lists today (D840: the host's output; the forms are gone); `auto` is the engine's own value (the Start screen never sends it, A5, but the wire may)."""
    # mutation: in `known_output` (models.py) change `if value is None or value == "auto":` to `if value is None:` -> the "auto" body answers 422 and this test goes red
    app, connector = make_app(tmp_path, nodes_v1=True)
    with TestClient(app, base_url=BASE) as client:
        for index, name in enumerate(("project", "auto")):
            connector.push(decide(change="reuse", reuse=(), why="x"))
            sent = client.post("/api/projects", json={"client_id": f"start-000{index}", "text": "x", "output": name}, headers=HEADERS)
            assert sent.status_code == 202, (name, sent.text)
        assert [r["o"] for r in rows(app.state.services, "SELECT json_extract(meta_json, '$.output') AS o FROM chat_messages WHERE role = 'user' ORDER BY id")] == ["project", "auto"]


def test_an_output_type_goes_only_with_a_new_request_in_the_org_chat(convo):  # noqa: F811
    # mutation: delete `or body.output is not None` from the guard in api/agent.py -> a team's chat takes the field and drops it, the 422 is gone, and this test goes red
    asked(convo)
    response = convo.post(convo.session_of("web"), "Sweet Bean", output="project")
    assert response.status_code == 422 and "org chat" in response.text, response.text
    response = convo.post(ORG, "Yes", choice={"message_id": 1, "option": "yes"}, output="project")
    assert response.status_code == 422 and "org chat" in response.text, response.text


# ---- the pick reaches the line, and every task the line makes -----------------------------------------------------------------------------

def test_the_pick_is_kept_with_the_line_and_every_step_the_request_fans_out_to_runs_with_it(tmp_path):
    """A2: two steps (a page and a quote), two tasks, one J2_OUTPUT each, equal to the pick."""
    # mutation: delete the `**({"J2_OUTPUT": output} ...)` entry of `_create_tasks` (agent/runner.py) -> the line still keeps the type but both tasks' settings are {} and this test goes red
    app, connector = make_app(tmp_path, nodes_v1=True)
    script(connector)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        assert start(client, output="project").status_code == 202
        settle(client, services)
        assert [r["o"] for r in rows(services, "SELECT json_extract(meta_json, '$.output') AS o FROM chat_messages WHERE role = 'user' AND session_id = ?", ORG)] == ["project"]
        assert settings_of_tasks(services) == [{"J2_OUTPUT": "project"}, {"J2_OUTPUT": "project"}]


def test_the_pick_joins_the_budgets_and_neither_changes_the_other(tmp_path):
    # mutation: in `_create_tasks` make J2_BUDGET depend on `output is None` -> J2_BUDGET vanishes from the settings and this test goes red
    app, connector = make_app(tmp_path, nodes_v1=True)
    script(connector)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        assert start(client, budget=40, usd_budget=12.5, output="project").status_code == 202
        settle(client, services)
        assert settings_of_tasks(services) == [{"J2_BUDGET": "40", "J2_USD_BUDGET": "12.5", "J2_OUTPUT": "project"}] * 2


def test_no_pick_behaves_exactly_as_before(tmp_path):
    """Backward compatible: an absent field keeps nothing with the line and leaves every task's settings empty."""
    # mutation: in `_store_user_line` (agent/runner.py) write the key even when absent (`if output is not None:` removed, value `output or 'auto'`) -> the line gains an output key, the tasks gain J2_OUTPUT, and this test goes red
    app, connector = make_app(tmp_path, nodes_v1=True)
    script(connector)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        assert start(client).status_code == 202
        settle(client, services)
        assert [r["o"] for r in rows(services, "SELECT json_extract(meta_json, '$.output') AS o FROM chat_messages WHERE role = 'user' AND session_id = ?", ORG)] == [None]
        assert settings_of_tasks(services) == [{}, {}]


def test_the_chat_route_lands_the_same_field_in_the_same_places(tmp_path):
    """The Start screen's second send path (files or a budget amount switch it to the org chat's route) must land exactly where `POST /api/projects` lands."""
    # mutation: delete `output=body.output` from the `post_user_message(...)` call in api/agent.py -> the line has no output, the tasks no J2_OUTPUT, and this test goes red
    app, connector = make_app(tmp_path, nodes_v1=True)
    script(connector)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        sent = client.post(f"/api/chats/{ORG}/messages", json={"text": "A page and a quote", "output": "project", "usd_budget": 12.5}, headers=HEADERS)
        assert sent.status_code == 202, sent.text
        settle(client, services)
        assert [r["o"] for r in rows(services, "SELECT json_extract(meta_json, '$.output') AS o FROM chat_messages WHERE role = 'user' AND session_id = ?", ORG)] == ["project"]
        assert settings_of_tasks(services) == [{"J2_USD_BUDGET": "12.5", "J2_OUTPUT": "project"}] * 2


def test_the_project_route_stores_the_line_where_the_runner_reads_it(tmp_path):
    """The pick is read back with the line, not remembered in memory: a request retried or approved later (a card) still makes its tasks with it."""
    # mutation: change the key `_store_user_line` writes to '$.output_type' -> `_output_of` reads None, and this test goes red
    app, connector = make_app(tmp_path, nodes_v1=True)
    script(connector)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        sent = start(client, output="project")
        settle(client, services)
        assert services.runner._output_of(sent.json()["message_id"]) == "project"
        assert services.runner._output_of(10_000) is None


def test_the_chat_agents_home_request_puts_the_pick_on_the_task_and_the_run(convo):  # noqa: F811
    """The org chat of an existing company: a request that reuses a team makes a task whose own settings and whose run's `task.json` carry J2_OUTPUT."""
    # mutation: delete the `**({"J2_OUTPUT": output} ...)` entry of `_create_tasks` -> settings_json is {} and task.json has no J2_OUTPUT, and this test goes red
    answered(convo)
    mid = convo.say("Also write a menu page.", decide(change="reuse", reuse=("web",), assignments=[draft("a1", "web", title="Menu page")]), output="project")
    assert convo.one("SELECT json_extract(meta_json, '$.output') FROM chat_messages WHERE id = ?", mid) == "project"
    task = convo.one("SELECT id FROM tasks WHERE request_id = ?", f"req-{mid}")
    assert json.loads(convo.one("SELECT settings_json FROM tasks WHERE id = ?", task)) == {"J2_OUTPUT": "project"}
    convo.until("the run to start", lambda: (convo.run_dir(task) / "task.json").is_file())
    assert json.loads((convo.run_dir(task) / "task.json").read_text())["settings"]["J2_OUTPUT"] == "project"
