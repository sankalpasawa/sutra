"""What the teams made, all projects together: one row per finished run that left something (`GET /api/results`, the Library's Results shelf). Read only.

A row is read from what the run itself recorded: its task (the project, the day, how it ended), `goal.json` (its title), `artifacts.json` and the files themselves (what it made),
`workflows.json` and `summary.json` (what was built and what passed). Nothing is judged here and no file's content is read: a count that a run did not record is null, never zero.

A finished run does not change, so its row is read again only when one of the files it is made from did."""
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

from sutra_app.engine.paths import DataPaths
from sutra_app.engine.went_on import done_by_others
from sutra_app.orchestrator.db import Database
from sutra_app.orchestrator.ids import iso_z

__all__ = ["ENDED", "FILES_MAX", "ResultService"]

log = logging.getLogger(__name__)
ENDED = ("done", "done_with_open_items", "stopped", "crashed")
FILES_MAX = 300                                  # the files one row names; `file_count` is the whole number
_READ_FROM = ("goal.json", "artifacts.json", "workflows.json", "summary.json")
_LEFT_OUT = ("__pycache__", "node_modules")      # what a build tool fetched, not what the team made


def _load(path: str) -> Any:
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _stamp(path: str) -> tuple[int, int] | None:
    try:
        st = os.stat(path)
    except OSError:
        return None
    return st.st_mtime_ns, st.st_size


def _under(run_dir: str, folder: str) -> list[str]:
    """Every file of a folder of the run, as paths in the run. Hidden files and what a tool fetched are left out, and what is there only by name: a link
    whose target is gone, a `nul` that Git Bash made on Windows."""
    out = []
    for here, dirs, files in os.walk(os.path.join(run_dir, folder)):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in _LEFT_OUT)
        out += [os.path.relpath(os.path.join(here, f), run_dir).replace(os.sep, "/") for f in sorted(files) if not f.startswith(".") and os.path.isfile(os.path.join(here, f))]
    return out


def _parts(run_dir: str) -> list[dict[str, Any]]:
    """What the run made, one part per kind of result it recorded: its label, whether it is a program, and its files."""
    from sutra_app.engine import j2_template_lib, views
    rows = [r for r in ((_load(os.path.join(run_dir, "artifacts.json")) or {}).get("rows") or []) if isinstance(r, dict) and r.get("kind") == "type"]
    out, taken = [], set()
    for kind, known in j2_template_lib.run_types(run_dir).items():
        named = [str(r.get("file") or "").replace("\\", "/") for r in rows if r.get("type") == kind]
        first = str(known.get("file") or "").replace("\\", "/")
        named = [f for f in dict.fromkeys([*named, first]) if f and "*" not in f and ".." not in f.split("/") and os.path.isfile(os.path.join(run_dir, f))]
        folder = j2_template_lib.folder_of(known) or next((f.split("/")[0] for f in named if "/" in f), None)
        files = [f for f in dict.fromkeys([*named, *(_under(run_dir, folder) if folder else [])]) if f not in taken]
        if not files:
            continue
        taken.update(files)
        form = next((r.get("form") for r in rows if r.get("type") == kind and r.get("form")), None) or known.get("form")
        out.append({"type": kind, "label": str(known.get("label") or kind), "is_program": views.is_program_form(form), "file_count": len(files),
                    "files": [{"path": f, "bytes": os.path.getsize(os.path.join(run_dir, f))} for f in files[:FILES_MAX]]})
    return out


def _checks(run_dir: str) -> dict[str, Any]:
    """How many of its workflows were built, and how many of the things the owner asked for are there. `asked` counts the points somebody looked at (null when
    nobody looked at any); `unchecked` is the number of the others: a point without a verdict is not known to be missing."""
    rows = [w for w in (_load(os.path.join(run_dir, "workflows.json")) or []) if isinstance(w, dict)]
    summary = _load(os.path.join(run_dir, "summary.json")) or {}
    nothing_open = summary.get("status") == "done"
    workflows = [w for w in rows if not w.get("superseded_by") and not done_by_others(rows, w, nothing_open)]
    points = [x for x in (summary.get("done_when") or []) if isinstance(x, dict)]
    asked = [x for x in points if isinstance(x.get("pass"), bool)]
    return {"workflows": {"passed": sum(1 for w in workflows if w.get("status") == "done"), "of": len(workflows)} if workflows else None,
            "asked": {"passed": sum(1 for x in asked if x["pass"]), "of": len(asked)} if asked else None, "unchecked": len(points) - len(asked)}


class ResultService:
    def __init__(self, db: Database, data_dir: str | Path) -> None:
        self.db, self.data_dir = db, Path(data_dir)
        self._read: dict[str, tuple[tuple, dict[str, Any]]] = {}

    def _made(self, run_dir: str) -> dict[str, Any]:
        from sutra_app.engine import j2_types
        stamp = (_stamp(run_dir), *(_stamp(os.path.join(run_dir, name)) for name in _READ_FROM))
        kept = self._read.get(run_dir)
        if kept is None or kept[0] != stamp:
            kept = self._read[run_dir] = (stamp, {"title": j2_types.title_of(_load(os.path.join(run_dir, "goal.json"))), "parts": _parts(run_dir), "checks": _checks(run_dir)})
        return kept[1]

    def list(self) -> list[dict[str, Any]]:
        """Every ended run of every project that is there, the newest first; a run that left no file is no result."""
        rows = self.db.conn().execute(
            f"SELECT t.id, t.dept_id, t.title, t.status, t.run_id, t.ended_at, t.created_at, n.name FROM tasks t JOIN org_nodes n ON n.id = t.dept_id JOIN departments d ON d.id = t.dept_id "
            f"WHERE t.run_id IS NOT NULL AND t.status IN ({','.join('?' * len(ENDED))}) AND n.state = 'active' AND d.hidden_at IS NULL ORDER BY coalesce(t.ended_at, t.created_at) DESC, t.id", ENDED).fetchall()
        out = []
        for r in rows:
            run_dir = str(DataPaths.for_dept(self.data_dir, r["dept_id"]).runs_dir / r["run_id"])
            if not os.path.isdir(run_dir):
                continue
            try:
                made = self._made(run_dir)
            except Exception:                    # noqa: BLE001  (one odd record must not take the shelf of all runs with it)
                log.warning("the results of run %s cannot be read", r["run_id"], exc_info=True)
                continue
            if made["parts"]:
                out.append({"team": r["dept_id"], "team_name": r["name"], "task": r["id"], "run": r["run_id"], "status": r["status"], "ended_at": iso_z(r["ended_at"] or r["created_at"]),
                            "title": made["title"] or r["title"], "file_count": sum(p["file_count"] for p in made["parts"]), "parts": made["parts"], "checks": made["checks"]})
        return out
