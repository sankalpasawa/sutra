"""Batch 7: Pulse_slack_4's bugs (run j2-20261204-055653-1e44). Made-up runs and made-up programs: no network, no model, no
real run's files."""
import json
import os

import pytest

from test_engine_patches import FT, fresh_j2, inbox_run, j2ft  # noqa: F401
from test_engine_patches import digest_row, make_run, mock_mode, no_dry_run, planned, sort_run  # noqa: F401
from test_run_blockers import FILE, TEST, checked_run, folder_run  # noqa: F401

PLIST = ('<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>com.example.pulse</string>'
         '<key>ProgramArguments</key><array><string>python3</string><string>pulse.py</string><string>run</string>{args}</array>'
         '<key>StartCalendarInterval</key><dict><key>Hour</key><integer>8</integer></dict></dict></plist>\n')


def _write(root, rel, text):
    p = os.path.join(root, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as f:
        f.write(text)


# ---- D559 (amends P69's text): a built schedule that sends is asked as a recurring send
def test_d559_a_built_schedule_that_sends_is_asked_as_a_recurring_send(j2ft, inbox_run, tmp_path):
    run, out = inbox_run, inbox_run._out_dir()
    _write(out, "scheduler/com.example.pulse.plist", PLIST.format(args="<string>--send</string>"))
    _write(out, "scheduler/install.py", "print('copies the plist into LaunchAgents')\n")      # no send mark of its own
    assert j2ft.scheduled_sends([out]) == ["scheduler/com.example.pulse.plist"]
    rr = {"command": ["python3", "scheduler/install.py"], "folder": str(tmp_path), "reads": [], "checks": [3]}
    assert j2ft.real_run_send_problems(rr, [out]), "the validator asks for sends: true: the schedule it installs sends"
    w = {"id": "W-12", "status": "done", "real_run": {**rr, "sends": True}}
    run.workflows = [w]
    with open(os.path.join(run.dir, "receipts.jsonl"), "a") as f:
        f.write(json.dumps({"type": "real_data_dry_run", "workflow": "W-12", "build": run._build(), "passed": True,
                            "preview": [{"via": "slack", "to": "#people-ops", "count": 1}]}) + "\n")
    assert run._send_held(w, {}) is True
    asked, q = run.chat[-1]["text"], run.paused["questions"][0]
    assert run.paused["kind"] == "send_approval"
    assert "scheduler/com.example.pulse.plist" in asked and "each time it runs" in asked and "without asking you again" in asked
    assert "from now on" in q["question"] and q["options"][0] == "Yes, send now and on that schedule"
    # a schedule that only dry-runs, or that does not send, is not a recurring send; --sender is not --send
    for args in ("<string>--send</string><string>--dry-run</string>", "<string>--sender</string>", ""):
        _write(out, "scheduler/com.example.pulse.plist", PLIST.format(args=args))
        assert j2ft.scheduled_sends([out]) == [], args


# ---- D560 (P91): an item that can only be shown on the real run's data waits for the real run, which can then start
def _audit(run, monkeypatch, verdict, real_data):
    """Audit's own turn: FILE filed `verdict` with needs_real_data `real_data`, TEST passed."""
    monkeypatch.setattr(run, "_audit_doc", lambda site, crit: (
        {"say": "", "findings": [
            {"id": "F-1", "item": 1, "criterion": FILE, "verdict": verdict, "severity": "high", "confidence": "high", "evidence": "e",
             "needs_real_data": real_data},
            {"id": "F-2", "item": 2, "criterion": TEST, "verdict": "PASS", "severity": "low", "confidence": "high", "evidence": "e"}],
         "rubric": [{"id": n, "verdict": "PASS", "evidence": "e"} for n, _ in run.out["rubric"]]},
        {"output": run.output, "conditions": [], "read": "r"}))
    run._turn_audit({})
    return run.audits[-1]


def test_d560_an_item_that_needs_real_data_waits_for_the_real_run_then_is_audited_again(folder_run, j2ft, monkeypatch):
    """Pulse_slack_4 (B-0015): HANDOFF's real example and the real taxonomy were BLOCKED_BY_EVIDENCE with needs_real_data, no real run
    checked them, and the real run waited for them: it never started. Here FILE plays that item and W-2's real run checks TEST."""
    run = checked_run(folder_run)
    run.cycle = 1
    run.goal["item_checks"][TEST] = {"type": "real-run", "target": None}
    last = _audit(run, monkeypatch, "BLOCKED_BY_EVIDENCE", True)
    assert FILE in last["after_real_run"] and j2ft.workable(last) == [], "it waits with the real run, which can start"
    last = _audit(run, monkeypatch, "NEEDS_REVISION", False)      # a fault still blocks
    assert FILE not in (last.get("after_real_run") or []) and FILE in json.dumps(j2ft.workable(last))
    last = _audit(run, monkeypatch, "BLOCKED_BY_EVIDENCE", False)      # P288 (D805): Audit could not check it, code's own check passes it
    assert FILE not in (last.get("after_real_run") or []) and FILE not in json.dumps(j2ft.workable(last))
    assert last["results"][0]["verdict"] == "PASS" and "code ran its check" in last["results"][0]["note"]
    last = _audit(run, monkeypatch, "NEEDS_REVISION", True)      # D630 (P153): needs_real_data waits under any verdict
    assert FILE in last["after_real_run"] and j2ft.workable(last) == []
    _audit(run, monkeypatch, "BLOCKED_BY_EVIDENCE", True)
    handed = []
    monkeypatch.setattr(run, "_handoff", lambda to, **k: handed.append(to))
    assert run._real_run_next({}) is True and run._ran_real_run("W-2")
    last = run.audits[-1]
    assert handed == ["audit"], "after the last real run the waiting item is audited again, on the real run's output"
    assert FILE not in (last.get("after_real_run") or []) and FILE in json.dumps(j2ft.workable(last))
    assert "audited again" in run.chat[-1]["text"]
    last = _audit(run, monkeypatch, "BLOCKED_BY_EVIDENCE", True)
    assert FILE in json.dumps(j2ft.workable(last)), "no real run is to come: it blocks as any item does"


# ---- D562 (P93): the judge, Adaptation and Coordination see the product's files (paths and sizes only)
def test_d562_the_judge_adaptation_and_coordination_see_the_products_files(j2ft, inbox_run, monkeypatch):
    """Pulse_slack_4 (B-0004): the judge rejected fixes on inputs for files already built in pulse_app/ (0.45, 0.46), and
    Coordination said it "checked the project folder" while no agent but the builders saw any file."""
    run, out = inbox_run, inbox_run._out_dir()
    _write(out, "pulse.py", "x" * 2048)
    _write(out, "tests/test_docs_match.py", "SECRET TEXT\n")
    for skip in (".venv/lib/a.py", "venv/pyvenv.cfg", "venv/lib/b.py", "node_modules/p/i.js", "__pycache__/x.pyc", ".cache/ms-playwright/chrome"):
        _write(out, skip, "big")
    assert j2ft.product_files(out) == (["pulse.py (2.0 KB)", "tests/test_docs_match.py (12 B)"], 0)
    assert j2ft.product_files(out, limit=1) == (["pulse.py (2.0 KB)"], 1)
    text = j2ft.product_files_text(out, limit=1)
    assert "already there, not made by a listed workflow" in text and "1 more not shown" in text and "SECRET" not in text
    for fn in ("adaptation", "coordination"):
        assert "- tests/test_docs_match.py (12 B)" in run.context(fn), fn
    assert "ALREADY IN THE PRODUCT FOLDER" not in run.context("identity")
    # the judge of a late proposal is given the list, and told how I1 reads it
    run.real = {"plan": {"workflows": [planned("Build pulse")]}, "checklist": []}
    run.workflows = [{"id": "W-1", "name": "Build pulse", "status": "done", "stage": "build"}]
    goals = []
    monkeypatch.setattr(j2ft.j2_change, "judged", lambda s, g, plan, c, m, names, change=None, previous=None: goals.append(g) or {
        n: {"score": 0.9, "weakest": None, "missing": []} for n in names})
    run._late_judge([digest_row(name="Fix the docs test", revises="W-1", dependencies=[])])
    task = j2ft.j2_realization.judge_task(goals[0], {"workflows": []}, {}, {})
    assert "- tests/test_docs_match.py (12 B)" in task and "I1" in task.split("ALREADY IN THE PRODUCT FOLDER")[1]
    assert "ALREADY IN THE PRODUCT FOLDER" not in j2ft.j2_realization.judge_task(run.goal, {"workflows": []}, {}, {})
    assert "product_files" not in run.goal, "the run's own charter is not changed"


# ---- D563 (P94): a dependency that failed never becomes done, so nothing waits for it
class _Asked(Exception):
    pass


def test_d563_a_workflow_that_depends_on_a_failed_one_is_not_held_forever(j2ft, inbox_run, monkeypatch):
    """Pulse_slack_4 (B-0019): W-34 fix_installer_paths depended on fix_scheduler_preview (W-30, failed), the workflow it repairs,
    and was held until the run stopped."""
    run = inbox_run
    wf = lambda i, name, status, deps=(): {"id": i, "name": name, "status": status, "dependencies": list(deps)}
    run.workflows = [wf("W-30", "fix_scheduler_preview", "failed"), wf("W-33", "fix_installer_paths", "superseded"),
                     wf("W-1", "build_pulse", "done"), wf("W-34", "fix_installer_paths", "held", ["build_pulse", "fix_scheduler_preview"]),
                     wf("W-35", "write_handoff", "registered", ["fix_installer_paths"])]
    rows = {r["id"]: r for r in run._schedule_rows(run.workflows[3:])}
    assert rows["W-34"]["waits_for"] == [] and rows["W-34"]["failed_dependencies"] == ["fix_scheduler_preview"]
    assert rows["W-35"]["waits_for"] == ["fix_installer_paths"] and "failed_dependencies" not in rows["W-35"], \
        "a name whose newer workflow is still to run is waited for; a row with no failed dependency is as before"
    run.workflows[0]["failure"] = ["parked", "two names disagree"]      # P52 (D468): left unbuilt on purpose, so what needs it is left too
    assert run._schedule_rows([run.workflows[3]])[0]["waits_for"] == ["fix_scheduler_preview"]
    del run.workflows[0]["failure"]
    tasks = []

    def asked(fn, fmt, task, mock, **k):
        tasks.append(task)
        raise _Asked
    monkeypatch.setattr(run, "call", asked)
    with pytest.raises(_Asked):
        run._turn_coordination({"kind": "schedule"})
    assert "failed_dependencies: failed workflows it named" in tasks[-1]
    run.workflows[0]["status"] = "done"
    with pytest.raises(_Asked):
        run._turn_coordination({"kind": "schedule"})
    assert "failed_dependencies" not in tasks[-1], "the header is as before when no row has one"
