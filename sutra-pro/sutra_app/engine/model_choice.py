"""Which model and effort a workflow runs on: a small table and its rules (data in `model_choice.json`, beside this file).

A workflow is "decided" (its zone is `operate`: everything is already settled) or "open" (`analyze`, `experiment`, `stabilize`:
a decision is still open). Its check is "code" (a test decides the result) or "judge" (someone has to read it). Those two
questions pick one of four boxes: a model, an effort and a backup model that takes over after `backup_after_fails` failed
check runs. A "signal" is a verification `type` or an expected-output `kind` of a workflow's atoms.

Pure: no I/O besides reading the JSON once, nothing imported from the rest of the engine.
"""
import json
import os
from typing import Iterable, Optional

HERE = os.path.dirname(os.path.abspath(__file__))
_CACHE = {}

CHECKS = ("code", "judge")


def load(path: Optional[str] = None) -> dict:
    """The table, read once (cached per path). `path` overrides the file beside this module (tests)."""
    key = path or ""
    if key not in _CACHE:
        with open(path or os.path.join(HERE, "model_choice.json"), encoding="utf-8") as f:
            _CACHE[key] = json.load(f)
    return _CACHE[key]


def read_check(signals: Iterable[str], table: Optional[dict] = None) -> str:
    """"code" when any signal is a test signal, else "judge"."""
    t = table or load()
    tests = set(t.get("test_signals") or [])
    return "code" if any(s in tests for s in (signals or ())) else "judge"


def check_problem(stated: object, signals: Iterable[str], table: Optional[dict] = None) -> Optional[str]:
    """Why a stated check cannot stand, or None. An empty or missing check is fine (it is read from the checks)."""
    if stated is None or stated == "":
        return None
    if stated not in CHECKS:
        return "check %r is not \"code\" or \"judge\"" % (stated,)
    if stated == "code" and read_check(signals, table) != "code":
        return ("check \"code\" needs a test check: give an atom a verification of type test-passed, named-test or behavior-steps, "
                "or set check to \"judge\"")
    return None


def how(zone: object, stated: object, reason: object, signals: Iterable[str], tools: bool, table: Optional[dict] = None,
        reads: int = 0) -> Optional[dict]:
    """The `how` of a workflow: check, model, effort, backup; None when the zone is neither decided nor open.
    P292 (D834): a decided workflow that reads the work of `joins_at` others joins them, which is harder: it gets the open row."""
    t = table or load()
    if zone in (t.get("decided_zones") or []):
        row, name = "decided", "everything is already decided"
        if reads >= t.get("joins_at", reads + 1):
            row, name = "open", f"it joins the work of {reads} others"
    elif zone in (t.get("open_zones") or []):
        row, name = "open", "a decision is still open"
    else:
        return None
    given = stated in CHECKS
    check = stated if given else read_check(signals, t)
    box = t["table"][row][check]
    effort = box["effort"]
    if tools and box["model"] in (t.get("tools_min_effort") or {}):
        floor = t["tools_min_effort"][box["model"]]
        order = ["low", "medium", "high"]
        if floor in order and effort in order and order.index(effort) < order.index(floor):
            effort = floor
    text = str(reason).strip()[:300] if reason is not None else ""
    if not (given and text):
        text = "%s: %s; %s" % (zone, name, "a test checks the result" if check == "code" else "someone has to judge the result")
    return {"check": check, "check_from": "adaptation" if given else "checks", "model": box["model"], "effort": effort,
            "backup": box["backup"], "template": "none", "skills": [], "reason": text}


def pick(how: Optional[dict], check_fails: int, table: Optional[dict] = None, fix: bool = False) -> Optional[dict]:
    """The provider, model and effort for the next run: the backup after `backup_after_fails` failed check runs. D632: a fix (a
    workflow that repairs earlier work, or a retry after failed checks) never runs on a model in `never_fix_on`: its backup does."""
    if not how or not how.get("model"):
        return None
    t = table or load()
    model = how["model"]
    if (check_fails or 0) >= int(t.get("backup_after_fails", 2)) and how.get("backup"):
        model = how["backup"]
    if fix and model in (t.get("never_fix_on") or ()) and how.get("backup"):
        model = how["backup"]
    return {"provider": t.get("provider", "claude"), "model": model, "effort": how.get("effort")}
