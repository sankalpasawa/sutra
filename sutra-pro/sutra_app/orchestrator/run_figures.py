"""How long a run took, how long it waited for the owner, and what it cost: the one place that says so (D896). The run reports and Work both ask here,
so a run has the same length and the same amount wherever it is shown. It reads the run folder and writes nothing.

The time comes from the events of the run (`run.started`, Identity's `waiting_on_you`, `run.ended`). `timing.json` does not serve for it: the engine writes
that file when a run stops or begins to wait, so the last wait is not in it, and a run that goes on from an earlier one begins with a copy of the file.

The amount is what the engine counted (`budget.usd` of summary.json), because it sets money aside for a call that was cut off and gave no price. An early
engine left the calls of its planner out of that count; then the calls that gave a price are the larger number, and that one is told."""
from __future__ import annotations

import json
import re
from collections import OrderedDict
from collections.abc import Iterable, Iterator
from datetime import datetime
from pathlib import Path
from typing import Any

__all__ = ["RunFiles", "clock_of", "engine_usd", "program_runs", "seconds_between", "spent"]

TAIL_BYTES = 256 * 1024                    # the end of a run stands in its last lines
CENT = 0.005
ENDS_WITH_S = 15                         # a run that is stopped while it waits writes its end a few seconds after the wait
CACHE_SIZE = 2000
RUN_OUTPUT = re.compile(r"run_output/[\w-]+\.json")


def _moment(iso: Any) -> datetime | None:
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")) if isinstance(iso, str) and iso else None
    except ValueError:
        return None


def seconds_between(a: Any, b: Any) -> float | None:
    """From one ISO moment to a later one; None when either is missing or they stand the wrong way round."""
    x, y = _moment(a), _moment(b)
    if x is None or y is None or (x.tzinfo is None) != (y.tzinfo is None):
        return None
    d = (y - x).total_seconds()
    return d if d >= 0 else None


def _bounds(events: Iterable[dict[str, Any]]) -> tuple[str | None, str | None, str | None]:
    """(when it began, when it ended, the last moment written down)."""
    first = began = ended = last = None
    for e in events:
        at = e.get("at")
        if not isinstance(at, str) or not at:
            continue
        first, last = first or at, at
        if e.get("t") == "run.started":
            began = began or at
        elif e.get("t") == "run.ended":
            ended = at
    return began or first, ended, last


def _waits(events: Iterable[dict[str, Any]], end: str | None) -> list[dict[str, str]] | None:
    """From when to when Identity waited for the owner. A wait that is open when the run ends counts until the end. None when no state of Identity was written."""
    out: list[dict[str, str]] = []
    since, known = None, False
    for e in events:
        if e.get("t") != "node" or e.get("fn") != "identity" or not e.get("at"):
            continue
        known = True
        if e.get("status") == "waiting_on_you":
            since = since or e["at"]
        elif since is not None:
            out.append({"from": since, "to": e["at"]})
            since = None
    if since is not None and end:
        out.append({"from": since, "to": end})
    return out if known else None


def clock_of(events: list[dict[str, Any]], over: bool) -> dict[str, Any]:
    """{started, ended, seconds, waits, waited, asks}. `asks` says that it waited to the last. A run that broke off wrote no end: its last sign of life is the end. `ended` is None while it goes on, and
    `seconds` then says how long it has run so far."""
    started, ended, last = _bounds(events)
    end = ended or last
    waits = _waits(events, end)
    left = seconds_between(waits[-1]["to"], end) if waits else None
    return {"started": started, "ended": end if over else ended, "seconds": seconds_between(started, end), "waits": waits, "asks": left is not None and left <= ENDS_WITH_S,
            "waited": None if waits is None else sum(seconds_between(w["from"], w["to"]) or 0.0 for w in waits)}


def program_runs(receipts: Any, folder: Path | None) -> list[dict[str, Any]]:
    """[{workflow, from, to, practice}]: when the program that the team built ran by itself, as practice (on a copy of the real data, where it sends nothing) or for
    real. No agent makes a call in these minutes, so without them a report takes the time for a pause. The clock is the one of this computer, without a zone."""
    out = []
    for r in receipts if isinstance(receipts, list) and folder is not None else ():
        link = r.get("run_output") if isinstance(r, dict) else None
        if not isinstance(link, str) or not RUN_OUTPUT.fullmatch(link):
            continue
        try:
            rec = json.loads((folder / link).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(rec, dict) and seconds_between(rec.get("started_at"), rec.get("ended_at")) is not None:
            out.append({"workflow": rec.get("workflow"), "from": rec["started_at"], "to": rec["ended_at"], "practice": rec.get("dry_run") is True})
    return out


def engine_usd(summary: Any, run_id: str | None) -> float | None:
    """What the engine counted for this run. The summary of an earlier run, which lies in the folder until this run writes its own, does not count."""
    if not isinstance(summary, dict) or (run_id and summary.get("run") not in (None, run_id, run_id.removeprefix("j2-"))):
        return None
    budget = summary.get("budget")
    usd = budget.get("usd") if isinstance(budget, dict) else None
    used = usd.get("used") if isinstance(usd, dict) else None
    return float(used) if isinstance(used, (int, float)) and not isinstance(used, bool) else None


def spent(reported: float | None, counted: float | None) -> tuple[float | None, float | None]:
    """(what the run cost, how much of it was set aside for calls that were cut off) from what the calls reported and what the engine counted."""
    if counted is None or (reported or 0.0) > counted - CENT:
        return reported, None
    return counted, counted - (reported or 0.0)


def _lines(raw: bytes) -> Iterator[dict[str, Any]]:
    for line in raw.splitlines():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if isinstance(row, dict):
            yield row


class RunFiles:
    """The same figures for a list of many runs: only the ends of events.jsonl and the summary are read, and again only when a file has changed."""

    def __init__(self) -> None:
        self._had: OrderedDict[tuple[Any, ...], Any] = OrderedDict()

    def _once(self, path: Path, read: Any, what: str = "") -> Any:
        try:
            st = path.stat()
            key = (what, str(path), st.st_mtime_ns, st.st_size)
            if key not in self._had:
                self._had[key] = read(path)
                while len(self._had) > CACHE_SIZE:
                    self._had.popitem(last=False)
            return self._had[key]
        except (OSError, ValueError, KeyError):
            return None

    def times(self, folder: Path) -> tuple[str | None, str | None]:
        """When the run began, and its end or its last sign of life."""
        def read(path: Path) -> tuple[str | None, str | None]:
            with path.open("rb") as f:
                head = f.readline()
                f.seek(0, 2)
                f.seek(max(0, f.tell() - TAIL_BYTES))
                tail = f.read()
            began, _, _ = _bounds(_lines(head))
            _, ended, last = _bounds(_lines(tail))
            return began, ended or last
        return self._once(folder / "events.jsonl", read) or (None, None)

    def worked(self, folder: Path, now: str | None = None) -> float | None:
        """How many seconds the run was at work, without the times it waited for the owner; None when it wrote no events. `now`: it goes on, and unless it waits it has been at work since its last line."""
        def read(path: Path) -> tuple[float | None, str | None]:
            clock = clock_of(list(_lines(path.read_bytes())), True)
            seconds = clock["seconds"]
            return None if seconds is None else seconds - (clock["waited"] or 0.0), None if clock["asks"] else clock["ended"]
        seconds, busy_since = self._once(folder / "events.jsonl", read, "worked") or (None, None)
        return seconds if seconds is None or now is None else seconds + (seconds_between(busy_since, now) or 0.0)

    def _summary(self, folder: Path) -> tuple[float | None, int]:
        def read(path: Path) -> tuple[float | None, int]:
            summary = json.loads(path.read_text(encoding="utf-8"))
            points = summary.get("done_when") if isinstance(summary, dict) else None
            return engine_usd(summary, folder.name), sum(1 for p in points if isinstance(p, dict) and p.get("pass") is False) if isinstance(points, list) else 0
        return self._once(folder / "summary.json", read) or (None, 0)

    def usd(self, folder: Path) -> float | None:
        return self._summary(folder)[0]

    def open_points(self, folder: Path) -> int:
        """How many of the points you asked for the last check did not pass, as the run report counts them; a point nobody looked at is not one."""
        return self._summary(folder)[1]
