"""D862 to D870: ten general improvements after the short test run of 22 December (j2-20261222-112154-8aee), each checked here on
goals that are not that run's. Offline only."""
import json

import pytest

import test_builder_retry_sut77 as retry
from sutra_app.engine import j2_realization, model_choice, wf_skills, wf_skills_run
from test_engine_patches import inbox_run, j2ft  # noqa: F401
from test_wf_skills_engine import BODY, DESC, a_run, lib, on, pick  # noqa: F401

WF = retry.wf


# ---- D862: one meaning for what the parts share
def test_d862_the_shared_meanings_are_asked_for_with_the_quality_points():
    text = j2_realization.choose_text() + j2_realization.QUALITY_TEXT
    assert "could be read in two ways" in text and "field names" in text


# ---- D863: a pass that names something missing is no pass
def finding(n, verdict, missing=None, **kw):
    return {"id": f"F-{n}", "item": n, "criterion": "c", "verdict": verdict, "evidence": "read it", "missing": [missing] if missing else [], **kw}


@pytest.mark.parametrize("verdict,missing,want", [
    ("PASS", None, "PASS"), ("PASS", "", "PASS"), ("PASS_WITH_WARNING", None, "PASS_WITH_WARNING"),
    ("PASS_WITH_WARNING", "the loan table has no interest column", "NEEDS_REVISION"),
    ("PASS", "two of the five sources are not cited", "NEEDS_REVISION"),
    ("BLOCKED_BY_EVIDENCE", "no receipt", "BLOCKED_BY_EVIDENCE")])
def test_d863_a_pass_with_a_missing_part_goes_back(inbox_run, verdict, missing, want):  # noqa: F811
    crit = inbox_run.goal["done_when"][:1]
    row = inbox_run._audit_findings([finding(1, verdict, missing)], crit)[0][0]
    rub = inbox_run._audit_rubric([{"id": "U-1", "verdict": verdict, "evidence": "read it", "missing": [missing] if missing else []}], (("U-1", "in use"),))[0]
    for x in (row, rub):
        assert x["verdict"] == want and x["pass"] is (want.startswith("PASS"))
        assert (f"Missing: {missing}" in x["note"]) is (want == "NEEDS_REVISION")


def test_d863_only_a_list_names_what_is_missing(inbox_run):  # noqa: F811
    assert inbox_run._held_to({"missing": "none"}, "PASS", "n") == ("PASS", "n") == inbox_run._held_to({}, "PASS", "n")


# ---- D865: a part that joins many others is harder than one of them
@pytest.mark.parametrize("reads,model", [(0, "haiku"), (4, "haiku"), (5, "sonnet"), (9, "sonnet")])
def test_d865_a_part_that_joins_five_others_gets_the_stronger_model(reads, model):
    h = model_choice.how("operate", "code", None, ["test-passed"], True, reads=reads)
    assert h["model"] == model and (f"joins the work of {reads} others" in h["reason"]) is (reads >= 5)
    assert model_choice.how("operate", "judge", None, [], True, reads=3)["model"] == "sonnet"


# ---- D867: the schedule is asked for once, then read from the dependencies
def queue(run, *rows):
    run.workflows = [{"id": i, "name": i.lower(), "status": "registered", "dependencies": list(deps), "outputs": [f"{i}.py"],
                      "cost": 1, "calls_used": 0, "retries_used": 0, "envelope": {}} for i, deps in rows]


@pytest.fixture
def scheduler(inbox_run, monkeypatch):  # noqa: F811
    asked, sent = [], []

    def call(fn, fmt, task, mock, **kw):
        asked.append(fn)
        return {**json.loads(mock()), **scheduler_reply}
    scheduler_reply = {}
    monkeypatch.setattr(inbox_run, "call", call)
    monkeypatch.setattr(inbox_run, "_handoff", lambda to, **h: sent.append((to, h)))
    monkeypatch.setattr(inbox_run, "_settle_holds", lambda *a: True)
    monkeypatch.setattr(inbox_run, "_hold_problems", lambda *a: {})
    return inbox_run, asked, sent, scheduler_reply


def test_d867_the_same_queue_is_scheduled_by_code(scheduler):
    run, asked, sent, _ = scheduler
    queue(run, ("W-1", ()), ("W-2", ("W-1",)))
    run._turn_coordination({})
    run.workflows[0]["status"] = "done"
    run._turn_coordination({})
    assert asked == ["coordination"] and [h["wid"] for _, h in sent] == ["W-1", "W-2"]
    run.workflows[1]["status"] = "done"
    queue_more = {"id": "W-3", "name": "fix", "status": "registered", "dependencies": [], "outputs": ["x.py"], "cost": 1, "calls_used": 0,
                  "retries_used": 0, "envelope": {}}
    run.workflows.append(queue_more)
    run._turn_coordination({})
    assert len(asked) == 2 and sent[-1][1]["wid"] == "W-3", "new work is asked about"


def test_d867_a_hold_for_its_own_reason_stays_coordinations_call(scheduler):
    run, asked, sent, reply = scheduler
    queue(run, ("W-1", ()), ("W-2", ()))
    reply["holds"] = [{"id": "W-2", "missing": "its check names a file no one writes"}]
    run._turn_coordination({})
    run.workflows[0]["status"] = "done"
    run._turn_coordination({})
    assert len(asked) == 2 and [h["wid"] for _, h in sent] == ["W-1"]


@pytest.mark.parametrize("why, dep, ask", [
    (None, {}, None),
    ("its dependency failed", {"status": "failed"}, None),
    ("its dependency is done but its checks failed", {"checks_failed": ["W-1.a1"]}, None),
    ("an open request names it", {}, {"id": "A-1", "to": "adaptation", "do": "Correct W-2's check first.", "status": "open"}),
    (None, {}, {"id": "A-1", "to": "adaptation", "do": "Correct W-2's check first.", "status": "done"}),
    (None, {}, {"id": "A-1", "to": "adaptation", "do": "Correct W-20's check first.", "status": "open"}),
    ("it needs what no workflow of the run is", {"extra": "runner"}, None)])
def test_d872_when_a_wait_ends_coordination_is_asked_again_only_for_a_reason(scheduler, why, dep, ask):
    run, asked, sent, reply = scheduler
    queue(run, ("W-1", ()), ("W-2", ("W-1", *filter(None, [dep.get("extra")]))))
    run.also_asks = [ask] if ask else []
    run._turn_coordination({})
    run.workflows[0].update({"status": "done", **{k: v for k, v in dep.items() if k != "extra"}})
    reply["holds"] = [{"id": "W-2", "missing": "what W-1 made is not good enough"}]
    run._turn_coordination({})
    assert len(asked) == (2 if why else 1), why
    assert [h.get("wid") for _, h in sent] == (["W-1"] if why else ["W-1", "W-2"]), "a hold it gives is kept"


def test_d872_the_reason_is_asked_about_once(scheduler):
    run, asked, sent, _ = scheduler
    queue(run, ("W-1", ()), ("W-2", ("W-1",)), ("W-3", ("W-1",)))
    run._turn_coordination({})
    run.workflows[0].update(status="done", checks_failed=["W-1.a1"])
    run._turn_coordination({})
    run.workflows[1]["status"] = "done"
    run._turn_coordination({})
    assert len(asked) == 2 and sent[-1][1]["wid"] == "W-3", "cleared to run, and only waited for the slot"


# ---- D868: a skill whose work had to be repaired later loses its place
def test_d868_a_later_repair_counts_against_the_skill_once(j2ft, tmp_path, monkeypatch, on):  # noqa: F811
    wf_skills.save("paged-services", DESC, BODY)
    wf_skills.save("budget-rounding", "How to round money in a yearly budget table. Use when a report adds up monthly amounts.",
                          BODY.replace("page", "month").replace("token", "total"))
    run, w, *_ = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    wf_skills_run.brief(run, w, "TASK", {"cwd": str(tmp_path)})
    run.calls += 1
    run.call_log.append({"id": run.calls, "fn": "W-1"})
    wf_skills_run.settle(run, w, {}, True, 1)
    assert [u["passed"] for u in wf_skills.uses("paged-services")] == [True] and wf_skills.index()[0]["name"] == "paged-services"
    for wid, more in (("W-8", {}), ("W-9", {"fixes": ["F-1"]}), ("W-10", {"fixes": ["F-1"]})):      # W-8 changes it, no finding: no repair
        wf_skills_run.settle(run, {"id": wid, "fix_of": "W-1", **more}, {}, True, 1)
    rows = wf_skills.uses("paged-services")
    assert [u["passed"] for u in rows] == [True, False] and rows[1]["notes"] == ["repaired later by W-9"]
    wf_skills.record_use("budget-rounding", 1, True)
    assert [(r["name"], r["used"], r["passed"]) for r in wf_skills.index()] == [("budget-rounding", 1, 1), ("paged-services", 2, 1)]


# ---- D869: a checklist check that guessed a test's name runs the test the item's builder wrote
@pytest.mark.parametrize("wrote,want", [(["tests/test_loans.py"], "tests/test_loans.py"),
                                        (["tests/test_loans.py", "tests/test_rates.py"], "tests/test_guess.py")])
def test_d869_a_guessed_test_name_runs_the_builders_own_test(j2ft, inbox_run, monkeypatch, tmp_path, wrote, want):  # noqa: F811
    item, ran = inbox_run.goal["done_when"][0], []
    inbox_run.workflows[:] = [{"id": "W-1", "status": "done", "item_status": {item: {"status": "built", "reason": ""}},
                               "atoms": [{"verification": [{"type": "test-passed", "target": t} for t in wrote]}]}]
    inbox_run.folder, inbox_run.out = "x", {**inbox_run.out, "test_runner": "python"}
    inbox_run._out_dir = lambda *a: str(tmp_path)
    monkeypatch.setattr(j2ft, "sandbox_rerun", lambda folder, runner, target, *a, **k: ran.append(target) or {"pass": True, "evidence": "ok"})
    chk = {"type": "test-passed", "target": "tests/test_guess.py"}
    assert inbox_run._run_item_check(item, chk, "", {})["pass"] is True
    assert ran == [want] and chk["target"] == "tests/test_guess.py"


# ---- D870: what would send the real run back is told to the builder while it has attempts
def test_d870_a_real_run_that_could_not_start_goes_back_to_its_own_builder(j2ft, tmp_path, monkeypatch):  # noqa: F811
    why = ["no built program writes send_preview.json", ""]
    monkeypatch.setattr(retry, "wf", lambda *a: {**WF(*a), "real_run": {"command": ["python3", "post.py"], "sends": True}})
    monkeypatch.setattr(j2ft.J2Run, "_real_run_unready", lambda self, rr: why.pop(0))
    _, w, prompts = retry._build(j2ft, tmp_path, monkeypatch, [{"blocked": False, "blocked_reason": None, "write": True}])
    assert len(prompts) == 2 and "writes send_preview.json" in prompts[1].split("ATTEMPT 2 OF", 1)[1] and w["status"] == "done"


@pytest.mark.parametrize("sends,code,ready", [(True, "print('posted')", False), (True, "open('send_preview.json', 'w')", True),
                                              (False, "print('counted')", True), (False, "import no_such_package_a1", False)])
def test_d870_what_a_real_run_needs_before_it_starts(inbox_run, tmp_path, sends, code, ready):  # noqa: F811
    (tmp_path / "post.py").write_text(code, encoding="utf-8")
    inbox_run._out_dir = lambda *a: str(tmp_path)
    why = inbox_run._real_run_unready({"command": ["python3", "post.py"], "sends": sends})
    assert (why == "") is ready and ("send_preview.json" in why) is (sends and not ready), why


def test_d870_packages_that_did_not_install_are_not_the_builders_fault(inbox_run, tmp_path, monkeypatch):  # noqa: F811
    (tmp_path / "post.py").write_text("import no_such_package_a1", encoding="utf-8")
    inbox_run._out_dir, back = lambda *a: str(tmp_path), []
    inbox_run._run_env = lambda: (None, "its packages are not installed: the sandbox could not start")
    inbox_run._real_run_back = lambda w, why: back.append(why) or True
    rr = {"command": ["python3", "post.py"], "sends": True}
    assert inbox_run._real_run_unready(rr) == ""
    assert inbox_run._env_stops_real_run({"id": "W-1"}, rr) is True and "sandbox could not start" in back[0]
