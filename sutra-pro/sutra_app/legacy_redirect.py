"""Old page addresses -> the React app (server side). Used only while the React app is really served.

The old server-rendered pages (`/`, `/d/<team>/...`, `/console`, `/work`, `/recipes`, `/p/<id>`) stay in the repo for a build without the React bundle. While `SUTRA_WEBUI` is on
(the default wherever a built app is installed, D566) and the built app's `index.html` exists, `main.create_app` includes `build_router()` BEFORE the plugin loop (routes match first-come), so every one of those addresses answers
`307` to the matching `/webui/#/...` route and a bookmark, an Electron link or `sutra-pro open` can never land on the old, light page. With the switch off, or the bundle missing, this
module is not included and the old pages answer exactly as before.

`legacy_target` is the whole table, a pure function. The `Location` is built from constants and validated pieces only: ids go through `quote(..., safe=":")`, a parameter that fails its rule
is DROPPED (never echoed), and no host, scheme or `//` can appear. `/ui/*`, `/api/*`, `/site/*`, `/file/*`, `/doc/*`, `/view`, `/favicon.ico` and `/webui/*` are not here: they are
data and asset routes (the React app still reads `/view`, `/site` and `/file` in sandboxed frames).
"""
from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from urllib.parse import parse_qs, quote

from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException

from sutra_app.engine.api.ctx import RUN_PARAM_RE
from sutra_app.ops.api import FN_TABS
from sutra_app.webhost.boot import URL_ID_RE, is_url_id

__all__ = ["legacy_target", "build_router", "REDIRECT_STATUS", "REDIRECT_HEADERS"]

REDIRECT_STATUS = 307                                          # not 308: a cached permanent redirect would strand a later run with the switch off
REDIRECT_HEADERS = {"Cache-Control": "no-store"}
_BASE = "/webui/"
_RUN = re.compile(RUN_PARAM_RE)
_PROJECT = re.compile(r"prj_[0-9a-f]{12}")
_CHANGE = re.compile(r"[0-9]{1,9}")
_SETTINGS_GROUPS = frozenset({"connectors", "models", "workdir", "usage", "limits", "notices", "recurring", "notes", "engine", "appearance", "about"})
_AGENT_OF_TAB = {tab: fn for fn, tab in FN_TABS.items()}      # ?tab=charter -> ?agent=identity, the inverse of the ops table

_TEAM_PAGE = re.compile(r"/d/([^/]+)/?")
_TEAM_LIBRARY = re.compile(r"/d/([^/]+)/library/?")
_TEAM_RAW = re.compile(r"/d/([^/]+)/raw")
_PROJECT_PAGE = re.compile(r"/p/([^/]+)")

Query = Mapping[str, Sequence[str]]
Pairs = Sequence[tuple[str, str]]


def _one(query: Query, key: str) -> str | None:
    """The value of `key` when it was given exactly once, else None (an ambiguous parameter is no parameter)."""
    values = query.get(key) or ()
    return values[0] if len(values) == 1 else None


def _valid(query: Query, key: str, ok: Callable[[str], bool]) -> str | None:
    value = _one(query, key)
    return value if value is not None and ok(value) else None


def _loc(route: str, pairs: Pairs = ()) -> str:
    """`/webui/#<route>?<pairs>`: pairs in the given order, values quoted, a pair with no value left out."""
    kept = [(key, value) for key, value in pairs if value]
    tail = "?" + "&".join(f"{key}={quote(value, safe=':')}" for key, value in kept) if kept else ""
    return f"{_BASE}#{route}{tail}"


def _team(dept: str) -> str:
    return "/team/" + quote(dept, safe=":")


def _home(query: Query) -> str:
    dept = _valid(query, "dept", is_url_id)
    if dept is not None:                                        # the old `/?dept=<d>` shim went to the team's page with the other parameters
        return _team_page(dept, {key: value for key, value in query.items() if key != "dept"})
    pane = _one(query, "pane")
    node = _valid(query, "node", lambda v: URL_ID_RE.fullmatch(v) is not None)
    change = _valid(query, "change", lambda v: _CHANGE.fullmatch(v) is not None)
    if pane == "org":
        return _loc("/agent-org")
    if pane == "settings":
        return _loc("/settings", [("group", _valid(query, "group", _SETTINGS_GROUPS.__contains__) or "")])
    if pane == "chart" or (pane != "graph" and pane != "org" and node is None and change is not None):
        return _loc("/agent-org", [("change", change or ""), ("view", "chart")])
    if pane == "graph" or node is not None:
        return _loc("/agent-org", [("node", node or "")])
    return _BASE


def _team_page(dept: str, query: Query) -> str:
    if _one(query, "view") == "detail":
        tab = _one(query, "tab")
        if tab in _AGENT_OF_TAB:
            return _loc(_team(dept), [("agent", _AGENT_OF_TAB[tab])])
        if tab == "library":
            return _loc("/library", [("team", dept), ("tab", "catalog")])
        if tab == "graph":
            return _loc("/agent-org")
        if tab == "orgchart":
            return _loc("/agent-org", [("view", "chart")])
        return _loc(_team(dept), [("tab", "how")])
    return _loc(_team(dept), [("run", _valid(query, "run", lambda v: _RUN.fullmatch(v) is not None) or "")])


def _library(dept: str, query: Query) -> str:
    tab = {"artifacts": "catalog"}.get(_one(query, "view") or "")      # D785 (F1): the Templates tab went; the old address opens the Library (Skills)
    return _loc("/library", [("team", dept), ("tab", tab or "")])


def legacy_target(path: str, query: Query) -> str | None:
    """The `Location` an old page address redirects to, or None when `path` is not an old page address or its id fails the rule (the router answers 404, as the old route does).
    `query` is `urllib.parse.parse_qs` of the query string. No I/O."""
    if path == "/":
        return _home(query)
    if path == "/console":
        return _loc("/logs")
    if path in ("/work", "/recipes"):
        return _loc(path)
    found = _PROJECT_PAGE.fullmatch(path)
    if found:
        return _loc("/project/" + found.group(1)) if _PROJECT.fullmatch(found.group(1)) else None
    for pattern, build in ((_TEAM_LIBRARY, _library), (_TEAM_RAW, None), (_TEAM_PAGE, _team_page)):
        found = pattern.fullmatch(path)
        if found is None:
            continue
        dept = found.group(1)
        if not is_url_id(dept):
            return None
        if build is None:
            return _loc("/raw", [("run", _valid(query, "run", lambda v: _RUN.fullmatch(v) is not None) or ""), ("team", dept)])
        return build(dept, query)
    return None


def build_router(*, work: bool = False, recipes: bool = False, projects: bool = False) -> APIRouter:
    """GET and HEAD of every old page address that exists in this app. `/work`, `/recipes` and `/p/{id}` are old pages only while their switches are on (SUTRA_WORK_V1, SUTRA_RECIPES_V1,
    SUTRA_NODES_V1): with one off, that address stays a 404, as today. An address with an id that fails its rule answers 404."""

    def redirect(request: Request) -> Response:
        target = legacy_target(request.scope["path"], parse_qs(request.url.query))
        if target is None:
            raise StarletteHTTPException(status_code=404)
        return RedirectResponse(target, status_code=REDIRECT_STATUS, headers=REDIRECT_HEADERS)

    paths = ["/", "/d/{dept}", "/d/{dept}/", "/d/{dept}/library", "/d/{dept}/library/", "/d/{dept}/raw", "/console"]
    if work:
        paths.append("/work")
    if recipes:
        paths.append("/recipes")
    if projects:
        paths.append("/p/{project_id}")
    router = APIRouter()
    for path in paths:
        # HEAD is explicit: FastAPI does not add it to a GET route
        router.add_api_route(path, redirect, methods=["GET", "HEAD"], response_model=None, include_in_schema=False, name="legacy_redirect" + path.replace("/", "_"))
    return router
