"""A workflow template of the Library (D861), whole and in short: what its own record holds (`engine/wf_template_lib.py`, `template.json`). Read only.

The record says what the template is for, when to take it, the files it asks for with the rules code checks them against, what code does not check and why, and every
workflow that used it with whether it passed. It names no steps and no inputs, so none are shown. A use also gets the name and the files of its workflow from that run."""
from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any

from sutra_app.engine import wf_template
from sutra_app.orchestrator.vault.model import Note

if TYPE_CHECKING:
    from sutra_app.orchestrator.vault.template_detail import Runs

__all__ = ["KIND", "facts", "whole"]

KIND = "workflow"
_WORDS, _SHORT, _OUTPUTS = 1000, 300, 20


def _record(note: Note) -> dict[str, Any]:
    from sutra_app.orchestrator.vault.sources import read_json
    got = read_json(os.path.join(note.root or "", "template.json"), note.root or "")
    return got if isinstance(got, dict) else {}


def _dicts(value: Any) -> list[dict]:
    return [x for x in value if isinstance(x, dict)] if isinstance(value, list) else []


def _words(value: Any, most: int = _WORDS) -> str | None:
    return value.strip()[:most] or None if isinstance(value, str) else None


def _day(at: Any) -> str | None:
    if not isinstance(at, (int, float)) or isinstance(at, bool) or at <= 0:
        return None
    return datetime.fromtimestamp(at, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _uses(note: Note, rec: dict) -> list[dict]:
    """Every use of the record, oldest first; `made_here` is the run that made the template, which the Library's card does not count either."""
    maker = str((note.made_by or {}).get("run") or "")
    return [{**u, "run": str(u["run"])[:200], "made_here": bool(maker) and str(u["run"]) == maker, "passed": u.get("passed", True) is not False}
            for u in _dicts(rec.get("uses")) if u.get("run")]


def _gives(rec: dict) -> str | None:
    """The files the newest version asks for, by name: "prices.py, prices.md and 3 more"."""
    versions = [v["template"] for v in _dicts(rec.get("versions")) if isinstance(v.get("template"), dict)]
    names = [os.path.basename(str(f["path"])) for f in _dicts(versions[-1].get("files")) if f.get("path")] if versions else []
    if len(names) > 3:
        return f"{names[0]}, {names[1]} and {len(names) - 2} more"[:_SHORT]
    return " and ".join(filter(None, (", ".join(names[:-1]), names[-1])))[:_SHORT] if names else None


def facts(note: Note) -> dict[str, Any]:
    """What the list says beside its name: when to take it, or else which files it gives, and how the workflows that used it went. The record's `purpose` is what was missing when a
    run made it, so it never stands for what the template gives."""
    rec = _record(note)
    others = [u for u in _uses(note, rec) if not u["made_here"]]
    return {"about": _words(rec.get("use_when"), _SHORT) or _gives(rec), "uses": len(others), "passed": sum(u["passed"] for u in others), "checked": len(others)}


def _use_row(u: dict, runs: Runs) -> dict[str, Any]:
    team = runs.by_id.get(u["run"], (None, None))[0]
    workflow = _words(u.get("workflow"), 80)
    built = next((w for w in runs.files(u["run"])[1] if w.get("id") == workflow), {})
    outputs = [o for o in built.get("outputs") or [] if isinstance(o, str)][:_OUTPUTS] if team else []
    return {"run": u["run"], "team": team, "made_here": u["made_here"], "date": _day(u.get("at")), "workflow": workflow, "workflow_name": _words(built.get("name"), 200),
            "action": "created" if u["made_here"] else "reused", "reason": None, "version": u.get("version") if isinstance(u.get("version"), int) else 1, "too_few_facts": None,
            "outputs": [runs.output(u["run"], o) for o in outputs], "checks": "passed" if u["passed"] else "failed"}


def whole(note: Note, version: int | None, runs: Runs) -> dict[str, Any] | None:
    """One version whole (the newest without a number); None when the record has no such version."""
    rec = _record(note)
    versions = [v for v in _dicts(rec.get("versions")) if isinstance(v.get("version"), int) and isinstance(v.get("template"), dict)]
    shown = next((v for v in versions if v["version"] == version), None) if version is not None else versions[-1] if versions else None
    if shown is None:
        return None
    files = [f for f in _dicts(shown["template"].get("files")) if f.get("path")]
    rules = [{"text": wf_template.describe(r)[:400], "type": _words(r.get("rule"), 40), "fields": [str(f["path"])[:_SHORT]], "from": "this template"} for f in files for r in _dicts(f.get("rules"))]
    uses = [_use_row(u, runs) for u in reversed(_uses(note, rec))]
    others = [u for u in uses if not u["made_here"]]
    days = [u["date"][:10] for u in others if u["date"]]
    maker = note.made_by or {}
    return {"version": shown["version"], "latest": versions[-1]["version"], "description": None, "missing": _words(rec.get("purpose")), "use_when": _words(rec.get("use_when")),
            "files": [{"path": str(f["path"])[:_SHORT], "format": _words(f.get("format"), 40)} for f in files],
            "unchecked": [w for u in _dicts(shown["template"].get("unchecked")) if (w := _words(u.get("why"), 400))],
            "maker": {"run": maker["run"], "workflow": maker.get("workflow"), "date": _day(versions[0].get("at")), "team": runs.by_id.get(maker["run"], (None, None))[0]} if maker.get("run") else None,
            "summary": {"fields": 0, "rules": len(rules), "uses": len(others), "runs": len({u["run"] for u in others}), "last_used": max(days) if days else None},
            "fields": [], "rules": rules, "uses": uses,
            "versions": [{"version": v["version"], "path": note.id, "origin": note.origin, "created": _day(v.get("at")), "changes": None,
                          "made_by": {k: str(v["made_by"][k]) for k in ("run", "workflow") if v["made_by"].get(k)} if isinstance(v.get("made_by"), dict) else None} for v in reversed(versions)]}
