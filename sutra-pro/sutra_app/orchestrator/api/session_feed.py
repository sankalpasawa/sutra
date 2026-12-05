"""The session feed route (S-BE2, D544): a chat session's exact Claude record, or an engine agent's calls, one guarded read. No token (a read), no write.

    GET /api/chats/{sid}/transcript[?after=<byte>|before=<byte>][&limit=1..200][&q=<text, 200 at most>][&format=json|jsonl][&call=<engine call id>]
        -> {session_id, source: claude|engine|none, reason, agent, live, provider_session_id, resume, events: [{off, end, kind, ts, raw, cut}], next_after,
            prev_before, size, reset, skipped, meta, live_call, truncated}

`after` is a byte offset: the events that start at or after it (tailing); `before` the events that end at or before it (an earlier page); neither is the newest
`limit`; both is 422 `validation`. An unknown session is 404 `not_found`. A session with nothing to read (no turn yet, not Claude, no file, no run, no calls) is a
200 page with `source: "none"` and a `reason`. A Claude chat is read from its JSONL file (`session_feed.page_of_claude`); a function or step chat of the engine from
its run's `calls.jsonl` and `agent_live.json` (`session_feed.engine`). `call=N` (D549, an engine agent's session only; on a chat session it is 422 `validation`) reads the Claude session that call N of the agent kept (a builder tools
call; `calls.jsonl` row `tools.session`), as a page of the same shape with `source: "claude"` and `agent` set; a call that kept none is `source: "none"`, a call the
agent never made is 404 `not_found`. `format=jsonl` is the redacted record as the attachment `session.jsonl` (at most 6 MB,
`X-Truncated: 1` when cut). The client names only the chat session id, never a path, a uuid or a folder.

A module of its own, mounted last in `main.ROUTERS`, so the byte-pinned OpenAPI document of `chat` and `chat_v2` is untouched.
"""
from typing import Any, Literal

from fastapi import APIRouter, Path, Query, Request
from fastapi.responses import Response

from sutra_app.library.types import violation
from sutra_app.orchestrator import direct_running
from sutra_app.orchestrator.api.chat import ID_PATTERN
from sutra_app.orchestrator.api.deps import RedactedJSONResponse, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.errors import AppError, NotFound, validation_error
from sutra_app.orchestrator.session_feed import Jsonl, Q_MAX, jsonl_of_claude, page_of_claude
from sutra_app.orchestrator.session_feed.cursor import PAGE_EVENTS_MAX
from sutra_app.orchestrator.session_feed.engine import jsonl_of_call, jsonl_of_engine, page_of_call, page_of_engine
from sutra_app.orchestrator.vault.transcripts import default_projects_dir

__all__ = ["build_router"]

ENGINE_KINDS = ("function", "step")                  # the chat sessions of the engine's agents: no Claude file, only `calls.jsonl`
OFFSET_MAX = 2 ** 53                                 # a byte offset; far beyond any file, and an integer every client reads exactly


def _need(request: Request, name: str) -> Any:
    found = getattr(services_of(request), name, None)
    if found is None:
        raise AppError("internal", f"the {name} is not wired")
    return found


def _kind_of(db: Any, sid: str) -> str:
    row = db.conn().execute("SELECT kind FROM chat_sessions WHERE id = ?", (sid,)).fetchone()
    if row is None:
        raise NotFound("that chat")
    return str(row["kind"])


def build_router() -> APIRouter:
    router = APIRouter(prefix="/api", tags=["session feed"])

    @router.get("/chats/{sid}/transcript", summary="A chat session's exact record, one page at a time")
    async def transcript(request: Request, sid: str = Path(pattern=ID_PATTERN), after: int | None = Query(None, ge=0, le=OFFSET_MAX),
                         before: int | None = Query(None, ge=0, le=OFFSET_MAX), limit: int = Query(100, ge=1, le=PAGE_EVENTS_MAX),
                         q: str = Query("", max_length=Q_MAX), format: Literal["json", "jsonl"] = Query("json"),
                         call: int | None = Query(None, ge=0, le=OFFSET_MAX)) -> Response:
        if after is not None and before is not None:
            raise validation_error([violation("query", "invalid", "give after or before, not both")])
        services = services_of(request)
        db, scrub = _need(request, "db"), getattr(services.redact, "scrub", None)
        scrub = scrub if callable(scrub) else None

        def read() -> Jsonl | dict:
            engine = _kind_of(db, sid) in ENGINE_KINDS
            if call is not None and not engine:                                  # D549: a call is an engine agent's; a chat session has none
                raise validation_error([violation("query.call", "invalid", "call is for an engine agent's session")])
            store = _need(request, "tasks").store if engine else None
            if call is not None:
                if format == "jsonl":
                    return jsonl_of_call(db, store, sid, call, projects_dir=default_projects_dir(), scrub=scrub)
                return page_of_call(db, store, sid, call, projects_dir=default_projects_dir(), scrub=scrub, after=after, before=before, limit=limit, q=q)
            if format == "jsonl":
                if engine:
                    return jsonl_of_engine(db, store, sid, scrub=scrub)
                return jsonl_of_claude(db, sid, projects_dir=default_projects_dir(), scrub=scrub)
            if engine:
                return page_of_engine(db, store, sid, scrub=scrub, after=after, before=before, limit=limit, q=q)
            return page_of_claude(db, sid, projects_dir=default_projects_dir(), scrub=scrub, after=after, before=before, limit=limit, q=q,
                                  live=direct_running.answering(sid))

        found = await run_blocking(read)
        if isinstance(found, Jsonl):
            headers = {"Content-Disposition": "attachment; filename=session.jsonl", "Cache-Control": "no-store"}
            if found.truncated:
                headers["X-Truncated"] = "1"
            return Response(content=found.data, media_type="application/x-ndjson", headers=headers)
        return RedactedJSONResponse(content=scrub(found) if scrub is not None else found)

    return router
