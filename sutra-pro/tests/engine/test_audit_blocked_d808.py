"""D808 (P290, R-141): code's own check decides an item Audit could not check; the real-run message says whether any ran. No network, no model."""
from test_engine_host import j2  # noqa: F401  (fixture)
from test_engine_patches import MORNING, j2ft, make_run, morning_goal, passing_rows, site_run  # noqa: F401  (fixtures and helpers)


def blocked_rows():
    rows = passing_rows(MORNING)
    rows[0].update(verdict="BLOCKED_BY_EVIDENCE", pass_=None)
    rows[0]["pass"], rows[0]["note"] = False, "my sandbox has no pytest"
    rows[0].pop("pass_")
    return rows


def test_code_passes_an_item_audit_could_not_check_when_its_own_check_passes(site_run, monkeypatch):
    run = site_run
    morning_goal(run)
    ran = []
    monkeypatch.setattr(run, "_run_item_check", lambda c, chk, built, mech: ran.append(c) or {"pass": True, "evidence": "tests/test_x.py: 12 passed"})
    rows = blocked_rows()
    run._item_check_gate(rows, "", {})
    assert rows[0]["pass"] is True and rows[0]["verdict"] == "PASS" and "12 passed" in rows[0]["note"]
    assert MORNING[0] in ran


def test_a_failing_check_or_a_needs_revision_or_a_real_run_item_stays_as_audit_said(site_run, monkeypatch):
    run = site_run
    morning_goal(run)
    monkeypatch.setattr(run, "_run_item_check", lambda c, chk, built, mech: {"pass": False, "evidence": "1 failed"})
    rows = blocked_rows()
    run._item_check_gate(rows, "", {})
    assert rows[0]["pass"] is False and rows[0]["note"] == "my sandbox has no pytest"
    monkeypatch.setattr(run, "_run_item_check", lambda c, chk, built, mech: {"pass": True, "evidence": "ok"})
    rows = blocked_rows()
    rows[0]["verdict"] = "NEEDS_REVISION"      # Audit found it wrong: code's check never overrides that
    run._item_check_gate(rows, "", {})
    assert rows[0]["pass"] is False
    monkeypatch.setattr(run, "_real_run_items", lambda *a, **k: [MORNING[0]])      # a real run decides it
    rows = blocked_rows()
    run._item_check_gate(rows, "", {})
    assert rows[0]["pass"] is False


def test_the_message_says_no_real_run_ran_when_none_did(site_run, monkeypatch):
    run = site_run
    morning_goal(run)
    run.workflows = [{"id": "W-13", "status": "done", "real_run": {"command": ["python3", "x.py"], "checks": [1]}}]
    run.audits = [{"version": 1, "results": [], "after_real_run": [MORNING[1]]}]
    monkeypatch.setattr(run, "_real_run_items", lambda *a, **k: [])
    monkeypatch.setattr(run, "_real_run_row", lambda wid: {"ran": False, "evidence": "not run: the Requester did not approve reading real data"})
    monkeypatch.setattr(run, "_handoff", lambda *a, **k: None)
    assert run._real_data_recheck() is True
    said = [m["text"] for m in run.chat if m.get("who") == "system"][-1]
    assert said.startswith("No real run ran (not run: the Requester did not approve reading real data).") and said.endswith("without it.")
