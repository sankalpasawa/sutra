"""D726 (P223), amended by D727 (P224): a grep-count reads no file type. The check says, by markup: true, that it counts only in the
page's own markup (its scripts' and styles' text left out); otherwise the whole file is counted, whatever its type. P221 (D722) named
a list of types, and P223 a page's extensions; both were code deciding what a file is."""
from sutra_app.engine import j2


def test_a_file_of_any_type_is_counted_whole(tmp_path):
    (tmp_path / "game.ts").write_text("<script>const MAX_LEVEL = 10;</script> MAX_LEVEL")
    (tmp_path / "rules.yaml").write_text("max_level: 10\n")
    r = j2.run_check({"type": "grep-count", "target": "MAX_LEVEL", "file": "game.ts", "expect": 2}, str(tmp_path), "")
    assert r["pass"] is True and "in the markup" not in r["evidence"], r
    assert j2.run_check({"type": "grep-count", "target": "max_level", "file": "rules.yaml", "expect": 1}, str(tmp_path), "")["pass"]


def test_the_check_says_when_to_count_in_the_markup_only(tmp_path):
    (tmp_path / "about.htm").write_text('<p id="intro">hi</p><script>document.getElementById("intro")</script>')
    r = j2.run_check({"type": "grep-count", "target": "#intro", "file": "about.htm", "expect": 1, "markup": True}, str(tmp_path), "")
    assert r["pass"] is True and "in the markup" in r["evidence"], r
    r = j2.run_check({"type": "grep-count", "target": "intro", "file": "about.htm", "expect": 2}, str(tmp_path), "")
    assert r["pass"] is True, r      # no markup field: the whole file, a page too
    assert "markup (optional): true to count only in an HTML file's own markup" in j2.TARGET_NEEDS["grep-count"]
