"""The central library's two routes (`engine/api/shared_library.py`, D501). The shared repository is a made-up bare git repository in a temp
folder: no network. Every name here is made up."""
import json
import threading

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine import shared_library
from sutra_app.engine.api import mount
from sutra_app.engine.api import shared_library as routes

from test_shared_library import GIT, Shared, a_template, share_template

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
    assert got.json() == {"schema": "shared-library-status/1", "connected": False, "repo": "", "folder": "", "last_synced": None, "last_ok": None, "commit": None,
                          "error": "", "items": [], "counts": {"taken": 0, "shared": 0, "refused": 0}, "after_run": False, "sent": []}
    done = client.post("/api/shared-library/sync?dept=web", headers={"X-Sutra-Token": svc.token})
    assert done.status_code == 200 and done.json()["connected"] is False and not (svc.data_dir / "library-shared").exists()


def test_sync_needs_the_token_and_both_routes_need_a_team(api):
    svc, client, shared = api
    connect(svc, shared)
    assert client.post("/api/shared-library/sync?dept=web").status_code == 401
    assert client.get("/api/shared-library").status_code == 400 and client.get("/api/shared-library?dept=nope").status_code == 404
    assert client.post("/api/shared-library/sync", headers={"X-Sutra-Token": svc.token}).status_code == 400
    assert not (svc.data_dir / "library-shared").exists(), "nothing was pulled"


def test_sync_pulls_takes_and_answers_the_status_and_the_library_is_the_apps_one_library(api, monkeypatch):
    svc, client, shared = api
    monkeypatch.setenv("J2_LIBRARY_DIR", str(svc.data_dir / "elsewhere"))            # J2's own setting of this process is put back after the write
    from sutra_app.engine import j2_template_lib as L
    share_template(L, shared, a_template(L))
    commit = shared.push()
    connect(svc, shared)
    assert client.get("/api/shared-library?dept=web").json()["items"] == [], "a read never pulls"
    got = client.post("/api/shared-library/sync?dept=web", headers={"X-Sutra-Token": svc.token}).json()
    assert got["connected"] is True and got["commit"] == commit and got["error"] == "" and got["counts"] == {"taken": 1, "shared": 0, "refused": 0}
    assert [(r["kind"], r["name"], r["state"], r["author"]) for r in got["items"]] == [("template", "Made-up cafe menu", "taken", "made-up-maker")]
    assert client.get("/api/shared-library?dept=web").json() == got
    index = json.loads((svc.data_dir / "library" / "index.json").read_text(encoding="utf-8"))
    assert [e["slug"] for e in index["templates"]] == ["made-up-cafe-menu"] and routes.library_of(svc) == str(svc.data_dir / "library")
    assert not (svc.data_dir / "elsewhere").exists()
    import os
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
    from sutra_app.engine import j2_template_lib as L
    return svc, client, shared, opened, L


def test_share_check_shows_what_would_be_sent_and_share_opens_the_pull_request(sharing):
    svc, client, shared, opened, L = sharing
    t, _, _ = L.store(a_template(L))
    ref = {"kind": "template", "artifact": "website", "section": "section", "slug": "made-up-cafe-menu", "version": 1}
    head = {"X-Sutra-Token": svc.token}
    for path in ("/api/shared-library/share/check", "/api/shared-library/share"):
        assert client.post(path + "?dept=web", json=ref).status_code == 401, "both need the token"
        assert client.post(path, json=ref, headers=head).status_code == 400 and client.post(path + "?dept=web", content=b"[1]", headers=head).status_code == 400
    seen = client.post("/api/shared-library/share/check?dept=web", json={**ref, "path": "/etc/hosts", "folder": "/"}, headers=head).json()
    assert seen["ok"] is True and seen["name"] == "Made-up cafe menu" and seen["version"] == 1 and [f["path"] for f in seen["files"]] == ["item.json", "spec.json"]
    assert opened == [] and "folder" not in seen and "path" not in seen
    stale = client.post("/api/shared-library/share?dept=web", json={**ref, "digest": "0" * 64}, headers=head).json()
    assert stale["ok"] is False and stale["branch"] is None and "changed since you looked" in stale["refusal"]
    done = client.post("/api/shared-library/share?dept=web", json={**ref, "digest": seen["digest"]}, headers=head).json()
    assert done["ok"] is True and done["branch"] == "share/template-made-up-cafe-menu-v1" and done["pr"] == "https://github.com/made-up/library/pull/7"
    assert opened == ["share/template-made-up-cafe-menu-v1"]
    kept, = client.get("/api/shared-library?dept=web").json()["sent"]
    assert (kept["by_hand"], kept["run"], kept["ok"], kept["pr"], kept["sent"]) == (True, "", True, done["pr"], [{"kind": "template", "name": "Made-up cafe menu", "version": 1}]), \
        "what was passed on by hand is kept, the refused one is not"


def test_a_share_the_cleaning_check_refuses_is_an_answer_with_findings_and_the_apps_own_secret_values_count(sharing):
    svc, client, shared, opened, L = sharing
    svc.secrets = ["made-up-app-value-9"]
    L.store(a_template(L, fact="made-up-app-value-9 is the key"))
    ref = {"kind": "template", "artifact": "website", "section": "section", "slug": "made-up-cafe-menu", "version": 1}
    got = client.post("/api/shared-library/share/check?dept=web", json=ref, headers={"X-Sutra-Token": svc.token})
    assert got.status_code == 200 and got.json()["ok"] is False and {f["rule"] for f in got.json()["findings"]} == {"secret"}
    assert "made-up-app-value-9" not in got.text
    sent = client.post("/api/shared-library/share?dept=web", json={**ref, "digest": got.json()["digest"]}, headers={"X-Sutra-Token": svc.token}).json()
    assert sent["ok"] is False and sent["branch"] is None and opened == []
    missing = client.post("/api/shared-library/share/check?dept=web", json={"kind": "run-template", "id": "no-such"}, headers={"X-Sutra-Token": svc.token}).json()
    assert missing == {"ok": False, "refusal": "This item is not in this library.", "findings": []}


def test_the_status_says_whether_a_runs_templates_are_sent_and_holds_the_last_records_d880(api):
    svc, client, shared = api
    from sutra_app.engine import shared_auto
    (svc.data_dir / shared_library.SETTINGS_FILE).write_text(json.dumps({"repo": shared.address, shared_auto.SETTING: True}), encoding="utf-8")
    rows = [{"run": f"j2-made-up-{n}", "at": "2026-12-24T10:00:00", "ok": False, "pr": None, "branch": None, "note": "", "refusal": "made-up words",
             "sent": [], "skipped": []} for n in range(7)]
    shared_library._write(str(svc.data_dir / "library-shared" / "sent.json"), {"schema": "shared-sent/1", "runs": rows})
    got = client.get("/api/shared-library?dept=web").json()
    assert got["after_run"] is True and got["sent"] == rows[-5:], "the last five, oldest first"
    done = client.post("/api/shared-library/sync?dept=web", headers={"X-Sutra-Token": svc.token}).json()
    assert done["after_run"] is True and [r["run"] for r in done["sent"]] == [r["run"] for r in rows[-5:]]
