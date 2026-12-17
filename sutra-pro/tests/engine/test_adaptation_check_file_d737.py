"""D737 (P234), R-88: run comet-herderr (j2-20261217-052246-c61b) had Adaptation give "function drawPen" a count in game.js
("file": "game.js"); code kept only type, target and expect, so seven counts looked in index.html, the game (in game.js, as asked)
was blocked on all seven and the run stopped on a safety limit. Adaptation's checks now keep file and markup, as Identity's do."""
from test_engine_patches import fresh_j2


def test_adaptations_count_keeps_the_file_it_counts_in(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261217-060000-7f3a")
        run.output, run.out = "website", j2.j2_types.load("website")
        pen, title = "A glowing pen is drawn at the centre of the canvas.", "The title screen shows the game's name."
        run.goal = {"statement": "x", "done_when": [pen, title], "item_checks": {}}
        run.call = lambda *a, **k: {"say": "ok", "item_checks": [
            {"item": 1, "type": "grep-count", "target": "function drawPen", "expect": 1, "file": "game.js"},
            {"item": 2, "type": "grep-count", "target": "Comet Herder", "expect": 1, "markup": True}]}
        assert run._adaptation_checks() is True
        assert run.goal["item_checks"][pen]["file"] == "game.js"
        assert run.goal["item_checks"][title]["markup"] is True
