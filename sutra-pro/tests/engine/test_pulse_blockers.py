"""The engine fixes for the bugs that stopped the Pulse runs, each a vendor patch: SUT-58 (P106, D593).

Each test pins the rule on the engine's own functions, with no model call: what a planned real run may start with (P106)."""
from __future__ import annotations

import pytest

from sutra_app.engine import j2

RUNNER = ["python3", "{target}"]


def runner_problems(cmd, tmp_path, monkeypatch, found=True):
    """Only the problems about the program a real run starts with (the folder rules are other tests' concern)."""
    monkeypatch.setattr(j2.shutil, "which", lambda name: f"/usr/bin/{name}" if found else None)
    folder = tmp_path / "out"
    folder.mkdir(exist_ok=True)
    rr = {"command": cmd, "folder": str(folder), "reads": [], "why": "w"}
    return [p for p in j2.real_run_problems(rr, str(folder), RUNNER, str(tmp_path / "run")) if "real_run command" in p]


# ---- P106 (D593, SUT-58): any python when the runner is a python ------------------------------------------------------------

@pytest.mark.parametrize("program", ["python3", "python3.11", "python", "python3.12"])
def test_a_real_run_may_name_any_python_the_computer_has(program, tmp_path, monkeypatch):
    assert runner_problems([program, "pulse.py"], tmp_path, monkeypatch) == []


def test_a_python_the_computer_does_not_have_is_refused_by_name(tmp_path, monkeypatch):
    problems = runner_problems(["python3.11", "pulse.py"], tmp_path, monkeypatch, found=False)
    assert problems == ["real_run command starts with python3.11, which is not on this computer: start it with python3"]


def test_the_runners_own_word_needs_no_lookup(tmp_path, monkeypatch):
    """The form's runner itself is never looked up: the rule for it is unchanged."""
    assert runner_problems(["python3", "pulse.py"], tmp_path, monkeypatch, found=False) == []


@pytest.mark.parametrize("program", ["node", "bash", "/bin/sh"])
def test_a_program_that_is_not_a_python_is_still_refused(program, tmp_path, monkeypatch):
    problems = runner_problems([program, "pulse.py"], tmp_path, monkeypatch)
    assert problems == [f"real_run command must start with python3 (the form's runner), not {program!r}"]


# P106 review fixes (D593): a path is judged by what it is, not by its name alone ------------------------------------------------

def a_program(path, *, mode=0o755, link_to=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    if link_to:
        path.symlink_to(link_to)
    else:
        path.write_text("#!/bin/sh\n")
        path.chmod(mode)
    return str(path)


def test_an_absolute_path_to_an_executable_python_is_accepted(tmp_path, monkeypatch):
    here = a_program(tmp_path / "bin" / "python3.11")
    assert runner_problems([here, "pulse.py"], tmp_path, monkeypatch, found=False) == []


def test_an_absolute_path_that_is_not_there_is_refused_by_name(tmp_path, monkeypatch):
    gone = str(tmp_path / "bin" / "python3.11")
    problems = runner_problems([gone, "pulse.py"], tmp_path, monkeypatch, found=False)
    assert problems == [f"real_run command starts with {gone}, which is not on this computer: start it with python3"]


def test_an_absolute_path_to_a_file_that_cannot_run_is_refused(tmp_path, monkeypatch):
    here = a_program(tmp_path / "bin" / "python3.11", mode=0o644)
    assert len(runner_problems([here, "pulse.py"], tmp_path, monkeypatch, found=False)) == 1


def test_a_link_named_python_that_leads_to_another_program_is_refused(tmp_path, monkeypatch):
    shell = a_program(tmp_path / "real" / "sh")
    here = a_program(tmp_path / "bin" / "python3", link_to=shell)
    assert len(runner_problems([here, "pulse.py"], tmp_path, monkeypatch, found=False)) == 1


def test_a_link_to_a_python_is_accepted(tmp_path, monkeypatch):
    target = a_program(tmp_path / "real" / "python3.11")
    here = a_program(tmp_path / "bin" / "python", link_to=target)
    assert runner_problems([here, "pulse.py"], tmp_path, monkeypatch, found=False) == []


def test_a_relative_path_with_a_folder_is_refused_even_when_it_exists_here(tmp_path, monkeypatch):
    """It would mean the engine's folder now and the run's folder later."""
    a_program(tmp_path / "bin" / "python3.11")
    monkeypatch.chdir(tmp_path)
    assert len(runner_problems(["bin/python3.11", "pulse.py"], tmp_path, monkeypatch, found=True)) == 1
    assert len(runner_problems(["./bin/python3.11", "pulse.py"], tmp_path, monkeypatch, found=True)) == 1


@pytest.mark.parametrize("program", ["python3.11.4", "python..", "python3.", "pythonx"])
def test_a_word_the_real_run_guard_does_not_call_a_python_is_refused_here_too(program, tmp_path, monkeypatch):
    """One rule for what a python is: P80's (is_python), so the plan check and the dry-run guard cannot disagree."""
    assert runner_problems([program, "pulse.py"], tmp_path, monkeypatch) == [
        f"real_run command must start with python3 (the form's runner), not {program!r}"]


# ---- P107 (D594, SUT-57): a builder that says it is blocked is not done ------------------------------------------------------

import os  # noqa: E402
from pathlib import Path  # noqa: E402

from test_engine_patches import FT, j2ft, sort_proposals, sort_run  # noqa: E402,F401  (fixtures and the copy_script form)

PROFILE = "notes/profile.md holds the real 30-day figures"
BLOCKED = "I have no access to the mailboxes from here, so the profile has no figures"


def wf(wid, name, status, deps=()):
    return {"id": wid, "name": name, "purpose": name, "outputs": [f"{FT}/notes/{wid}.md"], "status": status, "calls_used": 0,
            "retries_used": 0, "cost": 5, "charged": True, "cycle": 1, "section": wid, "covers": [1], "covers_text": [PROFILE],
            "dependencies": list(deps), "kind": "build",
            "atoms": [{"id": f"{wid}.a1", "goal": name, "expected_output": [],
                       "verification": [{"text": "the file exists", "type": "file-exists", "target": f"notes/{wid}.md", "expect": True}]}]}


def built(j2ft, tmp_path, monkeypatch, blocked, write=True, text="# Profile\n\nNOT PROFILED: no figures yet.\n"):
    """A tools builder (W-1) that writes a placeholder file, which its file check passes, and W-2, registered, waiting for it."""
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261209-120000-5a57")
    run._apply_output(FT)
    run.goal, run.budget = {"statement": "profile the mail", "done_when": [PROFILE], "charter_items": [PROFILE]}, 100
    os.makedirs(run._out_dir(), exist_ok=True)
    w, dep = wf("W-1", "Profile the real data", "running"), {**wf("W-2", "Design from the profile", "registered", ["W-1"]), "covers": [], "covers_text": []}
    run.workflows = [w, dep]
    j2ft.add_workflow_agent("W-1")
    j2ft.add_workflow_agent("W-2")
    calls = []

    def call(fn, fmt, prompt, mock, **kw):
        calls.append(fmt)
        (Path(run._out_dir()) / "notes").mkdir(exist_ok=True)
        if write:
            (Path(run._out_dir()) / "notes" / "W-1.md").write_text(text)
        reply = {"say": "@Coordination wrote the profile", "human_output": "I wrote the profile file.", "atom_human_output": "The profile."}
        return {**reply, **blocked}
    run.call = call
    run._run_tools(w, {"id": "W-1", "name": w["name"], "outputs": w["outputs"]}, 3)
    return run, w, dep, calls


def test_p107_the_builder_is_asked_whether_it_is_blocked():
    assert '"blocked": bool' in j2.J2Run.TOOLS_FMT and '"blocked_reason": str|null' in j2.J2Run.TOOLS_FMT


@pytest.mark.parametrize("reply", [
    {"blocked": False, "blocked_reason": BLOCKED},      # a reason beside false is not a block
    {"blocked": False, "blocked_reason": "n/a"},
    {"blocked": None, "blocked_reason": "no"},
    {"blocked": "false", "blocked_reason": "none"},      # a word is not a boolean, whatever it says
    {"blocked": "true", "blocked_reason": BLOCKED},
    {"blocked": 1, "blocked_reason": BLOCKED},
    {"blocked_reason": BLOCKED},      # the old key shape alone does nothing
    {"blocked": BLOCKED},
])
def test_p107_only_the_boolean_true_blocks(reply, j2ft, tmp_path, monkeypatch):
    """The generality audit of PR #408: a free string must never decide that a workflow and everything waiting for it is parked."""
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, reply)
    assert w["status"] == "done" and dep["status"] == "registered" and len(calls) == 1


def test_p107_a_blocked_builder_whose_check_also_fails_gets_no_retry(j2ft, tmp_path, monkeypatch):
    """The builder says a retry cannot help: code does not spend its retries on the failed file check."""
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": True, "blocked_reason": BLOCKED}, write=False)
    assert len(calls) == 1 and w["status"] == "failed" and BLOCKED in w["failure"][1]
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": False, "blocked_reason": None}, write=False)
    assert len(calls) > 1, "a builder that is not blocked is retried when its check fails, as before"


STUBS = ["# Profile\n\nNOT PROFILED: no figures yet.\n", "Digest\n\nNOT RUN YET\n", "placeholder\n",
         '{"fields": [{"name": "email", "placeholder": "you@example.com"}]}\n', "Replace the placeholder token in config.json before the first run.\n",
         "Das Profil wurde nicht erstellt.\n", ""]


@pytest.mark.parametrize("text", STUBS)
def test_p107_the_file_decides_nothing_only_what_the_builder_declares(text, j2ft, tmp_path, monkeypatch):
    """SUT-57 without words (owner rule of 9 Dec 2026): the same file, in any language or with the word placeholder in it, is a done workflow when the
    builder declares it is not blocked and a parked one, with its dependents, when it declares it is. Pulse's stubs (a profile that says NOT PROFILED, a
    digest that says NOT RUN YET) are the first two; a form spec that merely holds the word placeholder is a false positive no rule here can make."""
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": False, "blocked_reason": None}, text=text)
    assert w["status"] == "done" and dep["status"] == "registered" and not w.get("checks_failed")
    assert run._parked_lines() == []
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": True, "blocked_reason": BLOCKED}, text=text)
    assert w["status"] == "failed" and w["failure"][0] == "parked" and dep["status"] == "failed", (w["status"], dep["status"])
    assert BLOCKED in w["failure"][1]


def test_p107_blocked_true_without_a_reason_is_still_blocked_and_says_so(j2ft, tmp_path, monkeypatch):
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": True, "blocked_reason": None})
    assert w["status"] == "failed" and w["failure"][0] == "parked" and "no reason" in w["failure"][1] and dep["status"] == "failed"


def test_p107_a_builder_that_is_not_blocked_is_done_as_before(j2ft, tmp_path, monkeypatch):
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": False, "blocked_reason": None})
    assert w["status"] == "done" and dep["status"] == "registered" and len(calls) == 1


def test_p107_a_blocked_builder_is_not_done_and_its_dependent_is_named_not_held(j2ft, tmp_path, monkeypatch):
    """SUT-57 (Pulse_slack_11, W-8 and W-18): the builder said its goal was not met and wrote a placeholder its checks passed; the
    workflow was marked done. Now it is left unbuilt with the builder's reason, the Requester is told, what waits for it is left
    unbuilt with a named reason (no hold, SUT-60), and every ending lists both. No retry: the builder said a retry cannot help."""
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": True, "blocked_reason": BLOCKED})
    assert len(calls) == 1
    assert w["status"] == "failed" and w["failure"][0] == "parked" and BLOCKED in w["failure"][1]
    assert w["charged"] is True, "its calls were spent"
    assert dep["status"] == "failed" and dep["failure"][0] == "parked" and "Profile the real data" in dep["failure"][1]
    lines = run._parked_lines()
    assert any(BLOCKED in x for x in lines) and any("Design from the profile" in x for x in lines), lines
    told = [m for m in run.chat if m.get("who") == "identity" and m.get("to_user")]
    assert any("Profile the real data" in m["text"] and BLOCKED in m["text"] for m in told), told
    assert run._parked_items() == {PROFILE: w["failure"][1]}
    assert run.turn == "coordination"


# ---- P108 (D595, SUT-58): a rejected proposal whose items nothing else covers goes back to Adaptation at once ----------------

def test_p108_a_rejected_core_proposal_goes_back_to_adaptation_at_registration(sort_run):
    """SUT-58 (Pulse_slack_11): 'Build daily digest' was rejected beside 18 registered workflows; nothing else covered its items, and
    code sent the plan to Coordination, so it was re-planned only after Audit. Now Adaptation gets it back at once, with the reason."""
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    run._agree([bad, {**test, "dependencies": []}])
    assert [w["name"] for w in run.workflows if w["status"] == "registered"] == ["Write test_sort_files.py"]
    assert run.turn == "adaptation" and run.handoff["kind"] == "propose", run.handoff
    assert "charter items 1 and 3 " in run.handoff["why"] and "perl" in run.handoff["why"], run.handoff["why"]


def test_p108_a_rejected_proposal_whose_item_another_workflow_covers_goes_to_coordination(sort_run):
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    run._agree([{**script, "name": "Build the sorter"}, bad, {**test, "dependencies": []}])
    assert [w["name"] for w in run.workflows if w["status"] == "registered"] == ["Build the sorter", "Write test_sort_files.py"]
    assert run.turn == "coordination", run.handoff


# ---- P108 review fixes (D595): the rules the first tests did not pin (mutation-checked, see the decision) --------------------------

def rejected_run(sort_run, rule=None):
    """A run where 'Build sort_files.py' (items 1 and 3) was rejected in this cycle by `rule` (None: the rule the engine gave it)."""
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    reg, refused, _ = run._register([bad])
    assert reg == [] and run.rejections
    if rule:
        run.rejections[-1]["key"] = [rule]
    return run, bad, test


def test_p108_a_rejection_by_the_engines_own_decision_rules_is_never_sent_back(sort_run):
    """Every rule of NOT_EDITABLE (money or scope) is a decision: one table, the engine's, not a copy in P108."""
    for rule in sorted(j2.NOT_EDITABLE):
        run, bad, _ = rejected_run(sort_run, rule)
        assert run._uncovered_refused([bad], []) == [], rule


def test_p108_a_rejection_by_an_editable_rule_is_sent_back(sort_run):
    run, bad, _ = rejected_run(sort_run)
    assert (j2.REJECT_RULES.get(run.rejections[-1]["key"][0]) or set()).isdisjoint({"money_or_scope"})
    assert run._uncovered_refused([bad], []) == [run.goal["done_when"][0], run.goal["done_when"][2]]


@pytest.mark.parametrize("root", ["over_budget", "priority_refused", "counter_limit", "audit_job"])
def test_p108_a_dependency_refused_row_is_read_by_the_rule_that_refused_what_it_depends_on(sort_run, root):
    """Review of 0.17.3: P108 read key[0] of the rejection, which is `dependency_refused` for a row behind a refused one, an editable rule.
    So a row behind one that was refused by the budget, Priority, a COUNTER's limit or Audit's own job went back to Adaptation, which cannot
    change any of those. The engine's `rule_root` (D601) reads the second element for it."""
    assert root in j2.NOT_EDITABLE
    run, bad, _ = rejected_run(sort_run, "dependency_refused")
    run.rejections[-1]["key"] = ["dependency_refused", root]
    assert j2.rule_root(run.rejections[-1]["key"]) == root
    assert run._uncovered_refused([bad], []) == []


def test_p108_a_dependency_refused_row_behind_an_editable_rule_is_sent_back(sort_run):
    run, bad, _ = rejected_run(sort_run, "dependency_refused")
    run.rejections[-1]["key"] = ["dependency_refused", "real_run"]
    assert "real_run" not in j2.NOT_EDITABLE
    assert run._uncovered_refused([bad], []) == [run.goal["done_when"][0], run.goal["done_when"][2]]


def test_p108_an_item_is_sent_back_once_per_cycle_and_again_in_the_next(sort_run):
    run, bad, _ = rejected_run(sort_run)
    first = run._uncovered_refused([bad], [])
    assert len(first) == 2
    assert run._uncovered_refused([bad], []) == []
    run.cycle += 1
    run.rejections[-1]["cycle"] = run.cycle
    assert run._uncovered_refused([bad], []) == first


def test_p108_a_proposal_that_registered_in_the_end_is_not_a_gap(sort_run):
    run, bad, _ = rejected_run(sort_run)
    assert run._uncovered_refused([bad], [bad]) == []


def test_p108_an_item_a_live_workflow_covers_is_not_a_gap(sort_run):
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    run._agree([{**script, "name": "Build the sorter"}, bad])
    assert run.turn == "coordination", run.handoff


def test_p108_the_gap_is_named_in_the_validators_message(sort_run):
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    run._agree([bad, {**test, "dependencies": []}])
    said = [m["text"] for m in run.chat if m.get("who") == "validator"]
    assert any("No registered workflow covers charter items 1 and 3, whose proposal was rejected" in x for x in said), said


def test_p108_a_registration_that_registered_nothing_marks_its_items_so_they_are_not_sent_again(sort_run):
    """The first rejection of 'Build sort_files.py' alone goes to Adaptation as before and marks its items; the same rejection beside a
    registered workflow, in the same cycle, is not a second plan-gap send (a second identical rejection is P22's to stop)."""
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    run._agree([bad])
    assert run._uncovered_refused([bad], []) == []
    run._agree([bad, {**test, "dependencies": []}])
    assert not (run.handoff or {}).get("why", "").startswith("Plan gap: no registered workflow covers charter"), run.handoff


def test_p108_a_gap_goes_first_when_the_same_rejection_repeats(sort_run):
    """P52 asks the Requester about a repeated rejection; with a new plan gap the question is deferred (the rejection is asked about
    when it comes back): the turn goes to Adaptation, not to the settle question."""
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    asked = []
    run._ask_settle = lambda *a, **k: asked.append(a)
    run._fix_rejected = lambda counter=False: ([], ("One choice is yours.", {"question": "q"}, {"kind": "settle"}))
    run._agree([bad, {**test, "dependencies": []}])
    assert run.turn == "adaptation" and run.handoff["kind"] == "propose" and asked == [], (run.turn, run.handoff, asked)


def test_p108_the_change_plan_phase_is_not_sent_back(sort_run):
    """A change's plan has its own resend and judge: no plan gap is sent from its registration."""
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    good = {**test, "dependencies": []}
    registered, refused, _ = run._register([bad, good])
    assert [w["name"] for w in registered] == [good["name"]] and run.rejections
    run.change = {"id": "C-1", "phase": "plan", "allowed": [bad["name"], good["name"]]}
    run._register = lambda wfs, counter=False: (registered, refused, [])
    run._agree([bad, good])
    assert not (run.handoff or {}).get("why", "").startswith("Plan gap: no registered workflow covers charter"), run.handoff
    run.change = None
    run.refused_gap_asked = set()
    run._agree([bad, good])
    assert (run.handoff or {}).get("why", "").startswith("Plan gap: no registered workflow covers charter"), run.handoff
