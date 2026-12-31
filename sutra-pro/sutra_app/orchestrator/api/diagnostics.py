"""The routes of the run reports (Logs -> Run reports). Both are reads: no token, no write.

    GET /api/diagnostics/overview?limit=50     -> {schema, metrics, top_issues, issue_groups, projects: [{team_id, team, runs: [...]}]}
    GET /api/diagnostics/runs/{task_id}        -> one run's diagnostic record (see sutra_app/orchestrator/diagnostics.py), 404 for an unknown task

They read the `tasks` rows and the run folders and write nothing: no table, no file, no hook into a run (`DiagnosticsReader`). The answer
goes through the app's secret scrubber like every other route.
"""
import asyncio
import logging
from typing import Any

from fastapi import APIRouter, FastAPI, Path, Query, Request

from sutra_app.orchestrator.api.chat import ID_PATTERN
from sutra_app.orchestrator.api.deps import RedactedJSONResponse, services_of
from sutra_app.orchestrator.api.results import shelf_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.diagnostics import ENDED, DiagnosticsReader
from sutra_app.orchestrator.errors import NotFound

__all__ = ["build_router", "read_ahead", "PATHS"]

log = logging.getLogger(__name__)

PATHS = ("/api/diagnostics/overview", "/api/diagnostics/runs/{task_id}")
OVERVIEW_RUNS = 50
READ_AHEAD_AFTER_S = 10.0             # the app opens first
READ_AHEAD_PAUSE_S = 0.5              # between two runs, so that nothing else gets slow


def _reader(app: FastAPI) -> DiagnosticsReader:
    """One reader per app (its cache lives with it), made on first use from the app's database and data folder."""
    found = getattr(app.state, "diagnostics_reader", None)
    if found is None:
        services = app.state.services
        found = app.state.diagnostics_reader = DiagnosticsReader(services.db, services.settings.data_dir)
    return found


async def _vault_ahead(app: FastAPI) -> None:
    """Derive what the Library and the Vault list once, so that the first opening does not wait until every record was read from the disk: the readers keep what they
    read of each file by its time and size, and later openings look at those only."""
    if not app.state.services.settings.vault_v1:
        return
    from sutra_app.orchestrator.api.vault import service_of           # not imported with the switch off (D512)
    try:
        await asyncio.to_thread(service_of(app).corpus)
    except Exception:                                        # noqa: BLE001
        log.exception("the Vault could not be read ahead")


async def read_ahead(app: FastAPI) -> None:
    """Read the shelf of results (Find and the Library ask for it), then work out the reports of the newest runs that ended, one after the other, once the app is open. The first
    reading of a run opens a dozen files, which a virus scanner can hold up for a second and more; after it the reader keeps the report, so the page does not wait a minute after
    each start."""
    await asyncio.sleep(READ_AHEAD_AFTER_S)
    await _vault_ahead(app)
    await run_blocking(shelf_of(app).list)
    reader = _reader(app)
    for row in await run_blocking(lambda: reader.rows(OVERVIEW_RUNS)):
        if row["status"] not in ENDED:
            continue
        try:
            await asyncio.to_thread(reader.run_of, [row])
        except Exception:                                    # noqa: BLE001
            log.exception("the report of %s could not be read ahead", row["id"])
        await asyncio.sleep(READ_AHEAD_PAUSE_S)


def _json(request: Request, content: Any) -> RedactedJSONResponse:
    scrub = getattr(services_of(request).redact, "scrub", None)
    return RedactedJSONResponse(scrub(content) if callable(scrub) else content)


def build_router() -> APIRouter:
    router = APIRouter(prefix="/api/diagnostics", tags=["diagnostics"])

    @router.get("/overview", summary="How every project's recent runs went, and the top issues across them")
    async def get_overview(request: Request, limit: int = Query(OVERVIEW_RUNS, ge=1, le=200)) -> RedactedJSONResponse:
        reader = _reader(request.app)
        rows = await run_blocking(lambda: reader.rows(limit))
        return _json(request, await asyncio.to_thread(reader.overview_of, rows))

    @router.get("/runs/{task_id}", summary="One run's diagnostic record")
    async def get_run(request: Request, task_id: str = Path(..., pattern=ID_PATTERN)) -> RedactedJSONResponse:
        reader = _reader(request.app)
        rows = await run_blocking(lambda: reader.rows(1, task_id))
        found = await asyncio.to_thread(reader.run_of, rows)
        if found is None:
            raise NotFound("that run")
        return _json(request, found)

    return router
