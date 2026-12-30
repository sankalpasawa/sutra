"""One workflow skill, whole, for the Library (`GET /api/vault/skill`, skill-detail/1). Read only.

Built from the skill's own record and its uses (`engine/wf_skills_read.py`), and from the `workflows.json` of each run that used it, for the workflow's name and the run's team. The text of a version is
a note of the Vault already (`path` of a version): it is not repeated here."""
import time
from typing import Any

from sutra_app.engine import wf_skills_read
from sutra_app.orchestrator.vault import library as LIB
from sutra_app.orchestrator.vault.model import Corpus
from sutra_app.orchestrator.vault.template_detail import Runs

__all__ = ["SCHEMA", "USES_MAX", "skill_detail"]

SCHEMA = "skill-detail/1"
USES_MAX = 100                       # the newest uses shown; `used` says how many there are
_TEXT = 600


def _at(value: Any) -> str | None:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(value)) if isinstance(value, int) else None


def _clip(value: Any) -> str | None:
    return value.strip()[:_TEXT] if isinstance(value, str) and value.strip() else None


def _maker(raw: Any, runs: Runs) -> dict | None:
    """Who wrote a version: the run, its team and the workflow (its id, and its name where the run still holds it)."""
    run = _clip(raw.get("run")) if isinstance(raw, dict) else None
    return {"run": run, "team": runs.by_id.get(run, (None, None))[0], **_workflow(runs, run, raw.get("workflow"))} if run else None


def _workflow(runs: Runs, run: str, wid: Any) -> dict:
    found = next((w for w in runs.files(run)[1] if w.get("id") == wid), None)
    return {"workflow": _clip(wid), "workflow_name": _clip((found or {}).get("name"))}


def skill_detail(corpus: Corpus, name: str) -> dict | None:
    """The skill called `name`; None when the Library lists no workflow skill of that name."""
    note = next((n for n in corpus.skills if n.source == "skill" and n.origin == LIB.AGENT and n.title == name), None)
    if note is None:
        return None
    lib = note.root.replace("\\", "/").rsplit("/skills/", 1)[0]
    rec = wf_skills_read.read(name, lib)
    if rec is None:
        return None
    runs = Runs(corpus)
    paths = {n.version: n.id for n in corpus.skills if n.source == "skill" and (n.id == note.id or n.id.startswith(note.id[:-3] + "/v"))}
    versions = [{"version": v.get("version"), "at": _at(v.get("at")), "path": paths.get(v.get("version")), "from": (v.get("source") or {}).get("kind") if isinstance(v.get("source"), dict) else None,
                 "made_by": _maker(v.get("made_by"), runs)} for v in reversed(rec["versions"]) if isinstance(v, dict)]
    rows = sorted(wf_skills_read.uses(name, lib), key=lambda u: u["at"] if isinstance(u.get("at"), int) else 0, reverse=True)
    uses = [{"run": str(u["run"])[:200], "team": runs.by_id.get(u["run"], (None, None))[0], "at": _at(u.get("at")), "version": u.get("version"), "passed": u.get("passed") is True,
             "attempts": u.get("attempts") if isinstance(u.get("attempts"), int) else None, "notes": [n for n in (_clip(x) for x in (u.get("notes") or [])[:5]) if n], **_workflow(runs, u["run"], u.get("workflow"))}
            for u in rows[:USES_MAX] if isinstance(u.get("run"), str) and u["run"]]
    test = rec.get("test") if isinstance(rec.get("test"), dict) else None
    return {"schema": SCHEMA, **LIB.skill_item(note), "versions": versions, "uses": uses, "use_total": len(rows),
            "test": {"winner": test.get("winner"), "version": test.get("version"), "at": _at(test.get("at"))} if test else None}
