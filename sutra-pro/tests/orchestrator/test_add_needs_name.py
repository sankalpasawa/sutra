"""Named projects, task 5 (Q13, D427): the org chat never makes a project by itself. When the chat agent's change would add a team, the
owner is asked first, on an approval card that carries the suggested name; the owner names it (or keeps the suggestion) and only then is the
team made, with its folder. A reuse, and the owner's own changes, stay automatic."""
import os

import pytest
from factories_org import dept_op, div_op
from fastapi.testclient import TestClient
from orchestrator.test_chart_store import Env
from orchestrator.test_chat_agent import add_dept, assignments, change_reply, decide, draft
from orchestrator.test_scripted_conversation import HEADERS, ORG, Scenario, make_scenario

from sutra_app.orchestrator.agent.ports import ConnectorFailure
from sutra_app.orchestrator.chart_rules import classify


@pytest.fixture
def convo(tmp_path):
    app, connector = make_scenario(tmp_path)
    with TestClient(app, base_url="http://127.0.0.1:8780") as client:
        yield Scenario(client, app, connector)


WORK = assignments(draft("a1", "cafe-site", title="Cafe page", brief="Build the cafe landing page."))


def ask_for_cafe(c: Scenario, *work) -> dict:
    """The owner asks for something no team does; the agent would add "Cafe site", and plans `work` after the yes. Returns the approval card."""
    c.say("I need a landing page for my cafe.",
          decide(change="add", reuse=(), why="no team builds pages"),
          change_reply(add_dept("$web", "Cafe site", "Websites and landing pages")), *work)
    [card] = c.cards("approval")
    return card


def documents():
    return os.environ["SUTRA_DOCUMENTS_DIR"]


def departments(c: Scenario) -> list[str]:
    return [r[0] for r in c.sql("SELECT name FROM org_nodes WHERE kind = 'department' AND state = 'active'")]


def test_a_chat_agent_add_waits_for_the_owner(convo):
    head = convo.one("SELECT max(revision) FROM org_charts")
    card = ask_for_cafe(convo)
    assert card["adds"] == [{"ref": "$web", "name": "Cafe site"}]
    assert card["question"] == "I'd start a new project for this: Cafe site. Create it?"
    assert convo.one("SELECT max(revision) FROM org_charts") == head and departments(convo) == []
    assert convo.one("SELECT status FROM chart_changes ORDER BY seq DESC LIMIT 1") == "pending_approval"


def test_naming_it_applies_the_add_under_that_name(convo):
    card = ask_for_cafe(convo)
    convo.connector.push(assignments(draft("a1", "cafe", title="Cafe page", brief="Build the cafe landing page.")))     # stage C repairs to the renamed id
    response = convo.client.post(f"/api/chart/changes/{card['change_id']}/decision", json={"approve": True, "names": {"$web": "Cafe"}}, headers=HEADERS)
    assert response.status_code == 200, response.text
    new_id = response.json()["ids_by_ref"]["$web"]
    assert departments(convo) == ["Cafe"]
    folder = os.path.join(documents(), "Sutra Pro", "Cafe")
    assert os.path.isdir(folder)
    from sutra_app.connectors.workdir import WorkFolder
    assert WorkFolder(convo.services.data_dir, dept_id=new_id).get() == os.path.realpath(folder)


def test_a_chosen_folder_and_access_go_with_the_name(convo, tmp_path):
    card = ask_for_cafe(convo)
    convo.connector.push(assignments(draft("a1", "cafe", title="Cafe page", brief="Build the cafe landing page.")))     # stage C repairs to the renamed id
    src = tmp_path / "src"
    src.mkdir()
    response = convo.client.post(f"/api/chart/changes/{card['change_id']}/decision",
                                 json={"approve": True, "names": {"$web": "Cafe"}, "folder": str(src), "access": "read"}, headers=HEADERS)
    assert response.status_code == 200, response.text
    from sutra_app.connectors.workdir import WorkFolder
    store = WorkFolder(convo.services.data_dir, dept_id=response.json()["ids_by_ref"]["$web"])
    assert (store.get(), store.stored_access()) == (os.path.realpath(src), "read")


def test_a_plain_yes_uses_the_suggested_name(convo):
    ask_for_cafe(convo, WORK)
    card_id = max(m["id"] for m in convo.messages() if m["kind"] == "card")
    convo.say("Yes", choice={"message_id": card_id, "option": "yes"})
    assert departments(convo) == ["Cafe site"]
    assert os.path.isdir(os.path.join(documents(), "Sutra Pro", "Cafe site"))
    convo.until("the resumed request's task", lambda: convo.one("SELECT count(*) FROM tasks WHERE dept_id = 'cafe-site'"))


def test_declining_leaves_the_chart(convo):
    card = ask_for_cafe(convo)
    response = convo.client.post(f"/api/chart/changes/{card['change_id']}/decision", json={"approve": False}, headers=HEADERS)
    assert response.status_code == 200 and response.json()["status"] == "rejected"
    assert departments(convo) == [] and not os.path.exists(os.path.join(documents(), "Sutra Pro", "Cafe site"))


def test_a_name_in_use_is_refused_at_decide(convo):
    made = convo.client.post("/api/teams", json={"name": "Pulse"}, headers=HEADERS)
    assert made.status_code == 201, made.text
    card = ask_for_cafe(convo)
    response = convo.client.post(f"/api/chart/changes/{card['change_id']}/decision", json={"approve": True, "names": {"$web": " pulse "}}, headers=HEADERS)
    assert response.status_code == 409 and response.json()["error"]["code"] == "name_taken"
    assert response.json()["error"]["message"] == "A project called Pulse already exists"
    assert convo.one("SELECT status FROM chart_changes WHERE id = ?", card["change_id"]) == "pending_approval"


def yes(c: Scenario, *script, option: str = "yes"):
    """Presses the button of the proposed project; returns the response once the turn is over."""
    card_id = max(m["id"] for m in c.messages() if m["kind"] == "card" and m["card"]["type"] == "approval")
    c.connector.push(*script)
    response = c.post(ORG, option, choice={"message_id": card_id, "option": option})
    c.until("the turn to end", lambda: not c.services.runner.busy)
    return response


def make(c: Scenario, name: str) -> None:
    assert c.client.post("/api/teams", json={"name": name}, headers=HEADERS).status_code == 201


def waits(c: Scenario) -> list[dict]:
    return [n for n in c.client.get("/api/needs-you").json() if n["kind"] == "approval"]


@pytest.mark.parametrize("name", ["Cafe sites", "The cafe site", "Bakery"])
def test_a_name_that_is_only_like_another_is_no_reason_to_refuse_the_owners_yes(convo, name):
    """D896: the rule is there for the agent, which should use the team that exists. The yes was thrown away with the request."""
    ask_for_cafe(convo)
    make(convo, name)
    assert yes(convo, WORK).status_code == 202
    assert sorted(departments(convo)) == sorted([name, "Cafe site"]) and convo.one("SELECT count(*) FROM tasks WHERE dept_id = 'cafe-site'") == 1


def test_a_yes_to_a_name_in_use_leaves_the_question_open_and_takes_another_name(convo):
    card = ask_for_cafe(convo)
    make(convo, "Cafe Site")
    before = len(convo.messages())
    refused = yes(convo)
    assert refused.status_code == 409 and refused.json()["error"]["code"] == "name_taken"
    assert refused.json()["error"]["message"].startswith("The name Cafe site is in use, so I made nothing yet.")
    assert len(convo.messages()) == before and [w["change_id"] for w in waits(convo)] == [card["change_id"]]
    for typed in ("yes", "Call it cafe site"):                                 # the same in words, and with a name that is in use as well
        convo.say(typed)
        assert convo.sutra()[-1][0] == "error" and "is in use" in convo.sutra()[-1][1] and len(waits(convo)) == 1
    convo.say("Yes, call it \u201cBakery\u201d.", assignments(draft("a1", "bakery", title="Cafe page", brief="Build the cafe landing page.")))
    assert sorted(departments(convo)) == ["Bakery", "Cafe Site"] and waits(convo) == []
    assert ("text", "I set up a Bakery team and gave it your request.") in convo.sutra()
    assert convo.one("SELECT user_text FROM tasks WHERE dept_id = 'bakery'") == "I need a landing page for my cafe."


def test_what_a_yes_would_do_names_the_taken_name_and_the_way_on_and_no_ids(convo):
    card = ask_for_cafe(convo)
    make(convo, "Cafe site")
    [note] = convo.client.get(f"/api/chart/changes/{card['change_id']}/impact").json()["notes"]
    assert note.startswith("Cafe site is a name in use, so a yes would be refused now.") and "“Call it”" in note and "root" not in note.lower() and "cafe-site" not in note


def test_call_it_is_offered_only_where_one_name_is_in_use_and_no_other_change_waits_for_one(convo):
    first = ask_for_cafe(convo)
    convo.say("And somebody who writes its ads.", decide(change="add", reuse=(), why="no team writes ads"), change_reply(add_dept("$ads", "Cafe ads", "Adverts")))
    second = convo.cards("approval")[-1]
    make(convo, "Cafe site")
    note = lambda card: convo.client.get(f"/api/chart/changes/{card['change_id']}/impact").json()["notes"][0]      # noqa: E731
    assert "“Call it”" in note(first)
    make(convo, "Cafe ads")                                                      # now "Call it Bakery" would not say which of the two is meant
    assert note(first) == "Cafe site is a name in use, so a yes would be refused now. Say No, and ask again with other names" and "“Call it”" not in note(second)
    refused = yes(convo).json()["error"]                                       # the newest card: Cafe ads
    assert refused["message"] == "Cafe ads is a name in use, so I made nothing yet. Say No, and ask again with other names."


def test_a_name_that_was_taken_while_the_yes_waited_leaves_the_question_open_too(convo):
    ask_for_cafe(convo)
    real, pressed = convo.services.chart.taken_names, [{}]
    convo.services.chart.taken_names = lambda change_id: pressed.pop() if pressed else real(change_id)      # it was free when the button was pressed
    make(convo, "Cafe site")
    assert yes(convo).status_code == 202
    convo.services.chart.taken_names = real
    assert convo.sutra()[-1][0] == "error" and "is in use" in convo.sutra()[-1][1] and len(waits(convo)) == 1
    assert yes(convo, option="no").status_code == 202 and waits(convo) == []


def test_the_words_call_it_are_a_request_like_any_other_when_no_name_is_in_use(convo):
    ask_for_cafe(convo)
    convo.say("Call it Bakery", decide("smalltalk", "none", reuse=()))
    assert departments(convo) == [] and len(waits(convo)) == 1


def lose_the_work(c: Scenario) -> dict:
    ask_for_cafe(c)
    assert yes(c, ConnectorFailure("unavailable", "no answer in time")).status_code == 202
    assert departments(c) == ["Cafe site"] and c.one("SELECT count(*) FROM tasks") == 0
    assert c.sutra()[-1] == ("error", "I made Cafe site, but no work has begun there yet: I can't reach Claude or Codex right now (no answer in time)."
                                      " Answer Yes once more and I plan your request.")
    [item] = waits(c)
    assert item["text"] == "Cafe site is made, but no work has begun there yet. Plan your request now?" and item["options"] == ["Yes", "No"]
    assert "change_id" not in item and "adds" not in item                      # no change is behind it any more: nothing to say about what a yes does to the company
    return item


@pytest.mark.parametrize("way", ["button", "retry", "words", "route"])
def test_a_yes_whose_work_was_lost_plans_the_same_request_again(convo, way):
    """D896: the chat said "Nothing was changed", the project stood there empty, a second Yes was 409, and the retry planned work for the word "Yes"."""
    lose_the_work(convo)
    if way == "button":
        assert yes(convo, WORK).status_code == 202
    elif way == "words":
        convo.say("yes", WORK)
    elif way == "retry":
        convo.connector.push(WORK)
        assert convo.client.post(f"/api/chats/{ORG}/retry", headers=HEADERS).status_code == 202
        convo.until("the turn to end", lambda: not convo.services.runner.busy)
    else:
        convo.connector.push(WORK)
        change = convo.one("SELECT max(id) FROM chart_changes WHERE status = 'applied' AND kind = 'add' AND actor = 'chat_agent'")
        assert convo.client.post(f"/api/chart/changes/{change}/decision", json={"approve": True}, headers=HEADERS).status_code == 200
    assert [tuple(r) for r in convo.sql("SELECT dept_id, user_text FROM tasks")] == [("cafe-site", "I need a landing page for my cafe.")]
    assert departments(convo) == ["Cafe site"] and waits(convo) == []
    assert ("text", "I set up a Cafe site team and gave it your request.") in convo.sutra()
    assert yes(convo).status_code == 409                                        # and it is done once


def test_a_typed_yes_whose_work_was_lost_is_run_again_by_the_retry(convo):
    ask_for_cafe(convo)
    convo.say("yes", ConnectorFailure("unavailable"))
    convo.connector.push(ConnectorFailure("unavailable"))                           # and the second try fails as well: nothing is lost
    for script in ((), (WORK,)):
        convo.connector.push(*script)
        assert convo.client.post(f"/api/chats/{ORG}/retry", headers=HEADERS).status_code == 202
        convo.until("the turn to end", lambda: not convo.services.runner.busy)
        assert len(waits(convo)) == (0 if script else 1)
    assert convo.one("SELECT user_text FROM tasks") == "I need a landing page for my cafe."


def test_a_no_to_the_work_that_was_lost_leaves_the_project_as_it_is(convo):
    lose_the_work(convo)
    assert yes(convo, option="no").status_code == 202
    assert departments(convo) == ["Cafe site"] and waits(convo) == [] and convo.sutra()[-1] == ("text", "Okay, I left it as it is.")


def test_a_project_that_was_deleted_is_not_asked_about(convo):
    lose_the_work(convo)
    assert convo.client.delete("/api/teams/cafe-site", headers=HEADERS).status_code == 200
    assert waits(convo) == [] and yes(convo).status_code == 409


def test_a_fault_after_the_yes_is_told_as_it_is(convo):
    ask_for_cafe(convo)
    assert yes(convo, RuntimeError("boom")).status_code == 202
    assert convo.sutra()[-1][1].startswith("I made Cafe site, but no work has begun there yet: something went wrong on my side.") and len(waits(convo)) == 1


def test_the_app_that_closed_after_the_yes_asks_again_at_the_next_start(convo):
    ask_for_cafe(convo)
    [pending] = convo.services.chart.pending()
    convo.services.chart.decide(pending.id, True)                               # the change is made, and the app closes before the work is planned
    assert waits(convo) == []
    convo.services.runner.recover()
    assert len(waits(convo)) == 1 and "the app was closed in the middle of it" in convo.sutra()[-1][1]
    convo.services.runner.recover()
    assert yes(convo, WORK).status_code == 202 and convo.one("SELECT count(*) FROM tasks") == 1


def test_a_blank_name_is_refused_at_decide(convo):
    card = ask_for_cafe(convo)
    response = convo.client.post(f"/api/chart/changes/{card['change_id']}/decision", json={"approve": True, "names": {"$web": "  "}}, headers=HEADERS)
    assert response.status_code == 422 and response.json()["error"]["message"] == "Give the project a name"
    assert convo.one("SELECT status FROM chart_changes WHERE id = ?", card["change_id"]) == "pending_approval"


def test_needs_you_carries_the_change_and_adds(convo):
    card = ask_for_cafe(convo)
    [item] = [n for n in convo.client.get("/api/needs-you").json() if n["kind"] == "approval"]
    assert item["change_id"] == card["change_id"] and item["adds"] == [{"ref": "$web", "name": "Cafe site"}]


def test_a_reuse_and_an_owner_change_stay_auto(db, settings, clock, events):
    env = Env(db, settings, clock, events).build()
    head = env.head()
    from factories_org import make_change
    add = make_change(head, dept_op("$x", "Support"))
    assert classify(add) == "approve" and classify(add, actor="chat_agent") == "approve"
    assert classify(add, actor="user") == "auto"
    assert classify(make_change(head, reuses=["web"])) == "auto"
    assert classify(make_change(head, div_op("$d", "Desserts", "web"))) == "auto"          # a division is not a project
