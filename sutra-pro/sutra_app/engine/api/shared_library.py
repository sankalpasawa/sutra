"""The central library's routes (D481). Sutra's own, not J2 rows: what `engine/shared_library.py` knows and does.

    GET  /api/shared-library?dept=          the Shared layer's status: {schema, connected, repo, last_synced, last_ok, commit, error, counts,
                                            items: [{kind, key, name, version, author, state: "taken" | "shared" | "refused", why, local}]}.
                                            Reads only this computer's own record; it never reaches the network.
    POST /api/shared-library/sync?dept=     pulls the shared repository now, checks it and takes what passes; answers the new status

The library is one for the whole app (D26), so the answer is the same for every team; `dept` is asked for like on every engine
route. The POST needs the token. Neither route ever fails for a reason of the shared repository: offline, without git or
without access the status says so in plain words (`error`) and holds what the last good pull left. No address set
(`<data>/shared-library.json`, or SUTRA_SHARED_LIBRARY): `connected` is false, nothing is pulled and the page shows nothing.
"""
import os

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from .. import shared_library
from .reply import json_reply, to_response

__all__ = ["PATHS", "POSTS", "library_of", "add_routes"]

PATHS = ("/api/shared-library",)          # not `ROUTES`: that name is the J2 rows the traceability script reads
POSTS = ("/api/shared-library/sync",)


def library_of(services) -> str:
    """The app's one library (paths.library_dir: `<data>/library`)."""
    return os.path.join(str(services.data_dir), "library")


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def status(request: Request, dept: str = Depends(dept_dep)) -> Response:
        return to_response(json_reply(shared_library.status(str(services.data_dir))), services.redact)

    async def sync(request: Request, dept: str = Depends(dept_dep)) -> Response:
        got = await run_in_threadpool(shared_library.sync, str(services.data_dir), library_of(services))
        return to_response(json_reply(got), services.redact)

    router.get("/api/shared-library", response_class=Response)(status)
    router.post("/api/shared-library/sync", dependencies=[Depends(services.require_token)], response_class=Response)(sync)
