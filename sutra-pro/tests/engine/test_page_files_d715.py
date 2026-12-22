"""D715 (P216, R-68, R-69): a page that ships other files (its code, tests, guide) is judged with them. Lantern Drift run b3dd: the fact
"node tests/run.js" was in HANDOFF.md, but the facts check and the exact-facts condition read only index.html and said it was missing; and
Audit was sent index.html alone with no read tools, so 16 of 26 items were BLOCKED_BY_EVIDENCE."""
from sutra_app.engine import j2


def _site(tmp_path):
    d = tmp_path / "out"
    (d / "tests").mkdir(parents=True)
    (d / "index.html").write_text("<html><body><h1>Lantern Drift</h1><script src='game.js'></script></body></html>")
    (d / "game.js").write_text("const CONFIG = {speed: 1};\nif (a < b) { start(); }\n")
    (d / "HANDOFF.md").write_text("# Handoff\n\nRun the tests with node tests/run.js from the game folder.\n")
    (d / "tests" / "run.js").write_text("console.log('ok')\n")
    (d / ".hidden").mkdir()
    (d / ".hidden" / "x.md").write_text("node tests/secret.js")
    return d


def test_side_text_reads_every_text_file_but_pages_and_dot_folders(tmp_path):
    text = j2.side_text(str(_site(tmp_path)))
    assert "node tests/run.js" in text and "const CONFIG" in text and "console.log" in text
    assert "<h1>" not in text and "secret.js" not in text


def test_a_facts_check_of_a_page_finds_a_fact_in_its_guide(tmp_path):
    d = _site(tmp_path)
    page = (d / "index.html").read_text()
    r = j2.run_check({"type": "facts-present", "target": ["node tests/run.js", "Lantern Drift"]}, str(d), page)
    assert r["pass"] is True, r
    r = j2.run_check({"type": "facts-present", "target": ["node tests/other.js"]}, str(d), page)
    assert r["pass"] is False


def test_the_exact_facts_condition_reads_the_other_files_too():
    goal = {"exact_facts": [{"fact": "node tests/run.js"}]}
    cond = {"id": "N9", "check": "facts-present-all"}
    assert j2.condition_met(cond, "Lantern Drift", goal, "", [])[0] is False
    assert j2.condition_met(cond, "Lantern Drift", goal, "", [], extra="Run node tests/run.js")[0] is True


# D795: test_audit_of_a_page_with_other_files_gets_read_tools retired: _page_files went (no output is a page; a folder's Audit gets read tools)
