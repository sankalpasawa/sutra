"""Serve the built React UI at /webui — the default UI wherever a built app is installed (D566). Moved out of `sutra_app/ui` by D584; the behaviour is the same.

ON (SUTRA_WEBUI, which `Settings.load` defaults to on beside an installed build; SUTRA_WEBUI=0 turns it off): /webui serves the React app's index.html through the same boot
injector and per-page CSP as every other page (the launch token rides the X-Sutra-Token header, no cookie — D81/D82), and /webui/<hashed asset> serves its JS, CSS and
self-hosted fonts. The Electron shell loads /webui instead of / when the flag is on (desktop/src/main.js). OFF: `mount_webui` is never called and the old static-HTML UI
is served as it was. Where the built app is read from is `sutra_app.config.webui_dist`: SUTRA_WEBUI_DIST, else the checkout's `webui/dist`, else the copy a wheel holds.
"""
from __future__ import annotations

import logging
from pathlib import Path

from fastapi import APIRouter, FastAPI
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

from ..config import webui_dist as _webui_dist
from .boot import PAGE_HEADERS, BootContext, BootMarkerError, csp_header, inline_script_hashes, render_page

log = logging.getLogger("sutra_app.webhost.webui")

_MOUNTED = "sutra_webhost_webui_mounted"
_BASE = "/webui"


def webui_dist() -> Path:
    """Where the built app lives: `sutra_app.config.webui_dist` over the real environment (SUTRA_WEBUI_DIST, the checkout's build, the wheel's copy)."""
    return _webui_dist()


def webui_built() -> bool:
    """Whether the built React app exists: the test `mount_webui` makes, and the one `main.create_app` makes before it lets the old page addresses redirect into it."""
    return (webui_dist() / "index.html").is_file()


class _WebuiStatic(StaticFiles):
    """The built assets: no start-up failure for a missing directory, and the hashed
    files (assets/, fonts/) are immutable so they cache hard."""

    async def check_config(self) -> None:
        return None

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        head = path.split("/", 1)[0]
        response.headers["Cache-Control"] = "max-age=31536000, immutable" if head in ("assets", "fonts") else "no-cache"
        return response


def mount_webui(app: FastAPI, services) -> bool:
    """Serve the React app at /webui. `sutra_app.webhost.mount` calls this only while SUTRA_WEBUI
    is on. Returns whether it mounted (False when the app has not been built: the old
    pages are then served as they were). A second call adds nothing."""
    if getattr(app.state, _MOUNTED, False):
        return False
    dist = webui_dist()
    index = dist / "index.html"
    if not index.is_file():
        log.warning("SUTRA_WEBUI is on but the built app is missing (%s); build it with `npm --prefix webui run build`", index)
        return False

    boot = BootContext(page="home", token=services.settings.token, version=services.version)

    def serve_index() -> Response:
        raw = index.read_text("utf-8")
        try:
            html = render_page(raw, boot)
        except BootMarkerError:
            log.warning("the built index.html has no boot marker; serving it without the launch token")
            html = raw
        csp = csp_header(inline_script_hashes(html))
        return HTMLResponse(html, headers={**PAGE_HEADERS, "Content-Security-Policy": csp})

    def to_slash() -> Response:
        # the built index uses relative asset URLs, so it must be served at /webui/
        return RedirectResponse(_BASE + "/", status_code=307)

    router = APIRouter()
    router.add_api_route(_BASE, to_slash, methods=["GET", "HEAD"], response_model=None, include_in_schema=False, name="ui_webui_redirect")
    router.add_api_route(_BASE + "/", serve_index, methods=["GET", "HEAD"], response_model=None, include_in_schema=False, name="ui_webui")
    app.include_router(router)
    app.mount(_BASE, _WebuiStatic(directory=str(dist), check_dir=False), name="webui")
    setattr(app.state, _MOUNTED, True)
    log.info("SUTRA_WEBUI on: serving the React app from %s at %s", dist, _BASE)
    return True
