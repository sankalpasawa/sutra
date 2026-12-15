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


def scripted_planner(j2ft, monkeypatch, plan, run=None):
    """Adaptation's choice of the deliverable after the charter (P148, D625), scripted; every call is counted."""
    calls = []
    call = run.call

    def scripted(fn, fmt, task, mock, *a, **k):
        if fn == "adaptation" and '"deliverables"' in fmt:
            calls.append(task)
            return json.loads(json.dumps(plan))
        return call(fn, fmt, task, mock, *a, **k)
    monkeypatch.setattr(run, "call", scripted)
    return calls


def chartered(run):
    run.goal = {"statement": run.request, "done_when": ["one", "two", "three"], "facts": []}
    return run


# ---- D503 (P81): when the charter does not say what is delivered, Identity asks, the likely choice first (P148, D625: after it)
def test_p81_an_unclear_deliverable_is_asked_once_and_the_pick_is_built_and_kept_in_the_charter(j2ft, tmp_path, monkeypatch):
    page = j2ft.j2_types.page_type()
    run = chartered(fresh(j2ft, tmp_path, "Something for my clinic's waiting line, about the source of the delays."))
    calls = scripted_planner(j2ft, monkeypatch, {"deliverables": [{"type": page, "why": "a page shows the line"}], "named": False,
                                                 "alternatives": [FT, "no_such_type"]}, run)
    assert run._choose_output() is None and run.paused["kind"] == "deliverable"
    q = run.paused["questions"][0]
    assert q["options"] == [f"{j2ft.j2_types.info(page)['label']} ({page})", f"{j2ft.j2_types.info(FT)['label']} ({FT})"]
    assert run.chat[-1]["who"] == "identity" and "deliverable" in j2ft.DECISION_PAUSES
    assert run._deliverable_answer(run.paused["handoff"], q, "Option 2") is True
    run.paused = None
    assert run._choose_output() is True and run.output == FT and len(calls) == 1      # the choice asked about, not a second call
    fact = {"fact": f"The run delivers the {j2ft.j2_types.info(FT)['label']} ({FT}): the Requester chose it", "kind": "deliverable"}
    assert run.goal["facts"] == [fact] and run._fact_problems(run.goal) == []      # code's fact, not one to find in the brief


def test_p81_a_named_deliverable_or_a_start_page_choice_asks_nothing(j2ft, tmp_path, monkeypatch):
    page = j2ft.j2_types.page_type()
    run = chartered(fresh(j2ft, tmp_path, "Build a script that copies my files."))
    scripted_planner(j2ft, monkeypatch, {"deliverables": [{"type": FT, "why": "a script"}], "named": True, "alternatives": [page]}, run)
    assert run._choose_output() is True and not run.paused and run.output == FT
    run = chartered(fresh(j2ft, tmp_path / "b", "Something for my clinic."))
    scripted_planner(j2ft, monkeypatch, {"deliverables": [{"type": FT, "why": "x"}]}, run)      # an older reply: no "named"
    assert run._choose_output() is True and not run.paused


def test_p81_the_planner_is_asked_whether_the_brief_named_it():
    from sutra_app.engine import j2_realization
    fmt = j2_realization.plan_fmt(types=[])
    assert '"named": bool' in fmt and '"alternatives": [str]' in fmt


# ---- D616 (P147): a brief that reads the Requester's own accounts lands on a deliverable whose form runs, or the Requester is asked
TYPES = [{"name": "website", "form": "page", "needs": [], "after": []}, {"name": "documents", "form": "notes", "needs": [], "after": []},
         {"name": FT, "form": "agent", "needs": [], "after": []}]


def real_data_faults(j2ft, plan, picked=False):
    """The faults the plan's needs_real_data adds: those of the plan minus those of the same plan without the field."""
    bare = {k: v for k, v in plan.items() if k != "needs_real_data"}
    without = j2ft.j2_realization.deliverable_faults(bare, TYPES)
    return [f for f in j2ft.j2_realization.deliverable_faults(plan, TYPES, picked=picked) if f not in without]


def typed(*names, new=None, **top):
    ds = [{"type": n, "why": "w"} for n in names] + ([{"type": "mail_digest", "why": "w", "new": new}] if new else [])
    return {"deliverables": ds, "workflows": [{"name": f"Build {d['type']}", "serves": d["type"]} for d in ds], **top}


def test_p147_runs_says_whether_a_form_has_a_test_runner(j2ft):
    runs = j2ft.j2_types.runs
    assert runs("agent") is True
    assert [runs(f) for f in ("notes", "page", "document", "no_such_form", None)] == [False] * 5


def test_p147_a_real_data_plan_with_no_runnable_deliverable_gets_one_fault_with_tools_on(j2ft, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    faults = real_data_faults(j2ft, typed("website", "documents", needs_real_data=True))
    assert len(faults) == 1 and FT in faults[0] and "agent" in faults[0] and "needs_real_data" in faults[0]
    assert real_data_faults(j2ft, typed("documents", FT, needs_real_data=True)) == []      # any deliverable that runs, not only the first
    assert real_data_faults(j2ft, typed("documents", new={"label": "Mail digest", "form": "agent"}, needs_real_data=True)) == []      # a new type whose form runs
    assert real_data_faults(j2ft, typed("documents", new={"label": "Mail notes", "form": "notes"}, needs_real_data=True)) != []
    assert real_data_faults(j2ft, typed("documents", needs_real_data=False)) == []
    assert real_data_faults(j2ft, typed("documents", needs_real_data="true")) == []      # only a JSON true
    assert real_data_faults(j2ft, typed("documents", needs_real_data=True), picked=True) == []      # a start-page pick: asked instead


def test_p147_no_runnable_type_in_types_is_named_none(j2ft, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    faults = j2ft.j2_realization.deliverable_faults(typed("documents", needs_real_data=True), TYPES[:2])
    assert any("(in TYPES: none;" in f for f in faults)


def test_p147_with_tools_off_a_real_data_plan_gets_no_fault(j2ft):
    assert not j2ft.llm.tools_on()
    assert real_data_faults(j2ft, typed("website", "documents", needs_real_data=True)) == []


def test_p147_the_planner_states_needs_real_data_once_per_brief():
    from sutra_app.engine import j2_realization
    for fmt in (j2_realization.plan_fmt(types=[]), j2_realization.TYPE_FMT):      # P148 (D625): Adaptation's choice after the charter
        assert '"needs_real_data": bool (true when what this brief asks for reads the Requester\'s own accounts or services' in fmt
        assert fmt.count('"needs_real_data"') == 1


def test_p147_the_d503_question_lists_runnable_types_first_when_the_brief_needs_real_data(j2ft, tmp_path, monkeypatch):
    page = j2ft.j2_types.page_type()
    label = lambda k: f"{j2ft.j2_types.info(k)['label']} ({k})"      # noqa: E731
    for real, order in ((True, [FT, page]), (None, [page, FT]), (False, [page, FT])):
        run = chartered(fresh(j2ft, tmp_path / str(real), "Something from my Slack, every morning."))
        plan = {"deliverables": [{"type": page, "why": "a page shows it"}], "named": False, "alternatives": [page, FT]}
        scripted_planner(j2ft, monkeypatch, plan if real is None else {**plan, "needs_real_data": real}, run)
        assert run._choose_output() is None and run.paused["questions"][0]["options"] == [label(k) for k in order]


def start_page(j2ft, tmp_path, monkeypatch, pick, real=True, tools=True):
    if tools:
        monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = chartered(fresh(j2ft, tmp_path, "A digest of my Gmail and Slack every morning."))
    run._apply_output(pick)
    calls = scripted_planner(j2ft, monkeypatch, {"deliverables": [{"type": pick, "why": "the start page"}], "named": True,
                                                 "needs_real_data": real, "alternatives": []}, run)
    seen = {}
    return run, calls, seen


def test_p147_a_start_page_pick_that_cannot_run_is_asked_once_and_keep_keeps_it(j2ft, tmp_path, monkeypatch):
    run, calls, seen = start_page(j2ft, tmp_path, monkeypatch, "documents")
    assert run._choose_output() is None and run.paused["kind"] == "deliverable"
    assert "on the start page: include it" in calls[0]      # P148 (D625): Adaptation is told of the pick, which is never faulted
    q = run.paused["questions"][0]
    notes = j2ft.j2_types.info("documents")["label"]
    assert q["options"][0] == f"Keep the {notes} (documents)" and f"({FT})" in q["options"][1] and len(q["options"]) >= 2
    said = run.chat[-1]["text"]
    assert "nothing in this run will read your accounts or services" in said and "stay open" in said
    assert run._deliverable_answer(run.paused["handoff"], q, "keep") is True
    run.paused = None
    assert run._choose_output() is True and run.output == "documents" and len(calls) == 1 and not run.paused
    r = {"plan": {"needs_real_data": True}, "deliverables": ["documents"]}
    assert run._deliverable_ask(r) is False and r["deliverables"] == ["documents"]      # answered: never asked again in this run


def test_p147_a_start_page_pick_switched_to_a_runnable_type_builds_that_type(j2ft, tmp_path, monkeypatch):
    run, calls, _ = start_page(j2ft, tmp_path, monkeypatch, "documents")
    assert run._choose_output() is None
    assert run._deliverable_answer(run.paused["handoff"], run.paused["questions"][0], "Option 2") is True
    run.paused = None
    assert run._choose_output() is True and run.output == FT and len(calls) == 1
    assert run.__dict__.get("type_by_adaptation") and run._checks_missing()      # its checks are Adaptation's to give now


def test_p147_a_start_page_pick_is_not_asked_when_it_runs_needs_no_real_data_or_tools_are_off(j2ft, tmp_path, monkeypatch):
    for n, (pick, real, tools) in enumerate(((FT, True, True), ("documents", False, True), ("documents", None, True), ("documents", True, False))):
        monkeypatch.delenv("J2_AGENT_TOOLS", raising=False)
        run, _, _ = start_page(j2ft, tmp_path / str(n), monkeypatch, pick, real, tools)
        assert run._choose_output() is True and not run.paused and run.output == pick, (pick, real, tools)


def test_p147_on_a_fresh_install_a_real_data_brief_makes_a_new_agent_type_and_its_build_is_reworked_not_refused(tmp_path, monkeypatch):
    """A fresh install ships no type whose form runs (website, documents). The fault points the planner to a new type in a form that
    runs; that type is made (j2_types.create), the run builds it, and D603 asks its real-data workflow for a real run (the runner
    reason) instead of the dead end of a form with no runner."""
    from test_engine_patches import fresh_j2
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        monkeypatch.setenv("J2_AGENT_TOOLS", "1")
        t = j2.j2_types
        assert j2.llm.tools_on() and not [k for k in t.names() if t.runs(t.info(k)["form"])]      # nothing that runs yet
        types = j2.j2_realization.type_list()
        stock = {"deliverables": [{"type": "website", "why": "a page"}], "named": True, "needs_real_data": True, "alternatives": [], "sends": []}
        assert [f for f in j2.j2_realization.deliverable_faults(stock, types)
                if "(in TYPES: none; or a new type of the form agent)" in f]      # where it points: no type runs, a new one in the agent form
        plan = {**stock, "deliverables": [{"type": "morning_digest", "why": "a program reads the accounts",
                                           "new": {"label": "Morning digest", "form": "agent"}}]}
        assert not [f for f in j2.j2_realization.deliverable_faults(plan, types) if "needs_real_data" in f]      # the new agent type clears it
        run = chartered(fresh(j2, tmp_path, "Every morning, read my Slack and Gmail and send me a short digest."))
        scripted_planner(j2, monkeypatch, {k: v for k, v in plan.items() if k != "sends"}, run)      # P148 (D625): after the charter
        assert run._choose_output() is True and not run.paused and run.output == "morning_digest"
        assert "morning_digest" in t.names() and t.runs(t.info("morning_digest")["form"]) and run.out.get("test_runner")
        assert any(m["text"].startswith("New type morning_digest (Morning digest): made in the agent form") for m in run.chat)
        w = {"id": "W-1", "kind": "build", "needs_real_data": True}
        assert run._real_data_problem(w) == [j2.REAL_DATA_BUILD_RUNNER]      # rework: read the data with a real run
        assert run._real_data_problem({**w, "real_run": {"command": ["python3", "digest.py"]}}) == []      # and with one, it is built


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
    assert "judge" not in batch[0] and "judge" not in batch[1]      # P190 (D674): a word match warns, never refuses
    assert any("Warning:" in str(m.get("text")) and "Task Scheduler" in str(m.get("text")) for m in run.chat)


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
