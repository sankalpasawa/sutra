"""D733 (P230) and D734 (P231), hard-coding audit H3 rows 20, 25, 31 and H4 rows 19, 23, 24: website and document words that code wrote
for every output. The document note said "a markdown document, not a website"; a document run overwrote Identity's business_type and
named the product "Document"; "your site", "your shop" and "your store" marked a message as user-facing; the plan rule said "index.html
when it builds part of the site" for any page; every build over 60 KB got a "single-page" warning; and a non-page type's rubric was
called a "document rubric"."""
from test_engine_patches import fresh_j2


def test_no_website_or_document_words_written_by_code(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        assert "not a website" not in j2.DOC_NOTE and "{about}" in j2.DOC_NOTE
        assert not j2.USER_CONTENT.search("your shop is ready") and j2.USER_CONTENT.search("would you like more?")
        j2.j2_types.create("browser_game", "Browser game", None, form="page",
                           rules={"rubric": ["Controls answer at once"], "checks": ["N1", "N2"]})
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-130000-7f3a")
        run._apply_output("browser_game")
        rule = run._real_outputs_rule()
        assert "part of the Browser game" in rule and "part of the site" not in rule
        audit = {"version": 1, "output": "documents", "results": [], "rubric": [
            {"id": "Q-1", "verdict": "NEEDS_REVISION", "criterion": "It reads the inbox", "pass": False}]}
        assert j2.workable(audit) == ["rubric Q-1 (NEEDS_REVISION): It reads the inbox"]


def test_a_document_run_keeps_identitys_names(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        src = open(j2.__file__, encoding="utf-8").read()
        assert 'goal["business_type"] = self.output' not in src and 'or "Document")' not in src
        assert "single-page rule" not in src      # no fixed 60 KB warning
