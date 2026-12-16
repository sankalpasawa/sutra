"""D687 (P199, R-49): run j2-20261215-052902-f788's real run waited on items 1-7 and 11 that Audit held as NEEDS_REVISION
until the real run's receipt existed, while their own tests passed: it never started, and each audit ended in a "stuck"
question. A real run now waits only on an item check code itself ran and saw fail. D688 (P200, R-48): a folder condition
with nothing to check (the charter lists no files, names no test) is met, so it never stops a run as stuck."""
from sutra_app.engine import j2

ITEM = "Pulse reads every channel the token can access"


def run_with(row):
    r = j2.J2Run.__new__(j2.J2Run)
    r.goal = {"done_when": [ITEM], "item_checks": {ITEM: {"type": "test-passed", "target": "tests/test_read.py"}}}
    r.audits = [{"results": [{"criterion": ITEM, **row}]}]
    return r, {"real_run": {"checks": [1]}}


def test_audits_hold_on_a_real_data_item_does_not_stop_its_real_run():
    r, w = run_with({"verdict": "NEEDS_REVISION", "pass": False})
    assert not r._own_checks_failing(w)


def test_a_check_code_ran_and_saw_fail_still_holds_the_real_run():
    r, w = run_with({"verdict": "BLOCKED_BY_EVIDENCE", "pass": False, "code_check_failed": True})
    assert r._own_checks_failing(w)


def test_a_folder_condition_with_nothing_to_check_is_met(monkeypatch, tmp_path):
    r = j2.J2Run.__new__(j2.J2Run)
    r.goal, r.out = {"done_when": [ITEM]}, {"conditions": "x", "test_runner": ["python3"]}
    monkeypatch.setattr(r, "_out_dir", lambda: str(tmp_path), raising=False)
    monkeypatch.setattr(j2, "load_conditions", lambda *a: [{"id": "C1", "charter_field": "files"}, {"id": "C2", "charter_field": "test"}])
    monkeypatch.setattr(j2, "sandbox_rerun", lambda *a: (_ for _ in ()).throw(AssertionError("no test to rerun")))
    met, why = r._folder_condition({"id": "C1", "check": "charter-files-present"})
    assert met is True and "nothing to check" in why
    met, why = r._folder_condition({"id": "C2", "check": "test-passed"})
    assert met is True and "no test to rerun" in why
