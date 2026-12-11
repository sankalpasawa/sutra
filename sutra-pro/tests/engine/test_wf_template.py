import json
from pathlib import Path
from sutra_app.engine import wf_template as wt

T1 = json.loads((Path(__file__).parent / "fixtures" / "wf_template" / "template_w1.json").read_text(encoding="utf-8"))
W1 = {"name": "research-service-interfaces", "goal": "R-1 states how the services support Pulse",
      "done_test": "R-1 has the question, the sources and one line on what changes in the plan",
      "approach": "Read the official docs of Google, Slack and Microsoft", "delivers": [],
      "research": {"question": "q", "feeds": "f", "min_sources": 3, "output": "research.md#R-1"}}

def test_the_w1_template_is_clean():
    assert wt.lint(T1, W1) == []

def test_l1_shapes():
    for bad in ("text", [], {"schema": "x", "files": []}, {**T1, "files": [{"path": "a.md", "format": "yaml", "rules": []}]}):
        assert any("L1" in f for f in wt.lint(bad, W1)), bad
    no_from = {**T1, "files": [{**T1["files"][0], "rules": [{"rule": "min_words", "min": 1}]}]}
    assert any("from" in f for f in wt.lint(no_from, W1))
    unknown = {**T1, "files": [{**T1["files"][0], "rules": [{"rule": "defines", "names": ["x"], "from": "goal"}]}]}
    assert any("defines" in f and "markdown" in f for f in wt.lint(unknown, W1))

def test_l2_refuses_escaping_paths_and_needs_every_written_file():
    for p in ("../x.md", "/etc/x", "C:/x"):
        t = {**T1, "files": [{**T1["files"][0], "path": p}]}
        assert any("L2" in f for f in wt.lint(t, W1)), p
    assert any("L2" in f and "notes.md" in f for f in wt.lint(T1, {**W1, "writes": ["notes.md"]}))

def test_l3_an_existence_only_template_is_refused():
    t = {**T1, "files": [{"path": "research.md", "format": "markdown", "rules": []}]}
    assert any("L3" in f for f in wt.lint(t, W1))

def test_l4_every_field_is_named_or_unchecked():
    w = {**W1, "delivers": [33], "research": None}
    faults = wt.lint(T1, w, done_when=[""] * 32 + ["Pulse runs daily"])
    assert any("L4" in f and "delivers: 33" in f for f in faults)
    ok = {**T1, "unchecked": [{"from": "delivers: 33", "why": "a file cannot show it runs daily"}]}
    assert not any("L4" in f for f in wt.lint(ok, w, done_when=[""] * 32 + ["Pulse runs daily"]))

def test_l5_from_names_a_real_field():
    t = {**T1, "files": [{**T1["files"][0], "rules": T1["files"][0]["rules"] + [{"rule": "min_words", "min": 1, "from": "delivers: 9"}]}]}
    assert any("L5" in f for f in wt.lint(t, W1))

def test_l6_a_maximum_needs_words_that_allow_it():
    rule = {"rule": "heading", "text": "What changes in the plan", "level": 3, "max_lines": 1, "from": "done_test"}
    t = {**T1, "files": [{**T1["files"][0], "rules": T1["files"][0]["rules"] + [rule]}]}
    assert any("L6" in f for f in wt.lint(t, W1))
    assert not any("L6" in f for f in wt.lint(t, {**W1, "done_test": "at most one line on what changes"}))

def test_l7_within_needs_its_heading_rule():
    rules = [r for r in T1["files"][0]["rules"] if r.get("text") != "R-1: *"]
    assert any("L7" in f for f in wt.lint({**T1, "files": [{**T1["files"][0], "rules": rules}]}, W1))

def test_l8_numbers_and_lists():
    for rule in ({"rule": "min_words", "min": -1, "from": "goal"}, {"rule": "contains_all", "values": [], "from": "goal"},
                 {"rule": "heading", "text": "[", "level": 9, "from": "goal"}):
        assert wt.rule_faults(rule, "markdown"), rule

def test_compile_gives_one_check_per_rule():
    cs = wt.compile_checks(T1, "W-1 template v1")
    assert len(cs) == 10 and {c["type"] for c in cs} == {"file-shape"}
    assert all(c["target"] == "research.md" and c["tpl"] == "W-1 template v1" and c["text"] for c in cs)

def test_norm_path():
    assert wt.norm_path("./a/b.md") == "a/b.md" and wt.norm_path("pulse_agent/r.md", "pulse_agent") == "r.md"
    assert wt.norm_path("../a") is None and wt.norm_path("") is None and wt.norm_path("C:\\x") is None

def test_on_reads_the_environment(monkeypatch):
    monkeypatch.delenv("J2_WORKFLOW_TEMPLATES", raising=False)
    assert wt.on() is False
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", "1")
    assert wt.on() is True


def _with_rule(rule):
    return {**T1, "files": [{**T1["files"][0], "rules": T1["files"][0]["rules"] + [rule]}]}

def _faults_naming_w1(t, w=W1):
    faults = wt.lint(t, w)
    assert faults and all(f.startswith("workflow research-service-interfaces: template ") for f in faults)
    return faults

def test_a_rule_type_that_is_a_list_or_dict_is_a_fault_not_a_crash():
    for kind in (["x"], {"a": 1}):
        assert any("L1" in f for f in _faults_naming_w1(_with_rule({"rule": kind, "from": "goal"})))

def test_a_heading_text_that_is_a_list_is_a_fault_not_a_crash():
    assert any("L8" in f or "L1" in f for f in _faults_naming_w1(
        _with_rule({"rule": "heading", "text": ["a"], "level": 2, "from": "goal"})))

def test_a_within_that_is_a_list_is_a_fault_not_a_crash():
    assert any("L8" in f for f in _faults_naming_w1(_with_rule({"rule": "min_words", "min": 1, "within": ["a"], "from": "goal"})))

def test_a_from_that_is_a_list_or_dict_is_a_fault_not_a_crash():
    for frm in (["goal"], {"a": 1}):
        assert any("L1" in f for f in _faults_naming_w1(_with_rule({"rule": "min_words", "min": 1, "from": frm})))

def test_a_string_writes_is_not_iterated_per_character():
    assert wt.required_files({"writes": "notes.md", "research": None}) == []
    assert wt.lint(T1, {**W1, "writes": "notes.md", "delivers": "12"}) == []


# ---- final review fixes: L8 refuses a rule that could never run (I4), L2 paths (M1), L4 as the spec says (M3)
def test_i4_l8_refuses_rules_that_could_never_run():
    bad_rules = (
        {"rule": "fields", "fields": [{"name": "id", "type": "uuid"}], "from": "goal"},
        {"rule": "fields", "fields": [{"name": "id", "type": ["string"]}], "from": "goal"},
        {"rule": "fields", "fields": [{"name": "mode", "type": "string", "enum": []}], "from": "goal"},
        {"rule": "fields", "fields": [{"name": "mode", "type": "string", "enum": "a"}], "from": "goal"},
        {"rule": "fields", "fields": [{"name": "mode", "type": "string", "enum": [["a"]]}], "from": "goal"},
        {"rule": "block", "starts": 3, "from": "goal"},
        {"rule": "values_cover", "column": ["Owner"], "values": ["x"], "from": "goal"},
        {"rule": "heading", "text": 7, "level": 2, "from": "goal"},
        {"rule": "min_words", "min": 1, "within": 2, "from": "goal"},
    )
    for rule in bad_rules:
        fmt = "json" if rule["rule"] == "fields" else "markdown"
        assert any(f.startswith("L8") for f in wt.rule_faults(rule, fmt)), rule
    ok = {"rule": "fields", "fields": [{"name": "id", "type": "string"}, {"name": "n", "type": "integer", "enum": [1, 2]},
                                       {"name": "x"}], "from": "goal"}
    assert wt.rule_faults(ok, "json") == []


def test_m1_l2_ignores_case_and_an_output_folder_prefix():
    research = {**T1, "files": [{**T1["files"][0], "path": "Research.md"}]}
    assert not any("L2" in f for f in wt.lint(research, W1))                                  # Research.md covers research.md
    assert not any("L2" in f for f in wt.lint(research, {**W1, "writes": ["pulse_agent/research.md"]}))
    prefixed = {**T1, "files": [{**T1["files"][0], "path": "pulse_agent/research.md"}]}
    assert not any("L2" in f for f in wt.lint(prefixed, W1))
    assert any("L2" in f and "notes.md" in f for f in wt.lint(research, {**W1, "writes": ["notes.md"]}))
    assert wt.same_file("research.md", "RESEARCH.md") and not wt.same_file("research.md", "other/notes.md")


def test_m3_l4_does_not_require_goal_or_approach():
    rules = [r for r in T1["files"][0]["rules"] if r["from"] not in ("goal", "approach")]
    t = {**T1, "files": [{**T1["files"][0], "rules": rules}]}
    assert wt.lint(t, W1) == []                                       # goal and approach named by no rule: no fault
    no_done = {**T1, "files": [{**T1["files"][0], "rules": [r for r in rules if r["from"] != "done_test"]}]}
    assert any("L4" in f and "'done_test'" in f for f in wt.lint(no_done, W1))
