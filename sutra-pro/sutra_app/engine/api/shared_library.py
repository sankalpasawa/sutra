"""The central library's routes (D501). Sutra's own, not J2 rows: what `engine/shared_library.py` knows and does.

    GET  /api/shared-library?dept=          the Shared layer's status: {schema, connected, repo, folder, last_synced, last_ok, commit, error, counts,
                                            items: [{kind, key, name, version, author, state: "taken" | "shared" | "refused", why, local}]}.
                                            Reads only this computer's own record; it never reaches the network. D880 adds
                                            `after_run` (is sending a run's templates on) and `sent` (the last runs' records:
                                            {run, at, ok, pr, branch, note, refusal, sent, skipped}, oldest first; one passed on by hand has
                                            `by_hand` true and no run).
    POST /api/shared-library/sync?dept=     pulls the shared repository now, checks it and takes what passes; answers the new status
    POST /api/shared-library/share/check    {kind, ...}: what a share of one library item would send, and the cleaning check's findings. Nothing
                                            leaves this computer: {ok, kind, key, name, version, digest, files, left_out, findings, refusal, already, branch}
    POST /api/shared-library/share          {kind, ..., digest}: the same check again, then a branch and a pull request on the shared repository with
                                            the person's own GitHub login; `digest` is the one /check answered, so what is sent is what was seen.
                                            Adds {branch, pr, note}. Nothing is merged from here.

An item is named by its kind: "template" {artifact, section, slug, version}, "run-template" {id}, "program" {run, type} (a run of the asking
team). A share that is refused is 200 with `ok` false and `refusal` in plain words (the cleaning check's findings name a file, a line and
a rule, never what was found); only a body that is not JSON is 400.

The library is one for the whole app (D26), so the answer is the same for every team; `dept` is asked for like on every engine
route. The POST needs the token. Neither route ever fails for a reason of the shared repository: offline, without git or
without access the status says so in plain words (`error`) and holds what the last good pull left. No address set
(`<data>/shared-library.json`, or SUTRA_SHARED_LIBRARY): `connected` is false, nothing is pulled and the page shows nothing.
"""
import os

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from sutra_app import __version__

from .. import shared_auto, shared_library, shared_share
from .commands import read_json_body
from .ctx import build_ctx
from .reply import json_reply, to_response

__all__ = ["PATHS", "POSTS", "library_of", "add_routes"]

PATHS = ("/api/shared-library",)          # not `ROUTES`: that name is the J2 rows the traceability script reads
POSTS = ("/api/shared-library/sync", "/api/shared-library/share/check", "/api/shared-library/share")
REF_KEYS = ("artifact", "section", "slug", "version", "id", "run", "type")      # what names an item; nothing else of a body is read


def library_of(services) -> str:
    """The app's one library (paths.library_dir: `<data>/library`)."""
    return os.path.join(str(services.data_dir), "library")


def _with_sent(status: dict, services) -> dict:
    """The status with what D880 adds: is sending after a run on, and the last runs' records."""
    data = str(services.data_dir)
    return {**status, "after_run": shared_auto.enabled(data), "sent": shared_auto.sent(data)[-5:]}


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def status(request: Request, dept: str = Depends(dept_dep)) -> Response:
        return to_response(json_reply(_with_sent(shared_library.status(str(services.data_dir)), services)), services.redact)

    async def sync(request: Request, dept: str = Depends(dept_dep)) -> Response:
        got = await run_in_threadpool(shared_library.sync, str(services.data_dir), library_of(services))
        return to_response(json_reply(_with_sent(got, services)), services.redact)

    def share_route(action):
        def act(body: dict, dept: str) -> Response:
            ref = {k: body[k] for k in REF_KEYS if k in body}
            kw = {"data_dir": str(services.data_dir), "library": library_of(services), "runs_dir": build_ctx(services, dept).runs_dir,
                  "redact": services.redact, "made_with": __version__}
            if action == "check":
                got = shared_share.what(body.get("kind"), ref, **kw)
            else:
                got = shared_share.send(body.get("kind"), ref, body.get("digest"), **kw)
                if got.get("ok"):
                    shared_auto.by_hand(kw["data_dir"], got)
            return to_response(json_reply(got), services.redact)

        async def post(request: Request, dept: str = Depends(dept_dep)) -> Response:
            body = await read_json_body(request)
            if body is None:
                return to_response(json_reply({"error": "bad json"}, 400), services.redact)
            return await run_in_threadpool(act, body, dept)
        post.__name__ = "shared_library_share_" + action
        return post

    router.post("/api/shared-library/share/check", dependencies=[Depends(services.require_token)], response_class=Response)(share_route("check"))
    router.post("/api/shared-library/share", dependencies=[Depends(services.require_token)], response_class=Response)(share_route("send"))
    router.get("/api/shared-library", response_class=Response)(status)
    router.post("/api/shared-library/sync", dependencies=[Depends(services.require_token)], response_class=Response)(sync)
