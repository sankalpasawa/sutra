"""The scores and results Audit and the confidence judge wrote for a run (Sutra's own route, not a J2 row; D569).

    GET /api/audit-scores?dept=[&run=]     {"workflow": {"score", "gate", "passed"},
                                            "steps": [{"ref", "name", "score", "passed", "verdict", "items": [{"item", "verdict", "passed"}]}],
                                            "files": [{"path", "result", "passed", "items": [item numbers]}]}

Like every engine GET: `?dept=` names the team and `?run=` a saved run of it (else the team's current run), no token, text redacted by `to_response`.
A run id that is not one of the team's is 404 (`ctx.build_ctx`: the id's shape, the team's own list, a folder inside the team's `runs/`); a team with no
run, or a run with nothing scored, is 200 with `score: null` and empty lists. Every value is read from the run's own files (`engine/audit_scores.py`
says which) and the route only reads files: it starts no run, no chat turn and no model call.
"""
from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from .. import audit_scores
from .ctx import build_ctx, first_values
from .reply import json_reply, to_response

__all__ = ["PATHS", "add_routes"]

PATHS = ("/api/audit-scores",)          # not `ROUTES`: that name is the J2 rows the traceability script reads


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def scores(request: Request, dept: str = Depends(dept_dep)) -> Response:        # a plain def: FastAPI runs it in its thread pool
        body = audit_scores.read(build_ctx(services, dept, first_values(request).get("run")).dir)
        return to_response(json_reply(body.model_dump(mode="json")), services.redact)

    router.get(PATHS[0], response_class=Response)(scores)
