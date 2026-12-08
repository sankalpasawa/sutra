"""The page routes and the static mount of the old, server-rendered pages (frozen legacy; D530, D532).

`sutra_app.ui` serves the old pages and their static files (D72); the engine and the orchestrator answer no page, and the React app is served by `sutra_app.webhost`.
Three pages share one look (a fourth, the project page of the multi-agent nodes at `/p/{id}`, MAN-13, exists only while SUTRA_NODES_V1 is on): Home at `/`, the owner console at `/console` (usage and cost, the Atom log, health; GAP-CONSOLE) and the
copied J2 page for one department at `/d/{dept}/`. The shared template library is a page of the team too, `/d/{dept}/library`: the same
page file, the same boot block and the same policy (D141); the library behind it is one global store, and the team in the path only gives
the page its shell (rail, token, node panel). A page is a file under `pages/` with one boot marker; `render_page` fills it per
request, and the Content-Security-Policy is built from the page file once per version of that file (D82).

The boot injector, the Content-Security-Policy and the page headers (`sutra_app.webhost.boot`) and the HTML error pages (`sutra_app.webhost.errors`) are the React host's,
not this package's: it imports them, never the other way round (D584), so this whole package can be deleted (D532) without touching the host.
"""
from __future__ import annotations

import html as html_lib
import logging
import os
import re
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Protocol
from urllib.parse import quote, unquote_plus

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

from ..webhost.boot import (
    PAGE_HEADERS,
    BootContext,
    BootMarkerError,
    csp_header,
    inline_script_hashes,
    is_url_id,
    render_page,
)

log = logging.getLogger("sutra_app.ui")

UI_DIR = Path(__file__).resolve().parent
PAGES_DIR = UI_DIR / "pages"  # outside STATIC_DIR on purpose: a raw page file is never served
STATIC_DIR = UI_DIR / "static"  # css/, js/, vendor/
HOME_PAGE = "home.html"
DEPT_PAGE = "j2_ui.html"
CONSOLE_PAGE = "console.html"
PROJECT_PAGE = "project.html"           # MAN-13: the page of one multi-agent project; served only while SUTRA_NODES_V1 is on
PROJECT_ID = re.compile(r"prj_[0-9a-f]{12}")
WORK_PAGE = "work.html"                 # Devin parity DV-2: the Work page; served only while SUTRA_WORK_V1 is on
RECIPES_PAGE = "recipes.html"           # Devin parity DV-3: Recipes; served only while SUTRA_RECIPES_V1 is on
STATIC_URL = "/ui"

AVATAR_STYLES = ("classic", "illustrated")  # the team avatar styles a page can be told to draw; "classic" is the default everywhere


class DeptLike(Protocol):
    """The row of `Services.department(dept_id)`. Only `id` and `name` are required; a row that also carries
    `archived` and `merged_into_name` (none does in v1: a department is never archived) gets the banner (UI-D10)."""

    id: str
    name: str


def archived_note(merged_into_name: str) -> str:
    """The banner of a merged (archived) team's page. No v1 row is archived; the text is the contract of S3-web-02."""
    target = merged_into_name.strip()
    if not target:                                  # a project the owner deleted (D426): hidden, its runs and files kept
        return "This project was deleted. Its runs and files stay on disk."
    return f"This team was merged into {target}. Its history stays available."


def dept_boot(row: DeptLike, *, token: str, version: str, avatars: str = "classic") -> BootContext:
    """The boot context of a department page, from the row `Services.department` returned."""
    archived = bool(getattr(row, "archived", False))
    merged_into = str(getattr(row, "merged_into_name", "") or "")
    return BootContext(
        page="dept",
        token=token,
        dept=row.id,
        dept_label=row.name,
        archived=archived,
        note=archived_note(merged_into) if archived else "",
        version=version,
        avatars=avatars,  # type: ignore[arg-type]  (the caller passes a checked style; the model refuses anything else)
    )


# Every page response carries `PAGE_HEADERS` (the host's, `sutra_app.webhost.boot`). A redirect carries no page, so it carries only the cache rule.
REDIRECT_HEADERS = {"Cache-Control": "no-store"}
VENDOR_CACHE = "max-age=3600"  # d3 does not change between releases of the app, as in J2
ASSET_CACHE = "no-cache"  # js and css: always revalidate by ETag, so an edit shows at once

_NOT_FOUND_HTML = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>No such team</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:32rem;padding:2rem 1.5rem}
h1{margin:0 0 .75rem;font-size:1.25rem}
a{color:inherit}
</style>
</head>
<body>
<main>
<h1>No team called <code>{dept}</code></h1>
<p><a href="/">Back to all teams</a></p>
</main>
</body>
</html>
"""


@dataclass(frozen=True)
class _Page:
    stamp: tuple[int, int]  # (mtime in ns, size) of the file this was read from
    html: str
    csp: str


class _PageCache:
    """Page files, read and hashed once per version of the file. A version is its mtime and size: an edit shows on the
    next request, and nothing is re-read or re-hashed between edits."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._pages: dict[Path, _Page] = {}

    def get(self, path: Path) -> _Page:
        status = path.stat()
        with self._lock:
            page = self._pages.get(path)
        if page is not None and page.stamp == (status.st_mtime_ns, status.st_size):
            return page
        with path.open("rb") as handle:
            status = os.fstat(handle.fileno())  # the stamp of the bytes actually read
            html = handle.read().decode("utf-8")
        page = _Page((status.st_mtime_ns, status.st_size), html, csp_header(inline_script_hashes(html)))
        with self._lock:
            self._pages[path] = page
        return page


def _html(html: str, csp: str, status_code: int = 200) -> HTMLResponse:
    return HTMLResponse(html, status_code=status_code, headers={**PAGE_HEADERS, "Content-Security-Policy": csp})


def _redirect(path: str, query: str) -> RedirectResponse:
    """308 (the method and the query are kept) to `path`, with the raw query string as the client sent it."""
    return RedirectResponse(f"{path}?{query}" if query else path, status_code=308, headers=REDIRECT_HEADERS)


def _without_dept(raw_query: str) -> str:
    """The raw query string without its `dept` parameters; every other parameter stays byte for byte."""
    kept = [part for part in raw_query.split("&") if part and unquote_plus(part.partition("=")[0]) != "dept"]
    return "&".join(kept)


def _not_found(dept: str) -> HTMLResponse:
    """The small 404 page of a team that does not exist. The id comes from the URL, so it is cut, made printable and
    escaped; the page has no script."""
    shown = "".join(ch if ch.isprintable() else "\ufffd" for ch in dept[:80]) + ("..." if len(dept) > 80 else "")
    return _html(_NOT_FOUND_HTML.replace("{dept}", html_lib.escape(shown)), csp_header([]), status_code=404)


def _unavailable(name: str) -> Response:
    """A page file that is missing or unreadable is a broken installation, not a missing team."""
    return Response(
        f"The page {name} cannot be served by this installation.\n",
        status_code=500,
        media_type="text/plain",
        headers=dict(PAGE_HEADERS),
    )


def _serve(cache: "_PageCache", pages: Path, name: str, boot: BootContext, patch: Callable[[str], str] | None = None) -> Response:
    """One page file, filled with its boot block, under the policy built from that file. `patch` may change the filled page (only the links of Home, below); it never adds a script."""
    try:
        page = cache.get(pages / name)
        html = render_page(page.html, boot)
        if patch is not None:
            html = patch(html)
    except (OSError, UnicodeDecodeError, BootMarkerError) as exc:
        log.error("page %s cannot be served: %s", name, exc)
        return _unavailable(name)
    return _html(html, page.csp)


def build_project_router(*, token: str, version: str, project: Callable[[str], bool], pages_dir: Path = PAGES_DIR) -> APIRouter:
    """The one route of the project page, `/p/{project_id}` (MAN-13, D326). It is a router of its own, mounted by `ui.mount_project_page` only while SUTRA_NODES_V1 is on, so with the flag off
    the route does not exist and no other page changes. `project` says whether a project with that id exists; anything else answers 404."""
    BootContext(page="project", token=token, version=version)
    pages = Path(pages_dir)
    cache = _PageCache()

    def project_page(project_id: str) -> Response:
        if PROJECT_ID.fullmatch(project_id) is None or not project(project_id):
            raise StarletteHTTPException(status_code=404)
        return _serve(cache, pages, PROJECT_PAGE, BootContext(page="project", token=token, version=version))

    router = APIRouter()
    router.add_api_route("/p/{project_id}", project_page, methods=["GET", "HEAD"], response_model=None, include_in_schema=False, name="ui_project")
    return router


_CONSOLE_LINK_END = '<span class="rtstat">cost, Atom log, health</span></a>'


def add_home_links(html: str, links: list[tuple[str, str, str, str]]) -> str:
    """Home's "Logs & debug" group with one more row for each of `links` `(id, href, name, note)`, put in at serve time (the desktop window has no address bar, so a page that exists must be reachable). Only
    called with links: with both switches off Home is served exactly as the file says. Nothing is added when the anchor of the console row is not found."""
    if html.count(_CONSOLE_LINK_END) != 1:
        return html
    rows = "".join(f'\n    <a class="railteam" href="{html_lib.escape(href)}" id="{html_lib.escape(ident)}"><span class="rtname">{html_lib.escape(name)}</span><span class="rtstat">{html_lib.escape(note)}</span></a>'
                   for ident, href, name, note in links)
    return html.replace(_CONSOLE_LINK_END, _CONSOLE_LINK_END + rows, 1)


def build_simple_page_router(*, token: str, version: str, page: str, path: str, name: str, pages_dir: Path = PAGES_DIR) -> APIRouter:
    """A router with ONE page, `path`, of its own (the Work page, the Recipes page): mounted by `ui` only while its switch is on, so with the switch off the route does not exist and no other page
    changes. `page` is the file under `pages/` and also the boot context's page name (the file name without `.html`)."""
    kind = page[:-5]
    BootContext(page=kind, token=token, version=version)
    pages = Path(pages_dir)
    cache = _PageCache()

    def serve_it() -> Response:
        return _serve(cache, pages, page, BootContext(page=kind, token=token, version=version))

    router = APIRouter()
    router.add_api_route(path, serve_it, methods=["GET", "HEAD"], response_model=None, include_in_schema=False, name=name)
    return router


def build_router(
    *,
    token: str,
    department: Callable[[str], DeptLike | None],
    version: str,
    pages_dir: Path = PAGES_DIR,
    avatars: Callable[[], str] | None = None,
) -> APIRouter:
    """The router of the pages: `/`, `/d/{dept}`, `/d/{dept}/library`, `/d/{dept}/raw` (the Raw AI chat), `/console` and `/favicon.ico`. `department` is `Services.department`; the pages
    are read from `pages_dir` (a parameter so tests run on a temp tree). `avatars` answers the team avatar style of this app profile (`Services.avatars`); it is asked on each view of
    Home and of a team page, the two pages that draw the team, so a change shows on the next load. Without it, or when it fails or answers anything unknown, the style is "classic"."""
    BootContext(page="home", token=token, version=version)  # a bad token fails at mount time, not at the first view
    pages = Path(pages_dir)
    cache = _PageCache()

    def style() -> str:
        if avatars is None:
            return "classic"
        try:
            chosen = avatars()
        except Exception:  # noqa: BLE001  (a look choice never stops a page)
            log.warning("the avatar style could not be read; serving the classic avatars", exc_info=True)
            return "classic"
        return chosen if chosen in AVATAR_STYLES else "classic"

    def serve(name: str, boot: BootContext, patch: Callable[[str], str] | None = None) -> Response:
        return _serve(cache, pages, name, boot, patch)

    def known_dept(raw: str) -> str | None:
        """`raw` when it passes the id rule and `Services.department` knows it, else None."""
        if is_url_id(raw) and department(raw) is not None:
            return raw
        return None

    def home(request: Request) -> Response:
        # Compatibility shim only: nothing generates `/?dept=<id>` any more. One unambiguous, known team is sent to its
        # page with the other parameters; anything else serves Home and ignores `dept`.
        asked = request.query_params.getlist("dept")
        dept = known_dept(asked[0]) if len(asked) == 1 else None
        if dept is not None:
            return _redirect(f"/d/{dept}/", _without_dept(request.url.query))
        links = getattr(request.app.state, "home_links", None)                          # the Work and Recipes entries: present only while their switches are on (DV-2b, DV-3b)
        return serve(HOME_PAGE, BootContext(page="home", token=token, version=version, avatars=style()), patch=(lambda html: add_home_links(html, links)) if links else None)

    def dept_slash(dept: str, request: Request) -> Response:
        return _redirect(f"/d/{quote(dept, safe=':')}/", request.url.query)

    def dept_page(dept: str) -> Response:
        row = department(dept) if is_url_id(dept) else None
        if row is None:
            return _not_found(dept)
        return serve(DEPT_PAGE, dept_boot(row, token=token, version=version, avatars=style()))

    def dept_library(dept: str) -> Response:
        # D141: the page that J2 serves at /library, under the team. The file is the team page's and J2's own script tells the two apart by
        # the path (SutraCtx.onLibrary), so the answer is the team page's answer, an unknown team's 404 included.
        return dept_page(dept)

    def dept_library_slash(dept: str, request: Request) -> Response:
        return _redirect(f"/d/{quote(dept, safe=':')}/library", request.url.query)

    def dept_raw(dept: str) -> Response:
        # The Raw AI chat debugger (raw_chat.js): the team page again, whose script opens the viewer full screen on this path; `?run=` picks the run.
        return dept_page(dept)

    def console() -> Response:
        return serve(CONSOLE_PAGE, BootContext(page="console", token=token, version=version))

    def favicon() -> Response:
        return Response(status_code=204)

    router = APIRouter()
    for path, endpoint, name in (
        ("/", home, "ui_home"),
        ("/d/{dept}", dept_slash, "ui_dept_redirect"),
        ("/d/{dept}/", dept_page, "ui_dept"),
        ("/d/{dept}/library", dept_library, "ui_dept_library"),
        ("/d/{dept}/library/", dept_library_slash, "ui_dept_library_redirect"),
        ("/d/{dept}/raw", dept_raw, "ui_dept_raw"),
        ("/console", console, "ui_console"),
        ("/favicon.ico", favicon, "ui_favicon"),
    ):
        # HEAD is explicit: FastAPI does not add it to a GET route
        router.add_api_route(path, endpoint, methods=["GET", "HEAD"], response_model=None, include_in_schema=False, name=name)
    return router


class _UiStatic(StaticFiles):
    """`StaticFiles` with the cache rule of the UI and no start-up failure for a missing directory."""

    async def check_config(self) -> None:
        # Starlette raises RuntimeError at the first request when the directory is missing. A broken install should
        # show as 404s (and the warning at mount time), not take the API down with a 500 on every asset.
        return None

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        vendor = path.split(os.sep, 1)[0] == "vendor"
        response.headers["Cache-Control"] = VENDOR_CACHE if vendor else ASSET_CACHE  # 200 and 304 alike
        if path.lower().endswith(".webp"):
            # the avatar portraits (img/avatars): Windows has no type for .webp unless a program registered one, and the answer would be application/octet-stream
            response.headers["Content-Type"] = "image/webp"
        return response


def mount_static(app: FastAPI, static_dir: Path = STATIC_DIR) -> None:
    """Serve `css/`, `js/`, `img/` and `vendor/` of `static_dir` at `/ui`. `StaticFiles` answers only GET and HEAD, refuses a
    path that leaves the directory and follows no symlink out of it."""
    static_dir = Path(static_dir)
    if not static_dir.is_dir():
        log.warning("the UI static directory %s does not exist: every /ui request will answer 404", static_dir)
    app.mount(STATIC_URL, _UiStatic(directory=static_dir, check_dir=False), name="ui")
