"""The central library's two routes (`engine/api/shared_library.py`, D501). The shared repository is a made-up bare git repository in a temp
folder: no network. Every name here is made up."""
import json
import os
import threading

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine import shared_library
from sutra_app.engine.api import mount
from sutra_app.engine.api import shared_library as routes

from test_shared_library import GIT, Shared

pytestmark = pytest.mark.skipif(GIT is None, reason="git is not installed")


@pytest.fixture
def api(fake_services, tmp_path, monkeypatch):
    monkeypatch.delenv(shared_library.ENV_NAME, raising=False)
    svc = fake_services
    svc.add_department("web")
    shared = Shared(tmp_path)
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)                                    # no shared library is set yet: nothing is pulled at mount
    return svc, TestClient(app, raise_server_exceptions=False), shared


def connect(svc, shared):
    (svc.data_dir / shared_library.SETTINGS_FILE).write_text(json.dumps({"repo": shared.address}), encoding="utf-8")


def test_with_no_shared_library_set_the_status_says_not_connected_and_sync_pulls_nothing(api):
    svc, client, shared = api
    got = client.get("/api/shared-library?dept=web")
    assert got.status_code == 200 and got.headers["cache-control"] == "no-store"
    assert got.json() == {"schema": "shared-library-status/1", "connected": False, "repo": "", "last_synced": None, "last_ok": None, "commit": None,
                          "error": "", "items": [], "counts": {"taken": 0, "shared": 0, "refused": 0}}
    done = client.post("/api/shared-library/sync?dept=web", headers={"X-Sutra-Token": svc.token})
    assert done.status_code == 200 and done.json()["connected"] is False and not (svc.data_dir / "library-shared").exists()


def test_sync_needs_the_token_and_both_routes_need_a_team(api):
    svc, client, shared = api
    connect(svc, shared)
    assert client.post("/api/shared-library/sync?dept=web").status_code == 401
    assert client.get("/api/shared-library").status_code == 400 and client.get("/api/shared-library?dept=nope").status_code == 404
    assert client.post("/api/shared-library/sync", headers={"X-Sutra-Token": svc.token}).status_code == 400
    assert not (svc.data_dir / "library-shared").exists(), "nothing was pulled"


def test_sync_pulls_checks_and_answers_the_status_and_writes_nothing_in_the_library(api, monkeypatch):
    svc, client, shared = api
    monkeypatch.setenv("J2_LIBRARY_DIR", str(svc.data_dir / "elsewhere"))            # this process's own setting is not touched
    shared.item("program", ["made-up-digest"], 1, {"files/tool.py": "print('made up')\n"}, name="Made-up digest")
    commit = shared.push()
    connect(svc, shared)
    assert client.get("/api/shared-library?dept=web").json()["items"] == [], "a read never pulls"
    got = client.post("/api/shared-library/sync?dept=web", headers={"X-Sutra-Token": svc.token}).json()
    assert got["connected"] is True and got["commit"] == commit and got["error"] == "" and got["counts"] == {"taken": 0, "shared": 1, "refused": 0}
    assert [(r["kind"], r["name"], r["state"], r["author"]) for r in got["items"]] == [("program", "Made-up digest", "shared", "made-up-maker")]
    assert client.get("/api/shared-library?dept=web").json() == got
    # D785 (F1): nothing is taken into the library any more (the template kinds went), so neither library folder gains anything
    assert not (svc.data_dir / "library" / "index.json").exists() and routes.library_of(svc) == str(svc.data_dir / "library")
    assert not (svc.data_dir / "elsewhere").exists()
    assert os.environ["J2_LIBRARY_DIR"] == str(svc.data_dir / "elsewhere")


def test_an_unreachable_shared_library_is_a_status_in_plain_words_never_an_error(api):
    svc, client, shared = api
    (svc.data_dir / shared_library.SETTINGS_FILE).write_text(json.dumps({"repo": str(svc.data_dir / "no-such.git")}), encoding="utf-8")
    got = client.post("/api/shared-library/sync?dept=web", headers={"X-Sutra-Token": svc.token})
    assert got.status_code == 200 and got.json()["error"] == "There is no shared library at that address." and got.json()["items"] == []
    assert got.json()["last_ok"] is None and got.json()["last_synced"] is not None


def test_the_app_pulls_once_at_start_in_the_background_only_when_a_shared_library_is_set(fake_services, tmp_path, monkeypatch):
    monkeypatch.delenv(shared_library.ENV_NAME, raising=False)
    svc = fake_services
    started = []
    monkeypatch.setattr(shared_library, "sync_soon", lambda data, library: started.append((data, library)))
    mount(FastAPI(), svc)
    assert started == [(str(svc.data_dir), str(svc.data_dir / "library"))], "mount hands the pull to the background helper"
    monkeypatch.undo()
    monkeypatch.delenv(shared_library.ENV_NAME, raising=False)
    assert shared_library.sync_soon(str(svc.data_dir), str(svc.data_dir / "library")) is None, "no shared library set: no thread"
    shared = Shared(tmp_path)
    shared.push()
    connect(svc, shared)
    worker = shared_library.sync_soon(str(svc.data_dir), str(svc.data_dir / "library"))
    assert isinstance(worker, threading.Thread) and worker.daemon
    worker.join(timeout=60)
    assert shared_library.status(str(svc.data_dir))["last_ok"] is not None


# ---- sharing -------------------------------------------------------------------------------------------------------------------
@pytest.fixture
def sharing(api, monkeypatch):
    """The routes with a made-up login and a stand-in for the pull request: `gh` is never run."""
    from sutra_app.engine import shared_share
    svc, client, shared = api
    shared.push()
    connect(svc, shared)
    opened = []
    monkeypatch.setattr(shared_share, "login", lambda: "made-up-sharer")
    monkeypatch.setattr(shared_share, "known_names", lambda: [])
    monkeypatch.setattr(shared_share, "open_pr", lambda address, branch, title, body: opened.append(branch) or "https://github.com/made-up/library/pull/7")
    monkeypatch.setenv("J2_LIBRARY_DIR", str(svc.data_dir / "library"))
    return svc, client, shared, opened


@pytest.fixture
def program(sharing, monkeypatch):
    """A made-up finished run of team web that built a program (D785, F1: the one kind of item left): its code and its test."""
    from sutra_app.engine import shared_share, views
    from sutra_app.engine.api.ctx import build_ctx
    svc = sharing[0]
    run = os.path.join(build_ctx(svc, "web").runs_dir, "j2-20260101-000000-0000")
    os.makedirs(os.path.join(run, "made_up_digest"))
    for rel, text in (("tool.py", "print('made up')\n"), ("test_tool.py", "assert True\n")):
        with open(os.path.join(run, "made_up_digest", rel), "w", encoding="utf-8") as fh:
            fh.write(text)
    listing = {"folder": "made_up_digest", "files": [{"path": "test_tool.py"}, {"path": "tool.py"}]}
    monkeypatch.setattr(shared_share.run_shelf, "run_artifacts", lambda d: [{"type": "made-up-kind", "listing": listing}] if os.path.abspath(d) == run else [])
    monkeypatch.setattr(views.j2_artifacts, "served", lambda d, name: os.path.join(d, name) if os.path.isfile(os.path.join(d, name)) else None)
    monkeypatch.setattr(views, "run_forms", lambda d: {"made-up-kind": "made-up-program-form"} if os.path.abspath(d) == run else {})
    monkeypatch.setattr(views, "is_program_form", lambda form: form == "made-up-program-form")
    return (*sharing, run)


def test_share_check_shows_what_would_be_sent_and_share_opens_the_pull_request(program):
    svc, client, shared, opened, run = program
    ref = {"kind": "program", "run": "j2-20260101-000000-0000", "type": "made-up-kind"}
    head = {"X-Sutra-Token": svc.token}
    for path in ("/api/shared-library/share/check", "/api/shared-library/share"):
        assert client.post(path + "?dept=web", json=ref).status_code == 401, "both need the token"
        assert client.post(path, json=ref, headers=head).status_code == 400 and client.post(path + "?dept=web", content=b"[1]", headers=head).status_code == 400
    seen = client.post("/api/shared-library/share/check?dept=web", json={**ref, "path": "/etc/hosts", "folder": "/"}, headers=head).json()
    assert seen["ok"] is True and seen["name"] == "made_up_digest" and seen["version"] == 1 and [f["path"] for f in seen["files"]] == ["files/test_tool.py", "files/tool.py"]
    assert opened == [] and "folder" not in seen and "path" not in seen
    stale = client.post("/api/shared-library/share?dept=web", json={**ref, "digest": "0" * 64}, headers=head).json()
    assert stale["ok"] is False and stale["branch"] is None and "changed since you looked" in stale["refusal"]
    done = client.post("/api/shared-library/share?dept=web", json={**ref, "digest": seen["digest"]}, headers=head).json()
    assert done["ok"] is True and done["branch"] == "share/program-made-up-digest-v1" and done["pr"] == "https://github.com/made-up/library/pull/7"
    assert opened == ["share/program-made-up-digest-v1"]


def test_a_share_the_cleaning_check_refuses_is_an_answer_with_findings_and_the_apps_own_secret_values_count(program):
    svc, client, shared, opened, run = program
    svc.secrets = ["made-up-app-value-9"]
    with open(os.path.join(run, "made_up_digest", "tool.py"), "w", encoding="utf-8") as fh:
        fh.write("NOTE = 'made-up-app-value-9 is the key'\n")
    ref = {"kind": "program", "run": "j2-20260101-000000-0000", "type": "made-up-kind"}
    got = client.post("/api/shared-library/share/check?dept=web", json=ref, headers={"X-Sutra-Token": svc.token})
    assert got.status_code == 200 and got.json()["ok"] is False and {f["rule"] for f in got.json()["findings"]} == {"secret"}
    assert "made-up-app-value-9" not in got.text
    sent = client.post("/api/shared-library/share?dept=web", json={**ref, "digest": got.json()["digest"]}, headers={"X-Sutra-Token": svc.token}).json()
    assert sent["ok"] is False and sent["branch"] is None and opened == []
    for gone in ({"kind": "run-template", "id": "no-such"}, {"kind": "template", "artifact": "website", "section": "section", "slug": "x", "version": 1}):      # D785 (F1)
        missing = client.post("/api/shared-library/share/check?dept=web", json=gone, headers={"X-Sutra-Token": svc.token}).json()
        assert missing == {"ok": False, "refusal": "This item is not in this library.", "findings": []}, gone
