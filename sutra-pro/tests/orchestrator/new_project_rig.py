"""The rig of the "a new project is its own world" tests (D564): the whole app over a scripted model and a fake engine, a world with an OLD project full of recognisable words (a team, its purpose, a
finished task, an open question, a company-chat line, an owner note) and a NEW project made the way the New project page makes it (`POST /api/teams`). Nothing here calls a model or a real engine.

    with world(tmp_path) as w:
        w.connector.push(assignments(...), NO_REQUESTS)                    # what the model answers, in order
        w.start("Build a site for my tea stall")                           # POST /api/projects with the new team's id
        w.settle(); w.prompts()                                            # the turn is done; every prompt the model received
"""
from __future__ import annotations

import contextlib
import time
from types import SimpleNamespace

from fastapi.testclient import TestClient
from orchestrator.test_chat_store import msg
from orchestrator.test_projects_adopt import BASE, HEADERS, rows, wait_idle

from sutra_app.config import Settings
from sutra_app.main import create_app
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher, node_script
from sutra_app.orchestrator.testing.scripted import ScriptedConnector

ORG = "cs_org"
TOKEN = HEADERS["X-Sutra-Token"]
NO_REQUESTS = {"kind": "node_plan", "steps": []}
OLD_NAME, OLD_PURPOSE = "Swim school", "Lessons, timetables and coaches of the swim school"
OLD_LINE = "Build a swim school site with a booking page"
OLD_NOTE = "I run a swim school in the north of the city"
OLD_QUESTION = "Which pool should the swim school timetable use?"
NEW_NAME = "Tea stall"
WORDS = "Make a small website for my tea stall: the menu, the opening hours and a contact page."
CLIENT = "newproj-0001"


def make_app(tmp_path, specs: list):
    """The app with the multi-agent nodes on; every run the fake engine starts leaves its spec in `specs`."""
    settings = Settings.load({}, data_dir=tmp_path / "data", token=TOKEN, env_file=tmp_path / "none.env", engine="fake", watch_ms=20, max_runs=4, max_live=8, nodes_v1=True)
    connector = ScriptedConnector()

    def script(spec):
        specs.append(spec)
        return node_script(spec)
    return create_app(settings, connector=connector, launcher=FakeLauncher(script)), connector


class World(SimpleNamespace):
    """The running app plus the little it takes to talk to it."""

    def sql(self, text: str, *args):
        with self.services.db.tx() as tx:
            return tx.conn.execute(text, args)

    def rows(self, text: str, *args):
        return rows(self.services, text, *args)

    def settle(self) -> None:
        wait_idle(self.services)

    def prompts(self) -> list[str]:
        return [call.prompt for call in self.connector.calls]

    def start(self, text: str = WORDS, *, team: str | None = "", client_id: str = CLIENT, **extra):
        """`POST /api/projects` for the new project (`team=""`), for another team, or with no team (`team=None`). Returns the response."""
        body = {"client_id": client_id, "text": text, **extra}
        if team is not None:
            body["team_id"] = team or self.new
        return self.client.post("/api/projects", json=body, headers=HEADERS)

    def count(self, table: str) -> int:
        return self.rows(f"SELECT COUNT(*) AS n FROM {table}")[0]["n"]


@contextlib.contextmanager
def world(tmp_path, *, old_things: bool = True):
    specs: list = []
    app, connector = make_app(tmp_path, specs)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        w = World(client=client, app=app, services=services, connector=connector, specs=specs, old="", new="")
        w.old = _team(client, OLD_NAME)
        if old_things:
            _old_world(w)
        w.new = _team(client, NEW_NAME)
        yield w


def _team(client: TestClient, name: str) -> str:
    made = client.post("/api/teams", json={"name": name}, headers=HEADERS)
    assert made.status_code == 201, made.text
    return made.json()["team"]["id"]


def _old_world(w: World) -> None:
    """The OLD project: its purpose, a finished task, a task that ended with an open question, a line of the company chat and an active note of the owner."""
    from sutra_app.library.gate import GATE
    from sutra_app.library.org_chart import ChartChange, ChartChangeRequest, RenameOp
    from sutra_app.orchestrator.chats import ChatStore
    from sutra_app.orchestrator.models import ChangeContext
    chart = w.services.chart                                                    # the purpose lives in the chart (`org_nodes` is its projection): written the way the chart changes
    request = ChartChangeRequest(reason="the purpose of the old project", ops=[RenameOp(node=w.old, purpose=OLD_PURPOSE)])
    change = GATE.check("chart_change", ChartChange.from_request(request, id=chart.next_change_id(), task_id="owner-teams", base_revision=chart.head().model.revision))
    assert chart.apply(change, actor="user", ctx=ChangeContext(session_id=ORG, request_id="owner-teams", request_title="purpose")).status == "applied"
    w.sql("INSERT INTO tasks(id, dept_id, title, user_text, status, outcome, created_at, ended_at) VALUES (?,?,?,?,?,?,?,?)",
          "tsk_000000000001", w.old, "Swim timetable", "Make the swim school timetable", "done", "The swim school timetable is ready.", 100, 200)
    w.sql("INSERT INTO tasks(id, dept_id, title, user_text, status, created_at) VALUES (?,?,?,?,?,?)", "tsk_000000000002", w.old, "Swim booking page", "Make the swim school booking page", "done_with_open_items", 300)
    session = w.rows("SELECT id FROM chat_sessions WHERE node_id = ? AND kind = 'department'", w.old)[0]["id"]
    chats = ChatStore(w.services.db)
    with w.services.db.tx() as tx:
        chats.post(tx, session, msg(session, OLD_QUESTION, who="identity", kind="question", task_id="tsk_000000000002", at=310))
        chats.post(tx, ORG, msg(ORG, OLD_LINE, who="user", at=320))
        chats.post(tx, ORG, msg(ORG, "I gave this to the Swim school team.", who="sutra", at=330))
    added = w.client.post("/api/notes", json={"group": "about-you", "text": OLD_NOTE}, headers=HEADERS)
    assert added.status_code in (200, 201), added.text


def wait_for(condition, seconds: float = 15.0) -> bool:
    deadline = time.time() + seconds
    while time.time() < deadline:
        if condition():
            return True
        time.sleep(0.05)
    return condition()
