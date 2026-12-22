"""Old page addresses redirect to the React app (sutra_app/legacy_redirect.py, brief F8).

Flag on + built app: every old page address answers 307 with an exact `Location` under `/webui/#/...`. Flag off, or no build: the old page is served as today. Data and asset
routes are never redirected. The fake dist is the one of test_webui.py, so no `npm run build` is needed.
"""
from __future__ import annotations

from pathlib import Path
from urllib.parse import parse_qs, unquote

import pytest
from fastapi.testclient import TestClient

from sutra_app.config import Settings
from sutra_app.legacy_redirect import legacy_target
from sutra_app.main import create_app
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
from sutra_app.orchestrator.testing.scripted import ScriptedConnector

TOKEN = "legacy-token-0123456789abcdef"
BASE = "http://127.0.0.1:8780"
INDEX = '<!doctype html><html><head><meta charset="utf-8"><!--SUTRA-BOOT--></head><body><div id=root></div></body></html>'
RUN = "j2-20261205-050055-db71"
PRJ = "prj_0123456789ab"
LONG_ID = "a" * 121

# (old address, exact Location). One row per line of the brief's table.
REDIRECTS = [
    ("/", "/webui/"),
    ("/?dept=web-design", "/webui/#/team/web-design"),
    ("/?pane=org", "/webui/#/agent-org"),
    ("/?pane=graph", "/webui/#/agent-org"),
    ("/?pane=graph&node=agent:asha", "/webui/#/agent-org?node=agent:asha"),
    ("/?node=agent:asha", "/webui/#/agent-org?node=agent:asha"),
    ("/?pane=chart", "/webui/#/agent-org?view=chart"),
    ("/?pane=chart&change=7", "/webui/#/agent-org?change=7&view=chart"),
    ("/?change=7", "/webui/#/agent-org?change=7&view=chart"),
    ("/?pane=settings", "/webui/#/settings"),
    ("/?pane=settings&group=limits", "/webui/#/settings?group=limits"),
    ("/d/web-design", "/webui/#/team/web-design"),
    ("/d/web-design/", "/webui/#/team/web-design"),
    ("/d/web-design/?run=" + RUN, "/webui/#/team/web-design?run=" + RUN),
    ("/d/web-design/?view=simple", "/webui/#/team/web-design"),
    ("/d/web-design/?view=detail&tab=charter", "/webui/#/team/web-design?agent=identity"),
    ("/d/web-design/?view=detail&tab=workflows", "/webui/#/team/web-design?agent=adaptation"),
    ("/d/web-design/?view=detail&tab=conflicts", "/webui/#/team/web-design?agent=priority"),
    ("/d/web-design/?view=detail&tab=timeline", "/webui/#/team/web-design?agent=coordination"),
    ("/d/web-design/?view=detail&tab=audit", "/webui/#/team/web-design?agent=audit"),
    ("/d/web-design/?view=detail&tab=library", "/webui/#/library?team=web-design&tab=catalog"),
    ("/d/web-design/?view=detail&tab=graph", "/webui/#/agent-org"),
    ("/d/web-design/?view=detail&tab=orgchart", "/webui/#/agent-org?view=chart"),
    ("/d/web-design/?view=detail&tab=anything", "/webui/#/team/web-design?tab=how"),
    ("/d/web-design/?view=detail", "/webui/#/team/web-design?tab=how"),
    ("/d/web-design/library", "/webui/#/library?team=web-design"),
    ("/d/web-design/library/", "/webui/#/library?team=web-design"),
    ("/d/web-design/library?view=templates", "/webui/#/library?team=web-design"),      # D785 (F1): no Templates tab
    ("/d/web-design/library/?view=artifacts", "/webui/#/library?team=web-design&tab=catalog"),
    ("/d/web-design/library?view=artifacts&open=x&rt=y&run=" + RUN, "/webui/#/library?team=web-design&tab=catalog"),
    ("/d/web-design/raw", "/webui/#/raw?team=web-design"),
    ("/d/web-design/raw?run=" + RUN, "/webui/#/raw?run=" + RUN + "&team=web-design"),
    ("/console", "/webui/#/logs"),
    ("/work", "/webui/#/work"),
    ("/recipes", "/webui/#/recipes"),
    ("/p/" + PRJ, "/webui/#/project/" + PRJ),
]

# A parameter that fails its rule is DROPPED, never echoed: (old address, exact Location).
DROPPED = [
    ("/?dept=a%20b", "/webui/"),
    ("/?pane=settings&group=%3Cscript%3E", "/webui/#/settings"),
    ("/?pane=settings&group=limits&group=models", "/webui/#/settings"),
    ("/?pane=graph&node=%3Cscript%3E", "/webui/#/agent-org"),
    ("/?pane=graph&node=" + LONG_ID, "/webui/#/agent-org"),
    ("/?pane=chart&change=abc", "/webui/#/agent-org?view=chart"),
    ("/?pane=chart&change=1234567890", "/webui/#/agent-org?view=chart"),
    ("/?pane=unknown", "/webui/"),
    ("/d/web-design/?run=../x", "/webui/#/team/web-design"),
    ("/d/web-design/?run=j2-a/../b", "/webui/#/team/web-design"),
    ("/d/web-design/raw?run=../x", "/webui/#/raw?team=web-design"),
    ("/d/web-design/library?view=%3Cscript%3E", "/webui/#/library?team=web-design"),
    ("/d/web-design/?view=detail&tab=%3Cb%3E", "/webui/#/team/web-design?tab=how"),
    # `\w` in the engine's run rule also takes a letter outside ASCII: it must reach the header percent-encoded
    ("/d/web-design/?run=j2-%C3%A9", "/webui/#/team/web-design?run=j2-%C3%A9"),
]

# An id that fails its rule: no redirect, the router answers 404 (as the old route does).
NOT_FOUND = ["/d/" + LONG_ID, "/d/" + LONG_ID + "/", "/d/" + LONG_ID + "/library", "/d/" + LONG_ID + "/raw", "/d/%2E%2E", "/d/%2E", "/d/a%20b/",
             "/p/prj_zz", "/p/prj_0123456789abc", "/p/PRJ_0123456789AB"]

UNTOUCHED = ["/api/health", "/webui/", "/webui/assets/app.js", "/favicon.ico", "/ui/missing.js", "/view", "/site/x", "/file/x", "/doc/x", "/shot/x"]


def _split(address: str) -> tuple[str, dict[str, list[str]]]:
    path, _, raw = address.partition("?")
    return unquote(path), parse_qs(raw)


@pytest.mark.parametrize(("address", "location"), REDIRECTS + DROPPED)
def test_legacy_target_is_the_table(address, location):
    path, query = _split(address)
    assert legacy_target(path, query) == location


@pytest.mark.parametrize("path", ["/d/" + LONG_ID, "/d/..", "/d/.", "/d/a b/", "/p/prj_zz", "/p/prj_0123456789abc", "/d//", "//evil.example", "/nothing", "/api/health", "/view", "/favicon.ico", "/webui/",
                                  "/d/web-design/raw/"])
def test_legacy_target_is_none_for_a_bad_id_and_for_every_data_route(path):
    assert legacy_target(path, {}) is None


def _dist(tmp_path: Path) -> Path:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX, encoding="utf-8")
    (dist / "assets" / "app.js").write_text("export const x = 1\n", encoding="utf-8")
    return dist


def _client(tmp_path: Path, **over) -> TestClient:
    settings = Settings.load({}, data_dir=tmp_path / "data", token=TOKEN, env_file=tmp_path / "none.env", engine="fake", offline=True, watch_ms=20, **over)
    app = create_app(settings, connector=ScriptedConnector(), launcher=FakeLauncher())
    return TestClient(app, base_url=BASE, raise_server_exceptions=False, follow_redirects=False)


@pytest.fixture
def on(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(_dist(tmp_path)))
    with _client(tmp_path, webui=True, work_v1=True, recipes_v1=True, nodes_v1=True) as client:
        yield client


@pytest.mark.parametrize(("address", "location"), REDIRECTS + DROPPED)
def test_every_old_address_answers_307_with_the_exact_location(on, address, location):
    for method in (on.get, on.head):                                  # HEAD mirrors GET
        response = method(address)
        assert response.status_code == 307
        assert response.headers["location"] == location
        assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("address", NOT_FOUND)
def test_an_id_that_fails_its_rule_is_a_404_never_a_redirect(on, address):
    response = on.get(address)
    assert response.status_code == 404
    assert "location" not in response.headers


def test_a_hostile_address_never_reaches_the_location(on):
    for address in ("/?pane=settings&group=%3Cscript%3E", "/d/web-design/?run=%0d%0aSet-Cookie:x", "/?node=//evil.example", "/?dept=%2F%2Fevil.example"):
        response = on.get(address)
        assert response.status_code == 307
        location = response.headers["location"]
        assert location.startswith("/webui/") and "//" not in location and "evil" not in location and "script" not in location and "\n" not in location
    assert on.get("/%2Fevil.example").status_code == 404                  # the decoded path is `//evil.example`: no route, no redirect


def test_the_data_and_asset_routes_are_not_redirected(on):
    assert on.get("/api/health").status_code == 200
    assert on.get("/webui/").status_code == 200
    assert on.get("/webui/assets/app.js").status_code == 200
    assert on.get("/favicon.ico").status_code == 204
    for address in UNTOUCHED:
        assert on.get(address).status_code != 307, address


def test_flag_off_the_old_pages_are_served_as_before(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(_dist(tmp_path)))
    with _client(tmp_path, work_v1=True, recipes_v1=True) as client:      # a build exists, but the switch is off
        assert client.get("/").status_code == 200
        assert client.get("/console").status_code == 200
        assert client.get("/work").status_code == 200
        assert client.get("/recipes").status_code == 200
        moved = client.get("/d/web-design")                                # the old route's own slash redirect, not the React one
        assert (moved.status_code, moved.headers["location"]) == (308, "/d/web-design/")
        assert client.get("/d/web-design/").status_code == 404             # no such team
        assert client.get("/webui/").status_code == 404


def test_flag_on_but_no_build_the_old_pages_are_the_fallback(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(tmp_path / "not-built"))
    with _client(tmp_path, webui=True, work_v1=True) as client:
        assert client.get("/").status_code == 200
        assert client.get("/console").status_code == 200
        assert client.get("/work").status_code == 200
        assert client.get("/d/web-design").headers["location"] == "/d/web-design/"
        assert client.get("/webui/").status_code == 404


def test_work_recipes_and_project_are_redirected_only_while_their_pages_exist(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(_dist(tmp_path)))
    with _client(tmp_path, webui=True) as client:                          # their switches are off: those addresses are 404 today and stay 404
        for address in ("/work", "/recipes", "/p/" + PRJ):
            assert client.get(address).status_code == 404, address
        assert client.get("/console").status_code == 307
