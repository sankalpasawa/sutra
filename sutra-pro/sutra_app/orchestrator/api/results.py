"""What the teams made, all projects together (the Library's Results shelf).

    GET  /api/results    -> [{team, team_name, task, run, status, ended_at, title, file_count, parts: [{type, label, is_program, file_count, files: [{path, bytes}]}],
                              checks: {workflows: {passed, of} | null, asked: {passed, of} | null}}]    the newest first; `path` is the name `GET /api/artifact` takes

A read: no token. Nothing of a file's content is in it (`orchestrator/results.py`)."""
from fastapi import APIRouter, FastAPI, Request

from sutra_app.orchestrator.api.deps import RedactedJSONResponse, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.results import ResultService

__all__ = ["build_router", "shelf_of"]


def shelf_of(app: FastAPI) -> ResultService:
    """One per app: what it read of a run is kept with it."""
    if getattr(app.state, "results", None) is None:
        app.state.results = ResultService(app.state.services.db, app.state.services.settings.data_dir)
    return app.state.results


def build_router() -> APIRouter:
    router = APIRouter(tags=["results"])

    @router.get("/api/results", summary="What the teams made: one row per finished run that left something")
    async def results(request: Request) -> RedactedJSONResponse:
        rows = await run_blocking(shelf_of(request.app).list)
        scrub = getattr(services_of(request).redact, "scrub", None)
        return RedactedJSONResponse(content=scrub(rows) if callable(scrub) else rows)

    return router
