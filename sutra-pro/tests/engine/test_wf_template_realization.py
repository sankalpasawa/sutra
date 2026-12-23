"""P152 (D628): the planning pass writes a template per workflow; code lints it (plan_faults), the judge asks TP1 and TP2,
and a template that still fails either after the last round is dropped, never the workflow. With J2_WORKFLOW_TEMPLATES
off nothing changes. Offline only: llm mock mode, made-up charter, no network, no model."""
import copy
import json
from pathlib import Path

import pytest

from sutra_app.engine import j2_realization, wf_template

T1 = json.loads((Path(__file__).parent / "fixtures" / "wf_template" / "template_w1.json").read_text(encoding="utf-8"))
W1_RESEARCH = {"question": "How do the mail and chat services let an agent read a team's messages?",
               "feeds": "the build stage", "min_sources": 3, "output": "research.md#R-1"}
GOAL = {"statement": "A daily digest of the team's mail and chat", "done_when": ["The digest lists every unread thread",
                                                                                 "The digest runs every morning"]}


class ANY_STR_CONTAINING:
    def __init__(self, part):
        self.part = part

    def __eq__(self, other):
        return isinstance(other, str) and self.part in other

    def __repr__(self):
        return f"ANY_STR_CONTAINING({self.part!r})"


@pytest.fixture(autouse=True)
def offline(clean_env, llm_reset):
    llm_reset.configure(mock=True)
    return clean_env


@pytest.fixture
def on(offline):
    offline.setenv("J2_WORKFLOW_TEMPLATES", "1")
    return offline


@pytest.fixture
def goal():
    return copy.deepcopy(GOAL)


def mock_plan_rows(goal):
    """The offline plan, its workflow rows without a "template" key."""
    p = json.loads(j2_realization.default_mocks(goal)["plan"](0))
    for w in p["workflows"]:
        w.pop("template", None)
    return p


def plan_with(t, goal=GOAL):
    """The offline plan whose first workflow is W-1's research workflow carrying template t; the others carry null."""
    p = mock_plan_rows(goal)
    for w in p["workflows"]:
        w["template"] = None
    p["workflows"][0].update(research=copy.deepcopy(W1_RESEARCH), template=copy.deepcopy(t))
    return p


def mocks_with_template(goal, t, fail=None):
    """default_mocks, with every plan (first and revised) from plan_with(t) and a judge that answers no only to `fail`."""
    m = j2_realization.default_mocks(goal)
    m["plan"] = m["revise"] = lambda rnd: json.dumps(plan_with(t, goal))
    m["judge"] = lambda rnd, p, spec: j2_realization.mock_judge(spec, fail=fail, note="the template asks for less")
    return m


def mocks_failing_tp1(goal, t):
    return mocks_with_template(goal, t, fail={plan_with(t, goal)["workflows"][0]["name"]: ["TP1"]})


def test_the_fixture_plan_is_clean_with_the_switch_on(on, goal):
    assert j2_realization.plan_faults(plan_with(T1, goal), goal, templates=True) == []


def test_off_changes_nothing_in_realization(monkeypatch, goal):
    monkeypatch.delenv("J2_WORKFLOW_TEMPLATES", raising=False)
    assert '"template"' not in j2_realization.plan_fmt()
    assert j2_realization.plan_fmt() == j2_realization.PLAN_FMT
    assert "TEMPLATES:START" not in j2_realization.planner_system() and "workflow-template/1" not in j2_realization.planner_system()
    assert j2_realization.planner_system().endswith("<!-- CERTAINTY:END -->")
    assert all("template" not in w for w in j2_realization.mock_plan(goal)["workflows"])
    assert j2_realization.plan_faults(mock_plan_rows(goal), goal) == []
    r = j2_realization.plan_goal(goal, web=False, log=lambda m: None)
    assert "templates_dropped" not in r
    assert all("TP1" not in q for q in j2_realization.judge_spec(r["plan"], r["checklist"]).values())
    assert all("TP1" not in q for q in j2_realization.judge_spec(plan_with(T1, goal), [], templates=True).values())


def test_on_the_format_and_the_prompt_carry_the_template(on):
    assert wf_template.TEMPLATE_FMT in j2_realization.plan_fmt()
    assert wf_template.TEMPLATE_FMT in j2_realization.plan_fmt(types=[], revise=True)
    assert wf_template.TEMPLATE_FMT in j2_realization.plan_fmt(writes=True)
    system = j2_realization.planner_system()
    assert "workflow-template/1" in system and "TEMPLATES:START" not in system and "TEMPLATES:END" not in system


def test_on_the_offline_plan_has_null_templates_and_no_fault(on, goal):
    assert all(w["template"] is None for w in j2_realization.mock_plan(goal)["workflows"])
    r = j2_realization.plan_goal(goal, web=False, log=lambda m: None)
    assert r["plan_faults"] == [] and r["templates_dropped"] == []


def test_on_a_missing_or_bad_template_is_a_plan_fault(on, goal):
    faults = lambda p: j2_realization.plan_faults(p, goal, templates=True)      # noqa: E731  (plan_goal's planning calls)
    p = mock_plan_rows(goal)                       # rows without a "template" key
    assert any("template is missing" in f for f in faults(p))
    p["workflows"][0]["research"] = copy.deepcopy(W1_RESEARCH)
    p["workflows"][0]["template"] = None
    assert any("it writes research.md, so template cannot be null" in f for f in faults(p))
    p["workflows"][0]["template"] = {"schema": "workflow-template/1", "files": [], "unchecked": []}
    assert any("L1" in f for f in faults(p))
    p["workflows"][0]["template"] = {**T1, "files": [{**T1["files"][0], "path": "notes.md"}]}       # research.md not covered
    assert any("L2" in f and "research.md" in f for f in faults(p))
    p["workflows"][0]["template"] = "a template"
    assert any("L1" in f for f in faults(p))


def plan_after_drop(goal):
    """The offline plan as a change finds it: the research workflow's template was dropped (null) and a placed row has no
    template key."""
    p = mock_plan_rows(goal)
    for w in p["workflows"]:
        w["template"] = None
    p["workflows"][0]["research"] = copy.deepcopy(W1_RESEARCH)      # it writes research.md, its template null
    p["workflows"][1].pop("template")
    return p


def test_c1_the_template_lint_is_opt_in(on, goal):
    p = plan_after_drop(goal)
    assert not any("template" in f for f in j2_realization.plan_faults(p, goal))
    assert not any("template" in f for f in j2_realization.plan_faults(p, goal, items=[1]))      # the change path's call
    assert any("template" in f for f in j2_realization.plan_faults(p, goal, templates=True))


# D841: test_c1_a_charter_change_does_not_replan_for_a_dropped_or_missing_template retired: the charter change planner (j2_change.plan_change) went in D841; a change request goes to Adaptation, whose plan is linted at registration


def test_m6_a_row_still_without_a_template_after_the_last_round_is_named(on, goal):
    p = plan_with(T1, goal)
    p["workflows"][1].pop("template")                       # no key
    p["workflows"][2]["template"] = "a template"            # not an object
    rows = j2_realization.drop_templates(p, {}, goal)
    assert rows == [{"workflow": p["workflows"][1]["name"], "reasons": ["template missing"]},
                    {"workflow": p["workflows"][2]["name"], "reasons": ["template missing"]}]
    assert p["workflows"][1]["template"] is None and p["workflows"][2]["template"] is None
    writer = plan_with(None, goal)                          # null on a workflow that writes research.md
    assert j2_realization.drop_templates(writer, {}, goal) == [{"workflow": writer["workflows"][0]["name"],
                                                                     "reasons": ["template missing"]}]
    assert j2_realization.drop_templates(plan_with(T1, goal), {}, goal) == []      # T1 kept; the others null and write nothing


def realization_result(p):
    return {"plan": p, "held": {}, "scores": {}, "waiting_on_identity": [], "plan_confidence": 0.9}


def test_i7_proposal_rows_carry_the_templates_paths_while_on(on, goal):
    t = copy.deepcopy(T1)
    t["files"].append({"path": "./Notes.md", "format": "text", "rules": [{"rule": "min_words", "min": 1, "from": "goal"}]})
    p = plan_with(t, goal)
    p["workflows"][0]["writes"] = ["summary.md"]
    rows, _ = j2_realization.proposal_brief(realization_result(p))
    first = next(r for r in rows if r["name"] == p["workflows"][0]["name"])
    assert first["writes"] == ["summary.md", "research.md", "Notes.md"]      # existing writes, the template's paths, research.output
    assert all("writes" not in r for r in rows if r is not first)            # a null template carries nothing


def test_i7_off_proposal_rows_are_unchanged(monkeypatch, goal):
    monkeypatch.delenv("J2_WORKFLOW_TEMPLATES", raising=False)
    rows, _ = j2_realization.proposal_brief(realization_result(plan_with(T1, goal)))
    assert all("writes" not in r for r in rows)


def test_on_the_judge_asks_tp1_and_tp2_only_where_a_template_is(on, goal):
    p = plan_with(T1, goal)
    spec = j2_realization.judge_spec(p, [], templates=True)
    first, rest = p["workflows"][0]["name"], [w["name"] for w in p["workflows"][1:]]
    assert {"TP1", "TP2"} <= set(spec[first]) and spec[first]["TP1"][:2] == ("template", 0.25)
    assert spec[first]["TP2"][:2] == ("template", 0.15)
    assert all("TP1" not in spec[n] and "TP2" not in spec[n] for n in rest)


def test_a_workflow_whose_template_fails_keeps_its_score_and_no_round_is_paid_for_it(on, goal):
    # mocks: the judge answers "no" to TP1 for the first workflow and "yes" to everything else; the repair brings nothing
    r = j2_realization.plan_goal(goal, web=False, log=lambda m: None, mocks=mocks_failing_tp1(goal, T1), trail=True)
    first = r["plan"]["workflows"][0]["name"]
    assert len(r["rounds"]) == 1 and _planner_calls(r) == 2      # D845: no revision for a template; the plan and one repair
    assert r["plan"]["workflows"][0]["template"] is None
    assert r["templates_dropped"] == [{"workflow": first, "reasons": [ANY_STR_CONTAINING("TP1")]}]
    assert first not in [x["workflow"] for x in r["not_ready"]] and r["scores"][first]["score"] >= j2_realization.THRESHOLD
    assert first not in r["held"] and r["plan_confidence"] >= j2_realization.THRESHOLD
    assert "template_no" not in r["scores"][first] and "template" not in r["scores"][first]["checks"]
    assert r["rounds"][-1]["plan"]["workflows"][0]["template"] == T1      # the judged round keeps what the judge saw
    seen = r["rounds"][-1]["scores"][first]
    assert list(seen["template_no"]) == ["TP1"] and seen["failed"] == [] and seen["score"] == r["scores"][first]["score"]


def test_a_failed_template_is_repaired_once_and_kept_when_the_judge_says_yes(on, goal):
    """D845: the repair asks for the template alone and the judge is asked TP1 and TP2 alone."""
    m, asked = mocks_failing_tp1(goal, T1), []
    first = plan_with(T1, goal)["workflows"][0]["name"]
    better = {**copy.deepcopy(T1), "unchecked": [*T1.get("unchecked", []), {"from": "done_test", "why": "proved by the tests"}]}
    say_no = m["judge"]

    def judge(rnd, p, spec):
        asked.append(spec)
        fixed = p["workflows"][0]["template"] == better
        return j2_realization.mock_judge(spec) if fixed else say_no(rnd, p, spec)
    r = j2_realization.plan_goal(goal, web=False, log=lambda m: None, mocks={
        **m, "judge": judge, "templates": lambda: json.dumps({"templates": [{"workflow": first, "template": better},
                                                                           {"workflow": "no such workflow", "template": better}]})})
    assert r["plan"]["workflows"][0]["template"] == better and r["templates_dropped"] == []
    assert {n: set(q) for n, q in asked[-1].items()} == {first: {"TP1", "TP2"}}
    assert r["scores"][first] == {k: v for k, v in r["rounds"][-1]["scores"][first].items() if k != "template_no"}


def test_a_template_still_failing_the_lint_after_the_last_round_is_dropped(on, goal):
    bad = {**T1, "files": [{"path": "research.md", "format": "markdown", "rules": []}]}      # L3 every round
    r = j2_realization.plan_goal(goal, web=False, log=lambda m: None, mocks=mocks_with_template(goal, bad))
    assert r["plan"]["workflows"][0]["template"] is None and "L3" in r["templates_dropped"][0]["reasons"][0]
    assert r["templates_dropped"][0]["workflow"] == r["plan"]["workflows"][0]["name"]
    assert any("L3" in f for f in r["plan_faults"])      # the last plan check named it


def test_drop_templates_keeps_a_clean_template(on, goal):
    p = plan_with(T1, goal)
    spec = j2_realization.judge_spec(p, [], templates=True)
    scores = {n: j2_realization.settle(json.loads(j2_realization.mock_judge({n: q}))["answers"][0], q) for n, q in spec.items()}
    assert j2_realization.drop_templates(p, scores, goal) == []
    assert p["workflows"][0]["template"] == T1


def test_on_only_plan_goal_asks_tp1_and_tp2(on, goal):
    # the charter-change path (j2_change.judged) calls judge_spec without templates: it asks no TP question
    p = plan_with(T1, goal)
    assert all("TP1" not in q and "TP2" not in q for q in j2_realization.judge_spec(p, []).values())
    assert all("TP1" not in q for q in j2_realization.judge_spec(p, [], ["Plan"], {"Plan": [1]}).values())


def _planner_calls(r):
    return sum(1 for c in r["trail"] if c["who"] == "adaptation")


@pytest.mark.parametrize("builder", ["default", "deliverables"])
def test_on_an_offline_run_that_writes_documents_is_clean(offline, goal, builder):
    docs = [{"file": "notes.md", "why": "w"}]
    def run():
        if builder == "default":
            return j2_realization.plan_goal(goal, web=False, log=lambda m: None, documents=docs, trail=True)
        brief = {"statement": goal["statement"], "brief": True}
        return j2_realization.plan_goal(brief, web=False, log=lambda m: None, types=j2_realization.type_list(), documents=docs,
                                        trail=True, mocks=j2_realization.deliverable_mocks(brief, ["website"], documents=lambda: docs))
    off = run()
    offline.setenv("J2_WORKFLOW_TEMPLATES", "1")
    r = run()
    writer = next(w for w in r["plan"]["workflows"] if "notes.md" in (w.get("writes") or []))
    assert r["plan_faults"] == [] and isinstance(writer["template"], dict) and r["templates_dropped"] == []
    assert _planner_calls(r) == _planner_calls(off) and r["calls"] == off["calls"]
