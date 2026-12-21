"""SUT-76 (D630, P153): a workflow that builds from the real run's output ("after_real_run": true) waits for the real run instead of
holding it up. Made-up run and program: no network, no model, no real run's files."""
import json
from pathlib import Path

from test_engine_patches import FT, fresh_j2, inbox_run, j2ft, sort_proposals  # noqa: F401
from test_engine_patches import make_run, mock_mode, sort_run  # noqa: F401
from test_run_blockers import FILE, TEST, audit_passes, checked_run, chk, folder_run  # noqa: F401

PROFILE = "PROFILE.md describes the real data the real run read."


def _profile_row(real, **over):
    """A document built from the real run's output: it needs the real data, and says it is built after the real run."""
    p = {**sort_proposals(real)[0], "name": "Write PROFILE.md", "outputs": ["PROFILE.md"], "covers": [3], "dependencies": ["W-2"],
         "needs_real_data": True, "after_real_run": True, "real_run": None, "estimated_resources": {"money": 10}}
    p["atoms"] = [{**p["atoms"][0], "goal": "write PROFILE.md",
                   "expected_output": [{"text": "PROFILE.md exists", "kind": "file", "target": "PROFILE.md"}],
                   "verification": [{"text": "PROFILE.md exists", "type": "file-exists", "target": "PROFILE.md", "expect": True}]}]
    return {**p, **over}


def _with_profile(run):
    run.goal["done_when"].append(PROFILE)
    run.goal["charter_items"].append(PROFILE)
    run.goal["item_checks"][PROFILE] = chk("file-exists", "PROFILE.md", True)
    return run


def test_d630_the_validator_accepts_after_real_run_only_with_a_real_run_to_wait_for(folder_run):
    run = _with_profile(folder_run())      # W-1 only: no real run planned
    _, refused, _ = run._register([_profile_row(folder_run.real, dependencies=[])])
    assert refused and "no real run" in json.dumps(refused), "nothing to wait for"
    run = _with_profile(checked_run(folder_run))
    _, refused, _ = run._register([_profile_row(folder_run.real, real_run=folder_run.check(run)["real_run"])])
    assert refused and "real_run of its own" in json.dumps(refused)
    reg, refused, _ = run._register([_profile_row(folder_run.real)])
    assert not refused and reg[0]["after_real_run"] is True, "needs_real_data is no refusal: it reads the real run's output"


def test_d630_a_run_reaches_the_real_run_then_builds_what_needs_its_output_then_ends_done(folder_run, j2ft, monkeypatch):
    """Pulse_slack_14: W-20 (DESIGN.md from the real data profile) was held to the end, its item failed, and the real run waited for it."""
    run = _with_profile(checked_run(folder_run))
    run.cycle, run.agent_turns["coordination"] = 1, 1
    reg, refused, _ = run._register([_profile_row(folder_run.real)])
    assert not refused, refused
    wid = reg[0]["id"]
    handed = []
    monkeypatch.setattr(run, "_handoff", lambda to, **k: handed.append(to))
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, mock, **k: json.loads(mock()))
    run._turn_coordination({"kind": "schedule"})
    assert handed == ["audit"] and run._wf(wid)["status"] == "registered", "left out until the real run has run"
    monkeypatch.setattr(run, "_audit_doc", lambda site, crit: (
        {"say": "", "findings": [
            {"id": "F-1", "item": 1, "criterion": FILE, "verdict": "PASS", "severity": "low", "confidence": "high", "evidence": "e"},
            {"id": "F-2", "item": 2, "criterion": TEST, "verdict": "PASS", "severity": "low", "confidence": "high", "evidence": "e"},
            {"id": "F-3", "item": 3, "criterion": PROFILE, "verdict": "NEEDS_REVISION", "severity": "high", "confidence": "high",
             "evidence": "not built", "needs_real_data": True}],
         "rubric": [{"id": n, "verdict": "PASS", "evidence": "e"} for n, _ in run.out["rubric"]]},
        {"output": run.output, "conditions": [], "read": "r"}))
    run._turn_audit({})
    last = run.audits[-1]
    assert PROFILE in last["after_real_run"] and j2ft.workable(last) == [], j2ft.workable(last)
    handed.clear()
    run._identity_audit({})
    assert run._ran_real_run("W-2"), "the real run ran: nothing it waited for was waiting for it"
    assert handed == ["coordination"] and run._wf(wid)["after_real_run_sent"] is True
    assert "builds from their output now" in json.dumps(run.chat[-3:])
    handed.clear()
    run._turn_coordination({"kind": "schedule"})
    assert handed == ["priority"], "it is scheduled now"
    brief, _, _ = run._build_start(run._wf(wid))
    assert [x["workflow"] for x in brief["real_runs"]] == ["W-2"], "its builder is given the real run's receipt"
    (Path(run._out_dir()) / "PROFILE.md").write_text("# Profile\n")
    run._wf(wid).update(status="done", item_status={PROFILE: {"status": "built", "reason": ""}})      # what its build records
    audit_passes(run, monkeypatch)
    assert not run.audits[-1].get("after_real_run")
    run._identity_audit({})
    assert run.outcome.startswith("Done") and "open items" not in run.outcome, run.outcome
