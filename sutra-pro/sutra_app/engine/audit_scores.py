"""What a run's confidence judge and Audit wrote down as scores and results, read back as one typed body (D569).

Sutra's own module (not vendored). It reads files and nothing else: it starts no run and makes no model call, and it invents no number. The engine
writes these, per run folder:

    realization.json   `plan_confidence` (the run's plan, the weakest stage's weakest workflow) and `scores[<plan name>]` (the judge's mark of each planned
                       workflow, `score` 0 to 1, two decimals, gate `PLAN_GATE`). The Map's own join of a registered workflow to its mark is by name, and
                       a workflow judged after the first plan (a fix, a replacement) carries its own `judge` in workflows.json (j2_map.plan_map).
    workflows.json     the workflows the run registered: `id` (W-3), `name`, `covers` (the done-when item numbers it builds) and `judge`.
    audits.json        Audit's results, the last one is the run's: a row per done-when item (`item`, `verdict`, `pass`). A board re-check (`kind` is
                       `recheck`) is not an audit.
    artifacts.json     (through `j2_artifacts.listing`, the list the Files tab draws) each file with the workflows that wrote it.

There is no number from Audit: it gives each item a verdict word (PASS, PASS_WITH_WARNING, NEEDS_REVISION, ...) and a pass flag. So

    workflow   the RUN as a whole: `plan_confidence` against the gate (null for a run that was not planned by the judge)
    steps      the workflows the run registered: the judge's score of each (null when none), and the verdict of the items it covers
    files      the files the run made: the verdict of the items its makers cover, as Audit wrote them (null when none of those items was judged)

A value the files do not hold is null, never a stand-in. A file whose real place is outside the run folder (a link) is not read. A value that is not
a plain score (not a number from 0 to 1) is null. Nothing here raises for a damaged file: that part is null or empty.
"""
import json
import math
import os
import re
from typing import Annotated, Any, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from sutra_app.library.evaluation import PLAN_GATE
from . import j2_artifacts

__all__ = ["AuditScores", "RunScore", "StepScore", "ItemResult", "FileResult", "read", "empty", "headline", "MAX_BYTES"]

MAX_BYTES = 16_000_000        # a record larger than this is not read (a run writes a few hundred KB)
WARNING = "PASS_WITH_WARNING"

Unit = Annotated[float, Field(ge=0, le=1)]
Word = Annotated[str, StringConstraints(min_length=1, max_length=40)]
Name = Annotated[str, StringConstraints(max_length=300)]
FilePath = Annotated[str, StringConstraints(min_length=1, max_length=500)]
ItemNo = Annotated[int, Field(ge=1)]


class _Closed(BaseModel):
    """Every model of the body is closed (`extra="forbid"`), frozen and strict: a field nobody declared cannot reach the page."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, allow_inf_nan=False)


class RunScore(_Closed):
    """The run as a whole. `score` is realization.json `plan_confidence`; `gate` is PLAN_GATE; `passed` is score >= gate (null with no score)."""

    score: Optional[Unit]
    gate: Unit
    passed: Optional[bool]


class ItemResult(_Closed):
    """Audit's row for one done-when item: the number, its verdict word as written, and its pass flag as written (null when the row has none)."""

    item: ItemNo
    verdict: Word
    passed: Optional[bool]


class StepScore(_Closed):
    """One workflow of the run. `score` is the judge's (null: none was written); `passed` is score >= gate. `verdict` is the weakest of its `items`
    (see `headline`) and `verdict_passed` that row's pass flag; both null when none of the items it covers was judged."""

    ref: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    name: Name
    score: Optional[Unit]
    passed: Optional[bool]
    verdict: Optional[Word]
    verdict_passed: Optional[bool]
    items: Annotated[list[ItemResult], Field(max_length=1000)]


class FileResult(_Closed):
    """One file the run made, by the path the Files tab lists. `result` is the weakest verdict among the items its makers cover, `passed` that row's
    pass flag, `items` the item numbers the result is of; all empty (null) when Audit judged none of them."""

    path: FilePath
    result: Optional[Word]
    passed: Optional[bool]
    items: Annotated[list[ItemNo], Field(max_length=1000)]


class AuditScores(_Closed):
    workflow: RunScore
    steps: Annotated[list[StepScore], Field(max_length=2000)]
    files: Annotated[list[FileResult], Field(max_length=2000)]


def empty() -> AuditScores:
    """A run with nothing scored (or no run at all): valid, and says nothing."""
    return AuditScores(workflow=RunScore(score=None, gate=PLAN_GATE, passed=None), steps=[], files=[])


# ---- reading -----------------------------------------------------------------------------------------------------------------
def _json(folder: str, name: str) -> Any:
    """`folder/name` as JSON; None when it is missing, damaged, too large, or its real place (links followed) is outside the run folder."""
    try:
        base = os.path.realpath(folder)
        real = os.path.realpath(os.path.join(folder, name))
        if os.path.commonpath([base, real]) != base or not os.path.isfile(real) or os.path.getsize(real) > MAX_BYTES:
            return None
        with open(real, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError, RecursionError):
        return None


def _unit(value: Any) -> Optional[float]:
    """A score as the engine writes it: a number from 0 to 1. Anything else is not a score."""
    ok = isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and 0 <= value <= 1
    return float(value) if ok else None


def _int(value: Any) -> Optional[int]:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 1 else None


def _dicts(value: Any) -> list[dict]:
    return [x for x in value if isinstance(x, dict)] if isinstance(value, list) else []


def _word(value: Any) -> Optional[str]:
    return value.strip()[:40] if isinstance(value, str) and value.strip() else None


def _num(ref: str) -> tuple[int, str]:
    m = re.fullmatch(r"W-(\d+)", ref)
    return (int(m.group(1)), ref) if m else (10**9, ref)


def _passed(score: Optional[float]) -> Optional[bool]:
    return None if score is None else score >= PLAN_GATE


def _audit_rows(audits: Any) -> dict[int, ItemResult]:
    """The last audit's row of each done-when item (the later row of an item wins, as the Artifacts groups read it). A re-check is not an audit; an
    extra issue and a rubric row name no item, so they belong to no workflow and no file."""
    last = next((a for a in reversed(_dicts(audits)) if a.get("kind") != "recheck"), None)
    out: dict[int, ItemResult] = {}
    for row in _dicts((last or {}).get("results")):
        item, verdict = _int(row.get("item")), _word(row.get("verdict"))
        if item is not None and verdict is not None:
            flag = row.get("pass")
            out[item] = ItemResult(item=item, verdict=verdict, passed=flag if isinstance(flag, bool) else None)
    return out


def headline(rows: list[ItemResult]) -> Optional[ItemResult]:
    """The weakest of some items' results, which is what a workflow or a file says: one that did not pass, else one whose pass flag is not
    written, else one that passed with a warning, else any; the lowest item number among equals. None for no rows."""
    def weight(r: ItemResult) -> tuple[int, int]:
        return (0 if r.passed is False else 1 if r.passed is None else 2 if r.verdict == WARNING else 3, r.item)
    return min(rows, key=weight) if rows else None


def _covered(workflow: dict, audited: dict[int, ItemResult]) -> list[ItemResult]:
    """Audit's rows of the items a workflow says it covers, in item order: an item Audit did not judge has no row."""
    items = sorted({i for i in (_int(x) for x in (workflow.get("covers") if isinstance(workflow.get("covers"), list) else [])) if i is not None})
    return [audited[i] for i in items if i in audited]


def _files(folder: str, covers: dict[str, list[ItemResult]]) -> list[FileResult]:
    """The files the Files tab lists (`j2_artifacts.listing`), each with the results of the items its makers cover."""
    try:
        listed = _dicts(j2_artifacts.listing(folder).get("deliverables"))
    except Exception:  # noqa: BLE001  a list that cannot be made is "no file results", never a failed read
        return []
    out: list[FileResult] = []
    seen: set[str] = set()
    for row in listed:
        path = row.get("file")
        if not isinstance(path, str) or not path or len(path) > 500 or path in seen:
            continue
        seen.add(path)
        rows = {r.item: r for m in (row.get("workflows") if isinstance(row.get("workflows"), list) else []) if isinstance(m, str) for r in covers.get(m, [])}
        top = headline(list(rows.values()))
        out.append(FileResult(path=path, result=top.verdict if top else None, passed=top.passed if top else None, items=sorted(rows)))
    return out


def read(folder: Optional[str]) -> AuditScores:
    """The scores and results of the run in `folder` (a run folder the caller has already resolved inside its team's runs). No folder, or nothing
    written: the empty body."""
    if not folder or not os.path.isdir(folder):
        return empty()
    realization = _json(folder, "realization.json")
    realization = realization if isinstance(realization, dict) else {}
    marks = realization.get("scores") if isinstance(realization.get("scores"), dict) else {}
    audited = _audit_rows(_json(folder, "audits.json"))
    steps: dict[str, StepScore] = {}
    covers: dict[str, list[ItemResult]] = {}
    for w in _dicts(_json(folder, "workflows.json")):
        ref = w.get("id")
        if not isinstance(ref, str) or not ref.strip() or len(ref) > 40 or ref in steps:
            continue
        name = w.get("name") if isinstance(w.get("name"), str) else ""
        judge = w.get("judge") if isinstance(w.get("judge"), dict) else {}
        mark = marks.get(name) if isinstance(marks.get(name), dict) else {}
        score = _unit(judge["score"]) if judge.get("score") is not None else _unit(mark.get("score"))
        rows = _covered(w, audited)
        top = headline(rows)
        covers[ref] = rows
        steps[ref] = StepScore(ref=ref, name=name[:300], score=score, passed=_passed(score),
                               verdict=top.verdict if top else None, verdict_passed=top.passed if top else None, items=rows[:1000])
    plan = _unit(realization.get("plan_confidence"))
    return AuditScores(workflow=RunScore(score=plan, gate=PLAN_GATE, passed=_passed(plan)),
                       steps=[steps[k] for k in sorted(steps, key=_num)][:2000], files=_files(folder, covers)[:2000])
