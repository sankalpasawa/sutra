"""D802 (P285, R-138): three faults from beta run pulse-slack-30. Made-up runs, no network, no model."""
import os

from test_engine_patches import j2ft  # noqa: F401

CRIT = ["Item one.", "Item two.", "Item three.", "Item four."]


def made(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-000000-0002")
    os.makedirs(run.dir, exist_ok=True)
    run.goal = {"statement": "x", "done_when": list(CRIT)}
    run.conflicts = []
    run.audits = [{"version": 3, "cycle": 1, "rubric": [], "extra_issues": [], "all_pass": False,
                   "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": i == 1, "verdict": "PASS" if i == 1 else "BLOCKED",
                                "note": ""} for i, c in enumerate(CRIT, 1)]}]
    return run


def test_a_dispute_naming_several_findings_is_one_dispute_about_all_of_them(j2ft, tmp_path, monkeypatch):
    run = made(j2ft, tmp_path)
    ok, sid = run._can_dispute("audit", "F-2, F-3 and F-4")
    assert (ok, sid) == (True, "F-2") and run.__dict__["dispute_also"] == ["F-3", "F-4"]
    assert run._can_dispute("audit", "F-1, F-9")[0] is False      # F-1 passes, F-9 does not exist
    assert run._can_dispute("audit", "F-3") == (True, "F-3") and run.__dict__["dispute_also"] == []
    c = run._open_conflict("finding", ["adaptation", "audit"], "F-2", "finding F-2")
    c["also"] = ["F-3", "F-4"]
    assert run._can_dispute("audit", "F-4") == (False, f"F-4 was already disputed in {c['id']}")
    went = []
    monkeypatch.setattr(run, "_handoff", lambda to, **kw: went.append(to))
    monkeypatch.setattr(run, "_save_audits", lambda: None)
    run._apply(c, "adaptation")
    rows = {r["id"]: r for r in run.audits[-1]["results"]}
    assert all(rows[i]["verdict"] == "WITHDRAWN" and rows[i]["pass"] for i in ("F-2", "F-3", "F-4"))
    assert went == ["identity"] and "F-2, F-3, F-4" in c["outcome"]


def test_identity_done_on_a_failing_audit_asks_audit_to_recheck_once(j2ft, tmp_path, monkeypatch):
    run = made(j2ft, tmp_path)
    went = []
    monkeypatch.setattr(run, "_handoff", lambda to, **kw: went.append(to))
    monkeypatch.setattr(run, "_real_run_next", lambda r: False)
    monkeypatch.setattr(run, "call", lambda fn, *a, **kw: {"to_requester": "Finished.", "to_agents": "", "done": True, "next": "Requester"})
    run._identity_audit({})
    assert went == ["audit"] and not any("Finished." in str(m.get("text")) for m in run.chat)
    run.audits.append({**run.audits[-1]})      # Audit re-checked; it still fails: no second re-check
    run._identity_audit({})
    assert went.count("audit") == 1


def test_a_pass_on_the_same_version_ends_a_builders_not_built(j2ft, tmp_path):
    run = made(j2ft, tmp_path)
    run.audits[-1]["results"][1]["pass"] = True
    run.workflows = [{"id": "W-5", "status": "done", "version": 3, "covers_text": list(CRIT)}]
    run.workflows[0]["item_status"] = {CRIT[1]: {"status": "not_built", "reason": "waits for the receipt"}}
    assert run._item_states()[CRIT[1]]["status"] == "built"
    run.workflows[0]["version"] = 4      # the builder left a newer version than Audit read: its word stands
    assert run._item_states()[CRIT[1]]["status"] == "not_built"
