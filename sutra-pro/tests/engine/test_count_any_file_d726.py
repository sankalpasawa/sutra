"""D726 (P223): a grep-count in a named file counts only a page's markup (.html, .htm); any other file is counted whole, whatever its
type. P221 (D722) named a list of types, so a .ts or .yaml file was counted as markup and its code could be missed."""
from sutra_app.engine import j2


def test_a_file_of_any_type_but_a_page_is_counted_whole(tmp_path):
    (tmp_path / "game.ts").write_text("<script>const MAX_LEVEL = 10;</script> MAX_LEVEL")
    (tmp_path / "rules.yaml").write_text("max_level: 10\n")
    r = j2.run_check({"type": "grep-count", "target": "MAX_LEVEL", "file": "game.ts", "expect": 2}, str(tmp_path), "")
    assert r["pass"] is True and "in the markup" not in r["evidence"], r
    assert j2.run_check({"type": "grep-count", "target": "max_level", "file": "rules.yaml", "expect": 1}, str(tmp_path), "")["pass"]


def test_a_page_still_counts_its_markup_only(tmp_path):
    (tmp_path / "about.htm").write_text('<p id="intro">hi</p><script>document.getElementById("intro")</script>')
    r = j2.run_check({"type": "grep-count", "target": "#intro", "file": "about.htm", "expect": 1}, str(tmp_path), "")
    assert r["pass"] is True and "in the markup" in r["evidence"], r
