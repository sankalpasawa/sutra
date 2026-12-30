"""The Work routes (Devin parity DV-2; SUTRA_WORK_V1). Mounted by `create_app` only while the flag is on, so with it off none of these paths exists (404 from the framework, before any token check).

    GET  /api/work           ?tag=&q=&status=&state=&limit=&offset=   -> [{kind, id, title, request, status, status_word, team, created_at, started_at, ended_at, usd, tags, link}]  (newest first; also {minutes}: the time at work, without the waits)
                                                                   a task's row also has `dept` (its team's id, beside `team`, its name)
    GET  /api/work/count     ?tag=&q=&status=&state=            -> {total, states: {live, ask, done, stopped}, usd, since}  how many rows /api/work holds over all its pages for the same filters
                                                                   (limit and offset are not read: a count has no page); the last three are for every state
    GET  /api/work/tags                                         -> [{tag, count}]
    PUT  /api/work/{kind}/{id}/tags   {tags: [word]}            -> {tags}            kind is task or project; the whole set is replaced (token)
    GET  /api/projects/{id}/summary                             -> "How did it go?": what a project cost and where it got stuck, by code (needs SUTRA_NODES_V1 too)

Reads need no token, as everywhere; the write needs the launch token. Errors are the app's envelope.
"""
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict

from sutra_app.orchestrator.api.deps import RedactedJSONResponse, require_token, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.errors import NotFound
from sutra_app.orchestrator.run_figures import RunFiles
from sutra_app.orchestrator.work import WorkService

__all__ = ["build_router", "TagsBody"]

State = Literal["", "live", "ask", "done", "stopped"]


class TagsBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    tags: list[str]


async def work_enabled(request: Request) -> None:
    if not services_of(request).settings.work_v1:
        raise NotFound("that")


def _service(request: Request) -> WorkService:
    """The service of one request. What it read of the run folders is kept with the app."""
    services, state = services_of(request), request.app.state
    if getattr(state, "run_files", None) is None:
        state.run_files = RunFiles()
    return WorkService(services.db, redact=getattr(services.redact, "scrub", None), projects=bool(services.settings.nodes_v1), clock=services.clock, data_dir=Path(services.settings.data_dir), files=state.run_files)


def _json(request: Request, data: Any, status: int = 200) -> RedactedJSONResponse:
    scrub = getattr(services_of(request).redact, "scrub", None)
    return RedactedJSONResponse(status_code=status, content=scrub(data) if callable(scrub) else data)


def build_router() -> APIRouter:
    router = APIRouter(tags=["work"], dependencies=[Depends(work_enabled)])

    @router.get("/api/work", summary="Everything Sutra did, newest first")
    async def work(request: Request, tag: str = Query("", max_length=40), q: str = Query("", max_length=200), status: str = Query("", max_length=30), state: State = Query(""),
                   limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0, le=100000)) -> RedactedJSONResponse:
        service = _service(request)
        return _json(request, await run_blocking(lambda: service.items(tag=tag, q=q, status=status, state=state, limit=limit, offset=offset)))

    @router.get("/api/work/count", summary="How many items the list holds for these filters, over all its pages")
    async def work_count(request: Request, tag: str = Query("", max_length=40), q: str = Query("", max_length=200), status: str = Query("", max_length=30), state: State = Query("")) -> RedactedJSONResponse:
        service = _service(request)
        return _json(request, await run_blocking(lambda: {"total": service.count(tag=tag, q=q, status=status, state=state), **service.totals(tag=tag, q=q)}))

    @router.get("/api/work/tags", summary="Every tag in use and how many items have it")
    async def tags(request: Request) -> RedactedJSONResponse:
        service = _service(request)
        return _json(request, await run_blocking(service.all_tags))

    @router.put("/api/work/{kind}/{item_id}/tags", summary="Replace the tags of a task or a project", dependencies=[Depends(require_token)])
    async def put_tags(request: Request, kind: Literal["task", "project"], item_id: str, body: TagsBody) -> RedactedJSONResponse:
        service = _service(request)
        return _json(request, {"tags": await run_blocking(lambda: service.set_tags(kind, item_id, body.tags))})

    @router.get("/api/projects/{project_id}/summary", summary="How did it go? What a project cost and where it got stuck")
    async def summary(request: Request, project_id: str) -> RedactedJSONResponse:
        service = _service(request)
        return _json(request, await run_blocking(lambda: service.summary(project_id)))

    return router
