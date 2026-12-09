"""SUT-59 (D596, P113, P114): a real-run item ("run it on the Requester's real accounts") is code's, not a workflow's.

The reporter's plan judged "build and test the digest code" and "run it live" in one workflow at 0.72 (S1 and S2 both "no": 0.95 less
0.15 less 0.08), under the 0.80 gate, and a split could not give the live run an owner. The run folder is not available, so the mechanism
is read from code; these tests prove what code does now: the plan faults, the judge's questions and task, the late judge's `delivers`
and the two prompts. A scripted judge stands in for the model: no model call, no network. Every behaviour has its mutation: the same
test run with `real_run_items` switched back to the old "there are none" must fail its own assertion."""
import json
import re
from pathlib import Path

import pytest

from sutra_app.engine import j2_realization as R
from test_engine_patches import digest_row, inbox_run, j2ft, planned  # noqa: F401

ENGINE = Path(R.__file__).parent
ITEMS = ["pulse.py builds the digest.", "test_pulse.py passes.", "Run pulse.py once on the Requester's real accounts."]
GOAL = {"statement": "a digest", "done_when": ITEMS, "item_checks": {ITEMS[0]: {"type": "file-exists", "target": "pulse.py"},
                                                                       ITEMS[1]: {"type": "test-passed", "target": "test_pulse.py"},
                                                                       ITEMS[2]: {"type": "real-run", "target": None}}}
OLD = lambda goal: {}      # noqa: E731  the behaviour before P113: no item is a real-run item


def plan(*delivers, stages=("build",)):
    """A plan of one builder per list of delivered items (a second one when two lists are given)."""
    return {"factors": [{"name": "f", "source": "budget", "stages": []}], "unplaced": [], "open_facts": [],
            "stages": [{"id": s, "thinking": s, "goal": "g", "done_test": "d", "method": None, "tiers": ["implementation"], "inputs_from": [],
                        "owns_factors": []} for s in stages],
            "workflows": [{"name": f"Build {i}", "stage": stages[0], "certainty": "operate", "approach": "", "goal": "build", "done_test": "d",
                           "delivers": list(d), "informs": [], "inputs_from": []} for i, d in enumerate(delivers)]}


def rule_faults(p, goal=GOAL, **kw):
    return [f for f in R.plan_faults(p, goal, **kw) if f.startswith(("R1", "R2"))]


# ---- real_run_items

def test_real_run_items_reads_the_charters_real_run_checks_by_number():
    assert R.real_run_items(GOAL) == {3: ITEMS[2]}
    assert R.real_run_items({"done_when": ITEMS}) == {}                      # a charter without item checks (FR-9)
    assert R.real_run_items({"done_when": ITEMS, "item_checks": ["x"]}) == {}      # not a dict
    assert R.real_run_items({"item_checks": GOAL["item_checks"]}) == {}      # nothing active
    assert R.real_run_items({}) == {} and R.real_run_items(None) == {}
    dropped = {**GOAL, "charter_items": ITEMS, "done_when": ITEMS[1:]}      # item 1 was dropped: the others keep their charter numbers
    assert R.real_run_items(dropped) == {3: ITEMS[2]}


# ---- plan_faults

def test_plan_faults_a_real_run_item_needs_no_delivering_workflow():
    assert rule_faults(plan([1, 2])) == []
    control = {**GOAL, "item_checks": {**GOAL["item_checks"], ITEMS[2]: {"type": "file-exists", "target": "x"}}}
    assert rule_faults(plan([1, 2]), control) == ["R1: item 3 has no delivering workflow"]


def test_plan_faults_a_plan_that_still_lists_the_real_run_item_in_delivers_is_not_a_fault():
    assert rule_faults(plan([1, 2, 3], [3])) == []
    control = {**GOAL, "item_checks": {**GOAL["item_checks"], ITEMS[2]: {"type": "file-exists", "target": "x"}}}
    assert [f[:2] for f in rule_faults(plan([1, 2, 3], [3]), control)] == ["R2"]


def test_plan_faults_on_a_change_use_the_active_charter_numbers():
    four = ITEMS + ["Something else."]
    goal = {**GOAL, "done_when": four, "charter_items": four, "item_checks": {**GOAL["item_checks"], four[3]: {"type": "file-exists", "target": "y"}}}
    # items 2 and 3 are active; item 3 is the real-run item; item 4 is not asked for
    assert rule_faults(plan([2]), goal, items=[2, 3]) == []
    assert rule_faults(plan([]), goal, items=[2, 3]) == ["R1: item 2 has no delivering workflow"]


# ---- the judge: questions and task

def test_judge_spec_asks_no_k_question_for_a_real_run_item():
    checklist = [{"id": f"K{i}", "item": i, "question": f"q{i}"} for i in (1, 2, 3)]
    p = plan([1, 2, 3])
    assert "K3" in R.judge_spec(p, checklist)["Build 0"]
    assert "K3" not in R.judge_spec(p, checklist, skip={3})["Build 0"] and {"K1", "K2"} <= set(R.judge_spec(p, checklist, skip={3})["Build 0"])
    assert "K3" not in R.judge_spec(p, checklist, change={"Build 0": [2, 3]}, skip={3})["Build 0"]
    assert "K3" in R.judge_spec(p, checklist, change={"Build 0": [2, 3]})["Build 0"]


def test_judge_task_names_the_real_run_items_and_says_they_are_not_counted():
    p = plan([1, 2])
    task = R.judge_task(GOAL, p, R.judge_spec(p, []), {})
    assert "REAL-RUN ITEMS" in task and f"  3. {ITEMS[2]}" in task and "Do not count them toward S1 or S2" in task
    assert task.index("THE PLAN:") < task.index("REAL-RUN ITEMS") < task.index("QUESTIONS, per workflow")
    plain = {k: v for k, v in GOAL.items() if k != "item_checks"}
    assert "REAL-RUN" not in R.judge_task(plain, p, R.judge_spec(p, []), {})
    # without a real-run item the text is exactly what it was: the paragraph adds nothing, not even a blank line
    assert R.judge_task(plain, p, R.judge_spec(p, []), {}) == (
        f"{R.charter_block(plain)}\n\nTHE PLAN:\n{json.dumps(p, ensure_ascii=False)}\n\n"
        f"QUESTIONS, per workflow (answer every id):\n{json.dumps([{'workflow': n, 'questions': {i: t for i, (_, _, t) in q.items()}} for n, q in R.judge_spec(p, []).items()], ensure_ascii=False)}"
        f"\n\nReply format:\n{R.JUDGE_FMT}")


def scripted_judge(session):
    """The model as the reporter's run behaved: S1 and S2 are "no" unless the task says the real-run item is code's. Every other id is yes."""
    asked = []

    def ask(who, system, user, mock):
        qs = json.loads(user.split("QUESTIONS, per workflow (answer every id):\n")[1].split("\n\nReply format")[0])
        asked.append(user)
        told = "REAL-RUN ITEMS" in user
        return {"answers": [{"workflow": q["workflow"], "compare": None,
                             "a": {i: {"answer": "no" if i in ("S1", "S2") and not told else "yes", "note": f"{i}: mixed"} for i in q["questions"]}}
                            for q in qs]}
    session.ask = ask
    return asked


def judged(goal=GOAL):
    s = R.Session(log=lambda m: None)
    asked = scripted_judge(s)
    checklist = [{"id": f"K{i}", "item": i, "question": f"q{i}"} for i in (1, 2, 3)]
    scores, faults = s.judge(goal, plan([1, 2, 3]), checklist, lambda spec: {})
    return scores["Build 0"], asked, faults


def test_the_judge_reads_the_note_so_a_builder_that_also_runs_live_passes_the_gate():
    score, asked, faults = judged()
    assert faults == [] and score["score"] >= R.THRESHOLD and score["checks"]["size"] == "yes", score
    assert "K3" not in asked[0].split("REAL-RUN ITEMS")[1].split("QUESTIONS, per workflow")[1]      # the real-run item has no K question
    assert '"K1"' in asked[0]


# ---- the mutation: the old behaviour is red

def test_mutation_the_old_behaviour_restored_goes_red(monkeypatch):
    monkeypatch.setattr(R, "real_run_items", OLD)
    assert rule_faults(plan([1, 2])) == ["R1: item 3 has no delivering workflow"]
    assert "REAL-RUN" not in R.judge_task(GOAL, plan([1, 2]), R.judge_spec(plan([1, 2]), []), {})
    score, asked, _ = judged()
    assert score["score"] == 0.72 and score["checks"]["size"] == "no"      # the reporter's number
    assert "K3" in json.dumps(asked[0])      # and the real-run item is asked about again


# ---- the late judge

def late(run, monkeypatch, j2ft, row):
    seen = []
    monkeypatch.setattr(j2ft.j2_change, "judged", lambda s, g, p, c, m, names, change=None, previous=None: seen.append(p) or {
        n: {"score": 0.9, "weakest": None, "missing": []} for n in names})
    run.real = {"plan": {"workflows": [planned("Build pulse", delivers=[1])]}, "checklist": []}
    run._late_judge([row])
    return next(w for w in seen[0]["workflows"] if w["name"] == row["name"])


def test_late_judge_drops_real_run_items_from_the_specs_delivers(j2ft, inbox_run, monkeypatch):
    inbox_run.goal = {**inbox_run.goal, "item_checks": {t: {"type": "real-run" if i == 3 else "file-exists", "target": "x"}
                                                         for i, t in enumerate(inbox_run.goal["done_when"], 1)}}
    spec = late(inbox_run, monkeypatch, j2ft, digest_row(name="Run it live", covers=[1, 3], dependencies=[]))
    assert spec["delivers"] == [1], spec


def test_late_judge_drops_the_items_a_registered_real_run_checks(j2ft, inbox_run, monkeypatch):
    inbox_run.workflows = [{"id": "W-1", "name": "Build pulse", "status": "done", "stage": "build", "real_run": {"checks": [2]}}]
    spec = late(inbox_run, monkeypatch, j2ft, digest_row(name="Fix it", covers=[1, 2], dependencies=[]))
    assert spec["delivers"] == [1], spec


def test_mutation_the_late_judge_keeps_the_real_run_item_when_the_filter_is_removed(j2ft, inbox_run, monkeypatch):
    monkeypatch.setattr(inbox_run, "_real_run_positions", lambda: set())
    inbox_run.workflows = [{"id": "W-1", "name": "Build pulse", "status": "done", "stage": "build", "real_run": {"checks": [2]}}]
    assert late(inbox_run, monkeypatch, j2ft, digest_row(name="Fix it", covers=[1, 2], dependencies=[]))["delivers"] == [1, 2]


# ---- the prompts

def test_the_prompts_say_it():
    judge = (ENGINE / "agents/j2/confidence-judge.md").read_text(encoding="utf-8")
    assert "Real-run items are code's." in judge and "REAL-RUN ITEMS" in judge
    row = next(x for x in (ENGINE / "agents/j2/adaptation.md").read_text(encoding="utf-8").splitlines() if x.startswith("| `size`"))
    assert "Never split a real-run item off from the builder" in row and row.rstrip().endswith("`realization:split` |")
