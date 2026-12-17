"""D740 (P237), R-91: when Audit passes an item with evidence and code's check of it fails, the check may be wrong rather than the
work (runs c61b, f57e: a complete game ended on a safety limit both times). Audit gets one turn per item per run to give a check; it
replaces the old one only if code runs it on the unchanged build and it passes. Code's result decides, never Audit's word."""
from test_engine_patches import fresh_j2

PEN = "A glowing pen is drawn at the centre of the canvas."
OLD = {"type": "grep-count", "target": "function drawPen", "expect": 1}      # looks in index.html: the code is in game.js


def setup(j2, tmp_path, reply):
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261217-060000-7f3a")
    run.output, run.out = "website", j2.j2_types.load("website")
    run.goal = {"statement": "x", "done_when": [PEN], "item_checks": {PEN: dict(OLD)}}
    asked = []
    run.call = lambda fn, fmt, task, mock, **k: asked.append((fn, task)) or reply
    run._run_item_check = lambda c, k, b, m: ({"pass": True, "evidence": "found once in game.js"} if k.get("file") == "game.js"
                                              else {"pass": False, "evidence": "found 0 times in index.html"})
    return run, asked


def gate(run):
    rows = [{"criterion": PEN, "pass": True, "id": "F-7", "item": 1, "verdict": "PASS", "note": "drawPen in game.js line 499"}]
    run._item_check_gate(rows, "<html></html>", {})
    return rows[0]


def test_a_check_in_the_wrong_file_is_rewritten_and_the_item_passes_on_codes_run(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run, asked = setup(j2, tmp_path, {"say": "wrong file", "check": {**OLD, "file": "game.js"}})
        row = gate(run)
        assert row["pass"] is True and row["verdict"] == "PASS"
        assert run.goal["item_checks"][PEN]["file"] == "game.js" and len(asked) == 1 and asked[0][0] == "audit"
        assert "found 0 times in index.html" in asked[0][1]      # Audit is told code's own evidence


def test_a_replacement_that_fails_too_leaves_the_item_blocked_and_is_tried_once(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run, asked = setup(j2, tmp_path, {"say": "try this", "check": {**OLD, "target": "drawPen()"}})
        assert gate(run)["verdict"] == "BLOCKED_BY_EVIDENCE" and run.goal["item_checks"][PEN] == OLD
        assert gate(run)["verdict"] == "BLOCKED_BY_EVIDENCE" and len(asked) == 1      # once per item per run


def test_null_keeps_the_old_check_and_the_block(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run, _ = setup(j2, tmp_path, {"say": "the work is missing", "check": None})
        assert gate(run)["verdict"] == "BLOCKED_BY_EVIDENCE" and run.goal["item_checks"][PEN] == OLD
