"""Open file and Show in folder for a file of a run's artifact (`engine/api/artifact_files.py`, D500). Every run and file here is made up."""
import json
import os
import subprocess

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine import j2_artifacts, runout, views
from sutra_app.engine.api import artifact_files, mount, run_output

FILES = {"goal.json": "{}", "prog/notes.md": "# Made-up notes\n", "prog/tool.py": "print('made up')\n", "prog/go.command": "echo made-up\n"}


@pytest.fixture
def api(fake_services, tmp_path, monkeypatch):
    """(services, client, launched, run ref, run folder). Nothing is ever really opened: `launched` collects the commands."""
    svc = fake_services
    svc.add_department("web")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    launched = []
    monkeypatch.setattr(run_output, "launch", launched.append)
    monkeypatch.setattr(runout.sys, "platform", "darwin")
    ref = svc.add_run("web", files=FILES)
    return svc, TestClient(app, raise_server_exceptions=False), launched, ref, svc.data_dir / ref.dir


def post(client, svc, action, **body):
    return client.post(f"/api/artifact/{action}?dept=web", json=body, headers={"X-Sutra-Token": svc.token})


def test_both_routes_need_the_token(api):
    svc, client, launched, ref, _ = api
    for path, _action in artifact_files.POSTS:
        assert client.post(path + "?dept=web", json={"name": "prog/notes.md", "run": ref.run_id}).status_code == 401
    assert launched == []


def test_a_file_of_the_run_is_opened_and_shown_by_its_real_path_and_nothing_in_the_request_is_a_path(api):
    svc, client, launched, ref, folder = api
    real = os.path.join(os.path.realpath(folder), "prog", "notes.md")
    got = post(client, svc, "open", name="prog/notes.md", run=ref.run_id, path="/etc/hosts", folder="/", file="/etc/hosts")
    assert (got.status_code, got.json()) == (200, {"ok": True}) and launched == [["open", real]], "a path in the request is ignored"
    got = post(client, svc, "folder", name="prog/notes.md", run=ref.run_id)
    assert got.json() == {"ok": True} and launched[-1] == ["open", "-R", real]


@pytest.mark.parametrize("action", ["open", "folder"])
def test_a_path_outside_the_run_folder_is_refused(api, tmp_path, action):
    """The name only picks a file out of the run's own list: a path that leaves the run folder, an absolute path, a file beside the run folder
    and a name the run does not list open nothing."""
    svc, client, launched, ref, folder = api
    outside = tmp_path / "outside.md"
    outside.write_text("made-up text that is not the run's", encoding="utf-8")
    (folder.parent / "neighbour.md").write_text("made-up, beside the run folder", encoding="utf-8")
    for bad in ("../neighbour.md", "prog/../../neighbour.md", str(outside), "/etc/hosts", "..", ".", "prog", "prog/", "nothing.md", "", "..\\neighbour.md",
                "%2e%2e/neighbour.md", 7, None, ["prog/notes.md"]):
        got = post(client, svc, action, name=bad, run=ref.run_id)
        assert (got.status_code, got.json()) == (409, {"ok": False, "error": artifact_files.NOT_A_FILE}), bad
    assert post(client, svc, action, run=ref.run_id).status_code == 409, "no name at all"
    assert launched == []


@pytest.mark.parametrize("action", ["open", "folder"])
def test_a_link_inside_the_run_folder_that_points_outside_it_is_refused(api, tmp_path, action):
    """The check is `views.served_inside`: no part of the path below the run folder may be a link (D612, P143: a process a builder's shell left running can plant one at any moment, also one
    that stays inside the run folder and points at a private file of the run), and what is opened is the file's real path. J2's own list used to name the link as a file of the run; now it does not."""
    svc, client, launched, ref, folder = api
    outside = tmp_path / "outside.md"
    outside.write_text("made-up text that is not the run's", encoding="utf-8")
    (folder / "prog" / "link.md").symlink_to(outside)
    out_dir = tmp_path / "elsewhere"
    out_dir.mkdir()
    (out_dir / "deep.md").write_text("made-up, in a folder outside the run", encoding="utf-8")
    (folder / "linked").symlink_to(out_dir, target_is_directory=True)             # a linked folder: its files are outside too
    assert j2_artifacts.served(str(folder), "prog/link.md") is None, "J2's list no longer serves a link, whatever it points to"
    assert views.served_inside(str(folder), "prog/link.md") is None and views.served_inside(str(folder), "linked/deep.md") is None
    for name in ("prog/link.md", "linked/deep.md"):
        got = post(client, svc, action, name=name, run=ref.run_id)
        assert (got.status_code, got.json()) == (409, {"ok": False, "error": artifact_files.NOT_A_FILE}), name
    inside = folder / "prog" / "inner.md"
    inside.symlink_to(folder / "prog" / "notes.md")                               # a link that stays inside the run folder is refused too: it can be swapped for another at any moment, the plain file is what is opened
    assert post(client, svc, action, name="prog/inner.md", run=ref.run_id).json() == {"ok": False, "error": artifact_files.NOT_A_FILE}
    assert launched == []
    assert post(client, svc, action, name="prog/notes.md", run=ref.run_id).json() == {"ok": True}
    real = os.path.join(os.path.realpath(folder), "prog", "notes.md")
    assert launched == [["open", real] if action == "open" else ["open", "-R", real]], "and it is the real file that is handed over"


@pytest.mark.parametrize("action", ["open", "folder"])
def test_a_name_that_becomes_a_link_after_the_check_is_refused_right_before_the_command(api, monkeypatch, tmp_path, action):
    """Round 6: `served_inside` and the launch were two resolutions of one name. The file is checked once more, with no link in any part of its path, where the command is made: a link that took the
    name after the first check (a process a builder's shell left running can) is not handed to the computer's program, whether it leaves the run folder or stays in it."""
    svc, client, launched, ref, folder = api
    outside = tmp_path / "outside.md"
    outside.write_text("made-up text that is not the run's", encoding="utf-8")
    for target in (outside, folder / "prog" / "notes.md"):
        link = folder / "prog" / "swapped.md"
        link.unlink() if link.is_symlink() else None
        link.symlink_to(target)
        monkeypatch.setattr(views, "served_inside", lambda d, name, link=link: str(link))      # the check had passed, the name was a plain file then
        got = post(client, svc, action, name="prog/swapped.md", run=ref.run_id)
        assert (got.status_code, got.json()) == (409, {"ok": False, "error": "The file is not there any more."}), target
    assert launched == []


def test_open_keeps_the_allow_list_and_show_in_folder_still_works(api):
    svc, client, launched, ref, folder = api
    real = os.path.realpath(folder)
    got = post(client, svc, "open", name="prog/go.command", run=ref.run_id)
    assert got.status_code == 409 and got.json() == {"ok": False, "error": "This kind of file is not opened from here. Use Show in folder."}
    os.chmod(folder / "prog" / "notes.md", 0o755)
    got = post(client, svc, "open", name="prog/notes.md", run=ref.run_id)
    assert got.status_code == 409 and "can be run as a program" in got.json()["error"]
    assert launched == []
    assert post(client, svc, "folder", name="prog/go.command", run=ref.run_id).json() == {"ok": True}
    assert launched == [["open", "-R", os.path.join(real, "prog", "go.command")]]


def test_only_a_run_of_the_asking_team_and_only_on_a_mac(api, monkeypatch):
    svc, client, launched, ref, _ = api
    svc.add_department("sales")
    head = {"X-Sutra-Token": svc.token}
    got = client.post("/api/artifact/open?dept=sales", json={"name": "prog/notes.md", "run": ref.run_id}, headers=head)
    assert got.status_code == 404, "another team's run"
    assert post(client, svc, "open", name="prog/notes.md", run="j2-20260101-000000-0000").status_code == 404, "no such run"
    assert client.post("/api/artifact/open", json={"name": "prog/notes.md"}, headers=head).status_code == 400, "no team named"
    assert client.post("/api/artifact/open?dept=web", content=b"[1]", headers=head).status_code == 400
    monkeypatch.setattr(runout.sys, "platform", "linux")
    got = post(client, svc, "open", name="prog/notes.md", run=ref.run_id)
    assert got.status_code == 409 and got.json()["error"] == "This button works on a Mac only, for now."
    assert launched == []


def test_a_command_that_fails_is_a_plain_refusal(api, monkeypatch):
    svc, client, _, ref, _ = api

    def fail(argv):
        raise subprocess.CalledProcessError(1, argv)
    monkeypatch.setattr(run_output, "launch", fail)
    got = post(client, svc, "open", name="prog/notes.md", run=ref.run_id)
    assert got.status_code == 409 and got.json() == {"ok": False, "error": "The computer could not open it."}


def test_the_shared_helper_is_the_one_a_real_runs_result_uses(tmp_path):
    note = tmp_path / "a.md"
    note.write_text("made up", encoding="utf-8")
    assert runout.file_command(str(note), "open", "darwin") == ["open", str(note)]
    assert runout.file_command(str(note), "folder", "darwin") == ["open", "-R", str(note)]
    for path, action, said in ((str(tmp_path), "open", "not a folder"), (str(tmp_path / "gone.md"), "folder", "not there any more"),
                               ("a.md", "open", "not there any more"), (str(note), "delete", "Not a known action")):
        with pytest.raises(runout.Refused, match=said):
            runout.file_command(path, action, "darwin")


# ---- the program view's base folder (review of #251) ---------------------------------------------------------------------------
def test_the_program_view_gets_the_teams_working_folder_read_as_the_engine_host_reads_it(api, tmp_path, monkeypatch):
    from sutra_app.connectors.workdir import WorkFolder
    svc, client, _, ref, _ = api
    asked = []

    def spy(ctx, q, project=None):
        asked.append(project)
        return views.Reply(200, json.dumps({"project": project}), "application/json")
    monkeypatch.setattr(views, "program_view", spy)
    url = f"/api/artifact/program?dept=web&run={ref.run_id}&type=made-up-kind"
    assert artifact_files.team_folder(svc, "web") is None and client.get(url).status_code == 200 and asked == [None], "no working folder is set"
    everyone, own = tmp_path / "made-up-shared-work", tmp_path / "made-up-team-work"
    everyone.mkdir()
    own.mkdir()
    WorkFolder(svc.data_dir).set(str(everyone))
    assert artifact_files.team_folder(svc, "web") == os.path.realpath(everyone), "the app-wide folder, when the team has none of its own"
    WorkFolder(svc.data_dir).for_team("web").set(str(own))
    assert artifact_files.team_folder(svc, "web") == os.path.realpath(own), "the team's own folder wins"
    svc.add_department("sales")
    assert artifact_files.team_folder(svc, "sales") == os.path.realpath(everyone)
    client.get(url)
    assert asked[-1] == os.path.realpath(own) and str(svc.data_dir) not in str(asked[-1]), "never the app's data folder"
    own.rmdir()                                                    # the team's folder is gone: it is not used, and the app-wide one does not stand in for it
    assert artifact_files.team_folder(svc, "web") is None
    monkeypatch.setattr(artifact_files, "WorkFolder", lambda data: (_ for _ in ()).throw(OSError("made-up")))
    assert artifact_files.team_folder(svc, "web") is None, "a store that cannot be read is no folder, not a failed page"
