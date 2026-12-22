"""SUT-77 (D632, P155): a builder's "blocked" answer is a failed attempt while attempts are left, builders are told what code finds on
this computer (the Python interpreters and their versions), never to hard-code an unchecked machine path, and a fix never runs on Haiku.
Made-up run, interpreters and replies: no network, no model."""
import os
from pathlib import Path

from sutra_app.engine import model_choice
from test_engine_patches import FT, j2ft, sort_proposals, sort_run  # noqa: F401
from test_pulse_blockers import BLOCKED, PROFILE, wf

FAKE_PY = "/usr/local/bin/python3.12"


def _build(j2ft, tmp_path, monkeypatch, replies):
    """W-1, a tools builder, answers `replies` in turn (the last one repeats); it writes its file only when a reply says write.
    Returns (run, W-1, the prompts it was sent)."""
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    monkeypatch.setattr(j2ft.j2_runenv, "interpreters", lambda also=(): {FAKE_PY})
    monkeypatch.setattr(j2ft.j2_runenv, "describe", lambda p: {"python": p, "python_version": "3.12.4", "base": p})
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261210-120000-7a77")
    run._apply_output(FT)
    run.goal, run.budget = {"statement": "profile the mail", "done_when": [PROFILE], "charter_items": [PROFILE]}, 100
    os.makedirs(run._out_dir(), exist_ok=True)
    w = wf("W-1", "Profile the real data", "running")
    run.workflows = [w]
    j2ft.add_workflow_agent("W-1")
    prompts = []

    def call(fn, fmt, prompt, mock, **kw):
        prompts.append(prompt)
        r = replies[min(len(prompts), len(replies)) - 1]
        if r.get("write"):
            (Path(run._out_dir()) / "notes").mkdir(exist_ok=True)
            (Path(run._out_dir()) / "notes" / "W-1.md").write_text("# Profile\n")
        return {"say": "@Coordination done", "human_output": "I wrote it.", "atom_human_output": "The profile.",
                **{k: v for k, v in r.items() if k != "write"}}
    run.call = call
    run._run_tools(w, {"id": "W-1", "name": w["name"], "outputs": w["outputs"]}, 3)
    return run, w, prompts


def test_d632_blocked_with_attempts_left_is_a_failed_attempt_and_gets_the_failing_checks(j2ft, tmp_path, monkeypatch):
    """Pulse_slack_14: W-21 said "No shell is available" and stopped after attempt 1 of 3."""
    run, w, prompts = _build(j2ft, tmp_path, monkeypatch, [{"blocked": True, "blocked_reason": BLOCKED},
                                                            {"blocked": False, "blocked_reason": None, "write": True}])
    assert len(prompts) == 2 and w["status"] == "done", (len(prompts), w["status"])
    again = prompts[1]
    assert "ATTEMPT 2 OF" in again and "you answered blocked" in again and BLOCKED[:40] in again
    assert "notes/W-1.md" in again.split("ATTEMPT 2 OF", 1)[1], "the failing check's output is fed back"


# mutation: drop P260's _env_install from the blocked branch -> red
def test_d769_a_blocked_builders_packages_are_installed_before_its_checks(j2ft, tmp_path, monkeypatch):
    """Beta run j2-20261220-132515-35b4: "No shell ... is available", three times; `requests` was never installed, so its test failed on every attempt."""
    order = []
    monkeypatch.setattr(j2ft.J2Run, "_env_install", lambda self, w, cwd: order.append("install") or "")
    checks = j2ft.J2Run._run_checks
    monkeypatch.setattr(j2ft.J2Run, "_run_checks", lambda self, *a, **kw: order.append("checks") or checks(self, *a, **kw))
    _, w, _ = _build(j2ft, tmp_path, monkeypatch, [{"blocked": True, "blocked_reason": BLOCKED}, {"blocked": False, "blocked_reason": None, "write": True}])
    assert order == ["install", "checks"] * 2 and w["status"] == "done", order


def test_d769_a_failed_install_goes_back_to_a_blocked_builder_without_running_its_checks(j2ft, tmp_path, monkeypatch):
    said = iter(["- installing the packages in requirements.txt failed: no such version", ""])
    monkeypatch.setattr(j2ft.J2Run, "_env_install", lambda self, w, cwd: next(said))
    _, w, prompts = _build(j2ft, tmp_path, monkeypatch, [{"blocked": True, "blocked_reason": BLOCKED}, {"blocked": False, "blocked_reason": None, "write": True}])
    again = prompts[1].split("ATTEMPT 2 OF", 1)[1]
    assert "no such version" in again and "you answered blocked" in again and w["status"] == "done"


def test_d632_builders_get_the_computers_pythons_and_the_machine_path_rule(j2ft, tmp_path, monkeypatch):
    _, _, prompts = _build(j2ft, tmp_path, monkeypatch, [{"blocked": False, "blocked_reason": None, "write": True}])
    assert f"THIS COMPUTER (found by code): Python interpreters: {FAKE_PY} (Python 3.12.4)." in prompts[0]
    assert j2ft.SCRIPT_MACHINE_PATH_RULE in prompts[0] and "shutil.which" in j2ft.SCRIPT_MACHINE_PATH_RULE


def test_d632_a_fix_or_a_retry_never_runs_on_haiku(j2ft, tmp_path, monkeypatch):
    how = {"model": "haiku", "effort": "medium", "backup": "sonnet"}
    assert model_choice.pick(how, 0)["model"] == "haiku", "a first build may still run on haiku"
    assert model_choice.pick(how, 0, fix=True)["model"] == "sonnet"
    assert model_choice.pick({**how, "model": "sonnet", "backup": "opus"}, 0, fix=True)["model"] == "sonnet", "only haiku moves up"
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261210-120100-7a77")
    j2ft.add_workflow_agent("W-1")
    row = {**wf("W-1", "Profile the real data", "running"), "how": how}
    run.workflows = [row]
    row["calls_used"] = 1
    assert run._how_pick("W-1")["model"] == "haiku"
    row["calls_used"] = 2      # its second attempt
    assert run._how_pick("W-1")["model"] == "sonnet"
    row.update(calls_used=1, fix_of="W-0")      # a workflow that fixes another
    assert run._how_pick("W-1")["model"] == "sonnet"
