"""D877 (P316), rule R8, one result: a workflow that delivers more checkable parts than PARTS_MAX is opened once and cut, or kept whole; size never stops a build."""
import json

import pytest

from sutra_app.engine import j2_realization as R
from sutra_app.library.wire import PlanChange

GOAL = {"statement": "s", "done_when": ["a", "b", "c", "d"]}
CHECKLIST = [{"id": f"K{n}", "item": i, "question": f"part {n} of item {i}?"} for n, i in enumerate((1, 1, 2, 2, 3, 4), 1)]


def row(name, delivers=(), reads=(), file=None, informs=()):
    return {"name": name, "stage": "build", "goal": "g", "done_test": "t", "delivers": list(delivers), "informs": list(informs),
            "inputs_from": list(reads), "writes": [file] if file else []}


def plan():
    return {"workflows": [row("Big", (1, 2), file="big.x"), row("Reader", (3,), ("Big",), "reader.x"), row("Small", (4,), file="small.x")]}


def check(p):      # the plan check, by its two rules these tests need
    names = [w["name"] for w in p["workflows"]]
    return [f"{w['name']} reads {d}" for w in p["workflows"] for d in w["inputs_from"] if d not in names] + ([f"cycle {c}"] if (c := R._cycle(p["workflows"])) else [])


def cut(*rows, readers=(), workflow="Big"):
    return {"splits": [{"workflow": workflow, "whole": None, "workflows": list(rows), "readers": list(readers)}]}


def names(p):
    return [w["name"] for w in p["workflows"]]


def test_only_a_workflow_over_the_limit_is_opened(monkeypatch):
    assert list(R.parts_over(plan(), CHECKLIST, GOAL)) == ["Big"]
    monkeypatch.setattr(R, "PARTS_MAX", 4)
    assert R.parts_over(plan(), CHECKLIST, GOAL) == {}


def test_a_sound_cut_is_taken_and_a_reader_waits_only_for_what_it_names():
    p, bad = R.apply_splits(plan(), cut(row("One", (1,), file="one.x"), row("Big", (2,), ("One",), "big.x"),
                                        readers=[{"workflow": "Reader", "reads": ["One"]}]), {"Big": []}, GOAL, check)
    assert not bad and names(p) == ["One", "Big", "Reader", "Small"]
    assert p["workflows"][2]["inputs_from"] == ["One"]


@pytest.mark.parametrize("rows, said", [
    ((row("One", (1,)), row("Two", (2,))), "one piece must keep its name"),
    ((row("One", (1,)), row("Big", (), ("One",))), "must deliver exactly items [1, 2]"),
    ((row("One", (1,)), row("Big", (2,))), "does not read One"),
    ((row("One", (1,), file="big.x"), row("Big", (2,), ("One",), "big.x")), "big.x is written by"),
    ((row("One", (1,), ("Gone",)), row("Big", (2,), ("One",))), "One reads Gone"),
])
def test_a_cut_that_breaks_the_plan_leaves_the_workflow_whole(rows, said):
    p, bad = R.apply_splits(plan(), cut(*rows), {"Big": []}, GOAL, check)
    assert p == plan() and said in bad["Big"]


def test_a_piece_may_read_a_piece_of_a_cut_that_comes_later():
    first = cut(row("One", (1,), ("Later",), "one.x"), row("Big", (2,), ("One",), "big.x"))["splits"]
    later = cut(row("Later", (), file="later.x", informs=(4,)), row("Small", (4,), ("Later",), "small.x"), workflow="Small")["splits"]
    p, bad = R.apply_splits(plan(), {"splits": first + later}, {"Big": [], "Small": []}, GOAL, check)
    assert not bad and names(p) == ["One", "Big", "Reader", "Later", "Small"]


def test_a_bad_cut_goes_back_once_and_then_the_workflow_stays_whole(monkeypatch):
    """The second cut always ends: two calls at most, and the plan it returns is as sound as the one it got."""
    monkeypatch.setattr(R, "plan_faults", lambda p, goal, **k: check(p))
    s, sent = R.Session(lambda *a: None), []

    def ask(fn, system, task, mock, *a, **k):
        sent.append(task)
        return cut(row("One", (1,)), row("Big", (2,)))      # Big never reads One
    monkeypatch.setattr(s, "ask", ask)
    p, changes = s.split(GOAL, False, plan(), CHECKLIST, None)
    assert p == plan() and len(sent) == 2 and "THESE CUTS BROKE THE PLAN" in sent[1]
    assert [c["workflow"] for c in changes] == ["Big"] and "kept whole, the cut broke the plan" in changes[0]["remedy"]


def test_kept_whole_changes_nothing():
    assert R.apply_splits(plan(), {"splits": [{"workflow": "Big", "whole": "one result", "workflows": []}]}, {"Big": []}, GOAL, check) == (plan(), {})


def test_every_first_plan_goes_through_the_cut(monkeypatch):
    goal = {**GOAL, "requester_brief": "b"}
    monkeypatch.setattr(R.llm, "MOCK", True)
    monkeypatch.setattr(R.Session, "split", lambda self, goal, web, plan, *a, **k: ({**plan, "workflows": [*plan["workflows"], row("Piece")]}, [{"workflow": "Big"}]))
    first = R.plan_goal(goal, web=False, log=lambda m: None)["rounds"][0]
    assert "Piece" in names(first["plan"]) and first["changes"] == [{"workflow": "Big"}]


def settled(**no):
    spec = {i: (c, w, t) for i, c, w, t in R.QUESTIONS}
    return R.settle({"a": {i: {"answer": no.get(i, "yes"), "note": ""} for i in spec}}, spec)


def test_a_size_no_asks_for_a_cut_and_never_stops_a_build():
    s = settled(S2="no")
    assert s["score"] < R.THRESHOLD and s["weakest"] == "size" and R.only_size(s)
    assert not R.only_size(settled(S2="no", I1="no")) and not R.only_size(settled())


def test_the_rule_names_no_kind_of_goal():
    """The words given to the model for the cut speak of results, files and checks: no product, format, language or number to reach."""
    text = R.split_task(GOAL, False, plan(), {"Big": ["part?"]}).split("Code opened these", 1)[1].lower()
    rule = next(line for line in R.adaptation_part("PLANNING").splitlines() if line.startswith("| R8")).lower()
    for word in ("website", "page", "python", "dashboard", "email", "slack", "gmail", "api", "app ", "server", "pulse", "report", " 50", "100"):
        assert word not in text and word not in rule, word


def test_the_change_row_names_the_pieces_of_a_cut_and_of_nothing_else(monkeypatch):
    """P325 (D896): the Map draws the pieces inside one circle. The names are those of the cut that was taken, and a workflow kept whole or whose
    cut was refused has none, even when its refused pieces have names that the plan knows."""
    monkeypatch.setattr(R, "plan_faults", lambda p, *a, **k: check(p))
    monkeypatch.setattr(R, "PARTS_MAX", 0)
    monkeypatch.setattr(R, "from_inside", lambda reply, folder: reply)
    broken = cut(row("Lost", (1,), file="one.x"), row("Big", (2,), file="big.x"))["splits"]
    sound = cut(row("One", (1,), file="one.x"), row("Big", (2,), ("One",), "big.x"))["splits"]
    whole = [{"workflow": "Reader", "whole": "one result", "workflows": [{"name": "Reader"}]}]      # one piece is no cut
    refused = cut(row("Reader", (4,), file="lost.x"), row("Small", (), (), "small.x"), workflow="Small")["splits"]
    replies = [{"splits": broken + sound + whole + refused}, {"splits": refused}]
    s = R.Session.__new__(R.Session)
    s.folder, s.log, s.ask = None, lambda m: None, lambda *a, **k: replies.pop(0)
    after, rows = s.split(GOAL, False, plan(), CHECKLIST, None)
    assert names(after) == ["One", "Big", "Reader", "Small"]
    assert {r["workflow"]: r.get("pieces", "none") for r in rows} == {"Big": ["One", "Big"], "Reader": "none", "Small": "none"}
    assert [PlanChange.model_validate(r).model_dump(exclude_unset=True) for r in rows] == rows          # the library's closed record knows every key: in the strict mode one that it does not know ends the run
