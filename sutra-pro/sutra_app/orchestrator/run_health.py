"""Run health: a read-only reading of one run folder for Settings > System overview and Agent diagnostics (D683).

`analyse(run_dir, ...)` reads the files a J2 run leaves behind (events.jsonl, trace.jsonl, calls.jsonl, receipts.jsonl, audits.json,
conditions.json, workflows.json, artifacts.json, workflow_artifacts.jsonl, deliverables.json, timing.json, summary.json, report.json,
chat.jsonl's meta line, inbox.jsonl, run.stderr.log) and returns one JSON-able dict: the recorded event sequence, the stages with what each
is meant to do beside what the record shows, every model call, the workflows and their dependencies, the artifacts and their lifecycle, the
checks and audit results, timing and cost, the record gaps, and the findings.

Rules this module keeps:
  - It never writes, starts or changes anything. It only opens files for reading.
  - A finding is `confirmed` (the record shows it), `recovered` (the record shows it went wrong and was then put right) or `unknown`
    (the record cannot settle it). Missing evidence is never read as a failure: it becomes an `unknown` finding or a record gap that says
    the step could not be confirmed.
  - Every finding names the records it rests on (`evidence`: file and line, or trace sequence number), the cause when the record shows
    one, and its downstream effect (the dependent workflows, the artifacts, the run's end).
  - Repeated findings are grouped: one finding per rule in a run, with an `affected` list that keeps each item's own evidence. Across
    runs, `group_issues` groups by `fingerprint` and keeps every affected run.
  - Message text, prompts and model replies are not copied out (only counts and record references). The caller redacts the result.
"""
from __future__ import annotations

import json
import os
import re
import threading
from collections import Counter, OrderedDict, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Iterator

__all__ = ["SCHEMA", "analyse", "overview_row", "group_issues", "status_label", "cached_analyse", "STAGES"]

_CRASHED = re.compile(r"^Crashed:\s*")
SCHEMA = "sutra.run-health/1"
MAX_LINES = 60_000            # lines read from one jsonl file
MAX_ROWS = 3_000              # rows of one kind kept in the answer (turns, events, calls, checks)
STDERR_TAIL = 12

# The J2 stages as engine/j2.py names them (STEPS) and what each is meant to do (its module docstring), so "expected" is quoted, not invented.
STAGES: tuple[tuple[str, str, str], ...] = (
    ("J2.a", "Enough information to work?", "Identity reads the Requester's brief: enough information to work? If not, it asks the "
     "Requester specific questions and the run waits, then records the charter. It invents nothing."),
    ("J2.b", "Adaptation proposes workflows", "Adaptation proposes workflows (or disputes an Audit finding or a Coordination HOLD), "
     "using the most relevant lessons from earlier runs."),
    ("J2.c", "Priority prices the proposal", "Priority prices the proposal: GRANT, COUNTER or REFUSE, bounded by four hops, fifteen "
     "minutes and its spend."),
    ("J2.d", "Identity resolves conflict", "Two agents that disagree get 4 attempts to settle it; then Identity resolves it from the "
     "charter or asks the Requester one decision-ready question."),
    ("J2.e", "Validator registers workflow", "The Validator (plain code) checks and registers the agreed workflows; each gets its own "
     "workflow agent that owns one section of the output."),
    ("J2.f", "Coordination schedules, workflow agents build", "Coordination schedules; Priority checks each run's envelope; the "
     "workflow's agent builds its part, retries within its envelope and reports back."),
    ("J2.g", "Audit checks result", "Audit checks the result against the charter's done-when list and files its findings to Identity."),
    ("J2.h", "Is the result workable?", "Identity decides whether the result is workable. Yes: the Requester is told the goal is "
     "reached. No: back to J2.b."),
)
STAGE_SOURCE = "engine/j2.py (J2 flow, STEPS)"
_STAGE_OF = {code: (label, expected) for code, label, expected in STAGES}
END_STATUSES = ("done", "done_with_open_items", "stopped", "crashed", "cancelled")
LIVE_STATUSES = ("starting", "running", "waiting_user")

# plain words for a run's status, and its tone for the badge
_STATUS = {
    "done": ("Completed", "ok"), "done_with_open_items": ("Finished with open items", "warn"),
    "stopped": ("Stopped before finishing", "warn"), "crashed": ("Crashed", "bad"), "cancelled": ("Cancelled", "neutral"),
    "running": ("Running", "info"), "starting": ("Starting", "info"), "waiting_user": ("Waiting for you", "info"),
    "queued": ("Not started yet", "neutral"), "blocked": ("Not started yet", "neutral"),
}
KIND_LABEL = {"confirmed": "Needs attention", "recovered": "Resolved", "unknown": "Could not confirm"}


def status_label(status: str | None) -> tuple[str, str]:
    return _STATUS.get(status or "", ("Status not recorded", "neutral"))


# ---- reading ---------------------------------------------------------------------------------------------------------------------

def _read_json(path: Path) -> Any:
    try:
        with path.open(encoding="utf-8", errors="replace") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _jsonl(path: Path, limit: int = MAX_LINES, skip: str = "") -> Iterator[tuple[int, dict]]:
    """(line number, row) for each JSON object line; a torn or foreign line is skipped, and so is a line holding `skip` (the heartbeats)."""
    try:
        f = path.open(encoding="utf-8", errors="replace")
    except OSError:
        return
    with f:
        for n, line in enumerate(f, 1):
            if n > limit:
                return
            line = line.strip()
            if not line or line[0] != "{" or (skip and skip in line):
                continue
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if isinstance(row, dict):
                yield n, row


def _tail(path: Path, n: int) -> list[str]:
    try:
        size = path.stat().st_size
        with path.open("rb") as f:
            f.seek(max(0, size - 16_384))
            text = f.read().decode("utf-8", errors="replace")
    except OSError:
        return []
    return [line.rstrip() for line in text.splitlines() if line.strip()][-n:]


def _t(iso: Any) -> float | None:
    if not isinstance(iso, str) or not iso:
        return None
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _s(v: Any, cap: int = 600) -> str:
    text = v if isinstance(v, str) else ("" if v is None else json.dumps(v, ensure_ascii=False, default=str))
    return text if len(text) <= cap else text[: cap - 1] + "…"


def _norm(text: str) -> str:
    """A stable key from a message: lower case, numbers and quoted names taken out, so the same failure in two runs matches."""
    text = re.sub(r"'[^']*'|\"[^\"]*\"", "_", text.lower())
    text = re.sub(r"\d+", "n", text)
    return re.sub(r"[^a-z_]+", "-", text).strip("-")[:90]


def _plural(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else (many or one + 's')}"


# ---- the analysis ------------------------------------------------------------------------------------------------------------------

def analyse(run_dir: Path, *, run_id: str, dept_id: str, project: str, db_status: str | None = None,
            started_at: str | None = None, ended_at: str | None = None) -> dict[str, Any]:
    d = Path(run_dir)
    present = sorted(p.name for p in d.iterdir()) if d.is_dir() else []
    has = set(present)

    # events.jsonl: the run's start and end, model calls (usage), workflow steps and node states, atoms, messages
    run_started = run_ended = None
    end_row: dict | None = None
    end_line = 0
    usage: list[dict] = []
    steps: dict[str, dict] = {}
    step_hist: dict[str, list[tuple[str, int, str]]] = defaultdict(list)
    node_detail: dict[str, tuple[str, int]] = {}
    atoms: dict[str, list[tuple[str, int, str]]] = defaultdict(list)
    says = 0
    for n, e in _jsonl(d / "events.jsonl", skip='"t":"heartbeat"'):
        t = e.get("t")
        if t == "heartbeat":
            continue
        if t == "run.started":
            run_started = run_started or e.get("at")
        elif t == "run.ended":
            end_row, end_line, run_ended = e, n, e.get("at")
        elif t == "usage":
            usage.append({**e, "_line": n})
        elif t == "step" and isinstance(e.get("step"), str):
            sid = e["step"]
            steps[sid] = {**steps.get(sid, {}), **{k: e.get(k) for k in ("name", "status", "handoff", "reads", "parent")}, "_line": n}
            if not step_hist[sid] or step_hist[sid][-1][0] != e.get("status"):
                step_hist[sid].append((str(e.get("status")), n, str(e.get("at") or "")))
        elif t == "node" and isinstance(e.get("step"), str):
            if e.get("status") == "fault" and e.get("detail"):
                node_detail[e["step"]] = (_s(e.get("detail"), 400), n)
        elif t == "atom" and isinstance(e.get("atom"), dict):
            aid = str(e["atom"].get("id") or "")
            if aid and e.get("outcome"):
                atoms[aid].append((str(e["outcome"]), n, str(e.get("at") or "")))
        elif t == "say":
            says += 1

    # trace.jsonl: turns, errors, record problems, the stop request
    turns: dict[int, dict] = {}
    events: list[dict] = []
    record_saved = 0
    trace_kinds: dict[str, list[dict]] = defaultdict(list)
    for _n, e in _jsonl(d / "trace.jsonl"):
        typ, data, seq, at = e.get("type"), e.get("data") or {}, e.get("seq"), e.get("at")
        if not isinstance(data, dict):
            data = {}
        if typ == "record.saved":
            record_saved += 1
            continue
        trace_kinds[str(typ)].append({"seq": seq, "at": at, **data})
        if typ == "turn.started" and isinstance(data.get("turn_no"), int):
            turns[data["turn_no"]] = {"turn": data["turn_no"], "function": data.get("function"), "kind": data.get("kind"),
                                      "step": data.get("step"), "step_label": data.get("step_label"), "cycle": data.get("cycle"),
                                      "start": at, "end": None, "result": None, "next": None, "calls": [], "messages": [],
                                      "seq_start": seq, "seq_end": None}
        elif typ == "turn.finished" and isinstance(data.get("turn_no"), int) and data["turn_no"] in turns:
            turns[data["turn_no"]].update(end=at, result=data.get("result"), next=data.get("next"), seq_end=seq,
                                          calls=[c for c in (data.get("calls") or []) if isinstance(c, int)][:50],
                                          messages=[m for m in (data.get("messages") or []) if isinstance(m, int)][:50])
        if len(events) < MAX_ROWS:
            events.append({"seq": seq, "at": at, "type": typ, "summary": _event_summary(str(typ), data)})
    turn_rows = [turns[k] for k in sorted(turns)][:MAX_ROWS]
    for t in turn_rows:
        code = str(t.get("step_label") or "")[:4]
        t["stage"] = code if code in _STAGE_OF else None

    # the other records
    calls_file = list(_jsonl(d / "calls.jsonl"))
    receipts = list(_jsonl(d / "receipts.jsonl"))
    audits = _read_json(d / "audits.json") if "audits.json" in has else None
    audits = [a for a in audits if isinstance(a, dict)] if isinstance(audits, list) else []
    conditions = _read_json(d / "conditions.json")
    conditions = [c for c in conditions if isinstance(c, dict)] if isinstance(conditions, list) else []
    workflows = _read_json(d / "workflows.json")
    workflows = [w for w in workflows if isinstance(w, dict) and w.get("id")] if isinstance(workflows, list) else []
    artifacts = _read_json(d / "artifacts.json")
    artifacts = [a for a in (artifacts.get("rows") or []) if isinstance(a, dict)] if isinstance(artifacts, dict) else []
    wf_files = [r for _n, r in _jsonl(d / "workflow_artifacts.jsonl")]
    timing = _read_json(d / "timing.json") if "timing.json" in has else None
    summary = _read_json(d / "summary.json") if "summary.json" in has else None
    report = _read_json(d / "report.json") if "report.json" in has else None
    metrics = report.get("metrics") if isinstance(report, dict) and isinstance(report.get("metrics"), dict) else {}
    deliverables = _read_json(d / "deliverables.json") if "deliverables.json" in has else None
    chat_meta = next((r for _n, r in _jsonl(d / "chat.jsonl", 3) if r.get("meta")), {})
    inbox = [r for _n, r in _jsonl(d / "inbox.jsonl")]

    status = db_status or (end_row or {}).get("status") or None
    live = status in LIVE_STATUSES
    started = started_at or run_started
    ended = ended_at or run_ended
    wall = None
    if _t(started) and _t(ended):
        wall = max(0.0, _t(ended) - _t(started))
    elif isinstance(timing, dict):
        wall = _num(timing.get("wall_seconds"))

    # model calls: the usage events are the ledger (they carry the time and whether the call finished)
    calls = []
    for i, u in enumerate(usage[:MAX_ROWS], 1):
        calls.append({"n": i, "at": u.get("at"), "function": u.get("fn"), "step": u.get("step"), "atom": u.get("atom"),
                      "purpose": u.get("purpose"), "provider": u.get("provider") or None, "model": u.get("model") or None,
                      "ok": u.get("ok") is not False, "seconds": _num(u.get("seconds")), "usd": _num(u.get("usd")),
                      "tokens_in": _num(u.get("tokens_in")), "tokens_out": _num(u.get("tokens_out")),
                      "ref": u.get("call_ref"), "evidence": f"events.jsonl:{u['_line']}",
                      "detail": _s(u.get("detail"), 300) if u.get("detail") else None})
    ok_calls = [c for c in calls if c["ok"]]
    cost = {"usd": round(sum(c["usd"] or 0 for c in ok_calls), 4) if any(c["usd"] is not None for c in ok_calls) else None,
            "tokens_in": int(sum(c["tokens_in"] or 0 for c in ok_calls)), "tokens_out": int(sum(c["tokens_out"] or 0 for c in ok_calls)),
            "ai_seconds": round(sum(c["seconds"] or 0 for c in ok_calls), 1)}
    if isinstance(summary, dict) and isinstance(summary.get("budget"), dict):
        cost["budget"] = {k: summary["budget"].get(k) for k in ("granted", "used", "total") if k in summary["budget"]}

    # workflows: status, dependencies (named by proposal id or name) and the ones that depend on each
    by_ref: dict[str, str] = {}
    for w in workflows:
        for key in (w.get("proposal_id"), w.get("name"), w.get("id")):
            if isinstance(key, str) and key:
                by_ref.setdefault(key, w["id"])
    wf_rows = []
    for w in workflows:
        deps = [by_ref.get(x, x) for x in (w.get("dependencies") or []) if isinstance(x, str)]
        st = steps.get(w["id"], {})
        wf_rows.append({"id": w["id"], "name": _s(w.get("name"), 160), "purpose": _s(w.get("purpose"), 400), "status": w.get("status"),
                        "step_status": st.get("status"), "cycle": w.get("cycle"), "kind": w.get("kind"), "dependencies": deps,
                        "dependents": [], "outputs": [o for o in (w.get("outputs") or []) if isinstance(o, str)][:30],
                        "calls_used": w.get("calls_used"), "retries_used": w.get("retries_used"),
                        "completion_check": _s(w.get("completion_check"), 500), "evidence": f"workflows.json {w['id']}"})
    for w in wf_rows:
        for dep in w["dependencies"]:
            for other in wf_rows:
                if other["id"] == dep:
                    other["dependents"].append(w["id"])
    for sid, st in steps.items():          # handoffs the step events record (also for a run with no workflows.json)
        if sid.startswith("W-") and not any(w["id"] == sid for w in wf_rows):
            wf_rows.append({"id": sid, "name": _s(st.get("name"), 160), "purpose": "", "status": None, "step_status": st.get("status"),
                            "cycle": None, "kind": None, "dependencies": [x for x in (st.get("reads") or []) if isinstance(x, str)],
                            "dependents": [x for x in (st.get("handoff") or []) if isinstance(x, str)], "outputs": [],
                            "calls_used": None, "retries_used": None, "completion_check": "", "evidence": f"events.jsonl:{st['_line']}"})
    wf_by_id = {w["id"]: w for w in wf_rows}

    # checks: receipts (by attempt), conditions, audit results
    checks: list[dict] = []
    receipt_groups: dict[tuple[str, str], list[tuple[int, dict]]] = defaultdict(list)
    for n, r in receipts:
        if isinstance(r.get("pass"), bool):
            receipt_groups[(str(r.get("atom")), str(r.get("check")))].append((n, r))
    for (atom, check), rows in receipt_groups.items():
        last_n, last = rows[-1]
        failed_before = any(not r["pass"] for _n, r in rows[:-1])
        result = "verified" if last["pass"] else "deviation"
        checks.append({"component": atom.split(".")[0], "check": _s(check, 300), "source": "receipt", "result": result,
                       "retried": failed_before, "attempts": len(rows), "expected": _s(last.get("expect"), 300),
                       "observed": _s(last.get("evidence") or last.get("actual"), 400),
                       "evidence": [f"receipts.jsonl:{n}" for n, _r in rows][:10]})
    for c in conditions:
        met = c.get("met")
        checks.append({"component": "Result", "check": _s(c.get("text"), 300), "source": "condition",
                       "result": "verified" if met is True else "deviation" if met is False else "evidence", "retried": False, "attempts": 1,
                       "expected": _s(c.get("text"), 300), "observed": _s(c.get("evidence"), 400) or "Not recorded",
                       "evidence": [f"conditions.json {c.get('id')}"], "severity": c.get("severity")})
    audit_rows: list[dict] = []
    for a in audits:
        for x in a.get("results") or []:
            if isinstance(x, dict):
                audit_rows.append({"cycle": a.get("cycle"), "id": x.get("id"), "criterion": _s(x.get("criterion"), 400),
                                   "verdict": x.get("verdict"), "pass": x.get("pass"), "severity": x.get("severity"),
                                   "note": _s(x.get("note"), 600)})
    last_cycle = max((r["cycle"] for r in audit_rows if isinstance(r["cycle"], int)), default=None)
    for r in audit_rows:
        if r["cycle"] != last_cycle:
            continue
        verdict = str(r["verdict"] or "")
        res = "verified" if r["pass"] is True else "evidence" if verdict in ("BLOCKED_BY_EVIDENCE", "TO_BE_CONFIRMED") else "deviation"
        checks.append({"component": "Audit", "check": r["criterion"], "source": "audit", "result": res, "retried": False, "attempts": 1,
                       "expected": r["criterion"], "observed": f"{verdict}: {r['note']}" if r["note"] else verdict,
                       "evidence": [f"audits.json cycle {r['cycle']} {r['id']}"]})
    checks = checks[:MAX_ROWS]

    # artifacts and their lifecycle
    written = {str(r.get("file")): r for r in wf_files if r.get("file")}
    art_rows = []
    for a in artifacts:
        file = str(a.get("file") or "")
        made = bool(a.get("sha256") or a.get("writes") or file in written)
        wfs = [w for w in (a.get("workflows") or []) if isinstance(w, str)]
        art_rows.append(_lifecycle(name=_s(a.get("name"), 160), file=file, wfs=wfs, deliverable=bool(a.get("deliverable")), made=made,
                                   versions=len(a.get("writes") or []) or (1 if made else 0), size=(written.get(file) or {}).get("size"),
                                   checks=checks, wf_by_id=wf_by_id, status=status, evidence="artifacts.json"))
    seen_files = {r["file"] for r in art_rows}
    for r in wf_files:
        f = str(r.get("file") or "")
        if f and f not in seen_files:
            seen_files.add(f)
            art_rows.append(_lifecycle(name=f.split("/")[-1], file=f, wfs=[str(r.get("workflow"))], deliverable=False, made=True, versions=1,
                                       size=r.get("size"), checks=checks, wf_by_id=wf_by_id, status=status, evidence="workflow_artifacts.jsonl"))
    missing_outputs = []
    for w in wf_rows:
        for out in w["outputs"]:
            if not any(f == out or f.endswith("/" + out) for f in seen_files):
                missing_outputs.append((w, out))
                art_rows.append(_lifecycle(name=out, file=out, wfs=[w["id"]], deliverable=False, made=False, versions=0, size=None,
                                           checks=checks, wf_by_id=wf_by_id, status=status, evidence=f"workflows.json {w['id']} outputs"))

    # record gaps: what the record does not show. Each one says the step could not be confirmed; none is read as a failure
    gaps: list[dict] = []

    def gap(cat: str, area: str, detail: str, ev: str) -> None:
        gaps.append({"category": cat, "area": area, "detail": detail, "evidence": ev})

    for name, why in (("events.jsonl", "the run's own event log"), ("trace.jsonl", "the turn-by-turn trace")):
        if name not in has:
            gap("notrecorded", name, f"There is no {name} ({why}), so the steps it records cannot be confirmed.", "run folder listing")
    if usage and "calls.jsonl" not in has:
        gap("notrecorded", "Model-call ledger", "calls.jsonl is missing; model calls are known only from the usage events.", "run folder listing")
    if calls_file and len(calls_file) != len(usage):
        gap("notverified", "Call counts disagree", f"events.jsonl records {len(usage)} model calls and calls.jsonl {len(calls_file)}. "
            "One of the records is incomplete; which one cannot be told from the files.", "events.jsonl usage, calls.jsonl")
    if isinstance(timing, dict) and isinstance((timing.get("ai") or {}).get("calls"), int) and timing["ai"]["calls"] != len(usage) and usage:
        gap("notverified", "Timing call count", f"timing.json counts {timing['ai']['calls']} model calls; the event log has {len(usage)}.",
            "timing.json ai.calls")
    if any(t["end"] is None for t in turn_rows) and not live:
        n_open = sum(1 for t in turn_rows if t["end"] is None)
        gap("notrecorded", "Unfinished turns", f"{_plural(n_open, 'turn')} started but no end was recorded, so their result cannot be confirmed.",
            "trace.jsonl turn.started without turn.finished")
    no_model = sum(1 for c in calls if not c["model"])
    if no_model:
        gap("notrecorded", "Model not recorded", f"{_plural(no_model, 'model call')} have no model name in the record.", "events.jsonl usage")
    if trace_kinds.get("layer.touches_miss"):
        gap("notrecorded", "Unlinked messages", f"{_plural(len(trace_kinds['layer.touches_miss']), 'action')} were taken while no work item "
            "was open, so they are not linked to one.", "trace.jsonl layer.touches_miss")
    soft_warn = [w for w in trace_kinds.get("record.warning", []) if not w.get("fatal")]
    if soft_warn:
        names = sorted({str(w.get("name")) for w in soft_warn})[:6]
        gap("notverified", "Schema warnings", f"{_plural(len(soft_warn), 'record')} were saved with schema warnings ({', '.join(names)}); "
            "their content may not match the expected shape.", "trace.jsonl record.warning")
    if any(t["kind"] == "build" for t in turn_rows) and "receipts.jsonl" not in has:
        gap("notrecorded", "Build receipts", "Workflows were built but no receipts.jsonl was saved, so their checks cannot be confirmed.",
            "run folder listing")
    if any(t["stage"] == "J2.g" for t in turn_rows) and not audits:
        gap("notrecorded", "Audit results", "Audit turns ran but no audits.json was saved, so the review's verdicts cannot be confirmed.",
            "run folder listing")
    if not live and status in END_STATUSES and end_row is None and "events.jsonl" in has:
        gap("notrecorded", "Run end", "The run's end is not in its event log.", "events.jsonl")
    if usage and not chat_meta.get("model"):
        gap("notrecorded", "Model assignment", "No assigned model is recorded for the run, so a wrong-model call cannot be confirmed.",
            "chat.jsonl meta")

    stages = _stages(turn_rows, calls, wf_rows, audits, status, live)
    findings = _findings(d=d, status=status, live=live, end_row=end_row, end_line=end_line, trace_kinds=trace_kinds, inbox=inbox,
                         wf_rows=wf_rows, wf_by_id=wf_by_id, steps=steps, step_hist=step_hist, node_detail=node_detail, atoms=atoms,
                         receipt_groups=receipt_groups, audit_rows=audit_rows, last_cycle=last_cycle, conditions=conditions,
                         art_rows=art_rows, missing_outputs=missing_outputs, calls=calls, turns=turn_rows, has=has, gaps=gaps,
                         chat_meta=chat_meta)

    label, tone = status_label(status)
    models = _models(calls, chat_meta, metrics)
    open_n = sum(1 for f in findings if f["kind"] != "recovered" and f.get("overview", True))
    done_wf = sum(1 for w in wf_rows if w["status"] == "done")
    coverage = _coverage(stages, calls, checks, art_rows, timing)
    return {
        "schema": SCHEMA, "run_id": run_id, "dept_id": dept_id, "project": project, "status": status, "status_label": label, "tone": tone,
        "live": live, "started_at": started, "ended_at": ended, "wall_seconds": round(wall, 1) if wall is not None else None,
        "outcome": _s((end_row or {}).get("outcome"), 400) or None,
        "summary": _summary(status, label, wf_rows, done_wf, open_n, live),
        "counts": {"stages": sum(1 for s in stages if s["turns"]), "turns": len(turn_rows), "workflows": len(wf_rows),
                   "workflows_done": done_wf, "workflows_not_done": sum(1 for w in wf_rows if w["status"] in ("failed", "held", "registered")),
                   "calls": len(calls), "calls_failed": len(calls) - len(ok_calls), "messages": says, "checks": len(checks),
                   "checks_failed": sum(1 for c in checks if c["result"] == "deviation"), "gaps": len(gaps), "records_saved": record_saved,
                   "open_issues": open_n},
        "cost": cost, "models": models, "stages": stages, "turns": turn_rows, "events": events, "calls": calls, "workflows": wf_rows,
        "artifacts": art_rows[:MAX_ROWS], "deliverables": _deliverables(deliverables), "checks": checks, "audits": audit_rows[:MAX_ROWS],
        "timing": _timing(timing), "findings": findings, "gaps": gaps, "coverage": coverage,
        "sources": {"present": [p for p in present if not p.startswith(".")][:200],
                    "stderr_tail": _tail(d / "run.stderr.log", STDERR_TAIL) if status == "crashed" else []},
    }


def _event_summary(typ: str, data: dict) -> str:
    if typ == "turn.started":
        return f"Turn {data.get('turn_no')} · {data.get('function')} · {data.get('step_label') or data.get('kind') or ''}".strip(" ·")
    if typ == "turn.finished":
        nxt = f" → {data.get('next')}" if data.get("next") else ""
        return f"Turn {data.get('turn_no')} · {data.get('function')} · {data.get('result') or 'no result'}{nxt}"
    if typ == "call.finished":
        return f"Model call {data.get('call_no')} · {data.get('function')} · {data.get('model') or 'model not recorded'}"
    if typ in ("run.error", "publish.error"):
        return _s(data.get("message") or data.get("error") or data.get("code"), 240)
    if typ == "record.warning":
        return _s(data.get("warning"), 240)
    if typ == "finish.step":
        return f"{data.get('step')} · {data.get('result') or data.get('status') or ''}".strip(" ·")
    if typ == "inbox.stop":
        return "A stop request was read from the inbox"
    if typ == "seed.refused":
        return _s(data.get("reason"), 240)
    if typ == "output.selected":
        return f"Output: {data.get('output') or data.get('choice') or 'not chosen'} ({_s(data.get('reason'), 120)})"
    return _s({k: v for k, v in data.items() if k not in ("messages", "notes")}, 200)


def _lifecycle(*, name, file, wfs, deliverable, made, versions, size, checks, wf_by_id, status, evidence) -> dict:
    """Planned → made → checked → used → delivered, each `ok`, `warn`, `bad`, `miss` (no record either way) or `na`."""
    own = [c for c in checks if c["source"] == "receipt" and c["component"] in wfs]
    checked = "miss" if not own else "bad" if any(c["result"] == "deviation" for c in own) else "warn" if any(c["retried"] for c in own) else "ok"
    dependents = sorted({x for w in wfs for x in (wf_by_id.get(w) or {}).get("dependents", [])})
    used = "na" if not dependents else "ok" if any((wf_by_id.get(x) or {}).get("status") == "done" for x in dependents) else "miss"
    if not deliverable:
        delivered = "na"
    elif not made:
        delivered = "bad"
    else:
        delivered = {"done": "ok", "done_with_open_items": "warn"}.get(status or "", "bad" if status in END_STATUSES else "miss")
    return {"name": name, "file": file, "workflows": wfs, "deliverable": deliverable, "versions": versions, "size": size,
            "life": {"planned": "ok", "made": "ok" if made else ("bad" if status in END_STATUSES else "miss"), "checked": checked if made else "na",
                     "used": used if made else "na", "delivered": delivered}, "used_by": dependents, "evidence": evidence}


def _stages(turns, calls, wf_rows, audits, status, live) -> list[dict]:
    ended = status in END_STATUSES
    out = []
    reached_after = {code: any(t["stage"] and t["stage"] > code for t in turns) for code, _l, _e in STAGES}
    for code, label, expected in STAGES:
        own = [t for t in turns if t["stage"] == code]
        own_calls = [c for c in calls if c["step"] == code]
        results = Counter(str(t["result"] or "not recorded") for t in own)
        start = min((t["start"] for t in own if t["start"]), default=None)
        end = max((t["end"] for t in own if t["end"]), default=None)
        evidence = [f"trace.jsonl seq {t['seq_start']}" for t in own[:6]]
        finding = ""
        if code == "J2.e":                 # the validator is plain code: it leaves registered workflows, not turns
            registered = [w for w in wf_rows if w["status"] in ("registered", "done", "failed", "held", "running")]
            if registered:
                verify, observed = "verified", f"{_plural(len(registered), 'workflow')} registered."
                evidence = ["workflows.json"]
            elif any(t["stage"] == "J2.f" for t in turns):
                verify, observed = "evidence", "Building started, but no registered workflows are recorded."
            else:
                verify, observed = ("notreached" if ended else "na"), "No workflow was registered."
        elif not own:
            if code == "J2.d" and ended:
                verify, observed = "na", "No disagreement needed Identity's ruling."
            elif reached_after[code]:
                verify, observed = "evidence", "A later stage ran, but this stage has no recorded turn."
            else:
                verify, observed = ("notreached" if ended or not live else "na"), "Not reached in this run."
        else:
            parts = [f"{n} {r}" for r, n in results.most_common()]
            observed = f"{_plural(len(own), 'turn')} ({', '.join(parts)}), {_plural(len(own_calls), 'model call')}."
            bad = results.get("error", 0) + results.get("redirected", 0)
            if bad:
                verify = "deviation"
                finding = (f"{_plural(results.get('error', 0), 'turn')} ended in an error. " if results.get("error") else "") + \
                          (f"{_plural(results.get('redirected', 0), 'turn')} picked a route the rules do not allow and were redirected."
                           if results.get("redirected") else "")
            elif results.get("not recorded") and not live:
                verify, finding = "evidence", "Some turns have no recorded result."
            else:
                verify = "verified"
            if code == "J2.g" and not audits and verify == "verified":
                verify, finding = "evidence", "Audit turns ran, but no audit results were saved."
        out.append({"id": code, "label": label, "expected": expected, "source": STAGE_SOURCE, "observed": observed.strip(), "finding": finding.strip(),
                    "verify": verify, "turns": len(own), "calls": len(own_calls), "results": dict(results), "start": start, "end": end,
                    "functions": sorted({str(t["function"]) for t in own})[:12], "evidence": evidence})
    return out


def _models(calls, chat_meta, metrics) -> dict:
    by_fn: dict[str, Counter] = defaultdict(Counter)
    for c in calls:
        fn = str(c["function"] or "not recorded")
        by_fn["builders" if fn.startswith("W-") else fn][f"{c['provider'] or '?'} / {c['model'] or 'not recorded'}"] += 1
    assigned = chat_meta.get("model") or metrics.get("model")
    provider = chat_meta.get("provider")
    rows = []
    for fn, models in sorted(by_fn.items()):
        names = [m for m, _n in models.most_common()]
        matches = None if not assigned else all(str(assigned).lower() in m.lower() for m in names)
        rows.append({"function": fn, "models": [{"model": m, "calls": n} for m, n in models.most_common()], "matches_assigned": matches})
    return {"assigned": f"{provider} / {assigned}" if assigned and provider else assigned,
            "assigned_source": "chat.jsonl meta" if chat_meta.get("model") else "report.json metrics.model" if metrics.get("model") else None,
            "by_function": rows}


def _timing(timing) -> dict | None:
    if not isinstance(timing, dict):
        return None
    ai = timing.get("ai") if isinstance(timing.get("ai"), dict) else {}

    def rows(key):
        return [{"name": _s(r.get("name"), 80), "seconds": _num(r.get("seconds")), "calls": r.get("calls")}
                for r in (timing.get(key) or []) if isinstance(r, dict)][:60]
    return {"wall_seconds": _num(timing.get("wall_seconds")), "ai_seconds": _num(ai.get("seconds")), "ai_calls": ai.get("calls"),
            "tokens_in": ai.get("tokens_in"), "tokens_out": ai.get("tokens_out"), "checks_seconds": _num(timing.get("checks_seconds")),
            "requester_wait_seconds": _num(timing.get("requester_wait_seconds")), "by_step": rows("by_step"), "by_agent": rows("by_agent")}


def _deliverables(d) -> dict | None:
    if not isinstance(d, dict):
        return None
    plan = d.get("plan") if isinstance(d.get("plan"), dict) else {}
    return {"types": [x for x in (d.get("deliverables") or []) if isinstance(x, str)],
            "plan": _s(plan.get("say"), 500) or None, "plan_faults": [_s(x, 300) for x in (d.get("plan_faults") or [])][:20]}


def _coverage(stages, calls, checks, arts, timing) -> dict:
    dims = ["Turns", "Model calls", "Checks", "Files", "Timing"]
    rows = []
    for s in stages:
        ran = s["turns"] > 0 or s["verify"] == "verified"
        if s["verify"] in ("na", "notreached"):
            cells = ["na"] * len(dims)
        else:
            code = s["id"]
            cells = [
                "ok" if s["turns"] else ("na" if code == "J2.e" else "miss"),
                "na" if code == "J2.e" else ("ok" if s["calls"] else "miss" if ran else "na"),
                ("ok" if any(c["source"] == "receipt" for c in checks) else "miss") if code == "J2.f" else
                ("ok" if any(c["source"] == "audit" for c in checks) else "miss") if code == "J2.g" else "na",
                ("ok" if any(a["life"]["made"] == "ok" for a in arts) else "miss") if code == "J2.f" else "na",
                "ok" if s["start"] and s["end"] else ("part" if s["start"] else ("ok" if code == "J2.e" and timing else "miss")),
            ]
        rows.append({"component": f"{s['id']} {s['label']}", "cells": cells,
                     "note": "The validator is plain code; it leaves registered workflows, not turns." if s["id"] == "J2.e" else ""})
    return {"dimensions": dims, "rows": rows}


def _summary(status, label, wf_rows, done_wf, open_n, live) -> str:
    lead = {"done": "The run finished.", "done_with_open_items": "The run finished with some work still open.",
            "stopped": "The run was stopped before it finished.", "crashed": "The run ended with an error before it finished.",
            "cancelled": "The run was cancelled."}.get(status or "", "The run is still working." if live else f"Status: {label.lower()}.")
    parts = [lead]
    if wf_rows:
        parts.append(f"{done_wf} of {_plural(len(wf_rows), 'planned task')} finished.")
    parts.append(f"{_plural(open_n, 'issue')} {'needs' if open_n == 1 else 'need'} a look." if open_n else "No open issues were found in its records.")
    return " ".join(parts)


# ---- findings ----------------------------------------------------------------------------------------------------------------------

def _finding(**kw) -> dict:
    base = {"fingerprint": "", "rule": "", "kind": "confirmed", "severity": 50, "title": "", "plain_title": "", "plain_summary": "",
            "stage": "", "expected": "", "actual": "", "cause": "", "effect": "", "affected": [], "workflows": [], "turns": [], "calls": [],
            "files": [], "evidence": [], "at": None, "overview": True}
    base.update(kw)
    base["status_label"] = kw.get("status_label") or KIND_LABEL[base["kind"]]
    base["confidence"] = {"confirmed": "Confirmed by the run record", "recovered": "Recorded, then put right",
                          "unknown": "Could not be confirmed from the record"}[base["kind"]]
    return base


def _findings(*, d, status, live, end_row, end_line, trace_kinds, inbox, wf_rows, wf_by_id, steps, step_hist, node_detail, atoms,
              receipt_groups, audit_rows, last_cycle, conditions, art_rows, missing_outputs, calls, turns, has, gaps, chat_meta) -> list[dict]:
    out: list[dict] = []
    not_done = [w for w in wf_rows if w["status"] not in ("done", "superseded")]
    end_ev = [f"events.jsonl:{end_line} run.ended"] if end_row else []
    outcome = _s((end_row or {}).get("outcome"), 400)

    def downstream(ids: Iterable[str]) -> list[str]:
        seen, todo = set(), list(ids)
        while todo:
            for dep in (wf_by_id.get(todo.pop()) or {}).get("dependents", []):
                if dep not in seen:
                    seen.add(dep)
                    todo.append(dep)
        return sorted(seen, key=lambda x: int(x[2:]) if x[2:].isdigit() else 0)

    # the run's end
    if status == "crashed":
        errs = trace_kinds.get("run.error", [])
        msg = outcome or (errs[-1].get("message") if errs else "") or "The record does not say why."
        out.append(_finding(
            fingerprint="run-crashed:" + _norm(re.sub(r"^crashed:\s*", "", msg, flags=re.I)), rule="run-crashed", severity=100,
            title="The run crashed", plain_title="The run crashed before it finished",
            plain_summary="Sutra stopped this run with an error: " + _s(_CRASHED.sub("", msg), 180), stage="Run end",
            expected="The run reaches a decision at J2.h and ends done or done with open items.", actual=msg,
            cause=_s(errs[-1].get("message"), 300) if errs else "The record names no cause beyond the outcome.",
            effect=(f"{_plural(len(not_done), 'planned task')} did not finish: {', '.join(w['id'] for w in not_done[:12])}." if not_done
                    else "Nothing after the error ran."),
            workflows=[w["id"] for w in not_done], evidence=end_ev + [f"trace.jsonl seq {e.get('seq')} run.error" for e in errs[-3:]] +
            (["run.stderr.log (tail)"] if "run.stderr.log" in has else []), at=(end_row or {}).get("at")))
    elif status == "stopped":
        stops = trace_kinds.get("inbox.stop", [])
        low = outcome.lower()
        why = "request" if stops or "on request" in low else "time" if "out of time" in low else "decision" if "decision" in low else "other"
        cause = {"request": "A stop was requested (the inbox recorded a stop).", "time": "A step ran out of time.",
                 "decision": "The Requester decided to stop.", "other": outcome or "The record does not say why."}[why]
        out.append(_finding(
            fingerprint=f"run-stopped:{why}", rule="run-stopped", severity=55 if why != "time" else 75, status_label="Run stopped",
            title="The run stopped before it finished", plain_title="The run was stopped before it finished",
            plain_summary=f"{cause} " + (f"{_plural(len(not_done), 'planned task')} did not finish." if not_done else ""), stage="Run end",
            expected="The run reaches a decision at J2.h and ends done or done with open items.", actual=outcome or "Status: stopped.",
            cause=cause, effect="Unfinished tasks and checks stay unresolved; nothing was delivered after the stop.",
            workflows=[w["id"] for w in not_done], evidence=end_ev + [f"trace.jsonl seq {e.get('seq')} inbox.stop" for e in stops[:3]],
            at=(end_row or {}).get("at")))
    elif status == "done_with_open_items":
        out.append(_finding(
            fingerprint="run-open-items", rule="run-open-items", severity=70, title="The run ended with open items",
            plain_title="The run finished, but some work is still open", plain_summary=_s(outcome, 200) or "Not every planned item was finished.",
            stage="J2.h", expected="Every done-when item is built and passes the audit.", actual=outcome or "Status: done with open items.",
            cause="See the audit and check findings of this run.", effect="The delivered result is missing or failing some planned items.",
            evidence=end_ev, at=(end_row or {}).get("at")))
    elif status == "cancelled":
        out.append(_finding(fingerprint="run-cancelled", rule="run-cancelled", severity=45, status_label="Run stopped",
                            title="The run was cancelled", plain_title="The run was cancelled", plain_summary=outcome or "The run did not finish.",
                            stage="Run end", expected="The run finishes.", actual=outcome or "Status: cancelled.", evidence=end_ev))
    if not live and status in END_STATUSES and end_row is None:
        out.append(_finding(
            fingerprint="run-end-not-recorded", rule="run-end-not-recorded", kind="unknown", severity=40,
            title="The run's end is not in its event log", plain_title="How this run ended could not be confirmed",
            plain_summary="Sutra's list says the run ended, but its own log has no end record.", stage="Run end",
            expected="events.jsonl ends with run.ended.", actual=f"No run.ended event; the run list says {status}.",
            effect="Conclusions about how the run ended rest on the run list only.", evidence=["events.jsonl"]))

    # workflows that failed, were held or never ran
    failed = [w for w in wf_rows if w["status"] == "failed" or (w["status"] is None and w["step_status"] == "fault")]
    if failed:
        aff = []
        for w in failed:
            ev = [w["evidence"]]
            if w["id"] in node_detail:
                ev.append(f"events.jsonl:{node_detail[w['id']][1]} node fault")
            hist = step_hist.get(w["id"], [])
            ev += [f"events.jsonl:{n} step {s}" for s, n, _a in hist if s == "fault"][:2]
            aff.append({"id": w["id"], "label": f"{w['id']} {w['name']}", "detail": (node_detail.get(w["id"]) or ("",))[0] or f"status {w['status'] or w['step_status']}",
                        "evidence": ev, "downstream": downstream([w["id"]])})
        down = downstream(w["id"] for w in failed)
        out.append(_finding(
            fingerprint="task-failed", rule="task-failed", severity=82, title=f"{_plural(len(failed), 'workflow')} failed",
            plain_title="Some planned tasks failed" if len(failed) > 1 else "A planned task failed",
            plain_summary=f"{', '.join(a['label'] for a in aff[:3])}{' and more' if len(aff) > 3 else ''} did not finish"
                          + (f"; the tasks that depend on {'it' if len(aff) == 1 else 'them'} were affected: {', '.join(down[:4])}." if down else "."),
            stage="J2.f", expected="Each registered workflow builds its part and passes its completion check.",
            actual="; ".join(f"{a['label']}: {a['detail']}" for a in aff[:8]), cause=aff[0]["detail"] if len(aff) == 1 else "See each affected task.",
            effect=(f"Tasks that depend on them: {', '.join(down)}." if down else "No other task depends on them."),
            affected=aff, workflows=[w["id"] for w in failed] + down, evidence=[e for a in aff for e in a["evidence"]][:20]))
    recovered_tasks = [w for w in wf_rows if w["status"] == "done" and any(s == "fault" for s, _n, _a in step_hist.get(w["id"], []))]
    if recovered_tasks:
        out.append(_finding(
            fingerprint="task-fault-recovered", rule="task-fault-recovered", kind="recovered", severity=12,
            title="Some workflows faulted and then finished", plain_title="A task failed once and then finished",
            plain_summary=f"{_plural(len(recovered_tasks), 'task')} recovered after a fault.", stage="J2.f",
            expected="A workflow builds without a fault.", actual=", ".join(f"{w['id']} {w['name']}" for w in recovered_tasks[:8]),
            effect="None recorded: the tasks finished.",
            affected=[{"id": w["id"], "label": f"{w['id']} {w['name']}", "detail": "fault, then done",
                       "evidence": [f"events.jsonl:{n} step {s}" for s, n, _a in step_hist.get(w["id"], [])][:4]} for w in recovered_tasks],
            workflows=[w["id"] for w in recovered_tasks]))
    ended = status in END_STATUSES
    held = [w for w in wf_rows if w["status"] in ("held", "registered", "running")] if ended else []
    if held:
        out.append(_finding(
            fingerprint="task-not-run", rule="task-not-run", severity=60, title="Registered workflows did not run to the end",
            plain_title="Some planned tasks never ran", plain_summary=f"{_plural(len(held), 'task')} were planned but did not run before the run ended.",
            stage="J2.f", expected="Every registered workflow runs, or the record says why it was held.",
            actual="; ".join(f"{w['id']} {w['name']}: {w['status']}" for w in held[:10]),
            cause=("The run ended first." if status in ("stopped", "crashed", "cancelled") else "The record does not say why."),
            effect="Anything that depends on them is incomplete.",
            affected=[{"id": w["id"], "label": f"{w['id']} {w['name']}", "detail": f"status {w['status']}", "evidence": [w["evidence"]],
                       "downstream": downstream([w["id"]])} for w in held], workflows=[w["id"] for w in held]))
    not_made = [sid for sid, st in steps.items() if st.get("status") == "not_made"]
    if not_made:
        out.append(_finding(
            fingerprint="part-not-made", rule="part-not-made", severity=74, title="Parts were marked not made",
            plain_title="Some planned parts were not made", plain_summary=f"{_plural(len(not_made), 'part')} of the result were not made in this run.",
            stage="J2.f", expected="Every planned part is made.", actual=", ".join(f"{s} {steps[s].get('name') or ''}".strip() for s in not_made[:10]),
            effect="The result is missing these parts.",
            affected=[{"id": s, "label": f"{s} {steps[s].get('name') or ''}".strip(), "detail": "not made",
                       "evidence": [f"events.jsonl:{steps[s]['_line']}"]} for s in not_made], workflows=not_made))

    # checks and atoms
    still_failing, retried_ok = [], []
    for (atom, check), rows in receipt_groups.items():
        if not rows[-1][1]["pass"]:
            still_failing.append((atom, check, rows))
        elif any(not r["pass"] for _n, r in rows[:-1]):
            retried_ok.append((atom, check, rows))

    def check_aff(items):
        return [{"id": atom, "label": f"{atom} · {_s(check, 120)}", "detail": _s(rows[-1][1].get("evidence"), 240),
                 "evidence": [f"receipts.jsonl:{n}" for n, _r in rows][:6]} for atom, check, rows in items]
    if still_failing and ended:
        wfs = sorted({a.split(".")[0] for a, _c, _r in still_failing})
        out.append(_finding(
            fingerprint="check-failed", rule="check-failed", severity=72, title=f"{_plural(len(still_failing), 'build check')} failed on the last attempt",
            plain_title="Some build checks still failed", plain_summary=f"{_plural(len(still_failing), 'check')} in {', '.join(wfs[:4])} did not pass on the last try.",
            stage="J2.f", expected="Each check of a work item passes within its retry limit.",
            actual="; ".join(f"{a} {_s(c, 80)}" for a, c, _r in still_failing[:8]), effect=f"The parts built by {', '.join(wfs[:6])} may not work as planned.",
            affected=check_aff(still_failing), workflows=wfs, evidence=[f"receipts.jsonl:{r[-1][0]}" for _a, _c, r in still_failing][:20]))
    if retried_ok:
        wfs = sorted({a.split(".")[0] for a, _c, _r in retried_ok})
        out.append(_finding(
            fingerprint="check-retried", rule="check-retried", kind="recovered", severity=10, title="Build checks failed and passed on a retry",
            plain_title="Some checks failed on the first try and then passed", plain_summary=f"{_plural(len(retried_ok), 'check')} passed after a retry.",
            stage="J2.f", expected="Checks pass on the first attempt.", actual="; ".join(f"{a} {_s(c, 80)}" for a, c, _r in retried_ok[:8]),
            effect="None recorded: the checks passed in the end. Repeated retries cost time and model calls.",
            affected=check_aff(retried_ok), workflows=wfs))
    abandoned = [(aid, h) for aid, h in atoms.items() if h and h[-1][0] == "abandoned"]
    if abandoned:
        out.append(_finding(
            fingerprint="work-item-abandoned", rule="work-item-abandoned", severity=66, title=f"{_plural(len(abandoned), 'work item')} abandoned",
            plain_title="Some work items were given up", plain_summary=f"{_plural(len(abandoned), 'work item')} were abandoned before they were finished.",
            stage="J2.f", expected="Each work item closes with its checks passed.", actual=", ".join(a for a, _h in abandoned[:10]),
            effect="The parts these items were meant to build are incomplete.",
            affected=[{"id": a, "label": a, "detail": " → ".join(s for s, _n, _t in h[-4:]), "evidence": [f"events.jsonl:{n}" for _s2, n, _t in h][-4:]}
                      for a, h in abandoned], workflows=sorted({a.split(".")[0] for a, _h in abandoned})))

    # the audit: the last cycle decides; earlier failures that passed later are recovered
    if last_cycle is not None:
        last = [r for r in audit_rows if r["cycle"] == last_cycle]
        fail = [r for r in last if r["pass"] is False and r["verdict"] not in ("BLOCKED_BY_EVIDENCE", "TO_BE_CONFIRMED")]
        blocked = [r for r in last if r["verdict"] in ("BLOCKED_BY_EVIDENCE", "TO_BE_CONFIRMED")]
        passed_now = {r["id"] for r in last if r["pass"] is True}
        fixed = {r["id"]: r for r in audit_rows if r["cycle"] != last_cycle and r["pass"] is False and r["id"] in passed_now}

        def a_aff(rows):
            return [{"id": str(r["id"]), "label": f"{r['id']} {r['criterion'][:120]}", "detail": f"{r['verdict']}: {r['note'][:240]}",
                     "evidence": [f"audits.json cycle {r['cycle']} {r['id']}"]} for r in rows]
        if fail:
            out.append(_finding(
                fingerprint="audit-failed", rule="audit-failed", severity=68, title=f"The last audit failed {_plural(len(fail), 'item')}",
                plain_title="The final review found work that does not pass",
                plain_summary=f"{_plural(len(fail), 'done-when item')} did not pass the review: {fail[0]['criterion'][:120]}",
                stage="J2.g", expected="Every done-when item passes the audit.", actual="; ".join(f"{r['id']} {r['verdict']}" for r in fail[:10]),
                effect="The result does not meet these items of the charter.", affected=a_aff(fail),
                evidence=[f"audits.json cycle {last_cycle}"]))
        if blocked:
            out.append(_finding(
                fingerprint="audit-unconfirmed", rule="audit-unconfirmed", kind="unknown", severity=42,
                title=f"The last audit could not confirm {_plural(len(blocked), 'item')}", plain_title="The review could not confirm some items",
                plain_summary=f"{_plural(len(blocked), 'item')} lacked the evidence the review needed; they were not shown to fail or to pass.",
                stage="J2.g", expected="The audit has the evidence to decide each item.",
                actual="; ".join(f"{r['id']} {r['verdict']}" for r in blocked[:10]),
                effect="These items are unresolved: neither confirmed working nor confirmed broken.", affected=a_aff(blocked),
                evidence=[f"audits.json cycle {last_cycle}"]))
        if fixed:
            out.append(_finding(
                fingerprint="audit-fixed", rule="audit-fixed", kind="recovered", severity=8, title="Audit findings fixed in a later cycle",
                plain_title="The review's earlier findings were fixed", plain_summary=f"{_plural(len(fixed), 'item')} failed an earlier review and passed later.",
                stage="J2.g", expected="Items pass the first audit.", actual=", ".join(sorted(fixed)[:12]), effect="None recorded: the items pass now.",
                affected=a_aff(list(fixed.values())), evidence=[f"audits.json cycle {last_cycle}"]))
    unmet = [c for c in conditions if c.get("met") is False]
    if unmet:
        out.append(_finding(
            fingerprint="condition-unmet", rule="condition-unmet", severity=58, title=f"{_plural(len(unmet), 'result condition')} not met",
            plain_title="Some quality checks on the result did not pass", plain_summary=_s(unmet[0].get("text"), 160),
            stage="J2.g", expected="Every result condition is met.", actual="; ".join(f"{c.get('id')}: {_s(c.get('evidence'), 120)}" for c in unmet[:8]),
            effect="The result has a known defect a user may see.",
            affected=[{"id": str(c.get("id")), "label": f"{c.get('id')} {_s(c.get('text'), 120)}", "detail": _s(c.get("evidence"), 240),
                       "evidence": [f"conditions.json {c.get('id')}"]} for c in unmet]))

    # artifacts
    undelivered = [a for a in art_rows if a["deliverable"] and a["life"]["made"] != "ok"]
    if undelivered and ended:
        out.append(_finding(
            fingerprint="deliverable-missing", rule="deliverable-missing", severity=90, title="A deliverable has no recorded file",
            plain_title="The result was not produced", plain_summary=f"{', '.join(a['name'] for a in undelivered[:3])} was planned but no file was made.",
            stage="Delivery", expected="Each planned deliverable is written.", actual=", ".join(a["file"] or a["name"] for a in undelivered[:6]),
            effect="Nothing was delivered for it.", files=[a["file"] for a in undelivered], evidence=["artifacts.json"]))
    if missing_outputs:
        firm = [(w, o) for w, o in missing_outputs if w["status"] != "done"]
        unsure = [(w, o) for w, o in missing_outputs if w["status"] == "done"]
        if firm and ended:
            out.append(_finding(
                fingerprint="output-not-created", rule="output-not-created", severity=74, title="Planned outputs were not created",
                plain_title="Some planned files were never made", plain_summary=f"{_plural(len(firm), 'planned file')} had no recorded write.",
                stage="J2.f", expected="Each workflow writes the outputs it lists.", actual=", ".join(f"{o} ({w['id']})" for w, o in firm[:10]),
                cause="The workflows that should write them did not finish.", effect="Tasks that read these files worked without them, or could not run.",
                affected=[{"id": w["id"], "label": f"{o} · {w['id']} {w['name']}", "detail": f"workflow status {w['status']}",
                           "evidence": [w["evidence"]], "downstream": downstream([w["id"]])} for w, o in firm],
                files=[o for _w, o in firm], workflows=sorted({w["id"] for w, _o in firm})))
        if unsure:
            out.append(_finding(
                fingerprint="output-unconfirmed", rule="output-unconfirmed", kind="unknown", severity=34,
                title="Outputs of finished workflows have no recorded write", plain_title="Some files could not be confirmed",
                plain_summary=f"{_plural(len(unsure), 'file')} were listed by finished tasks, but the record has no write for them.",
                stage="J2.f", expected="Each output a finished workflow lists has a recorded write.", actual=", ".join(f"{o} ({w['id']})" for w, o in unsure[:10]),
                effect="Whether these files exist cannot be confirmed from the record; the step is not shown to have failed.",
                affected=[{"id": w["id"], "label": f"{o} · {w['id']}", "detail": "listed output, no write record", "evidence": [w["evidence"], "workflow_artifacts.jsonl"]}
                          for w, o in unsure], files=[o for _w, o in unsure], workflows=sorted({w["id"] for w, _o in unsure})))

    # model calls
    bad_calls = [c for c in calls if not c["ok"]]
    if bad_calls:
        later_ok = [c for c in bad_calls if any(o["ok"] and o["function"] == c["function"] and (o["at"] or "") >= (c["at"] or "") for o in calls if o["n"] > c["n"])]
        open_calls = [c for c in bad_calls if c not in later_ok]
        if open_calls:
            out.append(_finding(
                fingerprint="model-call-unfinished", rule="model-call-unfinished", kind="unknown", severity=38,
                title=f"{_plural(len(open_calls), 'model call')} did not finish", plain_title="Some AI requests did not finish",
                plain_summary=f"{_plural(len(open_calls), 'request')} ended without an answer; the record does not show whether that caused harm.",
                stage="Model calls", expected="Each model call finishes or records why it stopped.",
                actual="; ".join(f"call {c['n']} · {c['function']} · {c['model'] or 'model not recorded'}" + (f" · {c['detail']}" if c["detail"] else "") for c in open_calls[:8]),
                cause="Often the run was stopped during the call; the record does not always say.",
                effect="The step that made the call may have incomplete results.", calls=[c["n"] for c in open_calls],
                evidence=[c["evidence"] for c in open_calls][:20]))
        if later_ok:
            out.append(_finding(
                fingerprint="model-call-retried", rule="model-call-retried", kind="recovered", severity=6, title="Model calls failed and a later call succeeded",
                plain_title="Some AI requests failed and were retried", plain_summary=f"{_plural(len(later_ok), 'request')} failed; a later request by the same agent finished.",
                stage="Model calls", expected="Each model call finishes.", actual=", ".join(f"call {c['n']} ({c['function']})" for c in later_ok[:10]),
                effect="None recorded.", calls=[c["n"] for c in later_ok], evidence=[c["evidence"] for c in later_ok][:20]))
    redirected = [t for t in turns if t["result"] == "redirected"]
    if redirected:
        out.append(_finding(
            fingerprint="route-redirected", rule="route-redirected", kind="recovered", severity=9, title="Turns picked a route the rules do not allow",
            plain_title="An agent tried an unexpected next step and was corrected",
            plain_summary=f"{_plural(len(redirected), 'turn')} named a next step the rules do not allow; Sutra redirected them.",
            stage=", ".join(sorted({str(t['stage']) for t in redirected if t['stage']})), expected="Each turn names an allowed next step.",
            actual=", ".join(f"turn {t['turn']} ({t['function']} → {t['next']})" for t in redirected[:10]), effect="None recorded: the route check corrected it.",
            turns=[t["turn"] for t in redirected], evidence=[f"trace.jsonl seq {t['seq_end']}" for t in redirected][:20]))

    # record problems
    pub = trace_kinds.get("publish.error", [])
    fatal = [w for w in trace_kinds.get("record.warning", []) if w.get("fatal")]
    if pub or fatal:
        where = sorted({str(e.get("where") or e.get("name")) for e in pub + fatal})
        out.append(_finding(
            fingerprint="record-write-failed:" + _norm(",".join(where)), rule="record-write-failed", kind="unknown", severity=30,
            title="Some records failed to publish", plain_title="Some run records may be incomplete",
            plain_summary=f"Sutra could not save part of its own record ({', '.join(where[:3])}); some steps may not be visible here.",
            stage="Records", expected="Every record is published without error.",
            actual="; ".join(_s(e.get("error") or e.get("warning"), 120) for e in (pub + fatal)[:5]),
            effect="Views built from these records may be missing steps; that does not show the steps failed.",
            evidence=[f"trace.jsonl seq {e.get('seq')}" for e in (pub + fatal)[:20]]))
    for e in trace_kinds.get("reviewer.late", []):
        out.append(_finding(
            fingerprint="reviewer-late", rule="reviewer-late", severity=25, title="The reviewer answered after its wait ran out",
            plain_title="The final report kept a placeholder", plain_summary="The reviewer's answer came too late, so the report kept its placeholder.",
            stage="Report", expected="The reviewer answers within its wait.", actual=_s(e.get("result"), 200), effect="The report has no reviewer text.",
            evidence=[f"trace.jsonl seq {e.get('seq')}"]))
        break
    for e in trace_kinds.get("seed.refused", []):
        out.append(_finding(
            fingerprint="seed-refused", rule="seed-refused", severity=22, title="The run could not start from an earlier run",
            plain_title="The run could not reuse an earlier run's work", plain_summary=_s(e.get("reason"), 200), stage="Start",
            expected="A run asked to continue from an earlier run starts from its work.", actual=_s(e.get("reason"), 300),
            effect="The run started from scratch.", evidence=[f"trace.jsonl seq {e.get('seq')}"]))
        break
    if calls and not chat_meta.get("model"):
        out.append(_finding(
            fingerprint="model-assignment-unknown", rule="model-assignment-unknown", kind="unknown", severity=4, overview=False,
            title="Model assignment could not be checked", plain_title="The assigned model could not be checked",
            plain_summary="No assigned model is recorded for this run.", stage="Model selection",
            expected="An assigned model for the run or for each agent.", actual="The record lists the models called, but no assignment to compare them with.",
            effect="A wrong-model issue cannot be confirmed for this run.", calls=[c["n"] for c in calls][:50], evidence=["chat.jsonl meta"]))
    if gaps:
        out.append(_finding(
            fingerprint="record-gaps", rule="record-gaps", kind="unknown", severity=5, overview=False,
            title=f"{_plural(len(gaps), 'record gap')}", plain_title="Some actions cannot be confirmed from the saved records",
            plain_summary="Parts of this run are not in its records.", stage="Records",
            expected="Every decision and action has a linked record.", actual="\n".join(f"{g['area']}: {g['detail']}" for g in gaps[:12]),
            effect="Treat conclusions touching these gaps as unknown until the evidence is available.", evidence=[g["evidence"] for g in gaps][:20]))

    # link findings to each other: a run-end finding is caused by, and a task finding causes, what shares their workflows
    for f in out:
        f["related"] = sorted({g["fingerprint"] for g in out if g is not f and set(g["workflows"]) & set(f["workflows"])})[:8]
    rank = {"confirmed": 0, "unknown": 1, "recovered": 2}
    out.sort(key=lambda f: (rank[f["kind"]], -f["severity"]))
    return out


# ---- across runs -------------------------------------------------------------------------------------------------------------------

def overview_row(diag: dict) -> dict:
    """The slim row System overview shows for one run: its status, plain summary and its issues in plain words."""
    issues = [{"fingerprint": f["fingerprint"], "kind": f["kind"], "severity": f["severity"], "title": f["plain_title"], "summary": f["plain_summary"],
               "status_label": f["status_label"]} for f in diag["findings"] if f.get("overview", True)]
    return {"run_id": diag["run_id"], "dept_id": diag["dept_id"], "project": diag["project"], "status": diag["status"],
            "status_label": diag["status_label"], "tone": diag["tone"], "live": diag["live"], "started_at": diag["started_at"],
            "ended_at": diag["ended_at"], "wall_seconds": diag["wall_seconds"], "summary": diag["summary"], "issues": issues,
            "open_issues": sum(1 for i in issues if i["kind"] != "recovered")}


def group_issues(rows: list[dict]) -> list[dict]:
    """Open issues across runs, grouped by fingerprint, most important first. Each group keeps every run it was seen in."""
    groups: "OrderedDict[str, dict]" = OrderedDict()
    for r in rows:
        for i in r["issues"]:
            if i["kind"] == "recovered":
                continue
            g = groups.setdefault(i["fingerprint"], {**i, "runs": []})
            g["severity"] = max(g["severity"], i["severity"])
            g["runs"].append({"dept_id": r["dept_id"], "project": r["project"], "run_id": r["run_id"], "started_at": r["started_at"],
                              "summary": i["summary"]})
    rank = {"confirmed": 0, "unknown": 1}
    out = list(groups.values())
    for g in out:
        g["runs"].sort(key=lambda x: x["started_at"] or "", reverse=True)
        g["latest"] = g["runs"][0]["started_at"] if g["runs"] else None
        if g["runs"]:
            g["summary"] = g["runs"][0]["summary"]          # the group speaks for its latest run
    out.sort(key=lambda g: (rank.get(g["kind"], 2), -(g["severity"] + min(len(g["runs"]), 10) * 2), -(_t(g["latest"]) or 0)))
    return out


# ---- a small cache: a run folder is read again only when one of its files changed ---------------------------------------------------

_CACHE: "OrderedDict[str, tuple[tuple, dict]]" = OrderedDict()
_LOCK = threading.Lock()
_CACHE_MAX = 400


def _stamp(d: Path, extra: tuple) -> tuple:
    try:
        return tuple(sorted((e.name, e.stat().st_mtime_ns, e.stat().st_size) for e in os.scandir(d) if e.is_file())) + extra
    except OSError:
        return ("missing",) + extra


def cached_analyse(run_dir: Path, **kw: Any) -> dict:
    key = str(run_dir)
    stamp = _stamp(Path(run_dir), tuple(sorted((k, str(v)) for k, v in kw.items())))
    with _LOCK:
        hit = _CACHE.get(key)
        if hit and hit[0] == stamp:
            _CACHE.move_to_end(key)
            return hit[1]
    diag = analyse(Path(run_dir), **kw)
    with _LOCK:
        _CACHE[key] = (stamp, diag)
        _CACHE.move_to_end(key)
        while len(_CACHE) > _CACHE_MAX:
            _CACHE.popitem(last=False)
    return diag
