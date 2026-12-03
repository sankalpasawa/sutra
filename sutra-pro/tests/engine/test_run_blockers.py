"""P54 (D470), the run blockers: a check's target, a removed stage, a send from the planner, a real run over a finished workflow's item.
`-k p54_check`, `p54_stage`, `p54_send`, `p54_run`, `p54_item` select a part. Made-up data only; no network, no model."""
import copy
import json
import os
import sys
from pathlib import Path

import pytest
from test_engine_patches import no_dry_run  # noqa: F401  (D502: the real-data dry run is switched off here, as in test_engine_patches.py: these tests are about the real run after it)
from test_engine_patches import (CAMPUS_DOCS, FT, MORNING, P31_FAIL, P31_OK, SORT_DONE_WHEN, intake, j2, j2ft, make_run, mock_mode,  # noqa: F401
                                 p31, p31_audit, passing_rows, say, site_run, sort_proposals, sort_run)

from sutra_app.library.records import RecordRejected, check_record
from legacy_chain import restore

# ---------------------------------------------------------------------------------------------- bug 1: a check's target (FR-1 to FR-16)
T = "The Requirements section lists testable requirements with unique ids."
REQS = "# Campus Pulse\n\n## Requirements\n\n1. **R1** upload a note\n2. **R2** find a note\n\n## Users\n\nStudents and teachers.\n"


def chk(t, target=None, expect=None):
    return {"type": t, "target": target, "expect": expect}


# (type, malformed targets, valid ones that do not pass on PAGE / REQS): FR-1's table; a pair is (target, expect)
PAGE = "<html><body><main id=\"menu\">Tea 500</main></body></html>"
SHAPES = [
    ("ids-unique", ["Requirements", "All numbers", "r", "RRRR", "", None, ["R", "G"], 3, []], ["Q", "R", "REQ"]),
    ("heading-present", ["", "## ", None, 3, [], ["Users", ""], ["Users", 4], {"a": 1}], ["Costs", ["Users", "Costs"]]),
    ("section-not-empty", ["", None, 3, [], [None]], ["Costs", ("Users", None), ("Users", 900)]),
    ("facts-present", [None, "", "  ", [], ["x", ""], ["x", None], [["x"]], {"a": 1}], ["Rs 900", ["Rs 900"], [900]]),
    ("file-exists", [None, "", " ", 3, ["a", "b"], "/etc/hosts", "../up.txt", "a/../../up.txt"], ["menu.html", "css/a.css"]),
    ("test-passed", [None, "", [], [""], [3], "/tmp/t.py", "../t.py", ["../t.py"]], ["tests/t.py", ["tests/t.py"]]),
    ("grep-count", [(None, 1), (3, 1), ("#", 1), (".", 1), ("#menu", None), ("#menu", "five"), ("#menu", -1), ("#menu", float("inf"))],
     [("#menu", 7), ("#menu", "5")]),
    ("element-count", [(None, 1), ("", 1), ("#menu", None), ("#menu", "five"), ("#menu", -1)], [("#menu", 7), ("#menu", "5")]),
    ("named-test", [None, "page-loads", ["page-parses", "links-resolve"], 3], ["form-has-submit"]),
    ("tap-targets", [None, "", " ", 3, ["a", "b"]], ["#menu"]),
    ("behavior-steps", [None, "click #a", [], ["click #a"] * 9, ["jump #a"], ["wait soon"]], [["click #a", "expect-visible #b"]]),
    ("real-run", [], [None, "x"]),
    ("render-check", [], [None]),
]


def each(column):
    return [(t, *(x if isinstance(x, tuple) else (x, None))) for t, bad, good in SHAPES for x in (bad if column == "bad" else good)]


def test_p54_check_shapes(j2):
    for t, target, expect in each("bad"):
        assert j2.target_ok(chk(t, target, expect)) is False, (t, target, expect)
        assert j2.TARGET_NEEDS[t], t
    for t, target, expect in each("good"):
        assert j2.target_ok(chk(t, target, expect)) is True, (t, target, expect)
    assert j2.target_ok(chk("inside-folder")) is True and j2.target_ok({"type": "made-up"}) is True


def test_p54_check_repairs(j2):
    fix = lambda t, target, kind="agent_prd", **k: [c["target"] for c in j2.repaired_checks({"type": t, "target": target, **k}, kind)]
    for target in ("Requirements", "requirements", "## Requirements", "**Requirements**:", "Requirements section", ["Requirements"], ["R"]):
        assert fix("ids-unique", target) == ["R"], target
    assert fix("ids-unique", "Must never do") == ["N"] and fix("ids-unique", "Steps", "agent_hld") == ["S"]
    for target in ("All numbers", "Cross section", "Req", "Problem", "", None, 3, ["All numbers"], ["R", "G"], "Q"):
        assert fix("ids-unique", target) == [], target
    assert fix("ids-unique", "Requirements", "website") == []      # no section of that type declares a prefix
    assert fix("section-not-empty", "Requirements section") == ["Requirements"] and fix("heading-present", "Users:") == ["Users"]
    assert fix("heading-present", "Cross section") == [] and fix("heading-present", "Users") == [] and fix("heading-present", "Budget section") == []
    assert fix("heading-present", ["Users"]) == ["Users"] and fix("section-not-empty", ["Users", "Goals"]) == ["Users", "Goals"]
    assert j2.repaired_checks(chk("section-not-empty", ["Users", "Goals"], 4), "agent_prd")[1] == chk("section-not-empty", "Goals", 4)
    assert fix("heading-present", ["Users", ""]) == []
    assert fix("file-exists", ["index.html"]) == ["index.html"] and fix("file-exists", [""]) == [] and fix("named-test", ["page-parses"]) == ["page-parses"]
    for t, target in (("facts-present", "₹500"), ("facts-present", ["₹500"]), ("behavior-steps", ["click #a"]), ("test-passed", ["t.py"]),
                      ("real-run", None), ("render-check", None)):
        assert fix(t, target) == [], (t, target)


@pytest.fixture
def doc_run(make_run):
    """A made-up agent PRD run whose charter's one item T has the check `c`; go(c, doc) is the row the gate leaves."""
    run = make_run()
    run.post("user", "An agent PRD for Campus Pulse")
    run._apply_output("agent_prd")

    def go(c, doc=REQS, note="Audit saw it"):
        run.goal = {"statement": "x", "done_when": [T], "charter_items": [T], "item_checks": {T: c}}
        rows = [{**passing_rows([T])[0], "note": note}]
        run._item_check_gate(rows, doc, {})
        return rows[0]
    go.run = run
    return go


def test_p54_check_gate_repairs(doc_run):
    """The beta run's fault: ids-unique with a section's name; R1 and R2 are there, so Audit's pass stands."""
    c = chk("ids-unique", "Requirements")
    row = doc_run(c)
    assert row["verdict"] == "PASS" and row["pass"] is True and row["note"] == "Audit saw it", row
    assert doc_run.run.goal["item_checks"][T] == c      # FR-6 cut: nothing is written back
    assert not [m for m in doc_run.run.chat if m.get("warning")]
    assert any("'Requirements' read as 'R'" in json.dumps(e) for e in doc_run.run.events if e["type"] == "item_check")


@pytest.mark.parametrize("doc,evidence", [
    (REQS.replace("**R2** find", "**R1** find"), "duplicate id(s): R1"),
    (REQS.replace("**R1** ", "").replace("**R2** ", ""), "no R1, R2, ... ids in the document")])
def test_p54_check_gate_a_repaired_check_that_fails_blocks(doc_run, doc, evidence):
    row = doc_run(chk("ids-unique", "Requirements"), doc)
    assert row["verdict"] == "BLOCKED_BY_EVIDENCE" and row["pass"] is False and evidence in row["note"], row


def test_p54_check_gate_malformed_passes_with_one_warning(doc_run):
    run = doc_run.run
    for _ in range(2):      # two audits: one chat line
        row = doc_run(chk("ids-unique", "All numbers"))
        assert row["verdict"] == "PASS_WITH_WARNING" and row["pass"] is True, row
        for part in ("item 1", T.rstrip("."), "ids-unique", "'All numbers'", "could not run this check", "Audit's reading alone", "Audit saw it"):
            assert part in row["note"], (part, row["note"])
    warned = [m for m in run.chat if m.get("warning")]
    assert len(warned) == 1 and "'All numbers'" in warned[0]["text"] and T.rstrip(".") in warned[0]["text"], warned
    assert [e for e in run.events if e["type"] == "check_target"]


@pytest.mark.parametrize("c", [chk("ids-unique", "All numbers"), chk("heading-present", ""), chk("facts-present", None)])
def test_p54_check_gate_a_row_audit_did_not_pass_is_untouched(doc_run, c):
    run = doc_run.run
    run.goal = {"done_when": [T], "item_checks": {T: c}}
    for verdict in ("NEEDS_REVISION", "FAIL", "TO_BE_CONFIRMED"):
        row = {**passing_rows([T])[0], "verdict": verdict, "pass": False}
        rows = [dict(row)]
        run._item_check_gate(rows, REQS, {})
        assert rows == [row]


VACUOUS = [("ids-unique", ""), ("facts-present", ""), ("facts-present", "  "), ("facts-present", [])]      # the runner passes these (FR-3)


@pytest.mark.parametrize("t,target,expect", [x for x in each("bad") if x[0] in ("ids-unique", "heading-present", "section-not-empty", "facts-present")
                                             and x[1] != "Requirements" and x[:2] not in VACUOUS])
def test_p54_check_gate_table_malformed_document(doc_run, t, target, expect):
    assert doc_run(chk(t, target, expect))["verdict"] == "PASS_WITH_WARNING"


@pytest.mark.parametrize("t,target", VACUOUS)
def test_p54_check_gate_a_recorded_check_that_passes_is_left_alone(doc_run, t, target):
    """FR-3: as before this change, a blank target that the runner itself passes gives a plain pass (the stamp refuses it now)."""
    assert doc_run(chk(t, target))["verdict"] == "PASS"


@pytest.mark.parametrize("t,target,expect", [x for x in each("good") if x[0] in ("ids-unique", "heading-present", "section-not-empty", "facts-present")
                                             and x[1:] not in (("R", None), ("Users", None))])
def test_p54_check_gate_table_valid_document(doc_run, t, target, expect):
    assert doc_run(chk(t, target, expect))["verdict"] == "BLOCKED_BY_EVIDENCE"


def page_row(run, c):
    run.goal = {"statement": "x", "done_when": [T], "charter_items": [T], "item_checks": {T: c}}
    os.makedirs(Path(run.dir) / "site", exist_ok=True)
    (Path(run.dir) / "site" / "index.html").write_text(PAGE)
    rows = passing_rows([T])
    run._item_check_gate(rows, PAGE, {"available": False, "note": "no browser"})
    return rows[0]


PAGE_TYPES = ("file-exists", "grep-count", "element-count", "named-test", "tap-targets", "behavior-steps")


@pytest.mark.parametrize("t,target,expect", [x for x in each("bad") if x[0] in PAGE_TYPES and x[1:] != (3, None)])
def test_p54_check_gate_table_malformed_page(site_run, monkeypatch, j2, t, target, expect):
    monkeypatch.setattr(j2.j2_check, "tap_targets", lambda *a, **k: {"available": True, "roots": 0, "checked": 0, "small_count": 0, "small": []})
    assert page_row(site_run, chk(t, target, expect))["verdict"] == "PASS_WITH_WARNING"


@pytest.mark.parametrize("t,target,expect", [x for x in each("good") if x[0] in PAGE_TYPES])
def test_p54_check_gate_table_valid_page(site_run, monkeypatch, j2, t, target, expect):
    monkeypatch.setattr(j2.j2_check, "tap_targets", lambda *a, **k: {"available": True, "roots": 0, "checked": 0, "small_count": 0, "small": []})
    monkeypatch.setattr(j2.j2_check, "run_steps", lambda *a, **k: {"actual": None, "pass": None, "evidence": "could not run: no browser"})
    assert page_row(site_run, chk(t, target, expect))["verdict"] == "BLOCKED_BY_EVIDENCE"


@pytest.mark.parametrize("c,doc", [
    (chk("ids-unique", "Q"), REQS), (chk("facts-present", "₹500"), "It costs $500."), (chk("facts-present", ["1.5"]), "15 notes"),
    (chk("heading-present", "Cross section"), "## Cross-team work\n\nx\n"), (chk("section-not-empty", "Cross section"), "## Cross-team work\n\nx\n")])
def test_p54_check_gate_valid_but_wrong_blocks(doc_run, c, doc):
    assert doc_run(c, doc)["verdict"] == "BLOCKED_BY_EVIDENCE"


def test_p54_check_gate_a_wrong_file_name_blocks(site_run):
    assert page_row(site_run, chk("file-exists", "menu.html", True))["verdict"] == "BLOCKED_BY_EVIDENCE"
    run = site_run
    run.goal["item_checks"] = {}      # FR-2: no recorded check blocks
    rows = passing_rows([T])
    run._item_check_gate(rows, PAGE, {})
    assert rows[0]["verdict"] == "BLOCKED_BY_EVIDENCE"


def test_p54_check_gate_headings(doc_run):
    assert doc_run(chk("section-not-empty", "Requirements section"))["verdict"] == "PASS"
    assert doc_run(chk("heading-present", ["Requirements", "Users"]))["verdict"] == "PASS"
    for heads in (["Requirements", "Costs"], ["Costs", "Requirements"], ["Users", "Costs", "Requirements"]):      # wherever the missing one stands (R1-7)
        row = doc_run(chk("heading-present", heads))
        assert row["verdict"] == "BLOCKED_BY_EVIDENCE" and "'Costs'" in row["note"], row
    assert doc_run(chk("section-not-empty", "Requirements section"), "## Requirements\n\n## Users\n\nx\n")["verdict"] == "BLOCKED_BY_EVIDENCE"


@pytest.mark.parametrize("target", [[], [""], None])
def test_p54_check_gate_a_raising_check_never_ends_the_run(sort_run, target):
    run = sort_run[0]()
    item = SORT_DONE_WHEN[1]
    run.goal["item_checks"] = {item: chk("test-passed", target)}
    rows = passing_rows([item])
    run._item_check_gate(rows, "", {})
    assert rows[0]["verdict"] == "PASS_WITH_WARNING", rows


def test_p54_check_gate_an_error_in_the_repair_blocks(doc_run, j2, monkeypatch):
    def boom(*a):
        raise RuntimeError("made up")
    monkeypatch.setattr(j2, "repaired_checks", boom)
    monkeypatch.setattr(j2, "target_ok", boom)
    assert doc_run(chk("ids-unique", "All numbers"))["verdict"] == "BLOCKED_BY_EVIDENCE"


def test_p54_check_the_warning_counts_as_a_pass_and_a_real_run_never_gets_it(doc_run):
    for target in (None, "x", []):
        assert doc_run(chk("real-run", target))["verdict"] == "BLOCKED_BY_EVIDENCE"


# the charter: the prompt, the stamp
def agent_intake(run, monkeypatch, checks, **h):
    intake(run, monkeypatch, [f"{T} ({n})" for n in range(len(checks))], checks, **h)


OK_CHECK = chk("heading-present", "Users")


@pytest.fixture
def prd_intake(make_run, monkeypatch):
    run = make_run()
    run.post("user", "An agent PRD for Campus Pulse")
    run.request = "An agent PRD for Campus Pulse"
    run._apply_output("agent_prd")
    run.out = {**run.out, "min_done_when": 1}
    run.started = []
    monkeypatch.setattr(run, "_start_work", lambda *a: run.started.append(a))
    return run


def test_p54_check_intake_prompt_says_the_targets(j2, prd_intake, monkeypatch):
    seen = []
    agent_intake(prd_intake, monkeypatch, [OK_CHECK])
    real = prd_intake.call
    monkeypatch.setattr(prd_intake, "call", lambda fn, *a, **k: (seen.append(a[0]), real(fn, *a, **k))[1])
    prd_intake._identity_intake({"kind": "intake"})
    for t in set(prd_intake._item_check_types()) - {"real-run"}:
        assert j2.TARGET_NEEDS[t] in seen[0], t
    assert '"Requirements": "R"' in seen[0]
    assert j2.TARGET_NEEDS["element-count"] not in seen[0]      # only the types this output offers


def test_p54_check_charter_refused_once_then_work_starts(j2, prd_intake, monkeypatch):
    run, handed = prd_intake, []
    monkeypatch.setattr(run, "_handoff", lambda to, **k: handed.append((to, k)))
    agent_intake(run, monkeypatch, [OK_CHECK, chk("ids-unique", "All numbers")])
    assert not run.started and handed and handed[0][1]["attempt"] == 2, handed
    for part in ("item 2", "ids-unique", "'All numbers'", j2.TARGET_NEEDS["ids-unique"]):
        assert part in handed[0][1]["feedback"], (part, handed[0][1]["feedback"])
    agent_intake(run, monkeypatch, [OK_CHECK, chk("ids-unique", "All numbers")], attempt=2)
    assert len(run.started) == 1 and not run.paused and run.goal["item_checks"][f"{T} (1)"]["target"] == "All numbers"


def test_p54_check_charter_repaired_at_the_stamp(prd_intake, monkeypatch):
    agent_intake(prd_intake, monkeypatch, [chk("ids-unique", "Requirements"), chk("section-not-empty", ["Users section"])])
    assert len(prd_intake.started) == 1
    assert [c["target"] for c in prd_intake.goal["item_checks"].values()] == ["R", "Users"]


def test_p54_check_missing_check_still_asks(prd_intake, monkeypatch):
    agent_intake(prd_intake, monkeypatch, [OK_CHECK, None, chk("ids-unique", "All numbers")], attempt=2)
    assert not prd_intake.started and prd_intake.paused["kind"] == "info"
    q = prd_intake.paused["questions"][0]["question"]
    assert "How can each of these be checked" in q


def test_p54_check_both_faults_in_one_refusal(prd_intake, monkeypatch):
    handed = []
    monkeypatch.setattr(prd_intake, "_handoff", lambda to, **k: handed.append(k))
    agent_intake(prd_intake, monkeypatch, [None, chk("ids-unique", "All numbers")])
    assert "done-when item(s) [1] have no runnable check" in handed[0]["feedback"] and "'All numbers'" in handed[0]["feedback"]


def chain_with_check(make_run, c):
    """CAMPUS_DOCS with Identity giving the PRD's Requirements item the check c (and every other item one that passes); the
    PRD offers ids-unique here."""
    run = make_run()
    run.budget, real = 400, run.call

    def call(fn, fmt, task, mock, *a, **k):
        def scripted():
            text = mock()
            if fn != "identity" or '"item_checks"' not in fmt:
                return text
            r = json.loads(text)
            if isinstance(r.get("goal"), dict):
                r["item_checks"] = [c if "Requirements" in x else chk("heading-present", "Problem") for x in r["goal"]["done_when"]]
            return json.dumps(r)
        return real(fn, fmt, task, scripted, *a, **k)
    run.call = call
    run._item_check_types = lambda: ["facts-present", "heading-present", "ids-unique", "real-run", "section-not-empty"]
    say(run, CAMPUS_DOCS)
    return run


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
@pytest.mark.parametrize("c", [chk("ids-unique", "Requirements"), chk("section-not-empty", "Requirements section"), chk("ids-unique", "All numbers")])
def test_p54_check_chain_has_no_limit_pause(make_run, c):
    run = chain_with_check(make_run, c)
    assert not run.paused and str(run.outcome).startswith("Done"), (run.paused, run.outcome)
    assert [a["stage"] for a in run.stage_archive] == ["prd", "hld", "lld"]


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_check_chain_a_wrong_heading_still_pauses(make_run):
    run = chain_with_check(make_run, chk("heading-present", "Costs"))
    assert run.paused and run.paused["kind"] == "limit", (run.paused, run.outcome)


# ---------------------------------------------------------------------------------------------- bug 2: a removed stage (FR-20 to FR-39)
EMAIL = CAMPUS_DOCS + " When the documents are finished, send a test email to me with a short summary of the PRD."


def scripted(run, edit):
    """Every mock JSON reply of `run` goes through edit(fn, fmt, reply), which changes it in place; every identity prompt is kept."""
    real, seen = run.call, []

    def call(fn, fmt, task, mock, *a, **k):
        def reply():
            text = mock()
            try:
                r = json.loads(text)
            except ValueError:      # a section builder's reply is JSON, then markdown
                return text
            edit(fn, fmt, r)
            return json.dumps(r)
        if fn == "identity":
            seen.append((fmt, task))
        return real(fn, fmt, task, reply, *a, **k)
    run.call = call
    return seen


def texts(run, since=0):
    return "\n".join(m["text"] for m in run.chat[since:])


def at_charter_drop(make_run, stages, monkeypatch, **reply):
    """EMAIL's chain, paused at charter_drop; the next intake reply carries drop_stages=stages. (run, the identity prompts)"""
    monkeypatch.setenv("J2_TEST_EMAIL", "me@example.invalid")
    monkeypatch.delenv("J2_SEND_MODE", raising=False)
    run, intakes = make_run(), []
    run.budget = 400

    def edit(fn, fmt, r):
        if fn == "identity" and '"item_checks"' in fmt and isinstance(r.get("goal"), dict):
            intakes.append(fmt)
            if len(intakes) == 1:
                r["goal"]["dropped_from_brief"] = ["a printed guide"]
            else:
                r.update(drop_stages=stages, **reply)
    seen = scripted(run, edit)
    say(run, EMAIL)
    assert run.paused["kind"] == "charter_drop" and run.stages == ["prd", "hld", "lld", "send_email"], (run.paused, run.stages)
    return run, seen


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_stage_removed_at_charter_drop(make_run, monkeypatch):
    run, seen = at_charter_drop(make_run, ["send_email"], monkeypatch, to_requester="MADE UP CLAIM", say="MADE UP CLAIM", to_agents="MADE UP CLAIM")
    n = len(run.chat)
    say(run, "Keep them. Remove the test email stage.")
    assert run.stages == ["prd", "hld", "lld"] and run.docset == ["prd", "hld", "lld"], run.stages
    assert str(run.outcome).startswith("Done"), run.outcome
    assert run.deed_log == [] and not [r for r in run.receipts if "send" in str(r.get("type"))]
    assert run.decisions[0]["left_out"] == ["send_email"]
    assert "drop_stages" in seen[-1][0] and '"send_email"' in seen[-1][1] or any('"send_email"' in t for _, t in seen)
    after = texts(run, n)
    assert "MADE UP CLAIM" not in after and "Left out on the Requester's decision: the test email" in after, after
    assert after.count("test email") == after[:after.index("Charter valid")].count("test email") + 0, after      # never again once work starts
    d = json.loads((Path(run.dir) / "summary.json").read_text())["design_documents"]
    assert d["stages"] == ["prd", "hld", "lld"]
    plan = json.loads((Path(run.dir) / "deliverables.json").read_text())
    assert plan["deliverables"] and "send_email" not in run.snapshot().get("stages", run.stages)


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_stage_all_later_removed_ends(make_run, monkeypatch):
    run, _ = at_charter_drop(make_run, ["lld", "send_email", "hld", "hld"], monkeypatch)
    n = len(run.chat)
    say(run, "Keep them. Only the PRD, please.")
    assert run.stages == ["prd"] and str(run.outcome).startswith("Done:"), (run.stages, run.outcome)
    assert "goes on with" not in texts(run, n) and "Not made" not in run.outcome and not run.paused
    # FR-35: the file prefix stays the one the first version got, for the run and for a follow-up
    names = sorted(p.name for p in (Path(run.dir) / "site").glob("*.md"))
    assert names and all(x.startswith("prd-v") for x in names), names
    follow = make_run()
    follow.rehydrate(run.dir)
    assert follow.site_tag == "prd-" and len(follow.sites) == len(run.sites)


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_stage_bad_keys(make_run, monkeypatch):
    for bad in (["prd"], ["send_fax"], "send_email", {"send_email": True}, [["send_email"]], None, 3):
        run, _ = at_charter_drop(make_run, bad, monkeypatch, to_requester="MADE UP CLAIM", say="MADE UP CLAIM")
        n = len(run.chat)
        run._advance = lambda i: False      # this stage is enough
        say(run, "Keep them.")
        assert run.stages == ["prd", "hld", "lld", "send_email"] and not run.error, (bad, run.stages)
        if bad in (["prd"], ["send_fax"]):
            assert "MADE UP CLAIM" not in texts(run, n), bad      # FR-37: code's words only
            assert "left_out" not in run.decisions[0] or run.decisions[0]["left_out"] == []


def at_limit(make_run, answers=()):
    """EMAIL's chain paused at a limit question about the PRD (its Requirements item's check names a heading that is not there);
    answers: the identity reply fields of each later hears-reply, in turn."""
    run, left = make_run(), list(answers)
    run.budget = 400

    def edit(fn, fmt, r):
        if fn != "identity":
            return
        if '"item_checks"' in fmt and isinstance(r.get("goal"), dict):
            r["item_checks"] = [chk("heading-present", "Costs" if "Requirements" in x else "Problem") for x in r["goal"]["done_when"]]
        elif '"still_to_be_confirmed"' in fmt and left:
            r.update(left.pop(0))
    run.seen = scripted(run, edit)
    say(run, EMAIL)
    assert run.paused["kind"] == "limit" and run.stages[-1] == "send_email", run.paused
    return run


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_stage_removed_at_limit_then_option_2(make_run, monkeypatch):
    monkeypatch.setenv("J2_TEST_EMAIL", "me@example.invalid")
    run = at_limit(make_run, [{"drop_stages": ["send_email"], "decision": None, "drop_items": [], "add": None}])
    assert "stop" in run.paused["handoff"]["choices"] and any("test email" in o for o in run.paused["questions"][0]["options"])
    say(run, "Take the test email out of the plan.")
    assert run.stages == ["prd", "hld", "lld"]
    h, q = run.paused["handoff"], run.paused["questions"][0]
    assert len(h["choices"]) == len(q["options"]) == len(q.get("budget") or q["options"]) and "stop" not in h["choices"], (h, q)
    assert not any(w in json.dumps(q) for w in ("test email", "goes on with", "design")), q      # no stage words (FR-32 as cut)
    n = h["choices"].index("ship") + 1
    say(run, f"Option {n}")
    assert run.decisions[-1]["decision"] == "ship" and run.deed_log == [], run.decisions
    assert "go on with the" in texts(run) and str(run.outcome).startswith("Done"), run.outcome
    assert [a["stage"] for a in run.stage_archive] == ["prd", "hld", "lld"]


def hears(run, answer, reply, *, choices=("continue", "ship", "stop"), **h):
    """_identity_hears_requester at a made-up limit question, with Identity's scripted reply. The number of identity calls."""
    calls = []

    def call(fn, fmt, task, mock, *a, **k):
        calls.append((fmt, task))
        return {"decision": None, "add": None, "drop_items": [], "to_requester": "Got it.", "to_agents": "ok", "next": "Adaptation", **reply}
    run.call = call
    opts = {"continue": "Keep going", "drop": "Leave out item 1", "ship": "Finish as it is: x. Then the team goes on with the test email",
            "stop": "Stop the whole run here: the test email is not made"}
    asked = h.pop("asked", [{"question": "What now? the test email is listed", "options": [opts[c] for c in choices]}])
    if not any(m["who"] == "user" and m["text"] == answer for m in run.chat):
        run.post("user", answer)
    run.decisions.append({"kind": "limit", "answer": answer})
    run.paused = None
    run._identity_hears_requester({"kind": "requester_answered", "limit": "x", "choices": list(choices), "resume": None,
                                   "asked": asked, "answer": answer, **h})
    return calls


@pytest.fixture
def stage_run(make_run, monkeypatch):
    """A PRD run with the HLD, the LLD and a test email still to make, its charter and one version there."""
    def go(stages=("prd", "hld", "lld", "send_email")):
        run = make_run()
        run.post("user", CAMPUS_DOCS)
        run.request, run.stages, run.stage_i, run.site_tag = CAMPUS_DOCS, list(stages), 0, "prd-"
        run.docset = [k for k in stages if k in ("prd", "hld", "lld")]
        run._apply_output("prd")
        run.goal = {"statement": "x", "done_when": list(MORNING), "charter_items": list(MORNING)}
        run.sites = ["## Problem\n"]
        return run
    return go


@pytest.mark.parametrize("answer,h", [
    ("Option 2", {}), ("2", {}), ("Finish as it is: x. Then the team goes on with the test email", {}), ("Please take the email out", {"auto": True})])
def test_p54_stage_picks_and_auto_remove_nothing(stage_run, answer, h):
    run = stage_run()
    run._advance = lambda i: True
    if h.get("auto"):
        run.post("user", answer, auto=True)
    calls = hears(run, answer, {"drop_stages": ["send_email"], "decision": "ship"})
    assert run.stages == ["prd", "hld", "lld", "send_email"]
    assert all("drop_stages" not in f and "STAGES STILL TO MAKE" not in t for f, t in calls), "the prompt of a pick is unchanged"


def test_p54_stage_a_dollar_answer_removes_nothing_and_makes_no_call(stage_run):
    run = stage_run()
    run._advance, run.usd_limit = (lambda i: True), 10.0
    for answer in ("Option 2", "no"):
        calls = hears(run, answer, {"drop_stages": ["send_email"]}, choices=("continue", "ship"), usd=True,
                      asked=[{"question": "Add $1?", "options": ["Add $1", "Finish"], "budget": [1, 0]}])
        assert calls == [] and run.stages[-1] == "send_email"


def test_p54_stage_drop_with_only_a_stage_keeps_items(stage_run):
    run = stage_run()
    hears(run, "Leave the test email out", {"decision": "drop", "drop_stages": ["send_email"]}, choices=("continue", "drop", "ship", "stop"),
          drop_texts=MORNING[:1], drop_named=["item 1"])
    assert run.goal["done_when"] == MORNING and run.stages == ["prd", "hld", "lld"]
    assert run.paused and run.paused["handoff"]["choices"] == ["continue", "drop", "ship"], run.paused
    assert run.paused["questions"][0]["options"] == ["Keep going", "Leave out item 1", "Finish as it is: x"]
    assert run.paused["questions"][0]["question"] == "What should the team do now?"


def test_p54_stage_and_item_removed_together(stage_run):
    run = stage_run()
    hears(run, "Leave out the email and item 1", {"decision": "drop", "drop_items": [1], "drop_stages": ["send_email"]},
          choices=("continue", "drop", "ship", "stop"), drop_texts=MORNING[:1], drop_named=["item 1"])
    assert run.goal["done_when"] == MORNING[1:] and run.stages == ["prd", "hld", "lld"] and run.turn == "audit"


def test_p54_stage_identitys_claim_never_stands_alone(stage_run):
    run = stage_run()
    hears(run, "Take the email out and keep going", {"decision": "continue", "to_requester": "The test email stage is removed."})
    assert run.stages[-1] == "send_email"
    assert any("Still to be made:" in m["text"] and "the test email" in m["text"] for m in run.chat), texts(run)
    for stages in (["send_fax"], ["hld"]):      # unknown; needed by the LLD
        run = stage_run()
        hears(run, "Take it out and keep going", {"decision": "continue", "drop_stages": stages, "to_requester": "MADE UP CLAIM",
                                                  "to_agents": "MADE UP CLAIM"})
        assert run.stages == ["prd", "hld", "lld", "send_email"] and "MADE UP CLAIM" not in texts(run), texts(run)
        assert "Still to be made:" in texts(run)
    assert f"{run._sw('hld')} is not left out: {run._sw('lld')} is still to be made".lower() in texts(run).lower(), texts(run)


def test_p54_stage_prompt_without_later_stages_is_unchanged(stage_run, site_run, monkeypatch):
    run = stage_run(("prd",))
    (fmt, task), = hears(run, "Please keep going", {"decision": "continue"})
    assert "drop_stages" not in fmt and "STAGES STILL TO MAKE" not in task
    assert "Still to be made" not in texts(run)
    seen = []
    monkeypatch.setattr(site_run, "call", lambda fn, fmt, task, *a, **k: (seen.append((fmt, task)), {"enough": False, "questions": [
        {"question": "Where?", "options": []}], "say": "One question."})[1])
    site_run._identity_intake({"kind": "intake", "answer": "Here", "asked": [{"question": "Where?"}]})
    assert "drop_stages" not in seen[0][0] and "STAGES STILL TO MAKE" not in seen[0][1]


def test_p54_stage_intake_prompt_only_with_an_answer_or_a_change(stage_run, monkeypatch):
    run, seen = stage_run(), []
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: (seen.append((fmt, task)), {"enough": False, "questions": [
        {"question": "Where?", "options": []}], "say": "One question.", "drop_stages": ["send_email"]})[1])
    run._identity_intake({"kind": "intake"})
    assert "drop_stages" not in seen[0][0] and run.stages[-1] == "send_email"
    run._identity_intake({"kind": "intake", "answer": "Here. No email.", "asked": [{"question": "Where?", "options": []}]})      # FR-29: before the questions
    assert "drop_stages" in seen[1][0] and '"send_email": "the test email' in seen[1][1] and run.stages == ["prd", "hld", "lld"]
    run = stage_run()
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: {"enough": False, "questions": [{"question": "Which?", "options": []}],
                                                                    "say": "One.", "drop_stages": ["send_email"]})
    run._identity_intake({"kind": "intake", "change": "Leave the test email out"})      # a change request has no decision of its own
    assert run.stages == ["prd", "hld", "lld"] and not any("left_out" in d for d in run.decisions)


# needs
def app_run(j2ft, tmp_path, plan=None):
    """The evidence run's shape: agent PRD, HLD, LLD, a test email and an app (a made-up type with no depends_on)."""
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261130-2000{len(os.listdir(tmp_path)):02d}-7f3a")
    run.post("user", "go")
    run.stages = ["agent_prd", "agent_hld", "agent_lld", "send_email", "copy_script"]
    run.docset, run.stage_i = run.stages[:3], 0
    run._apply_output("agent_prd")
    if plan is not None:
        (Path(run.dir) / "deliverables.json").write_text(plan if isinstance(plan, str) else json.dumps({"plan": plan}))
    return run


PLAN = {"workflows": [{"name": "Write the PRD", "serves": "agent_prd", "inputs_from": []},
                      {"name": "Write the HLD", "serves": "agent_hld", "inputs_from": ["Write the PRD"]},
                      {"name": "Write the LLD", "serves": "agent_lld", "inputs_from": ["Write the HLD"]},
                      {"name": "Build", "serves": "copy_script", "inputs_from": ["Write the LLD", "Write the HLD"]}]}


@pytest.mark.parametrize("keys,left", [
    (["agent_lld"], []), (["agent_lld", "copy_script"], ["agent_lld", "copy_script"]), (["agent_hld", "agent_lld"], []),
    (["agent_lld", "send_email"], ["send_email"]), (["agent_hld"], []), (["copy_script"], ["copy_script"]), (["send_email"] * 2, ["send_email"])])
def test_p54_stage_needs(j2ft, tmp_path, keys, left):
    run = app_run(j2ft, tmp_path, PLAN)
    gone = run._drop_stages(keys)
    assert gone == left and run.stages == [k for k in ["agent_prd", "agent_hld", "agent_lld", "send_email", "copy_script"] if k not in left]
    assert run.docset == [k for k in run.stages if k.startswith("agent_")]
    refused = [k for k in dict.fromkeys(keys) if k not in left]
    for k in refused:
        assert f"{run._sw(k)} is not left out" in texts(run).lower(), texts(run)
    if keys == ["agent_lld"]:
        assert run._sw("copy_script") in texts(run), texts(run)


def test_p54_stage_needs_without_a_plan(j2ft, tmp_path):
    run = app_run(j2ft, tmp_path)
    assert run._drop_stages(["agent_lld"]) == ["agent_lld"]      # depends_on alone: the app declares nothing
    run = app_run(j2ft, tmp_path)
    assert run._drop_stages(["agent_hld"]) == []      # the LLD declares it
    run = app_run(j2ft, tmp_path, "{not json")
    assert run._drop_stages(["agent_lld", "send_email"]) == ["send_email"]      # NFR-5: needs unknown, so no document goes
    run = app_run(j2ft, tmp_path, {"workflows": [{"name": "Build", "serves": "copy_script", "inputs_from": 7}]})
    assert run._drop_stages(["agent_lld"]) == []


def test_p54_stage_only_later_ones(j2ft, tmp_path):
    run = app_run(j2ft, tmp_path, PLAN)
    run.stage_i = 2
    assert run._drop_stages(["agent_prd", "agent_lld", "nothing", "send_email"]) == ["send_email"]
    assert [e for e in run.events if e["type"] == "drop_stages"]
    for i, key in ((3, "send_email"), (4, "copy_script")):      # the running stage, which nothing later needs (R1-7)
        run = app_run(j2ft, tmp_path, PLAN)
        run.stage_i = i
        assert run._drop_stages([key]) == [] and key in run.stages


def stage_question(run, d, **h):
    run.decisions.append({"kind": "limit"})
    run._read_decision = lambda *a, **k: {"add": None, "drop_items": [], **d}
    run._stage_decision({"answer": "Leave it out", "choices": ["continue", "drop", "ship"], "stage_i": 1, "unfunded": [],
                         "asked": [{"question": "q", "options": ["a", "b", "c"]}], **h})


def test_p54_stage_refused_in_full_asks_again(stage_run):
    run = stage_run()
    run._advance = lambda i: True
    stage_question(run, {"decision": "drop", "drop_items": [1]})      # 1: the HLD, which the LLD needs
    assert run.stages == ["prd", "hld", "lld", "send_email"] and run.paused["handoff"]["reasked"], run.stages
    assert "is not left out" in texts(run) and "left_out" not in run.decisions[-1]
    assert "unclear" not in run.decisions[-1] and "couldn't tell" not in texts(run)      # R1-9: the answer was clear, only not possible
    assert "None of that can be left out, for the reason above." in texts(run) and not [e for e in run.events if e["type"] == "unclear_answer"]
    run.paused = None
    stage_question(run, {"decision": None})      # an answer that names no option is still said to be unclear
    assert run.decisions[-1]["unclear"] is True and "I couldn't tell which option you chose." in texts(run)
    run.paused = None
    stage_question(run, {"decision": "drop", "drop_items": [1, 3]})      # the HLD is refused, the email goes
    assert run.stages == ["prd", "hld", "lld"] and run.decisions[-1]["left_out"] == ["send_email"] and not run.paused
    stage_question(run, {"decision": "drop", "drop_items": [1, 2]})      # together: both
    assert run.stages == ["prd"] and run.docset == ["prd"]


def test_p54_stage_a_question_asked_again_keeps_the_recommended_mark(stage_run, j2):
    """P52 (D468) puts the mark at the option's end, behind the stage words that are cut."""
    q, _ = stage_run()._stage_opts({"question": "x", "options": ["Keep going", f"Finish as it is: y{j2.THEN_ON}the site (recommended)", "Stop"],
                                    "budget": [1, 0, 0]}, {"choices": ["continue", "ship", "stop"]})
    assert q["options"] == ["Keep going", "Finish as it is: y (recommended)"], q


def test_p54_stage_prefix_stays(stage_run):
    run = stage_run(("prd", "hld"))
    run._advance = lambda i: True
    stage_question(run, {"decision": "drop", "drop_items": [1]})
    assert run.stages == ["prd"]
    run._write_doc("prd", "## Problem\n\nx\n", version=2)
    assert (Path(run.dir) / "site" / "prd-v2.md").is_file() and not (Path(run.dir) / "site" / "v2.md").exists()


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_stage_auto_reuse_keeps_it_out(stage_run, j2, monkeypatch):
    run = stage_run()
    run.decisions = [{"kind": "charter_drop", "left_out": ["lld", "send_email"]}]
    run.stages, run.docset = ["prd", "hld"], ["prd", "hld"]
    lib = j2.j2_template_lib
    monkeypatch.setattr(j2, "auto_reuse_on", lambda: True)
    monkeypatch.setattr(lib, "match_run_templates", lambda *a, **k: [{"id": "T-1", "name": "Campus", "score": 0.99, "eligible": True}])
    monkeypatch.setattr(lib, "get_run_template", lambda i: type("RT", (), {"id": i})())
    monkeypatch.setattr(lib, "mark_run_template_used", lambda *a, **k: None)
    monkeypatch.setattr(run, "_take_run_template", lambda rt: setattr(run, "run_tpl", {
        "id": "T-1", "name": "Campus", "total": 3, "selected": [], "stages": ["prd", "hld", "lld", "website"]}))
    monkeypatch.setattr(run, "_run_tpl_record", lambda: {})
    run.auto_pick = None
    run._auto_reuse_pick()
    assert run.stages == ["prd", "hld", "website"] and run.docset == ["prd", "hld"], run.stages
    assert run.run_tpl["added_stages"] == []


# ---------------------------------------------------------------------------------------------- bug 3: a send the planner lists (FR-50 to FR-57)
NO_SEND = CAMPUS_DOCS + (" Don't send Slack messages or emails while we review. The product sends me one Slack message each morning, "
                         "and never emails me anything.")
ABSENT = object()


def planned(j2, make_run, monkeypatch, brief, *sends, types=("prd",), words=False):
    """A run whose planner replies with these types and, call by call, these `sends` (ABSENT: no such field). The brief's words
    are never read (words=True: detect_deeds may run)."""
    real, n = j2.j2_realization.deliverable_mocks, [0]

    def mocks(goal, names, *a, **k):
        m = real(goal, names)
        plan = m["plan"]

        def reply(rnd):
            p = json.loads(plan(rnd))
            p.pop("sends", None)
            v = sends[min(n[0], len(sends) - 1)]
            n[0] += 1
            if v is not ABSENT:
                p["sends"] = v
            return json.dumps(p)
        return {**m, "plan": reply, "revise": reply}
    monkeypatch.setattr(j2.j2_realization, "deliverable_mocks", mocks)

    def never(*a):
        raise AssertionError("the brief's words were read")
    if not words:
        monkeypatch.setattr(j2.j2_send, "detect_deeds", never)
    run = make_run()
    run.post("user", brief)
    run.request, run.mock_deliverables = brief, types if callable(types) else list(types)
    return run


SEND_LINES = ("A send needs a document", "You named a different")


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_send_not_from_words(j2, make_run, monkeypatch):
    for brief, types in ((NO_SEND, ("prd", "hld")), (NO_SEND, ("website",)), (EMAIL + " Email it to bob@example.invalid.", ("prd", "hld"))):
        run = planned(j2, make_run, monkeypatch, brief, ABSENT, types=types, words=True)      # words=True: the old code fails on the stage it adds
        run._plan_stages()
        assert run.stages == (list(types) if "prd" in types else []), run.stages
        assert not any(x in texts(run) for x in SEND_LINES), texts(run)
        monkeypatch.undo()
        restore(monkeypatch, j2)      # P56 (D472): undo also took the old chain back


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_send_the_words_are_never_read(j2, make_run, monkeypatch):
    run = planned(j2, make_run, monkeypatch, NO_SEND, ABSENT)
    run._plan_stages()
    assert run.stages == ["prd"]


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_send_explicit_sends(j2, make_run, monkeypatch):
    run = planned(j2, make_run, monkeypatch, CAMPUS_DOCS, ["send_slack_message", "send_email", "send_email", "milestone_email", "fax", 3],
                  types=("prd", "website"))
    run._plan_stages()
    assert run.stages == ["prd", "send_email", "send_slack_message", "website"], run.stages
    assert [e for e in run.events if e["type"] == "sends" and "fax" in json.dumps(e) and "milestone_email" in json.dumps(e)]


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
@pytest.mark.parametrize("bad", [None, "send_email", {"send_email": True}, 3, [["send_email"]]])
def test_p54_send_a_bad_field_is_none(j2, make_run, monkeypatch, bad):
    run = planned(j2, make_run, monkeypatch, EMAIL, bad, words=True)
    run._plan_stages()
    assert run.stages == ["prd"], run.stages


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_send_last_plan_counts(j2, make_run, monkeypatch):
    two = lambda i: ["no_such_type"] if i == 0 else ["prd"]      # the first plan has a fault, so it is revised
    run = planned(j2, make_run, monkeypatch, EMAIL, ["send_email"], ABSENT, types=two, words=True)
    run._plan_stages()
    assert run.stages == ["prd"], run.stages
    monkeypatch.undo()
    restore(monkeypatch, j2)      # P56 (D472): undo also took the old chain back
    run = planned(j2, make_run, monkeypatch, CAMPUS_DOCS, ABSENT, ["send_email"], types=two)
    run._plan_stages()
    assert run.stages == ["prd", "send_email"], run.stages


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_send_lines_follow_the_planner(j2, make_run, monkeypatch):
    run = planned(j2, make_run, monkeypatch, EMAIL + " Email it to bob@example.invalid.", ["send_email"])
    run._plan_stages()
    assert run.stages == ["prd", "send_email"] and SEND_LINES[1] in texts(run)
    run = planned(j2, make_run, monkeypatch, "A website for Campus Pulse", ["send_email"], types=("website",))
    run._plan_stages()
    assert run.stages == [] and SEND_LINES[0] in texts(run)


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_send_four_template_paths(j2, make_run, monkeypatch):
    def templated(stages, whole, types, *sends):
        run = planned(j2, make_run, monkeypatch, EMAIL, *sends, types=types, words=True)
        monkeypatch.setattr(j2.j2_template_lib, "mark_run_template_used", lambda *a, **k: None)
        monkeypatch.setattr(run, "_run_tpl_record", lambda: {})
        rows = [{"stage": k, "key": f"W-{i}"} for i, k in enumerate(stages, 1)]
        run.run_tpl = {"id": "T-1", "name": "Campus", "total": len(rows) + (not whole), "added": [], "rows": rows,
                       "selected": [r["key"] for r in rows], "stages": list(stages)}
        run._plan_stages()
        return run.stages
    assert templated(["prd", "hld"], False, ["prd"], ["send_email"]) == ["prd", "hld"]      # in part: no planner, no send
    assert templated(["prd"], True, ["prd", "hld"], ["send_email"]) == ["prd", "hld", "send_email"]      # whole: the planner's
    assert templated(["prd"], True, ["prd", "hld"], ABSENT) == ["prd", "hld"]
    assert templated(["gone_type"], True, ["prd"], ["send_slack_message"]) == ["prd", "send_slack_message"]      # nothing buildable in it
    assert templated(["prd"], True, lambda i: ["no_such_type"], ["send_email"]) == ["prd"]      # the planner named nothing buildable


def test_p54_send_prompt_rule_and_plain_fmt(j2):
    R = j2.j2_realization
    types = R.type_list()
    assert '"sends": ["send_email"|"send_slack_message"]' in R.plan_fmt(types) and '"sends"' in R.plan_fmt(types, revise=True)
    assert "sends" not in R.plan_fmt() and "sends" not in R.plan_fmt(revise=True)
    rule = ("list a send only when the Requester asks that a finished file of this run be sent to them by email or Slack. What the "
            "built product will do is not a send of this run, and a sentence that forbids sending is not one.")
    assert rule in R.types_text(types)


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_send_the_offline_mock_still_reads_the_brief(j2, make_run):
    run = make_run()
    run.post("user", EMAIL)
    run.request = EMAIL
    run._plan_stages()
    assert run.stages == ["prd", "hld", "lld", "send_email"]
    run = make_run()
    run.post("user", EMAIL)
    run.request, run.mock_sends = EMAIL, []
    run._plan_stages()
    assert run.stages == ["prd", "hld", "lld"]


# ---------------------------------------------------------------------------------------------- bug 4: real runs (FR-60 to FR-72)
def receipts(run):
    p = Path(run.dir) / "receipts.jsonl"
    return [json.loads(x) for x in p.read_text().splitlines() if '"real_run"' in x] if p.exists() else []


def add_row(run, wid, checks, *, exit=0, ran=True, audit="PASS", **more):
    """A real_run row as code writes it (a follow-up has only these). audit: the verdict of every item, or None for no such key."""
    row = {"type": "real_run", "workflow": wid, "checks": checks, "ran": ran, "exit": exit, "evidence": f"{wid} exited {exit}",
           **({"audit": {str(n): {"verdict": audit, "evidence": f"{wid} says {audit}"} for n in checks}} if audit else {}), **more}
    with open(Path(run.dir) / "receipts.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\n")


def audited(run, failing=()):
    """The audit the real gate leaves when Audit passes every item but `failing`."""
    crit = run.goal["done_when"]
    rows = [r if r["criterion"] not in failing else {**r, "verdict": "FAIL", "pass": False} for r in passing_rows(crit)]
    run._item_check_gate(rows, "", {})
    run.audits.append({"output": run.output, "rubric": [], "conditions": [], "cycle": 1, "version": 1, "all_pass": False, "results": rows,
                       "extra_issues": [], **({"after_real_run": p} if (p := run._real_run_items(pending=True)) else {})})
    return {r["criterion"]: r for r in rows}


FILE, TEST = "sort_files.py is in the folder.", "The test test_sort_files.py passes when code runs it."
MESSAGES = ["Build sort_files.py with its test.", "The folder is there and empty. Go ahead with the real run."]


@pytest.fixture
def folder_run(sort_run, tmp_path, monkeypatch):
    """A folder stage's charter (code's own items: a file and the test), all of it covered by the done W-1 and passing its own
    checks. go(test) -> the run; check(run, **k) -> Adaptation's proposal to run it for real, checking the test's item."""
    make, real = sort_run
    monkeypatch.setenv("J2_SANDBOX", "0")

    def go(test="import sys\nsys.exit(0)\n", script=P31_OK, covers=(FILE, TEST)):
        run = make()
        run.goal = {"statement": "x", "done_when": [FILE, TEST], "charter_items": [FILE, TEST], "item_checks": {
            FILE: chk("file-exists", "sort_files.py", True), TEST: chk("test-passed", "test_sort_files.py")}}
        for m in MESSAGES:
            run.post("user", m)
        run.workflows = [{"id": "W-1", "name": "Build sort_files.py", "status": "done", "cycle": 1, "cost": 4, "charged": True, "section": "W-1",
                          "covers_text": list(covers), "covers": [1, 2], "atoms": [], "outputs": [],
                          "item_status": {t: {"status": "built", "reason": ""} for t in covers}}]
        (Path(run._out_dir()) / "sort_files.py").write_text(script)
        (Path(run._out_dir()) / "test_sort_files.py").write_text(test)
        run.sites = ["x"]
        return run

    def check(run, name="Check the folder", checks=(2,), fixes=("F-2",), **over):
        p = {**sort_proposals(real, fix=True)[0], "name": name, "covers": [], "fixes": list(fixes), "parts": ["fix"] * max(1, len(fixes))}
        p["real_run"] = {**p["real_run"], "checks": list(checks), **over}
        return p
    go.check, go.real = check, real
    return go


def done(run, reg):
    for w in reg:
        w["status"] = "done"


def test_p54_run_registers_over_a_done_workflow(folder_run):
    """Messages 223 to 244 of the beta run, made up: the Requester says go ahead, the proposal checks the test's item, which the
    done W-1 covers: it registers, runs once, and the item passes on its test and the receipt."""
    run = folder_run()
    rows = audited(run)
    assert all(r["pass"] for r in rows.values())
    before = json.dumps(run.workflows[0], sort_keys=True)
    reg, refused, _ = run._register([folder_run.check(run)])
    assert [w["id"] for w in reg] == ["W-2"] and not refused, refused
    assert reg[0]["real_run"]["checks"] == [2]
    done(run, reg)
    audited(run)
    assert run._real_run_pending() and receipts(run) == []      # pending: "Done:" waits for it
    run._identity_audit({})
    assert [r["workflow"] for r in receipts(run)] == ["W-2"] and os.path.exists(os.path.join(folder_run.real, "done.txt"))
    row = next(x for x in run.audits[-1]["results"] if x["criterion"] == TEST)
    assert row["pass"] is True and str(run.outcome).startswith("Done:"), (row, run.outcome)
    assert json.dumps(run.workflows[0], sort_keys=True) == before
    assert audited(run)[TEST]["verdict"] == "PASS" and run._real_run_open() == []
    run._identity_audit({})
    assert len(receipts(run)) == 1      # once per workflow id


def test_p54_run_own_check_failing(folder_run):
    run = folder_run(test="import sys\nsys.exit(1)\n")
    reg, refused, _ = run._register([folder_run.check(run)])
    assert reg and not refused, refused
    done(run, reg)
    row = audited(run)[TEST]
    assert row["verdict"] == "BLOCKED_BY_EVIDENCE" and TEST not in run.audits[-1].get("after_real_run", [])
    assert [x for x in run.audits[-1]["results"] if not x["pass"]]
    run._identity_audit({})
    assert receipts(run) == [] and not str(run.outcome).startswith("Done:")      # the test fails, so the real run has not started
    add_row(run, "W-2", [2])      # and a passing receipt changes nothing
    assert audited(run)[TEST]["verdict"] == "BLOCKED_BY_EVIDENCE"
    run.workflows[0]["item_status"][TEST] = {"status": "not_built", "reason": "x"}
    assert any(TEST in x for x in run._open_items())


RUN_RESULTS = {"exit 1": {"ran": True, "exit": 1, "output": "boom", "evidence": "sort_files.py exited 1"},
               "did not start": {"ran": False, "exit": None, "evidence": "the sandbox could not start"}}


@pytest.mark.parametrize("case", ["exit 1", "did not start", "expect", "NEEDS_REVISION", "no finding", "unjudged"])
def test_p54_run_receipt_not_passing(folder_run, j2ft, monkeypatch, case):
    run = folder_run(script=P31_OK.replace("done.txt", "other.txt") if case == "expect" else P31_OK)
    reg, refused, _ = run._register([folder_run.check(run)])
    assert reg and not refused, refused
    done(run, reg)
    audited(run)
    real_call = run.call

    def call(fn, *a, **k):
        if fn != "audit":
            return real_call(fn, *a, **k)
        if case == "unjudged":
            raise j2ft.llm.BudgetReached(1.0, 1.0, 0.1)
        return {"say": "x", "findings": [{"item": 2, "verdict": "NEEDS_REVISION", "evidence": "the output names no file"}] if case == "NEEDS_REVISION" else []}
    monkeypatch.setattr(run, "call", call)
    if case in RUN_RESULTS:
        monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(RUN_RESULTS[case]))
    if case == "unjudged":
        with pytest.raises(j2ft.llm.BudgetReached):
            run._identity_audit({})
        assert "W-2's real run did not pass: budget reached" in " ".join(run._real_run_open()), run._real_run_open()
    else:
        run._identity_audit({})
        row = next(x for x in run.audits[-1]["results"] if x["criterion"] == TEST)
        assert row["pass"] is False and "real run receipt (W-2)" in row["note"], row
        assert str(run.outcome).startswith("Done with open items: W-2's real run did not pass"), run.outcome
    again = audited(run)[TEST]      # the next audit does not restore it: the test still passes, the receipt does not
    assert again["verdict"] == "BLOCKED_BY_EVIDENCE" and "its own check passed, but the latest real run that checks it (W-2) did not pass" in again["note"], again
    assert audited(run)[FILE]["verdict"] == "PASS" and run._real_run_open()


def test_p54_run_an_earlier_stages_rows_decide_nothing(folder_run):
    """receipts.jsonl is the whole run's; item numbers start again with each stage's charter, and a past stage's workflows are put aside."""
    run = folder_run()
    run.past_workflows = [{"id": "W-0", "name": "Earlier", "status": "done", "real_run": {"checks": [2]}}]
    add_row(run, "W-0", [2], exit=1, audit=None)
    assert audited(run)[TEST]["verdict"] == "PASS" and run._real_run_open() == []
    reg, refused, _ = run._register([folder_run.check(run)])
    assert reg and run._real_run_items(pending=True, own=True) == [TEST], refused


# a follow-up of a chain with two stages that are no documents (review R1-2)
def app_chain(j2ft, tmp_path, monkeypatch, script, name="1108"):
    """A whole mock chain, PRD, app, website, run to its end. Only the app's stage is made up: one done workflow (W-12) whose real
    run checks its item 3. The website's item 3 has a check of its own that passes."""
    real = tmp_path / "sort-me"
    real.mkdir(exist_ok=True)
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setattr(j2ft, "MAX_TURNS", 200)
    package = sys.modules[j2ft.__name__.rpartition(".")[0]]      # rehydrate imports J2 from its package: this module's copy
    monkeypatch.setattr(package, "j2", j2ft)
    monkeypatch.setattr(package, "j2_types", j2ft.j2_types)
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261201-{name}01-0c75")
    run.mock_deliverables, run.budget, begin = ["prd", FT, "website"], 900, run._begin_stage

    def stage(kind, base):
        begin(kind, base)
        if kind == FT:
            run.goal, run.stamped = {"statement": "x", "done_when": list(SORT_DONE_WHEN)}, True
            reg, refused, _ = run._register(sort_proposals(str(real), fix=True))
            assert [w["id"] for w in reg] == ["W-12"] and not refused, refused
            done(run, reg)
            os.makedirs(run._out_dir(), exist_ok=True)
            (Path(run._out_dir()) / "sort_files.py").write_text(script)
            p31_audit(run)
            assert run._real_run_next({})
    run._begin_stage = stage
    say(run, CAMPUS_DOCS + f" And a script to run on {real}, and a website.")
    assert run.stage_kind == "website" and [r["workflow"] for r in receipts(run)] == ["W-12"], (run.stage_kind, run.outcome)
    return run


def follow_up(j2ft, tmp_path, run, name="1208"):
    nxt = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261201-{name}01-0c75")
    nxt.rehydrate(run.dir)
    return nxt


APP_LINE = f"{FT.upper()} W-12's real run did not pass"


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
@pytest.mark.parametrize("ok", [True, False])
def test_p54_run_a_follow_up_does_not_take_an_earlier_stages_real_run_for_the_last_stage(j2ft, tmp_path, monkeypatch, ok):
    run = app_chain(j2ft, tmp_path, monkeypatch, P31_OK if ok else "import sys\nsys.exit(1)\n")
    assert str(run.outcome).startswith("Done: " if ok else "Done with open items: ") and (APP_LINE in run.outcome) is not ok, run.outcome
    nxt = follow_up(j2ft, tmp_path, run)
    ids, past, open_, n = [w["id"] for w in nxt.workflows], [w["id"] for w in nxt.past_workflows], nxt._real_run_open(), len(nxt.audits)
    say(nxt, "Make the heading bigger")
    assert not nxt.error and len(nxt.audits) > n and all(r["pass"] for r in nxt.audits[-1]["results"]), (nxt.outcome, nxt.audits[-1]["results"])
    assert open_ == [] and nxt._real_rows() == []      # W-12 is not the website's
    assert ids == [w["id"] for w in run.workflows] and past == [w["id"] for w in run.past_workflows] and past[-1] == "W-12"
    assert str(nxt.outcome).startswith("Done: " if ok else "Done with open items: ") and nxt.outcome.count("real run") == (0 if ok else 1), nxt.outcome
    assert (APP_LINE in nxt.outcome) is not ok      # the app's own failure is still said, by its stage


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_run_a_follow_up_never_passes_an_item_on_an_earlier_stages_receipt(j2ft, tmp_path, monkeypatch):
    run = app_chain(j2ft, tmp_path, monkeypatch, P31_OK)
    item, own = run.goal["done_when"][2], run.workflows[0]      # made up: the website's item 3 is decided by a real run, whose workflow failed
    run.goal["item_checks"][item] = {"type": "real-run"}
    own.update(status="failed", real_run={"checks": [3]})
    run.save("goal.json", run.goal)
    run.save("workflows.json", run.workflows)
    nxt = follow_up(j2ft, tmp_path, run)
    rows = passing_rows(nxt.goal["done_when"])
    nxt._item_check_gate(rows, nxt.sites[-1], {})
    assert [r["pass"] for r in rows] == [True, True, False], rows
    assert nxt._real_run_receipt(item) == (None, None) and nxt._real_run_open() == [f"{own['id']}'s real run has not run"]


@pytest.mark.usefixtures("old_chain")      # P56 (D472): the chain machinery of an old run
def test_p54_run_a_follow_up_keeps_only_check_rows_in_memory(j2ft, tmp_path, monkeypatch):
    """A real run's row has no atom: a follow-up's first build or ruling stopped on it (KeyError)."""
    run = app_chain(j2ft, tmp_path, monkeypatch, P31_OK)
    nxt = follow_up(j2ft, tmp_path, run)
    assert nxt.receipts == run.receipts != [] and receipts(nxt) == receipts(run)


def test_p54_run_two_done_workflows(folder_run):
    run = folder_run()
    run.workflows.append({**run.workflows[0], "id": "W-2", "name": "Rewrite the test", "covers_text": [TEST], "covers": [2]})
    reg, refused, _ = run._register([folder_run.check(run)])
    assert [w["id"] for w in reg] == ["W-3"] and not refused, refused


@pytest.mark.parametrize("status,why", [("running", "it is running and can't be superseded or replaced"),
                                        ("held", "it is held and not built, so supersede it"), ("registered", "it is registered and not built")])
def test_p54_run_running_held_own_covers(folder_run, status, why):
    run = folder_run()
    run.workflows[0]["status"] = status
    reg, refused, _ = run._register([folder_run.check(run)])
    assert not reg and why in refused[0], refused
    run.workflows[0]["status"] = "done"
    reg, refused, _ = run._register([{**folder_run.check(run, fixes=()), "covers": [2], "parts": ["agent_file"]}])
    assert not reg and "take it out of covers and keep it in real_run checks" in refused[0], refused


def test_p54_run_every_other_registration_test_stays(folder_run, tmp_path):
    for over, why in (({"folder": str(tmp_path / "elsewhere")}, "real_run"), ({"expect": None}, "real_run expect"), ({"checks": [9]}, "not a done-when item"),
                      ({"checks": []}, "real_run checks is empty"), ({"hosts": ["not a host!"]}, "host"),
                      ({"secret_files": {"KEY": str(tmp_path / "none")}}, "secret")):
        run = folder_run()
        reg, refused, _ = run._register([folder_run.check(run, **over)])
        assert not reg and why in str(refused), (over, refused)


# the latest receipt decides (FR-63, 65, 68 to 71)
def two_real_runs(p31, script=P31_OK):
    go, real = p31
    run = go(script)
    run.goal["charter_items"] = list(SORT_DONE_WHEN)
    run.goal["item_checks"] = {SORT_DONE_WHEN[0]: chk("file-exists", "sort_files.py", True), SORT_DONE_WHEN[1]: chk("file-exists", "sort_files.py", True),
                               SORT_DONE_WHEN[2]: {"type": "real-run"}}
    for w in run.workflows:
        w["item_status"] = {SORT_DONE_WHEN[0]: {"status": "built", "reason": ""}, SORT_DONE_WHEN[1]: {"status": "built", "reason": ""}}

    def second(checks=(3,)):
        p = {**sort_proposals(real, fix=True)[0], "revises": "W-1", "parts": ["fix"], "name": "Build it again"}
        p["real_run"] = {**p["real_run"], "checks": list(checks)}
        p["covers"] = [1] if 1 not in checks else []
        reg, refused, _ = run._register([p])
        assert [w["id"] for w in reg] == ["W-2"] and not refused, refused
        done(run, reg)
        return reg[0]
    return run, second


ITEM3 = SORT_DONE_WHEN[2]


def blocked_row(run):
    """(the gate's verdict on item 3, _real_run_open's lines)"""
    return audited(run)[ITEM3]["verdict"], run._real_run_open()


def test_p54_run_a_later_failure_is_not_hidden(p31, j2ft, monkeypatch):
    run, second = two_real_runs(p31)
    run._real_run_next({})
    assert blocked_row(run) == ("PASS", [])
    second()
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(RUN_RESULTS["exit 1"]))
    assert run._real_run_next({})
    verdict, lines = blocked_row(run)
    assert verdict == "BLOCKED_BY_EVIDENCE" and len(lines) == 1 and lines[0].startswith("W-2's real run did not pass"), (verdict, lines)
    assert str(run.outcome).startswith("Done with open items: W-2's real run did not pass"), run.outcome


def test_p54_run_a_later_run_not_judged_is_not_hidden(p31, j2ft, monkeypatch):
    run, second = two_real_runs(p31)
    run._real_run_next({})
    os.remove(Path(second()["real_run"]["folder"]) / "done.txt")

    def stop(*a, **k):
        raise j2ft.llm.BudgetReached(1.0, 1.0, 0.1)
    monkeypatch.setattr(run, "call", stop)
    with pytest.raises(j2ft.llm.BudgetReached):
        run._real_run_next({})
    verdict, lines = blocked_row(run)
    assert verdict == "BLOCKED_BY_EVIDENCE" and "budget reached" in lines[0], (verdict, lines)
    monkeypatch.undo()      # after a raise only the judging is done again: the command does not run twice
    n = len([r for r in receipts(run) if r["workflow"] == "W-2"])
    monkeypatch.setenv("J2_SANDBOX", "0")
    assert run._real_run_next({}) and len(receipts(run)) == n + 2 and blocked_row(run) == ("PASS", [])


@pytest.mark.parametrize("late", [dict(exit=1, audit=None), dict(audit="NEEDS_REVISION"), dict(audit="NEEDS_REVISION", not_judged="budget reached"),
                                  dict(ran=False, exit=None, audit=None), dict(audit=None, **{"audit_": 1})])
def test_p54_run_copied_rows_a_later_failure_is_not_hidden(p31, late):
    """A follow-up has only the copied rows, no memory of the run that made them."""
    run, second = two_real_runs(p31)
    second()
    add_row(run, "W-1", [3])
    late = dict(late)
    no_finding = late.pop("audit_", None)
    if no_finding:
        late["audit"] = None
    add_row(run, "W-2", [3], **late)
    if no_finding:      # Audit's verdicts are there, none of them for this item
        rows = receipts(run)
        rows[-1]["audit"] = {"1": {"verdict": "PASS", "evidence": "x"}}
        (Path(run.dir) / "receipts.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
    verdict, lines = blocked_row(run)
    assert verdict == "BLOCKED_BY_EVIDENCE" and lines and lines[0].startswith("W-2's real run did not pass"), (verdict, lines)
    add_row(run, "W-1", [3], audit=None)      # an old row without Audit's verdicts (before P33) that exited 0 passes, and it is the latest
    assert blocked_row(run) == ("PASS", [])


def test_p54_run_later_pass_wins_and_starts_by_itself(p31):
    run, second = two_real_runs(p31, P31_FAIL)
    audited(run)
    run._identity_audit({})
    assert [(r["workflow"], r["exit"]) for r in receipts(run)] == [("W-1", 2)] and blocked_row(run)[0] == "BLOCKED_BY_EVIDENCE"
    second()
    (Path(run._out_dir()) / "sort_files.py").write_text(P31_OK)
    audited(run)
    assert run.audits[-1]["after_real_run"] == [ITEM3]      # W-2's run is still to come
    run._identity_audit({})
    assert [r["workflow"] for r in receipts(run)] == ["W-1", "W-2"] and blocked_row(run) == ("PASS", [])
    assert str(run.outcome).startswith("Done:"), run.outcome


def test_p54_run_a_failed_workflow_with_no_receipt_does_not_hold_the_item(p31):
    run, second = two_real_runs(p31)
    run._real_run_next({})
    second()["status"] = "failed"
    assert run._real_run_items(pending=True) == [] and blocked_row(run) == ("PASS", [])


@pytest.mark.parametrize("first_fails", [True, False])
def test_p54_run_writes_only_its_own_rows(p31, j2ft, monkeypatch, first_fails):
    run, second = two_real_runs(p31)
    item2 = SORT_DONE_WHEN[1]      # no workflow covers it
    run.goal["item_checks"][item2] = {"type": "real-run"}
    w2 = second(checks=(2,))
    results = {"W-1": RUN_RESULTS["exit 1"] if first_fails else None, "W-2": None if first_fails else RUN_RESULTS["exit 1"]}
    orig = j2ft.real_run
    monkeypatch.setattr(j2ft, "real_run", lambda d, rr, *a, **k: dict(results["W-1" if rr["checks"] == [3] else "W-2"] or {}) or orig(d, rr, *a, **k))
    audited(run)
    run._real_run_once(run.workflows[0])
    for f in Path(w2["real_run"]["folder"]).glob("done.txt"):
        f.unlink()      # W-2 makes it again
    mid = dict(next(x for x in run.audits[-1]["results"] if x["criterion"] == ITEM3))
    run._real_run_once(w2)
    rows = {x["criterion"]: x for x in run.audits[-1]["results"]}
    assert rows[ITEM3] == mid and mid["pass"] is not first_fails, rows[ITEM3]
    assert rows[item2]["pass"] is first_fails and "(W-2)" in rows[item2]["note"]


def test_p54_run_once_and_no_answer(folder_run):
    run = folder_run()
    reg, refused, _ = run._register([folder_run.check(run)])
    if not reg:      # before this change it did not register: the guard is about the limits, so the real run is put there
        run.workflows.append({"id": "W-2", "name": "Check", "status": "done", "cycle": 1, "real_run": folder_run.check(run)["real_run"]})
    run._wf("W-2")["status"] = "done"
    add_row(run, "W-2", [2], exit=1, audit=None)
    assert run._real_run_next({}) is False and len(receipts(run)) == 1
    hears(run, "It ran fine, I saw it", {"decision": "continue", "confirmed": [{"item": 2, "fact": "it ran"}]})
    assert run.goal.get("confirmed_facts") == [] and "Not taken from the answer" in texts(run)


OWN = "have a check of their own"


def test_p54_run_prompts(folder_run, p31, monkeypatch):
    run = folder_run()
    reg, refused, _ = run._register([folder_run.check(run)])
    assert reg, refused
    note = run._real_run_note()
    assert OWN in note and "are decided only by" not in note and "2" in note
    seen = []
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: seen.append(task) or {"findings": []})
    run._judge_real_run(reg[0], {"output": "x"}, {}, [TEST], None)
    assert "code runs that check separately" in seen[0] and reg[0]["real_run"]["why"] in seen[0]
    # a real-run item's prompts are what they were
    other, _ = two_real_runs(p31)
    monkeypatch.setattr(other, "call", lambda fn, fmt, task, *a, **k: seen.append(task) or {"findings": []})
    other._judge_real_run(other.workflows[0], {"output": "x"}, {}, [ITEM3], None)
    assert "separately" not in seen[1] and OWN not in other._real_run_note()
    assert other._real_run_note().startswith("PLANNED REAL RUN: done-when items 3 are decided only by the real run's receipt. Code runs it once, "
                                             "when everything else is workable; no workflow")


def test_p54_run_never_a_warning_pass(folder_run, p31):
    run = folder_run()
    run.workflows.append({"id": "W-2", "name": "Check", "status": "done", "cycle": 1, "real_run": {"checks": [1, 2]}})
    run.goal["item_checks"] = {FILE: {"type": "real-run", "target": None}, TEST: chk("test-passed", "")}
    add_row(run, "W-2", [1, 2], exit=1, audit=None)
    rows = audited(run)
    assert rows[FILE]["verdict"] == rows[TEST]["verdict"] == "BLOCKED_BY_EVIDENCE", rows


def test_p54_run_q4_a_failed_receipt_fails_an_item_whose_own_check_passes(folder_run, j2ft, monkeypatch):
    """Q-4, settled (there is no switch): the row, the outcome's line and the next audit's gate all follow the receipt."""
    run = folder_run()
    reg, refused, _ = run._register([folder_run.check(run)])
    done(run, reg)
    assert audited(run)[TEST]["verdict"] == "PASS"
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(RUN_RESULTS["exit 1"]))
    run._identity_audit({})
    row = next(x for x in run.audits[-1]["results"] if x["criterion"] == TEST)
    assert row["pass"] is False and len(run._real_run_open()) == 1 and audited(run)[TEST]["verdict"] == "BLOCKED_BY_EVIDENCE"


FAILING_TEST = "import sys\nsys.exit(1)\n"


def checked_run(folder_run, **k):
    """folder_run with W-2, a done real-run workflow that checks the test's item."""
    run = folder_run(**k)
    reg, refused, _ = run._register([folder_run.check(run)])
    assert [w["id"] for w in reg] == ["W-2"] and not refused, refused
    done(run, reg)
    return run


def test_p54_run_a_passing_receipt_never_changes_a_row_whose_own_check_failed(folder_run):
    """FR-64 (review R1-3)."""
    run = checked_run(folder_run, test=FAILING_TEST)
    before = dict(audited(run)[TEST])
    run._real_run_once(run._wf("W-2"))
    assert receipts(run)[0]["exit"] == 0 and receipts(run)[0]["audit"]["2"]["verdict"] == "PASS"
    assert next(x for x in run.audits[-1]["results"] if x["criterion"] == TEST) == before and before["verdict"] == "BLOCKED_BY_EVIDENCE"


def audit_passes(run, monkeypatch, conds=()):
    """Audit's own turn with every item and rubric row passed, and these necessary conditions."""
    monkeypatch.setattr(run, "_audit_doc", lambda site, crit: (
        {"say": "", "findings": [{"id": f"F-{i}", "item": i, "criterion": c, "verdict": "PASS", "severity": "low", "confidence": "high",
                                  "evidence": "e"} for i, c in enumerate(crit, 1)],
         "rubric": [{"id": n, "verdict": "PASS", "evidence": "e"} for n, _ in run.out["rubric"]]},
        {"output": run.output, "conditions": list(conds), "read": "r"}))
    run._turn_audit({})


@pytest.mark.parametrize("own,verdict,blocked", [(True, "PASS", False), (True, "NEEDS_REVISION", False), (True, "exit 1", False),
                                                 (False, "PASS", False), (False, "PASS", True), (False, "PASS", "withdrawn"), (False, "PASS", "rubric"), (False, "NEEDS_REVISION", False)])
def test_p54_run_all_pass_follows_the_rows_a_receipt_decides(folder_run, j2ft, monkeypatch, own, verdict, blocked):
    """Audit's own turn, then the receipt: audits.json never says all pass over a failed row, nor the other way round, unless a
    necessary condition blocks."""
    run = checked_run(folder_run)
    run.cycle = 1
    if not own:
        run.goal["item_checks"][TEST] = {"type": "real-run", "target": None}
    conds = [{"id": "X-1", "text": "c", "check": "x", "severity": "fail", "met": False, "evidence": "e", "source": "s"}] if blocked in (True, "withdrawn") else []
    audit_passes(run, monkeypatch, conds)
    assert run.audits[-1]["all_pass"] is (own and not blocked) and len(run.audits[-1]["results"]) == 2
    if blocked == "withdrawn":      # a settled dispute leaves the conditions out (D430's reading of all_pass)
        run.audits[-1]["extra_issues"] = [{**run.audits[-1]["results"][0], "id": "F-9", "item": None, "criterion": "z", "pass": True, "verdict": "WITHDRAWN"}]
        blocked = False
    if blocked == "rubric":
        run.audits[-1]["rubric"] = [{"id": "D-1", "criterion": "c", "verdict": "NEEDS_REVISION", "pass": False, "severity": "low", "note": "n"}]
    if verdict == "exit 1":
        monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(RUN_RESULTS["exit 1"]))
    real = run._judge_real_run
    monkeypatch.setattr(run, "_judge_real_run", lambda *a: {t: (verdict == "PASS", "e") for t in real(*a)})
    run._real_run_once(run._wf("W-2"))
    saved = json.loads((Path(run.dir) / "audits.json").read_text())
    row = next(x for x in saved[-1]["results"] if x["criterion"] == TEST)
    assert row["pass"] is (verdict == "PASS") and saved[-1]["all_pass"] is (verdict == "PASS" and not blocked), saved[-1]
    if not conds and not blocked:
        check_record("audits.json", saved)


@pytest.mark.parametrize("own", [True, False])
@pytest.mark.parametrize("case", ["exit 1", "did not start", "unjudged"])
def test_p54_run_a_failed_receipts_audit_is_a_valid_record_and_never_passes(folder_run, j2ft, monkeypatch, case, own):
    """The row of a receipt without Audit's verdict is the library's word for a failing row, and stays failing at the next audit; a
    run not judged yet decides no row, and is open."""
    run = checked_run(folder_run)
    run.cycle = 1
    if not own:
        run.goal["item_checks"][TEST] = {"type": "real-run", "target": None}
    audit_passes(run, monkeypatch)
    before = next(dict(x) for x in run.audits[-1]["results"] if x["criterion"] == TEST)
    if case in RUN_RESULTS:
        monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(RUN_RESULTS[case]))
        run._real_run_once(run._wf("W-2"))
    else:
        def stop(*a, **k):
            raise j2ft.llm.BudgetReached(1.0, 1.0, 0.1)
        monkeypatch.setattr(run, "_judge_real_run", stop)
        with pytest.raises(j2ft.llm.BudgetReached):
            run._real_run_once(run._wf("W-2"))
    saved = json.loads((Path(run.dir) / "audits.json").read_text())
    check_record("audits.json", saved)
    row = next(x for x in saved[-1]["results"] if x["criterion"] == TEST)
    if case == "unjudged":
        assert row == before and (own or not row["pass"])
    else:
        assert (row["pass"], row["verdict"]) == (False, "NEEDS_REVISION") and RUN_RESULTS[case]["evidence"] in row["note"]
        assert not saved[-1]["all_pass"]
    assert run._real_run_open() and run._real_run_receipt(TEST)[1] is False
    assert audited(run)[TEST]["pass"] is False      # Audit passes it, the receipt does not


def test_p54_run_audits_own_turn_keeps_a_failing_own_check_in_the_workable_decision(folder_run, j2ft):
    """FR-65 (review R1-4), through _turn_audit itself: the item is not left to the pending real run, which does not start."""
    run = checked_run(folder_run, test=FAILING_TEST)
    run._turn_audit({})
    last = run.audits[-1]
    assert "after_real_run" not in last and TEST in json.dumps(j2ft.workable(last)), last
    run._identity_audit({})
    assert receipts(run) == [] and not str(run.outcome).startswith("Done")


def test_p54_run_a_replacement_on_an_own_check_item_starts_by_itself(folder_run, j2ft, monkeypatch):
    """FR-71 (review R1-5): W-2's receipt failed, W-3 replaces it: the older receipt does not block the item while W-3's run is to come."""
    run = checked_run(folder_run)
    audited(run)
    real = j2ft.real_run
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(RUN_RESULTS["exit 1"]))
    run._identity_audit({})
    assert audited(run)[TEST]["verdict"] == "BLOCKED_BY_EVIDENCE"
    monkeypatch.setattr(j2ft, "real_run", real)
    reg, refused, _ = run._register([{**folder_run.check(run, name="Check it again"), "revises": "W-2"}])
    assert [w["id"] for w in reg] == ["W-3"] and not refused, refused
    done(run, reg)
    assert audited(run)[TEST]["verdict"] == "PASS" and run._real_run_open()      # "Done:" still waits for W-3
    run._identity_audit({})
    assert [r["workflow"] for r in receipts(run)] == ["W-2", "W-3"] and str(run.outcome).startswith("Done:"), run.outcome


def test_p54_run_a_pending_real_run_does_not_hide_a_blocked_own_check_item(folder_run):
    """FR-65 (review R1-7): the builder set the item blocked; its real run is still to come."""
    run = checked_run(folder_run)
    assert run._real_run_pending()
    run.workflows[0]["item_status"][TEST] = {"status": "blocked", "reason": "the mailbox key"}
    assert run._blocked_items() == [TEST] and any("the mailbox key" in x for x in run._open_items())


# ---------------------------------------------------------------------------------------------- bug 4, D2: the finding becomes the item (FR-80 to FR-85)
LIVE = "R29, R42: access verified in the real folder, with one real file shown"


def with_finding(run, n=1, **over):
    """The latest audit files n extra issues with no item (F-3, F-4, ...)."""
    audited(run)
    run.audits[-1]["extra_issues"] = [{"id": f"F-{3 + i}", "verdict": "BLOCKED_BY_EVIDENCE", "criterion": LIVE if i == 0 else f"{LIVE} ({i})",
                                       "note": "not run", **over} for i in range(n)]
    return run


def test_p54_item_message_229(folder_run):
    run = with_finding(folder_run())
    reg, refused, _ = run._register([folder_run.check(run, checks=(2,), fixes=("F-3", "F-2"))])
    assert reg and not refused, refused
    assert run.goal["done_when"] == [FILE, TEST, LIVE] and run.goal["charter_items"] == [FILE, TEST, LIVE]
    assert run.goal["item_checks"][LIVE] == {"type": "real-run", "target": None} and reg[0]["real_run"]["checks"] == [3]
    assert json.loads((Path(run.dir) / "goal.json").read_text())["done_when"][-1] == LIVE
    assert sum("item 3 was added" in m["text"] and "F-3" in m["text"] and "2" in m["text"] for m in run.chat) == 1, texts(run)
    assert [e for e in run.events if "F-3" in json.dumps(e) and e["type"] == "item_added"]
    done(run, reg)
    audited(run, failing=[LIVE])
    run._identity_audit({})
    assert str(run.outcome).startswith("Done:") and [r["checks"] for r in receipts(run)] == [[3]], run.outcome
    assert audited(run)[TEST]["verdict"] == "PASS"


@pytest.mark.parametrize("ok", [True, False])
def test_p54_item_message_242(folder_run, j2ft, monkeypatch, ok):
    run = with_finding(folder_run())
    reg, refused, _ = run._register([folder_run.check(run, checks=(), fixes=("F-3",))])
    assert reg and not refused and reg[0]["real_run"]["checks"] == [3], refused
    done(run, reg)
    if not ok:
        monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(RUN_RESULTS["exit 1"]))
    audited(run, failing=[LIVE])
    assert run._real_run_pending()
    run._identity_audit({})
    assert len(receipts(run)) == 1 and str(run.outcome).startswith("Done:" if ok else "Done with open items:"), run.outcome
    assert audited(run)[LIVE]["pass"] is ok


def test_p54_item_nothing_qualifies_or_two(folder_run):
    for n, over, fixes in ((0, {}, ("F-3",)), (1, {"verdict": "PASS_WITH_WARNING"}, ("F-3",)), (1, {"verdict": "PASS"}, ("F-3",)),
                           (1, {"criterion": " "}, ("F-3",)), (1, {"criterion": TEST}, ("F-3",)), (1, {}, ("F-2",)), (2, {}, ("F-3", "F-4"))):
        run = with_finding(folder_run(), n, **over)
        reg, refused, _ = run._register([folder_run.check(run, checks=(), fixes=fixes)])
        assert not reg and "real_run checks" in refused[0], (n, over, refused)
        assert run.goal["done_when"] == [FILE, TEST] and LIVE not in run.goal["item_checks"]


def test_p54_item_only_the_latest_audits_findings_count(folder_run):
    """FR-80 (review R1-6)."""
    run = with_finding(folder_run())
    audited(run)      # a later audit files no such finding
    reg, refused, _ = run._register([folder_run.check(run, checks=(), fixes=("F-3",))])
    assert not reg and "real_run checks is empty" in refused[0] and run.goal["done_when"] == [FILE, TEST], refused
    run = folder_run()
    audited(run)      # the first audit files none, the latest one does
    reg, refused, _ = with_finding(run)._register([folder_run.check(run, checks=(), fixes=("F-3",))])
    assert reg and not refused and run.goal["done_when"] == [FILE, TEST, LIVE], refused


def test_p54_item_the_requester_dropped_is_not_added_back(folder_run):
    """FR-80 (review R1-6): the finding's words are an item that was left out."""
    run = with_finding(folder_run())
    run.goal["charter_items"] = [FILE, TEST, LIVE]
    reg, refused, _ = run._register([folder_run.check(run, checks=(), fixes=("F-3",))])
    assert not reg and "real_run checks is empty" in refused[0] and run.goal["done_when"] == [FILE, TEST], refused


def test_p54_item_a_refusal_names_the_way_on_and_two_findings_are_named(folder_run):
    run = with_finding(folder_run(), 2)
    _, refused, _ = run._register([folder_run.check(run, checks=(), fixes=("F-3", "F-4"))])
    assert "F-3" in refused[0] and "F-4" in refused[0] and "one" in refused[0], refused
    run = with_finding(folder_run())
    _, refused, _ = run._register([folder_run.check(run, checks=(), fixes=("F-2",))])
    assert "real_run checks is empty" in refused[0] and "fixes" in refused[0], refused


def test_p54_item_bad_folder_expect_secret_host(folder_run, tmp_path):
    for over in ({"folder": str(tmp_path / "elsewhere")}, {"expect": None}, {"hosts": ["not a host!"]}, {"secret_files": {"KEY": str(tmp_path / "none")}}):
        run = with_finding(folder_run())
        reg, refused, _ = run._register([folder_run.check(run, checks=(), fixes=("F-3",), **over)])
        assert not reg and run.goal["done_when"] == [FILE, TEST] and run.goal["charter_items"] == [FILE, TEST], (over, refused)
        assert LIVE not in run.goal["item_checks"]


def test_p54_item_a_real_run_items_own_number_is_not_taken_over(folder_run):
    """FR-80 is for empty checks or covered own-check items only: a proposal that checks an item nothing covers adds nothing."""
    run = with_finding(folder_run(covers=(FILE,)))
    reg, refused, _ = run._register([folder_run.check(run, checks=(2,), fixes=("F-3",))])
    assert reg and reg[0]["real_run"]["checks"] == [2] and run.goal["done_when"] == [FILE, TEST], refused


def test_p54_item_is_never_added_twice(folder_run):
    run = with_finding(folder_run())
    reg, _, _ = run._register([folder_run.check(run, checks=(), fixes=("F-3",)), folder_run.check(run, name="Again", checks=(), fixes=("F-3",))])
    assert len(reg) == 1 and run.goal["done_when"] == [FILE, TEST, LIVE]


def agent_calls(run, monkeypatch, identity=None):
    """Every model call is its mock (Identity's is this reply); the list of (agent, task)."""
    calls = []

    def call(fn, fmt, task, mock, *a, **k):
        calls.append((fn, task))
        return copy.deepcopy(identity) if fn == "identity" and identity is not None else json.loads(mock())
    monkeypatch.setattr(run, "call", call)
    return calls


def test_p54_item_work_a_new_audit_makes_right_registers(folder_run, monkeypatch):
    """The merge with P52 (D468): the finding rule reads the latest audit, so the refused work is sent on once that audit has the one
    finding it lacked, and never sent to Identity's edit or left unbuilt instead; asked about already or not."""
    for asked in (False, True):
        run = with_finding(folder_run(), 2)
        run.cycle = 1
        calls = agent_calls(run, monkeypatch, {"edits": []})
        mk = lambda: folder_run.check(run, checks=(), fixes=("F-3", "F-4"))
        run._drop_identical([mk()])
        run._agree([mk()])
        assert run._drop_identical([mk()])[1] and len(calls) == 1      # nothing changed: P52's rule holds
        if asked:
            run.rejects_asked.add(json.dumps([["real_run_checks", []], run._row_line(mk())]))
        with_finding(run, 1)
        keep, same, _ = run._drop_identical([mk()])
        assert keep and not same and len(calls) == 1 and not run._parked_lines()
        run._agree(keep)
        assert run.goal["done_when"] == [FILE, TEST, LIVE] and run.workflows[-1]["status"] == "registered", run.rejections


@pytest.mark.parametrize("n,over", [(2, {}), (1, {"completion_check": ""})])
def test_p54_item_a_new_audit_that_changes_nothing_for_it_never_resubmits_it(folder_run, monkeypatch, n, over):
    """The other half: two findings in every audit, or the one finding and another rule's refusal; nothing built. P52's count: the
    validator once, then Identity each time."""
    run = with_finding(folder_run(), n)
    run.cycle = 1
    calls = agent_calls(run, monkeypatch, {"edits": []})
    for i in range(6):
        keep, same, _ = run._drop_identical([{**folder_run.check(run, checks=(), fixes=("F-3", "F-4")), **over}])
        assert bool(keep) is (i == 0), i
        if keep:
            run._agree(keep)
        with_finding(run, n)
    assert len(run.rejections) == 1 and len(calls) == 5


def test_p54_item_a_finding_that_was_there_already_is_no_change(folder_run, monkeypatch):
    """Refused because another row of the batch (refused too) covers its item. Audits lose and find the finding in turn: the first that
    finds it is the one change, whatever comes after."""
    for first, sent in ((1, 1), (0, 2)):
        run = with_finding(folder_run(), first)
        run.cycle, seen = 1, 0
        agent_calls(run, monkeypatch, {"edits": []})
        real, other = folder_run.check(run, checks=(2,), fixes=("F-3",)), {**folder_run.check(run, name="Cover it"), "covers": [2], "completion_check": ""}
        other["real_run"] = {**other["real_run"], "checks": [1]}
        for i in range(8):
            keep, _, _ = run._drop_identical([copy.deepcopy(real), copy.deepcopy(other)])
            seen += any(w["name"] == real["name"] for w in keep)
            run._register(keep + [copy.deepcopy(other)] * (len(keep) == 1) if keep else [])
            assert len(run.workflows) == 1
            with_finding(run, (first + i + 1) % 2)
        assert seen == sent, (first, seen)


# ---- where P54 meets P52 (D468): a repeated rejection, and work left unbuilt
def test_p54_run_a_real_run_over_finished_work_is_no_repeat(folder_run, monkeypatch):
    run = folder_run()
    audited(run)
    calls = agent_calls(run, monkeypatch)
    for i in range(2):
        keep, same, ask = run._drop_identical([folder_run.check(run, name=f"Check {i}")])
        assert keep and not same and not ask
        run._agree(keep)
        assert run.repeat_rejected == [] and run.workflows[-1]["status"] == "registered" and not run.rejections
        run.workflows[-1]["status"] = "done"
    assert not [t for _, t in calls if "SAME PROBLEM" in t]


def test_p54_run_a_conflict_with_a_running_workflow_twice_is_identitys(folder_run, monkeypatch):
    run = folder_run()
    audited(run)
    run.workflows[0]["status"] = "running"
    calls = agent_calls(run, monkeypatch, {"edits": [{"field": "real_run.checks", "value": [1]}], "why": "w", "plain": ""})
    run._agree([folder_run.check(run)])
    assert run.rejections[-1]["key"][0] == "real_run_checks"
    run._agree([folder_run.check(run, name="Again")])
    assert [t for _, t in calls if "SAME PROBLEM" in t]


def test_p54_run_a_conflict_with_a_running_workflow_ends_when_it_is_done(folder_run, monkeypatch):
    run = folder_run()
    audited(run)
    run.workflows[0]["status"] = "running"
    agent_calls(run, monkeypatch, {"edits": []})
    run._drop_identical([folder_run.check(run)])
    run._agree([folder_run.check(run)])
    run.workflows[0]["status"] = "done"
    keep, same, _ = run._drop_identical([folder_run.check(run)])
    assert keep and not same
    run._agree(keep)
    assert run.workflows[-1]["status"] == "registered" and run.workflows[-1]["real_run"]["checks"] == [2]


def test_p54_run_a_parked_run_over_an_own_check_item_is_not_waited_for_but_named(folder_run, monkeypatch):
    run = checked_run(folder_run)
    run.cycle = run.workflows[1]["cycle"] = 1
    run.workflows[1]["status"] = "held"
    run._park(run._wf("W-2"), "x")
    assert run._real_run_pending() == [] and run._parked_items() == {}
    assert run._real_run_open() == ["W-2's real run has not run"] and run._parked_lines()
    audited(run)
    agent_calls(run, monkeypatch)
    run._identity_audit({})
    assert run.outcome.startswith("Done with open items") and "not built" in run.outcome and receipts(run) == [], run.outcome
    check_record("workflows.json", run.workflows[1:])


def test_p54_run_a_parked_replacement_leaves_the_older_receipt_deciding(folder_run, j2ft, monkeypatch):
    run = checked_run(folder_run)
    audited(run)
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(RUN_RESULTS["exit 1"]))
    run._real_run_once(run._wf("W-2"))
    reg, refused, _ = run._register([{**folder_run.check(run, name="Check it again"), "revises": "W-2"}])
    assert reg and not refused
    assert audited(run)[TEST]["pass"] is True      # W-3's run is still to come
    run._park(reg[0], "x")
    assert audited(run)[TEST]["verdict"] == "BLOCKED_BY_EVIDENCE" and run._real_run_pending() == []


def test_p54_item_a_findings_item_whose_run_is_parked_blocks_done(folder_run):
    run = with_finding(folder_run())
    run.cycle = 1
    reg, _, _ = run._register([folder_run.check(run, checks=(), fixes=("F-3",))])
    run._park(reg[0], "x")
    assert run._real_run_pending() == [] and run._parked_items() == {LIVE: "x"} and LIVE in run._blocked_items()
    audited(run, failing=[LIVE])
    run._identity_audit({})
    assert not run.outcome.startswith("Done:") and "not built" in run.outcome, run.outcome


def test_p54_item_two_findings_twice_is_settled_and_the_edit_adds_the_item(folder_run, monkeypatch):
    run = with_finding(folder_run(), 2)
    run.cycle = 1
    agent_calls(run, monkeypatch, {"edits": [{"field": "fixes", "value": ["F-3"]}], "why": "w", "plain": ""})
    mk = lambda name: folder_run.check(run, name=name, checks=(), fixes=("F-3", "F-4"))
    run._agree([mk("a")])
    assert run.goal["done_when"] == [FILE, TEST]
    run._agree([mk("b")])
    assert run.goal["done_when"] == [FILE, TEST, LIVE] and run.workflows[-1]["real_run"]["checks"] == [3]
    check_record("workflows.json", run.workflows[1:])


def test_p54_item_the_files_it_leaves_are_valid_records(folder_run):
    run = with_finding(folder_run())
    run.cycle = 1
    reg, _, _ = run._register([folder_run.check(run, checks=(2,), fixes=("F-3", "F-2"))])
    done(run, reg)
    audited(run, failing=[LIVE])
    run._identity_audit({})
    check_record("workflows.json", run.workflows[1:])
    rows = (Path(run.dir) / "receipts.jsonl").read_text().splitlines()
    assert rows
    for line in rows:
        check_record("receipts.jsonl", json.loads(line))
    check_record("stage-prd.json", {"stage": "prd", "goal": {}, "audits": [], "sections": [], "workflows": ["W-1"], "blocked": ["x"]})
    check_record("deliverables.json", {"plan": {"sends": ["send_email"]}})
    with pytest.raises(RecordRejected) as no:      # the made-up charter has a statement and its items only
        check_record("goal.json", run.goal)
    assert not [w for w in ("done_when", "item_checks", "charter_items") if w in str(no.value)], no.value


def test_p54_item_same_number_as_the_finding(folder_run, j2ft, monkeypatch):
    run = with_finding(folder_run())      # the finding is F-3 and the new item will be 3
    run.workflows.append({"id": "W-2", "name": "An earlier fix", "status": "done", "cycle": 1, "cost": 1, "charged": True, "covers_text": [], "fixes": ["F-3"],
                          "atoms": [], "section": "W-2", "item_status": {}})
    reg, refused, _ = run._register([folder_run.check(run, checks=(), fixes=("F-3",))])
    assert reg and run.goal["done_when"][-1] == LIVE, refused
    assert run._owned_items(run.workflows[1]) == [] and run._owned_items(reg[0]) == []
    monkeypatch.setattr(j2ft, "RATES", {"agent_file": 4, "fix": 2})
    rows = passing_rows(run.goal["done_when"])
    run._flag_unpaid(rows)
    assert not rows[2].get("unpaid") and rows[2]["verdict"] == "PASS", rows[2]
    _, extras = run._audit_findings([{"id": "F-3", "item": 99, "criterion": "Another thing", "verdict": "FAIL", "evidence": "x", "note": "x"}],
                                    run.goal["done_when"])
    assert all(int(x["id"][2:]) > 3 for x in extras), extras
