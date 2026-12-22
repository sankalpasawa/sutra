"""Library provenance: which skill the Vault may show, and the paged list behind `GET /api/vault/library`. Pure functions of the data they are given: no I/O.

The owner's rule: an item is shown only if the server can PROVE an agent wrote it. Every skill note is classified once, when the corpus is built, into an `origin`:

    agent        a workflow skill (D679) whose first version names the run that wrote or took it                            listed, "Made by agents"
    unverified   a workflow skill that names no run: nothing proves an agent wrote it                                       hidden, counted
    pack         a packaged practice pack: a pick for a team's standing rules, not agent output                              hidden
    version      an earlier version of a workflow skill                                                                       opened by its path, never listed or counted

D785: the template library went, its read side too; a template saved on disk is no note, and the Library lists skills only.

Hidden notes stay in the corpus: they are still readable by path and `[[name]]` still resolves to them (the over-filtering guard). The LISTS (the Vault tree, the Vault search, the
Library page) and the Vault GRAPH (and the typed relations of `links`) leave them out, all through `in_vault`. Anything that cannot be proven is `unverified`, never guessed visible.
"""
from typing import Any

from sutra_app.orchestrator.errors import AppError
from sutra_app.orchestrator.vault.model import Corpus, Note

__all__ = ["AGENT", "UNVERIFIED", "PACK", "VERSION", "KINDS", "RULES_SHOWN", "PAGE_DEFAULT", "PAGE_MAX", "in_vault", "check_kind", "library_page"]

AGENT, UNVERIFIED, PACK = "agent", "unverified", "pack"
VERSION = "version"                                              # D679: an earlier version of a workflow skill: opened by its path, never listed or counted
KINDS = ("skill",)                                               # D785: what the Library lists; `template` went with the template library
RULES_SHOWN = 12                                                 # the rules of a skill an item carries; `rule_count` is the whole number
PAGE_DEFAULT = 24
PAGE_MAX = 100
_TEXT_MAX = 200
_SKILL_TEXT_MAX = 1024                                           # a workflow skill's description says when to use it: shown whole (the engine's lint holds it to this length)


def _text(value: Any) -> str | None:
    return value.strip()[:_TEXT_MAX] if isinstance(value, str) and value.strip() else None


def in_vault(note: Note) -> bool:
    """Whether the Vault's lists (tree, search) show a note. A library note is shown only when an agent made it; every other note has no origin and is shown."""
    return note.origin is None or note.origin == AGENT


def check_kind(kind: Any) -> str:
    """The `kind` query: only `skill` (D785: `template` is refused like any unknown kind, a 422, never ignored)."""
    if kind not in KINDS:
        raise AppError("validation", "kind must be skill",
                       {"violations": [{"path": "kind", "code": "enum", "message": f"{str(kind or '(empty)')[:40]!r} is not one of skill"}]})
    return kind


def _rules(note: Note) -> list[dict[str, str]]:
    return [{"function": str(getattr(r, "function", "")), "tag": str(getattr(r, "tag", "")), "text": str(getattr(r, "text", ""))} for r in (getattr(note.handle, "lines", ()) or ())]


def _item(note: Note) -> dict[str, Any]:
    rules = _rules(note)
    return {"path": note.id, "title": note.title, "name": note.stem, "kind": "skill", "origin": note.origin, "made_by": note.made_by, "mtime": note.mtime,
            "reused": note.reused, "version": note.version, "rules": rules[:RULES_SHOWN], "rule_count": len(rules),
            "functions": sorted({r["function"] for r in rules if r["function"]}), **_workflow_skill(note)}


def _workflow_skill(note: Note) -> dict[str, Any]:
    """What a workflow skill (D679, `engine/wf_skills.py`) adds to its item: when to use it, whether it is on trial or proven, and its record. {} for any other skill."""
    view = note.handle[1] if note.source == "skill" and isinstance(note.handle, tuple) and len(note.handle) == 2 and isinstance(note.handle[1], dict) else None
    if view is None:
        return {}
    source = view.get("source") if isinstance(view.get("source"), dict) else {}
    return {"description": str(view.get("description") or "").strip()[:_SKILL_TEXT_MAX], "status": view.get("status"), "used": int(view.get("used") or 0), "passed": int(view.get("passed") or 0),
            "ready": view.get("ready") is True, "from": source.get("kind") if source.get("kind") in ("written", "internet", "rewrite") else None,
            "from_source": _text(source.get("source")) if source.get("kind") == "internet" else None,
            "need": _text(source.get("need")) if source.get("kind") == "written" else None,      # the need it was written for, in the planner's own words
            "test_command": str(view["test_command"])[:_SKILL_TEXT_MAX] if view.get("ready") is True and isinstance(view.get("test_command"), str) else None,
            "waiting": str(view["waiting"])[:_SKILL_TEXT_MAX] if view.get("status") == "provisional" and isinstance(view.get("waiting"), str) else None,
            "version_used": int(view.get("version_used") or 0), "version_passed": int(view.get("version_passed") or 0),
            "replay_version": view.get("replay_version") if view.get("ready") is True else None,
            "replay_workflow": view.get("replay_workflow") if view.get("ready") is True else None,
            "test_shell": _text(view.get("test_shell")) if view.get("ready") is True else None,
            "why": _text(view.get("why")) if view.get("status") == "dropped" else None}


def _sort_key(note: Note) -> tuple[str, str]:
    return (note.title.lower(), note.id)


def _matches(note: Note, needle: str) -> bool:
    made = note.made_by or {}      # a workflow skill is also found by the run and the workflow that made it
    fields = [note.title, *(r["text"] for r in _rules(note)), str(_workflow_skill(note).get("description") or ""), str(made.get("run") or ""), str(made.get("workflow") or "")]
    return any(needle in f.lower() for f in fields)


def library_page(corpus: Corpus, kind: str = "skill", q: str = "", offset: int = 0, limit: int = PAGE_DEFAULT) -> dict[str, Any]:
    """One page of the Library's skills (`kind` is only `skill`, `check_kind`): a skill is listed only when an agent made it. `total` is after `q`; `counts`
    ignore it and say what the whole library holds, the unproven included. The order is total and stable (title, path), so pages never overlap or skip."""
    check_kind(kind)
    pool = corpus.skills
    counts = {"agent": sum(1 for n in pool if n.origin == AGENT), "unverified": sum(1 for n in pool if n.origin == UNVERIFIED)}
    needle = (q or "").strip().lower()
    shown = sorted((n for n in pool if n.origin == AGENT and (not needle or _matches(n, needle))), key=_sort_key)
    return {"kind": "skill", "items": [_item(n) for n in shown[offset:offset + limit]], "total": len(shown), "offset": offset, "limit": limit, "counts": counts}
