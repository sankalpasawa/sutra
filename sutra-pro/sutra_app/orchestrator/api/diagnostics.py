"""Run health routes for Settings > System overview and Agent diagnostics (D683). Both are reads: no token, and nothing is changed.

    GET /api/diagnostics/overview               -> {projects: [{id, name, runs: [run row]}], totals, top_issues: [<= 3 groups], issue_groups}
    GET /api/diagnostics/run?dept=<id>&run=<id> -> the full reading of one run (sutra_app.orchestrator.run_health.analyse), each finding
                                                   with `other_runs`: the other runs where the same fingerprint was seen

The projects are the teams `DepartmentStore.listing()` shows (a team the owner deleted is left out, as everywhere else); the runs are
`DepartmentStore.runs()`, newest first, and their status is the task table's. A run outside the listed teams, or a run that is not one of
that team's runs, is 404. Everything is passed through the app's redactor before it is sent.
"""
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Query, Request

from sutra_app.orchestrator import run_health
from sutra_app.orchestrator.api.deps import RedactedJSONResponse, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.errors import AppError, NotFound

__all__ = ["router", "build_router"]

DEPT_PATTERN = r"^[A-Za-z0-9_.:\-]{1,120}$"
RUN_PATTERN = r"^j2-[\w-]{1,120}$"
TOP_ISSUES = 3
MAX_RUNS_PER_PROJECT = 200


def _json(request: Request, data: Any) -> RedactedJSONResponse:
    scrub = getattr(services_of(request).redact, "scrub", None)
    return RedactedJSONResponse(content=scrub(data) if callable(scrub) else data)


def _store(services: Any) -> Any:
    store = getattr(services, "departments", None)
    if store is None:
        raise AppError("internal", "the department store is not wired")
    return store


def _run_dir(services: Any, rel: str) -> Path:
    """The run folder under the data dir. A path that would leave it is refused rather than read."""
    root = Path(services.settings.data_dir).resolve()
    found = (root / rel).resolve()
    if root != found and root not in found.parents:
        raise NotFound("that run")
    return found


def _diag(services: Any, dept: Any, ref: Any) -> dict:
    return run_health.cached_analyse(_run_dir(services, ref.dir), run_id=ref.run_id, dept_id=dept.id, project=dept.name,
                                     db_status=ref.status, started_at=ref.started_at, ended_at=ref.ended_at)


def overview(services: Any) -> dict:
    store = _store(services)
    projects, rows = [], []
    for dept in store.listing():
        runs = [run_health.overview_row(_diag(services, dept, ref)) for ref in store.runs(dept.id)[:MAX_RUNS_PER_PROJECT]]
        rows += runs
        projects.append({"id": dept.id, "name": dept.name, "runs": runs, "attention_runs": sum(1 for r in runs if r["open_issues"]),
                         "open_issues": sum(r["open_issues"] for r in runs)})
    groups = run_health.group_issues(rows)
    return {
        "schema": run_health.SCHEMA, "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "read_only": True,
        "projects": projects, "top_issues": groups[:TOP_ISSUES], "issue_groups": len(groups),
        "totals": {"projects": len(projects), "projects_with_runs": sum(1 for p in projects if p["runs"]), "runs": len(rows),
                   "completed": sum(1 for r in rows if r["status"] in ("done", "done_with_open_items")),
                   "attention": sum(1 for r in rows if r["open_issues"] and not r["live"]), "running": sum(1 for r in rows if r["live"])},
    }


def one_run(services: Any, dept_id: str, run_id: str) -> dict:
    store = _store(services)
    dept = next((d for d in store.listing() if d.id == dept_id), None)
    if dept is None:
        raise NotFound("that team")
    ref = next((r for r in store.runs(dept_id) if r.run_id == run_id), None)
    if ref is None:
        raise NotFound("that run")
    diag = dict(_diag(services, dept, ref))
    seen: dict[str, list[dict]] = {}
    for d in store.listing():                    # the same finding in other runs, from the cache the overview fills
        for r in store.runs(d.id)[:MAX_RUNS_PER_PROJECT]:
            if d.id == dept_id and r.run_id == run_id:
                continue
            for f in _diag(services, d, r)["findings"]:
                if f["kind"] != "recovered" and f.get("overview", True):
                    seen.setdefault(f["fingerprint"], []).append({"dept_id": d.id, "project": d.name, "run_id": r.run_id,
                                                                  "started_at": r.started_at, "evidence": f["evidence"][:4]})
    diag["findings"] = [{**f, "other_runs": seen.get(f["fingerprint"], [])[:20]} for f in diag["findings"]]
    diag["read_only"] = True
    return diag


def build_router() -> APIRouter:
    router = APIRouter(prefix="/api/diagnostics", tags=["diagnostics"])

    @router.get("/overview", summary="Run health across every project (read only)")
    async def get_overview(request: Request) -> RedactedJSONResponse:
        services = services_of(request)
        return _json(request, await run_blocking(lambda: overview(services)))

    @router.get("/run", summary="The full diagnostic reading of one run (read only)")
    async def get_run(request: Request, dept: str = Query(pattern=DEPT_PATTERN), run: str = Query(pattern=RUN_PATTERN)) -> RedactedJSONResponse:
        services = services_of(request)
        return _json(request, await run_blocking(lambda: one_run(services, dept, run)))

    return router


router = build_router()
