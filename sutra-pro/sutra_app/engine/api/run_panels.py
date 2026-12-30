"""One workflow of a run in detail, and what the team decided without asking (Sutra's own routes, not J2 rows; D896).

    GET /api/workflow?dept=&id=W-3[&run=]    `run_panels.workflow`; 404 for a workflow that the run does not have
    GET /api/decisions?dept=[&run=]          `run_panels.decisions`
    GET /api/your-file?dept=&name=[&run=]    `run_panels.yours`; 404 for a file that was not changed in the project folder

Like every engine GET: `?dept=` names the team, `?run=` a saved run of it, no token, text redacted by `to_response`. They read files only.
"""
from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from .. import run_panels
from .ctx import build_ctx, first_values
from .reply import json_reply, to_response

__all__ = ["PATHS", "add_routes"]

PATHS = ("/api/workflow", "/api/decisions", "/api/your-file")          # not `ROUTES`: that name is the J2 rows the traceability script reads


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def workflow(request: Request, dept: str = Depends(dept_dep)) -> Response:        # a plain def: FastAPI runs it in its thread pool
        q = first_values(request)
        found = run_panels.workflow(build_ctx(services, dept, q.get("run")), q.get("id"))
        return to_response(json_reply(found) if found else json_reply({"error": "no such workflow"}, 404), services.redact)

    def decisions(request: Request, dept: str = Depends(dept_dep)) -> Response:
        return to_response(json_reply(run_panels.decisions(build_ctx(services, dept, first_values(request).get("run")))), services.redact)

    def yours(request: Request, dept: str = Depends(dept_dep)) -> Response:
        q = first_values(request)
        found = run_panels.yours(build_ctx(services, dept, q.get("run")), q.get("name"))
        return to_response(json_reply(found) if found else json_reply({"error": "no such file"}, 404), services.redact)

    router.get(PATHS[0], response_class=Response)(workflow)
    router.get(PATHS[1], response_class=Response)(decisions)
    router.get(PATHS[2], response_class=Response)(yours)
