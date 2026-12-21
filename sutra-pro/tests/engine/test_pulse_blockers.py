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

@pytest.mark.parametrize("program", ["python3", "python3.11", "python", "python3.12", "python3.11.4", "python3.13t", "pythonw", "python3.12.exe"])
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

NATIVE = b"\x7fELF\x02\x01\x01\x00"      # what starts a program that is its own interpreter (not a `#!` script)
SCRIPT = b"#!/bin/sh\nexec /bin/sh \"$@\"\n"      # a wrapper: it starts another program


def a_program(path, *, mode=0o755, link_to=None, body=NATIVE):
    path.parent.mkdir(parents=True, exist_ok=True)
    if link_to:
        path.symlink_to(link_to)
    else:
        path.write_bytes(body)
        path.chmod(mode)
    return str(path)


def test_an_absolute_path_to_an_executable_python_is_accepted(tmp_path, monkeypatch):
    here = a_program(tmp_path / "bin" / "python3.11")
    assert runner_problems([here, "pulse.py"], tmp_path, monkeypatch, found=False) == []


def test_an_absolute_path_that_is_not_there_is_refused_by_name(tmp_path, monkeypatch):
    gone = str(tmp_path / "bin" / "python3.11")
    problems = runner_problems([gone, "pulse.py"], tmp_path, monkeypatch, found=False)
    assert problems == [f"real_run command starts with {gone}, which is not on this computer: start it with python3"]


def test_an_absolute_path_to_a_file_that_cannot_run_is_refused_and_says_so(tmp_path, monkeypatch):
    here = a_program(tmp_path / "bin" / "python3.11", mode=0o644)
    assert runner_problems([here, "pulse.py"], tmp_path, monkeypatch, found=False) == [
        f"real_run command starts with {here}, which is not an executable file: start it with python3"]


def test_a_link_named_python_that_leads_to_another_program_is_refused_and_says_what_it_leads_to(tmp_path, monkeypatch):
    shell = a_program(tmp_path / "real" / "sh")
    here = a_program(tmp_path / "bin" / "python3", link_to=shell)
    assert runner_problems([here, "pulse.py"], tmp_path, monkeypatch, found=False) == [
        f"real_run command starts with {here}, which leads to sh, and that is not a python: start it with python3"], "the program is there: the text must not say it is not"


def test_a_link_to_a_python_is_accepted(tmp_path, monkeypatch):
    target = a_program(tmp_path / "real" / "python3.11")
    here = a_program(tmp_path / "bin" / "python", link_to=target)
    assert runner_problems([here, "pulse.py"], tmp_path, monkeypatch, found=False) == []


def test_a_relative_path_with_a_folder_is_refused_even_when_it_exists_here_and_says_why(tmp_path, monkeypatch):
    """It would mean the engine's folder now and the run's folder later."""
    a_program(tmp_path / "bin" / "python3.11")
    monkeypatch.chdir(tmp_path)
    for word in ("bin/python3.11", "./bin/python3.11"):
        got = runner_problems([word, "pulse.py"], tmp_path, monkeypatch, found=True)
        assert len(got) == 1 and f"starts with {word}, which is a relative path" in got[0] and "not on this computer" not in got[0]


def test_a_relative_path_that_exists_here_is_not_reported_as_missing(tmp_path, monkeypatch):
    """The reviewer's probe: `./python3` exists, so 'not on this computer' was false."""
    a_program(tmp_path / "python3.11")
    monkeypatch.chdir(tmp_path)
    got = runner_problems(["./python3.11", "pulse.py"], tmp_path, monkeypatch, found=True)
    assert len(got) == 1 and "not on this computer" not in got[0]


def test_a_python_inside_the_runs_own_folder_is_no_python_the_computer_has(tmp_path, monkeypatch):
    """A build writes into the run's folder; a program it wrote is not a python the computer has (it would be named at plan time and run later)."""
    inside = a_program(tmp_path / "run" / "out" / "python3.11")
    assert runner_problems([inside, "pulse.py"], tmp_path, monkeypatch, found=False) == [
        f"real_run command starts with {inside}, which is a file of the run's own folder, not a python the computer has: start it with python3"]
    linked = a_program(tmp_path / "bin" / "python3", link_to=a_program(tmp_path / "run" / "real" / "python3.11"))
    assert len(runner_problems([linked, "pulse.py"], tmp_path, monkeypatch, found=False)) == 1, "a link that leads into the folder counts too"


# D620: a python is the file of an interpreter the engine resolved, or a program that is not a script and is named like one ------------------------------

def real_problems(cmd, tmp_path, runner=None, path=None, monkeypatch=None):
    """The program problems of `real_run_problems` with the real `shutil.which` (PATH set to `path`), so a name is looked up as it is on a computer."""
    if monkeypatch is not None and path is not None:
        monkeypatch.setenv("PATH", str(path))
    folder = tmp_path / "out"
    folder.mkdir(exist_ok=True)
    rr = {"command": cmd, "folder": str(folder), "reads": [], "why": "w"}
    return [p for p in j2.real_run_problems(rr, str(folder), runner or RUNNER, str(tmp_path / "run")) if "real_run command" in p]


def test_a_script_named_python_outside_the_runs_folder_is_refused(tmp_path, monkeypatch):
    """The review's P3: an executable `#!` file called python is no interpreter; it starts another program (and the approval question would show `python`)."""
    monkeypatch.delenv("J2_RUN_PYTHON", raising=False)
    for name in ("python", "python3", "python3.11", "python3.13t", "pythonw"):
        wrapper = a_program(tmp_path / "bin" / name, body=SCRIPT)
        got = real_problems([wrapper, "pulse.py"], tmp_path, monkeypatch=monkeypatch, path=tmp_path / "empty")
        assert got == [f"real_run command starts with {wrapper}, which is a script (it starts with #!), not a python itself: {name} runs another program: start it with python3"], name


def test_a_link_named_python_that_leads_to_a_script_is_refused_too(tmp_path, monkeypatch):
    monkeypatch.delenv("J2_RUN_PYTHON", raising=False)
    wrapper = a_program(tmp_path / "real" / "python3.11", body=SCRIPT)
    linked = a_program(tmp_path / "bin" / "python", link_to=wrapper)
    assert "which is a script" in real_problems([linked, "pulse.py"], tmp_path, monkeypatch=monkeypatch, path=tmp_path / "empty")[0]


def test_the_same_program_under_other_names_gets_one_verdict(tmp_path, monkeypatch):
    """No name decides it: the file the engine itself resolved (J2_RUN_PYTHON) is a python called python3.9, interp, py or anything; a file that is not it is not, under the same names."""
    for name in ("python3.9", "interp", "py", "weird name", "PYTHON-X"):
        declared = a_program(tmp_path / name / name, body=SCRIPT)             # even a script: the owner named it for the engine, so it is the engine's interpreter
        other = a_program(tmp_path / "other" / name, body=NATIVE)
        monkeypatch.setenv("J2_RUN_PYTHON", declared)
        assert real_problems([declared, "pulse.py"], tmp_path, monkeypatch=monkeypatch, path=tmp_path / "empty") == [], name
        alias = a_program(tmp_path / "alias" / f"a-{name}", link_to=declared)
        assert real_problems([alias, "pulse.py"], tmp_path, monkeypatch=monkeypatch, path=tmp_path / "empty") == [], name
        got = real_problems([other, "pulse.py"], tmp_path, monkeypatch=monkeypatch, path=tmp_path / "empty")      # an undeclared native file: only a name like CPython's lets it in
        assert got == ([] if name == "python3.9" else [f"real_run command must start with python3 (the form's runner), not {other!r}"]), name


def test_the_interpreters_the_engine_looks_for_are_found_on_the_path_and_nothing_is_run(tmp_path, monkeypatch):
    monkeypatch.delenv("J2_RUN_PYTHON", raising=False)
    bin_dir = tmp_path / "bin"
    shim = a_program(bin_dir / "python3.11", body=SCRIPT)                       # a version manager's shim: the engine itself runs this file to make environments
    monkeypatch.setenv("PATH", str(bin_dir))
    runenv = j2.j2_runenv
    monkeypatch.setattr(runenv, "own_first", lambda: False)                     # D767: on Windows the engine's own comes first and the PATH is not asked
    assert os.path.realpath(shim) in runenv.interpreters() and runenv.is_interpreter("python3.11") and runenv.is_interpreter(shim)
    assert real_problems([shim, "pulse.py"], tmp_path) == [] and real_problems(["python3.11", "pulse.py"], tmp_path) == []
    stray = a_program(tmp_path / "stray" / "python3.12", body=SCRIPT)           # the same kind of file, not one the engine resolved: refused
    assert real_problems([stray, "pulse.py"], tmp_path)[0].endswith("not a python itself: python3.12 runs another program: start it with python3")


def test_the_runners_own_file_is_the_runner_under_any_name(tmp_path, monkeypatch):
    """The form's runner is declared data: a link to the very file of its program is it, a different file is not, and neither name matters."""
    monkeypatch.delenv("J2_RUN_PYTHON", raising=False)
    bin_dir = tmp_path / "bin"
    tool = a_program(bin_dir / "mytool")
    alias = a_program(bin_dir / "alias", link_to=tool)
    other = a_program(bin_dir / "othertool")
    runner = ["mytool", "{target}"]
    assert real_problems([alias, "x"], tmp_path, runner, bin_dir, monkeypatch) == []
    assert real_problems(["alias", "x"], tmp_path, runner, bin_dir, monkeypatch) == []
    assert real_problems([tool, "x"], tmp_path, runner, bin_dir, monkeypatch) == []
    assert real_problems([other, "x"], tmp_path, runner, bin_dir, monkeypatch) == [f"real_run command must start with mytool (the form's runner), not {other!r}"]
    assert real_problems(["othertool", "x"], tmp_path, runner, bin_dir, monkeypatch) == ["real_run command must start with mytool (the form's runner), not 'othertool'"]


def test_a_runner_that_is_not_a_python_does_not_let_a_python_in(tmp_path, monkeypatch):
    monkeypatch.delenv("J2_RUN_PYTHON", raising=False)
    bin_dir = tmp_path / "bin"
    a_program(bin_dir / "mytool")
    py = a_program(bin_dir / "python3.11")
    assert real_problems([py, "x"], tmp_path, ["mytool", "{target}"], bin_dir, monkeypatch) == [f"real_run command must start with mytool (the form's runner), not {py!r}"]


def test_one_test_still_says_what_a_python_is_for_the_swap_and_the_guard(tmp_path, monkeypatch):
    """A file the engine resolved is a python for the swap for the environment's python and for the dry-run guard too, so the plan check cannot accept what they refuse."""
    monkeypatch.setenv("J2_RUN_PYTHON", a_program(tmp_path / "interp"))
    alias = a_program(tmp_path / "alias", link_to=str(tmp_path / "interp"))
    assert j2.is_python([alias]) is True and j2.j2_runenv.is_python(alias) is True
    assert j2.run_command([alias, "s.py"], {"python": "/env/bin/python"}) == ["/env/bin/python", "s.py"]
    assert j2.is_python([a_program(tmp_path / "interp2")]) is False


def test_a_script_is_told_by_its_first_two_bytes_and_nothing_else(tmp_path):
    runenv = j2.j2_runenv
    assert runenv.is_script(a_program(tmp_path / "s", body=SCRIPT)) is True
    assert runenv.is_script(a_program(tmp_path / "n", body=NATIVE)) is False
    assert runenv.is_script(a_program(tmp_path / "py", body=b"# #!\n")) is False, "`#!` must be the first two bytes"
    assert runenv.is_script(str(tmp_path / "missing")) is False and runenv.is_script(str(tmp_path)) is False


@pytest.mark.parametrize("program", ["python..", "python3.", "pythonx", "python3.11-config", "pypy3", "python3.11.sh"])
def test_a_word_that_is_no_python_name_is_refused(program, tmp_path, monkeypatch):
    """One rule for what a python is (runenv.is_python), so the plan check and the dry-run guard cannot disagree."""
    assert runner_problems([program, "pulse.py"], tmp_path, monkeypatch) == [
        f"real_run command must start with python3 (the form's runner), not {program!r}"]


WORDS = ["python", "python3", "python3.11", "python3.11.4", "python3.13t", "python3.14td", "python.exe", "pythonw.exe", "Python3.12.EXE", "/opt/x/bin/python3.12",
         "python..", "python3.", "pythonx", "python3.11-config", "pypy3", "bash", "", "node", "python3.11.sh", "./python3"]


@pytest.mark.parametrize("word", WORDS)
def test_one_test_says_what_a_python_is_for_the_plan_check_the_guard_and_the_swap(word):
    """D591: `is_python` of the dry-run guard (P80), the plan check (P106) and the swap for the build's environment python are one function."""
    assert j2.is_python([word]) == j2.j2_runenv.is_python(word)
    assert j2.is_python([word, "x.py"]) == j2.is_python([word])


def test_the_python_name_test_is_the_one_in_runenv_not_a_second_pattern(tmp_path):
    import inspect
    body = inspect.getsource(j2.is_python)
    assert "j2_runenv.is_python" in body and "re." not in body, "no pattern of its own in the engine's main file"
    assert j2.is_python([]) is False and j2.is_python(None) is False


def test_the_dry_run_question_shows_the_program_whole_and_an_argument_by_its_last_part(monkeypatch, tmp_path):
    """D591: the Requester approves what runs, so the program is not cut to its last part; a value of the home folder is still never shown."""
    monkeypatch.setenv("HOME", str(tmp_path))
    assert j2.shown_args(["/opt/homebrew/bin/python3.11", "/Users/x/data/pulse.py", "--flag"]) == "/opt/homebrew/bin/python3.11 pulse.py --flag"
    assert j2.shown_args([str(tmp_path / "py" / "python3"), str(tmp_path / "s.py")]) == "~/py/python3 s.py"
    assert j2.shown_args(["python3", "pulse.py"]) == "python3 pulse.py" and j2.shown_args(None) == ""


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


def test_p107_a_command_line_the_builder_was_not_given_is_no_block_it_says_what_it_could_not_run():
    """D594 review (D604): a builder call that is not a step has the file tools only, while the builder's own brief still speaks of commands. The
    reply format says in the same sentence as `blocked` that a missing command line is no block, so a builder cannot read the old brief's shell as
    an access it lacks and park its workflow for it (no retry). Code adds no rule: the clause is the format's, and `blocked` is still only a JSON true."""
    fmt = j2.J2Run.TOOLS_FMT
    before, clause, after = fmt.partition("a command line you were not given is no block")
    assert clause and before.index('"blocked": bool') < len(before) and after.index('"blocked_reason": str|null') >= 0, "the clause sits inside the blocked field's own text"
    assert "say in \"say\" what you could not run" in after and "code runs your checks" in after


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


def test_p107_a_blocked_builder_whose_check_also_fails_uses_its_retries_then_is_parked(j2ft, tmp_path, monkeypatch):
    """D632 (P155, SUT-77) amends D594: blocked counts as a failed attempt while attempts are left, with the failing checks sent back;
    still blocked on the last attempt, it is parked with the reason as before."""
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": True, "blocked_reason": BLOCKED}, write=False)
    assert len(calls) == j2ft.MAX_CHECK_ATTEMPTS and w["status"] == "failed" and BLOCKED in w["failure"][1]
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
    unbuilt with a named reason (no hold, SUT-60), and every ending lists both. D632 (P155): only after its last attempt."""
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": True, "blocked_reason": BLOCKED})
    assert len(calls) == j2ft.MAX_CHECK_ATTEMPTS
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


def test_p108_a_rejected_proposal_whose_item_another_workflow_covers_goes_back_to_adaptation_for_its_fault(sort_run):
    """D643 amends P108: the items are covered, but the refusal is a fault Adaptation can fix (a real run's command), so it goes back to
    Adaptation to fix, never to Coordination, which cannot change a proposal."""
    make, real = sort_run
    run = make()
    script, test, _ = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "command": ["perl", "sort_files.py", real]}}
    run._agree([{**script, "name": "Build the sorter"}, bad, {**test, "dependencies": []}])
    assert [w["name"] for w in run.workflows if w["status"] == "registered"] == ["Build the sorter", "Write test_sort_files.py"]
    assert run.turn == "adaptation" and run.handoff["kind"] == "propose" and "perl" in run.handoff["why"], run.handoff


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
    assert run.turn == "adaptation" and "No registered workflow covers" not in run.handoff["why"], run.handoff      # D643: its fault, not a gap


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
