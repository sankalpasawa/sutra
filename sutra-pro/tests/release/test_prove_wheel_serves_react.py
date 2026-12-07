"""scripts/prove_wheel_serves_react.py (D566): the proof that an INSTALLED sutra-pro serves the React app by default and that SUTRA_WEBUI=0 brings the old pages back.

Two groups. The real server: `python -m sutra_app` is started (four times, offline, on free ports and throw-away folders) with a stand-in built app named by
SUTRA_WEBUI_DIST, which is how a checkout says what a wheel holds inside the package; the proof passes, and a server with no built app is refused with a reason
for each thing that is wrong. And the questions themselves, asked of a small fake server that answers each wrong way once.
"""
import importlib.util
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("prove_wheel_serves_react", ROOT / "scripts" / "prove_wheel_serves_react.py")
prove = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(prove)

INDEX = ('<!doctype html><html><head><meta charset="utf-8"><!--SUTRA-BOOT--></head><body><div id="root"></div>'
         '<script type="module" src="./assets/app.js"></script></body></html>')


@pytest.fixture
def app(tmp_path):
    """A stand-in for the built React app, as a wheel holds it."""
    dist = tmp_path / "built-app"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX, encoding="utf-8")
    (dist / "assets" / "app.js").write_text("export const x = 1\n", encoding="utf-8")
    return dist


# ---------------------------------------------------------------- the real server

# mutation: change `startswith("/webui/")` to `startswith("/old/")` in problems_with_the_default, or drop {"SUTRA_WEBUI": "0"} from prove() -> this test goes red
def test_a_server_that_holds_a_built_app_is_proven_to_serve_it_by_default_and_to_give_it_up_on_request(app):
    problems, tails = prove.prove([sys.executable, "-m", "sutra_app"], {"SUTRA_WEBUI_DIST": str(app)})
    assert (problems, tails) == ([], [])


# mutation: make get() follow redirects (drop _NoRedirect from _OPENER) -> this test goes red
def test_a_server_without_a_built_app_is_refused_with_a_reason_for_each_thing_that_is_wrong(tmp_path):
    problems, tails = prove.prove([sys.executable, "-m", "sutra_app"], {"SUTRA_WEBUI_DIST": str(tmp_path / "no-build")})
    assert tails == []
    assert problems[0] == "GET / answered 200 (Location None), not a 307 into /webui/: the old home is the default"
    assert problems[1] == "GET /webui/ answered 404, not 200: the React app is not served"
    assert [p.split(" is 404")[0] for p in problems[2:]] == [f"GET {route}" for route in prove.SWITCH_ROUTES]
    assert len(problems) == 2 + len(prove.SWITCH_ROUTES), "the old pages with SUTRA_WEBUI=0 are what they should be, so nothing more is reported"


def test_a_command_that_does_not_serve_is_reported_with_the_end_of_its_log(tmp_path, monkeypatch):
    monkeypatch.setattr(prove, "START_SECONDS", 3)
    problems, tails = prove.prove([sys.executable, "-c", "print('this is not a server'); raise SystemExit(3)", "--"], {})
    assert problems == ["the server by default never answered /api/health within 3 seconds",
                        "the server with SUTRA_WEBUI=0 never answered /api/health within 3 seconds"]
    assert len(tails) == 2 and all("this is not a server" in tail for tail in tails)


def test_the_proof_is_made_without_the_callers_settings(app, monkeypatch):
    """A SUTRA_WEBUI=0 in the caller's environment must not decide what the proof sees: every SUTRA_*, J2_* and STUDIO_* variable is dropped."""
    monkeypatch.setenv("SUTRA_WEBUI", "0")
    monkeypatch.setenv("SUTRA_VAULT_V1", "0")
    problems, _ = prove.prove([sys.executable, "-m", "sutra_app"], {"SUTRA_WEBUI_DIST": str(app)})
    assert problems == []


# ---------------------------------------------------------------- the questions, asked of a fake server

class Fake:
    """A server that answers from a table: path -> (status, headers, body). Anything else is 404."""

    def __init__(self, table):
        outer = table

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802
                status, headers, body = outer.get(self.path, (404, {}, "not found"))
                self.send_response(status)
                for key, value in headers.items():
                    self.send_header(key, value)
                self.end_headers()
                self.wfile.write(body.encode())

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_port}"

    def close(self):
        self.server.shutdown()
        self.server.server_close()


REACT = {
    "/": (307, {"Location": "/webui/"}, ""),
    "/webui/": (200, {}, '<script type="application/json" id="sutra-boot">{}</script><script type="module" src="./assets/app.js"></script>'),
    "/webui/assets/app.js": (200, {}, "export const x = 1"),
    **{route: (200, {}, "{}") for route in prove.SWITCH_ROUTES},
}


@pytest.fixture
def fake():
    made = []

    def make(table):
        made.append(Fake(table))
        return made[-1].base

    yield make
    for server in made:
        server.close()


def test_a_server_that_serves_the_react_app_has_no_problem(fake):
    assert prove.problems_with_the_default(fake(REACT)) == []


# mutation: delete the `'id="sutra-boot"' not in page` branch from problems_with_the_default -> the first case goes red
@pytest.mark.parametrize("change,expected", [
    ({"/": (200, {}, "<html>the old home</html>")}, "GET / answered 200 (Location None), not a 307 into /webui/: the old home is the default"),
    ({"/": (307, {"Location": "/somewhere-else"}, "")}, "GET / answered 307 (Location '/somewhere-else'), not a 307 into /webui/: the old home is the default"),
    ({"/webui/": (200, {}, '<script src="./assets/app.js"></script>')}, "GET /webui/ was served without the launch token block (id=\"sutra-boot\"): the page would load but every write would be refused"),
    ({"/webui/": (200, {}, '<script type="application/json" id="sutra-boot">{}</script>')}, "the served index.html names no JavaScript under ./assets/"),
    ({"/webui/assets/app.js": (404, {}, "")}, "GET /webui/assets/app.js answered 404: the page names a script the server cannot serve"),
    ({"/webui/assets/app.js": (200, {}, "")}, "GET /webui/assets/app.js answered 200: the page names a script the server cannot serve"),
    ({"/api/work/count": (404, {}, "")}, "GET /api/work/count is 404: the switch behind it is off, and a React screen reads it"),
])
def test_each_wrong_answer_of_the_default_is_named(fake, change, expected):
    assert prove.problems_with_the_default(fake({**REACT, **change})) == [expected]


def test_a_server_that_does_not_answer_at_all_is_a_problem_not_an_exception():
    assert prove.get("http://127.0.0.1:1/")[0] == 0


OLD = {"/": (200, {}, "<html>the old home</html>")}


def test_a_server_with_the_switch_off_is_the_old_pages(fake):
    assert prove.problems_with_the_switch_off(fake(OLD)) == []


@pytest.mark.parametrize("table,expected", [
    ({}, "with SUTRA_WEBUI=0 GET / answered 404, not the old home (200)"),
    ({**OLD, "/webui/": (200, {}, "x")}, "with SUTRA_WEBUI=0 GET /webui/ answered 200, not 404: the switch does not turn the React app off"),
    ({**OLD, "/api/vault/tree": (200, {}, "{}")}, "with SUTRA_WEBUI=0 GET /api/vault/tree answered 200, not 404: the Vault switch did not stay at its old default"),
])
def test_each_wrong_answer_of_the_off_switch_is_named(fake, table, expected):
    assert prove.problems_with_the_switch_off(fake(table)) == [expected]


# ---------------------------------------------------------------- the command line

def test_main_prints_one_annotation_per_problem_and_returns_1(monkeypatch, capsys):
    monkeypatch.setattr(prove, "prove", lambda command: (["a\nb", "c%d"], ["log line"]))
    assert prove.main(["x"]) == 1
    out = capsys.readouterr().out
    assert "::error::a%0Ab\n::error::c%25d\n" in out and "log line" in out


def test_main_says_ok_when_proven_and_usage_without_a_command(monkeypatch, capsys):
    monkeypatch.setattr(prove, "prove", lambda command: ([], []))
    assert prove.main(["/x/bin/sutra-pro"]) == 0
    assert capsys.readouterr().out.startswith("ok: sutra-pro serves the React app by default")
    assert prove.main([]) == 2
