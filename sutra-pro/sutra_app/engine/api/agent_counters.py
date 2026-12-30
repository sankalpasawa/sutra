"""What the function agents did, as counts, read from the run's own files (Sutra's own route, not a J2 row; D578).

    GET /api/agent-counters?dept=[&run=]     {"identity":   {"charter_items", "questions", "conflicts_decided"},
                                              "adaptation": {"workflows_planned", "fixes_proposed", "assumptions"},
                                              "audit":      {"rounds", "sent_back"}}

Like every engine GET: `?dept=` names the team and `?run=` a saved run of it (else the team's current run), no token, text redacted by `to_response`.
A run id that is not one of the team's is 404 (`ctx.build_ctx`: the id's shape, the team's own list, a folder inside the team's `runs/`); a team with no
run is 200 with every count null. A count the run's files do not hold is null and is never drawn (D550). Every value is read from the run's own files
(`engine/agent_counters.py` says which) and the route only reads files: it starts no run, no chat turn and no model call.
"""
from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from .. import agent_counters
from .ctx import build_ctx, first_values
from .reply import json_reply, to_response

__all__ = ["PATHS", "add_routes"]

PATHS = ("/api/agent-counters",)          # not `ROUTES`: that name is the J2 rows the traceability script reads


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def counters(request: Request, dept: str = Depends(dept_dep)) -> Response:        # a plain def: FastAPI runs it in its thread pool
        body = agent_counters.read(build_ctx(services, dept, first_values(request).get("run")).dir)
        return to_response(json_reply(body.model_dump(mode="json")), services.redact)

    router.get(PATHS[0], response_class=Response)(counters)
