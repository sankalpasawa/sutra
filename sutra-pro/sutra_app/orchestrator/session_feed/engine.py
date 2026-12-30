"""The engine source of the session feed (S-BE2, design 7): the AI calls of one engine agent, read from its run folder.

An engine agent (a function agent such as `identity`, or a builder's step `W-3`) has, of itself, no Claude session file: each of its calls is a one-shot, so what is
persisted is one row of `<run>/calls.jsonl` when the call ENDS (its system prompt, prompt, raw reply, the tool calls and the usage) and, while a call is in
flight, the agent's entry in `<run>/agent_live.json`. A call that DID keep its Claude session (a builder's tools call, D549; a function agent's turn with the engine setting
`keep_sessions` on, D565) names it in its row (`tools.session`, `tools.cwd`), and `?call=N` reads that file: the reader below keys the row by the agent's name (`fn`), so it is
the same for a builder and a function agent. The planner's and the judge's calls are no rows of `calls.jsonl`: their kept sessions are the run's transcripts in the Vault.

This module finds the run folder of an agent's chat session and serves those rows by the SAME byte
cursor as a Claude file (`cursor._backward` / `cursor._forward`, so tailing, paging back, the page budget and a torn last line behave identically), keeping
only the rows whose `fn` is this agent and that this run made itself (`own_calls`: a run that goes on from an earlier one starts with a copy of its rows), each cleaned like a Claude record (`clean.clean_event`: secrets, credential shapes, the 20,000-character cut).

Guards (read only throughout; the client names only the chat session id):

| # | Rule |
|---|---|
| G7 | the run folder comes from `tasks.store.run_dir_of` (a SELECT), `calls.jsonl`, `chat.jsonl` and `agent_live.json` are opened by `safe_child(<real run folder>, name)` and refused when the name is a link |
| G6 | the same byte caps as a Claude file: 8 MB per tailing request, 12 MB scanned by `q`, 200 events and 1.5 MB per page, 6 MB for a download |
| G9 | a session with nothing to read is a page with a `reason`, never an error |
| G10 | `?call=N` (D549, D565): the call's `tools.session` must be a plain id (no `/`, no `..`), its `tools.cwd` a relative folder (a builder's folder, or a function agent's `agent-sessions/<agent>`) whose real path lies inside the run folder; the file is then found by `claude.locate` under the projects folder (G3 to G5) |

While a call that keeps its session runs it has no row yet, but its entry in `agent_live.json` names the same two facts (`session`, `cwd`), so `?call=N` reads its session as it grows
(D891), under the same G10. `live_call.session` is that id, and `run_live` says the run goes on: the agent may start another call.

`live_call` and `live` are true only while the agent is listed in `agent_live.json` AND its run is live: a run that was killed leaves its last entries behind.
"""
import json
import os
import re
import stat
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from functools import lru_cache
from typing import Any

from sutra_app.orchestrator import session_feed
from sutra_app.orchestrator.agent_sessions import agent_of
from sutra_app.orchestrator.db import Database
from sutra_app.orchestrator.errors import NotFound
from sutra_app.orchestrator.session_feed import cursor
from sutra_app.orchestrator.session_feed.claude import Resolved, locate
from sutra_app.orchestrator.session_feed.clean import (SURROGATE, TOO_LONG, UNREADABLE, STRING_CAP, Parsed, clean_event, scrub_value, texts_of, unencodable,
                                                       unreadable_event)
from sutra_app.orchestrator.session_feed.cursor import FileSource, Line, Page, iter_lines
from sutra_app.orchestrator.session_feed.own_calls import EVENTS_FILE, own_calls
from sutra_app.orchestrator.vault.guards import inside, safe_child
from sutra_app.orchestrator.vault.transcripts import SESSION_ID, default_projects_dir, encode_cwd

__all__ = ["Engine", "resolve", "page_of_engine", "jsonl_of_engine", "page_of_call", "jsonl_of_call", "CALLS_FILE", "LIVE_READ_BYTES", "CALL_SCAN_BYTES"]

CALLS_FILE = "calls.jsonl"
CALL_SCAN_BYTES = 48_000_000          # the most of `calls.jsonl` looked through to find one call's row (`?call=`); a row is found by its id, so a run's rows are read once
CHAT_FILE = "chat.jsonl"
CHAT_READ_BYTES = 4_000_000           # the end of the team's chat that is read for an agent's messages; a message is a few hundred characters
TALK_FIRST = 200                      # messages of the agent on a first page, and on a page of newer events (the page keeps what it has, by id)
TALK_NEWER = 30
TALK_CHARS = 2_000                    # characters of one message served
LIVE_READ_BYTES = 1_000_000           # `agent_live.json` is at most 64 agents of 20,000 characters; a larger file is not ours
_CLOCK = re.compile(r"^([01][0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9])$")
_DAY = re.compile(r"^([0-9]{4})-([0-9]{2})-([0-9]{2})$")
_MENTION = re.compile(r"^@(Requester|User|Identity|Adaptation|Priority|Coordination|Audit|Validator|W-\d+)\b", re.I)
_PLAIN_NAME = re.compile(r"^[A-Za-z0-9_.:\- ]{1,80}$")       # an agent name the raw-line prefilter can match byte for byte (the engine writes ASCII names)


@dataclass(frozen=True)
class Engine:
    """What is known of an engine agent's session without reading its calls."""
    session_id: str
    agent: dict | None            # {name, kind, run_id, task_id} or None for a session that is not an agent's
    run_real: str | None          # the real path of the run folder, or None
    run_live: bool                # the agent's run is starting, running or waiting for the owner
    reason: str                   # why there is no run: no_run ("" when there is one)


def resolve(db: Database, store: Any, session_id: str) -> Engine:
    """The run folder of function/step session `session_id`: the agent's own run (a function session of an older run reads THAT run's folder)."""
    conn = db.conn()
    ref = agent_of(conn, session_id)
    if ref is None:
        return Engine(session_id, None, None, False, "no_run")
    row = store.row_in(conn, ref.task_id) if ref.task_id else None
    agent = {"name": ref.agent, "kind": ref.kind, "run_id": row.run_id if row is not None else ref.run_id, "task_id": ref.task_id}
    if row is None or row.run_id is None:
        return Engine(session_id, agent, None, False, "no_run")
    try:
        run_real = os.path.realpath(store.run_dir_of(row))
    except (OSError, ValueError):
        return Engine(session_id, agent, None, False, "no_run")
    if not os.path.isdir(run_real):
        return Engine(session_id, agent, None, False, "no_run")
    return Engine(session_id, agent, run_real, bool(row.live), "")


# ---- the files of the run folder ---------------------------------------------------------------------------------------------------------------

def _file(run_real: str, name: str) -> tuple[str | None, str]:
    """`(real path, "")` of the regular file `name` of the run folder, `(None, "no_calls")` when there is none, `(None, "file_missing")` when the name is a
    link (even one that points inside the folder) or leads out of it: the name is looked at BEFORE it is resolved, so only a regular file is ever read."""
    path = os.path.join(run_real, name)
    try:
        mode = os.lstat(path).st_mode
    except FileNotFoundError:
        return None, "no_calls"
    except (OSError, ValueError):
        return None, "file_missing"
    if not stat.S_ISREG(mode):
        return None, "file_missing"
    real = safe_child(run_real, name)
    return (real, "") if real is not None else (None, "file_missing")


def _live_raw(run_real: str, agent: str) -> dict | None:
    """The agent's entry in `agent_live.json` as the engine wrote it, or None when it is not listed (or the file is not ours)."""
    from sutra_app.orchestrator.runs import LIVE_FILE, LIVE_SCHEMA            # imported here: `runs` is a heavy module and only a live read needs its two names
    real, _ = _file(run_real, LIVE_FILE)
    if real is None:
        return None
    try:
        with open(real, "rb") as fh:
            body = fh.read(LIVE_READ_BYTES + 1)
        doc = json.loads(body.decode("utf-8", errors="replace")) if len(body) <= LIVE_READ_BYTES else None
    except (OSError, ValueError, RecursionError):
        return None
    agents = doc.get("agents") if isinstance(doc, dict) and doc.get("schema") == LIVE_SCHEMA else None
    entry = agents.get(agent) if isinstance(agents, dict) else None
    return entry if isinstance(entry, dict) else None


def _live_entry(run_real: str, agent: str, scrub: Callable[[Any], Any] | None) -> dict | None:
    """`{call, since, step, text, tool, tools, session}` of the agent's entry in `agent_live.json`, redacted, or None when it is not listed. `session` is the id of
    the Claude session the call keeps (D891), None when it keeps none; the folder it is keyed by is not served."""
    entry = _live_raw(run_real, agent)
    if entry is None:
        return None

    def num(value: Any) -> int | float:
        return value if isinstance(value, (int, float)) and not isinstance(value, bool) else 0

    text, tool = entry.get("text"), entry.get("tool")
    live = {"call": _live_call_id(entry), "since": num(entry.get("since")),
            "step": num(entry.get("step")), "text": (text if isinstance(text, str) else "")[-STRING_CAP:], "tool": tool if isinstance(tool, str) else "",
            "tools": int(num(entry.get("tools"))), "session": entry.get("session") if _plain_id(entry.get("session")) else None}
    return scrub_value(live, scrub)


def _live_call_id(entry: dict) -> int | None:
    call = entry.get("call")
    return call if isinstance(call, int) and not isinstance(call, bool) else None


def _live_as(found: Engine, call: int) -> dict | None:
    """The `tools` a running call `call` will have in its row (`session` and `cwd`), from its live entry, or None when that call is not running now (D891)."""
    if not found.run_live or found.run_real is None or found.agent is None:
        return None
    entry = _live_raw(found.run_real, found.agent["name"])
    return {"session": entry.get("session"), "cwd": entry.get("cwd")} if entry is not None and _live_call_id(entry) == call else None


# ---- the messages of one agent -----------------------------------------------------------------------------------------------------------------

@lru_cache(maxsize=8)
def _chat(path: str, mtime_ns: int, size: int) -> tuple[dict, ...]:
    """The messages of the team's chat in the last `CHAT_READ_BYTES` of the file. A line that is no message (the header, a torn or foreign one) is left out.
    A live agent is read every second, so the parsed file is kept until its stamp changes."""
    with open(path, "rb") as fh:
        start = max(0, size - CHAT_READ_BYTES)
        fh.seek(start)
        lines = fh.read(CHAT_READ_BYTES).split(b"\n")
    out = []
    for line in lines[1:] if start else lines:
        try:
            m = json.loads(line.decode("utf-8", errors="replace"))
        except (ValueError, RecursionError):
            continue
        if (isinstance(m, dict) and isinstance(m.get("id"), int) and not isinstance(m["id"], bool) and isinstance(m.get("who"), str) and isinstance(m.get("text"), str)
                and not unencodable(m)):
            out.append(m)
    return tuple(out)


def _recipients(m: dict) -> list[str]:
    """Who a message was for, from what the chat recorded: `next`, `audience`, `to_user` and the @name it starts with. The same reading as the engine's
    `j2_agent.recipients` (a test holds the two together); this package imports nothing of the engine, so that it can never write."""
    to = [str(m[key]) for key in ("next", "audience") if m.get(key)]
    if m.get("to_user"):
        to.append("user")
    hit = _MENTION.match(m["text"])
    if hit:
        name = hit[1]
        to.append("user" if name.lower() in ("requester", "user") else name if name.upper().startswith("W-") else name.lower())
    return [who for who in dict.fromkeys(to) if who != m["who"]]


def _talk(run_real: str, agent: str, scrub: Callable[[Any], Any] | None, limit: int) -> list[dict]:
    """What the agent was told and what it said (D892): the newest `limit` messages of `chat.jsonl` that it wrote or that were for it, oldest first, as
    `{id, ts, who, to, text}`, redacted. Who a message was for is what the chat recorded (`_recipients`); the owner's own words are for Identity, who
    speaks with the owner, unless they name someone else."""
    path, _ = _file(run_real, CHAT_FILE)
    if path is None:
        return []
    try:
        st = os.stat(path)
        rows = _chat(path, st.st_mtime_ns, st.st_size)
    except OSError:
        return []
    out: list[dict] = []
    for m in reversed(rows):
        to = _recipients(m) or (["identity"] if m["who"] == "user" else [])
        if m["who"] != agent and agent not in to:
            continue
        said = scrub_value({"who": m["who"], "to": to, "text": m["text"]}, scrub)
        text = said["text"] if len(said["text"]) <= TALK_CHARS else said["text"][:TALK_CHARS] + "…"
        out.append({"id": m["id"], "ts": iso_of_row(m, st.st_mtime), "who": said["who"], "to": said["to"], "text": text})
        if len(out) >= limit:
            break
    return out[::-1]


# ---- the rows of one agent ---------------------------------------------------------------------------------------------------------------------

def iso_of_row(row: dict, mtime: float | None) -> str | None:
    """The real time of a `calls.jsonl` row as ISO 8601 UTC (`2026-12-01T10:00:01.000Z`), or None when it cannot be known.

    The engine writes `t` as the machine's local `HH:MM:SS` with no date. The date is the row's own `date` field when it has one (`YYYY-MM-DD`), else the local
    date of the file's last write: a row cannot be newer than the file, so a time that would land after it belongs to the day before (a run across midnight)."""
    clock = _CLOCK.match(row.get("t")) if isinstance(row.get("t"), str) else None
    if clock is None:
        return None
    day = _DAY.match(row["date"]) if isinstance(row.get("date"), str) else None
    try:
        if day is not None:
            local = datetime(int(day[1]), int(day[2]), int(day[3]), int(clock[1]), int(clock[2]), int(clock[3]))
        elif mtime is not None:
            written = datetime.fromtimestamp(mtime)
            local = datetime.combine(written.date(), time(int(clock[1]), int(clock[2]), int(clock[3])))
            if local > written + timedelta(minutes=1):
                local -= timedelta(days=1)
        else:
            return None
        return local.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    except (ValueError, OverflowError, OSError):
        return None


def _first_own(run_real: str) -> int:
    """The number of the first call that this run made itself; the rows before it are copies of the run it went on from."""
    path, _ = _file(run_real, EVENTS_FILE)
    try:
        if path is None:
            return 0
        st = os.stat(path)
        return own_calls(path, st.st_mtime_ns, st.st_size).first
    except OSError:
        return 0


class _AgentRows:
    """The reader `cursor._backward` and `cursor._forward` drive, for `calls.jsonl`: a line that is not a row of this agent is `blank` (not a record of this
    feed at all: not served, not counted, but the cursor moves past it), a row of the agent is a `call` event. Each line is parsed and cleaned once. `mtime` is
    the file's last write, which dates the rows (`iso_of_row`)."""

    oversize_visible = False       # a line too long for a window may be any agent's row: only a forward read, which can see its front, says whose it is

    def __init__(self, agent: str, scrub: Callable[[Any], Any] | None, q: str, mtime: float | None = None, first: int = 0) -> None:
        self.agent = agent
        self.first = first
        self.mtime = mtime
        self.scrub = scrub
        self.needle = q.casefold()
        self._pre = re.compile(rb'"fn"\s*:\s*' + re.escape(json.dumps(agent).encode("ascii")) + rb"\s*[,}]") if _PLAIN_NAME.match(agent) else None
        self._seen: dict[int, tuple[Parsed, dict | None]] = {}

    def _look(self, line: Line) -> tuple[Parsed, dict | None]:
        found = self._seen.get(line.off)
        if found is not None:
            return found
        other = Parsed("unparsed", None, "", True)
        found = (other, None)
        if line.oversize:
            if self._pre is not None and self._pre.search(line.data):                         # the front of a row too long to hold: its `fn` is among its first keys
                found = (Parsed(UNREADABLE, None, "", False, TOO_LONG), unreadable_event(line.off, line.end, TOO_LONG))
        elif self._pre is None or self._pre.search(line.data):                                # the cheap test first: most lines are another agent's, and are never parsed
            try:
                row = json.loads(line.data.decode("utf-8", errors="replace"))
            except (ValueError, RecursionError):
                row = None
            if isinstance(row, dict) and row.get("fn") == self.agent and not (isinstance(row.get("id"), int) and row["id"] < self.first):
                if unencodable(row):
                    found = (Parsed(UNREADABLE, None, "", False, SURROGATE), unreadable_event(line.off, line.end, SURROGATE))
                else:
                    event = clean_event(line.off, line.end, Parsed("call", row, ""), self.scrub)
                    event["kind"], event["ts"] = "call", iso_of_row(row, self.mtime)
                    found = (Parsed("call", row, ""), event)
        self._seen[line.off] = found
        return found

    def parsed(self, line: Line) -> Parsed:
        return self._look(line)[0]

    def event(self, line: Line, parsed: Parsed) -> dict:
        event = self._look(line)[1]
        assert event is not None
        return event

    def matches(self, event: dict) -> bool:
        return not self.needle or self.needle in texts_of(event["raw"]).casefold()


def _read(source: FileSource, rows: _AgentRows, *, after: int | None, before: int | None, limit: int) -> Page:
    """`cursor.read_page` over the rows of one agent: the same windows, reset and budgets (that function builds its own reader, so its few lines are repeated)."""
    limit = max(1, min(int(limit), cursor.PAGE_EVENTS_MAX))
    size = source.size
    reset = False
    if after is not None and after > size:
        reset, after = True, None
    if after is not None:
        return cursor._forward(source, rows, after, limit)  # type: ignore[arg-type]
    tries = cursor.EARLIER_TRIES if (before is not None or rows.needle) else 1
    if before is not None:
        end = min(before, size)
        page = cursor._backward(source, rows, end, limit, tries, cursor.TAIL_BYTES)  # type: ignore[arg-type]
        page.next_after = end
        page.window = None
        return page
    page = cursor._backward(source, rows, size, limit, tries, cursor.TAIL_BYTES)  # type: ignore[arg-type]
    page.reset = reset
    return page


def _meta(page: Page) -> dict:
    """The figures of the first page: the model and the last time of the newest rows, and the first time when the page reaches the start of the file. A
    figure that is not in the rows read is None, and the cost is never added up from a part of the file."""
    meta: dict[str, Any] = {"model": None, "version": None, "cwd": None, "started_at": None, "last_at": None, "usd": None}
    raws = [e["raw"] for e in page.events]
    for raw in reversed(raws):
        if meta["model"] is None and isinstance(raw.get("model"), str):
            meta["model"] = raw["model"]
    if raws:
        meta["last_at"] = page.events[-1]["ts"]
        if page.prev_before is None:
            meta["started_at"] = page.events[0]["ts"]
    return meta


def _envelope(found: Engine, *, source: str, reason: str, live: bool, live_call: dict | None) -> dict:
    return {"session_id": found.session_id, "source": source, "reason": reason, "agent": found.agent, "live": live, "provider_session_id": None, "resume": None,
            "events": [], "next_after": 0, "prev_before": None, "size": 0, "reset": False, "skipped": {}, "meta": None, "live_call": live_call, "truncated": False,
            "run_live": found.run_live, "messages": []}


def page_of_engine(db: Database, store: Any, session_id: str, *, scrub: Callable[[Any], Any] | None = None, after: int | None = None,
                   before: int | None = None, limit: int = 100, q: str = "") -> dict:
    """One page of the calls of the engine agent of chat session `session_id` (the response of the session feed, source "engine" or "none").

    The query is validated by the caller (`page_of_claude` checks its own); `after` and `before` are file offsets of `calls.jsonl`, never both. Raises NotFound
    only through `agent_of` being None for a session that is not an agent's: that is a page with `reason: no_run`, and the route has already refused an
    unknown session."""
    found = resolve(db, store, session_id)
    if found.run_real is None or found.agent is None:
        return _envelope(found, source="none", reason=found.reason or "no_run", live=False, live_call=None)
    name = found.agent["name"]
    entry = _live_entry(found.run_real, name, scrub) if found.run_live else None
    live = entry is not None
    path, why = _file(found.run_real, CALLS_FILE)
    out = _envelope(found, source="engine", reason="", live=live, live_call=entry)
    if before is None:                                  # earlier calls are paged back; their messages came with the first page
        out["messages"] = _talk(found.run_real, name, scrub, TALK_FIRST if after is None else TALK_NEWER)
    try:
        source = FileSource(path) if path is not None else None
    except OSError:
        source, why = None, "file_missing"
    if source is None:
        out["reason"] = why
        out["next_after"] = after or 0
        if not live:
            out["source"] = "none"                      # nothing was ever written and nothing is being written: there is nothing to show
        return out
    rows = _AgentRows(name, scrub, q or "", source.mtime, _first_own(found.run_real))
    page = _read(source, rows, after=after, before=before, limit=limit)
    out.update(events=page.events, next_after=page.next_after, prev_before=page.prev_before, size=source.size, reset=page.reset, truncated=page.truncated)
    if page.window is not None:                          # the first page (no cursor, or a reset): the figures of the agent
        out["meta"] = _meta(page)
    if not page.events and not (q or "").strip() and page.prev_before is None and after is None and before is None:
        out["reason"] = "no_calls"                       # the whole file was looked at and the agent has no row in it
    return out


def jsonl_of_engine(db: Database, store: Any, session_id: str, *, scrub: Callable[[Any], Any] | None = None) -> "session_feed.Jsonl":
    """The agent's calls as `session.jsonl`: one redacted row per line, at most `session_feed.JSONL_BYTES` (then `truncated`)."""
    found = resolve(db, store, session_id)
    if found.run_real is None or found.agent is None:
        return session_feed.Jsonl("none", found.reason or "no_run", b"", False)
    path, why = _file(found.run_real, CALLS_FILE)
    try:
        source = FileSource(path) if path is not None else None
    except OSError:
        source, why = None, "file_missing"
    if source is None:
        return session_feed.Jsonl("none", why, b"", False)
    rows = _AgentRows(found.agent["name"], scrub, "", source.mtime, _first_own(found.run_real))
    out: list[bytes] = []
    total = 0
    for line in iter_lines(source):
        parsed = rows.parsed(line)
        if parsed.blank:
            continue
        event = rows.event(line, parsed)
        row = json.dumps(event["raw"], ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
        if total + len(row) > session_feed.JSONL_BYTES:
            return session_feed.Jsonl("engine", "", b"".join(out), True)
        out.append(row)
        total += len(row)
    return session_feed.Jsonl("engine", "", b"".join(out), False)


# ---- one call's persisted Claude session (D549) -----------------------------------------------------------------------------------------------

def _row_of_call(path: str, agent: str, call: int) -> tuple[dict | None, bool]:
    """`(the parsed row of call `call` of `agent`, whether the whole file was looked through)`. A row starts `{"id": <n>,`: only a line that does is parsed."""
    pre = re.compile(rb'^\{\s*"id"\s*:\s*' + str(call).encode("ascii") + rb"\s*,")
    for line in iter_lines(FileSource(path)):
        if line.off >= CALL_SCAN_BYTES:
            return None, False
        if line.oversize or not pre.match(line.data):             # a row too long to hold is not parsed (its Claude session cannot be read from it)
            continue
        try:
            row = json.loads(line.data.decode("utf-8", errors="replace"))
        except (ValueError, RecursionError):
            continue
        if isinstance(row, dict) and row.get("id") == call and row.get("fn") == agent:
            return row, True
    return None, True                                            # the file was read to its last finished line


def _plain_id(value: Any) -> bool:
    return isinstance(value, str) and bool(SESSION_ID.match(value)) and ".." not in value


def _locate_call(found: Engine, call: int, projects_dir: str | os.PathLike | None, running: dict | None = None) -> Resolved:
    """The Claude file of call `call` of the engine agent `found`, as a `Resolved` (`path` None with a `reason` when there is none). Raises NotFound for a call
    the agent never made. The call's folder (a builder's, or a function agent's `agent-sessions/<agent>`) is the row's `tools.cwd` under the run folder, and the CLI keys its session folder by that real path: a session that is there can be opened again from that folder (`resume`).
    `running` is the same two facts of a call that has no row yet (`_live_as`): they pass the same checks, and `calls.jsonl` is not looked through."""
    assert found.run_real is not None and found.agent is not None
    session_id = found.session_id
    if running is not None:
        tools = running
    else:
        path, why = _file(found.run_real, CALLS_FILE)
        if path is None:
            return Resolved(session_id, None, None, None, why)
        try:
            row, whole = _row_of_call(path, found.agent["name"], call)
        except OSError:
            return Resolved(session_id, None, None, None, "file_missing")
        if row is None:
            if whole:
                raise NotFound("that call")
            return Resolved(session_id, None, None, None, "file_missing")
        tools = row.get("tools") if isinstance(row.get("tools"), dict) else {}
    uuid, cwd = tools.get("session"), tools.get("cwd")
    if not _plain_id(uuid):
        return Resolved(session_id, None, None, None, "file_missing")     # the call kept no session, or names one that is not an id (a path is never followed)
    if not isinstance(cwd, str) or not cwd or os.path.isabs(cwd) or "\x00" in cwd:
        return Resolved(session_id, uuid, None, None, "file_missing")
    try:
        cwd_real = os.path.realpath(os.path.join(found.run_real, cwd))
    except (OSError, ValueError):
        return Resolved(session_id, uuid, None, None, "file_missing")
    if not inside(cwd_real, found.run_real):                    # the call's folder is inside its run folder, or the call is not read
        return Resolved(session_id, uuid, None, None, "file_missing")
    where = default_projects_dir() if projects_dir is None else projects_dir
    hit = locate(where, uuid, encode_cwd(cwd_real))
    return Resolved(session_id, uuid, {"cwd": cwd_real, "session_id": uuid} if hit else None, hit, "" if hit else "file_missing")


def page_of_call(db: Database, store: Any, session_id: str, call: int, *, projects_dir: str | os.PathLike | None = None,
                 scrub: Callable[[Any], Any] | None = None, after: int | None = None, before: int | None = None, limit: int = 100, q: str = "") -> dict:
    """One page of the Claude record that engine call `call` of the agent of chat session `session_id` kept (D549, D565): the same page as a Claude chat, with
    `agent` set. A call that kept no session, or whose file is gone, is a page with `source: "none"` and a `reason`; a call the agent never made is NotFound."""
    session_feed.check_query(after=after, before=before, limit=limit, q=q)
    found = resolve(db, store, session_id)
    if found.run_real is None or found.agent is None:
        return _envelope(found, source="none", reason=found.reason or "no_run", live=False, live_call=None)
    running = _live_as(found, call)
    out = session_feed.page_of_resolved(_locate_call(found, call, projects_dir, running), scrub=scrub, after=after, before=before, limit=limit, q=q or "", live=running is not None)
    out["agent"] = found.agent
    return out


def jsonl_of_call(db: Database, store: Any, session_id: str, call: int, *, projects_dir: str | os.PathLike | None = None,
                  scrub: Callable[[Any], Any] | None = None) -> "session_feed.Jsonl":
    """`page_of_call` as the download `session.jsonl`."""
    found = resolve(db, store, session_id)
    if found.run_real is None or found.agent is None:
        return session_feed.Jsonl("none", found.reason or "no_run", b"", False)
    return session_feed.jsonl_of_resolved(_locate_call(found, call, projects_dir, _live_as(found, call)), scrub=scrub)
