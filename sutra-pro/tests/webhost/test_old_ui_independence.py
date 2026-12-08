"""The web host does not depend on the old UI (D584): deleting `sutra_app/ui` (D532) takes nothing the host needs with it.

Three proofs, from the cheapest to the strongest: no host module names the old package; importing the host does not import it; and the whole app, built with the old package made
unimportable (what a deleted folder looks like to `import_module`), still serves the React app at `/webui/`, still redirects the old addresses into it and still draws the HTML error
pages. `docs/OLD-UI-DELETION.md` is the list of what the deletion removes; this file is why that list is short.
"""
from __future__ import annotations

import ast
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sutra_app.config import Settings
from sutra_app.main import create_app
from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
from sutra_app.orchestrator.testing.scripted import ScriptedConnector

REPO = Path(__file__).resolve().parents[2]
PACKAGE = REPO / "sutra_app"
HOST_FILES = sorted((PACKAGE / "webhost").glob("*.py")) + [PACKAGE / "legacy_redirect.py"]
TOKEN = "independent-token-0123456789abcdef"
BASE = "http://127.0.0.1:8780"
HTML = {"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}
INDEX = '<!doctype html><html><head><meta charset="utf-8"><!--SUTRA-BOOT--></head><body><div id=root></div></body></html>'


def imported_modules(path: Path) -> set[str]:
    """Every module a file imports, as a dotted name relative imports resolved against the file's own package."""
    package = ["sutra_app", "webhost"] if path.parent.name == "webhost" else ["sutra_app"]
    found: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            found |= {alias.name for alias in node.names}
        elif isinstance(node, ast.ImportFrom):
            base = package[: len(package) - (node.level - 1)] if node.level else []
            module = ".".join([*base, *([node.module] if node.module else [])])
            found.add(module)
            found |= {f"{module}.{alias.name}" for alias in node.names}
    return found


def test_the_host_files_are_the_ones_we_look_at():
    # a gate that looks at nothing would pass for ever
    assert {p.name for p in HOST_FILES} >= {"__init__.py", "boot.py", "errors.py", "webui.py", "legacy_redirect.py"}


@pytest.mark.parametrize("path", HOST_FILES, ids=lambda p: p.relative_to(PACKAGE).as_posix())
def test_no_host_module_names_the_old_ui(path):
    old = sorted(m for m in imported_modules(path) if m == "sutra_app.ui" or m.startswith("sutra_app.ui."))
    assert not old, f"{path.name} imports the old UI ({old}): the host must not depend on what D532 deletes"


def test_the_checker_sees_an_import_of_the_old_ui_in_every_spelling(tmp_path):
    for spelling in ("import sutra_app.ui\n", "from sutra_app import ui\n", "from sutra_app.ui import routes\n", "from sutra_app.ui.boot import X\n"):
        target = tmp_path / "webhost" / "x.py"
        target.parent.mkdir(exist_ok=True)
        target.write_text(spelling, encoding="utf-8")
        assert [m for m in imported_modules(target) if m == "sutra_app.ui" or m.startswith("sutra_app.ui.")], spelling
    relative = tmp_path / "webhost" / "y.py"
    relative.write_text("from ..ui import routes\nfrom ..ui.boot import X\n", encoding="utf-8")
    assert {"sutra_app.ui", "sutra_app.ui.routes", "sutra_app.ui.boot"} <= imported_modules(relative)


def test_importing_the_host_does_not_import_the_old_ui():
    code = ("import sys, sutra_app.webhost, sutra_app.webhost.errors, sutra_app.webhost.webui, sutra_app.legacy_redirect\n"
            "bad = sorted(m for m in sys.modules if m == 'sutra_app.ui' or m.startswith('sutra_app.ui.'))\n"
            "print(bad)\nsys.exit(1 if bad else 0)")
    done = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=REPO, timeout=120, env={"PYTHONPATH": str(REPO), "PATH": "/usr/bin:/bin"})
    assert done.returncode == 0, done.stdout + done.stderr[-500:]


@pytest.fixture
def without_the_old_ui(tmp_path, monkeypatch):
    """The whole app, with `import sutra_app.ui` failing as it does once the folder is gone, and a built React app."""
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX, encoding="utf-8")
    (dist / "assets" / "app.js").write_text("export const x = 1\n", encoding="utf-8")
    monkeypatch.setenv("SUTRA_WEBUI_DIST", str(dist))
    monkeypatch.setitem(sys.modules, "sutra_app.ui", None)
    settings = Settings.load({}, data_dir=tmp_path / "data", token=TOKEN, env_file=tmp_path / "none.env", engine="fake", offline=True, watch_ms=20,
                             webui=True, work_v1=True, recipes_v1=True, nodes_v1=True)
    app = create_app(settings, connector=ScriptedConnector(), launcher=FakeLauncher())
    with TestClient(app, base_url=BASE, raise_server_exceptions=False) as client:
        yield client


def test_the_old_ui_is_skipped_and_the_host_is_mounted(without_the_old_ui):
    plugins = without_the_old_ui.app.state.plugins
    assert plugins["sutra_app.ui"] is False and plugins["sutra_app.webhost"] is True


def test_the_react_app_is_served_without_the_old_ui(without_the_old_ui):
    page = without_the_old_ui.get("/webui/")
    assert page.status_code == 200 and f'"token":"{TOKEN}"' in page.text and "<!--SUTRA-BOOT-->" not in page.text
    assert page.headers["content-security-policy"].startswith("default-src 'self'; script-src 'self';")
    assert without_the_old_ui.get("/webui/assets/app.js").headers["cache-control"] == "max-age=31536000, immutable"
    assert without_the_old_ui.get("/webui", follow_redirects=False).headers["location"] == "/webui/"


def test_the_old_addresses_still_redirect_and_the_old_pages_are_gone(without_the_old_ui):
    for old, new in (("/", "/webui/"), ("/d/web/", "/webui/#/team/web"), ("/console", "/webui/#/logs"), ("/work", "/webui/#/work"), ("/recipes", "/webui/#/recipes")):
        response = without_the_old_ui.get(old, follow_redirects=False)
        assert response.status_code == 307 and response.headers["location"] == new, old
    assert without_the_old_ui.get("/ui/css/j2.css").status_code == 404 and without_the_old_ui.get("/favicon.ico").status_code == 404


def test_the_html_error_pages_are_still_drawn_without_the_old_ui(without_the_old_ui):
    page = without_the_old_ui.get("/no/such/page", headers=HTML)
    assert page.status_code == 404 and page.headers["content-type"] == "text/html; charset=utf-8" and "<title>Not found - Sutra Pro</title>" in page.text
    assert without_the_old_ui.get("/no/such/page").json() == {"detail": "Not Found"}
