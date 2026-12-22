"""D797: after a revision the judge scores only the workflows that are new, changed or read from one that changed; the others keep
their score. Offline only: the llm mock mode, made-up charter."""
import copy
import json

import pytest

from sutra_app.engine import j2_realization as R

GOAL = {"statement": "A daily digest", "done_when": ["The digest lists every thread", "The digest runs daily", "The digest has a title"]}


@pytest.fixture(autouse=True)
def offline(clean_env, llm_reset):
    llm_reset.configure(mock=True)
    return clean_env


def rows(*names, **inputs):
    return {"workflows": [{"name": n, "goal": n, "inputs_from": inputs.get(n, [])} for n in names]}


def test_what_is_scored_again():
    old = rows("a", "b", "c", "d", c=["b"], d=["c"])
    scores = {n: {"score": 0.9} for n in "abcd"}
    assert R.to_score(old, copy.deepcopy(old), scores) == []
    new = copy.deepcopy(old)
    new["workflows"][1]["goal"] = "better"
    assert R.to_score(old, new, scores) == ["b", "c"]      # b changed, c reads it; d reads only c, which has the same words
    new["workflows"].append({"name": "e", "inputs_from": []})
    assert R.to_score(old, new, scores) == ["b", "c", "e"]
    assert R.to_score(old, copy.deepcopy(old), {n: scores[n] for n in "abc"}) == ["d"]


def test_a_workflow_that_passed_and_was_not_touched_keeps_its_pass():
    """The judge turns against every workflow after the first round; only the revised one and its readers may fall."""
    mocks = R.default_mocks(GOAL)
    first = json.loads(mocks["plan"](0))
    names = [w["name"] for w in first["workflows"]]
    weak = names[-1]
    asked = []

    def revise(rnd):
        p = copy.deepcopy(first)
        p["workflows"][-1]["goal"] += f" (revision {rnd})"
        p["changes"] = [{"workflow": weak, "axis": "rewrite", "why": "mock"}]
        return json.dumps(p)

    def judge(rnd, plan, spec):
        asked.append((rnd, sorted(spec)))
        bad = {weak} if rnd == 0 else set(names)
        return json.dumps({"answers": [{"workflow": n, "a": {i: {"answer": "no", "note": "mock"} if n in bad else {"answer": "yes"} for i in q},
                                        "compare": "better"} for n, q in spec.items()]})
    r = R.plan_goal(GOAL, log=lambda m: None, mocks={**mocks, "revise": revise, "judge": judge})
    assert set(asked[0][1]) == set(names) and len(r["rounds"]) == R.MAX_ROUNDS + 1
    readers = {w["name"] for w in first["workflows"] if weak in w["inputs_from"]}
    for rnd, scored in asked:
        assert rnd == 0 or set(scored) <= {weak} | readers
    assert all(x["scored"] == [weak] for x in r["rounds"][1:]) or readers
    kept = [n for n in names if n != weak and n not in readers]
    assert kept and all(r["scores"][n]["score"] >= R.THRESHOLD for n in kept)
    assert [x["workflow"] for x in r["not_ready"]] == [weak] and len(r["history"][kept[0]]) == R.MAX_ROUNDS + 1


def test_a_revision_that_changes_nothing_calls_no_judge():
    mocks = R.default_mocks(GOAL)
    first, calls = mocks["plan"](0), []

    def judge(rnd, plan, spec):
        calls.append(rnd)
        return json.dumps({"answers": [{"workflow": n, "a": {i: {"answer": "no", "note": "mock"} for i in q}} for n, q in spec.items()]})
    R.plan_goal(GOAL, log=lambda m: None, mocks={**mocks, "revise": lambda rnd: first, "judge": judge})
    assert set(calls) == {0}
