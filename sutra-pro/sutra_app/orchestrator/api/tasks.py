"""Task and run routes (orchestrator 6.2). Reads need no token; every POST depends on `require_token`.

    POST /api/tasks                  {dept_id, text, scope_id?, title?, settings?, follows?} -> 201 TaskOut  (no chat agent: the follow-up path;
                                     `settings` holds only the seven allowed J2_* keys, `follows` names a task of the same department;
                                     409 `busy` when the followed task did not end done or done with open items: D475, "Start from this")
    GET  /api/tasks?dept_id=&status= -> TaskOut[]   (newest first; limit 1..500, default 50)
    GET  /api/tasks/{id}             -> TaskOut     (404)
    GET  /api/runs/{run_id}          -> RunRef      (404)
    POST /api/tasks/{id}/stop        -> 200 TaskOut (the stop ladder; 409 `busy` when the task has ended)
    PUT  /api/tasks/{id}/choice      {provider, model?, effort?} -> {task_id, own}   (the run's pick for the agents that have none of their own, D131; a null
                                     provider clears it; checked like a chat's pill; 409 `busy` for a task that has ended)
    POST /api/tasks/{id}/retry       -> 201 TaskOut (a new task, `parent_task_id` = id; it starts fresh, never seeded; 409 unless the task
                                     stopped, crashed or was cancelled)

The router reads `request.app.state.services.tasks` (a `TaskService`).
"""
from typing import Any, Literal

from fastapi import APIRouter, Depends, Path, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from sutra_app.connectors.errors import ConnectorError
from sutra_app.connectors.models import Pick
from sutra_app.orchestrator.agent_sessions import pick_dict
from sutra_app.orchestrator.api.chat_v2 import ChoiceIn
from sutra_app.orchestrator.api.deps import RedactedJSONResponse, require_token, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.errors import MAX_REQUEST_CHARS, AppError, Busy, NotContinuable, NotFound
from sutra_app.orchestrator.models import TASK_STATUSES
from sutra_app.orchestrator.tasks import TaskService

__all__ = ["router", "build_router", "TaskIn", "ID_PATTERN"]

ID_PATTERN = r"^[A-Za-z0-9_.:\-]{1,120}$"       # every id in a URL (design 6.1)
TASK_ID_PATTERN = r"^tsk_[0-9a-f]{12}$"
# D475 ("Start from this"): this route continues only a run that finished. A run that stopped, crashed or was cancelled is not restored by the engine (it would
# start fresh and say so only in the run's first line), so a `follows` that names one is refused here, in plain words. The team chat's follow-up (D454) goes
# through the service, not this route, and keeps its behaviour.
CONTINUABLE = ("done", "done_with_open_items")
NOT_CONTINUABLE = ("stopped", "crashed", "cancelled")      # ended without finishing: 409 `not_continuable` (D500). Any other status is a run still going: 409 `busy`


class FileRefIn(BaseModel):
    """One file of the attachment store that goes with a task (D451): its content hash and the owner's name for it."""

    model_config = ConfigDict(extra="forbid", strict=True)
    id: str = Field(pattern=r"^[0-9a-f]{64}$")
    name: str = Field(min_length=1, max_length=200)


class TaskIn(BaseModel):
    """The body of `POST /api/tasks`. Closed: another key is a 422. `settings` is checked by the service (the seven keys)."""

    model_config = ConfigDict(extra="forbid", strict=True)
    dept_id: str = Field(min_length=1, max_length=40)
    text: str = Field(min_length=1, max_length=2 * MAX_REQUEST_CHARS)         # above the limit, so that the service says it in its own words (D896)
    scope_id: str | None = Field(None, min_length=1, max_length=60)
    title: str | None = Field(None, min_length=1, max_length=200)
    settings: dict[str, Any] | None = None
    follows: str | None = Field(None, pattern=TASK_ID_PATTERN)
    files: list[FileRefIn] = Field(default_factory=list, max_length=10)          # D451: stored files that go with the task; each is copied into the run's `inputs/attached/`


def _service(request: Request) -> TaskService:
    found = getattr(services_of(request), "tasks", None)
    if found is None:
        raise AppError("internal", "the task service is not wired")
    return found


def _json(request: Request, data: Any, status: int = 200) -> RedactedJSONResponse:
    scrub = getattr(services_of(request).redact, "scrub", None)
    return RedactedJSONResponse(status_code=status, content=scrub(data) if callable(scrub) else data)


def _dump(model: BaseModel) -> Any:
    return model.model_dump(mode="json")


def build_router() -> APIRouter:
    router = APIRouter(prefix="/api", tags=["tasks"])

    @router.post("/tasks", summary="Give a team a task", dependencies=[Depends(require_token)], status_code=201)
    async def post_task(request: Request, body: TaskIn) -> RedactedJSONResponse:
        service = _service(request)
        text = body.text.strip()

        def create() -> str:
            with service.db.tx() as tx:
                followed = service.store.row_in(tx.conn, body.follows) if body.follows is not None else None
                if followed is not None and followed.dept_id == body.dept_id and followed.status not in CONTINUABLE:      # another team's task, or none: the service says so (422)
                    if followed.status in NOT_CONTINUABLE:
                        raise NotContinuable()
                    raise Busy("That run has not finished yet, so there is nothing to continue from. "
                               "Only a run that ended done, or done with open items, can be continued.")
                created = service.create(tx, dept_id=body.dept_id, text=text, title=body.title, scope_id=body.scope_id,
                                         follows=body.follows, settings=body.settings, input_files=[f.model_dump() for f in body.files])
                return created.id

        task_id = await run_blocking(create)
        await service.start_ready()
        return _json(request, _dump(await run_blocking(service.store.get, task_id)), 201)

    @router.get("/tasks", summary="Tasks, newest first")
    async def list_tasks(
        request: Request,
        dept_id: str | None = Query(None, pattern=ID_PATTERN),
        status: Literal[TASK_STATUSES] | None = Query(None),                                  # type: ignore[valid-type]
        limit: int = Query(50, ge=1, le=500),
        offset: int = Query(0, ge=0, le=2**53 - 1),
    ) -> RedactedJSONResponse:
        found = await run_blocking(lambda: _service(request).store.listing(dept_id=dept_id, status=status, limit=limit, offset=offset))
        return _json(request, [_dump(task) for task in found])

    @router.get("/tasks/{task_id}", summary="One task")
    async def get_task(request: Request, task_id: str = Path(pattern=ID_PATTERN)) -> RedactedJSONResponse:
        return _json(request, _dump(await run_blocking(_service(request).store.get, task_id)))

    @router.get("/runs/{run_id}", summary="Where a run lives")
    async def get_run(request: Request, run_id: str = Path(pattern=ID_PATTERN)) -> RedactedJSONResponse:
        found = await run_blocking(_service(request).store.run_ref, run_id)
        if found is None:
            raise NotFound("that run")
        return _json(request, _dump(found))

    @router.post("/tasks/{task_id}/stop", summary="Stop a task", dependencies=[Depends(require_token)])
    async def stop_task(request: Request, task_id: str = Path(pattern=ID_PATTERN)) -> RedactedJSONResponse:
        return _json(request, _dump(await _service(request).stop(task_id)))

    @router.put("/tasks/{task_id}/choice", summary="Choose the model for the agents of this run", dependencies=[Depends(require_token)])
    async def choose_for_run(request: Request, body: ChoiceIn, task_id: str = Path(pattern=ID_PATTERN)) -> RedactedJSONResponse:
        service = _service(request)
        port = getattr(services_of(request), "chat_port", None)
        if port is None:
            raise AppError("internal", "the chat port is not wired")

        def run() -> Pick:
            row = service.store.row(task_id)
            if not row.live:
                raise AppError("busy", "That run is over. Its choice can no longer change.")
            port.check_choice(body.provider, body.model, body.effort)
            with service.db.tx() as tx:
                pick = service.store.set_pick(tx, task_id, Pick(provider=body.provider or "", model=body.model if body.provider else None,
                                                                effort=body.effort if body.provider else None))
                tx.emit("chat.choice", {"session_id": None, "task_id": task_id, "run_id": row.run_id, "provider": pick.provider or None, "model": pick.model,
                                        "effort": pick.effort, "source": "run"})
            service.refresh_choices(task_id=task_id)
            return pick

        try:
            pick = await run_blocking(run)
        except ConnectorError as exc:
            raise AppError("validation", exc.user_message()) from None
        return _json(request, {"task_id": task_id, "own": pick_dict(pick)})

    @router.post("/tasks/{task_id}/retry", summary="Try a task again, fresh", dependencies=[Depends(require_token)], status_code=201)
    async def retry_task(request: Request, task_id: str = Path(pattern=ID_PATTERN)) -> RedactedJSONResponse:
        return _json(request, _dump(await _service(request).retry(task_id)), 201)

    @router.post("/tasks/{task_id}/continue", summary="Continue a stopped task from where it stopped, its work kept", dependencies=[Depends(require_token)], status_code=201)
    async def continue_task(request: Request, task_id: str = Path(pattern=ID_PATTERN)) -> RedactedJSONResponse:
        """D699: the team page's "Continue from where it stopped": a new attempt seeded from the stopped run (D694's resume), not fresh."""
        return _json(request, _dump(await _service(request).retry(task_id, resume=True)), 201)

    return router


router = build_router()
