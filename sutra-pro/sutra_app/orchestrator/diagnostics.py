"""Run reports (D794): a READ-ONLY reading of the runs this machine recorded.

Logs -> Run reports shows how every project's runs went and, for one run, what each stage did, every model call,
the checks, the artifacts, the issues and what the record does not show. Everything here is read from two places and written nowhere:

    the `tasks` and `org_nodes` rows (which runs exist, their team, status and times), and
    the run folder `<data dir>/<team home>/runs/<run id>/` the engine writes (events.jsonl, workflows.json, summary.json, report.json,
    timing.json, audits.json, artifacts.json, autofix.json, receipts.jsonl, run.stderr.log).

Rules this module keeps:
  - It never writes: no table, no file, no hook into a run. A run that is being written is read as it stands; a half-written line is skipped.
  - A value the record does not hold is None (left out on the page), never 0, and the gap is listed.
  - Findings come from fixed rules over recorded facts. Each has a stable fingerprint (rule + component), never derived from wording, so the
    same problem in two runs groups into one issue. A recovered attempt and missing evidence are kept apart from an open failure.
  - It never reads a prompt, a reply or a system text (calls.jsonl, chat.jsonl): the model-call ledger comes from the `usage` events, which
    hold who, which model, tokens, cost, time and whether the call finished. The router scrubs every secret before it answers.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Any, Iterable

from sutra_app.engine.went_on import cut_off, done_by_others
from sutra_app.orchestrator.run_before import goes_on_from, made_before, own_record, taken_over
from sutra_app.orchestrator.run_figures import clock_of, engine_usd, program_runs, seconds_between, spent
from sutra_app.orchestrator.run_tries import check_rows, first_try, point_state, questions_asked, review_note, stopped_by, tries_of

__all__ = ["SCHEMA", "fingerprint", "read_folder", "diagnose_run", "overview", "DiagnosticsReader"]

SCHEMA = "sutra.system-diagnostics/1"
MAX_FILE_BYTES = 32 * 1024 * 1024          # a file larger than this is not read (listed as a gap): the page must stay quick
MAX_TIMELINE = 3000                        # the timeline keeps the first N non-heartbeat events (the count says when it was cut)
STDERR_TAIL = 1200
CACHE_SIZE = 64
FILES = ("events.jsonl", "workflows.json", "summary.json", "report.json", "timing.json", "audits.json", "artifacts.json", "autofix.json",
         "task.json", "settings.json", "receipts.jsonl", "run.stderr.log")
FINISHED_OK = ("done",)
FINISHED_PARTLY = ("done_with_open_items",)
ENDED = ("done", "done_with_open_items", "stopped", "crashed", "cancelled")
LIVE = ("starting", "running", "waiting_user")
COV = ("Turn events", "Model-call usage", "Start / end time", "Token split", "Cost", "Decision rationale", "Hand-off target", "Stable IDs")
COMPONENTS = (("identity", "Identity"), ("adaptation", "Adaptation"), ("priority", "Priority"), ("coordination", "Coordination"),
              ("builders", "Builders (W-*)"), ("audit", "Audit"))
BUILDER = re.compile(r"^W-\d+[a-z]?$")


def fingerprint(rule: str, component: str) -> str:
    """A stable key from the detector rule and the component it is about, never from the words shown."""
    return hashlib.sha256(f"{rule}\0{component}".encode()).hexdigest()[:16]


# ---- reading a run folder ------------------------------------------------------------------------------------------------------------

def _read_text(path: Path, gaps: list[dict[str, Any]]) -> str | None:
    try:
        if not path.is_file():
            return None
        if path.stat().st_size > MAX_FILE_BYTES:
            gaps.append(_gap("notverified", path.name, f"{path.name} is larger than {MAX_FILE_BYTES // (1024 * 1024)} MB, so it was not read.", path.name))
            return None
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        gaps.append(_gap("notverified", path.name, f"{path.name} could not be read.", path.name))
        return None


def _gap(cat: str, area: str, text: str, source: str) -> dict[str, Any]:
    return {"cat": cat, "area": area, "text": text, "source": source}


def read_folder(folder: Path | None) -> dict[str, Any]:
    """The run folder's records, parsed. A file that is missing is None; a malformed JSON file is None with a gap; a JSONL file keeps the
    lines that parse (a line being written is skipped)."""
    out: dict[str, Any] = {name: None for name in FILES}
    gaps: list[dict[str, Any]] = []
    out["_gaps"] = gaps
    out["_folder"] = False
    if folder is None:
        return out
    try:
        out["_folder"] = folder.is_dir()
    except OSError:
        out["_folder"] = False
    if not out["_folder"]:
        return out
    for name in FILES:
        text = _read_text(folder / name, gaps)
        if text is None:
            continue
        if name == "run.stderr.log":
            out[name] = text
        elif name.endswith(".jsonl"):
            rows, bad = [], 0
            for line in text.splitlines():
                if not line.strip():
                    continue
                try:
                    row = json.loads(line)
                except ValueError:
                    bad += 1
                    continue
                if isinstance(row, dict):
                    rows.append(row)
            if bad:
                gaps.append(_gap("notverified", name, f"{bad} line(s) of {name} could not be read (a line may still have been being written).", name))
            out[name] = rows
        else:
            try:
                out[name] = json.loads(text)
            except ValueError:
                gaps.append(_gap("notverified", name, f"{name} is not valid JSON, so it was not used.", name))
    return out


# ---- small helpers -------------------------------------------------------------------------------------------------------------------

def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _int(v: Any) -> int | None:
    return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _dict(v: Any) -> dict[str, Any]:
    return v if isinstance(v, dict) else {}


def _list(v: Any) -> list[Any]:
    return v if isinstance(v, list) else []


def _str(v: Any) -> str:
    return v if isinstance(v, str) else ("" if v is None else str(v))


def _clip(text: str, n: int = 600) -> str:
    text = text.strip()
    return text if len(text) <= n else text[: n - 1] + "…"


def _family(model: str) -> str:
    m = model.lower()
    for fam in ("opus", "sonnet", "haiku", "fable", "gpt", "codex", "gemini"):
        if fam in m:
            return fam
    return m or "unknown"


def _component_of(fn: str) -> str:
    if BUILDER.match(fn):
        return "builders"
    if fn in ("planner", "judge", "validator"):
        return "adaptation"
    return fn or "unknown"


# ---- one run -------------------------------------------------------------------------------------------------------------------------

def _model_calls(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    calls = []
    for e in events:
        if e.get("t") != "usage":
            continue
        calls.append({
            "n": len(calls) + 1, "at": _str(e.get("at")) or None, "fn": _str(e.get("fn")) or None, "step": _str(e.get("step")) or None,
            "atom": _str(e.get("atom")) or None, "provider": _str(e.get("provider")) or None, "model": _str(e.get("model")) or None,
            "purpose": _str(e.get("purpose")) or None, "ok": e.get("ok") is not False, "tokens_in": _int(e.get("tokens_in")),
            "tokens_out": _int(e.get("tokens_out")), "usd": _num(e.get("usd")), "seconds": _num(e.get("seconds")),
            "detail": _clip(_str(e.get("how") or e.get("error") or e.get("detail")), 300) or None,
        })
    return calls


def _sum(rows: Iterable[dict[str, Any]], key: str) -> float | None:
    vals = [r[key] for r in rows if r.get(key) is not None]
    return sum(vals) if vals else None


def _totals(calls: list[dict[str, Any]], timing: dict[str, Any], task: dict[str, Any], clock: dict[str, Any], counted: float | None) -> dict[str, Any]:
    ok = [c for c in calls if c["ok"]]
    wall, waited = clock["seconds"], clock["waited"]
    if wall is None:
        wall = _num(timing.get("wall_seconds"))
    if wall is None and task.get("started_at") and task.get("ended_at"):
        wall = float(task["ended_at"] - task["started_at"])
    usd, aside = spent(_sum(calls, "usd"), counted)
    return {"calls_ok": len(ok), "calls_incomplete": len(calls) - len(ok), "tokens_in": _sum(calls, "tokens_in"), "tokens_out": _sum(calls, "tokens_out"),
            "usd": usd, "set_aside_usd": aside, "inference_seconds": _sum(ok, "seconds"), "wall_seconds": wall,
            "checks_seconds": _num(timing.get("checks_seconds")), "requester_wait_seconds": _num(timing.get("requester_wait_seconds")) if waited is None else waited}


def _timeline(events: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int]:
    rows, total = [], 0
    for e in events:
        kind = _str(e.get("t"))
        if kind in ("heartbeat", "usage", "atom"):
            continue
        total += 1
        if len(rows) >= MAX_TIMELINE:
            continue
        if kind == "node":
            who, what, detail = _str(e.get("fn") or e.get("step")), _str(e.get("status")), _str(e.get("detail"))
        elif kind == "step":
            who, what = _str(e.get("step")), _str(e.get("status"))
            hand = ", ".join(_str(x) for x in _list(e.get("handoff")))
            detail = _str(e.get("name")) + (f" · hands off to {hand}" if hand else "")
        elif kind == "say":
            who, what, detail = _str(e.get("who")), "said", _clip(_str(e.get("text")), 400)
        else:
            who, what, detail = "run", kind, _str(e.get("outcome") or e.get("status") or "")
        rows.append({"n": total, "at": _str(e.get("at")) or None, "kind": kind, "who": who or None, "status": what or None, "detail": detail or None})
    return rows, total


def _workflows(wfs: list[Any], calls: list[dict[str, Any]], checked: list[dict[str, Any]], events: list[dict[str, Any]], before: str | None, nothing_open: bool = False) -> list[dict[str, Any]]:
    out, rows = [], [w for w in wfs if isinstance(w, dict)]
    for w in rows:
        wid = _str(w.get("id"))
        # what the stop of a run cut off did not fail: another workflow does its work, or it stands where it was
        status = "superseded" if done_by_others(rows, w, nothing_open) else "stopped" if cut_off(w) else _str(w.get("status")) or None
        mine = [c for c in calls if c["fn"] == wid or c["step"] == wid]
        planned = _str(_dict(w.get("how")).get("model")) or None
        used = sorted({_family(_str(c["model"])) for c in mine if c["model"]})
        off = [f for f in used if planned and f != _family(planned)]
        ok = [c for c in mine if c["ok"]]
        out.append({
            "id": wid, "name": _str(w.get("name")), "status": status, "stage": _str(w.get("stage")) or None,
            "agent": _str(w.get("agent")) or None, "purpose": _clip(_str(w.get("purpose")), 400) or None, "cycle": _int(w.get("cycle")),
            "planned_model": planned, "models_used": used, "off_plan_models": off, "calls": len(mine), "incomplete": len(mine) - len(ok),
            "tokens_in": _sum(mine, "tokens_in"), "tokens_out": _sum(mine, "tokens_out"), "usd": _sum(mine, "usd"),
            "calls_used": _int(w.get("calls_used")), "retries": _int(w.get("retries_used")), "outputs": [_str(x) for x in _list(w.get("outputs"))],
            "dependencies": [_str(x) for x in _list(w.get("dependencies"))], "completion_check": _clip(_str(w.get("completion_check")), 400) or None,
            "envelope": _dict(w.get("envelope")) or None, "taken_over": before is not None and taken_over(w, events), **tries_of(w, checked),
        })
    return out


def _models(calls: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by: dict[str, dict[str, Any]] = {}
    for c in calls:
        key = c["model"] or "not recorded"
        m = by.setdefault(key, {"model": key, "family": _family(key) if c["model"] else "unknown", "provider": c["provider"], "calls": 0,
                                "incomplete": 0, "tokens_in": None, "tokens_out": None, "usd": None})
        m["calls"] += 1
        if not c["ok"]:
            m["incomplete"] += 1
        for k in ("tokens_in", "tokens_out", "usd"):
            if c[k] is not None:
                m[k] = (m[k] or 0) + c[k]
    total = sum(m["usd"] or 0 for m in by.values())
    for m in by.values():
        m["share_of_cost_pct"] = round((m["usd"] or 0) / total * 100) if total and m["usd"] is not None else None
    return sorted(by.values(), key=lambda m: -(m["usd"] or 0))


def _checks(audits: Any, summary: dict[str, Any]) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """The final review's results (the last audit cycle), its rubric and extra issues, then the done-when items. None when no audit ran. Whether the
    review passed is what the Reviewer decided (`all_pass`); only a record without that word is worked out from its points."""
    rows: list[dict[str, Any]] = []

    def add(group: str, r: dict[str, Any], check: str, note: str) -> None:
        state = point_state(r.get("verdict"), r.get("pass"))
        rows.append({"id": _str(r.get("id")) or None, "group": group, "item": r.get("item") if group == "Done-when" else None, "check": _clip(check, 400),
                     "verdict": _str(r.get("verdict")).upper() or None, "state": state, "pass": None if state in (None, "unchecked") else state != "wrong",
                     "note": _clip(note, 500) or None, "severity": _str(r.get("severity")) or None, "confidence": _str(r.get("confidence")) or None})

    def result(last: dict[str, Any]) -> dict[str, Any]:
        said = [r["state"] for r in rows if r["state"]]
        worked_out = all(state in ("passed", "remark") for state in said) if said else None
        return {"cycle": _int(last.get("cycle")), "version": _int(last.get("version")), "all_pass": last["all_pass"] if isinstance(last.get("all_pass"), bool) else worked_out}

    if isinstance(audits, list) and audits and isinstance(audits[-1], dict):
        last = audits[-1]
        for group, items in (("Done-when", last.get("results")), ("Rubric", last.get("rubric")), ("Extra issue", last.get("extra_issues"))):
            for r in _list(items):
                if isinstance(r, dict):
                    add(group, r, _str(r.get("criterion") or r.get("title") or r.get("detail")), _str(r.get("note") or r.get("reason") or r.get("actual")))
        return rows, result(last)
    said = [a for a in _list(summary.get("audits")) if isinstance(a, dict)]
    if said:
        for v in _list(said[-1].get("verdicts")):
            if isinstance(v, dict):
                add("Done-when", v, _str(v.get("item")), "")
        return rows, result(said[-1])
    return rows, None


def _done_when(summary: dict[str, Any], checks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The points of the brief. `pass` is what the run went by; `state` tells a point that is not right from one that could not be checked."""
    found = {c["item"]: c["state"] for c in checks if isinstance(c.get("item"), int)}
    out = []
    for d in _list(summary.get("done_when")):
        if isinstance(d, dict):
            passed = d.get("pass") if isinstance(d.get("pass"), bool) else None
            seen = found.get(d.get("item"))
            fits = seen is not None and passed is not None and (seen in ("passed", "remark")) == passed
            out.append({"item": d.get("item"), "criterion": _clip(_str(d.get("criterion")), 400), "pass": passed, "state": seen if fits else point_state(None, passed)})
    return out


def _raised(raises: Any) -> int:
    """How often the owner gave more budget. The credits that code itself tops up from dollars that are left are no new budget
    (the engine counts the same way: `raises_words` in j2.py)."""
    return sum(1 for r in _list(raises) if isinstance(r, dict) and not (r.get("code") and "Requester" not in _str(r.get("why"))))


def _artifacts(art: Any, workflows: list[dict[str, Any]], status: str, rec: dict[str, Any], before: str | None) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    rows = [r for r in _list(_dict(art).get("rows")) if isinstance(r, dict)]
    delivered = status in FINISHED_OK + FINISHED_PARTLY
    files = {_str(r.get("file")) for r in rows}
    out = []
    for r in rows:
        if before is not None and made_before(r, rec):
            continue
        life = ["Expected" if r.get("workflows") else None, "Created"]
        if r.get("deliverable") and delivered:
            life.append("Delivered")
        out.append({"name": _str(r.get("name")) or _str(r.get("file")), "file": _str(r.get("file")) or None, "kind": _str(r.get("kind") or r.get("type")) or None,
                    "deliverable": bool(r.get("deliverable")), "workflows": [_str(x) for x in _list(r.get("workflows"))], "time": _str(r.get("time")) or None,
                    "lifecycle": [x for x in life if x]})
    missing = []
    for w in workflows if status in ENDED else ():      # the engine lists the files when the run ends: before that nothing can be said to be missing
        if w["status"] != "done" or w["taken_over"]:
            continue
        for o in w["outputs"]:
            if "/" in o or "." in o:
                if not any(f == o or f.endswith("/" + o) or o.endswith(f) for f in files if f):
                    missing.append({"name": o, "workflow": w["id"]})
    return out, missing


def _stage_path(task: dict[str, Any], calls: list[dict[str, Any]], workflows: list[dict[str, Any]], summary: dict[str, Any],
                audit: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The six high-level steps of the prototype's "What happened": each one's state from the record, never from the pipeline's shape."""
    fns = {c["fn"] for c in calls if c["fn"]}
    status = task["status"]
    steps = []

    def add(key: str, label: str, tone: str, state: str, note: str) -> None:
        steps.append({"id": key, "label": label, "tone": tone, "state": state, "note": note})

    if "identity" in fns:
        add("identity", "Request understood", "ok", "Recorded", "The request was turned into a project goal.")
    else:
        add("identity", "Request understood", "miss", "Not recorded", "No model call of Identity is recorded.")
    rejected = _list(summary.get("validator_rejections"))
    if workflows:
        add("planning", "Work planned", "warn" if rejected else "ok", "Needs review" if rejected else "Recorded",
            f"{len(workflows)} work item(s) registered" + (f"; {len(rejected)} rejected by the plan check." if rejected else "."))
    elif {"adaptation", "planner"} & fns:
        add("planning", "Work planned", "warn", "Could not fully verify", "Planning calls ran but no work item was registered.")
    else:
        add("planning", "Work planned", "miss", "Not reached", "No plan is recorded.")
    if workflows:
        done = sum(1 for w in workflows if w["status"] == "done")
        failed = sum(1 for w in workflows if w["status"] == "failed")
        if failed:
            add("builders", "Work built", "bad", "Needs attention", f"{done} of {len(workflows)} done, {failed} failed.")
        elif done == len(workflows):
            add("builders", "Work built", "ok", "Worked as expected", f"All {done} work item(s) done.")
        elif done:
            add("builders", "Work built", "warn", "Needs review", f"{done} of {len(workflows)} work item(s) done.")
        else:
            add("builders", "Work built", "miss", "Not reached", "No work item finished.")
    else:
        add("builders", "Work built", "miss", "Not reached", "No work item is recorded.")
    if audit is None:
        add("audit", "Quality reviewed", "miss", "Not reached", "No final review is recorded.")
    elif audit.get("all_pass"):
        add("audit", "Quality reviewed", "ok", "Worked as expected", "Every reviewed check passed.")
    else:
        add("audit", "Quality reviewed", "warn", "Needs review", "The review found work that did not pass.")
    if status in LIVE:
        add("run", "Run in progress", "info", "Running", "The run is still going.")
    elif status == "stopped":
        add("run", "Run stopped", "bad", "Stopped", "The run was stopped before it finished.")
    elif status in ("crashed", "cancelled"):
        add("run", "Run ended early", "bad", "Needs attention", f"The run ended as {status}.")
    elif status in ENDED:
        add("run", "Run finished", "ok", "Recorded", "The run reached its end.")
    else:
        add("run", "Run not started", "miss", "Not reached", f"The run is {status}.")
    if status in FINISHED_OK:
        add("delivery", "Result delivered", "ok", "Recorded", "The result was delivered.")
    elif status in FINISHED_PARTLY:
        add("delivery", "Result delivered", "warn", "Needs review", "Delivered with open items.")
    else:
        add("delivery", "Result delivered", "miss", "Not reached", "No completed deliverable is recorded.")
    return steps


def _stages(calls: list[dict[str, Any]], timing: dict[str, Any], events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Execution path per agent (component): its calls, time and first / last activity, plus the timing record's steps."""
    by: dict[str, dict[str, Any]] = {}
    for c in calls:
        comp = _component_of(c["fn"] or "")
        s = by.setdefault(comp, {"id": comp, "calls": 0, "incomplete": 0, "tokens_in": None, "tokens_out": None, "usd": None, "seconds": None,
                                 "start": None, "end": None, "fns": set(), "steps": set()})
        s["calls"] += 1
        s["fns"].add(c["fn"] or "")
        if c["step"]:
            s["steps"].add(c["step"])
        if not c["ok"]:
            s["incomplete"] += 1
        for k in ("tokens_in", "tokens_out", "usd", "seconds"):
            if c[k] is not None:
                s[k] = (s[k] or 0) + c[k]
        if c["at"]:
            s["start"] = min(s["start"] or c["at"], c["at"])
            s["end"] = max(s["end"] or c["at"], c["at"])
    turns: dict[str, int] = {}
    for e in events:
        if e.get("t") == "node" and _str(e.get("status")) not in ("idle", ""):
            comp = _component_of(_str(e.get("fn")))
            turns[comp] = turns.get(comp, 0) + 1
    labels = dict(COMPONENTS)
    order = [k for k, _ in COMPONENTS] + sorted(k for k in by if k not in labels)
    out = []
    for key in order:
        if key not in by:
            continue
        s = by[key]
        verify = "deviation" if s["incomplete"] else "recorded"
        out.append({"id": key, "label": labels.get(key, key), "verify": verify, "calls": s["calls"], "incomplete": s["incomplete"],
                    "tokens_in": s["tokens_in"], "tokens_out": s["tokens_out"], "usd": s["usd"], "seconds": s["seconds"], "start": s["start"], "end": s["end"],
                    "turns": turns.get(key), "functions": sorted(x for x in s["fns"] if x), "steps": sorted(s["steps"])})
    return out


def _coverage(calls: list[dict[str, Any]], events: list[dict[str, Any]], report: dict[str, Any], summary: dict[str, Any]) -> list[dict[str, Any]]:
    node_fns = {_component_of(_str(e.get("fn"))) for e in events if e.get("t") == "node"}
    step_handoff = any(_list(e.get("handoff")) for e in events if e.get("t") == "step")
    links = _dict(summary.get("links"))
    rationale = {_component_of(_str(e.get("agent"))) for e in _list(report.get("events")) if isinstance(e, dict) and e.get("detail")}
    rows = []
    for key, label in COMPONENTS:
        mine = [c for c in calls if _component_of(c["fn"] or "") == key]

        def cell(have: int, total: int) -> str:
            return "ok" if total and have == total else "part" if have else "miss"

        cells = [
            "ok" if key in node_fns else "miss",
            "ok" if mine else "miss",
            cell(sum(1 for c in mine if c["at"] and c["seconds"] is not None), len(mine)) if mine else "na",
            cell(sum(1 for c in mine if c["tokens_in"] is not None and c["tokens_out"] is not None), len(mine)) if mine else "na",
            cell(sum(1 for c in mine if c["usd"] is not None), len(mine)) if mine else "na",
            "ok" if key in rationale else "miss",
            ("ok" if step_handoff else "miss") if key == "builders" else ("ok" if any(k.startswith(key) for k in links) else "miss"),
            cell(sum(1 for c in mine if c["atom"]), len(mine)) if mine else "na",
        ]
        note = "No model call recorded for this component." if not mine else ""
        rows.append({"comp": label, "cells": cells, "note": note})
    return rows


def _findings(task: dict[str, Any], rec: dict[str, Any], calls: list[dict[str, Any]], workflows: list[dict[str, Any]], checks: list[dict[str, Any]],
              audit: dict[str, Any] | None, missing: list[dict[str, Any]], gaps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    summary = _dict(rec.get("summary.json"))
    report = _dict(rec.get("report.json"))
    status = task["status"]
    out: list[dict[str, Any]] = []

    def add(rule: str, component: str, kind: str, severity: str, title: str, expected: str, actual: str, impact: str, stage: str,
            workflow: str = "", calls_: list[int] | None = None, files: list[str] | None = None, evidence: list[str] | None = None, github: bool = False) -> None:
        state = {"confirmed": "Needs attention", "recovered": "Resolved", "unknown": "Not verified", "info": "Run stopped"}[kind]
        out.append({"fingerprint": fingerprint(rule, component), "rule": rule, "component": component, "kind": kind, "severity": severity,
                    "status": state, "title": title, "expected": expected, "actual": _clip(actual, 1500), "impact": impact, "stage": stage,
                    "workflow": workflow or "Not identified", "calls": calls_ or [], "files": files or [], "evidence": evidence or [], "github": github})

    if status == "crashed":
        tail = _clip(_str(rec.get("run.stderr.log"))[-STDERR_TAIL:], STDERR_TAIL)
        add("run_process_crash", "run", "confirmed", "high", "The run process ended unexpectedly",
            "A run ends as done, done with open items or stopped on request.", tail or _str(task.get("outcome")) or "The task status is crashed.",
            "The run did not finish; its remaining work and checks did not happen.", "Run end", evidence=["task status: crashed", "run.stderr.log"], github=True)
    elif status == "stopped":
        add("run_stopped", "run", "info", "info", "The run was stopped before it was finished",
            "The run finishes its final checks and delivers the result.", _str(task.get("outcome")) or "The saved run status is stopped.",
            "Unfinished outputs and final checks stay unresolved. The record does not show that the stop itself was a Sutra defect.", "Run end",
            evidence=["task status: stopped"])
    elif status == "cancelled":
        add("run_cancelled", "run", "info", "info", "The run was cancelled", "The run starts and finishes.", _str(task.get("outcome")) or "The task status is cancelled.",
            "Nothing after the cancel ran.", "Run end", evidence=["task status: cancelled"])

    stderr = _str(rec.get("run.stderr.log"))
    if status != "crashed" and "Traceback (most recent call last)" in stderr:
        add("run_error_logged", "run", "confirmed", "medium", "The run wrote an error to its log",
            "A run that keeps going writes no traceback.", _clip(stderr[-STDERR_TAIL:], STDERR_TAIL), "A step may have failed and been retried, or skipped.",
            "Run", evidence=["run.stderr.log"], github=True)

    rejected = [r for r in _list(summary.get("validator_rejections")) if isinstance(r, dict)]
    if rejected:
        names = {_str(r.get("workflow")) for r in rejected}
        registered = {w["name"] for w in workflows if w["status"] in ("registered", "done", "running")}
        still = sorted(n for n in names if n and n not in registered)
        # a replacement may carry another name, so a name that never came back is "not verified", not a confirmed failure
        add("plan_rejected", "plan-validation", "unknown" if still else "recovered", "medium" if still else "low",
            "The plan check rejected work, and no item of that name was registered later" if still else "The plan check rejected work, and a corrected plan was accepted",
            "Every work item the brief needs passes the plan check and is registered.",
            "\n".join(f"{_str(r.get('workflow'))} (cycle {_str(r.get('cycle'))}): {_clip(_str(r.get('reason') or r.get('detail')), 300)}" for r in rejected[:20]),
            "If the rejected work was never replaced under another name, part of the brief is unbuilt." if still else "The rejected work was replaced on a later attempt.",
            "Plan validation", workflow=", ".join(still), evidence=["summary.json validator_rejections"])

    failed = [w for w in workflows if w["status"] == "failed"]
    if failed:
        add("workflow_failed", "builders", "confirmed", "high", "Some work items failed",
            "Every registered work item finishes or says why it stopped.", "\n".join(f"{w['id']} · {w['name']}" for w in failed),
            "Outputs of these items, and the items that depend on them, may be missing.", "Builders", workflow=", ".join(w["id"] for w in failed),
            calls_=[c["n"] for c in calls if c["fn"] in {w["id"] for w in failed}], evidence=[f"{w['id']} status failed" for w in failed], github=True)
    if status in ENDED:
        held = [w for w in workflows if w["status"] in ("held", "registered", "blocked", "running", "stopped")]
        if held:
            add("planned_work_not_run", "builders", "confirmed" if status in FINISHED_OK + FINISHED_PARTLY else "unknown", "medium",
                "Some planned work did not run to completion", "Accepted work items run, or say why they were held or stopped.",
                "\n".join(f"{w['id']} · {w['status']} · {w['name']}" for w in held[:30]), "Any deliverable depending on these items may be incomplete.",
                "Work execution", workflow=", ".join(w["id"] for w in held[:30]), evidence=[f"{w['id']} status {w['status']}" for w in held[:30]])

    retried = [w for w in workflows if (w["retries"] or 0) > 0]
    if retried:
        fixed = [w for w in retried if w["status"] == "done"]
        add("build_retries", "builders", "recovered" if len(fixed) == len(retried) else "confirmed", "low",
            "Some build checks failed on their first try and were retried", "Build checks pass without repeated repair attempts.",
            ", ".join(f"{w['id']} ({w['retries']} retr{'y' if w['retries'] == 1 else 'ies'})" for w in retried),
            f"{len(fixed)} of {len(retried)} later finished. Useful reliability signals, not open failures when they recovered.", "Builders",
            workflow=", ".join(w["id"] for w in retried), evidence=["workflows.json retries_used"])

    bad_calls = [c for c in calls if not c["ok"]]
    if bad_calls:
        later_ok = all(any(o["ok"] and o["fn"] == c["fn"] and o["n"] > c["n"] for o in calls) for c in bad_calls)
        add("model_call_incomplete", "model-calls", "recovered" if later_ok else "unknown", "medium", "Some AI requests did not finish",
            "Each requested AI step finishes or records why it stopped.",
            "\n".join(f"call {c['n']} · {c['fn'] or 'unknown function'} · {c['model'] or 'model not recorded'}" + (f" · {c['detail']}" if c["detail"] else "") for c in bad_calls[:30]),
            "A later call of the same function finished." if later_ok else "The affected step may have incomplete results. Check whether a retry completed it.",
            "Multiple stages", calls_=[c["n"] for c in bad_calls], evidence=["events.jsonl usage ok:false"])

    off = [w for w in workflows if w["off_plan_models"]]
    if off:
        add("model_off_plan", "model-assignment", "confirmed", "medium", "A work item used a model other than the one planned",
            "Each work item runs on its planned model, or its backup.", "\n".join(f"{w['id']}: planned {w['planned_model']}, used {', '.join(w['models_used'])}" for w in off),
            "The run may not have followed the planned model assignment (a backup model may have been used).", "Model selection",
            workflow=", ".join(w["id"] for w in off), evidence=["workflows.json how.model", "events.jsonl usage model"], github=True)

    if audit is not None and audit["all_pass"] is False:
        said = lambda state: "\n".join([f"{c['id'] or c['group']}: {c['check']}" + (f" — {c['note']}" if c["note"] else "") for c in checks if c["state"] == state][:30])
        evidence = [f"audit cycle {audit.get('cycle')}"]
        if wrong := said("wrong"):
            add("review_failed_checks", "audit", "confirmed", "high", "The final review found work that did not pass",
                "Every done-when item and rubric check passes the final review.", wrong,
                "The result does not yet meet the brief on these points.", "Final review", evidence=evidence, github=True)
        if unseen := said("unchecked"):
            add("review_could_not_check", "audit", "unknown", "medium", "The final review could not check some points",
                "The final review can check every done-when item.", unseen,
                "Nobody knows yet whether the result is right on these points.", "Final review", evidence=evidence)

    limits = [_str(x) for x in _list(summary.get("limits_hit")) if x]
    if limits:
        add("limit_reached", "limits", "confirmed", "medium", "The run reached one of its limits", "The run finishes within its limits.", "\n".join(limits),
            "Work after the limit did not run.", "Limits", evidence=["summary.json limits_hit"])

    workable = [_str(x) for x in _list(summary.get("workable")) if x]
    if workable:
        add("checks_could_not_run", "checks", "unknown", "medium", "Some checks could not run", "Every planned check runs.", "\n".join(workable[:20]),
            "What these checks would have shown is unknown.", "Checks", evidence=["summary.json workable"])

    autofix = [a for a in _list(rec.get("autofix.json")) if isinstance(a, dict)]
    if autofix:
        add("plan_autofixed", "plan-validation", "recovered", "low", "The plan was corrected automatically",
            "Plans pass their checks as written.", "\n".join(f"{_str(a.get('workflow'))} · {_str(a.get('kind'))}: {_clip(_str(a.get('detail')), 240)}" for a in autofix[:20]),
            "The correction was applied; worth reviewing if it repeats across runs.", "Planning", evidence=["autofix.json"])

    conflicts = _dict(_dict(report.get("metrics")).get("conflicts"))
    if (_int(conflicts.get("open")) or 0) > 0:
        add("conflicts_open", "coordination", "confirmed", "medium", "Agents left a conflict unresolved", "Every conflict between agents is settled.",
            f"{conflicts.get('open')} of {conflicts.get('total')} conflict(s) still open.", "Work affected by the conflict may be inconsistent.", "Coordination",
            evidence=["report.json metrics.conflicts"])

    if missing:
        add("expected_output_missing", "artifacts", "confirmed", "medium", "Some expected project files were not created",
            "Every planned output of a finished work item has a recorded file.", ", ".join(f"{m['name']} ({m['workflow']})" for m in missing[:30]),
            "Missing outputs can block later tasks, checks or delivery. Inspect the cause before filing a bug.", "Build / delivery",
            files=[m["name"] for m in missing[:30]], evidence=["workflows.json outputs", "artifacts.json"])

    if gaps:
        add("telemetry_incomplete", "run-record", "unknown", "info", "Some run actions cannot be confirmed from the saved records",
            "Important decisions and actions have complete, linked records.", "\n".join(f"{g['area']}: {g['text']}" for g in gaps[:30]),
            "Treat conclusions touching these gaps as unknown until the evidence is there.", "Multiple stages", evidence=[g["source"] for g in gaps[:30]])
    return out


def _gaps(rec: dict[str, Any], task: dict[str, Any]) -> list[dict[str, Any]]:
    gaps = list(rec["_gaps"])
    if not rec["_folder"]:
        gaps.append(_gap("notrecorded", "Run folder", "The run has no readable folder, so its stages, calls and outputs cannot be checked.",
                         "runs/<run id>/"))
        return gaps
    wanted = {"events.jsonl": "Events and model-call usage", "workflows.json": "Work items", "summary.json": "Run summary", "timing.json": "Timing"}
    ended = task["status"] in ENDED
    for name, area in wanted.items():
        if rec.get(name) is None and (ended or name == "events.jsonl"):
            gaps.append(_gap("notrecorded", area, f"{name} is not in the run folder; missing telemetry does not prove the action did not happen.", name))
    if ended and rec.get("audits.json") is None and not _list(_dict(rec.get("summary.json")).get("audits")):
        gaps.append(_gap("notverified", "Final review", "No audit is recorded, so the result's quality was not checked by the reviewer.", "audits.json"))
    return gaps


TERMINAL_STEP = ("done", "done_unchecked", "filed", "fault", "left_open", "failed", "not_made")


def _workflow_times(events: list[dict[str, Any]], calls: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Per work item, from its `step` events: first seen (registered), first running, last terminal state, and the time it spent waiting
    before it first ran. Its model calls give the time it was really working. Missing events leave a value None."""
    out: dict[str, dict[str, Any]] = {}
    for e in events:
        if e.get("t") != "step":
            continue
        sid, at, status = _str(e.get("step")), _str(e.get("at")), _str(e.get("status"))
        if not sid or not at:
            continue
        w = out.setdefault(sid, {"registered": at, "start": None, "end": None, "last_status": None, "waiting_events": 0})
        w["last_status"] = status
        if status == "running" and w["start"] is None:
            w["start"] = at
        if status == "waiting":
            w["waiting_events"] += 1
        if status in TERMINAL_STEP and w["start"] is not None and w["end"] is None:
            w["end"] = at                                   # its first finished state (a later sweep at the run's end is not when it finished)
    for sid, w in out.items():
        mine = [c for c in calls if (c["fn"] == sid or c["step"] == sid) and c["ok"]]
        w["model_seconds"] = sum(c["seconds"] for c in mine if c["seconds"] is not None) if mine else None
        w["duration_s"] = seconds_between(w["start"], w["end"])
        w["wait_before_start_s"] = seconds_between(w["registered"], w["start"])
    return out


def _plan(summary: dict[str, Any], report: dict[str, Any], workflows: list[dict[str, Any]]) -> dict[str, Any]:
    """Suggested work (the realization's proposal brief), what was included, completed or left out, and what happened in review."""
    real = _dict(summary.get("realization"))
    by_name = {w["name"]: w for w in workflows}
    rejected = {_str(r.get("workflow")) for r in _list(summary.get("validator_rejections")) if isinstance(r, dict)}
    not_proposed = {_str(x) for x in _list(_dict(real.get("proposed")).get("not_proposed"))}
    suggested = []
    seen = set()
    for b in _list(real.get("proposal_brief")):
        if not isinstance(b, dict) or not _str(b.get("name")):
            continue
        name = _str(b.get("name"))
        seen.add(name)
        w = by_name.get(name)
        if w is not None and w["taken_over"]:
            continue
        outcome = ("completed" if w["status"] == "done" else "not_started" if w["status"] in ("held", "registered", "blocked") else "included") if w else (
            "left_out" if name in rejected else "not_proposed" if name in not_proposed else "not_registered")
        suggested.append({"name": name, "stage": _str(b.get("stage")) or None, "goal": _clip(_str(b.get("goal")), 300) or None,
                          "outcome": outcome, "workflow_id": w["id"] if w else None, "status": w["status"] if w else None})
    for w in workflows:                                     # registered work the brief did not list (revisions, fixes)
        if w["name"] not in seen and not w["taken_over"]:
            suggested.append({"name": w["name"], "stage": w["stage"], "goal": w["purpose"],
                              "outcome": "completed" if w["status"] == "done" else "not_started" if w["status"] in ("held", "registered", "blocked") else "included",
                              "workflow_id": w["id"], "status": w["status"]})
    ev = [e for e in _list(report.get("events")) if isinstance(e, dict)]
    counts: dict[str, int] = {}
    for e in ev:
        k = _str(e.get("type"))
        counts[k] = counts.get(k, 0) + 1
    notes = [{"agent": _str(e.get("agent")), "type": _str(e.get("type")), "detail": _clip(_str(e.get("detail")), 300), "cycle": _int(e.get("cycle"))}
             for e in ev if e.get("type") in ("refused", "auto_fix", "late_judge", "budget_raise", "budget_stop", "limit", "repeat", "invalid_move", "parked")][:40]
    return {"suggested": suggested, "rejections": len(rejected), "rounds": _int(real.get("rounds")), "plan_confidence": _num(real.get("plan_confidence")),
            "review_counts": counts, "review_notes": notes}


def _headline(task: dict[str, Any], findings: list[dict[str, Any]]) -> tuple[str, str]:
    status = task["status"]
    open_ = [f for f in findings if f["status"] == "Needs attention"]
    if status in LIVE:
        return "The run is still going", "These numbers will change as the run continues."
    if status == "stopped":
        return "The run stopped before the work was finished", (_str(task.get("outcome")) or "The run was stopped.") + " Final review and delivery did not happen."
    if status == "crashed":
        return "The run ended unexpectedly", _str(task.get("outcome")) or "The run process ended before the run finished."
    if status in FINISHED_OK:
        return ("The run finished, with points to review" if open_ else "The run finished"), _str(task.get("outcome")) or "The result was delivered."
    if status in FINISHED_PARTLY:
        return "The run finished with open items", _str(task.get("outcome")) or "Some items were left open."
    return f"The run is {status.replace('_', ' ')}", _str(task.get("outcome")) or "It has not started yet."


def diagnose_run(task: dict[str, Any], team: str, folder: Path | None, rec: dict[str, Any] | None = None) -> dict[str, Any]:
    """The whole diagnostic record of one run. `task` is the tasks row as a dict; `team` is the team's name."""
    rec = rec if rec is not None else read_folder(folder)
    before = goes_on_from(rec)
    if before is not None:
        rec = own_record(rec, folder, before)
    events = rec.get("events.jsonl") or []
    summary = _dict(rec.get("summary.json"))
    report = _dict(rec.get("report.json"))
    timing = _dict(rec.get("timing.json"))
    settings = _dict(rec.get("settings.json"))
    clock = clock_of(events, task["status"] in ENDED)
    calls = _model_calls(events)
    checked = check_rows(rec.get("receipts.jsonl"))
    workflows = _workflows(_list(rec.get("workflows.json")), calls, checked, events, before, task["status"] == "done")
    own = [w for w in workflows if not w["taken_over"]]
    checks, audit = _checks(rec.get("audits.json"), summary)
    artifacts, missing = _artifacts(rec.get("artifacts.json"), workflows, task["status"], rec, before)
    gaps = _gaps(rec, task)
    findings = _findings(task, rec, calls, own, checks, audit, missing, gaps)
    timeline, timeline_total = _timeline(events)
    totals = _totals(calls, timing, task, clock, engine_usd(rec.get("summary.json"), task.get("run_id")))
    headline, lede = _headline(task, findings)
    budget = _dict(_dict(summary.get("budget")).get("usd"))
    cap = _num(budget.get("limit")) or _num(settings.get("usd_cap")) or _num(settings.get("usd_budget"))
    counts = {k: sum(1 for f in findings if f["kind"] == k) for k in ("confirmed", "recovered", "unknown", "info")}
    sb = _dict(summary.get("budget"))
    return {
        "schema": SCHEMA,
        "run": {"task_id": task["id"], "run_id": task.get("run_id"), "team_id": task["dept_id"], "team": team, "team_gone": bool(task.get("team_gone")), "title": _str(task.get("title")),
                "status": task["status"], "outcome": _str(task.get("outcome")), "created_at": task.get("created_at"), "started_at": task.get("started_at"),
                "ended_at": task.get("ended_at"), "started": clock["started"], "ended": clock["ended"], "headline": headline, "lede": lede, "folder": bool(rec["_folder"]),
                "stopped_by": stopped_by(task["status"], _str(task.get("outcome")), task.get("stop_mark")), "questions": questions_asked(summary, clock),
                "goes_on_from": _earlier(before, workflows, task),
                "model": _str(summary.get("model")) or None, "provider": _str(summary.get("provider")) or None,
                "request": _clip(_str(task.get("user_text")), 1500) or None,
                "settings": {k: settings.get(k) for k in ("artifact_library", "template_library", "run_templates", "auto_reuse", "memory") if isinstance(settings.get(k), bool)}},
        "budget": {"credits_used": _int(sb.get("used")), "credits_granted": _int(sb.get("granted")), "usd_used": _num(budget.get("used")), "usd_limit": cap,
                   "raises": _raised(sb.get("raises"))},
        "links": {k: v for k, v in _dict(summary.get("links")).items() if isinstance(v, int)},
        "plan": _plan(summary, report, workflows),
        "workflow_times": _workflow_times(events, calls),
        "totals": totals,
        "waits": clock["waits"] or [],
        "program_runs": program_runs(rec.get("receipts.jsonl"), folder),
        "path": _stage_path(task, calls, own, summary, audit),
        "stages": _stages(calls, timing, events),
        "model_calls": calls,
        "models": _models(calls),
        "workflows": workflows,
        "checks": checks,
        "check_runs": checked,
        "audit": audit,
        "review_note": review_note(events),
        "done_when": _done_when(summary, checks),
        "verification": _dict(summary.get("verification")) or None,
        "artifacts": artifacts,
        "missing_artifacts": missing,
        "findings": findings,
        "finding_counts": counts,
        "coverage": {"dimensions": list(COV), "rows": _coverage(calls, events, report, summary)},
        "gaps": gaps,
        "timeline": timeline,
        "timeline_total": timeline_total,
        "timing": {"by_step": [r for r in _list(timing.get("by_step")) if isinstance(r, dict)][:200],
                   "by_agent": [r for r in _list(timing.get("by_agent")) if isinstance(r, dict)][:200]},
        "kpis": {"wall_seconds": totals["wall_seconds"], "tokens_in": totals["tokens_in"], "tokens_out": totals["tokens_out"],
                 "tokens_total": (totals["tokens_in"] or 0) + (totals["tokens_out"] or 0) if totals["tokens_in"] is not None or totals["tokens_out"] is not None else None,
                 "cost_usd": totals["usd"], "cost_cap_usd": cap,
                 "cost_pct_of_cap": round(totals["usd"] / cap * 100) if totals["usd"] is not None and cap else None},
    }


def _earlier(before: str | None, workflows: list[dict[str, Any]], task: dict[str, Any]) -> dict[str, Any] | None:
    """The run that this one went on from: how many finished workflows it left, and how many this run built."""
    if before is None:
        return None
    count = lambda taken: sum(1 for w in workflows if w["taken_over"] is taken and w["status"] == "done")
    known = _dict(_dict(task.get("runs")).get(before))
    return {"run_id": before, "task_id": known.get("id"), "started_at": known.get("started_at"), "there": count(True), "built": count(False)}


# ---- across runs ---------------------------------------------------------------------------------------------------------------------

def _human_time(seconds: Any) -> str | None:
    if not isinstance(seconds, (int, float)) or seconds <= 0:
        return None
    m = int(round(seconds / 60))
    if m < 1:
        return "under a minute"
    h, m = divmod(m, 60)
    return f"{h} h {m} min" if h else f"{m} min"


def run_points(d: dict[str, Any]) -> list[str]:
    """Three to five short, plain sentences about one run, for its card in the overview. Built only from counts the record already holds;
    the engine's own wording (work-item ids, paths, rule names) stays in the run summary."""
    run, status = d["run"], d["run"]["status"]
    lede = (run.get("lede") or "").lower()
    budget = d.get("budget") or {}
    out: list[str] = []
    if status in FINISHED_OK:
        out.append("Finished, and the result was delivered.")
    elif status in FINISHED_PARTLY:
        out.append("Finished, but some parts were left undone.")
    elif status in LIVE:
        out.append("Still running.")
    elif status == "stopped":
        used, limit = budget.get("usd_used"), budget.get("usd_limit")
        if "budget" in lede and isinstance(used, (int, float)) and isinstance(limit, (int, float)):
            out.append(f"Stopped because it ran out of budget (${used:,.2f} of ${limit:,.2f}).")
        elif "budget" in lede:
            out.append("Stopped because it ran out of budget.")
        else:
            out.append("Stopped before it finished.")
    elif status == "crashed":
        out.append("Ended unexpectedly: it ran out of working time." if "out of time" in lede else "Ended unexpectedly, before it finished.")
    else:
        out.append(f"Ended as {status.replace('_', ' ')}.")
    work = [w for w in d.get("workflows") or [] if w.get("status") != "superseded" and not w.get("taken_over")]
    if work:
        done = sum(1 for w in work if w.get("status") == "done")
        failed = sum(1 for w in work if w.get("status") == "failed")
        rest = len(work) - done - failed
        tail = [f"{failed} failed"] if failed else []
        if rest:
            tail.append(f"{rest} not finished")
        out.append(f"{done} of {len(work)} pieces of work done" + (f" ({', '.join(tail)})." if tail else "."))
    checks = [c for c in d.get("checks") or [] if c.get("state")]
    if checks:
        ok = sum(1 for c in checks if c["state"] in ("passed", "remark"))
        out.append("Final review: every check passed." if ok == len(checks) else f"Final review: {ok} of {len(checks)} checks passed.")
    took, usd = _human_time(d["totals"].get("wall_seconds")), d["totals"].get("usd")
    if "budget" in out[0]:                       # the budget figure is already given; a second dollar amount would only confuse
        usd = None
    if took or isinstance(usd, (int, float)):
        out.append("Took " + (took or "an unknown time") + (f" and cost about ${usd:,.2f}." if isinstance(usd, (int, float)) else "."))
    return out


def run_card(d: dict[str, Any]) -> dict[str, Any]:
    """The overview's slice of one run's diagnostic record."""
    open_ = [f for f in d["findings"] if f["status"] == "Needs attention"]
    work = [w for w in d["workflows"] if w["status"] != "superseded" and not w["taken_over"]]
    return {**{k: d["run"][k] for k in ("task_id", "run_id", "team_id", "team", "title", "request", "status", "outcome", "created_at", "started_at", "ended_at", "headline", "lede")},
            "wall_seconds": d["totals"]["wall_seconds"], "usd": d["totals"]["usd"], "attention": len(open_), "stopped_by": d["run"]["stopped_by"],
            "waited_seconds": d["totals"]["requester_wait_seconds"], "first_try": first_try(work),
            "workflows": len(work), "failed_checks": sum(w["tests"]["failed"] for w in work if w["tests"]),
            # what makes a run count as needing attention: an open finding of high or medium severity. A stop on its own is the owner's
            # choice, not a defect (it is an info finding); a crash counts through its own high finding.
            "serious": sum(1 for f in open_ if f["severity"] in ("high", "medium")),
            "points": run_points(d),
            "issues": [{k: f[k] for k in ("fingerprint", "rule", "title", "actual", "status", "kind", "severity")} for f in d["findings"]]}


SEVERITY_RANK = {"high": 0, "medium": 1, "low": 2, "info": 3}


def overview(diags: list[dict[str, Any]]) -> dict[str, Any]:
    cards = [run_card(d) for d in diags]
    teams: OrderedDict[str, dict[str, Any]] = OrderedDict()
    for c in cards:
        t = teams.setdefault(c["team_id"], {"team_id": c["team_id"], "team": c["team"], "runs": []})
        t["runs"].append(c)
    groups: dict[str, dict[str, Any]] = {}
    for d in diags:
        for f in d["findings"]:
            if f["status"] != "Needs attention":
                continue
            key = f["rule"]                      # across runs a problem is the rule that found it; the component (W-3, ...) differs run to run
            g = groups.setdefault(key, {"key": key, "title": f["title"], "summary": f["impact"], "severity": f["severity"], "runs": []})
            if SEVERITY_RANK.get(f["severity"], 9) < SEVERITY_RANK.get(g["severity"], 9):
                g["severity"] = f["severity"]
            if not any(r["task_id"] == d["run"]["task_id"] for r in g["runs"]):
                g["runs"].append({"task_id": d["run"]["task_id"], "team": d["run"]["team"], "run_id": d["run"]["run_id"]})
    top = sorted(groups.values(), key=lambda g: (SEVERITY_RANK.get(g["severity"], 9), -len(g["runs"]), g["title"]))
    completed = sum(1 for c in cards if c["status"] in FINISHED_OK)
    return {"schema": SCHEMA, "metrics": {"projects": len(teams), "runs": len(cards), "completed": completed,
                                          "need_attention": sum(1 for c in cards if c["serious"] > 0),
                                          "running": sum(1 for c in cards if c["status"] in LIVE)},
            "top_issues": top[:3], "issue_groups": len(groups), "projects": list(teams.values())}


# ---- the reader the router uses ------------------------------------------------------------------------------------------------------

class DiagnosticsReader:
    """Reads tasks and run folders; remembers a run's record until one of its files changes. Never writes."""

    def __init__(self, db: Any, data_dir: Path) -> None:
        self.db, self.data_dir = db, Path(data_dir)
        self._cache: OrderedDict[tuple[Any, ...], dict[str, Any]] = OrderedDict()
        self._lock = threading.Lock()

    def _rows(self, limit: int, task_id: str | None = None) -> list[dict[str, Any]]:
        sql = ("SELECT t.id, t.dept_id, t.title, t.user_text, t.status, t.run_id, t.outcome, t.created_at, t.started_at, t.ended_at, "
               "CASE WHEN json_valid(t.settings_json) THEN json_extract(t.settings_json, '$._stopped_by') END AS stop_mark, d.home_dir, o.name AS team, (d.hidden_at IS NOT NULL OR COALESCE(o.state, '') != 'active') AS team_gone "
               "FROM tasks t LEFT JOIN departments d ON d.id = t.dept_id LEFT JOIN org_nodes o ON o.id = t.dept_id ")
        with self.db.read() as conn:
            if task_id is not None:
                rows = conn.execute(sql + "WHERE t.id = ?", (task_id,)).fetchall()
            else:
                rows = conn.execute(sql + "WHERE t.run_id IS NOT NULL ORDER BY t.created_at DESC, t.rowid DESC LIMIT ?", (max(1, min(int(limit), 200)),)).fetchall()
            runs = {r["run_id"]: {"id": r["id"], "started_at": r["started_at"]} for r in conn.execute("SELECT id, run_id, started_at FROM tasks WHERE run_id IS NOT NULL")}
        return [{**dict(r), "runs": runs} for r in rows]           # `runs` finds the report of the run that one went on from

    def _folder(self, row: dict[str, Any]) -> Path | None:
        if not row.get("run_id") or not row.get("home_dir"):
            return None
        return self.data_dir / row["home_dir"] / "runs" / row["run_id"]

    def _stamp(self, folder: Path | None) -> tuple[Any, ...]:
        if folder is None:
            return ()
        out = []
        for name in FILES:
            try:
                st = os.stat(folder / name)
                out.append((name, st.st_mtime_ns, st.st_size))
            except OSError:
                out.append((name, None, None))
        return tuple(out)

    def _diagnose(self, row: dict[str, Any]) -> dict[str, Any]:
        folder = self._folder(row)
        key = (row["id"], row["status"], row["ended_at"], row["outcome"], row.get("team"), row["team_gone"], self._stamp(folder))
        with self._lock:
            found = self._cache.get(key)
            if found is not None:
                self._cache.move_to_end(key)
                return found
        task = {k: row[k] for k in ("id", "dept_id", "title", "user_text", "status", "run_id", "outcome", "created_at", "started_at", "ended_at", "stop_mark", "runs", "team_gone")}
        made = diagnose_run(task, row.get("team") or row["dept_id"], folder)
        with self._lock:
            self._cache[key] = made
            while len(self._cache) > CACHE_SIZE:
                self._cache.popitem(last=False)
        return made

    # The database read is quick; reading the run folders can take seconds the first time. The routes keep them apart: only `rows` goes
    # through the database's counted worker (which `Database.close` waits for at quit), the folders are read on a plain thread.
    def rows(self, limit: int = 50, task_id: str | None = None) -> list[dict[str, Any]]:
        return self._rows(limit, task_id)

    def overview_of(self, rows: list[dict[str, Any]]) -> dict[str, Any]:
        return overview([self._diagnose(r) for r in rows])

    def run_of(self, rows: list[dict[str, Any]]) -> dict[str, Any] | None:
        return self._diagnose(rows[0]) if rows else None

    def overview(self, limit: int = 50) -> dict[str, Any]:
        return self.overview_of(self.rows(limit))

    def run(self, task_id: str) -> dict[str, Any] | None:
        return self.run_of(self.rows(1, task_id))
