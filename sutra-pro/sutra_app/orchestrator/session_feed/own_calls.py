"""Which model calls a run made itself, from its `events.jsonl`.

`calls.jsonl` cannot say it alone: a run that goes on from an earlier one starts with a copy of that run's calls, and the engine writes no row for the calls that
plan, judge and sum up, nor for one that broke off. The `usage` events hold every request of this run and of no other, each with the number of its row
(`call_ref`: `<run id>:<number>`, or `r:<request id>` for one that has no number).
"""
import json
import re
import sys
from functools import lru_cache
from typing import NamedTuple

from sutra_app.orchestrator.session_feed.clean import unencodable

__all__ = ["EVENTS_FILE", "NOTHING", "OwnCalls", "own_calls", "number_of"]

EVENTS_FILE = "events.jsonl"
_NUMBERED = re.compile(r"(?!r:).+:([1-9]\d{0,8})")


class OwnCalls(NamedTuple):
    requests: tuple[dict, ...]      # the `usage` events, in order
    first: int                      # the number of the first call of this run: a row with a smaller one was copied from the run before it
    went_on: bool                   # it began with the record of an earlier run


NOTHING = OwnCalls((), 0, False)


def number_of(request: dict) -> int | None:
    """The number of the row in `calls.jsonl` that this request has, when the engine gave it one."""
    ref = request.get("call_ref")
    hit = _NUMBERED.fullmatch(ref) if isinstance(ref, str) else None
    return int(hit[1]) if hit else None


@lru_cache(maxsize=16)
def own_calls(path: str, mtime_ns: int, size: int) -> OwnCalls:
    """The requests in the `events.jsonl` at `path`. The stamp is part of the question: a run at work is asked every second, and its file is read again only
    when it has grown."""
    requests, went_on = [], False
    with open(path, "rb") as fh:
        for line in fh:
            if b'"usage"' not in line and b'"run.started"' not in line:
                continue
            try:
                e = json.loads(line.decode("utf-8", errors="replace"))
            except (ValueError, RecursionError):
                continue
            if not isinstance(e, dict) or unencodable(e):
                continue
            if e.get("t") == "run.started":
                went_on = e.get("seed") == "rehydrated"
            elif e.get("t") == "usage":
                requests.append(e)
    numbers = [n for n in map(number_of, requests) if n is not None]
    return OwnCalls(tuple(requests), min(numbers, default=sys.maxsize) if went_on else 0, went_on)
