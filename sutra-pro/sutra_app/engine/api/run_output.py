"""The real-run result routes (Sutra's own, not J2 rows; patch P49, D464): what `engine/runout.py` kept of a real run.

    GET  /api/run-output?dept=&run=&id=                  the record `run_output/<id>.json` (run-output/1); 404 when there is none
    GET  /api/run-output/result?dept=&run=&id=&offset=&limit=
                                                         one part of the copied main result. A text result: JSON
                                                         {text, offset, next, size, eof, name}, at most `chunk_bytes` a call
                                                         (`run_output.json`), never half a character. A result that is not
                                                         text: its bytes, whole (it is at most 5 MB): a picture inline with its
                                                         own media type, anything else as a download
    GET  /api/run-output/result?...&download=1           the copied result as a download, whole
    GET  /api/run-output/view?dept=&run=&id=             the copied result as a page for a frame, at most `render_cap_bytes`: Markdown in
                                                         the document reader (D455, the same reader as Files; no Download menu: the
                                                         Result tab has its own), HTML as it is but under a policy that runs no
                                                         script and loads nothing from outside, an SVG as a picture; 404 otherwise
    POST /api/run-output/open     {id}  (?run= or run)   opens the result file with the computer's own program
    POST /api/run-output/folder   {id}  (?run= or run)   shows the result in its folder (the folder itself when there is no result)

`id` is a real-run receipt id (`rr-<workflow>-<n>`); an id of another shape is never looked up. The reads are like every
engine GET: `?dept=` names the team, `?run=` a saved run of it, else the team's current run; no token; text is redacted by
`to_response` (the copy was redacted when it was written, too). The two POST routes need the token. They take the folder
and the file from the run's own receipt row, never from the request, and `runout.target` decides: Open file only for a
kind of file on the list in `run_output.json`, never a folder or a file that may be executed; Show in folder always.
A refusal is 409 `{"ok": false, "error": "<plain words>"}`.
"""
import os
import subprocess

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

import base64
import html

from sutra_app import oslayer

from .. import doc_reader, runout
from .commands import read_json_body
from .ctx import build_ctx, first_values
from ..views import Reply
from .reply import SECURITY_HEADERS, json_reply, not_found, to_response

__all__ = ["PATHS", "POSTS", "PICTURES", "launch", "add_routes"]

PATHS = ("/api/run-output", "/api/run-output/result", "/api/run-output/view")          # not `ROUTES`: that name is the J2 rows the traceability script reads
POSTS = (("/api/run-output/open", "open"), ("/api/run-output/folder", "folder"))
PICTURES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"}      # shown inline; never SVG (it is text)
LAUNCH_TIMEOUT_S = 15
NO_SCRIPT_CSP = "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"      # a page a script wrote: shown, never run


def launch(argv) -> None:
    """Run the command `runout.target` gave (macOS `open`, Windows `explorer.exe`); it returns once the file or folder was handed over.
    The Explorer's exit code says nothing (it is 1 when the window opened), so only a start that fails is an error there. The path is
    always quoted for it, because it ends an unquoted one at a comma."""
    if oslayer.IS_WINDOWS:
        subprocess.Popen(f'{subprocess.list2cmdline(argv[:-1])} "{argv[-1]}"', stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, **oslayer.hidden_window_kwargs())
        return
    subprocess.run(argv, check=True, capture_output=True, timeout=LAUNCH_TIMEOUT_S)


def _file_name(name: str) -> str:
    return "".join(c if c.isalnum() or c in "._ -" else "_" for c in name)[:200] or "result"


def _binary(data: bytes, name: str, download: bool) -> Response:
    ctype = None if download else PICTURES.get(os.path.splitext(name)[1].lower())
    headers = {**SECURITY_HEADERS, "Cache-Control": "no-store", "Content-Type": ctype or "application/octet-stream",
               "Content-Security-Policy": "sandbox; default-src 'none'"}
    if ctype is None:
        headers["Content-Disposition"] = f'attachment; filename="{_file_name(name)}"'
    return Response(content=data, status_code=200, headers=headers)


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def record(request: Request, dept: str = Depends(dept_dep)) -> Response:
        q = first_values(request)
        rec = runout.load(build_ctx(services, dept, q.get("run")).dir, q.get("id"))
        if rec is None:
            raise not_found()
        return to_response(json_reply(rec), services.redact)

    def result(request: Request, dept: str = Depends(dept_dep)) -> Response:
        q = first_values(request)
        folder = build_ctx(services, dept, q.get("run")).dir
        download = q.get("download") == "1"
        if download:
            rec = runout.load(folder, q.get("id"))
            got = runout.whole(folder, rec) if rec else None
            if got is None:
                raise not_found()
            data, name, is_text = got
            return _binary(services.redact(data.decode("utf-8", "replace")).encode("utf-8") if is_text else data, name, True)
        got = runout.chunk(folder, q.get("id"), q.get("offset"), q.get("limit"))
        if got is None:
            raise not_found()
        if "bytes" in got:
            return _binary(got["bytes"], got["name"], False)
        rec = runout.load(folder, q.get("id"))
        return to_response(json_reply({**got, "name": os.path.basename(rec["main_result"]["path"])}), services.redact)

    def view(request: Request, dept: str = Depends(dept_dep)) -> Response:
        q = first_values(request)
        got = runout.page(build_ctx(services, dept, q.get("run")).dir, q.get("id"))
        if got is None:
            raise not_found()
        text = services.redact(got["text"])
        if got["kind"] == "doc":      # the reader's own script needs to run: the engine's usual frame policy (to_response)
            return to_response(Reply(200, doc_reader.reader_html(text, got["name"], None, name=""), "text/html"), services.redact)
        if got["kind"] == "drawing":      # an <img> never runs an SVG's scripts
            src = "data:image/svg+xml;base64," + base64.b64encode(text.encode("utf-8")).decode()
            text = ("<!doctype html><meta charset='utf-8'><body style='margin:0;display:grid;place-items:center;min-height:100vh'>"
                    f"<img src='{src}' alt='{html.escape(got['name'], quote=True)}' style='max-width:100%;height:auto'></body>")
        return Response(content=text.encode("utf-8"), status_code=200,
                        headers={**SECURITY_HEADERS, "Cache-Control": "no-store", "Content-Type": "text/html; charset=utf-8",
                                 "Content-Security-Policy": NO_SCRIPT_CSP})

    router.get("/api/run-output/view", response_class=Response)(view)
    router.get("/api/run-output", response_class=Response)(record)
    router.get("/api/run-output/result", response_class=Response)(result)

    for path, action in POSTS:
        def make(action=action):
            def act(body: dict, dept: str, run) -> Response:
                folder = build_ctx(services, dept, body.get("run") if isinstance(body.get("run"), str) else run).dir
                try:
                    launch(runout.target(folder, body.get("id"), action))
                except runout.Refused as e:
                    return to_response(json_reply({"ok": False, "error": str(e)}, 409), services.redact)
                except (OSError, subprocess.SubprocessError):
                    return to_response(json_reply({"ok": False, "error": "The computer could not open it."}, 409), services.redact)
                return to_response(json_reply({"ok": True}), services.redact)

            async def post(request: Request, dept: str = Depends(dept_dep)) -> Response:
                body = await read_json_body(request)
                if body is None:
                    return to_response(json_reply({"error": "bad json"}, 400), services.redact)
                return await run_in_threadpool(act, body, dept, first_values(request).get("run"))
            post.__name__ = "run_output_" + action
            return post
        router.post(path, dependencies=[Depends(services.require_token)], response_class=Response)(make())
