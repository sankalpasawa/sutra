"""D622 (SUT-63 again; patch P119 amended): a text the model writes into a record is cut once, where it enters, to the library's own bound for it.

D599 cut the done-when item. The second review of 0.17.4 reproduced the same warning for the rest of what a model writes into a record: an Audit
extra issue's `criterion` (600), a note over 2,000 characters, the charter's statement, audience, standards and rules, and a workflow's purpose
(which the record reads as its `goal_gap`, 400). The records gate runs in log mode, so each was a `record_warning` at every save. The bound is asked
of the library's model (`text_limit`), never repeated in the engine; a list longer than its bound is not cut (dropping a requirement is no fit).
Made-up data only; mock mode, no network, no model."""
import json
from pathlib import Path

import pytest

from test_engine_patches import BREW_LAB, j2, j2ft, make_run, mock_mode, sort_proposals, sort_run, say, site_run   # noqa: F401  (fixtures)
from test_item_cap_sut63 import FE

from sutra_app.library import goal as goal_lib
from sutra_app.library.evaluation import Finding, RubricResult
from sutra_app.library.records import check_record
from sutra_app.library.types import text_limit


def words(n, prefix="word"):
    return " ".join(f"{prefix}{i}" for i in range(n))


def saved(run, name):
    return json.loads((Path(run.dir) / name).read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------------------------------------- the helper
def test_fit_text_cuts_only_what_the_model_bounds_and_says_which_fields(j2):
    row = {"statement": words(300), "audience": "short", "standards": ["fine", words(200)], "rules": ["x" * 301], "core": words(900)}
    cut = j2.fit_text(row, goal_lib.GoalDraft, "statement", "audience", "standards", "rules", "facts", "core")
    assert cut == ["statement", "standards", "rules"], "audience is within its bound, `facts` is not in the row, `core` is a field the model does not bound as a text"
    assert len(row["statement"]) <= text_limit(goal_lib.GoalDraft, "statement") and row["statement"].endswith("…")
    assert row["standards"][0] == "fine" and len(row["standards"][1]) <= 300 and len(row["rules"][0]) == 300
    assert row["core"] == words(900), "a field the model holds no text bound for is never touched"
    assert j2.fit_text({"note": "n" * 2000}, Finding, "note") == [], "a text exactly at its bound is untouched"
    with pytest.raises(KeyError):
        j2.fit_text({"a": "b"}, Finding, "a_name_that_is_no_field")      # a misspelt field is loud, not a silent no-op


def test_the_bound_is_read_from_the_model_so_a_changed_model_changes_the_cut(j2, monkeypatch):
    monkeypatch.setattr(j2, "text_limit", lambda model, field: 10)
    row = {"note": "twelve chars"}
    assert j2.fit_text(row, Finding, "note") == ["note"] and len(row["note"]) <= 10


def test_a_purpose_is_held_to_the_shorter_bound_of_its_two_names_in_the_record(j2):
    assert j2.PURPOSE_MAX == min(text_limit(j2.RegisteredWorkflow, "purpose"), text_limit(j2.RegisteredWorkflow, "goal_gap")) < 600


# ---------------------------------------------------------------------------------------------------------- the charter
def long_charter(run, monkeypatch, **fields):
    real = run.call
    goal = {"statement": "A morning file list", "site_name": "Morning", "done_when": ["The page lists new files."], **fields}
    monkeypatch.setattr(run, "call", lambda fn, *a, **kw: {"to_requester": "Thanks.", "to_agents": "@Adaptation Charter.", "enough": True,
                                                           "next": "Adaptation", "item_checks": [FE], "goal": goal}
                        if fn == "identity" else real(fn, *a, **kw))
    run._identity_intake({"kind": "intake"})


def test_the_charter_text_is_cut_to_what_goal_json_holds_and_the_cut_is_one_event(j2, site_run, monkeypatch):
    run = site_run
    long_charter(run, monkeypatch, statement=words(300), audience=words(300), standards=["Plain.", words(200)], rules=[words(200)])
    g = run.goal
    assert len(g["statement"]) <= 600 and len(g["audience"]) <= 600 and g["standards"][0] == "Plain."
    assert len(g["standards"][1]) <= 300 and len(g["rules"][0]) <= 300
    events = [e["detail"] for e in run.events if e["type"] == "item_capped"]
    assert events == ["charter text cut to the library's limit: statement, audience, standards, rules"]
    check_record("goal.json", saved(run, "goal.json"))      # raises RecordRejected without P119's amendment: "statement: String should have at most 600 characters"


def test_a_charter_within_its_bounds_is_stored_as_it_came_and_says_nothing(j2, site_run, monkeypatch):
    run = site_run
    long_charter(run, monkeypatch, statement="s" * 600, audience="a" * 600, standards=["x" * 300], rules=["y" * 300])
    g = run.goal
    assert (len(g["statement"]), len(g["audience"]), len(g["standards"][0]), len(g["rules"][0])) == (600, 600, 300, 300)
    assert not [e for e in run.events if e["type"] == "item_capped"]


# ---------------------------------------------------------------------------------------------------------- the audit row
def audit_with(run, monkeypatch, findings, rubric_note=None):
    from test_engine_patches import intake
    intake(run, monkeypatch, ["The page lists new files.", "The page shows the date."], [FE, FE])
    run.cycle = 1      # an audit row is of a cycle (the library's `cycle` is at least 1)
    reply = {"say": "", "findings": findings, "rubric": [{"id": n, "verdict": "PASS", "evidence": rubric_note or words(900)} for n, _ in run.out["rubric"]]}
    monkeypatch.setattr(run, "_audit_site", lambda site, crit: (reply, {}, None, {}, []))
    monkeypatch.setattr(run, "_audit_doc", lambda doc, crit: (reply, {}))      # D780: a folder run's audit (no page, no browser)
    run._turn_audit({})
    return run.audits[-1]


def finding(i, **kw):
    return {"id": f"F-{i}", "item": i, "criterion": ("The page lists new files." if i == 1 else "The page shows the date."),
            "verdict": "PASS", "severity": "low", "confidence": "high", "evidence": "It does.", **kw}


def test_an_audit_row_keeps_every_text_inside_the_librarys_bounds_and_says_what_it_cut(j2, site_run, monkeypatch):
    long = [finding(1, evidence=words(700)), finding(2, verdict="NEEDS_REVISION", needs_requester_fact=words(300)),
            {"id": "F-9", "item": 0, "criterion": words(200), "verdict": "NEEDS_REVISION", "severity": "high", "confidence": "high", "evidence": "e"}]
    last = audit_with(site_run, monkeypatch, long)
    assert len(last["results"][0]["note"]) <= 2000 and last["results"][0]["note"].endswith("…")
    assert len(last["results"][1]["needs_requester_fact"]) <= 600
    extra = last["extra_issues"][0]
    assert len(extra["criterion"]) <= 600 and extra["criterion"].endswith("…"), "an extra issue's own criterion was the one never capped"
    assert last["rubric"] and all(len(r["note"]) <= 2000 and r["note"].endswith("…") for r in last["rubric"]), "a rubric row's note is cut too"
    detail = [e["detail"] for e in site_run.events if e["type"] == "item_capped" and e["agent"] == "audit"]
    first_rubric = last["rubric"][0]["id"]
    assert len(detail) == 1 and "F-1 note" in detail[0] and "F-2 needs_requester_fact" in detail[0] and "F-9 criterion" in detail[0] and f"{first_rubric} note" in detail[0]
    check_record("audits.json", saved(site_run, "audits.json"))      # without the cut: "0.extra_issues.0.criterion: String should have at most 600 characters"


def test_an_audit_row_within_its_bounds_is_not_touched_and_makes_no_event(j2, site_run, monkeypatch):
    last = audit_with(site_run, monkeypatch, [finding(1, evidence="It is there, said in " + "e" * 50), finding(2)], rubric_note="Fine.")
    assert "It is there, said in " + "e" * 50 in last["results"][0]["note"] and "…" not in last["results"][0]["note"]
    assert not [e for e in site_run.events if e["type"] == "item_capped"]


def test_a_cut_note_still_carries_what_code_wrote_before_it(j2, site_run, monkeypatch):
    """Code adds to a note before the cut (D502's `Audit's own note`); the cut is the last step, so the note that is stored is the one that is checked."""
    last = audit_with(site_run, monkeypatch, [finding(1, evidence=words(700)), finding(2)])
    note = last["results"][0]["note"]
    assert "Audit's own note: word0 word1" in note and len(note) <= 2000 and note.endswith("…"), "the code's own sentence stays in front and the cut falls on the tail"
    check_record("audits.json", saved(site_run, "audits.json"))


# ---------------------------------------------------------------------------------------------------------- a finding made an item
def test_the_item_made_from_a_finding_records_the_cut_like_the_charter_does(j2, site_run, monkeypatch):
    from test_engine_patches import intake
    run = site_run
    intake(run, monkeypatch, ["The page lists new files.", "The page shows the date."], [FE, FE])
    run.audits = [{"extra_issues": [{"id": "F-9", "criterion": words(200), "verdict": "NEEDS_REVISION"}], "results": []}]
    for x in run.workflows:
        x["status"] = "done"
    w = {"id": "W-1", "name": "Fix it", "fixes": ["F-9"], "real_run": {"checks": []}}
    found, _ = run._real_run_finding(w, [], set())
    run._item_from_finding(found, w)
    assert [e["detail"] for e in run.events if e["type"] == "item_capped"] == ["item from F-9 cut to 600 characters"]
    run.events.clear()
    run.audits = [{"extra_issues": [{"id": "F-8", "criterion": "A short criterion.", "verdict": "NEEDS_REVISION"}], "results": []}]
    run._item_from_finding({"id": "F-8", "criterion": "A short criterion."}, w)
    assert not [e for e in run.events if e["type"] == "item_capped"]


# ---------------------------------------------------------------------------------------------------------- the registered workflow
def test_a_registered_workflows_purpose_fits_the_record_that_reads_it_as_its_goal_gap(j2, sort_run):
    make, real = sort_run
    run = make()
    run.cycle = 1
    script = {**sort_proposals(real)[0], "purpose": words(150), "goal_gap": "short"}
    reg, refused, _ = run._register([script])
    assert [w["id"] for w in reg] == ["W-1"], refused
    purpose = run.workflows[0]["purpose"]
    assert len(purpose) <= j2.PURPOSE_MAX < 600 and purpose.endswith("…")
    run.save("workflows.json", run.workflows)
    check_record("workflows.json", saved(run, "workflows.json"))      # without the cut: "0.goal_gap: String should have at most 400 characters"
    other = {**sort_proposals(real)[1], "purpose": "A short purpose.", "dependencies": []}
    reg2, _, _ = run._register([other])
    assert run.workflows[-1]["purpose"] == "A short purpose."


# ---------------------------------------------------------------------------------------------------------- what Audit found built against the plan
def test_the_audit_row_declares_assumption_differences_and_cuts_what_audit_wrote_about_them(j2ft, sort_run, monkeypatch):
    """P61 (D479) puts `assumption_differences` on the audit row of a document or folder whose plan listed assumptions; the library's row did not declare it, so
    audits.json warned at every audit of such a run (found by listing every key the engine writes on the row, not by the net: no engine test saved such an audit)."""
    from test_audit_input_cut import folder, small
    from test_plan_assumptions_audit import ASSUMED, FACT, PLAN
    run = sort_run[0]()
    folder(run, small(), monkeypatch)
    run.real = {"plan": PLAN}
    run.cycle = 1
    reply = {"say": "@Identity Checked.", "read": "what was received", "next": "Identity", "findings": [
        {"id": "F-1", "item": i, "criterion": c, "verdict": "PASS", "severity": "low", "confidence": "high", "evidence": "it is there"}
        for i, c in enumerate(run.goal["done_when"], 1)],
        "rubric": [{"id": rid, "verdict": "PASS", "evidence": "e"} for rid, _ in run.out["rubric"]],
        "assumption_differences": [{"fact": FACT, "built": words(900)}]}
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: json.loads(json.dumps(reply)))
    run._turn_audit({})
    last = run.audits[-1]
    (difference,) = last["assumption_differences"]
    assert difference["fact"] == FACT and difference["assumed"] == ASSUMED and len(difference["built"]) <= 2000 and difference["built"].endswith("…")
    assert [e["detail"] for e in run.events if e["type"] == "item_capped"] == ["text cut to the library's limit: assumption 1 built"]
    check_record("audits.json", saved(run, "audits.json"))      # without the declaration: "0.result.assumption_differences: Extra inputs are not permitted"
