"""D739 (P236), R-90: run lantern-keeper (j2-20261217-064911-f57e) checked "the arrow keys turn the beam" with "expect-changed canvas".
A canvas has no text, so the reading was empty before and after: the check could never pass, blocked an item Audit passed with
evidence, and twice ended the run on a safety limit. A step that read nothing now cannot block: Audit's pass stands with a warning."""
from test_engine_patches import fresh_j2

STEPS = ["click #start-btn", "press ArrowLeft", "wait 1", "expect-changed canvas"]


def test_expect_changed_on_no_text_read_nothing_but_a_real_no_change_still_fails(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        judge = j2.j2_check.judge_steps
        empty = judge(STEPS, [{}, {}, {"v": ""}, {}, {"v": ""}])
        assert empty["pass"] is None and empty["actual"]["unreadable"] and "read nothing" in empty["evidence"]
        assert judge(STEPS, [{}, {}, {"v": "0"}, {}, {"v": "0"}])["pass"] is False      # text that did not change still fails
        assert judge(STEPS, [{}, {}, {"v": "0"}, {}, {"v": "15"}])["pass"] is True


def test_a_check_that_read_nothing_cannot_block_an_item_audit_passed(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261217-060000-7f3a")
        run.output, run.out = "website", j2.j2_types.load("website")
        crit = "The Left and Right arrow keys turn the lighthouse beam"
        run.goal = {"statement": "x", "done_when": [crit], "item_checks": {crit: {"type": "behavior-steps", "target": STEPS, "expect": None}}}
        reading = {"v": ""}
        run._run_item_check = lambda *a: j2.j2_check.judge_steps(STEPS, [{}, {}, reading, {}, reading])
        rows = [{"criterion": crit, "pass": True, "id": "F-5", "item": 5, "verdict": "PASS", "note": "the beam turns"}]
        run._item_check_gate(rows, "<html></html>", {})
        assert rows[0]["verdict"] == "PASS_WITH_WARNING" and rows[0]["pass"] is True
        reading["v"] = "0"      # a reading that did not change: blocked, as before
        rows = [{"criterion": crit, "pass": True, "id": "F-5", "item": 5, "verdict": "PASS", "note": "the beam turns"}]
        run._item_check_gate(rows, "<html></html>", {})
        assert rows[0]["verdict"] == "BLOCKED_BY_EVIDENCE"
