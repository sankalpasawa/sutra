"""D603 (P126): a workflow whose goal needs the Requester's real data is never a plain build.

Adaptation states `needs_real_data` on every workflow, on every form. The validator refuses one that says true and has no `real_run`
(a build workflow does not read the Requester's accounts, so it can only write a stub): at the atom check, so Adaptation reshapes the
whole plan before anything registers, and again at registration. A form with no runner says so in the refusal: nothing in the run
reads that data. The refusal never tells the planner to say false, and a retry that keeps the refused work with the flag flipped stays
refused. A builder of a runnable form is told to test on made-up input it writes. After every planned real run, an item that
still fails while Audit says it needs real data, and no real run decides it, is a named open item, never another fix.
Code reads only the fields; no service name or word decides anything.
"""
import json
import os
import re
from pathlib import Path

import pytest

from test_engine_patches import FT, j2ft, sort_proposals, sort_run   # noqa: F401  (fixtures)
from test_engine_host import j2   # noqa: F401  (fixture)
from test_run_blockers import folder_run, checked_run, add_row   # noqa: F401  (fixtures and helpers)

RUN = "j2-20261209-100000-7f3a"


def wf(name, real_data=None, real_run=None, out="x.py"):
    """A proposal row; real_data None leaves the field out (an older reply)."""
    w = {"name": name, "kind": "build", "outputs": [out], "atoms": [{"id": "a1", "goal": name}]}
    if real_data is not None:
        w["needs_real_data"] = real_data
    if real_run is not None:
        w["real_run"] = real_run
    return w


RR = {"command": ["python3", "digest.py", "--folder", "/tmp/x"], "folder": "/tmp/x", "checks": [1]}

# The five briefs of the ticket: the plan Adaptation might send first, and its reshaped plan after the refusal.
BRIEFS = {
    "github": ("Summarise my open GitHub issues every Monday",
               [wf("Build issue_digest.py", False), wf("Summarise my real open issues", True, out="summary.md")],
               [wf("Build issue_digest.py", True, RR)]),
    "calendar": ("Weekly report from my Google Calendar",
                 [wf("Build calendar_report.py", False), wf("Read this week's real calendar", True, out="week.md")],
                 [wf("Build calendar_report.py", True, RR)]),
    "csv": ("Clean up this CSV of customers (customers.csv attached)",
            [wf("Build clean_customers.py", False), wf("Write the cleaning notes", False, out="NOTES.md")], None),
    "bakery": ("Build a landing page for my bakery", [wf("Hero and menu", False, out="index.html")], None),
    "pulse": ("Pulse: a daily digest of my mail and Slack",
              [wf("Build Gmail and Slack source clients", False), wf("Profile the real 30-day mail and Slack data", True, out="notes/data_profile.md"),
               wf("Generate real-data preview digest", True, out="output/preview_digest.md"), wf("Build pulse.py", True, RR)],
              [wf("Build Gmail and Slack source clients", False), wf("Build pulse.py", True, RR)]),
}


def checked(run, monkeypatch, first, second):
    """_atoms_checked on `first`, Adaptation's retry scripted as `second` (None: it sends `first` again). -> (out, retry tasks)."""
    monkeypatch.setattr(run, "_atom_problems", lambda w, pool=(): [])
    asked = []

    def call(fn, fmt, task, mock, **kw):
        asked.append(task)
        return {"workflows": json.loads(json.dumps(second if second is not None else first))}
    monkeypatch.setattr(run, "call", call)
    return run._atoms_checked({"workflows": json.loads(json.dumps(first))}, "{}", "TASK", lambda: "{}"), asked


@pytest.fixture
def agent_run(j2ft, tmp_path):
    """A run on the agent form (tools and a test runner), as Pulse ran."""
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / RUN)
    run._apply_output(FT)
    return run


def plain_run(j2, tmp_path, output):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    run._apply_output(output)
    return run


# ---- the prompt: every form asks for the field ---------------------------------------------------------------------------------
@pytest.mark.parametrize("output", ["website", "documents"])      # page, notes: no runner (business_report, a document type, went with the chain in D591)
def test_every_form_asks_for_needs_real_data_and_a_form_without_a_runner_gets_no_real_run_advice(j2, tmp_path, output):
    run = plain_run(j2, tmp_path, output)
    assert not run.out.get("test_runner")
    assert '"needs_real_data": bool' in run.WF_FMT
    assert j2.REAL_DATA_PLAN_RULE in run.ATOM_RULES and j2.REAL_DATA_RUN_LINE not in run.ATOM_RULES


def test_a_runnable_form_asks_for_the_field_and_says_a_real_run_reads_the_data(agent_run, j2ft):
    assert agent_run.out.get("test_runner")
    assert '"needs_real_data": bool' in agent_run.WF_FMT
    assert j2ft.REAL_DATA_PLAN_RULE in agent_run.ATOM_RULES and j2ft.REAL_DATA_RUN_LINE in agent_run.ATOM_RULES


def test_the_rule_names_no_service_and_code_reads_only_the_fields(j2, tmp_path):
    """The refusal comes from two fields; the same row with another name, goal or output is refused the same way."""
    run = plain_run(j2, tmp_path, "website")
    a = run._real_data_problem(wf("Read my CRM", True))
    b = run._real_data_problem({"name": "zzz", "kind": "build", "needs_real_data": True, "outputs": ["q"]})
    assert a and a == b
    assert run._real_data_problem(wf("Read my CRM", False)) == [] and run._real_data_problem(wf("Read my CRM")) == []
    assert run._real_data_problem(wf("x", "yes")) == [], "only a JSON true counts, as for Audit's field (D502)"
    assert run._real_data_problem({**wf("x", True), "kind": "audit"}) == [], "an audit row is refused as Audit's job already"


# ---- the five briefs ------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("brief", ["github", "calendar", "pulse"])
def test_a_real_data_brief_on_a_runnable_form_reshapes_the_plan_once_before_anything_registers(agent_run, j2ft, monkeypatch, brief):
    _, first, second = BRIEFS[brief]
    out, asked = checked(agent_run, monkeypatch, first, second)
    assert len(asked) == 1 and "THE VALIDATOR REJECTED" in asked[0]
    refused = [w["name"] for w in first if w.get("needs_real_data") and not w.get("real_run")]
    assert refused and all(n in asked[0] for n in refused)
    assert "real_run" in asked[0] and j2ft.REAL_DATA_RETRY in asked[0]
    assert [w["name"] for w in out["workflows"]] == [w["name"] for w in second]
    assert all(w.get("real_run") for w in out["workflows"] if w.get("needs_real_data")), "the data is read by a real run"


def test_pulse_w8_and_w18_never_reach_the_build_even_when_adaptation_sends_them_again(agent_run, monkeypatch):
    _, first, _ = BRIEFS["pulse"]
    out, asked = checked(agent_run, monkeypatch, first, None)
    names = [w["name"] for w in out["workflows"]]
    assert names == ["Build Gmail and Slack source clients", "Build pulse.py"], "dropped after the one retry; the real run stays"
    reasons = [r for r in agent_run.rejections if r["workflow"].startswith(("Profile", "Generate"))]
    assert len(reasons) == 4 and all(r["key"] == ["atoms_checked"] for r in reasons)


def test_no_refusal_teaches_the_flag_as_the_way_out(j2):
    """The gate trusts one model-written boolean, so no text it sends back may name the edit that defeats it."""
    for text in (j2.REAL_DATA_BUILD_RUNNER, j2.REAL_DATA_BUILD_NO_RUNNER, j2.REAL_DATA_PLAN_RULE, j2.REAL_DATA_RETRY):
        assert "needs_real_data false" not in text and "with needs_real_data false" not in text, text
    assert "made-up" not in j2.REAL_DATA_BUILD_RUNNER + j2.REAL_DATA_BUILD_NO_RUNNER, "no invitation to write a deliverable from invented data"


def flipped(first, **over):
    """The first plan sent again with the flag of every refused row flipped to false (what a model that took the easy way out sends)."""
    return [{**w, "needs_real_data": False, **over} if w.get("needs_real_data") and not w.get("real_run") else w for w in first]


@pytest.mark.parametrize("brief", ["github", "calendar", "pulse"])
def test_a_retry_that_keeps_the_refused_work_with_the_flag_flipped_stays_refused(agent_run, monkeypatch, brief):
    _, first, _ = BRIEFS[brief]
    out, asked = checked(agent_run, monkeypatch, first, flipped(first))
    left = [w["name"] for w in out["workflows"]]
    refused = [w["name"] for w in first if w.get("needs_real_data") and not w.get("real_run")]
    assert refused and not set(refused) & set(left), "the flag flipped, the work the same: dropped, not registered as a plain build"
    assert any("does not make it other work" in r["reason"] for r in agent_run.rejections), agent_run.rejections


def test_a_flipped_flag_is_seen_by_the_structure_of_the_row_never_by_its_name_or_its_words(agent_run, monkeypatch):
    """The same output file or the same id: another name, goal and covers do not make it other work; another file and id is other work."""
    first = [{**wf("Read the real calendar", True, out="week.md"), "id": "p1", "covers": [2]}, wf("Build calendar_report.py", True, RR)]
    same_file = [{**first[0], "needs_real_data": False, "name": "Other name", "goal_gap": "other words", "id": "p9", "covers": []}, first[1]]
    assert [w["name"] for w in checked(agent_run, monkeypatch, first, same_file)[0]["workflows"]] == ["Build calendar_report.py"]
    same_id = [{**first[0], "needs_real_data": False, "outputs": ["q.md"], "covers": []}, first[1]]
    assert [w["name"] for w in checked(agent_run, monkeypatch, first, same_id)[0]["workflows"]] == ["Build calendar_report.py"]
    other = [{**first[0], "needs_real_data": False, "id": "p7", "outputs": ["q.md"]}, first[1]]
    assert len(checked(agent_run, monkeypatch, first, other)[0]["workflows"]) == 2, "other file, other id: other work, even on the same item"


def test_a_plan_reshaped_around_a_real_run_that_carries_the_work_is_not_held_to_the_refused_row(agent_run, monkeypatch):
    """The builder of the program says false and the real run lives on another row that writes the same file: the plan changed, so it stands."""
    first = [wf("Build digest.py", True, out="digest.py")]
    retry = [wf("Build digest.py", False, out="digest.py"), wf("Run digest.py", True, RR, out="digest.py")]
    out, _ = checked(agent_run, monkeypatch, first, retry)
    assert [w["name"] for w in out["workflows"]] == ["Build digest.py", "Run digest.py"]


@pytest.mark.parametrize("brief,output", [("github", "documents"), ("calendar", "website")])
def test_a_real_data_brief_on_a_form_without_a_runner_is_refused_with_that_reason(j2, tmp_path, monkeypatch, brief, output):
    """No form without a runner can read the data: the refusal says so, and the dropped row's items keep the reason (v_refused)."""
    run = plain_run(j2, tmp_path, output)
    _, first, _ = BRIEFS[brief]
    first = [{**w, "covers": [1]} for w in first]
    run.goal = {"statement": "x", "done_when": ["The summary reads the real data."]}
    out, asked = checked(run, monkeypatch, first, None)
    assert len(asked) == 1 and "names no runner" in asked[0]
    assert [w["name"] for w in out["workflows"]] == [first[0]["name"]]
    assert "names no runner" in run.v_refused["The summary reads the real data."]


@pytest.mark.parametrize("brief,output", [("csv", None), ("bakery", "website")])
def test_a_brief_that_needs_no_real_data_is_unchanged(j2, agent_run, tmp_path, monkeypatch, brief, output):
    run = agent_run if output is None else plain_run(j2, tmp_path, output)
    _, first, _ = BRIEFS[brief]
    out, asked = checked(run, monkeypatch, first, None)
    assert asked == [] and out["workflows"] == first and run.rejections == []


# ---- registration: the same rule, with its own key -----------------------------------------------------------------------------
def test_registration_refuses_a_real_data_build_and_registers_the_real_run_that_reads_the_data(sort_run):
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    profile = {**test, "name": "Profile the real folder", "outputs": ["profile.md"], "covers": [], "dependencies": [],
               "needs_real_data": True}
    reg, refused, _ = run._register([{**script, "needs_real_data": True}, {**test, "needs_real_data": False}, profile])
    assert [w["name"] for w in reg] == ["Build sort_files.py", "Write test_sort_files.py"], refused
    assert len(refused) == 1 and refused[0].startswith("Profile the real folder (") and "real_run" in refused[0]
    assert run.rejections[-1]["key"] == ["real_data_build"]


# ---- a revision of the program that carries the real run needs no real run of its own ----------------------------------------------
def revision(script, **over):
    """A fix of the program: it revises W-1, covers nothing of its own and says the goal still needs the real data."""
    return {**script, "name": "Fix sort_files.py", "revises": "W-1", "parts": ["fix"], "covers": [], "real_run": None, "needs_real_data": True, **over}


def test_a_revision_of_a_workflow_that_has_a_real_run_is_not_asked_for_a_second_one(sort_run):
    make, real = sort_run
    run = make()
    script = {**sort_proposals(real)[0], "needs_real_data": True}
    reg, refused, _ = run._register([script])
    assert [w["id"] for w in reg] == ["W-1"] and not refused, refused
    reg[0]["status"] = "done"
    reg2, refused2, _ = run._register([revision(script)])
    assert [w["name"] for w in reg2] == ["Fix sort_files.py"] and not refused2, refused2
    assert [w["id"] for w in run.workflows if w.get("real_run")] == ["W-1"], "the program is run for real once, on the Requester's data"


def test_a_revision_of_a_workflow_with_no_real_run_is_refused_as_any_real_data_build(sort_run):
    make, real = sort_run
    run = make()
    script = {**sort_proposals(real)[0], "real_run": None, "covers": [], "needs_real_data": False}
    reg, refused, _ = run._register([script])
    assert [w["id"] for w in reg] == ["W-1"], refused
    reg[0]["status"] = "done"
    reg2, refused2, _ = run._register([revision(script)])
    assert reg2 == [] and run.rejections[-1]["key"] == ["real_data_build"], run.rejections
    assert run._real_data_problem(revision(script, revises="W-9")) and run._real_data_problem(revision(script, revises=None))


# ---- the rows that depend on a dropped real-data row: refused with it, by D601's dependency path -------------------------------------
def pulse_plan(real):
    """Pulse's shape: a profiling step on the real data (flag true, no real run), the program that depends on it and carries the real
    run, and its test."""
    script, test, _ = sort_proposals(real)
    profile = {**test, "name": "Profile the real folder", "outputs": ["profile.md"], "covers": [], "dependencies": [], "needs_real_data": True}
    program = {**script, "dependencies": ["Profile the real folder"], "needs_real_data": True}
    tests = {**test, "dependencies": ["Build sort_files.py"], "needs_real_data": False}
    return [profile, program, tests]


def drop_and_register(run, rows, monkeypatch):
    """The atom check on `rows` (Adaptation sends them again after the one retry), then the registration of what is left."""
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, mock, **kw: {"workflows": json.loads(json.dumps(rows))})
    out = run._atoms_checked({"workflows": json.loads(json.dumps(rows))}, "{}", "TASK", lambda: "{}")
    return [w["name"] for w in out["workflows"]], run._register(out["workflows"])


def test_rows_that_depend_on_a_dropped_real_data_row_are_refused_with_it_and_nothing_is_half_registered(sort_run, monkeypatch):
    make, real = sort_run
    run = make()
    left, (reg, refused, _) = drop_and_register(run, pulse_plan(real), monkeypatch)
    assert left == ["Build sort_files.py", "Write test_sort_files.py"], "the profiling row is dropped by the atom check"
    assert reg == [] and refused == [], "the program and its test depend on it: neither registers on a dead dependency"
    assert sorted(run.dep_held) == sorted(left) and {h["root"] for h in run.dep_held.values()} == {"atoms_checked"}, run.dep_held      # D633 (P156): held, with the root's rule
    why = run.dep_held["Build sort_files.py"]["why"]
    assert "'Profile the real folder'" in why and "refused in this same proposal" in why and "real_run" in why, why
    assert not any(x["key"] == ["dependencies"] for x in run.rejections), "not the model-format error 'names no workflow of this run'"


def test_a_dependency_naming_no_row_at_all_is_still_the_unknown_dependency_error(sort_run, monkeypatch):
    make, real = sort_run
    run = make()
    rows = pulse_plan(real)
    rows[1]["dependencies"] = ["A row nobody sent"]
    _, (reg, refused, _) = drop_and_register(run, rows, monkeypatch)
    assert any(x["key"] == ["dependencies"] for x in run.rejections) and "Build sort_files.py" not in [w["name"] for w in reg]


def test_the_retry_after_a_real_data_refusal_names_the_rows_that_depend_on_a_refused_one(sort_run, monkeypatch):
    make, real = sort_run
    run = make()
    seen = []

    def call(fn, fmt, task, mock, **kw):
        seen.append(task)
        return {"workflows": json.loads(json.dumps(pulse_plan(real)[1:]))}      # the reshaped plan: the profiling row is gone, the dependency stays
    monkeypatch.setattr(run, "call", call)
    run._atoms_checked({"workflows": json.loads(json.dumps(pulse_plan(real)))}, "{}", "TASK", lambda: "{}")
    assert len(seen) == 1 and "depends on a refused one" in seen[0]


def test_a_plan_reshaped_after_the_refusal_registers_whole_and_leaves_no_dropped_row_behind(sort_run, monkeypatch):
    make, real = sort_run
    run = make()
    first = pulse_plan(real)
    reshaped = [{**first[1], "dependencies": []}, first[2]]      # the profiling is part of the program's real run now
    calls = []
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, mock, **kw: calls.append(task) or {"workflows": json.loads(json.dumps(reshaped))})
    out = run._atoms_checked({"workflows": json.loads(json.dumps(first))}, "{}", "TASK", lambda: "{}")
    assert len(calls) == 1 and run.__dict__["atom_refused"] == {}, "nothing is dropped, so nothing is remembered as dropped"
    reg, refused, _ = run._register(out["workflows"])
    assert [w["name"] for w in reg] == ["Build sort_files.py", "Write test_sort_files.py"] and not refused, refused


def test_the_flag_is_no_part_of_what_the_validator_calls_the_same_work(j2, sort_run):
    """work_sig (P52) ignores needs_real_data on purpose: a row refused as a real-data build and sent again with only the flag flipped is
    the same work as what the validator refused, so it is not resubmitted as a plain build."""
    _, real = sort_run
    row = {**sort_proposals(real)[1], "needs_real_data": True}
    assert j2.work_sig({**row, "needs_real_data": False}) == j2.work_sig(row) == j2.work_sig({k: v for k, v in row.items() if k != "needs_real_data"})
    assert "needs_real_data" not in j2.WORK_KEYS and j2.rule_root(["real_data_build"]) not in j2.NOT_EDITABLE


# ---- the builder: made-up input ------------------------------------------------------------------------------------------------
class Stop(BaseException):
    pass


def test_a_runnable_forms_builder_is_told_to_test_on_made_up_input_it_writes(agent_run, j2ft, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    seen = []

    def call(fn, fmt, task, *a, **kw):
        seen.append(task)
        raise Stop
    monkeypatch.setattr(agent_run, "call", call)
    w = {"id": "W-1", "name": "Build digest.py", "calls_used": 0, "atoms": [], "outputs": []}
    with pytest.raises(Stop):
        agent_run._run_tools(w, {"name": w["name"], "outputs": []}, 3)
    assert seen and j2ft.SCRIPT_SAMPLE_DATA_RULE in seen[0]
    assert j2ft.SCRIPT_JUDGMENT_RULE in seen[0]      # P287 (D804)


# ---- after the real runs: a named open item, never a fix that writes from made-up data again ------------------------------------
ITEMS = ["pulse.py reads the mail.", "TRIAGE_DESIGN.md is worked out from the real data.", "The first real digest is sent.",
         "README.md says how to run it."]


def after_real_runs(run, ran=True, goal=None):
    """W-1 built pulse.py with a real run that checks item 3 (run-long numbers); it ran (a receipt) or is still to come. Item 1 passes; items
    2 and 3 fail and Audit says they need real data; item 4 fails and Audit does not say so."""
    run.goal = goal or {"statement": "x", "done_when": list(ITEMS), "charter_items": list(ITEMS),
                        "item_checks": {t: {"type": "file-exists", "target": "x", "expect": None} for t in ITEMS}}
    run.workflows = [{"id": "W-1", "name": "Build pulse.py", "status": "done", "covers_text": [ITEMS[0]], "covers": [1],
                      "real_run": {"command": ["python3", "pulse.py"], "checks": [3]}, "atoms": [],
                      "item_status": {ITEMS[0]: {"status": "built", "reason": ""}}},
                     {"id": "W-2", "name": "Write TRIAGE_DESIGN.md", "status": "done", "covers_text": [ITEMS[1]], "covers": [2], "atoms": [],
                      "item_status": {ITEMS[1]: {"status": "built", "reason": ""}}}]
    if ran:
        Path(run.dir).mkdir(parents=True, exist_ok=True)
        with open(Path(run.dir) / "receipts.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "real_run", "workflow": "W-1", "checks": [3], "ran": True, "exit": 0}) + "\n")
    rows = [{"item": i, "criterion": t, "pass": i == 1, "verdict": "PASS" if i == 1 else "NEEDS_REVISION"} for i, t in enumerate(ITEMS, 1)]
    return rows, [{"item": 2, "needs_real_data": True}, {"item": 3, "needs_real_data": True}]


def test_after_every_real_run_a_failing_real_data_item_no_run_decides_is_a_named_open_item(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    rows, findings = after_real_runs(run)
    assert run._real_data_open(rows, findings) == [ITEMS[1]], "item 3 fails too, but the real run decides it; item 4 is not flagged; item 1 passed"
    run.audits = [{"results": rows, "real_data_open": [ITEMS[1]]}]
    assert ITEMS[1] in run._blocked_items()
    line = next(x for x in run._open_items() if "item 2" in x)
    assert "blocked" in line and "real run" in line


@pytest.mark.parametrize("flag", [None, False, "yes", "true", 1, [True]])
def test_only_a_json_true_in_the_finding_names_an_item_open(j2, tmp_path, flag):
    """The field is Audit's own (D502): a value that is not the boolean true is no statement that the item needs real data."""
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    rows, _ = after_real_runs(run)
    findings = [{"item": 2, **({} if flag is None else {"needs_real_data": flag})}]
    assert run._real_data_open(rows, findings) == []


def test_an_item_the_real_run_decides_is_never_named_open_whatever_audit_says(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    rows, _ = after_real_runs(run)
    assert run._real_data_open(rows, [{"item": 3, "needs_real_data": True}]) == [], "item 3 fails and is flagged: the real run's receipt decides it"


def test_an_item_the_gate_of_d502_failed_in_this_audit_keeps_its_remedy_and_is_not_named_open(j2, tmp_path):
    """D502 asks the plan for a real run that checks the item; that stays open until a real run decides the item."""
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    rows, findings = after_real_runs(run)
    rows[0]["pass"], rows[0]["verdict"] = True, "PASS"
    rows[1].update({"pass": True, "verdict": "PASS"})      # item 2 passed, on made-up data
    flipped = run._real_data_gate(rows, findings)
    assert flipped == {2} and rows[1]["verdict"] == "NEEDS_REVISION" and "add a real run" in rows[1]["note"]
    assert run._real_data_open(rows, findings, flipped) == [], "the gate's own failure is not parked: a new real run can still check it"
    assert run._real_data_open(rows, findings) == [ITEMS[1]], "the same row, failing for another reason, is named open"


def test_the_item_is_one_identity_when_the_requester_dropped_an_item(j2, tmp_path):
    """charter_items [D0 (dropped), I1, I2, I3]: Audit and the real run's checks count the run-long numbers, the results the current ones."""
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    dropped = "The old first item the Requester dropped."
    goal = {"statement": "x", "done_when": ITEMS[:3], "charter_items": [dropped, *ITEMS[:3]], "dropped_by_requester": [dropped],
            "item_checks": {t: {"type": "file-exists", "target": "x", "expect": None} for t in ITEMS[:3]}}
    rows, _ = after_real_runs(run, goal=goal)
    run.workflows[0]["real_run"]["checks"] = [4]      # run-long 4: the third item now
    Path(run.dir, "receipts.jsonl").write_text(json.dumps({"type": "real_run", "workflow": "W-1", "checks": [4], "ran": True, "exit": 0}) + "\n")

    def filed(n, verdict):      # what Audit files: the run-long number it is given
        return {"id": f"F-{n}", "item": n, "criterion": goal["charter_items"][n - 1], "verdict": verdict, "evidence": "e", "needs_real_data": True}
    results, _ = run._audit_findings([filed(2, "PASS"), filed(3, "NEEDS_REVISION"), filed(4, "NEEDS_REVISION")], goal["done_when"])
    assert [(x["item"], x["pass"]) for x in results] == [(1, True), (2, False), (3, False)], "current positions: Audit's 3 is position 2"
    findings = [filed(2, "PASS"), filed(3, "NEEDS_REVISION"), filed(4, "NEEDS_REVISION")]
    assert run._real_data_open(results, findings) == [ITEMS[1]], "run-long 3 is named open; run-long 4 is the real run's"


def test_before_the_real_run_or_without_one_nothing_is_named_open(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    rows, findings = after_real_runs(run, ran=False)
    assert run._real_data_open(rows, findings) == [], "the real run is still to come (D560 waits for it)"
    run.workflows[0].pop("real_run")
    assert run._real_data_open(rows, findings) == [], "no real run planned: D502's gate asks the plan for one"
    run.audits = [{"results": rows}]
    assert ITEMS[1] not in run._blocked_items()


# ---- through the audit turn itself: the audit keeps it, the run ends "Done with open items" naming it ------------------------------
REAL = "The triage taxonomy is worked out from the real data."


def scripted_audit(run, monkeypatch, verdicts, flagged):
    """Audit's own turn, with Audit's reply scripted: one finding per item, `verdicts` in order, needs_real_data true on the numbers in flagged."""
    def doc(site, crit):
        return ({"say": "", "findings": [{"id": f"F-{i}", "item": i, "criterion": c, "verdict": verdicts[i - 1], "severity": "low",
                                          "confidence": "high", "evidence": "e", **({"needs_real_data": True} if i in flagged else {})}
                                         for i, c in enumerate(crit, 1)],
                 "rubric": [{"id": n, "verdict": "PASS", "evidence": "e"} for n, _ in run.out["rubric"]]},
                {"output": run.output, "conditions": [], "read": "r"})
    monkeypatch.setattr(run, "_audit_doc", doc)


@pytest.fixture
def ran_run(folder_run):
    """A folder run whose real run (W-2, checks the test's item) has run, and one more item no workflow's real run decides."""
    run = checked_run(folder_run)
    run.cycle = 1
    run.goal["done_when"].append(REAL)
    run.goal["charter_items"].append(REAL)
    run.goal["item_checks"][REAL] = {"type": "inside-folder", "target": None, "expect": None}
    run._wf("W-1")["item_status"][REAL] = {"status": "built", "reason": ""}
    add_row(run, "W-2", [2])
    return run


def test_the_audit_turn_names_the_item_open_and_the_run_ends_done_with_open_items(ran_run, monkeypatch):
    scripted_audit(ran_run, monkeypatch, ["PASS", "PASS", "NEEDS_REVISION"], {3})
    ran_run._turn_audit({})
    assert ran_run.audits[-1]["real_data_open"] == [REAL], "saved in the audit, from Audit's own reply"
    from sutra_app.library.records import check_record
    check_record("audits.json", json.loads((Path(ran_run.dir) / "audits.json").read_text(encoding="utf-8")))      # SUT-63 again: the library declares the key the engine writes
    ran_run._identity_audit({})
    out = str(ran_run.outcome)
    assert out.startswith("Done with open items") and REAL.rstrip(".") in out and "needs the Requester's real data" in out, out


def test_the_audit_turn_leaves_an_unflagged_failing_item_to_be_fixed(ran_run, monkeypatch):
    scripted_audit(ran_run, monkeypatch, ["PASS", "PASS", "NEEDS_REVISION"], set())
    ran_run._turn_audit({})
    assert "real_data_open" not in ran_run.audits[-1] and REAL not in ran_run._blocked_items()
    ran_run._identity_audit({})
    assert not str(ran_run.outcome).startswith("Done"), ran_run.outcome


def test_the_audit_turn_does_not_park_an_item_the_gate_of_d502_failed(ran_run, monkeypatch):
    """Item 3 passed on made-up data and needs real data: D502 fails it with its remedy, and P126 leaves that remedy to the plan."""
    scripted_audit(ran_run, monkeypatch, ["PASS", "PASS", "PASS"], {3})
    ran_run._turn_audit({})
    last = ran_run.audits[-1]
    assert [x["verdict"] for x in last["results"]][2] == "NEEDS_REVISION" and "add a real run" in last["results"][2]["note"]
    assert "real_data_open" not in last and REAL not in ran_run._blocked_items()


# ---- round 3 of the review of PR 411 ------------------------------------------------------------------------------------------------
def program(run, real):
    """W-1: the program with its real run, registered and done: what a revision may revise."""
    reg, refused, _ = run._register([{**sort_proposals(real)[0], "needs_real_data": True}])
    assert [w["id"] for w in reg] == ["W-1"], refused
    reg[0]["status"] = "done"
    return reg[0]


def test_a_row_that_says_it_revises_the_program_but_writes_other_files_is_no_revision(sort_run):
    """The probe of the review: a new job on the real data, no real run, `revises` naming the program: registered as a plain build."""
    make, real = sort_run
    run = make()
    program(run, real)
    probe = revision(sort_proposals(real)[0], name="Profile the real data", outputs=["notes/profile.md"])
    for rv in ("W-1", "w-1"):
        assert run._real_data_problem({**probe, "revises": rv}), rv
    reg, refused, _ = run._register([probe])
    assert reg == [] and run.rejections[-1]["key"] == ["real_data_build"], run.rejections


def test_a_revision_is_exempt_only_when_every_file_it_writes_is_one_the_program_writes(sort_run):
    make, real = sort_run
    run = make()
    program(run, real)
    script = sort_proposals(real)[0]
    rel, base = run._out_rel(), run._out_dir()
    exempt = [["sort_files.py"], ["./sort_files.py"], "sort_files.py", [f"{rel}/sort_files.py"], [os.path.join(base, "sort_files.py")]]
    for outs in exempt:
        assert run._real_data_problem(revision(script, outputs=outs)) == [], outs
    assert run._real_data_problem(revision(script, revises="w-1")) == [], "the id is read as the registry writes it"
    for outs in (["sort_files.py", "notes/profile.md"], ["notes/profile.md"], [], None, "", "elsewhere/sort_files.py"):
        assert run._real_data_problem(revision(script, outputs=outs)), outs


# a retry that sends the work of a refused row again: the memory is the run's, across replies
def test_the_flipped_flag_is_caught_in_a_later_reply_too(agent_run, monkeypatch):
    first = [wf("Profile the real mail", True, out="notes/profile.md"), wf("Build digest.py", True, RR, out="digest.py")]
    out, _ = checked(agent_run, monkeypatch, first, None)
    assert [w["name"] for w in out["workflows"]] == ["Build digest.py"]
    later = [{**first[0], "needs_real_data": False, "id": "p9"}, first[1]]      # the next planning call: same file, the flag flipped
    out, asked = checked(agent_run, monkeypatch, later, None)
    assert [w["name"] for w in out["workflows"]] == ["Build digest.py"], "dropped as the work of the row refused before"
    assert any("does not make it other work" in r["reason"] for r in agent_run.rejections), agent_run.rejections


def test_an_id_is_one_replys_own_and_a_row_of_other_work_with_a_used_id_is_kept(agent_run, monkeypatch):
    first = [{**wf("Profile the real mail", True, out="notes/profile.md"), "id": "p1"}, wf("Build digest.py", True, RR, out="digest.py")]
    checked(agent_run, monkeypatch, first, None)
    other = [{**wf("Write the notes", False, out="NOTES.md"), "id": "p1"}, first[1]]
    out, asked = checked(agent_run, monkeypatch, other, None)
    assert asked == [] and [w["name"] for w in out["workflows"]] == ["Write the notes", "Build digest.py"]


def test_the_memory_ends_when_a_workflow_with_a_real_run_registers_the_work_and_only_that_work(sort_run, monkeypatch):
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    held_script = {**script, "name": "Build the sorter", "real_run": None, "needs_real_data": True}      # refused: no real run
    held_test = {**test, "name": "Write the test", "needs_real_data": True, "dependencies": []}
    checked(run, monkeypatch, [held_script, held_test], None)
    files = lambda: sorted(f for h in run.__dict__["real_data_refused"] for f in h["files"])
    assert files() == ["sort_files.py", "test_sort_files.py"]
    run._register([{**test, "needs_real_data": False, "dependencies": []}])      # a plain row of the second file: no real run, nothing settled
    assert files() == ["sort_files.py", "test_sort_files.py"]
    reg, refused, _ = run._register([{**script, "needs_real_data": True}])      # the program with its real run writes the first file
    assert [w["id"] for w in reg] == ["W-2"], refused
    assert files() == ["test_sort_files.py"], "the work it carries is no longer refused work; the other file's memory stays"
    out, asked = checked(run, monkeypatch, [{**held_script, "needs_real_data": False}], None)
    assert asked == [] and [w["name"] for w in out["workflows"]] == ["Build the sorter"]


def test_a_row_that_states_the_flag_and_is_refused_for_another_rule_is_remembered_too(sort_run, monkeypatch):
    """The review of PR 411: the memory was fed by the atom check alone. A flagged row with a real run whose command is refused at registration (any
    rule but the flag's) left no trace, so the next reply, the same work with the flag false and no real run, registered as a plain build."""
    make, real = sort_run
    run = make()
    script = sort_proposals(real)[0]
    flagged = {**script, "needs_real_data": True, "real_run": {**script["real_run"], "command": ["bash", "sort_files.sh", real]}}      # refused: it must start with python3 (D633: a shell script code cannot rewrite)
    reg, refused, _ = run._register([flagged])
    assert reg == [] and refused and "must start with" in refused[0], refused
    assert [h["files"] for h in run.__dict__["real_data_refused"]] == [["sort_files.py"]], "remembered by its files, though the flag was not what refused it"
    flipped = {**script, "needs_real_data": False, "real_run": None}
    out, asked = checked(run, monkeypatch, [flipped], None)
    assert out["workflows"] == [] and asked, "the same work with the flag false and no real run is refused as the same work"
    other = {**flipped, "name": "Another job", "outputs": ["other.py"]}
    out, _ = checked(run, monkeypatch, [other], None)
    assert [w["name"] for w in out["workflows"]] == ["Another job"], "other work is not caught by it"


def test_a_row_that_does_not_state_the_flag_and_is_refused_is_not_remembered(sort_run):
    make, real = sort_run
    run = make()
    script = sort_proposals(real)[0]
    for flag in (False, None, "true", 1):
        run.__dict__["real_data_refused"] = []
        row = {**script, "real_run": {**script["real_run"], "command": ["bash", "sort_files.sh", real]}}      # D633: a shell script stays refused
        row.pop("needs_real_data", None)
        if flag is not None:
            row["needs_real_data"] = flag
        reg, refused, _ = run._register([row])
        assert reg == [] and refused
        assert run.__dict__["real_data_refused"] == [], f"{flag!r}: only a JSON true is the flag"


@pytest.mark.parametrize("how", ["a change is asked of a run that was done", "a run answers a question"])
def test_the_memory_is_read_afresh_when_a_finished_run_is_changed(sort_run, monkeypatch, how):
    make, real = sort_run
    run = make()
    run.__dict__["real_data_refused"] = [{"id": None, "name": "Read the mail", "files": ["notes/week.md"]}]
    monkeypatch.setattr(run, "_run_safe", lambda *a, **k: None)
    run.done = how == "a change is asked of a run that was done"
    assert run.user_says("Change it.")
    kept = how == "a run answers a question"
    assert bool(run.__dict__.get("real_data_refused")) == kept, "a Requester's answer in the middle of a run does not wipe the net"


# a file is one file however it is written
@pytest.mark.parametrize("shape", ["list", "string"])
@pytest.mark.parametrize("written", ["./notes/week.md", "notes//week.md", "/notes/week.md", "notes/./week.md", "notes/x/../week.md", "notes/week.md",
                                     "ABSOLUTE", "WITH_FOLDER"])
def test_the_same_file_written_another_way_is_still_the_refused_work(sort_run, written, shape):
    make, real = sort_run
    run = make()
    held = [{"id": None, "name": "Read the mail", "files": ["notes/week.md"]}]
    outs = {"ABSOLUTE": os.path.join(run._out_dir(), "notes", "week.md"), "WITH_FOLDER": f"{run._out_rel()}/notes/week.md"}.get(written, written)
    row = {"name": "Notes", "kind": "build", "needs_real_data": False, "outputs": [outs] if shape == "list" else outs}
    assert run._real_data_kept(row, held, [row]), (written, row["outputs"])


def test_a_file_that_is_another_file_is_other_work_and_the_platforms_case_rule_decides_case(sort_run, monkeypatch):
    make, real = sort_run
    run = make()
    held = [{"id": None, "name": "Read the mail", "files": ["notes/week.md"]}]
    row = lambda outs: {"name": "Notes", "kind": "build", "needs_real_data": False, "outputs": outs}
    for outs in (["notes/other.md"], ["week.md"], ["notes/week.md.bak"], [], None, ""):
        assert run._real_data_kept(row(outs), held, []) == [], outs
    if os.path.normcase("A") == "A":      # a platform that keeps case: Week.md is not week.md
        assert run._real_data_kept(row(["Notes/Week.md"]), held, []) == []
    monkeypatch.setattr(os.path, "normcase", str.lower)      # a platform that folds case
    assert run._real_data_kept(row(["Notes/WEEK.md"]), held, []), "the same file there"


# a flag that is no JSON bool is the rule being off: the record says so, once per reply
@pytest.mark.parametrize("flag", ["true", "True", 1, 0, "yes", [True], None])
def test_a_flag_that_is_no_json_bool_is_logged_once_and_a_bool_or_a_missing_field_is_not(agent_run, monkeypatch, flag):
    odd = lambda n: {**wf(n, False, out=f"{n}.md"), "needs_real_data": flag}
    first = [odd("Odd one"), odd("Odd two"), wf("Plain false", False, out="f.md"), wf("Missing", None, out="m.md"), wf("Build digest.py", True, RR)]
    out, asked = checked(agent_run, monkeypatch, first, None)
    events = [e for e in agent_run.events if e["type"] == "needs_real_data_type"]
    assert asked == [] and len(out["workflows"]) == 5, "no row is refused: the rule is off for a row that states no JSON true"
    assert len(events) == 1 and events[0]["agent"] == "validator", events
    assert "Odd one" in events[0]["detail"] and "Odd two" in events[0]["detail"] and "Plain false" not in events[0]["detail"] \
        and "Missing" not in events[0]["detail"] and "Build digest.py" not in events[0]["detail"], events[0]["detail"]


def test_a_reply_with_only_json_bools_and_missing_fields_logs_nothing(agent_run, monkeypatch):
    checked(agent_run, monkeypatch, [wf("A", False, out="a.md"), wf("B", None, out="b.md"), wf("Build digest.py", True, RR)], None)
    assert not [e for e in agent_run.events if e["type"] == "needs_real_data_type"]


# the words the planner is sent
def test_the_plan_rule_asks_for_the_field_and_names_nothing_else_the_check_reads(j2):
    """Structure, not the old string: the rule is sent on every Adaptation call, so it states what is asked, never what the check keys on."""
    rule = j2.REAL_DATA_PLAN_RULE.lower()
    assert rule.count("needs_real_data") == 1, "the field is asked for once, as a value to give"
    assert "real_run" not in rule and "real run" not in rule, "the shape that passes the check is the runner line's, on a form that has one"
    assert not re.search(r"validator|refus|reject|check", rule), rule
    assert "real_run" in j2.REAL_DATA_RUN_LINE and "needs_real_data" in j2.REAL_DATA_RUN_LINE


def test_no_text_code_sends_claims_what_only_the_grant_and_the_sandbox_decide(j2):
    """The default builder grant has WebSearch and WebFetch: a refusal that says no network is false for public data."""
    sent = (j2.REAL_DATA_BUILD_RUNNER, j2.REAL_DATA_BUILD_NO_RUNNER, j2.REAL_DATA_PLAN_RULE, j2.REAL_DATA_RUN_LINE, j2.SCRIPT_SAMPLE_DATA_RULE,
            j2.REAL_DATA_RETRY, j2.REAL_DATA_OPEN)
    for text in sent:
        assert not re.search(r"network|internet|online|offline", text.lower()), text
    assert "could only" not in j2.REAL_DATA_BUILD_RUNNER
    doc = j2.J2Run._real_data_problem.__doc__
    assert not re.search(r"no network|no internet", doc.lower()) and "says nothing about the network" in doc


# what the atom check dropped serves the registrations of its own reply
def test_what_the_atom_check_dropped_serves_the_registrations_of_its_reply_only(sort_run, monkeypatch):
    make, real = sort_run
    run = make()
    rows = pulse_plan(real)
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, mock, **kw: {"workflows": json.loads(json.dumps(rows))})
    out = run._atoms_checked({"workflows": json.loads(json.dumps(rows))}, "{}", "TASK", lambda: "{}")
    assert list(run.__dict__["atom_refused"]) == ["Profile the real folder"]
    run._agree(out["workflows"])
    held = [run.dep_held[n]["root"] for n in ("Build sort_files.py", "Write test_sort_files.py") if n in run.dep_held]
    assert held == ["atoms_checked"] * 2, "the registrations of its own reply saw it (D633: held behind it)"
    assert run.__dict__["atom_refused"] == {}
    later = {**rows[1], "name": "Another program", "dependencies": ["Profile the real folder"], "real_run": None, "needs_real_data": False}
    run._register([later])
    assert next(x for x in run.rejections if x["workflow"] == "Another program")["key"] == ["dependencies"], \
        "a later registration, from another path, reads the dropped name as unknown"
    assert run.rejections[-1]["key"][0] == "dependency_dropped" and not run.dep_held, "D633: the held rows end when their root is not sent again"


# ---- review r3 (D603): the survivors N24, N25, R30 and the nits B, C ------------------------------------------------------------
def test_a_run_with_no_output_chosen_yet_asks_for_the_field_too(j2, tmp_path):
    """The planner chooses the output at the first message; Adaptation's prompt before that carries the rule (mutant N24)."""
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    run._apply_output(None)
    assert run.out is None
    assert j2.REAL_DATA_PLAN_RULE in run.ATOM_RULES and '"needs_real_data": bool' in run.WF_FMT
    assert j2.REAL_DATA_PLAN_RULE not in j2.J2Run.ATOM_RULES, "the class text is not changed by one run"


def test_one_flipped_item_hides_no_other_item_that_fails_for_real_data(j2, tmp_path):
    """Mutant N25: `not flipped and ...` named nothing open as soon as the gate of D502 failed any item. The gate's item (2) keeps its remedy;
    a second flagged item (4) that fails for another reason is still named open."""
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    rows, findings = after_real_runs(run)
    findings = findings + [{"item": 4, "needs_real_data": True}]
    assert run._real_data_open(rows, findings) == [ITEMS[1], ITEMS[3]]
    assert run._real_data_open(rows, findings, {2}) == [ITEMS[3]], "item 2 is the gate's; item 4 is parked"
    assert run._real_data_open(rows, findings, {4}) == [ITEMS[1]], "and the other way round"
    assert run._real_data_open(rows, findings, {2, 4}) == []


def test_a_refused_row_is_remembered_by_its_name_its_files_and_its_id(sort_run, monkeypatch):
    """Mutant R30: the name was in the refusal's text only. It is the memory's own field (the structure, not the message)."""
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    held_script = {**script, "id": "p1", "name": "Build the sorter", "real_run": None, "needs_real_data": True}
    held_test = {**test, "id": "p2", "name": "Write the test", "needs_real_data": True, "dependencies": []}
    checked(run, monkeypatch, [held_script, held_test], None)
    assert run.__dict__["real_data_refused"] == [
        {"id": "p1", "name": "Build the sorter", "files": ["sort_files.py"]},
        {"id": "p2", "name": "Write the test", "files": ["test_sort_files.py"]}]
    assert run._real_data_refused() == [
        {"id": None, "name": "Build the sorter", "files": ["sort_files.py"]},
        {"id": None, "name": "Write the test", "files": ["test_sort_files.py"]}], "an id is one reply's own: the next reply sees the names and the files"
    assert run._real_data_remember([{"id": "p9", "name": "Read the mail", "outputs": ["notes/week.md"]}])[-1] == {
        "id": "p9", "name": "Read the mail", "files": ["notes/week.md"]}


@pytest.mark.parametrize("outs", [[None], [3], ["a/b.md", None, 3, 4.5, True, {"x": 1}, ["y"]], None, 3, [None, None]])
def test_an_output_that_is_no_text_is_no_file(sort_run, outs):
    """Nit C: None and 3 were the files `None` and `3`; two refused rows with a None output then shared a file."""
    make, _ = sort_run
    run = make()
    got = run._work_files({"outputs": outs})
    assert got <= {"a/b.md"} and (got == {"a/b.md"}) == (isinstance(outs, list) and "a/b.md" in outs), got


def reply_ending(run, monkeypatch, act):
    """Adaptation's reply `act`, after an atom check that dropped a row (what it leaves in `atom_refused`)."""
    dropped = {"Profile the real folder": {"reason": "needs real data", "key": ["atoms_checked"]}}

    def atoms_checked(r, fmt, task, mock):
        run.__dict__["atom_refused"] = dict(dropped)
        return r
    monkeypatch.setattr(run, "_atoms_checked", atoms_checked)
    monkeypatch.setattr(run, "_handoff", lambda *a, **k: "handed")
    monkeypatch.setattr(run, "_parked", lambda *a, **k: "parked")
    monkeypatch.setattr(run, "_say", lambda *a, **k: {"id": 1, "text": "x"})
    monkeypatch.setattr(run, "_attempt", lambda *a, **k: None)
    monkeypatch.setattr(run, "_settle", lambda *a, **k: None)
    monkeypatch.setattr(run, "_open_conflict", lambda *a, **k: {"id": "C-1"})
    monkeypatch.setattr(run, "_can_dispute", lambda *a, **k: (True, "W-1"))
    reply = {"act": act, "say": "x", "workflows": [], "dispute": {"with": "audit", "about": "W-1", "reason": "r"}, "next": "audit"}
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, mock, **kw: dict(reply))
    return reply


def test_what_the_atom_check_dropped_is_gone_after_a_dispute(sort_run, monkeypatch):
    """Nit B: a reply that ends in a dispute never reaches `_agree`; its dropped names must not outlive it (D603)."""
    make, _ = sort_run
    run = make()
    reply_ending(run, monkeypatch, "DISPUTE")
    assert run._turn_adaptation({"kind": "propose", "why": "x"}) == "handed"
    assert run.__dict__.get("atom_refused") == {}, "a later registration, from another path, reads the dropped name as unknown"


def test_what_the_atom_check_dropped_is_gone_after_a_park(sort_run, monkeypatch):
    make, _ = sort_run
    run = make()
    reply_ending(run, monkeypatch, "PARK")
    run.conflict = {"id": "C-1"}
    assert run._adaptation_responds({"offer": [], "decision": "refuse"}) == "parked"
    assert run.__dict__.get("atom_refused") == {}
