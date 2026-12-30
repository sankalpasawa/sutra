"""What the function agents did, as counts, read back from the files the engine wrote for a run (D578).

Sutra's own module (not vendored). It reads files and nothing else: it starts no run and makes no model call, and it invents no number. A count is
a number only when a file the engine wrote says it; a count the files cannot give is null, and the page draws nothing for it (D550). The engine
writes these, per run folder:

    goal.json          the charter: `done_when`, the must-haves (Identity's "charter items"; `charter_items` is the same list with its stable numbering,
                       which also keeps the items a change dropped, so it is not the charter as it stands).
    chat.jsonl         every message. Identity's question to the owner is a row `who: "identity"` with `pause: <kind>` (`_ask_user`: info, charter_drop,
                       conflict, question, approval, ruling_budget, audit, fact, limit, send_confirm). A wait asks nothing and posts no `pause`.
    conflicts.json     the disagreements between agents, each with `resolved_by`: `agents` (they settled it), `identity` (Identity ruled from the charter),
                       `identity_after_user` (the owner answered Identity's question and Identity ruled), `default` (Identity did not rule). The file is
                       written when the FIRST conflict opens, so a run that has spoken and has no file had none.
    workflows.json     the workflows Adaptation registered. One that repairs a finding (`fixes` is not empty) or rewrites another workflow's section
                       (`revises` names it) is a fix; every other one is a planned workflow.
    realization.json   `plan.open_facts`: a fact the plan had not got, with how the plan handled it (`handling`). A fact with a handling is what the plan
                       ASSUMED (`j2._plan_assumptions` reads exactly these).
    audits.json        Audit's rounds, each with a row per done-when item (`pass`). A round taken before anything was built (`version` 0) and a board
                       re-check (`kind` is `recheck`) are not Audit sending anything back.

Counted, per function:

    identity    charter_items       the items of `goal.json` `done_when`
                questions           Identity's messages that carry a `pause`
                conflicts_decided   the conflicts Identity ruled on (`identity`, `identity_after_user`)
    adaptation  workflows_planned   the workflows that are not fixes
                fixes_proposed      the workflows that are fixes
                assumptions         the `open_facts` the plan has a handling for
    audit       rounds              how often Audit judged the work
                sent_back           the done-when rows that did not pass, in every round (an item that fails twice is sent back twice)

A run that goes on from an earlier one begins with a copy of these files (`went_on.py`). Only what this run added is counted; the charter is the one that
holds now. When the folder of the earlier run is gone, only the chat still says where this run begins, and the other counts are null.

Priority and Coordination have no counter here on purpose: their numbers (the budget and what was spent, the steps running, done and waiting) are
already drawn by the project page from the plan's own rows (D578). Nothing here raises for a damaged file: that count is null.
"""
import json
import os
from typing import Annotated, Any, Optional

from pydantic import BaseModel, ConfigDict, Field

from .went_on import took_over

__all__ = ["AgentCounters", "IdentityCounters", "AdaptationCounters", "AuditCounters", "read", "empty", "MAX_BYTES"]

MAX_BYTES = 16_000_000        # a record larger than this is not read (a run writes a few hundred KB; its calls file is the big one and is not read here)
DECIDED = ("identity", "identity_after_user")

Count = Annotated[int, Field(ge=0, le=10_000_000)]


class _Closed(BaseModel):
    """Every model of the body is closed (`extra="forbid"`), frozen and strict: a field nobody declared cannot reach the page."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, allow_inf_nan=False)


class IdentityCounters(_Closed):
    charter_items: Optional[Count]
    questions: Optional[Count]
    conflicts_decided: Optional[Count]


class AdaptationCounters(_Closed):
    workflows_planned: Optional[Count]
    fixes_proposed: Optional[Count]
    assumptions: Optional[Count]


class AuditCounters(_Closed):
    rounds: Optional[Count]
    sent_back: Optional[Count]


class AgentCounters(_Closed):
    identity: IdentityCounters
    adaptation: AdaptationCounters
    audit: AuditCounters


def empty() -> AgentCounters:
    """A run with nothing recorded (or no run at all): valid, and says nothing."""
    return AgentCounters(identity=IdentityCounters(charter_items=None, questions=None, conflicts_decided=None),
                         adaptation=AdaptationCounters(workflows_planned=None, fixes_proposed=None, assumptions=None),
                         audit=AuditCounters(rounds=None, sent_back=None))


# ---- reading -----------------------------------------------------------------------------------------------------------------
def _real(folder: str, name: str) -> Optional[str]:
    """The path of `folder/name` when it is a file of moderate size whose real place (links followed) is inside the run folder; else None."""
    if not folder:
        return None
    try:
        base = os.path.realpath(folder)
        real = os.path.realpath(os.path.join(folder, name))
        if os.path.commonpath([base, real]) != base or not os.path.isfile(real) or os.path.getsize(real) > MAX_BYTES:
            return None
        return real
    except (OSError, ValueError):
        return None


def _json(folder: str, name: str) -> Any:
    """`folder/name` as JSON; None when it is missing, damaged, too large, or its real place is outside the run folder."""
    real = _real(folder, name)
    if real is None:
        return None
    try:
        with open(real, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError, RecursionError):
        return None


def _rows(folder: str, name: str) -> Optional[list[dict]]:
    """The JSON-lines file `folder/name` as its objects (a line that is not one is skipped); None when the file cannot be read at all."""
    real = _real(folder, name)
    if real is None:
        return None
    out: list[dict] = []
    try:
        with open(real, encoding="utf-8") as f:
            for line in f:
                try:
                    row = json.loads(line)
                except (ValueError, RecursionError):
                    continue
                if isinstance(row, dict):
                    out.append(row)
    except (OSError, UnicodeDecodeError):
        return None
    return out


def _dicts(value: Any) -> list[dict]:
    return [x for x in value if isinstance(x, dict)] if isinstance(value, list) else []


def _text(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _charter_items(folder: str) -> Optional[int]:
    goal = _json(folder, "goal.json")
    items = goal.get("done_when") if isinstance(goal, dict) else None
    return sum(1 for x in items if _text(x)) if isinstance(items, list) else None


def _questions(chat: Optional[list[dict]]) -> Optional[int]:
    if chat is None:
        return None
    return sum(1 for m in chat if not m.get("meta") and m.get("who") == "identity" and _text(m.get("pause")))


def _conflicts_decided(folder: str, earlier: str, chat: Optional[list[dict]]) -> Optional[int]:
    """The conflicts Identity ruled on. No file, in a run that has spoken, is none opened: the engine writes the file with the first conflict."""
    if os.path.lexists(os.path.join(folder, "conflicts.json")):
        rows = _json(folder, "conflicts.json")          # None for a damaged or oversized file, or a link out of the run folder
        return sum(1 for c in _dicts(rows)[len(_dicts(_json(earlier, "conflicts.json"))):] if c.get("resolved_by") in DECIDED) if isinstance(rows, list) else None
    return 0 if chat is not None and any(not m.get("meta") for m in chat) else None


def _is_fix(w: dict) -> bool:
    """A workflow that repairs an Audit finding (`fixes` names it) or rewrites another workflow's section (`revises` names that workflow)."""
    fixes = w.get("fixes")
    return (isinstance(fixes, list) and len(fixes) > 0) or _text(w.get("revises"))


def _planned_and_fixes(folder: str, earlier: str) -> tuple[Optional[int], Optional[int]]:
    rows = _json(folder, "workflows.json")
    if not isinstance(rows, list):
        return None, None
    there = {w.get("id") for w in _dicts(_json(earlier, "workflows.json"))}
    flows = [w for w in _dicts(rows) if _text(w.get("id")) and w["id"] not in there]
    fixes = sum(1 for w in flows if _is_fix(w))
    return len(flows) - fixes, fixes


def _open_facts(folder: str) -> Optional[list[dict]]:
    real = _json(folder, "realization.json")
    plan = real.get("plan") if isinstance(real, dict) else None
    return _dicts(plan.get("open_facts")) if isinstance(plan, dict) else None


def _assumptions(folder: str, earlier: str) -> Optional[int]:
    facts, there = _open_facts(folder), _open_facts(earlier) or []
    return None if facts is None else sum(1 for o in facts if o not in there and _text(o.get("fact")) and _text(o.get("handling")))


def _rounds(folder: str) -> Optional[list[dict]]:
    rounds = _json(folder, "audits.json")
    return [a for a in _dicts(rounds) if a.get("kind") != "recheck"] if isinstance(rounds, list) else None


def _audit(folder: str, earlier: str) -> AuditCounters:
    rounds = _rounds(folder)
    if rounds is None:
        return AuditCounters(rounds=None, sent_back=None)
    built = [a for a in rounds[len(_rounds(earlier) or []):] if a.get("version") != 0]
    return AuditCounters(rounds=len(built), sent_back=sum(1 for a in built for r in _dicts(a.get("results")) if r.get("pass") is False))


def read(folder: Optional[str]) -> AgentCounters:
    """The counts of the run in `folder` (a run folder the caller has already resolved inside its team's runs). No folder: the empty body."""
    if not folder or not os.path.isdir(folder):
        return empty()
    chat = _rows(folder, "chat.jsonl")
    copied, before = took_over(folder, chat or [])
    questions, charter = _questions(chat[copied:] if chat else chat), _charter_items(folder)
    if before == "":
        return empty().model_copy(update={"identity": IdentityCounters(charter_items=charter, questions=questions, conflicts_decided=None)})
    earlier = before or ""          # no folder, no file: nothing is taken away
    planned, fixes = _planned_and_fixes(folder, earlier)
    return AgentCounters(
        identity=IdentityCounters(charter_items=charter, questions=questions, conflicts_decided=_conflicts_decided(folder, earlier, chat)),
        adaptation=AdaptationCounters(workflows_planned=planned, fixes_proposed=fixes, assumptions=_assumptions(folder, earlier)),
        audit=_audit(folder, earlier),
    )
