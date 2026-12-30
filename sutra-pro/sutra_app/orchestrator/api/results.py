"""What the teams made, all projects together (the Library's Results shelf).

    GET  /api/results    -> [{team, team_name, task, run, status, ended_at, title, file_count, parts: [{type, label, is_program, file_count, files: [{path, bytes}]}],
                              checks: {workflows: {passed, of} | null, asked: {passed, of} | null}}]    the newest first; `path` is the name `GET /api/artifact` takes

A read: no token. Nothing of a file's content is in it (`orchestrator/results.py`)."""
from fastapi import APIRouter, Request

from sutra_app.orchestrator.api.deps import RedactedJSONResponse, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.results import ResultService

__all__ = ["build_router"]


def build_router() -> APIRouter:
    router = APIRouter(tags=["results"])

    @router.get("/api/results", summary="What the teams made: one row per finished run that left something")
    async def results(request: Request) -> RedactedJSONResponse:
        services, state = services_of(request), request.app.state
        if getattr(state, "results", None) is None:
            state.results = ResultService(services.db, services.settings.data_dir)
        rows = await run_blocking(state.results.list)
        scrub = getattr(services.redact, "scrub", None)
        return RedactedJSONResponse(content=scrub(rows) if callable(scrub) else rows)

    return router
