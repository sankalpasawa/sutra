"""The header menu's "Download all files" and "Copy folder path": `GET /api/teams/{dept}/archive` and `GET /api/teams/{dept}/folder` (HEAD-EXTRAS).

The zip holds only what the run's Files tab lists, each file read with the guard `GET /api/artifact` uses (a name from the list, no `..`, no link out of the run folder,
at most 2 MB), at most 20 MB in all, names relative. A read: no token; no model call."""
import io
import json
import os
import zipfile
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from orchestrator.test_chart_store import Env

from sutra_app.connectors.workdir import WorkFolder
from sutra_app.orchestrator import team_archive
from sutra_app.orchestrator.api import teams as teams_api
from sutra_app.orchestrator.api.deps import install_error_handlers, redacted_response_class
from sutra_app.orchestrator.redact import Redactor
from sutra_app.orchestrator.services import Services
from sutra_app.orchestrator.team_admin import TeamAdmin

RUN = "j2-20261101-100000-aaaa"
SECRET = "sk-ant-api03-" + "A" * 40


@pytest.fixture
def built(db, settings, clock, events):
    return Env(db, settings, clock, events).build()


@pytest.fixture
def run_dir(settings):
    found = settings.data_dir / "departments" / "web" / "runs" / RUN
    found.mkdir(parents=True)
    return found


@pytest.fixture
def client(built, settings, clock, run_dir, tmp_path):
    app = FastAPI()
    redact = Redactor(None, environ={}, extra=[SECRET])
    services = Services(settings=settings, version="test", db=built.db, redact=redact)
    services.chart, services.departments = built.chart, built.chart.departments
    services.department = built.chart.departments.row
    ref = SimpleNamespace(run_id=RUN, task_id="tsk_0123456789ab", dept_id="web", dir=f"departments/web/runs/{RUN}", status="done", pid=None)
    services.resolve_run = lambda run_id, dept_id: ref if dept_id == "web" and run_id in (None, RUN) else None
    services.team_admin = TeamAdmin(built.db, built.chart, built.chart.departments, settings.data_dir, clock, folders=WorkFolder(settings.data_dir), documents=tmp_path / "Documents")
    app.state.services = services
    install_error_handlers(app, redacted_response_class(redact))
    app.include_router(teams_api.build_router())
    return TestClient(app, base_url="http://127.0.0.1:8780", raise_server_exceptions=False)


def names_of(response):
    assert response.status_code == 200, response.text
    return sorted(zipfile.ZipFile(io.BytesIO(response.content)).namelist())


def test_the_zip_holds_the_files_the_files_tab_lists_with_relative_names_and_needs_no_token(client, run_dir):
    (run_dir / "report.md").write_text("# The report\n", encoding="utf-8")
    (run_dir / "goal.json").write_text("{}\n", encoding="utf-8")
    (run_dir / "site").mkdir()
    (run_dir / "site" / "index.html").write_text("<p>hi</p>", encoding="utf-8")
    (run_dir / "run.stderr.log").write_text("not a listed file", encoding="utf-8")        # plumbing the list does not name
    response = client.get("/api/teams/web/archive")
    assert names_of(response) == ["goal.json", "report.md", "site/index.html"]
    assert response.headers["content-type"] == "application/zip"
    assert response.headers["content-disposition"] == 'attachment; filename="web-files.zip"'
    assert zipfile.ZipFile(io.BytesIO(response.content)).read("report.md") == b"# The report\n"
    assert all(not os.path.isabs(n) and ".." not in n.split("/") for n in names_of(response))


def test_an_old_runs_file_list_leaves_out_the_same_plumbing_the_host_keeps_to_itself():
    """D841: a run saved before D840 (its site/index.html) lists its files; what the host writes into every run folder is not one of them."""
    from sutra_app.engine import j2_artifacts
    from sutra_app.orchestrator import tasks
    assert j2_artifacts.RUN_PLUMBING == tasks.RUN_FOLDER_INTERNALS


def test_a_saved_run_is_the_one_named_in_the_query_and_an_unknown_run_is_not_found(client, run_dir):
    (run_dir / "report.md").write_text("x", encoding="utf-8")
    assert names_of(client.get(f"/api/teams/web/archive?run={RUN}")) == ["report.md"]
    assert client.get("/api/teams/web/archive?run=j2-20261101-100000-bbbb").status_code == 404
    assert client.get("/api/teams/web/archive?run=../../etc").status_code == 422


def test_a_team_with_no_files_or_no_such_team_is_not_found(client, run_dir):
    (run_dir / "run.stderr.log").write_text("only plumbing", encoding="utf-8")
    assert client.get("/api/teams/web/archive").status_code == 404
    assert client.get("/api/teams/nowhere/archive").status_code == 404
    assert client.get("/api/teams/..%2F..%2Fx/archive").status_code in (404, 422)


def test_a_link_inside_the_run_folder_that_points_outside_it_is_never_followed(client, run_dir, tmp_path):
    outside = tmp_path / "outside.md"
    outside.write_text("private", encoding="utf-8")
    (run_dir / "report.md").write_text("mine", encoding="utf-8")
    os.symlink(outside, run_dir / "goal.json")
    response = client.get("/api/teams/web/archive")
    assert names_of(response) == ["report.md"]
    assert b"private" not in response.content


def test_a_file_over_two_megabytes_is_left_out(client, run_dir):
    (run_dir / "report.md").write_text("small", encoding="utf-8")
    (run_dir / "goal.json").write_bytes(b"x" * (team_archive.MAX_FILE + 1))
    assert names_of(client.get("/api/teams/web/archive")) == ["report.md"]


def test_a_file_that_grew_past_the_cap_after_the_guard_looked_is_left_out_whole(run_dir, monkeypatch):
    (run_dir / "report.md").write_bytes(b"x" * (team_archive.MAX_FILE + 10))
    monkeypatch.setattr(team_archive, "served_inside", lambda folder, name: os.path.join(folder, name))        # the guard saw a small file; it grew before the read
    made = team_archive.archive_of(str(run_dir), lambda s: s)
    assert made.names == ()


def test_files_past_the_total_cap_are_left_out_and_counted(run_dir, monkeypatch):
    (run_dir / "report.md").write_text("a" * 600, encoding="utf-8")
    (run_dir / "goal.json").write_text("b" * 600, encoding="utf-8")
    monkeypatch.setattr(team_archive, "MAX_TOTAL", 1000)
    made = team_archive.archive_of(str(run_dir), lambda s: s)
    assert len(made.names) == 1 and made.skipped == 1


def test_text_is_scrubbed_like_every_other_read_of_a_run_file(client, run_dir):
    (run_dir / "report.md").write_text(f"key {SECRET}", encoding="utf-8")
    response = client.get("/api/teams/web/archive")
    assert SECRET.encode() not in zipfile.ZipFile(io.BytesIO(response.content)).read("report.md")


def test_the_folder_route_says_the_team_folder_with_a_tilde_and_empty_when_there_is_none(client, built, settings, tmp_path, monkeypatch):
    assert client.get("/api/teams/web/folder").json() == {"path": ""}
    home = tmp_path / "home"
    (home / "Documents" / "Pulse").mkdir(parents=True)
    store = built.chart.departments  # noqa: F841  (the folder store is the admin's)
    client.app.state.services.team_admin.folders.for_team("web").path.parent.mkdir(parents=True, exist_ok=True)
    client.app.state.services.team_admin.folders.for_team("web").path.write_text(f'{{"version": 1, "path": "{home / "Documents" / "Pulse"}", "access": "edit"}}', encoding="utf-8")
    monkeypatch.setattr(os.path, "expanduser", lambda p: str(home) if p == "~" else p)
    monkeypatch.setattr(WorkFolder, "problem", lambda self, stored=None: None)
    assert client.get("/api/teams/web/folder").json() == {"path": "~/Documents/Pulse"}
    assert client.get("/api/teams/nowhere/folder").status_code == 404


def test_the_folders_route_lists_the_projects_with_a_folder_and_what_the_team_may_do(client, tmp_path):
    assert client.get("/api/teams/folders").json() == []
    store = client.app.state.services.team_admin.folders.for_team("web")
    store.path.parent.mkdir(parents=True, exist_ok=True)
    gone = str(tmp_path / "gone")
    store.path.write_text(json.dumps({"version": 1, "path": gone, "access": "read"}), encoding="utf-8")
    rows = client.get("/api/teams/folders").json()
    assert [(r["team_id"], r["access"], r["usable"]) for r in rows] == [("web", "read", False)]
    assert rows[0]["path"].endswith("gone") and rows[0]["name"]


@pytest.mark.parametrize("path, home, want", [
    ("/Users/x/Documents/Pulse", "/Users/x", "~/Documents/Pulse"),
    ("/Users/x", "/Users/x", "~"),
    ("/Users/xylo/Documents", "/Users/x", "/Users/xylo/Documents"),        # a sibling whose name starts like the home folder is not under it
    ("/srv/work", "/Users/x", "/srv/work"),
    ("", "/Users/x", ""),
])
def test_tilde(path, home, want):
    assert team_archive.tilde(path, home) == want


# ---- D570: where a file is on this computer (the desktop app's "Open in default app")

def test_the_file_path_route_gives_the_real_full_path_of_a_listed_file_and_needs_no_token(client, run_dir):
    (run_dir / "report.md").write_text("# The report\n", encoding="utf-8")
    (run_dir / "site").mkdir()
    (run_dir / "site" / "index.html").write_text("<p>hi</p>", encoding="utf-8")
    flat = client.get("/api/teams/web/file-path?name=report.md")
    nested = client.get("/api/teams/web/file-path", params={"name": "site/index.html"})
    assert flat.status_code == nested.status_code == 200
    assert flat.json() == {"path": os.path.realpath(run_dir / "report.md")}
    assert nested.json() == {"path": os.path.realpath(run_dir / "site" / "index.html")}
    assert os.path.isabs(flat.json()["path"]) and os.path.isfile(nested.json()["path"])


def test_the_file_path_route_follows_the_saved_run_named_in_the_query(client, run_dir):
    (run_dir / "report.md").write_text("x", encoding="utf-8")
    assert client.get(f"/api/teams/web/file-path?name=report.md&run={RUN}").json() == {"path": os.path.realpath(run_dir / "report.md")}
    assert client.get("/api/teams/web/file-path?name=report.md&run=j2-20261101-100000-bbbb").status_code == 404
    assert client.get("/api/teams/web/file-path?name=report.md&run=../../etc").status_code == 422


def test_the_file_path_route_names_only_files_the_artifact_route_would_serve(client, run_dir, tmp_path):
    (run_dir / "report.md").write_text("mine", encoding="utf-8")
    (run_dir / "scratch.bin").write_bytes(b"\x00\x01")                                       # a file of the run folder: the run's records list it, so the artifact route serves it
    assert client.get("/api/teams/web/file-path?name=scratch.bin").json() == {"path": os.path.realpath(run_dir / "scratch.bin")}
    (tmp_path / "outside.md").write_text("private", encoding="utf-8")
    os.symlink(tmp_path / "outside.md", run_dir / "goal.json")
    (run_dir / "workflows.json").write_bytes(b"x" * (team_archive.MAX_FILE + 1))
    for name in ("nothing.md", "../outside.md", "site/../../outside.md", str(tmp_path / "outside.md"), "goal.json", "workflows.json", "site"):
        response = client.get("/api/teams/web/file-path", params={"name": name})
        assert response.status_code == 404, name
        assert "private" not in response.text and str(tmp_path) not in response.text
    assert client.get("/api/teams/web/file-path").status_code == 422
    assert client.get("/api/teams/web/file-path?name=").status_code == 422


def test_the_file_path_route_for_a_team_that_is_not_there_is_not_found(client, run_dir):
    (run_dir / "report.md").write_text("x", encoding="utf-8")
    nowhere = client.get("/api/teams/nowhere/file-path?name=report.md")
    assert nowhere.status_code == 404 and nowhere.json()["error"]["message"] == "that project was not found"
    missing = client.get("/api/teams/web/file-path?name=gone.md")
    assert missing.status_code == 404 and missing.json()["error"]["message"] == "a file of that project was not found"
    assert client.get("/api/teams/..%2F..%2Fx/file-path?name=report.md").status_code in (404, 422)
    assert team_archive.real_path_of(None, "report.md") is None


def test_the_file_path_route_answers_with_the_real_place_of_a_link_that_stays_inside_the_run_folder(client, run_dir):
    (run_dir / "report.md").write_text("mine", encoding="utf-8")
    os.symlink(run_dir / "report.md", run_dir / "goal.json")
    answer = client.get("/api/teams/web/file-path?name=goal.json").json()["path"]
    assert answer == os.path.realpath(run_dir / "report.md") != str(run_dir / "goal.json")
