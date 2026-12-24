"""D876 (P315): a workflow agent's prompt opens with its stage's role and usual method; the planner's instructions agree with the plan check and with
the no-web rule. No live model."""
import json

from test_engine_patches import j2ft  # noqa: F401


def system_of(run, monkeypatch, j2ft, stage):
    """The system prompt W-1 gets when its workflow has this stage."""
    monkeypatch.setitem(j2ft.NAMES, "W-1", "W-1 Builder")
    monkeypatch.setattr(run, "workflows", [{"id": "W-1", "name": "One", "stage": stage, "status": "running"}])
    seen = []

    def ask(tag, system, user, mock, **k):
        seen.append(system)
        return json.dumps({"say": "x"})
    monkeypatch.setattr(j2ft, "_ask", ask)
    run.call("W-1", "{}", "TASK", lambda: json.dumps({"say": "x"}))
    return seen[0]


def test_a_workflow_agent_opens_with_its_role_and_method(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261224-100000-0003")
    design = next(s for s in j2ft.j2_realization.load_stages() if s["id"] == "design")
    text = system_of(run, monkeypatch, j2ft, "design")
    assert text.startswith(f"You are the Design Lead. This is how you work: {design['approach']}.") and "goal and checks come first" in text
    assert "You are W-1 Builder." in text, "its own role text still follows"
    for stage in ("build", None, "gone"):
        assert "This is how you work" not in system_of(run, monkeypatch, j2ft, stage)


def test_the_format_asks_for_what_the_plan_check_wants(j2ft):
    r = j2ft.j2_realization
    assert "exactly the stages that list it in owns_factors; [] for a budget factor" in r.PLAN_FMT
    stages = [{"id": "design", "goal": "g", "done_test": "t", "owns_factors": ["how it looks"]}, {"id": "build", "goal": "g", "done_test": "t"}]
    plan = {"stages": stages, "unplaced": [], "open_facts": [], "workflows": [{"name": "Make it", "stage": "build"}],
            "factors": [{"name": "how it looks", "source": "general", "why": "w", "stages": ["design"]}]}
    says = lambda: [f for f in r.plan_faults(plan, {"done_when": []}) if "must agree" in f]
    assert not says()
    plan["factors"][0]["stages"] = ["design", "build"]      # a stage it only affects: what the old wording asked for
    assert says()


def test_one_rule_when_there_is_no_web(j2ft):
    r = j2ft.j2_realization
    notes = {s["id"]: s.get("note", "") for s in r.load_stages()}
    assert "Without web access, don't plan it" in notes["market_research"] and "Without web access, plan only" in notes["technical_research"]
    assert "Do not plan research workflows" in r._web_note(False)
