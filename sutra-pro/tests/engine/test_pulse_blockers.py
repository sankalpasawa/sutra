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
