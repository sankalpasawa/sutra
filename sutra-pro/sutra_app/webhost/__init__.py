"""The web host: what serves the React app, and everything that does not go away with the old pages (D584).

It is the plug-in of `main.create_app` that comes after the old UI (`sutra_app.ui`, frozen legacy that D532 deletes): `mount(app, services)` installs the HTML error pages
(`errors.py`, for every UI) and, while SUTRA_WEBUI is on and the built app exists, serves the app at `/webui` (`webui.py`) through the one boot injector and the one
Content-Security-Policy (`boot.py`). The dependency runs one way: the old pages import this package, this package never imports `sutra_app.ui`, so deleting the old UI
touches nothing here (`docs/OLD-UI-DELETION.md` lists what goes and what stays; `tests/webhost/test_old_ui_independence.py` proves the direction).

`sutra_app/legacy_redirect.py` (the 307s from the old page addresses) stays beside this package: it reads only `boot.URL_ID_RE` and `boot.is_url_id`.
"""
from __future__ import annotations

from fastapi import FastAPI

from .boot import BootContext, BootMarkerError, csp_header, inline_script_hashes, render_page
from .errors import install_error_pages
from .webui import mount_webui, webui_built, webui_dist

__all__ = [
    "BootContext",
    "BootMarkerError",
    "csp_header",
    "inline_script_hashes",
    "install_error_pages",
    "mount",
    "mount_webui",
    "render_page",
    "webui_built",
    "webui_dist",
]


def mount(app: FastAPI, services) -> bool:
    """The plug-in call of the orchestrator's `create_app`. Always installs the HTML error pages (whichever UI is served); then, while `services.settings.webui` is on, serves the
    React app at `/webui` (False when the app has not been built: the old pages are then served as they were). Reads `settings.webui`, `settings.token` and `version`."""
    install_error_pages(app)
    if services.settings.webui:
        return mount_webui(app, services)
    return False
