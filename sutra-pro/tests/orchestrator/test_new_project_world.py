"""A new project is its own world (D564): `POST /api/projects` with a `team_id` is the FIRST request of the project the owner just made. It is planned inside that one team by a planner that sees only the
owner's words and that team's name and purpose, never the company chat, another team, a pending change or the owner's notes; it is always a project, even with one step; the work runs in the team's own
folder. The world below has an OLD project full of recognisable words (swim school) and a NEW one (tea stall); no word of the old one may reach a prompt, a task or a run of the new one.
Nothing here calls a model: the planner is scripted and the engine is the fake one."""
import pytest
from orchestrator.new_project_rig import (
    CLIENT, NEW_NAME, NO_REQUESTS, OLD_LINE, OLD_NAME, OLD_NOTE, OLD_QUESTION, ORG, WORDS, make_app, wait_for, world,  # noqa: F401
)
from orchestrator.test_chat_agent import assignments, decide, draft
from orchestrator.test_projects_adopt import HEADERS

from sutra_app.connectors.workdir import WorkFolder
from sutra_app.orchestrator.agent.ports import ConnectorFailure


def two_steps(team: str) -> dict:
    return assignments(draft("a1", team, title="Menu page", brief="Build the menu page for the stall."),
                       draft("a2", team, title="Contact page", brief="Build the contact page.", depends_on=("a1",)))


def one_step(team: str) -> dict:
    return assignments(draft("a1", team, title="Tea stall site", brief="Build the whole site for the stall."))


def old_words(w) -> list[str]:
    """Everything of the old world that must never appear in a prompt of the new project (compared in lower case)."""
    return ["swim", w.old, OLD_NAME, OLD_LINE, OLD_NOTE, OLD_QUESTION, "booking page", "timetable"]


def assert_clean(w, prompts: list[str]) -> None:
    for prompt in prompts:
        for word in old_words(w):
            assert word.lower() not in prompt.lower(), f"{word!r} reached a prompt of the new project:\n{prompt[:600]}"


# ---- the template: what the team plan may be given, and nothing else ---------------------------------------------------------------------------

def test_the_team_plan_template_has_no_place_for_a_chart_a_conversation_pending_changes_or_notes():
    from sutra_app.orchestrator.agent import prompts
    assert "teamplan" in prompts.TEMPLATES and prompts.fields_of("teamplan") == prompts.PLACEHOLDERS["teamplan"]
    assert prompts.PLACEHOLDERS["teamplan"] == {"dept", "team", "purpose", "message", "field_digest", "schema"}
    for absent in ("digest", "conversation", "pending", "notes", "revision", "decision", "runs"):
        assert absent not in prompts.PLACEHOLDERS["teamplan"]
    text = prompts.template("teamplan")
    assert "reply" not in text.lower().replace("one json object", "") and "Prefer reuse" not in text and "CHART" not in text
    with pytest.raises(prompts.PromptError, match="missing"):
        prompts.render("teamplan", dept="tea-stall", team="Tea stall", purpose="x", message="m", schema="{}")


# ---- the owner's bugs: the new project runs in its own team and sees nothing of the old one -------------------------------------------------------

def test_the_first_request_is_planned_inside_its_own_team_and_nothing_of_the_old_world_reaches_a_prompt_a_task_or_a_run(tmp_path):
    with world(tmp_path) as w:
        w.connector.push(two_steps(w.new), NO_REQUESTS)
        sent = w.start()
        assert sent.status_code == 202 and sent.json()["duplicate"] is False and sent.json()["client_id"] == CLIENT
        w.settle()
        assert [call.step for call in w.connector.calls] == ["teamplan", "nodeplan"]
        prompts = w.prompts()
        assert_clean(w, prompts)
        assert NEW_NAME in prompts[0] and WORDS in prompts[0] and w.new in prompts[0]               # the team plan sees the team and the owner's words
        assert WORDS in prompts[1] and w.new in prompts[1]                                          # so does the node plan
        for banned in ("CHART", "CONVERSATION", "PENDING", "OWNER NOTES", "Standing notes"):
            assert banned not in prompts[0] and banned not in prompts[1], banned

        tasks = w.rows("SELECT id, dept_id, parent_task_id, json_extract(settings_json, '$._seed_from') AS seed_from, user_text FROM tasks WHERE id NOT IN ('tsk_000000000001', 'tsk_000000000002') ORDER BY created_at, rowid")
        assert len(tasks) == 2
        assert {t["dept_id"] for t in tasks} == {w.new}                                              # every task is the new team's
        assert all(t["parent_task_id"] is None and t["seed_from"] is None for t in tasks)            # nothing continues an old run or its question
        assert {t["user_text"] for t in tasks} == {WORDS}
        assert w.rows("SELECT COUNT(*) AS n FROM tasks WHERE dept_id = ?", w.old)[0]["n"] == 2       # the old team got no new task: only its two old ones

        found = w.client.get(f"/api/projects?client_id={CLIENT}").json()
        assert len(found) == 1
        nodes = w.rows("SELECT n.plan_ref, t.dept_id FROM agent_nodes n JOIN tasks t ON t.id = n.task_id WHERE n.project_id = ? AND n.role = 'worker' ORDER BY n.plan_ref", found[0]["id"])
        assert [(n["plan_ref"], n["dept_id"]) for n in nodes] == [("a1", w.new), ("a2", w.new)]       # a project, every step of it the new team's

        assert wait_for(lambda: len(w.specs) == 2)
        folder = WorkFolder(w.services.data_dir)
        new_folder, old_folder = folder.team_grant(w.new), folder.team_grant(w.old)
        assert new_folder and old_folder and str(new_folder) != str(old_folder)
        assert str(new_folder).endswith(NEW_NAME) and str(old_folder).endswith(OLD_NAME)                # each team's own folder, made when the team was
        for spec in w.specs:                                                                          # the engine host resolves a run's folder from the spec's team (engine/host/loop.py)
            assert spec.dept_id == w.new and str(folder.team_grant(spec.dept_id)) == str(new_folder)
            assert "swim" not in (spec.user_text + spec.framing).lower()


def test_the_replies_line_names_only_the_new_team_and_the_company_chat_holds_the_owners_line_as_the_carrier(tmp_path):
    with world(tmp_path) as w:
        w.connector.push(two_steps(w.new), NO_REQUESTS)
        message_id = w.start().json()["message_id"]
        w.settle()
        lines = w.rows("SELECT role, text, meta_json FROM chat_messages WHERE session_id = ? AND id >= ? ORDER BY id", ORG, message_id)
        assert lines[0]["role"] == "user" and lines[0]["text"] == WORDS and '"team_id":"%s"' % w.new in lines[0]["meta_json"].replace(" ", "")
        replies = " ".join(r["text"] for r in lines[1:])
        assert NEW_NAME in replies and OLD_NAME not in replies


# ---- one step is still a project; without a team nothing changes -----------------------------------------------------------------------------

def test_a_one_step_plan_for_a_new_project_is_still_a_project_that_runs_and_ends_done(tmp_path):
    with world(tmp_path) as w:
        w.connector.push(one_step(w.new), NO_REQUESTS)
        assert w.start().status_code == 202
        w.settle()
        assert [call.step for call in w.connector.calls] == ["teamplan", "nodeplan"]                  # the node plan runs whatever the step count
        found = w.client.get(f"/api/projects?client_id={CLIENT}").json()
        assert len(found) == 1
        project = found[0]["id"]
        assert wait_for(lambda: w.client.get(f"/api/projects/{project}").json()["project"]["status"] == "done")
        snapshot = w.client.get(f"/api/projects/{project}").json()
        workers = [n for n in snapshot["nodes"] if n["role"] == "worker"]
        assert len(workers) == 1 and workers[0]["state"] == "done" and snapshot["edges"] == [] and snapshot["approvals"] == []
        task = w.rows("SELECT dept_id, framing FROM tasks WHERE id = ?", workers[0]["task_id"])[0]
        assert task["dept_id"] == w.new and "THIS IS STEP" not in task["framing"]                      # a lone step is not told to leave "the other steps" alone
        assert len(w.client.get(f"/api/projects/{project}/messages").json()) == 1                      # its hand-off message


def test_without_a_team_a_one_step_plan_is_still_no_project_and_the_company_chat_plans_as_before(tmp_path):
    with world(tmp_path) as w:
        w.connector.push(decide(change="reuse", reuse=(w.old,), why="old team", assignments=[draft("a1", w.old, title="Swim site")]))
        sent = w.start(team=None, text="Make a swim school page")
        assert sent.status_code == 202
        w.settle()
        assert [call.step for call in w.connector.calls] == ["decide"]
        assert w.count("projects") == 0                                                                # D255: one step, no team: not a project
        assert w.rows("SELECT COUNT(*) AS n FROM tasks WHERE dept_id = ?", w.old)[0]["n"] == 3


def test_without_a_team_the_decide_prompt_still_holds_the_chart_the_conversation_and_the_notes(tmp_path):
    with world(tmp_path) as w:
        w.connector.push(decide(change="reuse", reuse=(w.old,), why="old team", assignments=[draft("a1", w.old, title="Swim site")]))
        w.start(team=None, text="Make a swim school page")
        w.settle()
        decide_prompt = w.prompts()[0]
        assert "CHART (revision" in decide_prompt and OLD_NAME in decide_prompt and w.old in decide_prompt     # every team, with its purpose and last task
        assert "CONVERSATION (latest last):" in decide_prompt and OLD_LINE in decide_prompt                    # the company chat's last lines
        assert OLD_NOTE in decide_prompt and "OWNER NOTES" in decide_prompt                                    # and the owner's standing notes
        assert "Prefer reuse" in decide_prompt


# ---- the planner failing never moves the work elsewhere ---------------------------------------------------------------------------------------

def test_a_planner_that_fails_after_its_retries_gives_one_verbatim_step_in_the_same_team_and_still_a_project(tmp_path):
    with world(tmp_path) as w:
        nothing_usable = {"kind": "assignments", "assignments": []}
        w.connector.push(nothing_usable, nothing_usable, nothing_usable, NO_REQUESTS)                  # three attempts, none usable
        assert w.start().status_code == 202
        w.settle()
        assert [call.step for call in w.connector.calls] == ["teamplan", "teamplan", "teamplan", "nodeplan"]
        assert_clean(w, w.prompts())
        tasks = w.rows("SELECT dept_id, title, user_text, framing, parent_task_id FROM tasks WHERE id NOT IN ('tsk_000000000001', 'tsk_000000000002')")
        assert len(tasks) == 1 and tasks[0]["dept_id"] == w.new and tasks[0]["user_text"] == WORDS and tasks[0]["parent_task_id"] is None
        assert WORDS in tasks[0]["framing"]                                                            # the owner's words, verbatim, are the step's brief
        assert len(w.client.get(f"/api/projects?client_id={CLIENT}").json()) == 1


def test_a_model_that_cannot_be_reached_keeps_todays_handling_no_project_and_no_task(tmp_path):
    with world(tmp_path) as w:
        w.connector.push(ConnectorFailure("unavailable"))
        assert w.start().status_code == 202
        w.settle()
        assert w.count("projects") == 0
        assert w.rows("SELECT COUNT(*) AS n FROM tasks")[0]["n"] == 2                                  # only the two old tasks
        last = w.rows("SELECT kind, text FROM chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT 1", ORG)[0]
        assert last["kind"] == "error" and last["text"].startswith("I can't reach Claude or Codex right now")      # `_connector_down`, as for any request
        assert [c.step for c in w.connector.calls] == ["teamplan"]                                             # no second call, no fallback step: the work is not moved or invented


def test_a_reply_that_names_another_team_a_scope_or_a_follows_is_refused_asked_again_and_never_applied(tmp_path):
    with world(tmp_path) as w:
        other_team = one_step(w.old)
        with_follows = assignments(draft("a1", w.new, title="Tea stall site", brief="Build the site.", follows="tsk_000000000001"))
        with_scope = assignments(draft("a1", w.new, title="Tea stall site", brief="Build the site.", scope="menu"))
        w.connector.push(other_team, with_follows, with_scope)                                         # three attempts, each one refused
        w.connector.push(NO_REQUESTS)
        assert w.start().status_code == 202
        w.settle()
        calls = w.connector.calls
        assert [c.step for c in calls] == ["teamplan", "teamplan", "teamplan", "nodeplan"]
        assert "wrong_team" in calls[1].prompt and "no_follows" in calls[2].prompt                     # the reasons go back to the model
        assert w.old not in calls[1].prompt and "swim" not in calls[1].prompt.lower()                  # and the refusal does not repeat the other team's name
        tasks = w.rows("SELECT dept_id, parent_task_id FROM tasks WHERE id NOT IN ('tsk_000000000001', 'tsk_000000000002')")
        assert [(t["dept_id"], t["parent_task_id"]) for t in tasks] == [(w.new, None)]                 # none of the three was applied: the verbatim step of the same team


def test_a_valid_second_attempt_is_applied_after_a_refused_first_one(tmp_path):
    with world(tmp_path) as w:
        w.connector.push(one_step(w.old), two_steps(w.new), NO_REQUESTS)
        assert w.start().status_code == 202
        w.settle()
        assert [c.step for c in w.connector.calls] == ["teamplan", "teamplan", "nodeplan"]
        tasks = w.rows("SELECT dept_id, title FROM tasks WHERE id NOT IN ('tsk_000000000001', 'tsk_000000000002') ORDER BY created_at, rowid")
        assert [(t["dept_id"], t["title"]) for t in tasks] == [(w.new, "Menu page"), (w.new, "Contact page")]


# ---- refused before anything is stored ---------------------------------------------------------------------------------------------------------

def test_a_team_that_is_unknown_hidden_or_deleted_is_refused_with_nothing_stored(tmp_path):
    with world(tmp_path) as w:
        gone = w.client.post("/api/teams", json={"name": "Old stall"}, headers=HEADERS).json()["team"]["id"]
        assert w.client.delete(f"/api/teams/{gone}", headers=HEADERS).status_code == 200            # what the page calls delete: the team is hidden
        w.sql("UPDATE org_nodes SET state = 'archived' WHERE id = ?", w.old)                         # and a team the chart no longer holds
        before = (w.count("chat_messages"), w.count("tasks"), w.count("projects"))
        for n, team in enumerate(("no-such-team", gone, w.old)):
            refused = w.start(team=team, client_id=f"newproj-refused-{n}")
            assert refused.status_code == 404 and refused.json()["error"]["code"] == "not_found", (team, refused.text)
        assert (w.count("chat_messages"), w.count("tasks"), w.count("projects")) == before              # no line, no task, no project
        assert w.connector.calls == []                                                                  # and no model was asked
        assert w.client.get("/api/projects?client_id=newproj-refused-0").json() == []


@pytest.mark.parametrize("bad", ["Tea", "t", "tea_stall", "-tea", "x" * 41, " tea", 7])
def test_the_team_id_has_the_shape_of_a_team_id(tmp_path, bad):
    with world(tmp_path, old_things=False) as w:
        before = w.count("chat_messages")
        assert w.start(team=bad).status_code == 422                                                      # type: ignore[arg-type]
        assert w.count("chat_messages") == before and w.connector.calls == []


def test_a_repeated_client_id_with_a_team_is_the_duplicate_answer_and_one_project(tmp_path):
    with world(tmp_path) as w:
        w.connector.push(two_steps(w.new), NO_REQUESTS)
        first = w.start()
        w.settle()
        again = w.start()
        assert again.status_code == 200 and again.json() == {"duplicate": True, "message_id": first.json()["message_id"], "client_id": CLIENT}
        assert w.count("projects") == 1 and len(w.connector.calls) == 2
        assert len(w.client.get(f"/api/projects?client_id={CLIENT}").json()) == 1


# ---- a bare yes or no is the project's first request, not the answer to a change waiting for approval -------------------------------------------

def test_a_bare_yes_as_the_first_request_is_planned_in_the_team_and_does_not_answer_a_change_waiting_in_the_company_chat(tmp_path, monkeypatch):
    from types import SimpleNamespace
    with world(tmp_path) as w:
        monkeypatch.setattr(w.services.chart, "pending", lambda: [SimpleNamespace(id="chg-0001", summary="merge two teams")])
        answered = []

        async def spy(*args, **kwargs):
            answered.append(args)
            raise AssertionError("a pending change was answered by a project's first request")
        monkeypatch.setattr(w.services.runner, "_decide_flow", spy)
        w.connector.push(one_step(w.new), NO_REQUESTS)
        assert w.start(text="yes").status_code == 202
        w.settle()
        assert answered == [] and [c.step for c in w.connector.calls] == ["teamplan", "nodeplan"]
        assert w.rows("SELECT user_text FROM tasks WHERE dept_id = ?", w.new)[0]["user_text"] == "yes"


# ---- the contract: the body is closed, the answer is the same ----------------------------------------------------------------------------------

def test_the_body_stays_closed_and_a_request_without_a_team_answers_exactly_as_before(tmp_path):
    with world(tmp_path, old_things=False) as w:
        assert w.client.post("/api/projects", json={"client_id": CLIENT, "text": "x", "team": "x"}, headers=HEADERS).status_code == 422
        w.connector.push(decide(change="reuse", reuse=(w.old,), why="x", assignments=[draft("a1", w.old, title="Page")]))
        sent = w.start(team=None, text="A page")
        assert sent.status_code == 202 and set(sent.json()) == {"message_id", "turn", "duplicate", "client_id"}
        w.settle()
