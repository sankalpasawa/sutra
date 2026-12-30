"""The Raw AI chat of a run: Sutra's own reader of `calls.jsonl`, `events.jsonl` and `agent_live.json` for the debugger view (not a J2 file).

    call_list(run_dir, offset=0, limit=DEFAULT_LIMIT, q="", fn="", newest=False, scrub=None)
                                 {total, unkept, matched, offset, limit, usd, fns, after, calls: [row]}: every AI call that the run made itself, in the order
                                 they ended (`newest`: the last one first). Each row is the call's metadata and a short preview of its prompt and reply, never
                                 the full text (the full call is `/api/call?id=`). The engine keeps no words of some calls (those that plan, judge and sum up)
                                 nor of one that broke off: they are rows too, with `kept` false, no `id`, and a `ref` that names them; `unkept` counts them.
                                 A run that went on from an earlier one (`after` names that one, else None) has copies of its calls in the same file: they are
                                 left out.
                                 `q` keeps the calls whose function, model, system prompt, prompt or raw reply hold it (case-insensitive), `fn` those of one
                                 function; `matched` counts them, `total` counts every call, `usd` is what every call of the run cost and `fns` who made them,
                                 with how many each, what those cost, and how many of them were not kept.
    whole_log(run_dir, calls)        `calls`, the `call_log` of a run's state, with the calls that the run took over from the runs before it.
    live_tail(run_dir, scrub=None)   {at, agents: {name: {call, since, text, tool, tools}}}: what each working agent has written so far
                                 (`agent_live.json`, D133), the text capped to LIVE_TEXT_CHARS; {} agents when there is no live file.

They read the folder only; a missing folder, a torn line or a file that is not ours reads as empty. `scrub` takes the secrets out of a text and works before
anything is cut, so that no half of one is left.
"""
import json
import os
from collections.abc import Callable
from datetime import datetime
from functools import lru_cache
from typing import Any, Optional

from sutra_app import oslayer

__all__ = ["call_list", "live_tail", "row_of", "whole_log", "DEFAULT_LIMIT", "MAX_LIMIT", "PREVIEW_CHARS", "LIVE_TEXT_CHARS", "Q_CHARS"]

DEFAULT_LIMIT = 200       # rows per page when the client does not ask
MAX_LIMIT = 500           # the most rows one answer carries
PREVIEW_FROM = 4000       # the beginning of a text that its preview is made of
PREVIEW_CHARS = 160       # the prompt and reply previews of a row
REASON_CHARS = 240        # the call's own reason line, cut
LIVE_TEXT_CHARS = 20000   # the most of one agent's live text sent
Q_CHARS = 200             # the longest search text taken
CALLS_FILE = "calls.jsonl"
LIVE_FILE = "agent_live.json"
LIVE_SCHEMA = "agent-live/1"


def _short(value: Any, n: int, scrub: Callable[[Any], Any]) -> str:
    text = value if isinstance(value, str) else ""
    front = " ".join(scrub(text[:PREVIEW_FROM]).split())
    if len(front) <= n < len(text):              # it began with much white space: only the whole text says what comes next
        front = " ".join(scrub(text).split())
    return front if len(front) <= n else front[: n - 1].rstrip() + "…"


def _num(value: Any) -> Optional[float]:
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def row_of(rec: dict, scrub: Callable[[Any], Any] = lambda text: text) -> dict:
    """One call as a list row: metadata and previews, no full text."""
    tokens = rec.get("tokens") if isinstance(rec.get("tokens"), dict) else None
    chars = rec.get("chars") if isinstance(rec.get("chars"), dict) else {}
    system, prompt, raw = (rec.get(k) if isinstance(rec.get(k), str) else "" for k in ("system", "prompt", "raw"))
    return {
        "id": rec.get("id"),
        "kept": True,
        "t": rec.get("t") if isinstance(rec.get("t"), str) else None,
        "seconds": _num(rec.get("seconds")),
        "fn": rec.get("fn") if isinstance(rec.get("fn"), str) else "",
        "step": rec.get("step"),
        "cycle": rec.get("cycle"),
        "atom": rec.get("atom") if isinstance(rec.get("atom"), str) else None,
        "model": rec.get("model") if isinstance(rec.get("model"), str) else None,
        "provider": rec.get("provider") if isinstance(rec.get("provider"), str) else None,
        "usd": _num(rec.get("usd")),
        "tokens": {"input": _num(tokens.get("input")), "output": _num(tokens.get("output"))} if tokens else None,
        "chars": {"system": len(system), "prompt": len(prompt), "reply": len(raw),
                  "total": _num(chars.get("prompt")) or len(system) + len(prompt)},
        "reason": _short(rec.get("reason"), REASON_CHARS, scrub) or None,
        "prompt_preview": _short(prompt, PREVIEW_CHARS, scrub),
        "reply_preview": _short(raw, PREVIEW_CHARS, scrub),
    }


def _matches(rec: dict, needle: str) -> bool:
    for k in ("fn", "model", "atom", "system", "prompt", "raw"):
        v = rec.get(k)
        if isinstance(v, str) and needle in v.lower():
            return True
    return False


def _clamp(value: Any, default: int, low: int, high: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return default
    return max(low, min(high, n))


def _clock(at: Any) -> Optional[str]:
    """The moment of an event as `calls.jsonl` writes the time: the clock of this computer."""
    try:
        return datetime.fromisoformat(at.replace("Z", "+00:00")).astimezone().strftime("%H:%M:%S")
    except (AttributeError, ValueError, OSError, OverflowError):
        return None


def _unkept_row(request: dict, n: int) -> dict:
    """A call of which only the usage is known."""
    text = {k: request.get(k) if isinstance(request.get(k), str) else None for k in ("fn", "model", "provider")}
    read, wrote = _num(request.get("tokens_in")), _num(request.get("tokens_out"))
    return {"id": None, "ref": f"u{n}", "kept": False, "ok": request.get("ok") is not False, "t": _clock(request.get("at")), "seconds": _num(request.get("seconds")),
            **text, "fn": text["fn"] or "", "usd": _num(request.get("usd")), "tokens": {"input": read, "output": wrote} if read or wrote else None}


def _own_calls(run_dir: str):
    from sutra_app.orchestrator.session_feed.own_calls import EVENTS_FILE, NOTHING, own_calls
    path = os.path.join(run_dir, EVENTS_FILE)
    try:
        st = os.stat(path)
        return own_calls(path, st.st_mtime_ns, st.st_size)
    except OSError:
        return NOTHING


def call_list(run_dir: Optional[str], offset: Any = 0, limit: Any = DEFAULT_LIMIT, q: Any = "", fn: Any = "", newest: bool = False,
              scrub: Callable[[Any], Any] = lambda text: text) -> dict:
    from sutra_app.orchestrator.session_feed.own_calls import number_of
    offset = _clamp(offset, 0, 0, 10 ** 9)
    limit = _clamp(limit, DEFAULT_LIMIT, 1, MAX_LIMIT)
    needle = (q if isinstance(q, str) else "").strip().lower()[:Q_CHARS]
    own = _own_calls(run_dir) if run_dir else None
    requests = own.requests if own else ()
    place: dict = {}                             # the number of a call: its request, the last one when it was tried again
    for i, request in enumerate(requests):
        if (number := number_of(request)) is not None:
            place[number] = i
    total = 0
    usd = 0.0
    fns: dict = {}                               # who: [how many calls, what they cost, how many have no words here]
    found: list = []                             # (its place, where its line begins in the file or None)
    kept = set()
    path = os.path.join(run_dir, CALLS_FILE) if run_dir else None

    def count(who: str, cost: Any, unkept: int = 0) -> None:
        nonlocal total, usd
        total += 1
        usd += _num(cost) or 0
        mine = fns.setdefault(who, [0, 0.0, 0])
        mine[0] += 1
        mine[1] += _num(cost) or 0
        mine[2] += unkept

    if path and os.path.isfile(path):
        with open(path, "rb") as f:
            start = 0
            for line in f:
                at, start = start, start + len(line)
                rec = _record(line)
                if rec is None or (isinstance(rec.get("id"), int) and rec["id"] < own.first):
                    continue
                i = place.get(rec.get("id"))
                kept.add(i)
                who = rec.get("fn") if isinstance(rec.get("fn"), str) else ""
                count(who, rec.get("usd") if i is None else requests[i].get("usd"))
                if (not fn or who == fn) and (not needle or _matches(rec, needle)):
                    found.append((len(requests) if i is None else i, at))
    for i, request in enumerate(requests):
        if i in kept:
            continue
        who = request.get("fn") if isinstance(request.get("fn"), str) else ""
        count(who, request.get("usd"), 1)
        if (not fn or who == fn) and not needle:
            found.append((i, None))
    found.sort(key=lambda x: x[0])               # it keeps the order of the file where the places are the same
    if newest:
        found.reverse()
    rows = [_unkept_row(requests[i], i) if at is None else row_of(_record_at(path, at), scrub) for i, at in found[offset:offset + limit]]
    who_made = [{"fn": name, "calls": n, "usd": round(cost, 6), "unkept": unkept} for name, (n, cost, unkept) in fns.items()]
    return {"total": total, "unkept": len(requests) - len(kept - {None}), "matched": len(found), "offset": offset, "limit": limit, "q": needle, "usd": round(usd, 6),
            "fns": who_made, "after": _before(run_dir) if own and own.went_on else None, "calls": rows}


def _record(line: bytes) -> Optional[dict]:
    try:
        rec = json.loads(line.decode("utf-8", errors="replace"))
    except ValueError:
        return None
    return rec if isinstance(rec, dict) else None


def _record_at(path: str, at: int) -> dict:
    with open(path, "rb") as f:
        f.seek(at)
        return _record(f.readline()) or {}


def _before(run_dir: str) -> str:
    """The run that this one went on from; "" when its record does not name it."""
    try:
        with open(os.path.join(run_dir, "task.json"), encoding="utf-8") as f:
            task = json.load(f)
    except (OSError, ValueError):
        return ""
    seed = task.get("seed_from") if isinstance(task, dict) else None
    return seed if isinstance(seed, str) else ""


def whole_log(run_dir: Optional[str], calls: Any) -> list:
    """The engine's live state has only the calls since the run went on, and a saved one has the earlier ones with a clock time that belongs to another day.
    The earlier calls come first, each with its moment (`at`); one whose moment no record tells is left out."""
    rows = calls if isinstance(calls, list) else []
    if not run_dir or not _before(run_dir):
        return rows
    first = _own_calls(run_dir).first
    return [*_taken_over(run_dir, first), *(c for c in rows if isinstance(c, dict) and (_num(c.get("id")) or 0) >= first)]


@lru_cache(maxsize=32)
def _taken_over(run_dir: str, first: int) -> tuple[dict, ...]:
    """The calls in the file of this run that have a number below `first`: the runs before it made them. They never change."""
    from sutra_app.orchestrator.session_feed.own_calls import number_of
    moments: dict = {}
    at, seen = run_dir, set()
    while (before := _before(at)) and before == os.path.basename(before) and before not in seen:
        seen.add(before)
        at = os.path.join(os.path.dirname(run_dir), before)
        for request in _own_calls(at).requests:
            moments.setdefault(number_of(request), request.get("at"))
    try:
        with open(os.path.join(run_dir, CALLS_FILE), "rb") as f:
            rows = [rec for line in f if (rec := _record(line)) and isinstance(rec.get("id"), int) and rec["id"] < first and moments.get(rec["id"])]
    except OSError:
        return ()
    return tuple({**{k: rec.get(k) for k in ("id", "fn", "step", "t", "seconds", "model", "usd")}, "at": moments[rec["id"]]} for rec in rows)


def live_tail(run_dir: Optional[str], scrub: Callable[[Any], Any] = lambda text: text) -> dict:
    empty = {"at": None, "agents": {}}
    if not run_dir:
        return empty
    try:
        doc = json.loads(oslayer.read_text(os.path.join(run_dir, LIVE_FILE)))
    except (OSError, ValueError):
        return empty
    if not isinstance(doc, dict) or doc.get("schema") != LIVE_SCHEMA or not isinstance(doc.get("agents"), dict):
        return empty
    agents = {}
    for name, entry in list(doc["agents"].items())[:64]:
        if not isinstance(name, str) or not isinstance(entry, dict):
            continue
        text = scrub(entry["text"]) if isinstance(entry.get("text"), str) else ""
        agents[name] = {"call": entry.get("call"), "since": _num(entry.get("since")), "step": _num(entry.get("step")),
                        "text": text[-LIVE_TEXT_CHARS:], "tool": scrub(entry["tool"]) if isinstance(entry.get("tool"), str) else "",
                        "tools": _num(entry.get("tools")) or 0}
    return {"at": _num(doc.get("at")), "agents": agents}
