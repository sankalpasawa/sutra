"""The session feed (F11, design 7): a chat session's EXACT Claude record, the JSONL file Claude writes, served safely and incrementally.

A pure reader library; the route `GET /api/chats/{sid}/transcript` is a thin wrapper that comes next (S-BE2). `page_of_claude` builds the whole response dict, so a
golden page can be produced and read without a server. Nothing here writes, and the client never names a path: only the chat session id, whose row holds the uuid.
"""
import json
import os
from collections.abc import Callable
from typing import Any, NamedTuple

from sutra_app.library.types import violation
from sutra_app.orchestrator.db import Database
from sutra_app.orchestrator.errors import AppError, validation_error
from sutra_app.orchestrator.session_feed.claude import Resolved, meta_of, resolve
from sutra_app.orchestrator.session_feed.clean import clean_event, is_withheld, parse_line
from sutra_app.orchestrator.session_feed.cursor import PAGE_EVENTS_MAX, FileSource, read_page, split_lines

__all__ = ["page_of_claude", "page_of_resolved", "jsonl_of_claude", "jsonl_of_resolved", "check_query", "Jsonl", "JSONL_BYTES", "Q_MAX"]

JSONL_BYTES = 6_000_000        # the most a `session.jsonl` download carries; a longer file is cut and says so
Q_MAX = 200
_CHUNK = 4_000_000


def _envelope(found: Resolved, *, live: bool) -> dict:
    return {"session_id": found.session_id, "source": "none", "reason": "", "agent": None, "live": live, "provider_session_id": found.provider_session_id,
            "resume": found.resume, "events": [], "next_after": 0, "prev_before": None, "size": 0, "reset": False, "skipped": {}, "meta": None,
            "live_call": None, "truncated": False}


def _refuse(message: str, path: str = "query") -> AppError:
    return validation_error([violation(path, "invalid", message)])


def check_query(*, after: int | None, before: int | None, limit: int, q: str) -> None:
    """Refuse a bad query as a 422 `validation` (the route already does; a caller of the library gets the same refusal)."""
    if after is not None and before is not None:
        raise _refuse("give after or before, not both")
    if (after is not None and after < 0) or (before is not None and before < 0):
        raise _refuse("an offset is 0 or more")
    if not 1 <= limit <= PAGE_EVENTS_MAX:
        raise _refuse(f"limit is 1 to {PAGE_EVENTS_MAX}", "query.limit")
    if len(q or "") > Q_MAX:
        raise _refuse(f"q is at most {Q_MAX} characters", "query.q")


def page_of_claude(db: Database, session_id: str, *, projects_dir: str | os.PathLike | None = None, scrub: Callable[[Any], Any] | None = None,
                   after: int | None = None, before: int | None = None, limit: int = 100, q: str = "", live: bool = False) -> dict:
    """One page of the Claude record of chat session `session_id` (the response of the session feed, source "claude" or "none").

    `after` (a cursor from an earlier page, for newer events) and `before` (for older ones) are file offsets, never both; with neither it is the newest page.
    `scrub` is `services.redact.scrub`. Raises NotFound for an unknown session and a validation error for a bad query; a session with no file is a page."""
    check_query(after=after, before=before, limit=limit, q=q)
    return page_of_resolved(resolve(db, session_id, projects_dir), scrub=scrub, after=after, before=before, limit=limit, q=q or "", live=live)


def page_of_resolved(found: Resolved, *, scrub: Callable[[Any], Any] | None = None, after: int | None = None, before: int | None = None, limit: int = 100,
                     q: str = "", live: bool = False) -> dict:
    """The page of an already located Claude file (`found.path`, or `found.reason` when there is none); the query is checked by the caller."""
    out = _envelope(found, live=live)
    if found.path is None:
        out["reason"] = found.reason
        out["next_after"] = after or 0
        return out
    try:
        source = FileSource(found.path)
    except OSError:
        out["reason"] = "file_missing"
        return out
    page = read_page(source, scrub, after=after, before=before, limit=limit, q=q)
    out.update(source="claude", events=page.events, next_after=page.next_after, prev_before=page.prev_before, size=source.size, reset=page.reset,
               skipped=page.skipped, truncated=page.truncated)
    if page.window is not None:                                  # the first page (no cursor, or a reset): the figures of the whole session
        out["meta"] = meta_of(source, page.window, scrub)
    if not page.events and source.size == 0:
        out["reason"] = "no_turn_yet"
    return out


class Jsonl(NamedTuple):
    source: str                  # "claude" or "none"
    reason: str
    data: bytes                  # one redacted record per line
    truncated: bool              # the file is longer than `JSONL_BYTES`


def jsonl_of_claude(db: Database, session_id: str, *, projects_dir: str | os.PathLike | None = None,
                    scrub: Callable[[Any], Any] | None = None) -> Jsonl:
    """The whole record as `session.jsonl`: one redacted record per line, withheld types left out, at most `JSONL_BYTES` (then `truncated`)."""
    return jsonl_of_resolved(resolve(db, session_id, projects_dir), scrub=scrub)


def jsonl_of_resolved(found: Resolved, *, scrub: Callable[[Any], Any] | None = None) -> Jsonl:
    """`jsonl_of_claude` for an already located Claude file."""
    if found.path is None:
        return Jsonl("none", found.reason, b"", False)
    try:
        source = FileSource(found.path)
    except OSError:
        return Jsonl("none", "file_missing", b"", False)
    out: list[bytes] = []
    total = 0
    pos = 0
    while pos < source.size:
        buf = source.read(pos, _CHUNK)
        lines, rest = split_lines(buf, pos, drop_first_partial=False)
        if rest == pos:
            if len(buf) < _CHUNK:
                break                                            # an unfinished last line: not served yet
            rest = pos + len(buf)                                # a line longer than the window: skipped
        for line in lines:
            parsed = parse_line(line.data)
            if parsed.blank or is_withheld(parsed):
                continue
            row = json.dumps(clean_event(line.off, line.end, parsed, scrub)["raw"], ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
            if total + len(row) > JSONL_BYTES:
                return Jsonl("claude", "", b"".join(out), True)
            out.append(row)
            total += len(row)
        pos = rest
    return Jsonl("claude", "", b"".join(out), False)
