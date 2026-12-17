"""D715 (P216, R-68, R-69): a page that ships other files (its code, tests, guide) is judged with them. Lantern Drift run b3dd: the fact
"node tests/run.js" was in HANDOFF.md, but the facts check and the exact-facts condition read only index.html and said it was missing; and
Audit was sent index.html alone with no read tools, so 16 of 26 items were BLOCKED_BY_EVIDENCE."""
import os

from test_engine_patches import fresh_j2  # noqa: F401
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


def test_audit_of_a_page_with_other_files_gets_read_tools(tmp_path, monkeypatch):
    with fresh_j2(tmp_path / "e", J2_TOOLS="1") as e:
        monkeypatch.setattr(e.llm, "tools_on", lambda: True)
        run = e.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-113924-b3dd")
        run.folder, run.doc = False, False
        run.out = {"folder": "out", "entry_file": "index.html", "output": "browser_game"}
        assert run._page_files() == [] and run._audit_tools() is None      # no folder yet: nothing beside the page
        d = _site(tmp_path / "runs" / "j2-20261216-113924-b3dd")
        assert sorted(run._page_files()) == ["HANDOFF.md", "game.js", os.path.join("tests", "run.js")]
        tools = run._audit_tools()
        assert tools["tools"] == ["Read", "Glob", "Grep"] and tools["cwd"] == str(d)
