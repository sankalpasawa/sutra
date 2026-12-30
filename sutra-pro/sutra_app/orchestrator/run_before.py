"""What a run did itself, when it went on from an earlier run (D896). The engine begins such a run (`seed: rehydrated` in `run.started`) with the workflows,
the check results, the last checks and the answers of the earlier one, and the folder of the earlier run is copied into the new one. A report counts
what THIS run did, so what was there already is taken out or marked here, before anything is counted. Nothing is written.

What was there is told apart by the clock where the record has one (check results, files), by the events of this run (a workflow that this run worked on
has a call or a `running` in them), and by comparing with the folder of the earlier run (its answers and its last checks stand first in the lists)."""
from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any

__all__ = ["goes_on_from", "own_record", "taken_over", "made_before"]

GOES_ON = re.compile(r"\bContinuing (?:from )?run ([\w-]+)")       # the line that the engine writes first (engine/rehydrate.py)
OVER = ("done", "failed", "superseded")
COPIED = ("timing.json", "report.json", "autofix.json")            # written late in a run: until then the earlier run's lie there
FILE_SLACK_S = 5                                                   # a file that was copied gets the time of the copy, when the run begins


def _list(v: Any) -> list[Any]:
    return v if isinstance(v, list) else []


def _dict(v: Any) -> dict[str, Any]:
    return v if isinstance(v, dict) else {}


def _json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def goes_on_from(rec: dict[str, Any]) -> str | None:
    """The id of the run whose work this one took over; None for a run that began anew (also one that only got the files of an earlier one)."""
    events = rec.get("events.jsonl") or []
    if next((e.get("seed") for e in events if e.get("t") == "run.started"), None) != "rehydrated":
        return None
    said = (GOES_ON.search(e["text"]) for e in events if e.get("t") == "say" and e.get("who") == "system" and isinstance(e.get("text"), str))
    return next((m.group(1) for m in said if m), None) or _dict(rec.get("task.json")).get("seed_from") or None


def _local(iso: str) -> str:
    """A moment of the events as the clock of this computer writes it in the check results and the list of files."""
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone().replace(tzinfo=None).isoformat(timespec="seconds")


def _began(rec: dict[str, Any]) -> str | None:
    at = next((e.get("at") for e in rec.get("events.jsonl") or [] if e.get("t") == "run.started"), None)
    return at if isinstance(at, str) and at else None


def own_record(rec: dict[str, Any], folder: Path | None, before: str) -> dict[str, Any]:
    """The record without what the earlier run left in it."""
    out = dict(rec)
    began = _began(rec)
    if began and isinstance(rec.get("receipts.jsonl"), list):
        since = _local(began)
        out["receipts.jsonl"] = [r for r in rec["receipts.jsonl"] if not isinstance(r.get("t"), str) or r["t"][:19] >= since]
    summary = dict(_dict(rec.get("summary.json")))
    # both counts of work points go on from those of the earlier run
    summary["budget"] = {k: v for k, v in _dict(summary.get("budget")).items() if k not in ("used", "granted")}
    earlier = folder.parent / before if folder is not None and Path(before).name == before else None
    if earlier is None or not earlier.is_dir():
        summary.pop("questions_to_user", None)                     # nobody can tell any more which of them this run asked
    else:
        was = _dict(_json(earlier / "summary.json"))
        if was and summary.get("run") == was.get("run"):
            summary = {}                                           # this run never wrote its own
        for key in ("questions_to_user", "audits"):
            if key in summary:
                summary[key] = _list(summary[key])[len(_list(was.get(key))):]
        if isinstance(rec.get("audits.json"), list):
            out["audits.json"] = rec["audits.json"][len(_list(_json(earlier / "audits.json"))):]
        for name in COPIED:
            if rec.get(name) is not None and rec[name] == _json(earlier / name):
                out[name] = {} if isinstance(rec[name], dict) else []
        plan, old = _dict(summary.get("realization")), _dict(was.get("realization"))
        if plan and plan.get("proposal_brief") == old.get("proposal_brief"):
            summary["realization"] = {}
    if not out.get("audits.json") and not summary.get("audits"):
        # the points still say how they stood at the last check of the earlier run
        summary["done_when"] = [{**d, "pass": None} for d in _list(summary.get("done_when")) if isinstance(d, dict)]
    if rec.get("summary.json") is not None:
        out["summary.json"] = summary
    return out


def taken_over(workflow: dict[str, Any], events: list[dict[str, Any]]) -> bool:
    """A workflow that was finished when this run began, and that this run did not work on again."""
    wid = workflow.get("id")
    if workflow.get("status") not in OVER:
        return False
    return not any((e.get("t") == "usage" and wid in (e.get("fn"), e.get("step"))) or (e.get("t") == "step" and e.get("step") == wid and e.get("status") == "running")
                   for e in events)


def made_before(row: dict[str, Any], rec: dict[str, Any]) -> bool:
    """A file of the list that came with the earlier run."""
    began, at = _began(rec), row.get("time")
    if not began or not isinstance(at, str):
        return False
    try:
        return (datetime.fromisoformat(at[:19]) - datetime.fromisoformat(_local(began))).total_seconds() <= FILE_SLACK_S
    except ValueError:
        return False
