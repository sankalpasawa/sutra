"""The one origin a website step's page is checked from, and the Chrome flags that keep the page inside it (D612, P143, review round 7).

`j2_check` renders a page a builder wrote in the owner's own headless Chrome. That Chrome is outside the OS sandbox, and the page is code the builder wrote. It used to be a `file://` page, and a page on a
`file://` origin may load any other file the owner can read as a script, a stylesheet, an image or a frame: `<script src="file:///<home>/.x/config.js">` ran the owner's file, its globals were readable, and
`new Image().src = "http://..."` sent them out (a loopback listener received them, for a quoted `.env` as well). So the page is now loaded from a web origin of the check's own:

    the page and its folder     served here, over HTTP on the loopback address, under a path nobody can guess (`/<token>/`). The server opens a file of the builder's folder with `linksafe` (no link in any
                                part of the path, a regular file only, never a file over the step's byte limit), so a link in the folder is not a way to a file outside it.
    every other address         Chrome is told to resolve no name but the page's own (`--host-resolver-rules`: the page's host maps to this server's port, everything else is "not found", a name and an IP
                                literal alike, so the owner's own Sutra server on another loopback port is out of reach as well), to use no proxy (a proxy would resolve the names itself), and to use no UDP
                                (`--webrtc-ip-handling-policy`: a TURN or STUN request to an IP literal carries the page's text).
    `file:` subresources        Chrome itself refuses a `file:` URL from a page on a web origin, for every kind of subresource (script, stylesheet, image, frame, `@import`, `url()` in CSS, font, module): nothing
                                here lists a tag. The page's own `<base href="file://<folder>/">` (the folder of a built site, `with_base`) is rewritten to the served folder.

A page can also ask Chrome to SAVE a file (`<a download>` on a Blob): the profile of each check is told to block every download (`keep_downloads_out`, review round 9).

What this does not do: a page can still reach its own origin (its own files and the folder above), and a hostile page can use the CPU of the machine for the time the check allows. A page that names an `https://`
script or font (a CDN) no longer gets it, so the check reports it as the error it would be for a visitor with no network: the owner's page should not depend on one (`external_resources` lists them).
"""
from __future__ import annotations

import contextlib
import http.server
import json
import mimetypes
import os
import re
import secrets
import threading
import urllib.parse
from collections.abc import Iterator
from typing import Optional

from sutra_app import linksafe

__all__ = ["HOST", "Origin", "keep_downloads_out", "serving"]

HOST = "j2page.localhost"      # the page's own name: Chrome maps it to the loopback server and resolves no other name. A name under `.localhost` (reserved, never a real address) is a SECURE CONTEXT over http, as the `file:` page was and the visitor's https page is: on any other name `crypto.randomUUID`, `crypto.subtle` and the clipboard are missing and a correct page fails its check
_BLOCK = 1 << 16
_FILE_BASE = re.compile(r"""<base\b[^>]*\bhref\s*=\s*(?:"\s*file:[^"]*"|'\s*file:[^']*'|file:[^\s>]*)[^>]*>""", re.I)


class Origin:
    """The server of one page check: `put` the files of the page (in memory), `url` names one, `flags` are the Chrome flags that keep the page in it, `localize` makes a page's file base the served folder."""

    def __init__(self, folder: Optional[str], max_bytes: Optional[int]):
        self.folder = os.path.realpath(folder) if folder else None
        self.max_bytes = max_bytes
        self.token = secrets.token_urlsafe(16)
        self.files: dict[str, bytes] = {}
        self.served: list[str] = []      # what was asked for and given, for a test to read
        owner = self

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.0"

            def do_GET(self) -> None:
                owner._get(self)

            def log_message(self, *args) -> None:
                pass
        self._server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._server.daemon_threads = True
        self.port = self._server.server_address[1]
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)

    # ---- what a check asks of it ----------------------------------------------------------------------------------------
    def put(self, name: str, text) -> None:
        self.files[name] = text if isinstance(text, bytes) else str(text).encode("utf-8")

    def url(self, name: str = "") -> str:
        return f"http://{HOST}/{self.token}/{name}"

    @property
    def site(self) -> str:
        """The address of the served folder, with its closing slash: what a page's `<base>` names."""
        return self.url("site/")

    @property
    def flags(self) -> list[str]:
        return [f"--host-resolver-rules=MAP {HOST} 127.0.0.1:{self.port}, MAP * ~NOTFOUND", "--no-proxy-server", "--webrtc-ip-handling-policy=disable_non_proxied_udp"]

    def localize(self, page: str) -> str:
        """`page` with each `<base href="file:...">` replaced by the served folder when there is one, and removed when there is none (a page cannot choose which folder of the owner's is served)."""
        return _FILE_BASE.sub(f'<base href="{self.site}">' if self.folder else "", page)

    # ---- the server -----------------------------------------------------------------------------------------------------
    def _answer(self, handler: http.server.BaseHTTPRequestHandler, status: int, body: bytes = b"", kind: str = "text/plain") -> None:
        handler.send_response(status)
        handler.send_header("Content-Type", kind)
        handler.send_header("Content-Length", str(len(body)))
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()
        handler.wfile.write(body)

    def _get(self, handler: http.server.BaseHTTPRequestHandler) -> None:
        path = urllib.parse.unquote(urllib.parse.urlsplit(handler.path).path)
        prefix = f"/{self.token}/"
        if not path.startswith(prefix):
            return self._answer(handler, 404)
        name = path[len(prefix):]
        if name in self.files:
            self.served.append(name)
            return self._answer(handler, 200, self.files[name], _kind(name))
        if self.folder is None or not name.startswith("site/"):
            return self._answer(handler, 404)
        rel = name[len("site/"):]
        parts = rel.split("/")
        if not rel or "\x00" in rel or "\\" in rel or any(p in ("", ".", "..") for p in parts):
            return self._answer(handler, 404)
        sent = False
        try:
            with linksafe.open_regular(self.folder, os.path.join(self.folder, *parts)) as (source, status):
                if self.max_bytes is not None and status.st_size > self.max_bytes:
                    return self._answer(handler, 413)      # a shell can make a sparse file of any size: the step's byte limit is the most the page may be given of one file
                handler.send_response(200)
                handler.send_header("Content-Type", _kind(rel))
                handler.send_header("Content-Length", str(status.st_size))
                handler.send_header("Cache-Control", "no-store")
                handler.end_headers()
                sent = True
                self.served.append(name)
                left = status.st_size
                while left > 0:
                    block = source.read(min(_BLOCK, left))
                    if not block:
                        break
                    handler.wfile.write(block)
                    left -= len(block)
        except OSError:
            if not sent:      # a link in the path, a pipe, a file that is not there: not found (and never the file a link names)
                self._answer(handler, 404)

    def start(self) -> None:
        self._thread.start()

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()


def _kind(name: str) -> str:
    kind = mimetypes.guess_type(name)[0] or "application/octet-stream"
    return kind + "; charset=utf-8" if kind.startswith("text/") or kind in ("application/javascript", "application/json") else kind


# Chrome's `download_restrictions` value for "block every download" (its DownloadRestrictions setting).
_BLOCK_ALL_DOWNLOADS = 3


def keep_downloads_out(profile: str) -> None:
    """Writes the preferences of the throwaway `profile` of a check before Chrome starts (D612, review round 9): every download is blocked, and the folders Chrome would save a download or a page to are inside
    the profile, which is removed after the run. Without them a page that clicked `<a download=NAME>` on a Blob wrote a file it named and filled into the owner's own `~/Downloads`. An iframe `sandbox`
    attribute would not stop it: the page shares an origin with its wrapper."""
    inside = os.path.join(profile, "page-downloads")
    prefs = {"download_restrictions": _BLOCK_ALL_DOWNLOADS, "download": {"default_directory": inside, "prompt_for_download": False}, "savefile": {"default_directory": inside}}
    os.makedirs(os.path.join(profile, "Default"), exist_ok=True)
    with open(os.path.join(profile, "Default", "Preferences"), "w", encoding="utf-8") as handle:
        json.dump(prefs, handle)


@contextlib.contextmanager
def serving(folder: Optional[str] = None, max_bytes: Optional[int] = None) -> Iterator[Origin]:
    """The origin for one check: `folder` is the builder's folder of the page (None: the page has none), `max_bytes` the most one file of it may be (the step's own byte limit)."""
    origin = Origin(folder, max_bytes)
    origin.start()
    try:
        yield origin
    finally:
        origin.close()
