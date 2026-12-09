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


def built(j2ft, tmp_path, monkeypatch, blocked):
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
        (Path(run._out_dir()) / "notes" / "W-1.md").write_text("# Profile\n\nNOT PROFILED: no figures yet.\n")
        return {"say": "@Coordination wrote the profile", "human_output": "I wrote the profile file.",
                "atom_human_output": "The profile.", "blocked": blocked}
    run.call = call
    run._run_tools(w, {"id": "W-1", "name": w["name"], "outputs": w["outputs"]}, 3)
    return run, w, dep, calls


def test_p107_the_builder_is_asked_whether_it_is_blocked():
    assert '"blocked": str|null' in j2.J2Run.TOOLS_FMT


def test_p107_a_builder_that_is_not_blocked_is_done_as_before(j2ft, tmp_path, monkeypatch):
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, None)
    assert w["status"] == "done" and dep["status"] == "registered" and len(calls) == 1


def test_p107_a_blocked_builder_is_not_done_and_its_dependent_is_named_not_held(j2ft, tmp_path, monkeypatch):
    """SUT-57 (Pulse_slack_11, W-8 and W-18): the builder said its goal was not met and wrote a placeholder its checks passed; the
    workflow was marked done. Now it is left unbuilt with the builder's reason, the Requester is told, what waits for it is left
    unbuilt with a named reason (no hold, SUT-60), and every ending lists both. No retry: the builder said a retry cannot help."""
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, BLOCKED)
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
