"""The Raw AI chat routes: the debugger's list of a run's AI calls, one call, and the live tail of its agents.

    GET /api/calls?dept=&run=&offset=&limit=&q=&fn=&order=new   `rawchat.call_list` of the run: metadata and previews only. `project` is {name, deleted}: the calls
                                                   of a deleted team stay readable
    GET /api/call?dept=&run=&id=                   one call in full (J2's row 5, the view `call`)
    GET /api/agent-live?dept=&run=                 `rawchat.live_tail` of the run: what each working agent has written so far

All read like every J2 GET: `?dept=` names the team (400, 404 as J2's routes), `?run=` a saved run of that team, else the team's current
run, else idle (empty answers). Reads need no token, as every GET of the engine. Secrets are taken out as in the session feed
(`scrub_value`: the values the app knows and everything that has the shape of a key), on the data and before anything is cut.
"""
import json
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from .. import rawchat, views
from .ctx import build_ctx, first_values
from .reply import json_reply, to_response

__all__ = ["PATHS", "ROUTES", "add_routes"]

ROUTES = (("/api/call", "call"),)                  # J2's row (path, view), as the traceability script reads it
PATHS = ("/api/calls", "/api/agent-live")          # Sutra's own


def _folder(ctx):
    return ctx.dir if ctx.dir else None


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def scrub(data: Any) -> Any:
        from sutra_app.orchestrator.session_feed.clean import scrub_value
        return scrub_value(data, getattr(services.redact, "scrub", None))

    def calls(request: Request, dept: str = Depends(dept_dep)) -> Response:
        q = first_values(request)
        ctx = build_ctx(services, dept, q.get("run"))
        body = rawchat.call_list(_folder(ctx), q.get("offset"), q.get("limit"), q.get("q", ""), q.get("fn", ""), q.get("order") == "new", scrub)
        row = services.department(dept)
        body.update(project={"name": row.name, "deleted": bool(getattr(row, "archived", False))}, run=ctx.run_id or "", mode=ctx.mode, live=ctx.mode == "live" and bool(ctx.alive))
        return to_response(json_reply(body), services.redact)

    def call(request: Request, dept: str = Depends(dept_dep)) -> Response:
        q = first_values(request)
        reply = views.call(build_ctx(services, dept, q.get("run")), q)
        return to_response(json_reply(scrub(json.loads(reply.body)), reply.code), services.redact)

    def agent_live(request: Request, dept: str = Depends(dept_dep)) -> Response:
        q = first_values(request)
        ctx = build_ctx(services, dept, q.get("run"))
        body = rawchat.live_tail(_folder(ctx), scrub)
        body.update(run=ctx.run_id or "", live=ctx.mode == "live" and bool(ctx.alive))
        return to_response(json_reply(body), services.redact)

    router.get("/api/calls", response_class=Response)(calls)
    router.get("/api/call", response_class=Response)(call)
    router.get("/api/agent-live", response_class=Response)(agent_live)
