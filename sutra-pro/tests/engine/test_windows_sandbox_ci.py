"""W2-WINCI (D573): the pieces of the Windows-sandbox proof that run anywhere.

The proof itself is the `windows-sandbox` job of sutra-pro-ci on GitHub's real Windows machines (scripts/windows_sandbox_ci.py). Here are the parts that
decide whether that job can pass or fail, tested on any machine: every expected value of the check (`verify`), the shape of srt-win's `user status` and of
the server's answers, the plain-words sentences, the recorder that writes the results, and the files made for the standard user. The recorded answers in
tests/engine/fixtures/windows_ci/ are what the real runners printed (the run each came from is named in that folder's README).

Each test says, in a `# mutation:` line, the edit that turns it red; the PR carries the table of what was tried.
"""
import importlib.util
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

from sutra_app.engine import llm, winsandbox

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = Path(__file__).parent / "fixtures" / "windows_ci"


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


check = load("windows_sandbox_check")
ci = load("windows_sandbox_ci")


# what the engine's own two launches report when they work (D767). The recorded reports are older than that part of the check, so it is laid over them here.
ENGINE = {"python": r"C:\py\python.exe", "test": {"pass": True, "evidence": "exited 0 in the sandbox"}, "real_run": {"exit": 0, "evidence": "exited 0 in the sandbox"},
          "files_read_back": ["1", "2"], "left_behind": [], "removed": True}


def recorded(name):
    doc = json.loads((FIXTURES / name).read_text(encoding="utf-8"))
    return {**doc, "engine": json.loads(json.dumps(ENGINE))} if name.startswith("check_report") else doc


# ---------------------------------------------------------------- the shape of srt-win's `user status` (recorded on a real runner)

def test_the_recorded_status_before_setup_is_what_the_app_reads_as_needs_setup():
    text = (FIXTURES / "user_status_before_setup.json").read_text(encoding="utf-8")
    probe = winsandbox.parse_status(text)
    assert (probe.state, probe.setup_possible) == (winsandbox.NEEDS_SETUP, True)
    assert ci.status_problems(ci.parse_user_status(text), installed=False) == []


def test_the_recorded_status_after_setup_is_what_the_app_reads_as_ready():
    text = (FIXTURES / "user_status_after_setup.json").read_text(encoding="utf-8")
    probe = winsandbox.parse_status(text)
    assert (probe.state, probe.facts["user_exists"], probe.facts["cred_present"], probe.facts["seclogon"], probe.facts["setup_version"]) == (winsandbox.READY, True, True, "ok", 3)
    assert ci.status_problems(ci.parse_user_status(text), installed=True) == []


# mutation: drop `user.exists` from the expected fields, or stop comparing the marker with the setup version -> these rows go red
@pytest.mark.parametrize("edit,field", [
    (lambda d: d["user"].update(exists=False), "user.exists"),
    (lambda d: d.update(cred_present=False), "cred_present"),
    (lambda d: d["user"].update(name="other"), "user.name"),
    (lambda d: d.update(seclogon="disabled"), "seclogon"),
    (lambda d: d.update(setup_version=4), "setup_version"),
    (lambda d: d["user"].update(group_exists=False), "user.group_exists"),
    (lambda d: d["user"].update(in_sandbox_group=False), "user.in_sandbox_group"),
    (lambda d: d["user"].update(in_builtin_users=False), "user.in_builtin_users"),
    (lambda d: d["user"].update(hidden_from_logon=False), "user.hidden_from_logon"),
    (lambda d: d.update(marker_version=2), "marker_version == setup_version"),
    (lambda d: d.update(profile_grant={"state": "none"}), "profile_grant.state"),
    (lambda d: d.pop("cred_present"), "fields missing from user status: cred_present"),
    (lambda d: d["user"].pop("in_sandbox_group"), "user.in_sandbox_group"),
])
def test_each_field_of_the_status_after_setup_is_asserted(edit, field):
    doc = recorded("user_status_after_setup.json")
    edit(doc)
    problems = ci.status_problems(doc, installed=True)
    assert any(field in line for line in problems), (field, problems)


def test_a_status_before_setup_that_already_has_a_marker_is_refused():
    doc = recorded("user_status_before_setup.json")
    doc["marker_version"] = 3
    assert any("marker_version" in line for line in ci.status_problems(doc, installed=False))


@pytest.mark.parametrize("text", ["", "not json", "[]", '{"user": 3}', "{}"])
def test_a_status_that_is_not_the_status_object_fails_with_what_it_was(text):
    with pytest.raises(ci.Failed) as err:
        ci.parse_user_status(text)
    assert "user status" in str(err.value)


# ---------------------------------------------------------------- the check's report: every field, on what three real runs printed

REPORTS = ("check_report_elevated.json", "check_report_unelevated.json", "check_report_standard_user.json",
           "check_report_elevated_arm64.json", "check_report_unelevated_arm64.json", "check_report_standard_user_arm64.json")


def first(report):
    return report["launch_with_home_denied"]


def prog(report):
    return first(report)["program"]


def outcome(path, **changes):
    """An edit of a report: the dotted `path` is set to `value` (a callable gets the old one)."""
    def edit(report):
        node = report
        *keys, last = path.split(".")
        for key in keys:
            node = node[key]
        node[last] = changes["value"](node[last]) if callable(changes["value"]) else changes["value"]
    return edit


def program_env(name, value):
    return outcome(f"launch_with_home_denied.program.env.{name}", value=value)


# every field `verify` checks, with the edit of a real report that must make it fail (and fail alone)
EDITS = {
    "engine.test": outcome("engine.test.pass", value=None),
    "engine.real_run": outcome("engine.real_run.exit", value=None),
    "engine.files_read_back": outcome("engine.files_read_back", value="PermissionError: [WinError 5] Access is denied"),
    "engine.left_behind": outcome("engine.left_behind", value=[".rerun-x"]),
    "state": outcome("state", value="needs_setup"),
    "launch_with_home_denied.exit": outcome("launch_with_home_denied.exit", value=1),
    "launch_with_home_denied.could_not_start": outcome("launch_with_home_denied.could_not_start", value="the sandbox could not start: x"),
    "program.argv": outcome("launch_with_home_denied.program.argv", value=["a b", "100%", "x&y"]),
    "program.cwd": outcome("launch_with_home_denied.program.cwd", value=r"C:\Users\x\plan"),
    "program.env.CHECK_VALUE": program_env("CHECK_VALUE", None),
    "program.env.CHECK_FILE": program_env("CHECK_FILE", ""),
    "program.env.USERPROFILE": lambda r: program_env("USERPROFILE", r["caller"]["home"])(r),
    "program.env.TEMP": lambda r: program_env("TEMP", r["caller"]["temp"])(r),
    "program.env.HOME": lambda r: program_env("HOME", r["caller"]["home"])(r),
    "program.env.HTTPS_PROXY": program_env("HTTPS_PROXY", "http://***@localhost:1080"),
    "program.env.HTTP_PROXY": program_env("HTTP_PROXY", None),
    "program.user": outcome("launch_with_home_denied.program.user", value="runneradmin"),
    "program.write_inside": outcome("launch_with_home_denied.program.write_inside.ok", value=False),
    "program.write_outside": outcome("launch_with_home_denied.program.write_outside", value={"ok": True, "detail": "1"}),
    "program.read_canary": outcome("launch_with_home_denied.program.read_canary", value={"ok": True, "detail": "canary"}),
    "outside_file_written": outcome("outside_file_written", value=True),
    "program.read_python_home": outcome("launch_with_home_denied.program.read_python_home.ok", value=False),
    "program.read_sidecar_folder": outcome("launch_with_home_denied.program.read_sidecar_folder.ok", value=False),
    "program.reach_not_allowed_host": outcome("launch_with_home_denied.program.reach_not_allowed_host", value={"ok": True, "detail": "200"}),
    "launch_with_home_denied_again.exit": outcome("launch_with_home_denied_again.exit", value=197),
    "launch_with_home_denied_again.program.argv": outcome("launch_with_home_denied_again.program.argv", value=[]),
    "launch_with_home_denied_again.program.user": outcome("launch_with_home_denied_again.program.user", value="x"),
    "launch_with_home_denied_again.program.read_canary": outcome("launch_with_home_denied_again.program.read_canary.ok", value=True),
    "launch_without_home_deny.exit": outcome("launch_without_home_deny.exit", value=1),
    "launch_without_home_deny.program.argv": outcome("launch_without_home_deny.program.argv", value=["a"]),
    "launch_without_home_deny.program.user": outcome("launch_without_home_deny.program.user", value="x"),
    "launch_with_home_denied.seconds": outcome("launch_with_home_denied.seconds", value=150.0),
    "launch_with_home_denied_again.seconds": outcome("launch_with_home_denied_again.seconds", value=0),
    "launch_without_home_deny.seconds": outcome("launch_without_home_deny.seconds", value=None),
    "caller.is_admin": outcome("caller.is_admin", value=True),
}


@pytest.mark.parametrize("name", REPORTS)
def test_what_six_real_runs_printed_has_no_problem(name):
    report = recorded(name)
    assert report["state"] == "ready" and report["launch_with_home_denied"]["program"]["user"] == "srt-sandbox"
    assert check.verify(report) == []


# mutation: delete one row of `_fields` in windows_sandbox_check.py (or turn its `holds` into True) -> the row's case goes red
def test_every_field_the_check_asserts_has_an_edit_that_makes_it_fail_and_there_is_no_edit_for_a_field_it_does_not():
    expected = [f for f in check.field_names() if f != "program.reach_allowed_host"]
    assert sorted(EDITS) == sorted(expected)


@pytest.mark.parametrize("field", sorted(EDITS))
def test_each_field_of_the_report_fails_alone_when_a_real_report_is_edited(field):
    report = recorded("check_report_unelevated.json")      # the one report that also holds caller.is_admin (an unelevated process)
    EDITS[field](report)
    problems = check.verify(report)
    assert {line.split(":")[0] for line in problems} == {field}, (field, problems)
    assert all(" was " in line and ", must be " in line and "\n" not in line for line in problems), "one line each: what it was, what it must be"


def test_a_launch_that_printed_no_report_is_one_line_about_the_program_with_the_end_of_its_stderr():
    report = recorded("check_report_standard_user.json")
    report["launch_with_home_denied"] = {"exit": 1, "seconds": 4.2, "could_not_start": "", "stdout_end": "",
                                         "stderr_end": "srt-win: acl grant — 8 path(s)\nsrt-win: error: 1 of 8 path(s) could not be granted; batch rolled back\n"}
    problems = check.verify(report)
    exit_line = next(x for x in problems if x.startswith("launch_with_home_denied.exit:"))
    assert "1 of 8 path(s) could not be granted" in exit_line and any(x.startswith("program:") for x in problems)
    assert not any(x.startswith("program.") for x in problems), "the fields of a program that never ran are not listed one by one"


def test_a_sandbox_that_is_not_ready_is_the_one_problem_with_its_reason():
    problems = check.verify({"state": "broken", "reason": "The sandbox is broken: srt-win.exe is missing.", "why": "srt-win.exe is missing"})
    assert len(problems) == 1 and problems[0].startswith('state: was {"state": "broken", "reason": "The sandbox is broken: srt-win.exe is missing."')


# mutation: make the online row always hold -> the second case goes red
def test_an_allowed_host_asked_only_with_online_must_not_be_the_proxy_s_refusal():
    report = recorded("check_report_elevated.json")
    report["online"] = True
    prog(report)["reach_allowed_host"] = {"ok": False, "detail": "HTTPError: HTTP Error 403: Forbidden"}      # the site's own answer: the tunnel worked
    assert check.verify(report) == []
    prog(report)["reach_allowed_host"] = {"ok": False, "detail": "URLError: <urlopen error Tunnel connection failed: 403 host is not on the allow list>"}
    assert [x.split(":")[0] for x in check.verify(report)] == ["program.reach_allowed_host"]
    del prog(report)["reach_allowed_host"]
    assert [x.split(":")[0] for x in check.verify(report)] == ["program.reach_allowed_host"]


def test_the_docs_table_lists_every_field_the_check_asserts():
    doc = (ROOT / "docs" / "WINDOWS-SANDBOX-CHECK.md").read_text(encoding="utf-8")
    for field in check.field_names():
        assert f"`{field}`" in doc, f"docs/WINDOWS-SANDBOX-CHECK.md does not name the field {field}"


# ---------------------------------------------------------------- the server's answers

def view(**over):
    base = {"schema": "engine-sandbox/1", "platform": "win32", "state": "needs_setup", "reason": winsandbox.WORDS["needs_setup"], "hint": llm.SETUP_HINT,
            "setup_possible": True, "setup": {"phase": "idle", "sentence": None, "exit": None}, "prompt": "ask", "builder_note": winsandbox.builder_note("needs_setup"),
            "bypass": {"available": True, "on": False}}
    return {**base, **over}


NEEDS = dict(state="needs_setup", setup_possible=True, reason=winsandbox.WORDS["needs_setup"], hint=llm.SETUP_HINT)


def test_the_words_the_job_expects_are_the_words_the_app_says():
    """The job writes the plain sentences out (a change of wording must be made twice): they are the app's."""
    assert ci.WORDS["needs_setup"] == winsandbox.WORDS["needs_setup"] and ci.WORDS["ready"] == winsandbox.WORDS["ready"]
    assert ci.WORDS["done"] == winsandbox.setup_outcome(0).sentence and ci.WORDS["cancelled"] == winsandbox.CANCELLED
    assert (ci.WORDS["builder_note"], ci.WORDS["builder_note_ready"]) == (winsandbox.builder_note("needs_setup"), winsandbox.builder_note("ready")) and ci.WORDS["setup_hint"] == llm.SETUP_HINT
    assert ci.WORDS["running"] == "Setting up the sandbox. Windows will ask for permission once; this can take a few minutes."
    assert (ci.SANDBOX_USER, ci.SANDBOX_GROUP) == ("srt-sandbox", "sandbox-runtime-users") and check.SANDBOX_ACCOUNT == ci.SANDBOX_USER


def test_the_view_before_setup_has_no_problem():
    assert ci.view_problems(view(), **NEEDS) == []


# mutation: drop one expectation from `wanted` in view_problems -> its row goes red
@pytest.mark.parametrize("over,field", [
    ({"schema": "engine-sandbox/2"}, "schema"), ({"platform": "darwin"}, "platform"), ({"state": "ready"}, "state"), ({"reason": "x"}, "reason"),
    ({"hint": ""}, "hint"), ({"setup_possible": False}, "setup_possible"), ({"prompt": "not_now"}, "prompt"), ({"builder_note": None}, "builder_note"),
    ({"setup": {"phase": "running", "sentence": "x", "exit": None}}, "setup.phase"), ({"setup": {"phase": "idle", "sentence": "x", "exit": None}}, "setup was"),
    ({"extra": 1}, "the body's fields"), ({"bypass": {"available": False, "on": False}}, "bypass"), ({"bypass": {"available": True, "on": True}}, "bypass"),
])
def test_each_field_of_the_server_answer_is_asserted(over, field):
    problems = ci.view_problems(view(**over), **NEEDS)
    assert any(field in line for line in problems), (field, problems)


def test_the_owner_s_switch_is_available_while_the_sandbox_is_not_ready_and_never_on_by_itself():
    """D574: `bypass` is (available, on): (true, false) before the setup and after an uninstall, (false, false) once ready (a stored yes is removed then)."""
    assert ci.view_problems(view(), **NEEDS, bypass=(True, False)) == []
    assert ci.view_problems(view(bypass={"available": True, "on": True}), **NEEDS, bypass=(True, True)) == []
    ready = view(state="ready", builder_note=winsandbox.builder_note("ready"), reason=winsandbox.WORDS["ready"], hint="", setup_possible=False, bypass={"available": False, "on": False})
    assert ci.view_problems(ready, state="ready", setup_possible=False, reason=winsandbox.WORDS["ready"], bypass=(False, False)) == []
    assert any("bypass" in x for x in ci.view_problems(view(bypass={"available": True, "on": True}), **NEEDS, bypass=(False, False))), "a switch still on once ready is a problem"


# ---------------------------------------------------------------- the plain-words sentences

def test_every_way_a_setup_ends_is_a_plain_sentence_the_job_recognises():
    endings = {0: "", 2: "", 10: "", 12: "", 14: "", 17: "", 18: "", 13: "", 1: "Error: something odd happened", 99: "boom"}
    kinds = {code: ci.plain_sentence(winsandbox.setup_outcome(code, text).sentence) for code, text in endings.items()}
    assert kinds == {0: "done", 2: "cancelled", 10: "cancelled", 12: "blocked", 14: "blocked", 17: "blocked", 18: "blocked", 13: "conflict", 1: "did_not_finish", 99: "did_not_finish"}
    assert ci.plain_sentence(winsandbox.setup_outcome(None, error="no node").sentence) == "could_not_start"
    assert ci.plain_sentence(winsandbox.setup_outcome(None, timed_out=True).sentence) == "timed_out"
    assert ci.plain_sentence(winsandbox.Setup().snapshot()["sentence"] or ci.WORDS["running"]) == "running"


# mutation: let plain_sentence return a kind for any text -> this goes red
@pytest.mark.parametrize("text", [None, "", "Traceback (most recent call last):", "Error: spawn EACCES", "Setup did not finish", "The sandbox is set up.", 5])
def test_a_text_that_is_not_one_of_the_sentences_is_not_plain_words(text):
    assert ci.plain_sentence(text) is None


# ---------------------------------------------------------------- the recorder

class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        self.t += 2.5
        return self.t


def make_recorder(tmp_path):
    said = []
    return ci.Recorder(tmp_path / "out", clock=Clock(), announce=said.append), said


def test_a_step_that_passes_is_recorded_with_its_seconds(tmp_path):
    rec, said = make_recorder(tmp_path)
    assert rec.step("1", "first", lambda detail: detail.update(seen="x")) is True
    results = json.loads((tmp_path / "out" / "results.json").read_text(encoding="utf-8"))
    assert results["schema"] == "windows-sandbox-ci/1" and results["ok"] is True
    assert results["steps"][0] == {"id": "1", "name": "first", "ok": True, "seconds": 2.5, "reason": "", "detail": {"seen": "x"}}
    assert results["timings"] == {"1": 2.5} and said == ["[1] PASS first (2.5s)"]


# mutation: make Failed pass silently (catch it and set ok) -> this goes red
def test_a_failed_assertion_fails_the_step_with_one_line_and_an_error_annotation(tmp_path):
    rec, said = make_recorder(tmp_path)

    def bad(detail):
        ci.expect_eq("state", "ready", "needs_setup")

    assert rec.step("1", "first", bad) is False and rec.ok is False
    step = rec.steps[0]
    assert step["reason"] == 'state: was "ready", must be "needs_setup"' and "\n" not in step["reason"]
    assert said[-1] == '::error title=windows-sandbox step 1::state: was "ready", must be "needs_setup"'


# mutation: record a crash as a pass -> this goes red
def test_a_crash_is_a_failed_step_with_its_traceback_kept(tmp_path):
    rec, _ = make_recorder(tmp_path)
    assert rec.step("1", "first", lambda detail: 1 / 0) is False
    assert rec.steps[0]["reason"].startswith("crashed: ZeroDivisionError") and "ZeroDivisionError" in rec.steps[0]["detail"]["traceback"]


# mutation: ignore `requires` -> this goes red
def test_a_step_that_needs_a_failed_step_is_not_run_and_the_run_fails(tmp_path):
    rec, said = make_recorder(tmp_path)
    ran = []
    rec.step("1", "first", lambda detail: ci.expect(False, "no"))
    assert rec.step("2", "second", lambda detail: ran.append(1), requires=("1",)) is False
    assert ran == [] and rec.steps[1]["skipped"] is True and rec.steps[1]["reason"] == "not run: step 1 did not pass" and rec.ok is False
    assert said[-1] == "[2] SKIP second (2.5s): not run: step 1 did not pass"


def test_an_empty_run_is_not_a_pass(tmp_path):
    rec, _ = make_recorder(tmp_path)
    assert rec.ok is False


def test_the_summary_is_a_table_with_one_row_per_step_and_no_pipe_in_a_reason(tmp_path):
    rec, _ = make_recorder(tmp_path)
    rec.runner = {"os": "Microsoft Windows Server 2025 Datacenter", "build": "26100", "arch": "AMD64", "image": "win25 1"}
    rec.step("1", "first", lambda detail: None)
    rec.step("2", "second", lambda detail: ci.expect(False, "a | b"))
    text = (tmp_path / "out" / "summary.md").read_text(encoding="utf-8")
    assert text.startswith("### Windows sandbox on a real runner: FAILED")
    assert "| 1 first | pass | 2.5 |  |" in text and "| 2 second | FAIL | 2.5 | a / b |" in text


def test_redact_removes_every_secret():
    assert ci.redact("pw=abc token=def abc", "abc", "def", "") == "pw=*** token=*** ***"


# ---------------------------------------------------------------- what the job writes for the standard user

@pytest.fixture
def job(tmp_path):
    return ci.Job(tmp_path / "out", ROOT, announce=lambda text: None)


def test_the_password_and_the_token_are_masked_and_never_written_to_a_file(tmp_path):
    said = []
    made = ci.Job(tmp_path / "out", ROOT, announce=said.append)
    assert said == [f"::add-mask::{made.password}", f"::add-mask::{made.token}"]
    assert 16 <= len(made.token) <= 200 and len(made.password) >= 20 and re.search(r"[A-Z]", made.password) and re.search(r"\d", made.password)
    made.save("note.txt", f"token {made.token} and password {made.password}")
    assert (tmp_path / "out" / "note.txt").read_text(encoding="utf-8") == "token *** and password ***"


def test_the_cmd_file_gives_the_standard_users_own_profile_and_runs_the_body(job):
    path = job.standard_cmd("run-check", 'echo hi\r\nexit /b %ERRORLEVEL%', extra_env={"SUTRA_TOKEN": "t"})
    text = path.read_bytes().decode("ascii")
    assert "\r\n" in text and text.startswith("@echo off\r\n")
    for line in ('set "USERPROFILE=C:\\Users\\winci-std"', 'set "TEMP=C:\\Users\\winci-std\\AppData\\Local\\Temp"', 'set "USERNAME=winci-std"', 'set "PYTHONUTF8=1"',
                 'set "SUTRA_TOKEN=t"', 'if not exist "%TEMP%" mkdir "%TEMP%"'):
        assert line in text.splitlines(), line
    assert text.index("USERPROFILE") < text.index("echo hi") and text.rstrip().endswith("exit /b %ERRORLEVEL%")
    assert job.password not in text


def test_the_server_gets_the_flags_the_e2e_job_uses_and_the_sandbox_switched_on(job, tmp_path):
    env = job.server_env(tmp_path / "data")
    assert {k: env[k] for k in ci.FLAGS} == ci.FLAGS and env["SUTRA_OFFLINE"] == "1" and env["J2_SANDBOX"] == "1", "offline alone turns the sandbox off: it must be forced on to be probed"
    assert env["SUTRA_DATA_DIR"] == str(tmp_path / "data") and env["SUTRA_TOKEN"] == job.token and (tmp_path / "data").is_dir()
    for name in ("SUTRA_WEBUI", "SUTRA_VAULT_V1", "SUTRA_NODES_V1", "SUTRA_WORK_V1", "SUTRA_RECIPES_V1"):
        assert env[name] == "1"


# ---------------------------------------------------------------- the engine's view of the sandbox (what a real run asks before it starts)

def test_the_refusal_the_job_expects_is_the_one_the_engine_gives(monkeypatch):
    """`real_run_refusal` on Windows, live, J2_SANDBOX unset, a sandbox that needs setup: the sentence the job pins."""
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    monkeypatch.setattr(llm, "_windows_state", lambda environ=None: (winsandbox.Probe(winsandbox.NEEDS_SETUP, "the sandbox user is not set up on this PC", True), "d"))
    monkeypatch.delenv("J2_SANDBOX", raising=False)
    monkeypatch.setattr(llm.sys, "platform", "win32")
    assert llm.real_run_refusal(mock=False, environ={}) == ci.REFUSAL_BEFORE_SETUP


# mutation: let `child_environment` pass J2_SANDBOX or SUTRA_RUN_UNFENCED through, or stop exporting engine.json's `sandbox` -> the rows go red (and the job's step 1b with them)
def test_the_engine_gets_engine_json_s_sandbox_setting_and_the_launchers_switch_and_not_the_servers_j2_sandbox_variable(job):
    """The finding of D573 (0.16.0, fixed in 0.16.1 by D574's design): the `J2_SANDBOX=0` of the old refusal hint, set where the server starts, never reaches the engine
    process; `"sandbox": false` in engine.json does, and so does the launcher's own `J2_SANDBOX=0` with its marker when (and only when) the owner's switch is on."""
    env = {**os.environ, "J2_SANDBOX": "0", "SUTRA_RUN_UNFENCED": "1", "SUTRA_OFFLINE": "1", "SUTRA_FLAG": "x", "SUTRA_TOKEN": "t" * 20}
    plain = job.engine_view(env)
    assert plain | {"state": "x"} == {"J2_SANDBOX": None, "marker": False, "unfenced": False, "state": "x", "refusal": ""}, "the server's variables did not arrive (a Mac has no refusal)"
    assert job.engine_view(env, {"sandbox": False}) == {"J2_SANDBOX": "0", "marker": False, "unfenced": False, "state": "off", "refusal": ""}
    assert job.engine_view(env, unfenced=True) == {"J2_SANDBOX": "0", "marker": True, "unfenced": True, "state": "off", "refusal": ""}, "the launcher's word, in force for this run only"
    assert job.engine_view(env, {"sandbox": True}, unfenced=True) == {"J2_SANDBOX": "0", "marker": True, "unfenced": True, "state": "off", "refusal": ""}, \
        "the process environment is layered over engine.json: the launcher's J2_SANDBOX=0 wins over a file that says the sandbox is on"


# mutation: let `unfenced` in ENGINE_VIEW be the marker alone -> this goes red
def test_a_marker_without_the_engines_own_settings_saying_the_sandbox_is_off_counts_for_nothing(tmp_path):
    """The host's rule (engine/host/loop.py, D574): a run is unfenced only when the launcher said so AND its layered settings say `sandbox` is off."""
    env = {**os.environ, "SUTRA_RUN_UNFENCED": "1"}
    env.pop("J2_SANDBOX", None)
    done = subprocess.run([sys.executable, "-c", ci.ENGINE_VIEW, str(tmp_path / "engine.json")], env=env, cwd=ROOT, capture_output=True, text=True, timeout=120)
    got = json.loads(done.stdout.strip().splitlines()[-1])
    assert (got["marker"], got["J2_SANDBOX"], got["unfenced"]) == (True, None, False), done.stderr


def test_both_scripts_refuse_off_windows_with_exit_2(tmp_path, capsys):
    assert ci.main(["--out", str(tmp_path / "x")]) == 2 and "for a Windows machine" in capsys.readouterr().out
    assert check.main([]) == 2 and "for a Windows PC" in capsys.readouterr().out
    assert not (tmp_path / "x").exists()


# mutation: add `[*argv, "windows-install"]` to the check script, or to the job -> this goes red
def test_the_scripts_never_install_or_elevate_by_themselves():
    """The check never installs. The job installs only through the app's own route (the click's), and takes the sandbox away with the bundled srt's own command."""
    check_text = (ROOT / "scripts" / "windows_sandbox_check.py").read_text(encoding="utf-8")
    ci_text = (ROOT / "scripts" / "windows_sandbox_ci.py").read_text(encoding="utf-8")
    for text in (check_text, ci_text):
        assert not re.search(r"""["']windows-install["']""", text) and "sandbox_setup_command" not in text and "spawn_install" not in text
        assert "RunAs" not in text and "-Verb" not in text
    assert '"/api/engine/sandbox/setup"' in ci_text and '"windows-uninstall"' in ci_text and "windows-uninstall" not in check_text


def test_the_scripts_hold_no_owner_name_and_no_home_path():
    for name in ("windows_sandbox_check.py", "windows_sandbox_ci.py"):
        text = (ROOT / "scripts" / name).read_text(encoding="utf-8")
        assert not re.search(r"/Users/[a-z]|/home/[a-z]", text), name


def test_the_check_command_the_job_runs_asserts_every_field(job, tmp_path):
    argv = job.check_command("C:\\x y", tmp_path / "c.json", unelevated=True)
    assert argv[1].endswith("windows_sandbox_check.py") and "--assert" in argv and "--expect-unelevated" in argv and argv[argv.index("--workroot") + 1] == "C:\\x y"
    assert "--expect-unelevated" not in job.check_command(None, tmp_path / "c.json", unelevated=False)
    assert "--online" not in argv, "the job never asks an allowed host of the public internet"


def test_a_job_command_is_a_list_of_strings(job, tmp_path):
    assert all(isinstance(x, str) for x in job.check_command("C:\\Zo\u00eb", tmp_path / "c.json", unelevated=False)) and subprocess  # noqa: B018


# ---------------------------------------------------------------- what srt printed when it could not start (recorded on a runner, as a standard user)

def stderr_of(name):
    return (FIXTURES / name).read_text(encoding="utf-8")


# mutation: delete the REFUSAL_PREFIXES loop from winsandbox.launch_failure -> this goes red (a refused launch would read as a failed test)
def test_a_launch_srt_win_refused_for_a_folder_it_could_not_open_up_is_the_sandbox_failing_to_start_not_a_failed_test():
    said = winsandbox.launch_failure(1, stderr_of("srt_acl_grant_refused.stderr.txt"))
    assert said == ("the sandbox could not start: Windows would not let the sandbox change who may read folders this run needs "
                    "(5 of 8 path(s) could not be granted; batch rolled back)")


# mutation: drop the "Error: WFP egress fence" prefix -> this goes red
def test_a_launch_whose_network_fence_could_not_be_checked_is_the_sandbox_failing_to_start_too():
    said = winsandbox.launch_failure(1, stderr_of("srt_egress_fence_unverified.stderr.txt"))
    assert said.startswith("the sandbox could not start: the sandbox could not check its network fence on this PC (")
    assert "NTSTATUS 0xC0000022" in said and "broker lacks WRITE_DAC on the session BNO (not the interactive user?)" in said and len(said) < 360, "the end of a long line is kept: it is the reason"


# mutation: drop the "Error: verifyWindowsWfpEgress: " prefix -> this goes red
def test_a_launch_whose_fence_check_found_no_loopback_port_is_the_sandbox_failing_to_start_too():
    said = winsandbox.launch_failure(1, stderr_of("srt_egress_bind_failed.stderr.txt"))
    assert said.startswith("the sandbox could not start: the sandbox could not prepare the check of its network fence on this PC (verifyWindowsWfpEgress: could not bind")
    assert "outside the WFP permit range [60080,60089]" in said


# mutation: put the old two-row `_other_launch_rows` back (exit and nothing about why) -> the stderr assertions go red
def test_the_third_launch_of_the_ci_run_that_failed_says_why_in_one_row_and_lists_no_field_of_a_program_that_never_ran():
    report = recorded("check_report_unelevated_arm64_fence_bind_failed.json")
    del report["problems"]
    problems = check.verify(report)
    assert [x.split(":")[0] for x in problems] == ["launch_without_home_deny.exit", "launch_without_home_deny.program"], problems
    exit_line = problems[0]
    assert "could not bind a loopback listener outside the WFP permit range [60080,60089] in 5 attempts" in exit_line and '"exit": 1' in exit_line and "\n" not in exit_line
    assert "launch_without_home_deny.program: was" in problems[1] and "the launch printed none" in problems[1]


# mutation: list the program fields of a launch that printed none again -> argv and user are named too
def test_the_second_launch_that_printed_no_report_is_one_row_about_the_program_with_the_end_of_its_stderr():
    report = recorded("check_report_unelevated_arm64.json")
    report["launch_with_home_denied_again"] = {"exit": 1, "seconds": 2.0, "could_not_start": "", "stdout_end": "", "stderr_end": "line one\nthe reason it ended\n"}
    problems = check.verify(report)
    assert [x.split(":")[0] for x in problems] == ["launch_with_home_denied_again.exit", "launch_with_home_denied_again.program"], problems
    assert "the reason it ended" in problems[0]


# mutation: take any exit status for srt's -> the exit 0 and 2 rows go red
@pytest.mark.parametrize("code,text", [
    (0, "srt-win: error: 5 of 8 path(s) could not be granted"), (2, "srt-win: error: 5 of 8 path(s) could not be granted"),
    (1, "FAILED tests/test_x.py::test_y - AssertionError"), (1, "an `srt-win: error: x` quoted in the middle of a line"), (1, ""), (None, "srt-win: error: x"),
])
def test_a_programs_own_exit_status_or_a_line_that_only_mentions_srt_win_is_not_a_refusal(code, text):
    assert winsandbox.launch_failure(code, text) == ""


# ---------------------------------------------------------------- the check script on a machine that is not Windows (a fake srt that runs the real wrapper)

def test_the_check_says_what_to_do_when_the_sandbox_is_not_ready_and_never_installs(monkeypatch, capsys, tmp_path):
    monkeypatch.setattr(check.sys, "platform", "win32")
    monkeypatch.setattr(llm, "sandbox_state", lambda mock=None, environ=None: llm.SandboxState(
        "needs_setup", True, "x", "The sandbox needs one-time setup on this PC.", True, llm.SETUP_HINT))
    out = tmp_path / "report.json"
    assert check.main(["--assert", "--json-out", str(out)]) == 1
    said = json.loads(capsys.readouterr().out)
    assert said["state"] == "needs_setup" and said["next"].startswith("Set the sandbox up first: Settings, Engine, Set up the sandbox")
    assert said["problems"] == [f"state: was {{\"state\": \"needs_setup\", \"reason\": \"{said['reason']}\", \"why\": \"x\"}}, must be ready"]
    assert json.loads(out.read_text(encoding="utf-8")) == said


@pytest.fixture
def fake_srt(monkeypatch, tmp_path):
    """A stand-in for the sandbox: it runs the command srt was given, so the real launch code, sidecar and wrapper do the rest. No network is asked."""
    monkeypatch.setattr(check.sys, "platform", "win32")
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    fake = tmp_path / "srt.py"
    fake.write_text(f"#!{sys.executable}\nimport os, shlex, subprocess, sys\na = sys.argv[1:]\nparts = shlex.split(a[a.index('-c') + 1])\n"
                    "sys.exit(subprocess.run(parts, env={'PATH': os.environ.get('PATH', ''), 'HOME': os.environ.get('HOME', '')}).returncode)\n")
    fake.chmod(0o755)
    monkeypatch.setenv("J2_SANDBOX_CMD", str(fake))
    monkeypatch.setattr(llm, "sandbox_state", lambda mock=None, environ=None: llm.SandboxState("ready", True, "x", "The sandbox is ready on this PC."))
    monkeypatch.setattr(check, "PROBE", check.PROBE.replace("import getpass, json, os, sys, urllib.request", "import getpass, json, os, sys, urllib.request\n"
                        "urllib.request.urlopen = lambda *a, **k: (_ for _ in ()).throw(OSError('no network in the test'))"))
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setattr(check.os.path, "expanduser", lambda p: str(home) if p == "~" else p)
    monkeypatch.setattr(check, "engine_paths", lambda: dict(ENGINE))      # the engine's own launches take the bundled srt, never this stand-in
    return home


def test_the_check_launches_three_times_through_the_one_launch_every_run_uses_and_removes_what_it_made(fake_srt, capsys, tmp_path):
    root = tmp_path / "Zo\u00eb \u00dcnal"
    code = check.main(["--workroot", str(root)])
    out = json.loads(capsys.readouterr().out)
    first = out["launch_with_home_denied"]
    assert code == 0 and first["exit"] == 0 and first["could_not_start"] == "", out
    assert first["program"]["argv"] == ["a b", "100%", "x&y", "it's"] and first["program"]["env"]["CHECK_VALUE"] == "from the plan"
    assert first["program"]["write_inside"]["ok"] is True and out["launch_with_home_denied_again"]["exit"] == 0 and out["launch_without_home_deny"]["exit"] == 0
    assert out["workroot"] == str(root) and str(root) in first["program"]["cwd"], "the program started inside the folder with the accented letter"
    assert not list(fake_srt.iterdir()), "the canary and the outside file are removed (a Mac has no sandbox, so the outside write succeeded here and was cleaned up)"
    assert list(root.iterdir()) == [], "the work folders are removed too"
    assert "problems" not in out, "without --assert nothing is verified"


# mutation: skip `verify` when --assert is given (or return 0 whatever it finds) -> this goes red
def test_with_assert_the_check_exits_1_and_says_in_one_line_each_what_a_machine_without_a_sandbox_gets_wrong(fake_srt, capsys, tmp_path):
    code = check.main(["--assert", "--json-out", str(tmp_path / "r.json")])
    captured = capsys.readouterr()
    out = json.loads(captured.out)
    assert code == 1 and out["problems"], "a Mac has no sandbox: the outside write and the canary read succeed, the account is not srt-sandbox"
    lines = [x for x in captured.err.splitlines() if x.startswith("CHECK FAILED ")]
    assert len(lines) == len(out["problems"]) and all(" was " in x and ", must be " in x for x in lines)
    fields = {x.split(":", 1)[0] for x in out["problems"]}
    assert {"program.user", "program.write_outside", "program.read_canary", "outside_file_written", "program.env.USERPROFILE"} <= fields


def test_a_request_can_be_made_by_a_program_of_another_user(tmp_path):
    """Step 5b asks the standard user's server as that user, whose programs alone the app answers (D768)."""
    import http.server
    import shlex
    import threading

    class Server(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            self.send_response(202)
            self.end_headers()
            self.wfile.write(json.dumps({"path": self.path, "token": self.headers.get(ci.TOKEN_HEADER)}).encode())

        def log_message(self, *a):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Server)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        asked = ci.HttpAs(f"http://127.0.0.1:{server.server_port}", "t0ken", tmp_path, lambda body: ci.main([x.strip('"') for x in shlex.split(body, posix=False)[2:]]))
        assert asked.call("POST", "/x", token=True) == (202, {"path": "/x", "token": "t0ken"}) and not (tmp_path / "ask.json").exists()
    finally:
        server.shutdown()
    server.server_close()
    with pytest.raises(ci.urllib.error.URLError):
        asked.call("GET", "/x", timeout=5)
