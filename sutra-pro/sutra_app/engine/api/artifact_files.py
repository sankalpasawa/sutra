"""An artifact's own routes on the library page (D500). Sutra's own, not J2's.

    GET  /api/artifact/program?dept=&run=&type=   what the run recorded about the program it built (views.program_view,
                                                  engine/program_facts.py: names only). Asked when a program's detail opens,
                                                  so the catalog list reads no receipts. 404 when there is none.
                                                  The folder it ran in is shown relative to the team's working folder
                                                  (connectors/workdir.py), else from `~`.
    POST /api/artifact/open     {name, run}       opens one file of a run's artifact with the computer's own program
    POST /api/artifact/folder   {name, run}       shows that file in its folder

Like every engine GET: `?dept=` names the team, no token, text redacted by `to_response`. `run` is a run of that team only.

The two POST routes need the token. `name` only picks a file out of the run's OWN list of files: the path comes from that
list (`views.served_inside`, the check the file viewer's `/api/artifact` uses), never from the request, and a file whose
real place (links followed) is outside the run folder, or that is a link or has one in its path, is refused (checked again by `runout.file_command(root=)` right before the command is made). `runout.file_command` then decides, as it does for a real
run's result: Open file only for a kind of file on the list in `run_output.json`, never a folder or a file that may be
executed; Show in folder for any file of the run. A refusal is 409 `{"ok": false, "error": "<plain words>"}`.
"""
import os
import subprocess

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from sutra_app.connectors.workdir import WorkFolder

from .. import runout, views
from . import run_output
from .commands import read_json_body
from .ctx import build_ctx, first_values
from .reply import json_reply, to_response

__all__ = ["PATHS", "POSTS", "NOT_A_FILE", "team_folder", "add_routes"]

PATHS = ("/api/artifact/program",)          # not `ROUTES`: that name is the J2 rows the traceability script reads
POSTS = (("/api/artifact/open", "open"), ("/api/artifact/folder", "folder"))
NOT_A_FILE = "This is not a file of this run that can be opened from here."


def team_folder(services, dept: str):
    """The team's working folder, read the way the engine host reads it for a run (host/loop.py): the team's own folder when it has one,
    else the app-wide one; None when there is none or it cannot be used now. A real run works in this folder, so the program view shows
    the run's folder relative to it."""
    try:
        got = WorkFolder(services.data_dir).team_grant(dept)
    except Exception:  # noqa: BLE001  an unreadable store is "no folder", never a failed page
        return None
    return str(got) if got else None


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def program(request: Request, dept: str = Depends(dept_dep)) -> Response:
        return to_response(views.program_view(build_ctx(services, dept), first_values(request), project=team_folder(services, dept)), services.redact)

    router.get("/api/artifact/program", response_class=Response)(program)

    for path, action in POSTS:
        def make(action=action):
            def act(body: dict, dept: str, run) -> Response:
                folder = build_ctx(services, dept, body.get("run") if isinstance(body.get("run"), str) else run).dir
                name = body.get("name")
                listed = views.served_inside(folder, name) if folder and os.path.isdir(folder) and isinstance(name, str) else None
                try:
                    if not listed:
                        raise runout.Refused(NOT_A_FILE)
                    base = os.path.realpath(folder)      # the folder only: the file's own name is not resolved here (a link there would be followed twice, once by the check above and once by whatever opens it)
                    run_output.launch(runout.file_command(os.path.join(base, os.path.relpath(listed, folder)), action, root=base))      # the one launcher: a test stubs it there; `root=`: refused once more, right before, if the name has become a link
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
            post.__name__ = "artifact_" + action
            return post
        router.post(path, dependencies=[Depends(services.require_token)], response_class=Response)(make())
