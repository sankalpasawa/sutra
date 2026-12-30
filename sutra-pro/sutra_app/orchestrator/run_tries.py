"""What a run report says beyond counts (D896): how often each workflow was tried, which check sent it back, why a run ended, and the Reviewer's
last words. It reads the same records as `diagnostics` (workflows.json, receipts.jsonl, events.jsonl, summary.json) and writes nothing.

`retries_used` in workflows.json counts what a workflow was granted, not what its builder did, so the tries come from the attempts of its atoms and
from the receipts of its checks. What no record says is None, never 0."""
from __future__ import annotations

import re
from typing import Any

__all__ = ["CHECK_ROWS", "check_rows", "tries_of", "first_try", "stopped_by", "questions_asked", "review_note", "point_state"]

CHECK_ROWS = 3000                          # the report keeps the first N check results (one run holds a few hundred)
SENT_BACK = 5
ENDED_BY = (
    ("budget", re.compile(r"budget reached|out of budget|budget (?:is|was) used", re.I)),
    ("you", re.compile(r"stopped (?:on request|by you)", re.I)),
    ("closed", re.compile(r"the app was closed", re.I)),
    ("signed_out", re.compile(r"signed out|not signed in|not logged in|please run /login|invalid api key|authentication", re.I)),
    ("offline", re.compile(r"can.t reach the api|ENOTFOUND|ECONNREFUSED|no internet|connection error", re.I)),
)


def _list(v: Any) -> list[Any]:
    return v if isinstance(v, list) else []


def _dict(v: Any) -> dict[str, Any]:
    return v if isinstance(v, dict) else {}


def _text(v: Any, n: int) -> str:
    s = " ".join(v.split()) if isinstance(v, str) else ""
    return s if len(s) <= n else s[: n - 1] + "…"


def _whole(v: Any) -> int | None:
    return v if isinstance(v, int) and not isinstance(v, bool) else None


def _passed(v: Any) -> bool | None:
    return v if isinstance(v, bool) else None


def check_rows(receipts: Any) -> list[dict[str, Any]]:
    """Every check result in the order it was written. `at` is the clock of this computer without a zone, as the engine writes it."""
    rows = []
    for r in _list(receipts)[:CHECK_ROWS]:
        if not isinstance(r, dict) or not isinstance(r.get("atom"), str):
            continue
        rows.append({"at": _text(r.get("t"), 40) or None, "workflow": r["atom"].split(".")[0], "check": _text(r.get("check") or r.get("target"), 200),
                     "pass": _passed(r.get("pass")), "evidence": _text(r.get("evidence"), 300) or None, "attempt": _whole(r.get("attempt")),
                     # a check that was itself put right, and ran again on the same try, says nothing about the builder
                     "corrected": bool(r.get("recheck"))})
    return rows


def tries_of(workflow: dict[str, Any], rows: list[dict[str, Any]]) -> dict[str, Any]:
    """One workflow's tries: {tries, tests: {passed, failed, not_run}, sent_back: [{check, evidence, attempt}], template}."""
    atoms = [a for a in _list(workflow.get("atoms")) if isinstance(a, dict)]
    mine = [r for r in rows if r["workflow"] == workflow.get("id")]
    seen = [n for n in [*(_whole(a.get("attempts")) for a in atoms), *(r["attempt"] for r in mine)] if n]
    tries = max(seen) if seen else None
    last = [r for a in atoms for r in _list(a.get("results")) if isinstance(r, dict)]
    tests = {"passed": sum(r.get("pass") is True for r in last), "failed": sum(r.get("pass") is False for r in last),
             "not_run": sum(_passed(r.get("pass")) is None for r in last)} if last else None
    back: list[dict[str, Any]] = []
    for r in mine:
        if r["pass"] is False and not r["corrected"] and r["attempt"] and tries and r["attempt"] < tries and r["check"] not in [b["check"] for b in back]:
            back.append({"check": r["check"], "evidence": r["evidence"], "attempt": r["attempt"]})
    return {"tries": tries, "tests": tests, "sent_back": back[:SENT_BACK], "template": _text(_dict(workflow.get("how")).get("template"), 120) or None}


def first_try(workflows: list[dict[str, Any]]) -> dict[str, int] | None:
    """How many of the workflows that a builder had were right at once. None when no builder began."""
    had = [w for w in workflows if w.get("tries") and w.get("status") != "superseded" and not w.get("taken_over")]
    return {"passed": sum(w["tries"] == 1 and w["status"] == "done" for w in had), "of": len(had)} if had else None


def stopped_by(status: str, outcome: str, mark: Any = None) -> str | None:
    """Why a run ended before its end: 'budget', 'you', 'closed', 'signed_out', 'offline' or 'fault'. None when it finished, goes on, or does not say.

    `mark` is who asked it to stop, as its task has it (`_stopped_by`: "owner", "app" or "system"). The engine ends all three with the same words,
    "stopped on request", so a stop of the app's would else be told as the owner's."""
    if status not in ("stopped", "crashed", "cancelled"):
        return None
    found = next((why for why, words in ENDED_BY if words.search(outcome or "")), None)
    if mark == "owner" and found != "budget":              # what the closing program wrote after your Stop is no reason
        return "you"
    if mark in ("app", "system") and found in (None, "you"):
        return "closed" if mark == "app" else None
    return found or ("you" if status == "cancelled" else "fault" if status == "crashed" else None)


def questions_asked(summary: dict[str, Any], clock: dict[str, Any]) -> int | None:
    """How often the run asked the owner. The summary holds the questions that were answered; one more was asked when it waited to the last."""
    asked = summary.get("questions_to_user")
    return len(asked) + int(clock["asks"] and len(clock["waits"]) > len(asked)) if isinstance(asked, list) else None


def point_state(verdict: Any, passed: Any) -> str | None:
    """How a point of the last check stands, in one of four words: 'passed', 'remark' (passed, with a remark), 'unchecked' (it could not be checked) or
    'wrong'. The Reviewer writes `pass: false` for the last two alike. None when it says nothing."""
    word = verdict.upper() if isinstance(verdict, str) else ""
    if word in ("PASS", "PASS_WITH_WARNING"):
        return "passed" if word == "PASS" else "remark"
    if word in ("BLOCKED_BY_EVIDENCE", "TO_BE_CONFIRMED"):
        return "unchecked"
    if word:
        return "passed" if passed is True else "wrong"
    return None if not isinstance(passed, bool) else "passed" if passed else "wrong"


def review_note(events: list[dict[str, Any]]) -> str | None:
    """The last thing the Reviewer wrote to the team about the result."""
    said = [e["text"] for e in events if e.get("t") == "say" and e.get("who") == "audit" and isinstance(e.get("text"), str) and e["text"].strip()]
    return said[-1].strip()[:4000] if said else None
