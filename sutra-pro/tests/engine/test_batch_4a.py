"""Batch 4a: Identity asks what is delivered when the brief does not say (P81 D503), this computer's facts and a plan that uses a
scheduler it lacks (P82 D504), the repo's hook paths (D505), Identity's prompt on real runs (D506). Made-up runs, a scripted
deliverables planner, no network, no model."""
import json
import os
import re
from pathlib import Path

from test_engine_patches import FT, j2ft  # noqa: F401

REPO_ROOT = Path(__file__).resolve().parents[3]
MAC = {"fact": "Schedulers on this computer: launchd, cron", "kind": "host", "system": "macOS", "schedulers": ["launchd", "cron"]}


def fresh(j2ft, tmp_path, request):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261203-170000-0001")
    run.request = request
    os.makedirs(run.dir, exist_ok=True)
    return run


def scripted_planner(j2ft, monkeypatch, plan):
    """The deliverables planner's answer, as plan_goal returns it; every call is counted."""
    calls = []

    def plan_goal(goal, **kw):
        calls.append(goal)
        return {"plan": json.loads(json.dumps(plan)), "deliverables": [d["type"] for d in plan["deliverables"]], "plan_faults": [],
                "calls": 1, "trail": []}
    monkeypatch.setattr(j2ft.j2_realization, "plan_goal", plan_goal)
    monkeypatch.setattr(j2ft.j2_realization, "documents", lambda p, first: ([], []))
    monkeypatch.setattr(j2ft.j2_realization, "new_types", lambda p: {})
    return calls


# ---- D503 (P81): when the brief does not say what is delivered, Identity asks, the likely choice first
def test_p81_an_unclear_deliverable_is_asked_once_and_the_pick_is_built_and_kept_in_the_charter(j2ft, tmp_path, monkeypatch):
    page = j2ft.j2_types.page_type()
    run = fresh(j2ft, tmp_path, "Something for my clinic's waiting line, about the source of the delays.")
    calls = scripted_planner(j2ft, monkeypatch, {"deliverables": [{"type": page, "why": "a page shows the line"}], "named": False,
                                                 "alternatives": [FT, "no_such_type"], "sends": []})
    assert run._plan_stages() is False and run.paused["kind"] == "deliverable"
    q = run.paused["questions"][0]
    assert q["options"] == [f"{j2ft.j2_types.info(page)['label']} ({page})", f"{j2ft.j2_types.info(FT)['label']} ({FT})"]
    assert run.chat[-1]["who"] == "identity" and "deliverable" in j2ft.DECISION_PAUSES
    assert run._deliverable_answer(run.paused["handoff"], q, "Option 2") is True
    run.paused = None
    assert run._plan_stages() is None and run.output == FT and len(calls) == 1      # the plan asked about, not a second planner call
    goal = {"statement": "x", "done_when": ["y"], "facts": []}
    run._code_facts(goal)
    fact = {"fact": f"The run delivers the {j2ft.j2_types.info(FT)['label']} ({FT}): the Requester chose it", "kind": "deliverable"}
    assert goal["facts"] == [fact] and run._fact_problems(goal) == []      # code's fact, not one to find in the brief


def test_p81_a_named_deliverable_or_a_start_page_choice_asks_nothing(j2ft, tmp_path, monkeypatch):
    page = j2ft.j2_types.page_type()
    run = fresh(j2ft, tmp_path, "Build a script that copies my files.")
    scripted_planner(j2ft, monkeypatch, {"deliverables": [{"type": FT, "why": "a script"}], "named": True, "alternatives": [page], "sends": []})
    assert run._plan_stages() is None and not run.paused and run.output == FT
    run = fresh(j2ft, tmp_path / "b", "Something for my clinic.")
    scripted_planner(j2ft, monkeypatch, {"deliverables": [{"type": FT, "why": "x"}], "sends": []})      # an older reply: no "named"
    assert run._plan_stages() is None and not run.paused


def test_p81_the_planner_is_asked_whether_the_brief_named_it():
    from sutra_app.engine import j2_realization
    fmt = j2_realization.plan_fmt(types=[])
    assert '"named": bool' in fmt and '"alternatives": [str]' in fmt


# ---- D504 (P82): this computer's facts, and a plan that uses a scheduler it does not have
def test_p82_host_facts_name_the_system_python_and_schedulers(j2ft, tmp_path, monkeypatch):
    facts = j2ft.host_facts()
    assert [f["kind"] for f in facts] == ["host"] * 3 and facts[0]["fact"].startswith("This computer runs ")
    assert re.fullmatch(r"Built programs run with Python 3\.\d+\.\d+|No Python 3\.10 or later was found for built programs", facts[1]["fact"])
    assert facts[2]["fact"] == "Schedulers on this computer: " + (", ".join(facts[2]["schedulers"]) or "none")
    assert j2ft.host_schedulers("Darwin")[0] == "launchd" and j2ft.host_schedulers("Windows") == ["Task Scheduler"]
    run = fresh(j2ft, tmp_path, "Build a script that runs every morning.")
    goal = {"statement": "x", "done_when": ["y"], "facts": []}
    run._code_facts(goal)
    assert goal["facts"] == []      # offline: no host facts, so an offline run's prompts do not depend on the machine
    monkeypatch.setattr(j2ft.llm, "MOCK", False)
    run._code_facts(goal)
    run._code_facts(goal)
    assert [f["fact"] for f in goal["facts"]] == [f["fact"] for f in facts] and run._fact_problems(goal) == []


def test_p82_a_plan_that_uses_a_scheduler_the_computer_lacks_is_refused(j2ft, tmp_path):
    from sutra_app.engine import j2_realization
    goal = {"statement": "x", "done_when": ["y"], "facts": [MAC]}
    windows = {"name": "Schedule the digest", "goal": "Register a Windows Task Scheduler job with schtasks /create at 09:00"}
    mac = {"name": "Schedule the digest", "goal": "Install a LaunchAgents plist and load it with launchctl"}
    faults = j2_realization.host_faults({"workflows": [windows, mac]}, goal)
    assert faults == ["workflow Schedule the digest: it uses Task Scheduler, which this computer does not have (macOS; schedulers: "
                      "launchd, cron): use one it has"]
    assert j2_realization.host_faults({"workflows": [windows]}, {"facts": []}) == []      # no host facts: nothing is checked
    assert faults[0] in j2_realization.plan_faults({"workflows": [windows]}, goal)
    run = fresh(j2ft, tmp_path, "x")
    run.goal = goal
    batch = run._host_judge([{"name": "Schedule the digest", "goal_gap": windows["goal"]}, {"name": "Mac one", "goal_gap": mac["goal"]}])
    assert batch[0]["judge"]["ready"] is False and batch[0]["judge"]["weakest"] == "host" and "Task Scheduler" in batch[0]["judge"]["missing"][0]
    assert "judge" not in batch[1]


# ---- D505: the repo's hooks are found from the project folder, wherever Claude Code starts
def test_d505_every_repo_hook_command_uses_the_project_folder():
    settings = json.loads((REPO_ROOT / ".claude" / "settings.json").read_text(encoding="utf-8"))
    commands = [h["command"] for arr in settings["hooks"].values() for m in arr for h in m["hooks"]]
    assert len(commands) == 12 and not any("/Users/" in c for c in commands)
    mine = [c for c in commands if ".claude/hooks/" in c]
    assert len(mine) == 11 and all('"$CLAUDE_PROJECT_DIR"/.claude/hooks/' in c for c in mine)
    for c in mine:
        script = c.split('"$CLAUDE_PROJECT_DIR"/', 1)[1].split()[0]
        assert (REPO_ROOT / script).is_file(), script
    assert "bash ../holding/hooks/policy-coverage-gate.sh" in commands      # left for its owner


# ---- D506: Identity's prompt says what code asks about a real run
def test_d506_identitys_prompt_says_code_asks_before_reading_real_data_and_before_a_send():
    from sutra_app.engine import j2
    text = Path(j2.J2_DIR, "identity.md").read_text(encoding="utf-8")
    line = next(x for x in text.splitlines() if x.startswith("- A planned real run is code's"))
    assert "before its program first reads the Requester's real data, sending nothing" in line and "before a run that sends anything sends it" in line
    assert "Never ask the Requester whether to run it, whether it may read or send, or whether it ran" in line
