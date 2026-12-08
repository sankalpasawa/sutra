"""The HTML error pages (GAP-CONSOLE), which are the web host's (`sutra_app/webhost/errors.py`, D584): a browser navigation (`Accept: text/html`) that would be answered 404 or 500 gets a
small page; every other request keeps the JSON envelope. They moved here from `tests/ui/test_console.py` with the code, unchanged, and run on the real `create_app` (scripted connector, fake
launcher, no model call). `install_error_pages` is the host's call, so these pages exist whichever UI is served.
"""
from __future__ import annotations

import re

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.config import Settings
from sutra_app.main import create_app
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
from sutra_app.orchestrator.testing.scripted import ScriptedConnector
from sutra_app.webhost import errors

TOKEN = "console-token-0123456789abcdef"
BASE = "http://127.0.0.1:8780"
HTML = {"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}
JSON = {"Accept": "application/json"}


def make_app(tmp_path):
    settings = Settings.load({}, data_dir=tmp_path / "data", token=TOKEN, env_file=tmp_path / "none.env", engine="fake", offline=True, watch_ms=20)
    return create_app(settings, connector=ScriptedConnector(), launcher=FakeLauncher())


@pytest.fixture
def app(tmp_path):
    return make_app(tmp_path)


@pytest.fixture
def client(app):
    with TestClient(app, base_url=BASE, raise_server_exceptions=False) as found:
        yield found


def test_an_unknown_path_is_an_html_page_for_a_browser_and_the_json_answer_for_everything_else(client):
    page = client.get("/no/such/page", headers=HTML)
    assert page.status_code == 404 and page.headers["content-type"].startswith("text/html")
    assert "Sutra Pro" in page.text and "Not found" in page.text and "<code>/no/such/page</code>" in page.text
    assert page.headers["cache-control"] == "no-store" and "script-src 'self'" in page.headers["content-security-policy"] and "<script" not in page.text
    assert 'href="/"' in page.text and ">Home<" in page.text
    for headers in (JSON, {}, {"Accept": "*/*"}):
        other = client.get("/no/such/page", headers=headers)
        assert other.status_code == 404 and other.headers["content-type"].startswith("application/json") and other.json() == {"detail": "Not Found"}


def test_the_page_shows_the_request_id_of_the_response_and_the_log_path(client):
    page = client.get("/no/such/page", headers=HTML)
    rid = page.headers["x-request-id"]
    assert re.fullmatch(r"[0-9a-f]{12}", rid) and f"<code>{rid}</code>" in page.text
    assert f"<code>{client.app.state.services.settings.log_path}</code>" in page.text
    assert client.get("/no/such/page", headers=HTML).headers["x-request-id"] not in page.text          # a new id each time


def test_what_came_from_the_url_is_escaped_and_cut(client):
    hostile = client.get("/%3Cscript%3Ealert(1)%3C/script%3E", headers=HTML)
    assert hostile.status_code == 404 and "<script>alert" not in hostile.text and "&lt;script&gt;" in hostile.text
    long = client.get("/" + "a" * 300, headers=HTML)
    assert "a" * 81 not in long.text and "...</code>" in long.text


def test_a_404_from_the_orchestrators_error_envelope_is_a_page_for_a_browser_and_stays_the_envelope_for_a_script(client):
    page = client.get("/api/atoms/not-there", headers=HTML)
    assert page.status_code == 404 and page.headers["content-type"].startswith("text/html")
    script = client.get("/api/atoms/not-there", headers=JSON)
    assert script.status_code == 404 and script.json()["error"]["code"] == "not_found"


def test_a_500_is_an_html_page_with_the_request_id_and_no_detail(app):
    @app.get("/boom")
    def boom():
        raise RuntimeError("secret-detail-from-inside")
    with TestClient(app, base_url=BASE, raise_server_exceptions=False) as client:
        page = client.get("/boom", headers=HTML)
        assert page.status_code == 500 and page.headers["content-type"].startswith("text/html")
        assert "Something went wrong" in page.text and f"<code>{page.headers['x-request-id']}</code>" in page.text
        assert "secret-detail-from-inside" not in page.text and "RuntimeError" not in page.text
        script = client.get("/boom", headers=JSON)
        assert script.status_code == 500 and script.json()["error"]["code"] == "internal"


def test_only_a_404_or_a_500_becomes_a_page(client):
    refused = client.get("/api/ops/diagnostics", headers=HTML)                  # 401 bad_token
    assert refused.status_code == 401 and refused.json()["error"]["code"] == "bad_token"
    invalid = client.get("/api/usage/summary", params={"by": "nope"}, headers=HTML)
    assert invalid.status_code == 422 and invalid.json()["error"]["code"] == "validation"
    assert client.post("/console", headers=HTML).status_code == 405


def test_an_accept_header_must_start_with_text_html():
    def request(accept):
        return type("R", (), {"headers": {"accept": accept} if accept is not None else {}})()
    assert errors.wants_html(request("text/html")) and errors.wants_html(request("TEXT/HTML,application/xhtml+xml"))
    assert errors.wants_html(request("  text/html;q=0.9"))
    assert not errors.wants_html(request("application/json, text/html")) and not errors.wants_html(request("*/*"))
    assert not errors.wants_html(request("")) and not errors.wants_html(request(None))


def test_the_error_pages_work_on_a_bare_app_with_no_services_and_install_once():
    bare = FastAPI()
    errors.install_error_pages(bare)
    handlers = dict(bare.exception_handlers)
    assert errors.install_error_pages(bare) is False and bare.exception_handlers == handlers
    with TestClient(bare, raise_server_exceptions=False) as client:
        page = client.get("/nothing", headers=HTML)
        assert page.status_code == 404 and "not available" in page.text and "<code>-</code>" in page.text
        assert client.get("/nothing").json() == {"detail": "Not Found"}
