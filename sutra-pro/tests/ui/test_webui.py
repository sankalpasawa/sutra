"""The flag-gated React UI serving (SUTRA_WEBUI, default off): sutra_app/ui/webui.py.

Off (the default), the desktop app is byte-for-byte the old UI: no /webui route exists.
On, /webui serves the built React app's index.html through the same boot injector and CSP
as every page, and /webui/<asset> serves its hashed files. These tests build a tiny fake
dist so they never need `npm run build`.
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
from pathlib import Path

from fastapi.testclient import TestClient

from sutra_app.config import Settings
from sutra_app.main import create_app
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
from sutra_app.orchestrator.testing.scripted import ScriptedConnector

TOKEN = "webui-token-0123456789abcdef"
BASE = "http://127.0.0.1:8780"
INDEX = (
    '<!doctype html><html><head><meta charset="utf-8">'
    "<!--SUTRA-BOOT-->"
    '<link rel="stylesheet" href="./assets/app.css">'
    "</head><body><div id=root></div>"
    '<script type="module" src="./assets/app.js"></script></body></html>'
)


def _dist(tmp_path: Path) -> Path:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX, encoding="utf-8")
    (dist / "assets" / "app.js").write_text("export const x = 1\n", encoding="utf-8")
    (dist / "assets" / "app.css").write_text(":root{--x:1}\n", encoding="utf-8")
    return dist


def _app(tmp_path: Path, **over):
    settings = Settings.load(
        {}, data_dir=tmp_path / "data", token=TOKEN, env_file=tmp_path / "none.env", engine="fake", offline=True, watch_ms=20, **over
    )
    return create_app(settings, connector=ScriptedConnector(), launcher=FakeLauncher())


def boot_block(html: str) -> dict:
    found = re.search(r'<script type="application/json" id="sutra-boot">(.*?)</script>', html, re.S)
    assert found, "no boot block"
    return json.loads(found.group(1))


def test_off_by_default_no_webui_route_and_the_old_ui_is_served(tmp_path):
    with TestClient(_app(tmp_path), base_url=BASE, raise_server_exceptions=False) as client:
        assert client.get("/webui/").status_code == 404
        assert client.get("/webui").status_code == 404
        assert client.get("/").status_code == 200  # the old home, byte-for-byte unchanged


def test_on_serves_the_react_index_with_the_token_and_its_assets(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(_dist(tmp_path)))
    with TestClient(_app(tmp_path, webui=True), base_url=BASE, raise_server_exceptions=False) as client:
        # /webui -> /webui/ (the built index uses relative asset URLs, so it needs the slash)
        redirect = client.get("/webui", follow_redirects=False)
        assert redirect.status_code == 307 and redirect.headers["location"] == "/webui/"
        page = client.get("/webui/")
        assert page.status_code == 200 and page.headers["content-type"].startswith("text/html")
        boot = boot_block(page.text)  # the launch token is injected into the SUTRA-BOOT marker
        assert boot["token"] == TOKEN and boot["version"] == client.app.state.services.version
        assert "script-src 'self'" in page.headers["content-security-policy"]
        assert client.get("/webui/assets/app.js").status_code == 200
        assert client.get("/webui/assets/app.css").status_code == 200
        old = client.get("/", follow_redirects=False)  # the old home no longer answers while the React app is served: it redirects to it (F8)
        assert old.status_code == 307 and old.headers["location"] == "/webui/"


def test_the_pre_paint_theme_script_of_the_real_index_is_allowed_by_the_csp(tmp_path, monkeypatch):
    """webui/index.html carries one inline script (it sets the saved theme before first paint). The page's CSP has no
    'unsafe-inline', so the script runs only because its sha256 is in script-src: serve the REAL index and check it."""
    real = (Path(__file__).resolve().parents[2] / "webui" / "index.html").read_text(encoding="utf-8")
    inline = re.findall(r"<script>(.*?)</script>", real, re.S)
    assert len(inline) == 1 and "sutra:theme" in inline[0]
    expected = "'sha256-" + base64.b64encode(hashlib.sha256(inline[0].encode("utf-8")).digest()).decode("ascii") + "'"

    dist = _dist(tmp_path)
    (dist / "index.html").write_text(real, encoding="utf-8")
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(dist))
    with TestClient(_app(tmp_path, webui=True), base_url=BASE, raise_server_exceptions=False) as client:
        page = client.get("/webui/")
        assert page.status_code == 200
        script_src = next(d for d in page.headers["content-security-policy"].split("; ") if d.startswith("script-src "))
        assert script_src == f"script-src 'self' {expected}"
        assert inline[0] in page.text  # the served page still carries the script the hash was made for


def test_on_but_not_built_is_a_safe_no_op(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(tmp_path / "not-built"))
    with TestClient(_app(tmp_path, webui=True), base_url=BASE, raise_server_exceptions=False) as client:
        assert client.get("/webui/").status_code == 404  # no build -> not mounted (logged), nothing breaks
        assert client.get("/").status_code == 200
