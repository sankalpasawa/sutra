"""The web host's whole surface, pinned value by value (D584): every route and its name, every header, the Content-Security-Policy, the boot block, the cache rules, the refusals.

D584 moved the React host (the boot injector, the policy, `/webui`, the HTML error pages) out of `sutra_app/ui` so the old UI can be deleted in one step (D532). The move was proved
byte for byte against the commit before it (270 requests in six configurations, the same answers); these tests keep that proof: each expectation below is written out here in full,
not computed by the code under test, so a change to the host's answer is a red test and not a silent difference. The sample dist is tiny and fake, so no `npm run build` is needed.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import re
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.routing import iter_route_contexts
from fastapi.testclient import TestClient

from sutra_app import main as main_module
from sutra_app.config import Settings
from sutra_app.main import create_app
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
from sutra_app.orchestrator.testing.scripted import ScriptedConnector
from sutra_app.webhost import mount_webui

TOKEN = "surface-token-0123456789abcdef"
BASE = "http://127.0.0.1:8780"
INLINE = 'try{var t=localStorage.getItem("sutra:theme")}catch(e){}'
MARKER = "<!--SUTRA-BOOT-->"
INDEX = (
    '<!doctype html><html><head><meta charset="utf-8">'
    f"<script>{INLINE}</script>"
    f"{MARKER}"
    '<link rel="stylesheet" href="./assets/app.css">'
    '</head><body><div id=root></div><script type="module" src="./assets/app.js"></script></body></html>'
)
HASH = "'sha256-" + base64.b64encode(hashlib.sha256(INLINE.encode()).digest()).decode() + "'"
POLICY = (
    f"default-src 'self'; script-src 'self' {HASH}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self'; "
    "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
)
POLICY_NO_SCRIPTS = POLICY.replace(f" {HASH}", "")
PAGE_HEADERS = {"cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer"}
HTML = {"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}


def make_dist(tmp_path: Path, index: str = INDEX) -> Path:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "fonts").mkdir()
    (dist / "index.html").write_text(index, encoding="utf-8")
    (dist / "assets" / "app.js").write_text("export const x = 1\n", encoding="utf-8")
    (dist / "assets" / "app.css").write_text(":root{--x:1}\n", encoding="utf-8")
    (dist / "fonts" / "f.woff2").write_text("FONT", encoding="utf-8")
    (dist / "other.txt").write_text("other\n", encoding="utf-8")
    return dist


def make_app(tmp_path: Path, env: dict | None = None, **over) -> FastAPI:
    settings = Settings.load(env or {}, data_dir=tmp_path / "data", token=TOKEN, env_file=tmp_path / "none.env", engine="fake", offline=True, watch_ms=20, **over)
    return create_app(settings, connector=ScriptedConnector(), launcher=FakeLauncher())


@pytest.fixture
def built(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(make_dist(tmp_path)))
    app = make_app(tmp_path, webui=True)
    with TestClient(app, base_url=BASE, raise_server_exceptions=False) as client:
        yield client


def table(app: FastAPI) -> list[tuple]:
    return [(ctx.path, tuple(sorted(ctx.methods or ())), ctx.name) for ctx in iter_route_contexts(app.routes)]


def host_routes(app: FastAPI) -> list[tuple]:
    return [row for row in table(app) if row[0].startswith("/webui")]


def warnings_of(caplog, logger: str = "sutra_app.webhost.webui") -> list[str]:
    """What `logger` said at WARNING or above. Never `caplog.records` whole: an earlier test of a full run may have lowered the root logger, and every other logger's INFO then lands there too."""
    return [r.getMessage() for r in caplog.records if r.name == logger and r.levelno >= logging.WARNING]


def boot_text(html: str) -> str:
    found = re.search(r'<script type="application/json" id="sutra-boot">.*?</script>', html, re.S)
    assert found, "no boot block"
    return found.group(0)


# ---- the routes ----------------------------------------------------------------------------------------------------------------

def test_the_host_registers_exactly_these_routes_with_exactly_these_names(built):
    assert host_routes(built.app) == [
        ("/webui", ("GET", "HEAD"), "ui_webui_redirect"),
        ("/webui/", ("GET", "HEAD"), "ui_webui"),
        ("/webui", (), "webui"),
    ]


def test_with_the_switch_off_or_no_build_the_host_registers_no_route_at_all(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(make_dist(tmp_path)))
    assert host_routes(make_app(tmp_path / "off", {"SUTRA_WEBUI": "0"})) == []
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(tmp_path / "not-built"))
    assert host_routes(make_app(tmp_path / "unbuilt", webui=True)) == []


def test_the_old_pages_register_none_of_the_hosts_routes_and_the_host_none_of_theirs(built):
    names = {name for _, _, name in table(built.app)}
    assert {"ui_home", "ui_dept", "ui_console", "ui_favicon", "ui"} <= names               # the old pages are still mounted by the old package
    assert {path for path, _, name in table(built.app) if name in ("ui_webui", "ui_webui_redirect", "webui")} == {"/webui", "/webui/"}


# ---- the index page ------------------------------------------------------------------------------------------------------------

def test_the_index_answers_with_exactly_these_headers_and_this_policy(built):
    for method in ("GET", "HEAD"):
        response = built.request(method, "/webui/")
        assert response.status_code == 200
        headers = {k.lower(): v for k, v in response.headers.items()}
        assert headers["content-type"] == "text/html; charset=utf-8"
        assert {k: headers[k] for k in PAGE_HEADERS} == PAGE_HEADERS
        assert headers["content-security-policy"] == POLICY
        assert set(headers) == {"content-type", "content-length", "content-security-policy", "x-request-id", *PAGE_HEADERS}, method      # nothing else rides along
    assert built.head("/webui/").content == b""


def test_the_script_src_names_only_self_and_the_hash_of_the_one_inline_script(built):
    policy = built.get("/webui/").headers["content-security-policy"]
    script_src = next(part for part in policy.split("; ") if part.startswith("script-src "))
    assert script_src == f"script-src 'self' {HASH}"
    assert "unsafe-inline" not in script_src and "unsafe-eval" not in policy and "*" not in policy


def test_the_boot_block_is_exactly_this_json_in_place_of_the_marker(built):
    version = built.app.state.services.version
    page = built.get("/webui/").text
    block = ('<script type="application/json" id="sutra-boot">'
             f'{{"page":"home","token":"{TOKEN}","dept":"","dept_label":"","archived":false,"note":"","version":"{version}","avatars":"classic"}}'
             "</script>")
    assert boot_text(page) == block
    assert MARKER not in page and page.replace(block, MARKER) == INDEX                              # nothing else of the file changed
    assert json.loads(block[block.index(">") + 1 : -len("</script>")]) == {"page": "home", "token": TOKEN, "dept": "", "dept_label": "", "archived": False, "note": "", "version": version, "avatars": "classic"}


def test_the_token_is_never_a_header_a_cookie_or_part_of_a_redirect(built):
    response = built.get("/webui/")
    assert "set-cookie" not in response.headers and TOKEN not in str(response.headers)
    assert TOKEN not in built.get("/webui", follow_redirects=False).headers.get("location", "")


def test_a_redirect_adds_the_slash_and_carries_no_page_header(built):
    for method in ("GET", "HEAD"):
        response = built.request(method, "/webui", follow_redirects=False)
        assert response.status_code == 307 and response.headers["location"] == "/webui/"
        headers = {k.lower() for k in response.headers}
        assert not headers & {"cache-control", "content-security-policy", "x-content-type-options", "referrer-policy"}, method


def test_an_index_without_the_marker_is_served_as_it_is_with_a_warning(tmp_path, monkeypatch, caplog):
    plain = INDEX.replace(MARKER, "")
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(make_dist(tmp_path, plain)))
    with TestClient(make_app(tmp_path, webui=True), base_url=BASE, raise_server_exceptions=False) as client:
        with caplog.at_level(logging.WARNING, logger="sutra_app.webhost.webui"):
            page = client.get("/webui/")
    assert page.status_code == 200 and page.text == plain and TOKEN not in page.text
    assert page.headers["content-security-policy"] == POLICY
    assert warnings_of(caplog) == ["the built index.html has no boot marker; serving it without the launch token"]


# ---- the assets ----------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("path,cache,kind", [
    ("/webui/assets/app.js", "max-age=31536000, immutable", "javascript"),
    ("/webui/assets/app.css", "max-age=31536000, immutable", "text/css"),
    ("/webui/fonts/f.woff2", "max-age=31536000, immutable", "font/woff2"),
    ("/webui/other.txt", "no-cache", "text/plain"),
    ("/webui/index.html", "no-cache", "text/html"),
])
def test_a_built_file_is_served_with_its_cache_rule_and_a_validator(built, path, cache, kind):
    response = built.get(path)
    assert response.status_code == 200 and response.headers["cache-control"] == cache and kind in response.headers["content-type"]
    assert response.headers["etag"] and response.headers["last-modified"] and response.headers["accept-ranges"] == "bytes"
    again = built.get(path, headers={"If-None-Match": response.headers["etag"]})
    assert again.status_code == 304 and again.headers["cache-control"] == cache                      # the rule rides the 304 too


def test_the_raw_index_file_is_static_and_carries_no_token(built):
    raw = built.get("/webui/index.html")
    assert raw.text == INDEX and TOKEN not in raw.text and "content-security-policy" not in raw.headers


def test_a_missing_file_is_404_and_never_leaves_the_folder(built):
    for path in ("/webui/missing.js", "/webui/assets/missing.js", "/webui/%2e%2e/dist", "/webui/assets/%2e%2e/%2e%2e/data/x"):
        response = built.get(path)
        assert response.status_code == 404 and response.json() == {"detail": "Not Found"}, path
    page = built.get("/webui/missing.js", headers=HTML)                                              # a browser navigation gets the host's HTML error page
    assert page.status_code == 404 and page.headers["content-type"].startswith("text/html") and "<code>/webui/missing.js</code>" in page.text


def test_only_get_and_head_are_answered(built):
    for method in ("POST", "PUT", "PATCH", "DELETE"):
        response = built.request(method, "/webui/")
        assert response.status_code == 405 and response.headers["allow"] == "GET, HEAD", method
    assert built.post("/webui/assets/app.js").status_code == 405


# ---- the HTML error pages, whichever UI is served ------------------------------------------------------------------------------

@pytest.mark.parametrize("env,over", [({"SUTRA_WEBUI": "0"}, {}), ({}, {"webui": True})])
def test_the_html_error_pages_are_installed_with_the_react_app_and_without_it(tmp_path, monkeypatch, env, over):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(make_dist(tmp_path)))
    app = make_app(tmp_path, env, **over)
    assert app.state.plugins["sutra_app.webhost"] is True and app.state.sutra_error_pages is True
    with TestClient(app, base_url=BASE, raise_server_exceptions=False) as client:
        page = client.get("/no/such/page", headers=HTML)
        assert page.status_code == 404 and page.headers["content-type"] == "text/html; charset=utf-8"
        assert {k: page.headers[k] for k in PAGE_HEADERS} == PAGE_HEADERS and page.headers["content-security-policy"] == POLICY_NO_SCRIPTS
        assert "<title>Not found - Sutra Pro</title>" in page.text and "<script" not in page.text
        assert "<p>There is nothing at <code>/no/such/page</code>.</p>" in page.text and "<h1>Not found</h1>" in page.text and '<p><a href="/">Home</a></p>' in page.text
        assert f"<dt>Request id</dt><dd><code>{page.headers['x-request-id']}</code></dd>" in page.text and "<dt>Log file</dt><dd><code>" in page.text
        assert client.get("/no/such/page").json() == {"detail": "Not Found"}


def test_an_unexpected_error_is_a_500_page_for_a_browser_and_the_json_envelope_for_a_script(tmp_path):
    app = make_app(tmp_path)

    @app.get("/boom")
    def boom():
        raise RuntimeError("secret-detail-from-inside")

    with TestClient(app, base_url=BASE, raise_server_exceptions=False) as client:
        page = client.get("/boom", headers=HTML)
        script = client.get("/boom")
    assert page.status_code == 500 and "<title>Something went wrong - Sutra Pro</title>" in page.text and "secret-detail-from-inside" not in page.text
    assert "<p>The app hit an unexpected error. The log file below holds the details.</p>" in page.text and "RuntimeError" not in page.text
    assert page.headers["content-security-policy"] == POLICY_NO_SCRIPTS and {k: page.headers[k] for k in PAGE_HEADERS} == PAGE_HEADERS
    assert script.status_code == 500 and script.json()["error"]["code"] == "internal"


# ---- how it is mounted ---------------------------------------------------------------------------------------------------------

def test_the_host_is_the_last_plugin_and_comes_after_the_old_ui():
    assert main_module.PLUGINS[-2:] == ("sutra_app.ui", "sutra_app.webhost")


def test_a_second_mount_adds_nothing_and_an_unbuilt_app_mounts_nothing(tmp_path, monkeypatch, caplog):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(make_dist(tmp_path)))
    app = make_app(tmp_path, webui=True)
    before = table(app)
    assert mount_webui(app, app.state.services) is False and table(app) == before
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(tmp_path / "not-built"))
    said = f"SUTRA_WEBUI is on but the built app is missing ({tmp_path / 'not-built' / 'index.html'}); build it with `npm --prefix webui run build`"
    with caplog.at_level(logging.WARNING, logger="sutra_app.webhost.webui"):
        other = make_app(tmp_path / "other", webui=True)
        assert warnings_of(caplog) == [said]                                                        # create_app says it once
        assert mount_webui(other, other.state.services) is False
    assert warnings_of(caplog) == [said, said] and host_routes(other) == []


def test_the_old_addresses_still_redirect_into_the_react_app(built):
    for old, new in (("/", "/webui/"), ("/d/web/", "/webui/#/team/web"), ("/console", "/webui/#/logs")):
        response = built.get(old, follow_redirects=False)
        assert response.status_code == 307 and response.headers["location"] == new and response.headers["cache-control"] == "no-store", old
