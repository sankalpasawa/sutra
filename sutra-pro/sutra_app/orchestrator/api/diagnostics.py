"""System overview and Agent diagnostics routes (Settings -> "System overview · Agent diagnostics"). Both are reads: no token, no write.

    GET /api/diagnostics/overview?limit=50     -> {schema, metrics, top_issues, issue_groups, projects: [{team_id, team, runs: [...]}]}
    GET /api/diagnostics/runs/{task_id}        -> one run's diagnostic record (see sutra_app/orchestrator/diagnostics.py), 404 for an unknown task

They read the `tasks` rows and the run folders and write nothing: no table, no file, no hook into a run (`DiagnosticsReader`). The answer
goes through the app's secret scrubber like every other route.
"""
import asyncio
from typing import Any

from fastapi import APIRouter, Path, Query, Request

from sutra_app.orchestrator.api.chat import ID_PATTERN
from sutra_app.orchestrator.api.deps import RedactedJSONResponse, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.diagnostics import DiagnosticsReader
from sutra_app.orchestrator.errors import NotFound

__all__ = ["build_router", "PATHS"]

PATHS = ("/api/diagnostics/overview", "/api/diagnostics/runs/{task_id}")


def _reader(request: Request) -> DiagnosticsReader:
    """One reader per app (its cache lives with it), made on first use from the app's database and data folder."""
    state = request.app.state
    found = getattr(state, "diagnostics_reader", None)
    if found is None:
        services = services_of(request)
        found = DiagnosticsReader(services.db, services.settings.data_dir)
        state.diagnostics_reader = found
    return found


def _json(request: Request, content: Any) -> RedactedJSONResponse:
    scrub = getattr(services_of(request).redact, "scrub", None)
    return RedactedJSONResponse(scrub(content) if callable(scrub) else content)


def build_router() -> APIRouter:
    router = APIRouter(prefix="/api/diagnostics", tags=["diagnostics"])

    @router.get("/overview", summary="How every project's recent runs went, and the top issues across them")
    async def get_overview(request: Request, limit: int = Query(50, ge=1, le=200)) -> RedactedJSONResponse:
        reader = _reader(request)
        rows = await run_blocking(lambda: reader.rows(limit))
        return _json(request, await asyncio.to_thread(reader.overview_of, rows))

    @router.get("/runs/{task_id}", summary="One run's diagnostic record")
    async def get_run(request: Request, task_id: str = Path(..., pattern=ID_PATTERN)) -> RedactedJSONResponse:
        reader = _reader(request)
        rows = await run_blocking(lambda: reader.rows(1, task_id))
        found = await asyncio.to_thread(reader.run_of, rows)
        if found is None:
            raise NotFound("that run")
        return _json(request, found)

    return router
