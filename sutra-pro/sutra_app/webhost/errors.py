"""The HTML error pages (GAP-CONSOLE), moved out of the old UI package by D584.

A request whose `Accept` starts with `text/html` that would be answered 404 or 500 gets a small page (the app name, the request id, a link Home, the log
path) instead of the JSON envelope; every other request keeps the envelope. `install_error_pages` is the one call of this module that receives the app: the
host's `mount` makes it, whatever UI is served, so these pages never depended on the old pages and do not go with them.
"""
from __future__ import annotations

import html as html_lib
import inspect
import logging

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import HTMLResponse, PlainTextResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .boot import PAGE_HEADERS, csp_header

log = logging.getLogger("sutra_app.webhost.errors")

APP_NAME = "Sutra Pro"

_ERROR_HTML = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>{title} - {app}</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:36rem;padding:2rem 1.5rem}
h1{margin:0 0 .25rem;font-size:1.25rem}
.app{margin:0 0 1rem;opacity:.7;font-size:.875rem}
dl{margin:1rem 0;font-size:.875rem}
dt{margin-top:.5rem;opacity:.7}
dd{margin:0;overflow-wrap:anywhere}
a{color:inherit}
</style>
</head>
<body>
<main>
<p class="app">{app}</p>
<h1>{title}</h1>
<p>{message}</p>
<dl>
<dt>Request id</dt><dd><code>{request_id}</code></dd>
<dt>Log file</dt><dd><code>{log_path}</code></dd>
</dl>
<p><a href="/">Home</a></p>
</main>
</body>
</html>
"""
_ERROR_TEXT = {
    404: ("Not found", "There is nothing at {path}."),
    500: ("Something went wrong", "The app hit an unexpected error. The log file below holds the details."),
}


def wants_html(request: Request) -> bool:
    """A browser navigation: the `Accept` header starts with `text/html`."""
    return request.headers.get("accept", "").lstrip().lower().startswith("text/html")


def _shown(text: str, limit: int = 80) -> str:
    return "".join(ch if ch.isprintable() else "\ufffd" for ch in text[:limit]) + ("..." if len(text) > limit else "")


def error_page(request: Request, status_code: int) -> HTMLResponse:
    """The HTML page of a 404 or 500: the app name, the request id of this request, a link Home and the log file's path. Everything that
    came from the request is cut, made printable and escaped; the page has no script."""
    title, message = _ERROR_TEXT[status_code]
    services = getattr(request.app.state, "services", None)
    log_path = getattr(getattr(services, "settings", None), "log_path", None)
    fields = {
        "app": APP_NAME,
        "title": title,
        "message": message.replace("{path}", "<code>" + html_lib.escape(_shown(request.url.path)) + "</code>"),
        "request_id": html_lib.escape(str((request.scope.get("state") or {}).get("request_id") or "-")),
        "log_path": html_lib.escape(str(log_path) if log_path is not None else "not available"),
    }
    page = _ERROR_HTML
    for name, value in fields.items():
        page = page.replace("{" + name + "}", value)
    return HTMLResponse(page, status_code=status_code, headers={**PAGE_HEADERS, "Content-Security-Policy": csp_header([])})


async def _answer(handler, request: Request, exc: Exception):
    result = handler(request, exc)
    return await result if inspect.isawaitable(result) else result


def install_error_pages(app: FastAPI) -> bool:
    """Wrap every exception handler of `app` (and add the two a plain app lacks: the framework's HTTP errors and the catch-all) so that a
    browser navigation (`Accept: text/html`) that the handler answered 404 or 500 gets `error_page`; the handler still runs first, so
    it logs and redacts as before, and every other request keeps the answer it had. A second call changes nothing."""
    if getattr(app.state, "sutra_error_pages", False):
        return False
    app.state.sutra_error_pages = True
    handlers = app.exception_handlers
    handlers.setdefault(StarletteHTTPException, http_exception_handler)

    async def unexpected(request: Request, exc: Exception):
        log.error("unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return PlainTextResponse("Internal Server Error", status_code=500)

    handlers.setdefault(Exception, unexpected)

    def wrap(handler):
        async def wrapped(request: Request, exc: Exception):
            response = await _answer(handler, request, exc)
            if wants_html(request) and getattr(response, "status_code", None) in _ERROR_TEXT:
                return error_page(request, response.status_code)
            return response
        return wrapped

    for key in list(handlers):
        handlers[key] = wrap(handlers[key])
    return True
