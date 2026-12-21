import json
from pathlib import Path
from sutra_app.engine import file_shape as fs

FIX = Path(__file__).parent / "fixtures" / "wf_template"
W1 = (FIX / "research_w1.md").read_text(encoding="utf-8")
T1 = json.loads((FIX / "template_w1.json").read_text(encoding="utf-8"))
FETCHED = {fs.norm_url(u) for u in fs.urls_in(W1)}      # the run fetched every source it cites

def results(text, fetched=FETCHED):
    return [fs.check(r, "markdown", text, fetched) for r in T1["files"][0]["rules"]]

def test_w1_passes_every_rule_of_its_template():
    assert [r["pass"] for r in results(W1)] == [True] * 10

def test_a_todo_file_fails_nine_of_ten():
    rs = results("TODO\n")
    assert sum(r["pass"] is False for r in rs) == 9 and rs[7]["pass"] is True      # contains_none passes

def test_a_missing_file_fails_every_rule():
    assert all(r["pass"] is False and "not found" in r["evidence"] for r in results(None))

def test_urls_not_fetched_fail_and_unknown_fetches_could_not_run():
    rule = T1["files"][0]["rules"][4]
    assert fs.check(rule, "markdown", W1, set())["pass"] is False
    assert fs.check(rule, "markdown", W1, None)["pass"] is None
    assert fs.check({**rule, "opened_this_run": False, "domains": ["example.com"]}, "markdown", W1, None)["pass"] is False

def test_a_url_in_code_is_a_name_not_a_page():
    # D780: an OAuth scope or endpoint written in code need not be opened; the same URL in prose must be.
    rule = {"rule": "urls", "opened_this_run": True}
    seen = {"https://developers.google.com/gmail/api"}
    text = ("Source: https://developers.google.com/gmail/api\n\nScope `https://www.googleapis.com/auth/gmail.readonly`.\n\n"
            "```\nGET https://slack.com/api/users.lookupByEmail\n```\n")
    assert fs.check(rule, "markdown", text, seen)["pass"] is True
    bare = fs.check(rule, "markdown", text + "\nAlso https://www.googleapis.com/auth/gmail.readonly\n", seen)
    assert bare["pass"] is False and "goes in `code`" in bare["evidence"]
    # one stray backtick never hides the rest of the text
    stray = fs.check(rule, "markdown", "a ` b https://x.example/p\nnext line `\n", set())
    assert stray["pass"] is False

def test_heading_patterns():
    assert fs.heading_matches("R-1: *", "R-1: How Gmail, Slack and Windows Task Scheduler support Pulse")
    assert fs.heading_matches("Findings", "Findings (8)") and not fs.heading_matches("Findings", "Old findings")
    assert fs.heading_matches("Sources*", "**Sources** opened")

def test_maximums_count():
    t = "## A\nx\ny\nz\n"
    assert fs.check({"rule": "heading", "text": "A", "level": 2, "max_lines": 2}, "markdown", t)["pass"] is False
    assert fs.check({"rule": "list", "min_items": 2, "max_items": 3}, "markdown", "- a\n- b\n1. c\n")["pass"] is True

def test_table_and_values_cover():
    t = "| # | Owner | Page |\n|---|---|---|\n| 1 | Google | x |\n| 2 | Slack | y |\n"
    assert fs.check({"rule": "table", "columns": ["owner", "PAGE"], "min_rows": 2}, "markdown", t)["pass"] is True
    r = fs.check({"rule": "values_cover", "column": "Owner", "values": ["Google", "Microsoft"]}, "markdown", t)
    assert r["pass"] is False and "Microsoft" in r["evidence"]

def test_block_starts_with_raw_text():
    assert fs.check({"rule": "block", "starts": "**Question.**"}, "markdown", "**Question.** Why?\n")["pass"] is True
    assert fs.check({"rule": "block", "starts": "**Question.**"}, "markdown", "Question. Why?\n")["pass"] is False

def test_contains_rules_and_min_words():
    assert fs.check({"rule": "contains_all", "values": ["jwt"]}, "text", "the JWT claim")["pass"] is True     # case ignored
    assert fs.check({"rule": "contains_none", "values": ["xoxb-"]}, "text", "token xoxb-123")["pass"] is False  # exact
    assert fs.check({"rule": "min_words", "min": 3}, "text", "two words")["pass"] is False

def test_json_fields():
    rule = {"rule": "fields", "fields": [{"name": "id", "type": "string", "required": True, "nullable": False},
                                         {"name": "mode", "type": "string", "required": True, "enum": ["a", "b"]},
                                         {"name": "n", "type": "integer", "required": False}]}
    assert fs.check(rule, "json", '{"id": "x", "mode": "a"}')["pass"] is True
    bad = fs.check(rule, "json", '{"id": null, "mode": "c"}')
    assert bad["pass"] is False and "id" in bad["evidence"] and "mode" in bad["evidence"]
    assert fs.check(rule, "json", "not json")["pass"] is False

def test_python_defines_and_imports_none():
    src = "import os\nfrom requests import get\nclass A: pass\ndef run(): pass\n"
    assert fs.check({"rule": "defines", "names": ["A", "run"]}, "python", src)["pass"] is True
    r = fs.check({"rule": "imports_none", "modules": ["requests", "subprocess"]}, "python", src)
    assert r["pass"] is False and "requests" in r["evidence"]

def test_defines_counts_top_level_assignments():
    # D780: a module constant is a defined name, in every assignment form; nested and attribute bindings are not.
    src = ("TAGS = [\n    'a',\n    'b',\n]\nCAP: int = 10\nA, (B, *C) = 1, (2, 3)\nx = object()\nx.attr = 1\n"
           "def f():\n    LOCAL = 1\n")
    assert fs.check({"rule": "defines", "names": ["TAGS", "CAP", "A", "B", "C", "f"]}, "python", src)["pass"] is True
    for name in ("LOCAL", "attr"):
        r = fs.check({"rule": "defines", "names": [name]}, "python", src)
        assert r["pass"] is False and r["evidence"] == "not defined: " + name

def test_bad_files_fail_with_evidence(tmp_path):
    (tmp_path / "a.py").write_text("def (:\n", encoding="utf-8")
    (tmp_path / "b.md").write_bytes(b"\xff\xfe junk")
    (tmp_path / "c.md").write_text("x" * (fs.MAX_BYTES + 1), encoding="utf-8")
    c = {"type": "file-shape", "format": "python", "rule": {"rule": "defines", "names": ["f"]}}
    assert fs.run({**c, "target": "a.py"}, str(tmp_path))["pass"] is False
    md = {"type": "file-shape", "format": "markdown", "rule": {"rule": "min_words", "min": 1}}
    b = fs.run({**md, "target": "b.md"}, str(tmp_path))      # not UTF-8: a failed check, no raise
    assert b["pass"] is False and "UTF-8" in b["evidence"]
    big = fs.run({**md, "target": "c.md"}, str(tmp_path))
    assert big["pass"] is False and "2000000" in big["evidence"]

def test_run_refuses_a_path_outside_the_root(tmp_path):
    (tmp_path.parent / "out.md").write_text("words here", encoding="utf-8")
    c = {"type": "file-shape", "format": "text", "rule": {"rule": "min_words", "min": 1}}
    for bad in ("../out.md", str(tmp_path.parent / "out.md")):
        r = fs.run({**c, "target": bad}, str(tmp_path))
        assert r["pass"] is False and "outside" in r["evidence"]


def test_min_words_maximum_key_is_max_words():
    assert fs.check({"rule": "min_words", "min": 1, "max_words": 2}, "text", "one two three")["pass"] is False
    assert fs.check({"rule": "min_words", "min": 1, "max_words": 3}, "text", "one two three")["pass"] is True


# ---- final review fixes: a malformed rule could not run (I4), URL ends (M2), JSON fields by hand (M4), the deferred tests
def test_i4_a_malformed_rule_could_not_run_and_never_fails():
    r = fs.check({"rule": "fields", "fields": [{"name": "id", "type": "uuid"}]}, "json", '{"id": "x"}')
    assert r["pass"] is None and r["evidence"].startswith("rule fields could not run: ")
    r = fs.check({"rule": "heading", "level": 2}, "markdown", "## A\n")             # no text
    assert r["pass"] is None and r["evidence"].startswith("rule heading could not run: ")
    r = fs.run({"type": "file-shape", "target": "a.md", "format": "text"}, ".")      # no rule at all: no KeyError
    assert r["pass"] is False


def test_an_unknown_rule_fails_with_evidence():
    r = fs.check({"rule": "yaml_keys"}, "text", "x")
    assert r["pass"] is False and r["evidence"] == "unknown rule yaml_keys"


def test_a_within_that_no_heading_matches_fails():
    r = fs.check({"rule": "min_words", "min": 1, "within": "Findings"}, "markdown", "## Other\nwords here\n")
    assert r["pass"] is False and r["evidence"] == "no heading matching 'Findings'"


def test_a_rule_of_another_format_fails():
    r = fs.check({"rule": "defines", "names": ["f"]}, "markdown", "def f(): pass\n")
    assert r["pass"] is False and r["evidence"] == "rule defines does not apply to format markdown"


def test_parse_errors_name_what_did_not_parse():
    r = fs.check({"rule": "defines", "names": ["f"]}, "python", "def (:\n")
    assert r["pass"] is False and r["evidence"].startswith("python does not parse: ")
    r = fs.check({"rule": "fields", "fields": [{"name": "id"}]}, "json", "{not json")
    assert r["pass"] is False and r["evidence"].startswith("not valid JSON: ")


def test_m2_a_url_ends_at_a_cell_a_bracket_or_a_quote_and_loses_emphasis():
    assert fs.urls_in("**https://docs.slack.dev/a**") == ["https://docs.slack.dev/a"]
    assert fs.urls_in("| https://docs.slack.dev/a|x |") == ["https://docs.slack.dev/a"]
    assert fs.urls_in("[x](https://docs.slack.dev/a] 'https://b.dev/c' \"https://c.dev/d\" _https://d.dev/e_") == \
        ["https://docs.slack.dev/a", "https://b.dev/c", "https://c.dev/d", "https://d.dev/e"]


def test_m4_json_fields_any_name_and_strict_types():
    rule = {"rule": "fields", "fields": [{"name": "_id", "type": "string", "required": True},
                                         {"name": "model_config", "type": "object", "required": True},
                                         {"name": "schema", "type": "integer"}, {"name": "n", "type": "number"},
                                         {"name": "on", "type": "boolean", "nullable": True}]}
    assert fs.check(rule, "json", '{"_id": "x", "model_config": {}, "schema": 1, "n": 1.5, "on": null}')["pass"] is True
    r = fs.check(rule, "json", '{"model_config": {}}')
    assert r["pass"] is False and "_id: field required" in r["evidence"]
    r = fs.check(rule, "json", '{"_id": "x", "model_config": [], "schema": true, "n": "1", "on": 1}')
    assert r["pass"] is False and all(k in r["evidence"] for k in ("model_config", "schema", "n:", "on:")) and r["actual"] == 4
    r = fs.check({"rule": "fields", "fields": [{"name": "k", "enum": [1, 2]}]}, "json", '{"k": true}')
    assert r["pass"] is False and "k:" in r["evidence"]


# ---- the format binary (D771) -------------------------------------------------------------------------------------------------------------

def test_a_file_that_is_no_text_is_checked_by_how_it_starts_and_its_size(tmp_path):
    from sutra_app.engine import file_shape, wf_template
    (tmp_path / "a.woff2").write_bytes(b"wOF2" + b"\xff\xfe" * 60)

    def go(**rule):
        rule = {"from": "goal", **rule}
        assert wf_template.rule_faults(rule, "binary") == []
        return file_shape.run({"target": "a.woff2", "format": "binary", "rule": rule}, str(tmp_path))["pass"]
    assert go(rule="signature", text="wOF2") is True and go(rule="signature", hex="774f4632") is True and go(rule="signature", hex="89504e47") is False
    assert go(rule="min_bytes", min=100) is True and go(rule="min_bytes", min=1000) is False
    as_text = file_shape.run({"target": "a.woff2", "format": "text", "rule": {"rule": "contains_all", "values": ["wOF2"]}}, str(tmp_path))
    assert as_text["pass"] is False and "format binary" in as_text["evidence"], "the failure says which format it needs"


def test_a_binary_rule_that_could_never_run_is_a_fault():
    from sutra_app.engine import wf_template
    bad = [{"rule": "contains_all", "values": ["x"]}, {"rule": "signature"}, {"rule": "signature", "text": "a", "hex": "61"}, {"rule": "signature", "hex": "xyz"},
           {"rule": "signature", "text": "\u00e9"}, {"rule": "min_bytes"}]
    assert all(wf_template.rule_faults({"from": "goal", **r}, "binary") for r in bad)
    assert wf_template.rule_faults({"rule": "signature", "text": "x", "from": "goal"}, "text"), "only for the format binary"
    assert "wOF2" in wf_template.describe({"rule": "signature", "text": "wOF2"}) and "100" in wf_template.describe({"rule": "min_bytes", "min": 100})
