"""The answer to a question that did not go through the chat ("Decide for me") stays with its question, from the record of the run that asked it."""
import json
from types import SimpleNamespace

from orchestrator.test_api_chat_read import make_client, say
from orchestrator.test_api_chat_read import world as world  # noqa: PLC0414  (a fixture used by name)
from orchestrator.test_tasks import tenv  # noqa: F401  (a fixture used by name)

from sutra_app.orchestrator.run_answers import answers_in

ASKED = "Who is it for?"
OLD, NEW = "j2-20260512-140200-aaaa", "j2-20260512-150200-bbbb"


def record(folder, *rows):
    folder.mkdir(parents=True)
    (folder / "chat.jsonl").write_text("\n".join(r if isinstance(r, str) else json.dumps(r) for r in rows), encoding="utf-8")
    return folder


def test_the_answer_is_the_owners_first_line_before_the_next_question(tmp_path):
    folder = record(tmp_path / "r", {"id": 3, "who": "identity", "text": ASKED, "pause": "info"}, {"id": 4, "who": "system", "text": "Paused"},
                    {"id": 5, "who": "user", "text": "Decide for me: go on."}, {"id": 6, "who": "user", "text": "One more line"},
                    {"id": 7, "who": "identity", "text": "And the colour?", "pause": "info"}, {"id": 9, "who": "identity", "text": "Which size?", "pause": "info"},
                    '{"id": 10, "who": "us')
    assert answers_in(folder) == {3: "Decide for me: go on."}
    assert answers_in(tmp_path / "gone") == {}


def test_each_question_of_the_chat_has_the_answer_of_its_own_run(world, settings, tmp_path):
    folders = {OLD: record(tmp_path / "old", {"id": 3, "who": "identity", "text": ASKED, "pause": "info"}, {"id": 4, "who": "user", "text": "Decide for me: go on."}),
               NEW: record(tmp_path / "new", {"id": 3, "who": "identity", "text": ASKED, "pause": "info"})}
    client = make_client(world, settings)
    client.app.state.services.tasks = SimpleNamespace(store=SimpleNamespace(run_folder=folders.get))
    session = world.session_of["web"]
    for run in (OLD, NEW, "j2-20260512-160200-cccc"):
        say(world, session, ASKED, who="identity", kind="question", src_ref=f"{run}#chat:3")
    say(world, session, "It is ready.", who="identity", src_ref=f"{OLD}#chat:4")
    rows = client.get(f"/api/chats/{session}/messages").json()["messages"]
    assert [m.get("said") for m in rows] == ["Decide for me: go on.", None, None, None]
    assert "said" not in rows[1], "a question that waits has no such key"


def test_with_the_real_task_service_the_chat_has_the_answer_and_the_closed_app_asks_for_none(tenv, settings):  # noqa: F811
    row = tenv.row(tenv.started())
    session = tenv.one("SELECT id FROM chat_sessions WHERE kind = 'department' AND node_id = ?", row.dept_id)
    there = SimpleNamespace(db=tenv.db, store=tenv.graph)
    for line in (3, 7):
        say(there, session, ASKED, who="identity", kind="question", src_ref=f"{row.run_id}#chat:{line}", task_id=row.id)
    folder = tenv.service.store.run_folder(row.run_id)
    assert folder == tenv.service.store.run_dir_of(row) and tenv.service.store.run_folder("j2-20260512-160200-cccc") is None
    (folder / "chat.jsonl").write_text("\n".join(map(json.dumps, [
        {"id": 3, "who": "identity", "text": ASKED, "pause": "info"}, {"id": 4, "who": "user", "text": "Decide for me: go on."},
        {"id": 7, "who": "identity", "text": ASKED, "pause": "info"}, {"id": 8, "who": "user", "text": "Decide for me: go on."}])), encoding="utf-8")
    tenv.run(tenv.service.shutdown())
    client = make_client(there, settings)
    client.app.state.services.tasks = tenv.service
    rows = client.get(f"/api/chats/{session}/messages").json()["messages"]
    assert [m["said"] for m in rows if m["kind"] == "question"] == ["Decide for me: go on."] * 2
    heads = client.get("/api/heads-up")
    assert heads.status_code == 200 and all("asked" not in r for r in heads.json())
