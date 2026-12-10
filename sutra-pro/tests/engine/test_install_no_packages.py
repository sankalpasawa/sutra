"""D474 (P57): a requirements.txt that names no package starts no install.

A built folder whose requirements.txt holds only blank lines and comments gets no environment and no pip: its test rerun and
its real run use the command's own python, as for a folder without the file, and one env_install receipt row and event say
that nothing was installed. A file with a line code will not install is still refused, and a file with a package installs
as before.

Every run here is made up in a pytest temp folder, with the fake interpreter and the fake sandbox of the `j2env` fixture:
no network, no real run folder, no mail or chat service.
"""
import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from test_engine_patches import j2env, env_run, no_dry_run  # noqa: F401  (fixtures; D502: no_dry_run switches the real-data dry run off, as there)
from test_engine_patches import P42_GOOD, p42_builder, p42_posix, p42_receipts, p42_system

SKIPPED = "requirements.txt names no package: nothing was installed"
REFUSED = "refused: requirements.txt may only name packages"
TEST_OK = "assert 1 + 1 == 2\n"      # a test that needs no package


def env_dir_of(text):
    """Where the environment of a requirements.txt with this text would be kept (runenv.plan: envs/<24 of its sha256>)."""
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    return os.path.join(os.path.realpath(os.environ["J2_DATA_DIR"]), "envs", digest[:24])


def log_counts(j2env):
    return {kind: len(j2env.p42_log(kind)) for kind in ("venv", "pip install", "sandbox", "run")}


@p42_posix
@pytest.mark.parametrize("text", ["", "\n\n", "  \n\t\n   \t  \n", "# standard library only\n", "  # indented\r\n\r\n# two\r\n"],
                         ids=["zero-bytes", "blank-lines", "spaces-and-a-tab", "one-comment", "indented-comments-crlf"])
def test_d474_a_file_that_names_no_package_starts_no_install(j2env, env_run, monkeypatch, text):
    """AC-1: no venv, no pip, no sandbox command, no environment folder; the build is done after one builder call."""
    made, real = env_run
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", j2env.p42_srt)
    run, w = made({}, status="running", attempts=0)
    prompts = p42_builder(run, {"s.py": P42_GOOD, "requirements.txt": text})
    run._machine_facts()      # D631 (P155): the builder's machine facts ask each interpreter its version once per path; that probe is no install
    before = log_counts(j2env)
    started = []      # every process the turn starts, by any program: subprocess.run goes through Popen too

    class Spy(subprocess.Popen):
        def __init__(self, args, *a, **k):
            started.append(" ".join(map(str, args)) if isinstance(args, (list, tuple)) else str(args))
            super().__init__(args, *a, **k)

    monkeypatch.setattr(subprocess, "Popen", Spy)
    run._turn_workflow_agent({"wid": "W-1"})
    assert not [s for s in started if "-m venv" in s or "-m pip" in s], "no process is a venv or a pip, whatever program started it"
    assert Path(run._out_dir(), "requirements.txt").read_bytes() == text.encode("utf-8")
    assert log_counts(j2env) == before, "no venv, no pip install, no sandbox command"
    assert not os.path.exists(env_dir_of(text)), "no environment folder for the file's hash"
    assert w["status"] == "done" and len(prompts) == 1 and not run.paused


@p42_posix
def test_d474_the_test_rerun_uses_the_commands_own_python(j2env, env_run):
    """AC-2: the test rerun ran and passed with the form's python, not an environment's."""
    made, real = env_run
    text = "# AC-2: standard library only\n"
    run, w = made({}, status="running", attempts=0, test="test_s.py")
    p42_builder(run, {"s.py": P42_GOOD, "test_s.py": TEST_OK, "requirements.txt": text})
    runs = len(j2env.p42_log("run"))
    run._turn_workflow_agent({"wid": "W-1"})
    test = next(x for x in run.receipts if x["check"] == "its test passes")
    assert test["pass"] is True and "not installed" not in test["evidence"], test
    assert w["status"] == "done"
    envs = os.path.join(os.path.realpath(os.environ["J2_DATA_DIR"]), "envs")
    assert not [r for r in j2env.p42_log("run")[runs:] if r["python"].startswith(envs)], "no environment's python ran the test"


@p42_posix
def test_d474_the_real_run_is_not_held_back(j2env, env_run, monkeypatch):
    """AC-3: the real run of a built, done workflow runs in the fake sandbox with the command's own python."""
    made, real = env_run
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", j2env.p42_srt)
    run, w = made({"s.py": P42_GOOD, "requirements.txt": "# AC-3: standard library only\n"})
    assert run._real_run_next({}) and not run.paused
    assert w["status"] == "done" and not w.get("failure"), w.get("failure")
    rows = p42_receipts(run)
    assert rows, "the real run left a receipt"
    assert rows[-1]["exit"] == 0 and "env" not in rows[-1], rows[-1]
    assert (real / "out.txt").read_text() == "done"


@p42_posix
def test_d474_the_skip_leaves_one_receipt_row_and_one_event(j2env, env_run):
    """AC-4: one env_install row with FR-6's keys, one event, however often the same file is met in the run."""
    made, real = env_run
    text = "# AC-4: standard library only\n"
    run, w = made({}, status="running", attempts=0)
    p42_builder(run, {"s.py": P42_GOOD, "requirements.txt": text})
    run._turn_workflow_agent({"wid": "W-1"})
    assert run._env_install(w, run._out_dir()) == ""
    assert run._env_install(w, run._out_dir()) == ""
    rows = p42_receipts(run, "env_install")
    assert len(rows) == 1, rows
    row = rows[0]
    assert list(row) == ["type", "workflow", "requirements_sha256", "packages", "ok", "exit", "evidence", "t", "by"], list(row)
    assert {k: v for k, v in row.items() if k != "t"} == {
        "type": "env_install", "workflow": "W-1", "requirements_sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "packages": [], "ok": True, "exit": None, "evidence": SKIPPED, "by": "code"}
    assert row["t"] and len(row["t"]) == 19
    events = [e for e in run.events if e["type"] == "env_install"]
    assert [(e["agent"], e["detail"]) for e in events] == [("code", f"W-1: {SKIPPED}")], events
    from sutra_app.library.records import _p_receipt
    assert [k for k, _ in _p_receipt("receipts.jsonl", row)] == ["run_file.object"], "the skip row is open JSON for the catalogue"


@p42_posix
def test_d474_the_skip_posts_no_chat_message(j2env, env_run):
    """AC-5: no "Installed ..." line, no warning, no info line about the skip."""
    made, real = env_run
    run, w = made({}, status="running", attempts=0)
    p42_builder(run, {"s.py": P42_GOOD, "requirements.txt": "# AC-5: standard library only\n"})
    run._turn_workflow_agent({"wid": "W-1"})
    assert w["status"] == "done"
    assert not [x for x in p42_system(run) if x.startswith("Installed")], p42_system(run)
    assert not [m for m in run.chat if m.get("warning")], [m["text"] for m in run.chat if m.get("warning")]
    assert not [m for m in run.chat if "names no package" in m["text"]]


@p42_posix
@pytest.mark.parametrize("line", ["-r other.txt", "-e .", "--index-url https://example.invalid/simple"])
def test_d474_a_file_of_only_bad_lines_is_still_refused(j2env, env_run, line):
    """AC-6: a line code will not install goes back to the builder; nothing is installed and no skip row is written."""
    made, real = env_run
    run, w = made({}, status="running", attempts=0)
    prompts = p42_builder(run, {"s.py": P42_GOOD, "requirements.txt": line + "\n"})
    pips = len(j2env.p42_log("pip install"))
    run._turn_workflow_agent({"wid": "W-1"})
    assert len(prompts) >= 2 and REFUSED in prompts[1] and line in prompts[1], prompts[1:]
    assert len(j2env.p42_log("pip install")) == pips
    assert not p42_receipts(run, "env_install")


@p42_posix
def test_d474_a_package_line_with_comments_around_it_installs_as_before(j2env, env_run):
    """AC-7: comments around a package line change nothing: one environment, one pip, one row, one "Installed" line."""
    made, real = env_run
    run, w = made({}, status="running", attempts=0)
    p42_builder(run, {"s.py": P42_GOOD, "requirements.txt": "# why\npulsedep==1.2.0 # pinned\n\n"})
    before = log_counts(j2env)
    run._turn_workflow_agent({"wid": "W-1"})
    after = log_counts(j2env)
    assert after["venv"] == before["venv"] + 1 and after["pip install"] == before["pip install"] + 1
    rows = p42_receipts(run, "env_install")
    assert len(rows) == 1 and rows[0]["packages"] == ["pulsedep==1.2.0"] and rows[0]["exit"] == 0, rows
    plan = j2env.j2_runenv.plan(run._out_dir())
    assert f"Installed pulsedep==1.2.0 in {plan['dir']} for W-1." in p42_system(run), p42_system(run)


@p42_posix
def test_d474_an_environment_cached_for_such_a_file_is_not_used(j2env, tmp_path):
    """AC-9: an environment an earlier version made for a comments-only file is left on disk and not used."""
    text = "# AC-9: standard library only\n"
    folder = tmp_path / "built"
    folder.mkdir()
    (folder / "requirements.txt").write_text(text)
    (folder / "test_s.py").write_text(TEST_OK)
    env_dir = env_dir_of(text)
    python = j2env.j2_runenv.env_python(env_dir)
    os.makedirs(os.path.dirname(python))
    os.makedirs(os.path.join(env_dir, "site"))
    shutil.copy(os.environ["J2_RUN_PYTHON"], python)
    Path(env_dir, j2env.j2_runenv.RECORD).write_text(json.dumps(
        {"requirements_sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "python_version": "3.12", "installed": {}}))
    runs = len(j2env.p42_log("run"))
    res = j2env.sandbox_rerun(str(folder), ["python3", "{target}"], "test_s.py", 60)
    assert res["pass"] is True, res
    assert not [r for r in j2env.p42_log("run")[runs:] if r["python"] == python], "the cached environment's python was not used"
    assert os.path.isfile(python) and os.path.isfile(os.path.join(env_dir, j2env.j2_runenv.RECORD)), "and it is not deleted"
