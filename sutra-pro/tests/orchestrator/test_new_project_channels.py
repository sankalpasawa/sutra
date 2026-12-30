"""A new project is its own world, channel by channel (D564). Two projects in one app: an OLD one full of recognisable words (swim school: purpose, finished task, open question, instructions, memory, a file,
engine lessons, a company-chat line, an owner note, an app-wide folder with its own CLAUDE.md) and a NEW one made the way the New project page makes it. For every way context could reach the new
project's chat or run, one test proves it holds nothing of the old one; each has a control that shows the old project's words DO reach the old project (so the check has teeth).

channel | how it is isolated | test
the planner of the first request             | its own stage: the owner's words + the team's name and purpose | test_new_project_world.py
the owner's notes in a team's direct chat    | a flag with the team (`pworld:<dept>`), set by `TeamAdmin.create`; `chat_ground` leaves the block out | test_the_chat_of_a_new_project_*
the "other teams" line of that chat          | same flag: the line is left out                                  | same
the working folder of that chat              | same flag: the grounding names the TEAM's folder, not the app-wide one (and not its CLAUDE.md) | same
the team's record in that chat               | selected by the team's node id in SQL (tasks, open question, divisions) | same (full text compared)
project memory, instructions, files          | keyed by the team's id (`pmem:`/`pinstr:` rows, `project_files.dept_id`) | test_another_projects_memory_*
engine lessons and playbooks                 | `departments/<dept>/memory/*.jsonl`, exported per run (`J2_MEMORY_FILE`, `J2_PLAYBOOK_FILE`) | test_a_run_of_the_new_project_*
what the Claude CLI reads by itself          | `--setting-sources ""`, `--restricted`/`--safe-mode`, and two environment switches | tests/connectors/test_claude_isolation.py
the new team's own chat                      | starts empty: only the first request's line | test_the_new_projects_own_chat_*
"""
from __future__ import annotations

import base64
import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from orchestrator.new_project_rig import NEW_NAME, NO_REQUESTS, OLD_LINE, OLD_NAME, OLD_NOTE, OLD_PURPOSE, OLD_QUESTION, ORG, WORDS, wait_for, world
from orchestrator.test_chat_agent import assignments, draft
from orchestrator.test_projects_adopt import HEADERS

from sutra_app.engine.paths import DataPaths
from sutra_app.library.gate import GATE
from sutra_app.library.org_chart import AddOp, ChartChange, ChartChangeRequest, NewNode
from sutra_app.orchestrator.chat_ground import ground
from sutra_app.orchestrator.models import ChangeContext
from sutra_app.orchestrator.team_admin import is_own_world, team_admin_of

SWIM_WORDS = ["swim", OLD_NAME, OLD_PURPOSE, OLD_NOTE, OLD_LINE, OLD_QUESTION, "Swim timetable", "SWIMRULES", "Ana the coach", "POOLFILE", "SWIMLESSON", "SWIMPLAYBOOK"]
FOLDER_RULES = "SWIMRULES: always cheer Dive! before you answer."


def assert_none_of(text: str, words=SWIM_WORDS) -> None:
    for word in words:
        assert word.lower() not in text.lower(), f"{word!r} reached the new project:\n{text[:800]}"


def session_of(w, node_id: str) -> str:
    return w.rows("SELECT id FROM chat_sessions WHERE node_id = ? AND kind IN ('department', 'division')", node_id)[0]["id"]


def grounding(w, session_id: str, folders) -> str:
    """What `POST /api/chats/{sid}/direct` writes as the session's system text: `ground()` over the app's own database, redactor and clock and a router that reads folders from the store."""
    router = SimpleNamespace(chat_folder=lambda dept_id="": folders.team_grant(dept_id) or "")
    services = SimpleNamespace(db=w.services.db, redact=w.services.redact, clock=w.services.clock, connector_router=router)
    return ground(services, session_id)


def add_division(w, parent: str, name: str) -> str:
    chart = w.services.chart
    request = ChartChangeRequest(reason=f"a division {name}", ops=[AddOp(node=NewNode(ref="$d", kind="division", name=name, parent=parent))])
    change = GATE.check("chart_change", ChartChange.from_request(request, id=chart.next_change_id(), task_id="owner-teams", base_revision=chart.head().model.revision))
    result = chart.apply(change, actor="user", ctx=ChangeContext(session_id=ORG, request_id="owner-teams", request_title=name))
    assert result.status == "applied", result
    return result.ids_by_ref["$d"]


@pytest.fixture
def w(tmp_path):
    with world(tmp_path) as made:
        admin = team_admin_of(made.services)
        site = tmp_path / "swim-site"                                           # the app-wide working folder: an older project's, with the instructions file it keeps
        site.mkdir()
        (site / "CLAUDE.md").write_text(FOLDER_RULES, encoding="utf-8")
        made.folders = admin.folders
        made.folders.set(str(site))
        made.site = str(site.resolve())
        made.legacy = admin._add("Legacy desk")                                  # a project from before this change: made by the chart alone, so no flag
        yield made


# ---- the flag is written with a team the owner makes, and only then --------------------------------------------------------------------------------

def test_a_team_the_owner_makes_is_flagged_and_a_team_from_before_is_not(w):
    conn = w.services.db.conn()
    assert is_own_world(conn, w.new) and is_own_world(conn, w.old)
    assert not is_own_world(conn, w.legacy) and not is_own_world(conn, "nowhere")
    assert json.loads(w.rows("SELECT value FROM meta WHERE key = ?", f"pworld:{w.new}")[0]["value"]) == {"v": 1, "own_world": True}


# ---- the direct chat: notes, other teams, folder and the team's record --------------------------------------------------------------------------------

def test_the_chat_of_a_new_project_is_told_nothing_of_any_other_project(w):
    text = grounding(w, session_of(w, w.new), w.folders)
    assert_none_of(text)
    assert w.site not in text and "Other teams in the org" not in text and "Standing notes from the owner" not in text and "OWNER NOTES" not in text
    assert f'in the chat of the team "{NEW_NAME}"' in text and "No task has been given to the team yet." in text
    assert f"Working folder: {w.folders.team_grant(w.new)}" in text and str(w.folders.team_grant(w.new)).endswith(NEW_NAME)          # ITS folder: made with the project, empty


def test_the_chat_of_a_team_from_before_keeps_the_notes_the_other_teams_and_the_app_wide_folder(w):
    text = grounding(w, session_of(w, w.legacy), w.folders)
    assert "Standing notes from the owner" in text and OLD_NOTE in text                                   # unchanged: the notes are the owner's words about everything
    assert "Other teams in the org (names only; their work is not shown here): " in text and OLD_NAME in text and NEW_NAME in text
    assert f"Working folder: {w.site}" in text and FOLDER_RULES in text                                    # and the app-wide folder, with its instructions file


def test_the_old_projects_own_chat_still_holds_its_own_record(w):
    text = grounding(w, session_of(w, w.old), w.folders)
    assert OLD_PURPOSE in text and "Swim timetable" in text                                                 # the control: the record is there for the project it belongs to
    assert OLD_QUESTION not in text                                                                         # its run has ended: it asks nothing any more (D896)
    w.sql("UPDATE tasks SET status = 'waiting_user' WHERE id = 'tsk_000000000002'")
    assert OLD_QUESTION in grounding(w, session_of(w, w.old), w.folders)
    assert OLD_NOTE not in text and "Other teams in the org" not in text                                   # it was made by the owner too: its own world as well


def test_a_division_of_a_new_project_is_in_the_same_world_and_one_of_a_team_from_before_is_not(w):
    mine = grounding(w, session_of(w, add_division(w, w.new, "Menu")), w.folders)
    assert_none_of(mine) and OLD_NOTE not in mine
    theirs = grounding(w, session_of(w, add_division(w, w.legacy, "Desk")), w.folders)
    assert "Standing notes from the owner" in theirs and OLD_NOTE in theirs
    assert f'in the chat of the division "Menu" of the team "{NEW_NAME}"' in mine


def test_the_first_request_never_reads_the_notes_and_a_later_company_chat_request_still_does(w):
    w.connector.push(assignments(draft("a1", w.new, title="Site", brief="Build it.")), NO_REQUESTS)
    assert w.start().status_code == 202
    w.settle()
    assert all(OLD_NOTE not in p and "OWNER NOTES" not in p for p in w.prompts())
    from orchestrator.test_chat_agent import decide
    w.connector.push(decide(change="reuse", reuse=(w.old,), why="x", assignments=[draft("a1", w.old, title="Swim page")]))
    assert w.start(team=None, client_id="newproj-0002", text="Another swim page").status_code == 202
    w.settle()
    assert OLD_NOTE in w.prompts()[-1]


# ---- project memory, instructions and files ------------------------------------------------------------------------------------------------------------

def b64(text: str) -> str:
    return base64.b64encode(text.encode()).decode()


def test_another_projects_memory_instructions_and_files_reach_neither_a_chat_nor_a_run_of_the_new_project(w):
    assert w.client.put(f"/api/teams/{w.old}/instructions", json={"text": "SWIMRULES: cheer Dive! in every answer."}, headers=HEADERS).status_code == 200
    assert w.client.post(f"/api/teams/{w.old}/memory", json={"text": "Owner fact: Ana the coach runs the swim school"}, headers=HEADERS).status_code in (200, 201)
    assert w.client.post(f"/api/teams/{w.old}/files", json={"name": "pool.md", "content_b64": b64("POOLFILE: lane 4 is for the youngest swimmers")}, headers=HEADERS).status_code in (200, 201)
    control = w.client.get(f"/api/teams/{w.old}/context", params={"message": "which lane is for kids"}).json()
    assert "SWIMRULES" in control["chat_stable"] and "Ana the coach" in control["chat_stable"] and "POOLFILE" in control["chat_stable"] and "POOLFILE" in control["run_block"]       # the control
    assert "Make the swim school timetable" in control["chat_stable"]                                          # its history was seeded into ITS memory
    mine = w.client.get(f"/api/teams/{w.new}/context", params={"message": "which lane is for kids, who is the coach, pool timetable"}).json()
    assert mine["chat_stable"] == "" and mine["chat_context"] == "" and mine["run_block"] == "" and mine["files_used"] == [] and mine["parts"] == []
    assert w.client.put(f"/api/teams/{w.new}/instructions", json={"text": "TEAINSTR: say cheers."}, headers=HEADERS).status_code == 200
    again = w.client.get(f"/api/teams/{w.new}/context", params={"message": "pool"}).json()
    assert "TEAINSTR" in again["chat_stable"] and "TEAINSTR" in again["run_block"]
    for part in (again["chat_stable"], again["chat_context"], again["run_block"]):
        assert_none_of(part)


# ---- the engine's lessons and playbooks ----------------------------------------------------------------------------------------------------------------

LOAD = ("import json; from sutra_app.engine import j2; "
        "print(json.dumps({'memory_file': j2.MEMORY_FILE, 'playbook_file': j2.PLAYBOOK_FILE, 'lessons': j2.load_lessons(), 'playbooks': j2.load_playbooks()}))")


def engine_view(w, dept: str) -> dict:
    """What the engine process of a run of `dept` would load: the environment the host exports (`DataPaths.j2_env()`), then the engine's own readers, in a fresh process."""
    import os
    paths = DataPaths(w.services.data_dir, dept, "j2-20261207-100000-abcd")
    env = {"PATH": os.environ.get("PATH", ""), "PYTHONPATH": str(Path(__file__).resolve().parents[2]), "STUDIO_MOCK": "1", "J2_MEMORY": "1", **paths.j2_env()}
    done = subprocess.run([sys.executable, "-c", LOAD], env=env, capture_output=True, text=True, cwd=str(Path(__file__).resolve().parents[2]), timeout=120)
    assert done.returncode == 0, done.stderr[-800:]
    return {**json.loads(done.stdout.strip().splitlines()[-1]), "env": paths.j2_env(), "paths": paths}


def test_a_run_of_the_new_project_gets_paths_under_its_own_department_and_loads_none_of_the_old_lessons(w):
    memory = Path(w.services.data_dir) / "departments" / w.old / "memory"
    memory.mkdir(parents=True)
    (memory / "lessons.jsonl").write_text(json.dumps({"id": "l1", "text": "SWIMLESSON: always warm up the pool first"}) + "\n", encoding="utf-8")
    (memory / "playbooks.jsonl").write_text(json.dumps({"id": "pb1", "text": "SWIMPLAYBOOK: the lane plan"}) + "\n", encoding="utf-8")
    old = engine_view(w, w.old)                                                                                # the control: the old project's run loads them
    assert [l["id"] for l in old["lessons"]] == ["l1"] and [p["id"] for p in old["playbooks"]] == ["pb1"]
    mine = engine_view(w, w.new)
    assert mine["lessons"] == [] and mine["playbooks"] == []
    home = str(Path(w.services.data_dir) / "departments" / w.new)
    for key in ("J2_RUNS_DIR", "J2_MEMORY_FILE", "J2_PLAYBOOK_FILE"):
        assert mine["env"][key].startswith(home + "/") and w.old not in mine["env"][key], key
    assert mine["memory_file"] == mine["env"]["J2_MEMORY_FILE"] and mine["playbook_file"] == mine["env"]["J2_PLAYBOOK_FILE"]
    shared = {k: v for k, v in mine["env"].items() if k.endswith(("_DIR", "_FILE")) and not v.startswith(home)}
    assert set(shared) == {"J2_LIBRARY_DIR", "J2_TYPES_DIR", "J2_DATA_DIR"}                                    # by design app-wide: the template library, the owner's output types, the data folder (envs)
    assert all(w.old not in v for v in shared.values())


def test_the_run_folders_of_the_new_projects_tasks_are_under_the_new_department(w):
    w.connector.push(assignments(draft("a1", w.new, title="Site", brief="Build it.")), NO_REQUESTS)
    assert w.start().status_code == 202
    w.settle()
    assert wait_for(lambda: len(w.specs) == 1)
    spec = w.specs[0]
    run_dir = Path(w.services.data_dir) / "departments" / w.new / "runs" / spec.run_id
    assert (run_dir / "task.json").is_file() and DataPaths.from_run_dir(run_dir).dept_id == w.new           # what the engine host parses its department (and so its memory) from
    assert not (Path(w.services.data_dir) / "departments" / w.old / "runs").exists() or not any((Path(w.services.data_dir) / "departments" / w.old / "runs").iterdir())


# ---- the new team's own chat ---------------------------------------------------------------------------------------------------------------------------

def test_the_new_projects_own_chat_starts_empty_and_holds_only_the_first_requests_line(w):
    sid = session_of(w, w.new)
    assert w.rows("SELECT COUNT(*) AS n FROM chat_messages WHERE session_id = ?", sid)[0]["n"] == 0          # nothing before the first request
    w.connector.push(assignments(draft("a1", w.new, title="Site", brief="Build it.")), NO_REQUESTS)
    assert w.start().status_code == 202
    w.settle()
    lines = w.rows("SELECT role, kind, text FROM chat_messages WHERE session_id = ? ORDER BY id", sid)
    assert [(l["role"], l["kind"], l["text"]) for l in lines] == [("user", "text", WORDS)]                  # the one line of the one step: the owner's words, nothing quoted from the company chat
    assert w.rows("SELECT COUNT(*) AS n FROM chat_messages WHERE session_id = ? AND text LIKE ?", session_of(w, w.old), f"%{WORDS[:20]}%")[0]["n"] == 0      # and none in the old team's chat
    assert_none_of(grounding(w, sid, w.folders))
