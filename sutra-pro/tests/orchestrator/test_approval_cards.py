"""The question of a project is a card in the org chat (D317, G12): one card for each open question, in the transaction that opens it; it counts in `needs_you`; an answer or an end marks it
answered and clears the count; a repeat makes no second card; the words say what a no does and never promise a writer "runs alone" (G19, G21, D323). Without projects no such row exists."""
import json

import pytest
from orchestrator.projects_rig import PRig  # noqa: F401

from sutra_app.orchestrator import gatekeeper
from sutra_app.orchestrator.ids import ORG_SESSION_ID

BASE = 1793786400


@pytest.fixture
def rig(db, settings, clock, events):
    return PRig(db, settings, clock, events, max_runs=5, max_live=10)


def cards(rig):
    return [r for r in rig.sql("SELECT id, card_json, answered_by, src_ref FROM chat_messages WHERE session_id = ? AND json_extract(card_json, '$.type') = 'node_approval' ORDER BY id", ORG_SESSION_ID)]


def asking(rig, **kw):
    return rig.request([("a1", "web", []), ("a2", "sales", [])], needs={"a2": ("github",)}, **kw)


def test_an_open_question_makes_one_card_and_one_needs_you_item_and_an_answer_clears_both(rig):
    reservation, tasks = asking(rig)
    [row] = cards(rig)
    card = json.loads(row["card_json"])
    assert row["src_ref"] == f"approval:{rig.store.approvals(reservation.project_id)[0].id}" and card["type"] == "node_approval" and card["options"] == ["allow_once", "allow_project", "deny"]
    assert card["question"].startswith("May Sales read GitHub with your login?") and "only this team is cancelled" in card["question"] and row["answered_by"] is None
    [item] = rig.t.chats.needs_you()
    assert item.kind == "node_approval" and item.message_id == row["id"] and item.options == ["allow_once", "allow_project", "deny"] and rig.t.chats.needs_you_count() == 1
    assert item.approval is not None and item.approval.about and item.approval.project_id and item.approval.approval_id   # the page answers on the project's own routes
    rig.t.run(rig.projects.answer(reservation.project_id, rig.store.approvals(reservation.project_id)[0].id, "allow_once"))
    assert cards(rig)[0]["answered_by"] == row["id"] and rig.t.chats.needs_you() == [] and rig.t.chats.needs_you_count() == 0
    assert len(cards(rig)) == 1                                                                       # a second answer makes no second card
    rig.t.run(rig.projects.answer(reservation.project_id, rig.store.approvals(reservation.project_id)[0].id, "allow_once"))
    assert len(cards(rig)) == 1


def test_the_row_says_which_step_asks_and_until_when_and_whether_the_whole_project_hangs_on_it(rig):
    """D896: Attention named only the project, and not that no answer is a no."""
    reservation, tasks = asking(rig)
    [approval] = rig.store.approvals(reservation.project_id)
    [item] = rig.t.chats.needs_you()
    assert item.approval.step == "Sales" and item.approval.until == json.loads(cards(rig)[0]["card_json"])["expires_at"] and item.approval.late is False
    with rig.t.db.tx() as tx:
        tx.conn.execute("UPDATE approvals SET request_json = json_set(request_json, '$.late', 1) WHERE id = ?", (approval.id,))
        tx.conn.execute("UPDATE chat_messages SET card_json = json_set(card_json, '$.node_id', '') WHERE id = ?", (item.message_id,))
    [item] = rig.t.chats.needs_you()
    assert item.approval.step == "" and item.approval.late is True


def test_the_row_names_every_team_that_goes_on_with_the_answer(rig):
    """D896: a team whose step waits for a permission had no mark in the lists of teams."""
    reservation, tasks = asking(rig)
    [item] = rig.t.chats.needs_you()
    assert item.approval.depts == ["sales"]
    with rig.t.db.tx() as tx:                                                                          # a permission of the computer has no step of its own: it names those that it holds
        tx.conn.execute("UPDATE chat_messages SET card_json = json_set(card_json, '$.node_id', '') WHERE id = ?", (item.message_id,))
        tx.conn.execute("UPDATE approvals SET request_json = json_set(request_json, '$.nodes', json(?))", (json.dumps([rig.node_of(t)["id"] for t in tasks.values()]),))
    assert sorted(rig.t.chats.needs_you()[0].approval.depts) == ["sales", "web"]


def test_the_list_of_projects_says_how_many_teams_each_has_and_what_waits_in_it(rig):
    """D896: the sidebar did not know a project of several teams once it had stopped, and called one that waits for an answer "being made"."""
    reservation, tasks = asking(rig)
    listed = lambda: next((p.teams, p.waiting) for p in rig.projects.list_projects() if p.id == reservation.project_id)  # noqa: E731
    assert listed() == (2, 1)
    rig.sql("UPDATE tasks SET status = 'waiting_user' WHERE id = ?", tasks["a1"])
    session = rig.sql("SELECT id FROM chat_sessions WHERE kind = 'department' LIMIT 1").fetchone()[0]
    rig.sql("INSERT INTO chat_messages(session_id, role, who, kind, text, task_id, state, at) VALUES (?, 'agent', 'Audit', 'question', 'Which one?', ?, 'ok', ?)", session, tasks["a1"], BASE + 9)
    shot = rig.projects.snapshot(reservation.project_id)
    assert listed() == (2, 2) and len(shot["questions"]) + len(shot["cards"]) + len(shot["system_cards"]) == 2, "the same things as the page of the project"
    assert (shot["project"]["teams"], shot["project"]["waiting"]) == (2, 2) and "plan" not in shot["caps"]
    rig.sql("UPDATE projects SET status = 'stopped' WHERE id = ?", reservation.project_id)
    assert listed() == (2, 0), "a project that is over asks nothing any more"


def test_needs_you_changed_is_sent_when_a_question_opens_and_when_it_ends(rig):
    before = len(rig.t.env.events.events)
    reservation, tasks = asking(rig)
    opened = [e for e in rig.t.env.events.events[before:] if e.type == "needs_you.changed"]
    assert opened and opened[-1].data["count"] == 1
    before = len(rig.t.env.events.events)
    rig.t.run(rig.projects.stop(reservation.project_id))                                               # a stop ends the question too
    ended = [e for e in rig.t.env.events.events[before:] if e.type == "needs_you.changed"]
    assert ended and ended[-1].data["count"] == 0 and cards(rig)[0]["answered_by"] is not None


def test_a_sleep_that_refuses_the_gate_marks_the_card_answered(rig):
    reservation, tasks = asking(rig)
    rig.t.run(rig.projects.tick(now=BASE + 10))
    rig.t.run(rig.projects.tick(now=BASE + 5000))
    assert cards(rig)[0]["answered_by"] is not None and rig.t.chats.needs_you_count() == 0


def test_the_estimate_and_scope_questions_say_what_a_no_does_and_none_of_the_words_say_alone(rig):
    rig.projects._output_of = lambda dept: "edit"
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", [])], scope={"a1": ("a/", "b/", "c/")}, estimates={"a1": 300, "a2": 300})
    questions = {json.loads(r["card_json"])["kind"]: json.loads(r["card_json"]) for r in cards(rig)}
    assert set(questions) == {"scope", "plan_estimate"} and questions["scope"]["options"] == ["allow_once", "deny"]
    assert questions["plan_estimate"]["question"].startswith("This is a large plan with 2 teams. May it begin?") and "credit" not in questions["plan_estimate"]["question"]
    assert questions["scope"]["question"].startswith("May Web change files in several places of your folder?")
    assert "only this team is cancelled" in questions["scope"]["question"] and "whole project stops" in questions["plan_estimate"]["question"]       # what a no does (D315)
    assert "kept apart from other teams that change your folder" in questions["scope"]["question"]                                     # true from MAN-10: the leases are enforced (D323)
    assert "apart from other steps of projects" in gatekeeper.decide_for_me_answer("scope", 2).why


def test_a_project_without_a_chat_or_with_the_flag_off_writes_no_such_row(db, settings, clock, events):
    from orchestrator.test_tasks import tenv_with
    plain = tenv_with(db, settings, clock, events)
    assert plain.chats.needs_you() == [] and plain.sql("SELECT count(*) FROM chat_messages WHERE json_extract(card_json, '$.type') = 'node_approval'").fetchone()[0] == 0
