"""D878 (P317): the plan is made with the run's dollars in view. When it needs more than they pay for, code asks once, before anything is
built: the main part first, more money, or just start. No live model: scripted replies."""
import json
import re

import pytest
from test_engine_patches import j2ft  # noqa: F401

CRIT = [f"Outcome {i} is there" for i in range(1, 6)]


def wf(name, delivers=(), reads=()):
    return {"name": name, "stage": "build", "certainty": "operate", "approach": "a", "goal": "g", "done_test": "t",
            "delivers": list(delivers), "informs": [], "inputs_from": list(reads), "template": name}


PLAN = {"stages": [{"id": "build"}], "later": [4, 5],
        "workflows": [wf("Base"), wf("Core", [1, 2], ["Base"]), wf("Extra facts"), wf("Extra", [4, 5], ["Base", "Extra facts"]), wf("Join", [3], ["Core", "Extra"])]}


@pytest.fixture
def planned(j2ft, tmp_path, monkeypatch):
    """planned(limit): a run in dollar mode whose plan (5 workflows, about $6) is ready: (the run, the first _realization_plan's reply)."""
    def make(limit, plan=PLAN, auto=False):
        monkeypatch.setattr(j2ft, "USD_BUDGET", limit)
        run = j2ft.J2Run(run_dir=tmp_path / f"runs{limit}{auto}" / "j2-20261224-100000-0001")
        run.usd_limit, run.auto = limit, auto
        run.post("user", "Make me something good.")
        run.goal = {"statement": "s", "done_when": list(CRIT), "charter_items": list(CRIT), "to_be_confirmed": []}
        run.real = {"plan": json.loads(json.dumps(plan)), "held": {}, "scores": {}, "waiting_on_identity": [], "plan_confidence": 0.9}
        run.real_summary = {}
        return run, run._realization_plan({"why": "the first plan"})
    return make


def names(text):
    return [r["name"] for r in json.loads(re.search(r"^\[\{.*\]$", text, re.M)[0])]


def answer(run, monkeypatch, text, reply=None):
    """The Requester answers; Adaptation's next turn is kept instead of run: (its handoff, the plan text it would get)."""
    got = {}
    monkeypatch.setattr(run, "call", lambda *a, **k: json.loads(json.dumps(reply or {"decision": None})))
    monkeypatch.setattr(run, "_turn_adaptation", lambda h: (got.update(h), setattr(run, "turn", None)), raising=False)
    run.post("user", text)
    run._run()
    return got


def test_a_plan_the_money_covers_asks_nothing(planned):
    run, text = planned(6.0)
    assert not run.paused and names(text) == ["Base", "Core", "Extra facts", "Extra", "Join"]


def test_a_plan_over_the_money_is_asked_once_with_the_part_that_fits_first(j2ft, planned):
    run, text = planned(4.0)
    q = run.paused["questions"][0]
    assert text is None and run.paused["kind"] == "limit"
    assert q["question"].startswith("The plan needs about $6 in all. How should we go on?"), "the card alone says why it asks"
    assert q["options"] == ["Build the main part first, about $4, and leave 2 things for later (recommended)",
                            "Add $2 and build all of it", "Start with $4 and ask me when it runs out"]
    said = run.chat[-1]["text"]
    assert "needs about $6; it could be anything from $2 to $10." in said and f"What could come later (2):\n- {CRIT[3]}\n- {CRIT[4]}\n" in said, "whole, in their own words"
    assert run._realization_plan({"why": "again"}), "asked once"


def test_the_main_part_first_leaves_out_what_only_the_later_items_need(planned, monkeypatch):
    run, _ = planned(4.0)
    h = answer(run, monkeypatch, "Option 1")
    assert run.goal["done_when"] == CRIT[:3] and run.usd_limit == 4.0
    assert h["kind"] == "propose" and "The Requester decided" in h["why"], "the plan goes on; nothing is audited before it is built"
    text = run._realization_plan(h)
    assert names(text) == ["Base", "Core", "Join"] and '"after": ["Core"]' in text and not run.paused
    assert f"puts these off: {json.dumps(CRIT[3:])}" in text, "a workflow that stays builds nothing for them"
    left = {w["name"]: w["template"] for w in run.real["plan"]["workflows"]}
    assert left == {"Base": "Base", "Core": "Core", "Join": None}, "a template written for the whole plan would ask for the parts put off"
    assert run.real["plan"]["workflows"][-1]["inputs_from"] == ["Core"], "nothing waits for a workflow that is gone"


def test_the_workflow_that_joins_the_rest_still_owns_its_file(j2ft):
    """Its file stood in the template it loses: without it the plan check says that nothing joins A and B (three replayed plans)."""
    real = j2ft.j2_realization
    part = lambda name, item, reads: {**wf(name, [item], reads), "template": {"files": [{"path": f"{name.lower()}.py"}]}}      # noqa: E731
    p = {"workflows": [part("Core", 1, []), part("A", 2, ["Core"]), part("B", 3, ["Core"]), part("Extra", 4, ["Core"]), part("Run", 5, ["Core", "A", "B", "Extra"])]}
    left = real.without(p, [4])["workflows"]
    assert left[-1]["template"] is None and left[-1]["writes"] == ["run.py"] and left[1] == p["workflows"][1] | {"informs": []}
    assert not real.join_faults(p["workflows"]) and not real.join_faults(left)


def test_more_money_builds_all_of_it(planned, monkeypatch):
    run, _ = planned(4.0)
    h = answer(run, monkeypatch, "Option 2")
    assert run.usd_limit == 6.0 and run.goal["done_when"] == CRIT and len(names(run._realization_plan(h))) == 5


@pytest.mark.parametrize("said, reply", [("Option 3", None), ("just begin", {"decision": "continue", "add": None})])
def test_starting_as_it_is_adds_no_money(planned, monkeypatch, said, reply):
    """A typed "go on" names no amount: it never takes the option's."""
    run, _ = planned(4.0)
    h = answer(run, monkeypatch, said, reply)
    assert run.usd_limit == 4.0 and run.goal["done_when"] == CRIT and h["kind"] == "propose"


def test_their_own_words_are_heard(planned, monkeypatch):
    run, _ = planned(4.0)
    answer(run, monkeypatch, "add $1 and leave out number 5", {"decision": "drop", "add": 1, "drop_items": [5]})
    assert run.usd_limit == 5.0 and run.goal["done_when"] == CRIT[:4]


def test_decide_for_me_neither_adds_money_nor_leaves_anything_out(planned):
    run, text = planned(4.0, auto=True)
    assert not run.paused and len(names(text)) == 5 and "needs about $6" in run.chat[-1]["text"]


def test_no_more_is_put_off_than_the_money_asks_for(planned):
    run, _ = planned(5.0, {**PLAN, "workflows": PLAN["workflows"] + [wf("Spare", [5])], "later": [5, 3, 4]})      # 6 workflows, about $8
    text = run.chat[-1]["text"]
    assert CRIT[4] in text and CRIT[2] in text and CRIT[3] not in text and "about $5" in text


def test_a_smaller_part_that_still_costs_more_says_what_it_adds(j2ft, planned, monkeypatch):
    run, _ = planned(3.0)
    assert run.paused["questions"][0]["options"] == ["Add $3 and build all of it (recommended)",
                                                     "Add $1 and build the main part first, about $4, and leave 2 things for later", "Start with $3 and ask me when it runs out"]
    answer(run, monkeypatch, "Option 2")
    assert run.usd_limit == 4.0 and run.goal["done_when"] == CRIT[:3]
    monkeypatch.setattr(j2ft, "USD_CAP", 3.5)
    assert len(planned(3.0)[0].paused["questions"][0]["options"]) == 2, "no part is offered that may not be paid for"


def test_a_plan_with_nothing_left_offers_no_smaller_part(planned):
    run, _ = planned(1.0, {**PLAN, "later": [1, 2, 3, 4, 5, 9]})
    assert len(run.paused["questions"][0]["options"]) == 2


def test_an_item_that_must_stay_is_never_put_off(j2ft, planned, monkeypatch):
    monkeypatch.setattr(j2ft, "must_keep", lambda c, goal: c == CRIT[2])
    run, _ = planned(4.0, {**PLAN, "later": [3, 4, 5]})
    assert CRIT[4] in run.chat[-1]["text"] and CRIT[2] not in run.chat[-1]["text"]


def test_the_planner_is_told_the_money_only_when_the_run_has_some(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261224-100000-0001")
    monkeypatch.setattr(j2ft, "USD_BUDGET", None)
    assert run._money_note() == ""
    monkeypatch.setattr(j2ft, "USD_BUDGET", 30.0)
    run.usd_limit = 30.0
    assert '"later"' in run._money_note() and not re.search(r"\d", run._money_note()), "told an amount, it plans to it"
    run.goal, told = {"statement": "s", "done_when": list(CRIT)}, {}
    monkeypatch.setattr(run, "_real_note", lambda: "", raising=False)
    monkeypatch.setattr(run, "_quality_note", lambda: "", raising=False)
    monkeypatch.setattr(j2ft.j2_realization, "plan_goal", lambda goal, **k: told.update(k) or 1 / 0)
    with pytest.raises(ZeroDivisionError):
        run._realization_plan({"why": "the first plan"})
    assert run._money_note() in told["extra"]
