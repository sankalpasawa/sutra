"""The Heads up lane (gap package attention): crashed or app-stopped work with Try again, a team gone quiet, work finished in 24 h.

Expected values come from the package (docs/notes/GAP-attention.md) and the old app's relevance rule (shadow_feed.py: a failed card
lives 24 h, an FYI 24 h, a stall row only while the task runs, the founder's own intervention is never news)."""
import json

from fastapi import FastAPI
from fastapi.testclient import TestClient
from orchestrator.test_chat_store import msg
from orchestrator.test_graph_store import World
from orchestrator.test_tasks import ask, tenv  # noqa: F401  (tenv is a fixture used by name)

from sutra_app.orchestrator.api import chat as chat_api
from sutra_app.orchestrator.api.deps import install_error_handlers, redacted_response_class
from sutra_app.orchestrator.chats import ChatStore
from sutra_app.orchestrator.headsup import ASKED_WINDOW_S, QUIET_AFTER_S, STOP_KEY, WINDOW_S, HeadsUp, HeadsUpOut
from sutra_app.orchestrator.nodes_store import GATE_REFUSED_CLOSED, GATE_REFUSED_SLEEP, GATE_REFUSED_TIME
from sutra_app.orchestrator.redact import Redactor
from sutra_app.orchestrator.services import Services
from sutra_app.orchestrator.testing import FakeClock

NOW = 2_000_000_000
HOUR = 3600


def put(world: World, n: int, dept: str, status: str, *, ended: int | None = None, created: int | None = None, outcome: str = "",
        last_event: int | None = None, started: int | None = None, parent: str | None = None, stopped_by: str | None = None,
        title: str | None = None) -> str:
    task = world.task(n, dept, status, created=created if created is not None else (ended or NOW) - HOUR, with_step=False, title=title)
    settings = json.dumps({STOP_KEY: stopped_by}) if stopped_by else "{}"
    world.sql("UPDATE tasks SET ended_at = ?, outcome = ?, last_event_at = ?, started_at = ?, parent_task_id = ?, settings_json = ? WHERE id = ?",
              ended, outcome, last_event, started, parent, settings, task)
    return task


def kinds(items):
    return [(i.kind, i.task_id) for i in items]


def test_a_crash_of_two_hours_ago_is_a_problem_with_try_again_and_one_of_25_hours_ago_is_gone(db, clock):
    world = World(db, clock)
    recent = put(world, 1, "web", "crashed", ended=NOW - 2 * HOUR, outcome="The team stopped unexpectedly.", title="Landing page")
    put(world, 2, "sales", "crashed", ended=NOW - 25 * HOUR)
    [item] = HeadsUp(db).items(NOW)
    assert (item.kind, item.tone, item.task_id, item.retry, item.since_s) == ("problem", "stop", recent, True, 2 * HOUR)      # D788: calm, not red
    assert item.text == 'Web was interrupted on "Landing page"' and item.outcome == "The team stopped unexpectedly."
    assert item.dept_name == "Web" and item.status == "crashed" and item.at.endswith("Z")


def test_a_title_that_is_the_beginning_of_the_request_says_that_it_goes_on(db, clock):
    world = World(db, clock)
    task = put(world, 1, "web", "crashed", ended=NOW - HOUR, title="A page for our yoga class with the times")
    world.sql("UPDATE tasks SET user_text = ? WHERE id = ?", "A page for our  yoga class with the times and a map", task)
    assert HeadsUp(db).items(NOW)[0].title == "A page for our yoga class with the times…"
    world.sql("UPDATE tasks SET user_text = ? WHERE id = ?", "A page for our yoga class with the times", task)
    assert HeadsUp(db).items(NOW)[0].title == "A page for our yoga class with the times"


def test_a_retried_crash_leaves_the_lane_and_so_does_one_the_owner_wrote_to_the_team_after(db, clock):
    world = World(db, clock)
    first = put(world, 1, "web", "crashed", ended=NOW - 3 * HOUR)
    put(world, 2, "web", "running", created=NOW - 2 * HOUR, parent=first, last_event=NOW - 10)
    other = put(world, 3, "sales", "crashed", ended=NOW - 3 * HOUR)
    put(world, 4, "sales", "done", created=NOW - 2 * HOUR, ended=NOW - HOUR)
    lane = HeadsUp(db).items(NOW)
    assert all(i.task_id not in (first, other) for i in lane)


def test_a_newer_task_made_before_the_crash_does_not_hide_it(db, clock):
    world = World(db, clock)
    crashed = put(world, 1, "web", "crashed", created=NOW - 5 * HOUR, ended=NOW - HOUR)
    put(world, 2, "web", "cancelled", created=NOW - 4 * HOUR, ended=NOW - HOUR)       # made while the first still ran
    assert kinds(HeadsUp(db).items(NOW)) == [("problem", crashed)]


def test_the_owners_own_stop_is_never_listed_and_a_stop_the_owner_did_not_ask_for_is(db, clock):
    world = World(db, clock)
    put(world, 1, "web", "stopped", ended=NOW - HOUR, outcome="Stopped: stopped on request", stopped_by="owner")
    put(world, 2, "sales", "stopped", ended=NOW - HOUR, outcome="stopped by you")
    put(world, 3, "web", "stopped", ended=NOW - HOUR, outcome="reset by you", created=NOW - 2 * HOUR + 1)
    closed = put(world, 4, "sales", "stopped", ended=NOW - HOUR + 5, outcome="Stopped: stopped on request",
                 stopped_by="app", created=NOW - HOUR + 1, title="Quote")
    [item] = HeadsUp(db).items(NOW)
    assert (item.task_id, item.kind, item.tone, item.retry) == (closed, "problem", "stop", True)
    assert item.text == 'Sales was working on "Quote" when the app closed'


def test_a_run_that_ended_with_a_question_nobody_answered_says_what_it_had_asked(db, clock):
    world, chats = World(db, clock), ChatStore(db)
    stop = put(world, 1, "web", "stopped", ended=NOW - HOUR, outcome="Stopped: budget reached", title="Menu")
    crash = put(world, 2, "sales", "crashed", ended=NOW - 2 * HOUR, title="Quote")

    def say(node: str, task: str, text: str, **over):
        sid = world.session_of[node]
        with db.tx() as tx:
            return chats.post(tx, sid, msg(sid, text, task_id=task, **over))
    say("web", stop, "Which currency?", kind="question")
    last = say("web", stop, "Which colours?\n   Option 1: Green\n   Option 2: Blue", kind="question")
    shown = {i.task_id: i.model_dump(mode="json") for i in HeadsUp(db).items(NOW)}
    assert shown[stop]["asked"] == "Which colours?" and "asked" not in shown[crash]              # the newest one, without its options
    parts = "Before we start, a few quick questions.\nPlease send these:\n1. Who is it for?\n2. Any rules?"
    say("sales", crash, parts, kind="question")
    asked = next(i for i in HeadsUp(db).items(NOW) if i.task_id == crash)
    assert asked.asked == parts                                                                  # several parts keep their lines: the page makes the list from them
    with db.tx() as tx:
        tx.conn.execute("DELETE FROM chat_messages WHERE task_id = ?", (crash,))
    answer = say("web", stop, "Green", who="user")
    with db.tx() as tx:
        chats.mark_answered(tx, last.id, answer.id)
    assert {i.task_id: i.asked for i in HeadsUp(db).items(NOW)} == {stop: "Which currency?", crash: None}


def ask_in(db, world: World, node: str, task: str, **over):
    sid = world.session_of[node]
    with db.tx() as tx:
        return ChatStore(db).post(tx, sid, msg(sid, "Which colours?", task_id=task, kind="question", **over))


def test_a_question_that_the_closed_app_cut_off_outlives_the_weekend_and_other_news_does_not(db, clock):
    world = World(db, clock)
    asked = put(world, 1, "web", "stopped", ended=NOW - 63 * HOUR, outcome="Stopped: stopped on request", stopped_by="app")
    broke = put(world, 2, "sales", "crashed", ended=NOW - 63 * HOUR, outcome="The team stopped unexpectedly.")
    for node, task in (("web", asked), ("sales", broke)):
        ask_in(db, world, node, task)
    [item] = HeadsUp(db).items(NOW)
    assert (item.task_id, item.asked, item.retry, item.since_s) == (asked, "Which colours?", True, 63 * HOUR)
    assert HeadsUp(db).items(NOW + ASKED_WINDOW_S) == []
    put(world, 3, "web", "done", created=NOW - 60 * HOUR, ended=NOW - 59 * HOUR)       # newer work of the team is in its place
    assert HeadsUp(db).items(NOW) == []


def test_a_closed_app_without_an_open_question_is_news_for_a_day_only(db, clock):
    world = World(db, clock)
    put(world, 1, "web", "stopped", ended=NOW - 25 * HOUR, stopped_by="app")
    assert HeadsUp(db).items(NOW) == []


def test_a_question_that_the_team_answered_itself_waits_for_nobody(db, clock, tmp_path):
    world = World(db, clock)
    run = "j2-20260512-140200-aaaa"
    task = put(world, 1, "web", "stopped", ended=NOW - HOUR, stopped_by="app")
    ask_in(db, world, "web", task, src_ref=f"{run}#chat:3")
    assert HeadsUp(db).items(NOW)[0].asked == "Which colours?"
    rows = [{"id": 3, "who": "identity", "text": "Which colours?", "pause": "info"}, {"id": 4, "who": "user", "text": "Decide for me: go on.", "auto": True}]
    (tmp_path / "chat.jsonl").write_text("\n".join(map(json.dumps, rows)), encoding="utf-8")
    [item] = HeadsUp(db, folder_of={run: tmp_path}.get).items(NOW)
    assert item.asked is None and item.kind == "problem"


def test_nothing_of_a_deleted_project_is_listed(db, clock):
    world = World(db, clock)
    task = put(world, 1, "web", "stopped", ended=NOW - HOUR, stopped_by="app")
    ask_in(db, world, "web", task)
    put(world, 2, "web", "running", last_event=NOW - HOUR, created=NOW - 3 * HOUR)
    assert len(HeadsUp(db).items(NOW)) == 2
    world.sql("UPDATE departments SET hidden_at = ? WHERE id = 'web'", NOW - 60)
    assert HeadsUp(db).items(NOW) == []


def test_a_crash_while_the_app_was_closed_reads_that_way(db, clock):
    world = World(db, clock)
    put(world, 1, "web", "crashed", ended=NOW - 60, outcome="the app was closed while it ran", title="Menu")
    assert HeadsUp(db).items(NOW)[0].text == 'Web was working on "Menu" when the app closed'


def test_finished_work_is_a_quiet_fyi_and_left_open_offers_try_again_until_replaced(db, clock):
    world = World(db, clock)
    done = put(world, 1, "web", "done", ended=NOW - 3 * HOUR, title="Menu")
    left = put(world, 2, "sales", "done_with_open_items", ended=NOW - 2 * HOUR, title="Quote")
    put(world, 3, "web", "done", ended=NOW - WINDOW_S - 1)
    lane = HeadsUp(db).items(NOW)
    assert kinds(lane) == [("finished", left), ("finished", done)]               # newest first
    assert [(i.tone, i.retry, i.text) for i in lane] == [
        ("warn", True, 'Sales finished "Quote" with some things left open'), ("ok", False, 'Web finished "Menu"')]
    put(world, 4, "sales", "queued", created=NOW - HOUR)
    assert [i.retry for i in HeadsUp(db).items(NOW) if i.task_id == left] == [False]


def test_a_running_team_goes_quiet_after_ten_minutes_without_an_event_and_clears_itself(db, clock):
    world = World(db, clock)
    quiet = put(world, 1, "web", "running", last_event=NOW - 11 * 60, started=NOW - HOUR, title="Menu")
    put(world, 2, "sales", "running", last_event=NOW - 9 * 60, started=NOW - HOUR)
    [item] = HeadsUp(db).items(NOW)
    assert (item.kind, item.tone, item.task_id, item.retry, item.since_s) == ("quiet", "warn", quiet, False, 11 * 60)
    assert item.text == 'Web has gone quiet on "Menu": no sign of work for 11 minutes'
    world.sql("UPDATE tasks SET last_event_at = ? WHERE id = ?", NOW - 5, quiet)
    assert HeadsUp(db).items(NOW) == []
    assert QUIET_AFTER_S == 600


def test_a_team_waiting_for_the_owner_is_not_quiet_it_is_in_needs_you(db, clock):
    world = World(db, clock)
    put(world, 1, "web", "waiting_user", last_event=NOW - 5 * HOUR, started=NOW - 6 * HOUR)
    assert HeadsUp(db).items(NOW) == []


def test_order_is_problems_then_quiet_then_finished_and_hostile_names_stay_one_line(db, clock):
    world = World(db, clock)
    fin = put(world, 1, "web", "done", ended=NOW - 60)
    old_crash = put(world, 2, "sales", "crashed", ended=NOW - 5 * HOUR)
    quiet = put(world, 3, "web", "running", last_event=NOW - HOUR, started=NOW - 2 * HOUR, created=NOW - 30)
    new_crash = put(world, 4, "sales", "crashed", ended=NOW - HOUR, created=NOW - 7 * HOUR, title="a\nb\t<c>")
    lane = HeadsUp(db).items(NOW)
    assert kinds(lane) == [("problem", new_crash), ("problem", old_crash), ("quiet", quiet), ("finished", fin)]
    assert lane[0].title == "a b <c>"
    assert all(HeadsUpOut.model_validate(i.model_dump(mode="json")) == i for i in lane)


# ---- the real stop paths --------------------------------------------------------------------------------------------------------------

def test_the_owner_pressing_stop_marks_the_task_and_it_is_never_listed(tenv):  # noqa: F811
    task = tenv.started()
    tenv.run(tenv.service.stop(task))
    assert json.loads(tenv.one("SELECT settings_json FROM tasks WHERE id = ?", task))[STOP_KEY] == "owner"
    assert HeadsUp(tenv.db).items(tenv.row(task).ended_at + 5) == []
    assert tenv.row(task).settings.get(STOP_KEY) is None                     # a reserved key: never part of the task's J2 settings


def test_closing_the_app_marks_the_live_tasks_and_they_come_back_with_try_again(tenv):  # noqa: F811
    a = tenv.started()
    ask(tenv, a)
    tenv.run(tenv.service.shutdown())
    row = tenv.row(a)
    assert row.status == "stopped"
    [item] = HeadsUp(tenv.db).items(row.ended_at + 60)
    assert (item.task_id, item.kind, item.retry) == (a, "problem", True)
    assert item.text.endswith("when the app closed")


def test_a_crash_then_try_again_clears_the_row(tenv):  # noqa: F811
    task = tenv.started()
    tenv.projector.mark_ended(task, "crashed", "boom")
    ended = tenv.row(task).ended_at
    assert kinds(HeadsUp(tenv.db).items(ended + 1)) == [("problem", task)]
    retried = tenv.run(tenv.service.retry(task))
    assert retried.parent_task_id == task
    assert all(i.task_id != task for i in HeadsUp(tenv.db).items(ended + 2))


# ---- the route ---------------------------------------------------------------------------------------------------------------------------

def test_get_heads_up_is_a_read_without_a_token_in_the_response_model(db, clock, settings):
    world = World(db, clock)
    crashed = put(world, 1, "web", "crashed", ended=NOW - HOUR)
    app = FastAPI()
    services = Services(settings=settings, version="test", db=db, redact=Redactor(None, environ={}), clock=FakeClock(start=NOW, step=0))
    services.chats = ChatStore(db)
    app.state.services = services
    install_error_handlers(app, redacted_response_class(Redactor(None, environ={})))
    app.include_router(chat_api.build_router())
    client = TestClient(app, base_url="http://127.0.0.1:8780")
    response = client.get("/api/heads-up")
    assert response.status_code == 200
    [body] = response.json()
    assert HeadsUpOut.model_validate(body).task_id == crashed and body["since_s"] == HOUR
    assert set(body) == {"kind", "tone", "task_id", "dept_id", "dept_name", "title", "status", "text", "outcome", "at", "since_s", "retry"}


# ---- a step of a project that was stopped is not a problem to try again (D383) -------------------------------------------------------------

def _step_of(world: World, task: str, project_status: str):
    world.sql("INSERT INTO projects(id, title, status, created_at) VALUES ('prj_0123456789ab', 'A project', ?, ?)", project_status, NOW - 3 * HOUR)
    world.sql("INSERT INTO agent_nodes(id, project_id, task_id, role, runtime, state, created_at) VALUES ('nd_0123456789ab', 'prj_0123456789ab', ?, 'worker', 'engine', 'cancelled', ?)", task, NOW - 3 * HOUR)


def test_a_step_of_a_stopped_project_is_not_listed_with_try_again_whoever_stopped_it(db, clock):
    world = World(db, clock)
    for index, outcome in enumerate(("Stopped: stopped on request", "stopped by the kill switch", "The team stopped unexpectedly.")):
        task = put(world, 10 + index, "web", "stopped" if index < 2 else "crashed", ended=NOW - HOUR, outcome=outcome, stopped_by="app")
        _step_of(world, task, "stopped")
        assert HeadsUp(db, nodes=True).items(NOW) == [], outcome
        assert [i.task_id for i in HeadsUp(db).items(NOW)] == [task], "flag off: no node table is read and the lane is what it was"
        world.sql("DELETE FROM agent_nodes")
        world.sql("DELETE FROM projects")
        world.sql("DELETE FROM tasks")


def test_a_project_that_ended_because_nobody_answered_in_time_is_told_for_a_day(db, clock):
    """D896: its steps were cancelled before they began, so nothing on Attention said that the project was gone."""
    world = World(db, clock)
    task = put(world, 15, "web", "cancelled", ended=NOW - HOUR, outcome=GATE_REFUSED_SLEEP)
    crash = put(world, 16, "sales", "crashed", ended=NOW - 2 * HOUR, outcome="The team stopped unexpectedly.")
    _step_of(world, task, "stopped")
    for why, words in ((GATE_REFUSED_SLEEP, GATE_REFUSED_SLEEP), (GATE_REFUSED_CLOSED, GATE_REFUSED_CLOSED), (GATE_REFUSED_TIME, "the question ran out of time")):
        world.sql("UPDATE projects SET ended_at = ?, stop_reason = ?", NOW - HOUR, why)
        first, second = HeadsUp(db, nodes=True).items(NOW)
        assert (first.kind, first.project_id, first.task_id, first.dept_name, first.outcome, first.retry) == ("problem", "prj_0123456789ab", task, "A project", why, False)
        assert first.text == f'"A project" was stopped: {words}' and second.task_id == crash
    assert [i.task_id for i in HeadsUp(db, nodes=True).items(NOW + 24 * HOUR)] == [] and [i.task_id for i in HeadsUp(db).items(NOW)] == [crash]
    world.sql("UPDATE projects SET stop_reason = 'stopped by you'")
    assert [i.task_id for i in HeadsUp(db, nodes=True).items(NOW)] == [crash], "the owner knows: they pressed Stop"


def test_a_step_of_a_project_that_still_runs_keeps_its_row(db, clock):
    world = World(db, clock)
    task = put(world, 20, "web", "crashed", ended=NOW - HOUR, outcome="The team stopped unexpectedly.")
    _step_of(world, task, "running")
    [item] = HeadsUp(db, nodes=True).items(NOW)
    assert item.task_id == task and item.retry is False, "a step is tried again by its project, never from here (D398)"


def test_no_step_of_an_ended_project_is_listed_with_try_again_whatever_the_project_ended_as(db, clock):
    """D390: a project that could not finish, was stopped or is done: its steps are never a problem to try again (run 2 showed one for a project that had ended 'Could not finish')."""
    world = World(db, clock)
    for index, project_status in enumerate(("failed", "stopped", "done", "done_with_open_items")):
        task = put(world, 30 + index, "web", "stopped", ended=NOW - HOUR, outcome="Stopped: stopped on request", stopped_by="app")
        _step_of(world, task, project_status)
        assert HeadsUp(db, nodes=True).items(NOW) == [], project_status
        assert [i.task_id for i in HeadsUp(db).items(NOW)] == [task], "flag off: the lane is what it was"
        world.sql("DELETE FROM agent_nodes")
        world.sql("DELETE FROM projects")
        world.sql("DELETE FROM tasks")


def test_a_step_that_finished_with_open_items_in_an_ended_project_has_no_try_again(db, clock):
    world = World(db, clock)
    task = put(world, 40, "web", "done_with_open_items", ended=NOW - HOUR, outcome="Done, some left open")
    _step_of(world, task, "done_with_open_items")
    [item] = HeadsUp(db, nodes=True).items(NOW)
    assert item.kind == "finished" and item.retry is False
    assert HeadsUp(db).items(NOW)[0].retry is True


# ---- a step is never tried again by hand (D398, M-A) ----------------------------------------------------------------------------------------------

def test_a_failed_step_of_a_project_that_still_runs_is_listed_without_try_again(db, clock):
    world = World(db, clock)
    task = put(world, 50, "web", "crashed", ended=NOW - HOUR, outcome="it crashed for good")
    _step_of(world, task, "running")
    [item] = HeadsUp(db, nodes=True).items(NOW)
    assert item.task_id == task and item.kind == "problem" and item.retry is False
    assert HeadsUp(db).items(NOW)[0].retry is True, "flag off: what it was"


def test_an_earlier_attempt_of_a_step_is_a_step_too(db, clock):
    world = World(db, clock)
    first = put(world, 51, "web", "crashed", ended=NOW - 2 * HOUR, outcome="the first try crashed")
    second = put(world, 52, "web", "stopped", ended=NOW - HOUR, outcome="Stopped: stopped on request", parent=first, stopped_by="app")
    world.sql("INSERT INTO projects(id, title, status, created_at) VALUES ('prj_0123456789ab', 'A', 'running', ?)", NOW - 3 * HOUR)
    world.sql("INSERT INTO agent_nodes(id, project_id, task_id, role, runtime, state, created_at) VALUES ('nd_0123456789ab', 'prj_0123456789ab', ?, 'worker', 'engine', 'failed', ?)", second, NOW)
    for item in HeadsUp(db, nodes=True).items(NOW):
        assert item.retry is False, (item.task_id, item.kind)


def test_a_step_that_finished_in_a_project_that_was_stopped_or_failed_is_not_just_finished_on_home(db, clock):
    """D403: run 3 showed 'Just finished: Done' for the first step of a project the kill switch stopped afterwards."""
    world = World(db, clock)
    for index, project_status in enumerate(("stopped", "failed")):
        task = put(world, 60 + index, "web", "done", ended=NOW - 120, outcome="Done: the notes are written")
        _step_of(world, task, project_status)
        assert HeadsUp(db, nodes=True).items(NOW) == [], project_status
        assert [(i.kind, i.task_id) for i in HeadsUp(db).items(NOW)] == [("finished", task)], "flag off: what it was"
        world.sql("DELETE FROM agent_nodes")
        world.sql("DELETE FROM projects")
        world.sql("DELETE FROM tasks")


def test_a_step_that_finished_in_a_project_that_runs_or_is_done_is_still_news(db, clock):
    world = World(db, clock)
    for project_status in ("running", "done"):
        task = put(world, 70, "web", "done", ended=NOW - 120, outcome="Done")
        _step_of(world, task, project_status)
        assert [(i.kind, i.task_id) for i in HeadsUp(db, nodes=True).items(NOW)] == [("finished", task)], project_status
        world.sql("DELETE FROM agent_nodes")
        world.sql("DELETE FROM projects")
        world.sql("DELETE FROM tasks")


def test_a_row_of_a_step_carries_its_project_so_home_can_open_the_project_page(db, clock):
    """D412 (run 4 item 3): Home's Open for a step went to the team page."""
    world = World(db, clock)
    task = put(world, 80, "web", "done", ended=NOW - 120, outcome="Done")
    _step_of(world, task, "running")
    [item] = HeadsUp(db, nodes=True).items(NOW)
    assert item.project_id == "prj_0123456789ab" and item.model_dump(mode="json")["project_id"] == "prj_0123456789ab"
    [plain] = HeadsUp(db).items(NOW)
    assert "project_id" not in plain.model_dump(mode="json"), "flag off: no key"
    other = put(world, 81, "sales", "done", ended=NOW - 100, outcome="Done")
    both = {i.task_id: i for i in HeadsUp(db, nodes=True).items(NOW)}
    assert "project_id" not in both[other].model_dump(mode="json"), "an ordinary task has none"


def test_an_earlier_attempt_of_a_step_finds_its_project_too(db, clock):
    world = World(db, clock)
    first = put(world, 82, "web", "done_with_open_items", ended=NOW - 200, outcome="open")
    second = put(world, 83, "web", "done", ended=NOW - 100, outcome="Done", parent=first)
    world.sql("INSERT INTO projects(id, title, status, created_at) VALUES ('prj_0123456789ab', 'A', 'running', ?)", NOW - 3 * HOUR)
    world.sql("INSERT INTO agent_nodes(id, project_id, task_id, role, runtime, state, created_at) VALUES ('nd_0123456789ab', 'prj_0123456789ab', ?, 'worker', 'engine', 'done', ?)", second, NOW)
    assert {i.task_id: i.project_id for i in HeadsUp(db, nodes=True).items(NOW)}[first] == "prj_0123456789ab"


def test_a_step_that_finished_with_open_items_in_a_project_that_still_runs_has_no_try_again(db, clock):
    """r-5: the branch had no test: a step of a running project is tried again by its project, never from here."""
    world = World(db, clock)
    task = put(world, 90, "web", "done_with_open_items", ended=NOW - HOUR, outcome="Done with open items: x")
    _step_of(world, task, "running")
    [item] = HeadsUp(db, nodes=True).items(NOW)
    assert item.kind == "finished" and item.retry is False
    assert [i.retry for i in HeadsUp(db).items(NOW)] == [True], "an ordinary task keeps its Try again"
