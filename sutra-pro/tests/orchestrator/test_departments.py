"""DepartmentStore (ORCH-5): the rows `Services.department` returns, the wire shapes, invariant I4, department.json and the orphan sweep."""
import json

import pytest
from factories_org import dept_op, rename_op
from orchestrator.test_chart_store import Env

from sutra_app.engine.spec import DEPT_ID_RE
from sutra_app.orchestrator.departments import ENGINE_OWNED, MIRROR_NAME, DepartmentStore
from sutra_app.orchestrator.errors import NotFound
from sutra_app.orchestrator.ids import iso_z
from sutra_app.orchestrator.models import DeptRow
from sutra_app.orchestrator.testing import FakeClock


@pytest.fixture
def built(db, settings, clock, events):
    return Env(db, settings, clock, events).build()


@pytest.fixture
def store(built, settings) -> DepartmentStore:
    return built.chart.departments


def folder(settings, dept: str):
    return settings.data_dir / "departments" / dept


def add_task(env, n: int, dept: str, status: str, *, run: str | None = None, created: int | None = None, started=None, ended=None, pid=None):
    env.sql("INSERT INTO tasks(id, dept_id, title, user_text, status, run_id, created_at, started_at, ended_at, pid) VALUES (?,?,?,?,?,?,?,?,?,?)",
            f"tsk_{n:012x}", dept, f"Task {n}", "u", status, run, created if created is not None else n, started, ended, pid)
    return f"tsk_{n:012x}"


# ---- row (Services.department) ------------------------------------------------------------------------------------------------

def test_row_gives_the_id_and_the_chart_name_and_a_department_is_never_archived(store):
    assert store.row("web") == DeptRow(id="web", name="Web", archived=False, merged_into_name="")


def test_row_follows_a_rename(built, store):
    built.apply(rename_op("web", name="Web Studio"))
    assert store.row("web").name == "Web Studio"


@pytest.mark.parametrize("dept_id", ["nope", "menu", "root", "", "Web", "web.identity", "../web", None, 7])
def test_row_is_none_for_an_unknown_id_a_division_the_root_or_a_malformed_id(store, dept_id):
    assert store.row(dept_id) is None


def test_row_refuses_an_id_that_breaks_the_url_and_folder_rule_even_when_a_row_exists(built, store):
    built.sql("PRAGMA foreign_keys = OFF")
    built.sql("INSERT INTO org_nodes(id, kind, name, created_rev, ts) VALUES ('under_score', 'department', 'Odd', 1, 0)")
    built.sql("INSERT INTO departments(id, home_dir, body, sha256, ts) VALUES ('under_score', 'departments/under_score', '{}', 'x', 0)")
    assert store.row("under_score") is None


def test_department_ids_made_from_any_name_obey_the_url_and_folder_rule(built):
    import re
    for name in ("Café Ünïcode", "3D printing", "A", "Ops & Support!!", "x" * 80, "日本語"):
        result = built.apply(dept_op("$d", name))
        assert re.fullmatch(DEPT_ID_RE, result.added[0]), (name, result.added)
    assert len({r["id"] for r in built.sql("SELECT id FROM departments")}) == 8


# ---- the wire shapes -----------------------------------------------------------------------------------------------------------

def test_a_department_out_has_name_purpose_state_session_and_five_function_chips_in_order(built, store):
    built.apply(rename_op("web", purpose="Sites"))
    out = store.get("web")
    assert (out.id, out.name, out.purpose, out.node_status, out.live_task_id) == ("web", "Web", "Sites", "idle", None)
    assert out.session_id == built.session_of("web")
    assert [(c.id, c.fn, c.status) for c in out.functions] == [(f"web.{fn}", fn, "idle") for fn in ("identity", "adaptation", "priority", "coordination", "audit")]
    assert [c.chat_session_id for c in out.functions] == [built.session_of(f"web.{fn}") for fn in ("identity", "adaptation", "priority", "coordination", "audit")]


def test_the_live_task_and_the_node_status_show_up(built, store):
    add_task(built, 1, "web", "done", run="j2-20261104-100001-aaaa")
    live = add_task(built, 2, "web", "waiting_user", run="j2-20261104-100002-aaaa")
    add_task(built, 3, "web", "queued")
    with built.db.tx() as tx:
        built.graph.aggregate(tx)
    out = store.get("web")
    assert (out.live_task_id, out.node_status) == (live, "waiting_on_you")
    assert store.get("sales").live_task_id is None
    assert (out.last_status, store.get("sales").last_status) == ("queued", None)          # the newest task, whatever its status


def test_the_last_status_says_a_team_finished_once_it_is_idle_again(built, store):
    add_task(built, 1, "web", "done_with_open_items", run="j2-20261104-100001-aaaa")
    with built.db.tx() as tx:
        built.graph.aggregate(tx)
    out = store.get("web")
    assert (out.live_task_id, out.last_status) == (None, "done_with_open_items")
    assert out.last_task_id is not None and out.last_task_id.startswith("tsk_")      # D699: the task Continue continues


@pytest.mark.parametrize("status, outcome, by, closed", [
    ("crashed", "the app was closed while it ran", None, True),
    ("stopped", "Stopped: stopped on request", "app", True),
    ("stopped", "Stopped: stopped on request", "owner", False),
    ("crashed", "Crashed: KeyError", None, False),
    ("done", "Done", "app", False),
])
def test_it_tells_work_that_ended_with_the_app_from_a_fault_and_from_your_stop(built, store, status, outcome, by, closed):
    task = add_task(built, 1, "web", status, run="j2-20261104-100001-aaaa")
    built.sql("UPDATE tasks SET outcome = ?, settings_json = ? WHERE id = ?", outcome, json.dumps({"_stopped_by": by} if by else {}), task)
    assert (store.get("web").app_closed, store.get("web").closed_runs) == (closed, ["j2-20261104-100001-aaaa"] if closed else [])
    add_task(built, 2, "web", "queued")
    assert store.get("web").app_closed is False          # only the newest work counts
    assert store.get("web").closed_runs == (["j2-20261104-100001-aaaa"] if closed else [])       # a run that goes on from it still has its chat, and its stop in it


def test_the_list_is_in_chart_order_and_an_unknown_department_is_not_found(built, store):
    assert [d.id for d in store.listing()] == ["sales", "web"]
    built.apply(dept_op("$s", "Support"))
    assert [d.id for d in store.listing()] == ["sales", "web", "support"]
    with pytest.raises(NotFound):
        store.get("ghost")
    with pytest.raises(NotFound):
        store.get("menu")


def test_runs_are_the_tasks_with_a_run_folder_newest_first(built, store):
    add_task(built, 1, "web", "done", run="j2-20261104-100001-aaaa", created=1, started=100, ended=200)
    add_task(built, 2, "web", "running", run="j2-20261104-100002-aaaa", created=2, started=300, pid=4242)
    add_task(built, 3, "web", "queued", created=3)
    add_task(built, 4, "sales", "done", run="j2-20261104-100004-aaaa", created=4, started=1, ended=2)
    runs = store.runs("web")
    assert [(r.run_id, r.status, r.pid, r.dir) for r in runs] == [
        ("j2-20261104-100002-aaaa", "running", 4242, "departments/web/runs/j2-20261104-100002-aaaa"),
        ("j2-20261104-100001-aaaa", "done", None, "departments/web/runs/j2-20261104-100001-aaaa")]
    assert runs[1].started_at == "1970-01-01T00:01:40Z" and runs[1].ended_at == "1970-01-01T00:03:20Z" and runs[0].ended_at is None
    assert runs[0].task_id == "tsk_000000000002" and runs[0].dept_id == "web"
    with pytest.raises(NotFound):
        store.runs("ghost")
    assert store.runs("sales")[0].task_id == "tsk_000000000004"
    assert (runs[0].worked_s, runs[0].usd) == (None, None)          # nothing written, no call: no number


def test_a_run_says_how_long_it_was_at_work_and_what_it_cost_as_its_report_does(built, settings):
    """D896. The time it waited for the owner is no work; a run that goes on has been at work since its last line, unless it waits now."""
    T0 = 1_798_000_000
    line = lambda s, **row: json.dumps({"at": iso_z(T0 + s), **row})
    waits, goes = {"t": "node", "fn": "identity", "status": "waiting_on_you"}, {"t": "node", "fn": "identity", "status": "running"}

    def run(n: int, dept: str, status: str, *lines: str, summary: dict | None = None):
        name = f"j2-20261221-10000{n}-aaaa"
        add_task(built, n, dept, status, run=name, created=n, started=T0)
        home = folder(settings, dept) / "runs" / name
        home.mkdir(parents=True)
        (home / "events.jsonl").write_text("\n".join(lines) + "\n", encoding="utf-8")
        if summary is not None:
            (home / "summary.json").write_text(json.dumps({"run": name, **summary}), encoding="utf-8")

    run(1, "web", "done", line(0, t="run.started"), line(60, **waits), line(360, **goes), line(600, t="run.ended"), summary={"budget": {"usd": {"used": 4.1}}})
    run(2, "web", "running", line(0, t="run.started"), line(60, **waits), line(360, **goes), line(400, t="say"))
    run(3, "sales", "waiting_user", line(0, t="run.started"), line(50, **waits))
    built.sql("INSERT INTO usage_ledger(task_id, provider, purpose, at, seconds, usd) VALUES ('tsk_000000000001','claude','x',1,1,3.5),('tsk_000000000002','claude','x',1,1,0.8),('tsk_000000000002','stub','x',1,1,9.0)")
    store = DepartmentStore(built.db, settings.data_dir, FakeClock(T0 + 1000, step=0))
    (two, one), (three,) = store.runs("web"), store.runs("sales")
    assert (one.worked_s, one.usd) == (300, 4.1)                    # the engine set 0.60 aside for a call that was cut off
    assert (two.worked_s, two.usd) == (700, 0.8)                    # 1000 s, 300 of them waited
    assert (three.worked_s, three.usd) == (50, None)


def add_step(env, task: str, dept: str, ref: str, state: str):
    env.sql("INSERT INTO graph_nodes(id, kind, department_id, state, label, task_id, step_ref, body, sha256, ts) VALUES (?,'step',?,?,?,?,?,'{}','x',0)",
            f"{task}:{ref}", dept, state, ref, task, ref)


def test_the_standing_counts_the_runs_and_the_workflows_of_the_newest_one(built, store):
    old = add_task(built, 1, "web", "done", run="j2-20261104-100001-aaaa", created=1, started=100, ended=200)
    new = add_task(built, 2, "web", "running", run="j2-20261104-100002-aaaa", created=2, started=300)
    add_step(built, old, "web", "W-9", "filed")
    for ref, state in (("W-1", "filed"), ("W-2", "running"), ("W-3", "done_unchecked"), ("task", "filed"), ("team:Specialist", "filed")):
        add_step(built, new, "web", ref, state)
    sales, web = store.standing()
    assert (sales.id, sales.runs, sales.first_at, sales.last_at, sales.total, sales.project_id) == ("sales", 0, None, None, 0, None)
    assert (web.runs, web.first_at, web.last_at) == (2, "1970-01-01T00:01:40Z", "1970-01-01T00:05:00Z")
    assert (web.done, web.total) == (1, 3)


def test_the_standing_names_the_newest_project_of_several_teams(built, store):
    def project(n: int, title: str, *teams: str) -> None:
        built.sql("INSERT INTO projects(id, title, caps_json, created_at) VALUES (?,?,?,?)", f"prj_{n:012x}", title, json.dumps({"plan": [{"ref": t, "dept": t} for t in teams]}), n)
    project(1, "Earlier", "sales", "web")
    project(2, "Site", "web", "sales")
    project(3, "One team alone", "web")
    assert [(r.id, r.project_id, r.project_title) for r in store.standing()] == [("sales", "prj_000000000002", "Site"), ("web", "prj_000000000002", "Site")]
    assert [(r.id, r.project_id) for r in [*store.listing(), store.get("web")]] == [("sales", "prj_000000000002"), ("web", "prj_000000000002"), ("web", "prj_000000000002")]


def test_a_team_leaves_the_project_with_the_first_work_of_its_own(built, store):
    site, alone = "prj_000000000001", "prj_000000000002"
    built.sql("INSERT INTO projects(id, title, caps_json, created_at) VALUES (?,'Site',?,10)", site, json.dumps({"plan": [{"ref": t, "dept": t} for t in ("web", "sales")]}))
    built.sql("INSERT INTO projects(id, title, caps_json, created_at) VALUES (?,'Alone',?,30)", alone, json.dumps({"plan": [{"ref": "web", "dept": "web"}]}))

    def step(n: int, project: str, task: str) -> None:
        built.sql("INSERT INTO agent_nodes(id, project_id, task_id, role, runtime, created_at) VALUES (?,?,?,'worker','engine',?)", f"nd_{n}", project, task, n)

    def of() -> dict:
        return {r.id: r.project_id for r in store.standing()}
    assert of() == {"web": site, "sales": site}                             # planned, and nothing has a task yet
    add_task(built, 1, "web", "done", created=5)                            # its own work from before the project
    step(1, site, add_task(built, 2, "web", "crashed", created=11))
    step(2, site, add_task(built, 3, "sales", "blocked", created=11))    # a step that waits for the other team
    assert of() == {"web": site, "sales": site}
    again = add_task(built, 4, "web", "queued", created=20)                 # tried again: a new task, and the step points at it
    built.sql("UPDATE agent_nodes SET task_id=? WHERE id='nd_1'", again)
    assert of() == {"web": site, "sales": site}
    step(3, alone, add_task(built, 5, "web", "running", created=31))      # a project that it has for itself
    assert of() == {"web": None, "sales": site}
    add_task(built, 6, "sales", "queued", created=40)                       # work that you gave it by itself
    assert of() == {"web": None, "sales": None}


def test_a_team_stands_in_the_project_that_it_works_for_until_that_work_is_over(built, store):
    """A second project has the same teams. Its tasks are made with it, also while it waits for your yes: they move no team, and the row of the team speaks of the run that its page shows."""
    bakery, hotel, nodes = "prj_000000000001", "prj_000000000002", iter(range(1, 9))

    def project(prj: str, status: str, at: int, **tasks: str) -> None:
        built.sql("INSERT INTO projects(id, title, status, caps_json, created_at) VALUES (?,'Site',?,?,?)", prj, status, json.dumps({"plan": [{"ref": t, "dept": t} for t in tasks]}), at)
        for team, state in tasks.items():
            n = next(nodes)
            built.sql("INSERT INTO agent_nodes(id, project_id, task_id, role, runtime, created_at) VALUES (?,?,?,'worker','engine',?)", f"nd_{n}", prj, add_task(built, n, team, state, created=at), at)

    def of() -> dict:
        assert {r.id: r.project_id for r in store.standing()} == {r.id: r.project_id for r in store.listing()}
        return {r.id: (r.project_id, r.last_status) for r in store.listing()}
    project(hotel, "awaiting_approval", 5, web="queued", sales="blocked")
    assert of() == {"web": (hotel, "queued"), "sales": (hotel, "blocked")}              # it has nothing else
    built.sql("DELETE FROM agent_nodes")
    built.sql("DELETE FROM tasks")
    built.sql("DELETE FROM projects")
    project(bakery, "running", 10, web="waiting_user", sales="blocked")
    project(hotel, "awaiting_approval", 30, web="queued", sales="blocked")
    assert of() == {"web": (bakery, "waiting_user"), "sales": (bakery, "blocked")}
    built.sql("UPDATE tasks SET status = 'done' WHERE dept_id = 'web' AND created_at = 10")
    assert of() == {"web": (bakery, "done"), "sales": (bakery, "blocked")}
    built.sql("UPDATE projects SET status = 'running' WHERE id = ?", hotel)                 # you said yes
    assert of() == {"web": (hotel, "queued"), "sales": (bakery, "blocked")}               # the other team has still to do its part of the first one
    built.sql("UPDATE tasks SET status = 'done' WHERE created_at = 10")
    assert of() == {"web": (hotel, "queued"), "sales": (hotel, "blocked")}


# ---- I4 ------------------------------------------------------------------------------------------------------------------------

def test_a_healthy_chart_has_no_department_problems(store):
    assert store.problems() == []


def test_a_missing_home_folder_a_missing_function_node_and_a_missing_row_are_reported(built, store, settings):
    import shutil
    shutil.rmtree(folder(settings, "web"))
    built.sql("PRAGMA foreign_keys = OFF")
    built.sql("DELETE FROM graph_nodes WHERE id = 'sales.audit'")
    built.sql("DELETE FROM departments WHERE id = 'sales'")
    built.sql("PRAGMA foreign_keys = ON")
    assert store.problems() == ["sales: no departments row", "web: the home folder departments/web does not exist"]
    built.sql("INSERT INTO departments(id, home_dir, body, sha256, ts) SELECT 'sales', 'departments/sales', body, sha256, ts FROM departments WHERE id = 'web'")
    assert store.problems() == ["sales: no function node audit", "web: the home folder departments/web does not exist"]


# ---- department.json -------------------------------------------------------------------------------------------------------------

def test_a_new_department_gets_its_mirror_after_the_commit(built, settings):
    body = json.loads((folder(settings, "web") / MIRROR_NAME).read_text())
    assert body["id"] == "web" and body["name"] == "Web" and body["home_dir"] == "departments/web" and body["created"].endswith("Z")
    assert oct((folder(settings, "web") / "runs").stat().st_mode & 0o777) == "0o700"


def test_the_mirror_follows_a_rename_and_never_blocks_a_failed_write(built, store, settings):
    built.apply(rename_op("web", name="Web Studio", purpose="Sites"))
    body = json.loads((folder(settings, "web") / MIRROR_NAME).read_text())
    assert (body["name"], body["purpose"]) == ("Web Studio", "Sites")
    assert store.write_mirror("ghost") is False
    (folder(settings, "web") / MIRROR_NAME).unlink()
    (folder(settings, "web") / MIRROR_NAME).mkdir()                            # a directory where the file goes: the write fails
    assert store.write_mirror("web") is False


# ---- the orphan sweep -----------------------------------------------------------------------------------------------------------

def test_sweep_removes_empty_orphan_folders_and_only_those(built, store, settings):
    base = settings.data_dir / "departments"
    (base / "ghost" / "runs").mkdir(parents=True)
    (base / "empty").mkdir()
    (base / "with-file").mkdir()
    (base / "with-file" / "notes.txt").write_text("x")
    (base / "Not_A_Dept").mkdir()
    (base / "stray.txt").write_text("x")
    assert store.sweep() == 2
    assert not (base / "ghost").exists() and not (base / "empty").exists()
    assert (base / "with-file").is_dir() and (base / "Not_A_Dept").is_dir() and (base / "stray.txt").is_file()
    assert (base / "web" / "runs").is_dir() and (base / "sales").is_dir()                  # known departments are never touched
    assert store.sweep() == 0


@pytest.mark.parametrize("entry", ENGINE_OWNED)
def test_sweep_keeps_a_folder_that_holds_an_engine_owned_entry(built, store, settings, entry):
    held = settings.data_dir / "departments" / "kept"
    held.mkdir(parents=True)
    if entry == "memory":
        (held / entry).mkdir()
    else:
        (held / entry).write_text("{}")
    assert store.sweep() == 0 and held.is_dir()


def test_sweep_keeps_a_symlink_and_survives_a_missing_departments_folder(built, store, settings, tmp_path):
    base = settings.data_dir / "departments"
    (base / "linked").symlink_to(tmp_path)
    assert store.sweep() == 0 and (base / "linked").is_symlink()
    assert DepartmentStore(built.db, tmp_path / "nowhere").sweep() == 0
