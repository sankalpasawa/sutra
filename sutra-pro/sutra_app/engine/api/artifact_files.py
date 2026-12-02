"""An artifact's own routes on the library page (D477). Sutra's own, not J2's.

    GET  /api/artifact/program?dept=&run=&type=   what the run recorded about the program it built (views.program_view,
                                                  engine/program_facts.py: names only). Asked when a program's detail opens,
                                                  so the catalog list reads no receipts. 404 when there is none.

Like every engine GET: `?dept=` names the team, no token, text redacted by `to_response`. `run` is a run of that team only.
"""
from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from .. import views
from .ctx import build_ctx, first_values
from .reply import to_response

__all__ = ["PATHS", "add_routes"]

PATHS = ("/api/artifact/program",)          # not `ROUTES`: that name is the J2 rows the traceability script reads


def add_routes(router: APIRouter, services, dept_dep) -> None:
    def program(request: Request, dept: str = Depends(dept_dep)) -> Response:
        return to_response(views.program_view(build_ctx(services, dept), first_values(request)), services.redact)

    router.get("/api/artifact/program", response_class=Response)(program)
