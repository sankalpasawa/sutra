"""D800 (P283, R-136): harness fixes from the pulse-slack-30 run. Made-up runs, no network, no model."""
import json
import os
from pathlib import Path

from test_engine_patches import j2ft  # noqa: F401

ENGINE = Path(__file__).resolve().parents[2] / "sutra_app" / "engine"


def fresh(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-000000-0001")
    run.request = "Send me a digest of what is waiting on Testlify."
    os.makedirs(run.dir, exist_ok=True)
    return run


def test_a_fact_code_wrote_and_identity_copied_back_as_plain_text_is_not_refused(j2ft, tmp_path):
    run = fresh(j2ft, tmp_path)
    host = {"fact": "Schedulers on this computer: launchd, cron", "kind": "host"}
    run.goal = {"statement": "x", "done_when": ["one"], "facts": [host]}
    again = {"statement": "x", "done_when": ["one"], "facts": [host["fact"], "Made up by the model"]}
    assert run._fact_problems(again) == ["Made up by the model"]


def test_a_move_naming_the_only_latest_proposal_by_another_id_carries_that_proposal(j2ft, tmp_path):
    run = fresh(j2ft, tmp_path)
    row = {"id": "fix-slack-answers", "name": "Count later channel answers", "goal_gap": "item 3", "envelope": {"units": 1}}
    run.proposed_fields = {"fix-slack-answers": dict(row), "Count later channel answers": dict(row)}
    run.__dict__["last_proposed"] = [dict(row)]
    out = run._carry([{"id": "W-23", "envelope": {"units": 2}}])
    assert out[0]["name"] == "Count later channel answers" and out[0]["envelope"] == {"units": 2}
    run.__dict__["last_proposed"] = [dict(row), {**row, "id": "other", "name": "Other"}]      # two on the table: left as it is
    assert run._carry([{"id": "W-23", "envelope": {"units": 2}}]) == [{"id": "W-23", "envelope": {"units": 2}}]


def test_a_never_do_rule_is_no_longer_checked_as_file_text():
    conds = json.loads((ENGINE / "conditions" / "generic.json").read_text())["conditions"]
    assert [c["id"] for c in conds] == ["C1", "C2", "C3", "C5", "C6"]
    assert not any("never_do" in (c.get("charter_fields") or []) for c in conds)


def test_a_contains_none_failure_reads_as_a_requirement_and_what_was_found():
    from sutra_app.engine import file_shape, wf_template
    rule = {"rule": "contains_none", "values": ["hunter2"]}
    assert "must contain none of" in wf_template.describe(rule)
    _, ok, why = file_shape._r_contains_none(rule, "the password is hunter2")
    assert not ok and why == "found, but must be absent: hunter2"


def test_the_stop_question_leaves_out_what_a_later_audit_passed(j2ft, tmp_path):
    run = fresh(j2ft, tmp_path)
    run.goal = {"statement": "x", "done_when": ["Reads only", "Made-up test password", "No real secret"], "facts": []}
    run.audits = [{"cycle": 1, "version": 1, "all_pass": False, "results": [
        {"id": "F-1", "item": 1, "criterion": "Reads only", "pass": False, "verdict": "NEEDS_REVISION"},
        {"id": "F-2", "item": 2, "criterion": "Made-up test password", "pass": True, "verdict": "PASS"},
        {"id": "F-3", "item": 3, "criterion": "No real secret", "pass": True, "verdict": "PASS"}]}]
    run._identity_limit({"reason": "Out of budget", "left_out": ["Reads only", "Made-up test password", "No real secret"]})
    said = json.dumps(run.paused, ensure_ascii=False)
    assert "Reads only" in said and "Made-up test password" not in said and "No real secret" not in said
