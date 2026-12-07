"""D571: the sandbox on Windows, proved as far as a Mac can: pure builders with the platform patched (the pattern of test_sandbox_runtime.py), golden
command lines parsed by Windows' own rules, the wrapper run for real, the probe against output shaped like srt-win's, the refusal of a real run.

Not proved here, because only a Windows PC shows it (docs/WINDOWS-SANDBOX-CHECK.md lists each): that cmd.exe /d /s /c starts the wrapper, that the
environment arrives in the sandbox account, what the profile deny costs, that the bundled Python is readable, the UAC click, a managed PC's policy.
The `user status` JSON below is built from the field names of upstream's source (user.exists, cred_present, seclogon, setup_version); it was not
captured from a PC.
"""
import json
import os
import shlex
import subprocess
import sys
from pathlib import Path

import pytest

from sutra_app.engine import llm, winsandbox, winwrap

STATUS_READY = {"user": {"exists": True, "sid": "S-1-5-21-1-2-3-1001", "group_exists": True, "in_sandbox_group": True}, "cred_present": True,
                "marker_version": 3, "setup_version": 3, "seclogon": {"state": "running"}, "persistent_grants": {"state": "none", "roots": []}}
STATUS_NO_USER = {"user": {"exists": False}, "cred_present": False, "setup_version": None, "seclogon": {"state": "running"}}
STATUS_NO_CRED = {"user": {"exists": True}, "cred_present": False, "seclogon": {"state": "running"}}
STATUS_NO_SECLOGON = {"user": {"exists": False}, "cred_present": False, "seclogon": {"state": "disabled"}}
WINDOWS_PY = r"C:\Users\Zoë Ünal\AppData\Local\Programs\Sutra Pro\python\python.exe"
WINDOWS_WRAPPER = r"C:\Users\Zoë Ünal\AppData\Local\Programs\Sutra Pro\resources\app\sutra_app\engine\winwrap.py"
WINDOWS_SIDECAR = r"C:\Users\Zoë Ünal\.sutra-pro\runs\j2-1\.sandbox-ab12cd.json"


@pytest.fixture(autouse=True)
def fresh_probe():
    winsandbox.reset_cache()
    yield
    winsandbox.reset_cache()


def done(code=0, out="", err=""):
    return subprocess.CompletedProcess([], code, stdout=out, stderr=err)


class FakeSrtWin:
    """Stands in for `subprocess.run` on srt-win.exe: records every argv, answers from a script of (exit, stdout, stderr) or raises."""

    def __init__(self, *answers):
        self.answers, self.calls = list(answers), []

    def __call__(self, argv, **kw):
        self.calls.append(list(argv))
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, BaseException):
            raise answer
        return done(*answer)


@pytest.fixture
def exe(tmp_path):
    p = tmp_path / "srt-win.exe"
    p.write_bytes(b"MZ")
    return p


def msvcrt_argv(line):
    """CommandLineToArgvW's rules for a program's arguments: what python.exe's C runtime makes of a command line."""
    out, cur, i, n, quoted, have = [], [], 0, len(line), False, False
    while i < n:
        c = line[i]
        if c == "\\":
            j = i
            while j < n and line[j] == "\\":
                j += 1
            if j < n and line[j] == '"':
                cur.append("\\" * ((j - i) // 2))
                have = True
                if (j - i) % 2:
                    cur.append('"')
                    i = j + 1
                else:
                    i = j
                continue
            cur.append("\\" * (j - i))
            have, i = True, j
            continue
        if c == '"':
            quoted, have, i = not quoted, True, i + 1
            continue
        if c in " \t" and not quoted:
            if have:
                out.append("".join(cur))
                cur, have = [], False
            i += 1
            continue
        cur.append(c)
        have, i = True, i + 1
    if have:
        out.append("".join(cur))
    return out


def cmd_s_c(tail):
    """cmd.exe /d /s /c <tail>: with /s, a tail that starts with a quote loses that quote and the last one (cmd /? rule 2)."""
    return tail[1:tail.rindex('"')] if tail.startswith('"') else tail


# ---- the command line cmd.exe reads -------------------------------------------------------------------------------------------------

def test_the_command_line_is_three_quoted_paths_and_nothing_else():
    line = winsandbox.cmd_line(WINDOWS_PY, WINDOWS_WRAPPER, WINDOWS_SIDECAR)
    assert line == ('"C:\\Users\\Zoë Ünal\\AppData\\Local\\Programs\\Sutra Pro\\python\\python.exe" -I '
                    '"C:\\Users\\Zoë Ünal\\AppData\\Local\\Programs\\Sutra Pro\\resources\\app\\sutra_app\\engine\\winwrap.py" '
                    '"C:\\Users\\Zoë Ünal\\.sutra-pro\\runs\\j2-1\\.sandbox-ab12cd.json"')
    assert "'" not in line and "env" not in line


def test_spaces_and_non_ascii_survive_cmd_s_and_the_c_runtime_and_node_s_own_quoting():
    """Golden string, then Windows' rules: cmd /s strips the outer pair, python.exe's runtime splits the rest into exactly the three paths; and
    Python's own list2cmdline (how the string reaches srt) hands it over whole."""
    line = winsandbox.cmd_line(WINDOWS_PY, WINDOWS_WRAPPER, WINDOWS_SIDECAR)
    assert msvcrt_argv(cmd_s_c(f'"{line}"')) == [WINDOWS_PY, "-I", WINDOWS_WRAPPER, WINDOWS_SIDECAR]
    srt_argv = ["node.exe", "srt.mjs", "-s", r"C:\x y\conf.json", "-c", line]
    assert msvcrt_argv(subprocess.list2cmdline(srt_argv)) == srt_argv


@pytest.mark.parametrize("char", list('%^!&|<>"'))
def test_a_path_with_a_character_cmd_reads_as_a_command_is_refused(char):
    path = f"C:\\Users\\Tom{char}Jerry\\x.py"
    said = winsandbox.cmd_refusal(["C:\\ok\\python.exe", path])
    assert said == (f"the sandbox was not started: the path {path} holds {char}, which Windows' command shell reads as a command, "
                    "not as a name; use a folder without it")


def test_a_trailing_backslash_a_control_character_and_nothing_are_refused_but_spaces_and_non_ascii_are_not():
    assert "a final \\" in winsandbox.cmd_refusal(["C:\\dir\\"])
    assert "\n" in winsandbox.cmd_refusal(["C:\\a\nb"])
    assert "nothing" in winsandbox.cmd_refusal([""])
    assert winsandbox.cmd_refusal([WINDOWS_PY, WINDOWS_WRAPPER, WINDOWS_SIDECAR, r"C:\Program Files (x86)\Sutra Pro\a.exe", r"\\server\share\x.py"]) == ""


# ---- the launch: sidecar, settings, argv ---------------------------------------------------------------------------------------------

def settings_file(tmp_path, **fs):
    conf = tmp_path / "conf.json"
    conf.write_text(json.dumps({"network": {"allowedDomains": ["api.example.com"], "deniedDomains": []},
                                "filesystem": {"denyRead": ["~"], "allowRead": [r"C:\runs\out", r"C:\work"], "allowWrite": [r"C:\work"],
                                               "denyWrite": ["/tmp/claude", "/private/tmp/claude"], **fs}}))
    return conf


def test_the_windows_launch_puts_argv_and_environment_in_a_sidecar_and_only_paths_on_the_command_line(tmp_path, monkeypatch):
    conf = settings_file(tmp_path)
    run = [r"C:\Program Files\Python\python.exe", "tool.py", "--out", r"C:\work\out dir\a.txt", "100%", "a&b"]
    extra = {"API_URL": "https://api.example.com", "KEY_FILE": r"C:\Users\Ana\secrets\key.txt", "SUTRA_DRY_RUN_BLOCKED": r"C:\runs\blocked.jsonl"}
    base = {"PATH": r"C:\Windows", "LANG": "en_US", "TZ": "UTC", "USERPROFILE": r"C:\Users\Ana", "TEMP": r"C:\Users\Ana\AppData\Local\Temp",
            "HOME": r"C:\Users\Ana", "ELECTRON_RUN_AS_NODE": "1"}
    launch = winsandbox.windows_launch(["node.exe", "srt.mjs"], str(conf), run, extra, cwd=r"C:\work", scratch=str(tmp_path), base_env=base,
                                       python=r"C:\py\python.exe", wrapper=r"C:\app\winwrap.py")
    assert launch.refused == "" and len(launch.cleanup) == 1
    sidecar = Path(launch.cleanup[0])
    assert launch.argv == ["node.exe", "srt.mjs", "-s", str(conf), "-c", f'"C:\\py\\python.exe" -I "C:\\app\\winwrap.py" "{sidecar}"']
    doc = json.loads(sidecar.read_text(encoding="utf-8"))
    assert doc == {"v": 1, "argv": run, "cwd": r"C:\work",
                   "env": {"LANG": "en_US", "TZ": "UTC", **extra}}      # the app's HOME, USERPROFILE and TEMP are not the sandbox account's: never sent
    assert launch.env == base      # what srt itself starts with, never the program's own
    for value in run + list(extra.values()):
        assert value not in launch.argv[-1] or value == r"C:\py\python.exe"      # nothing of the program is on the command line
    assert "100%" not in launch.argv[-1] and "a&b" not in launch.argv[-1]


def test_the_windows_launch_writes_the_settings_for_windows(tmp_path):
    conf = settings_file(tmp_path)
    launch = winsandbox.windows_launch(["srt"], str(conf), ["prog"], None, cwd=str(tmp_path), scratch=str(tmp_path), base_env={},
                                       python=r"C:\py\python.exe", wrapper=r"C:\app\winwrap.py")
    fs = json.loads(conf.read_text())["filesystem"]
    assert fs["denyWrite"] == []      # no /tmp/claude on Windows
    assert fs["denyRead"] == ["~"] and fs["allowWrite"] == [r"C:\work"]
    assert fs["allowRead"][:2] == [r"C:\runs\out", r"C:\work"]
    assert r"C:\app\winwrap.py" in fs["allowRead"] and launch.cleanup[0] in fs["allowRead"]
    assert sys.base_prefix in fs["allowRead"] and sys.prefix in fs["allowRead"]      # the Python that runs the wrapper can be read
    assert json.loads(conf.read_text())["network"] == {"allowedDomains": ["api.example.com"], "deniedDomains": []}


def test_a_policy_without_a_home_deny_gets_no_extra_reads_and_posix_denials_go():
    got = winsandbox.translate_policy({"filesystem": {"denyRead": [], "allowRead": ["a"], "denyWrite": ["/tmp/claude", r"C:\keep"]}}, reads=["x"])
    assert got["filesystem"] == {"denyRead": [], "allowRead": ["a"], "denyWrite": [r"C:\keep"]}
    assert winsandbox.translate_policy({"filesystem": {"denyRead": ["~"], "allowRead": ["a", "x"]}}, reads=["x", "y"])["filesystem"]["allowRead"] == ["a", "x", "y"]


def test_a_path_cmd_would_read_as_a_command_refuses_the_launch_and_writes_nothing(tmp_path):
    conf = settings_file(tmp_path)
    before = conf.read_text()
    bad = tmp_path / "a&b"
    bad.mkdir()
    launch = winsandbox.windows_launch(["srt"], str(conf), ["prog"], {"K": "v"}, cwd=str(tmp_path), scratch=str(bad), base_env={},
                                       python=r"C:\py\python.exe", wrapper=r"C:\app\winwrap.py")
    assert launch.argv == [] and launch.cleanup == [] and "a&b" in launch.refused and "holds &" in launch.refused
    assert list(bad.iterdir()) == [] and conf.read_text() == before
    refused_python = winsandbox.windows_launch(["srt"], str(conf), ["prog"], None, cwd="x", scratch=str(tmp_path), base_env={},
                                               python=r"C:\100%\python.exe", wrapper=r"C:\app\winwrap.py")
    assert "holds %" in refused_python.refused and list(tmp_path.glob(".sandbox-*")) == []


def test_the_sidecar_is_a_private_file_made_next_to_the_run(tmp_path):
    conf = settings_file(tmp_path)
    launch = winsandbox.windows_launch(["srt"], str(conf), ["prog"], {"K": "v"}, cwd=str(tmp_path), scratch=str(tmp_path), base_env={},
                                       python=r"C:\py\python.exe", wrapper=r"C:\app\winwrap.py")
    side = Path(launch.cleanup[0])
    assert side.parent == tmp_path and side.name.startswith(".sandbox-") and side.suffix == ".json"
    if os.name != "nt":
        assert side.stat().st_mode & 0o777 == 0o600


# ---- the wrapper, run for real -------------------------------------------------------------------------------------------------------

def write_sidecar(folder, argv, env, cwd=None):
    p = folder / "side.json"
    p.write_text(json.dumps({"v": 1, "argv": argv, "env": env, "cwd": cwd}))
    return p


def run_wrapper(sidecar, **env):
    return subprocess.run([sys.executable, "-I", str(winsandbox.WRAPPER), str(sidecar)], capture_output=True, text=True, timeout=60,
                          env={**os.environ, **env})


def test_the_wrapper_starts_the_program_with_exact_argv_the_sidecar_environment_and_the_sandbox_s_own(tmp_path):
    show = "import json, os, sys; print(json.dumps([sys.argv[1:], os.environ.get('PLAN_X'), os.environ.get('KEEP'), os.getcwd()]))"
    arg = ["it's", 'a "q"', "100%", "a&b", "x y", "ünï"]
    side = write_sidecar(tmp_path, [sys.executable, "-c", show, *arg], {"PLAN_X": "from the plan"}, str(tmp_path))
    done_ = run_wrapper(side, KEEP="proxy-from-srt")
    assert done_.returncode == 0, done_.stderr
    assert json.loads(done_.stdout) == [arg, "from the plan", "proxy-from-srt", os.path.realpath(tmp_path)]


def test_the_wrapper_gives_back_the_program_s_own_exit_status(tmp_path):
    side = write_sidecar(tmp_path, [sys.executable, "-c", "import sys; sys.exit(3)"], {})
    assert run_wrapper(side).returncode == 3


def test_the_wrapper_says_when_the_program_cannot_start_and_when_its_sidecar_cannot_be_read(tmp_path):
    gone = run_wrapper(write_sidecar(tmp_path, [str(tmp_path / "no-such-program")], {}))
    assert gone.returncode == winwrap.PROGRAM_NOT_FOUND == 127 and "could not start" in gone.stderr
    for text in ("{not json", json.dumps({"v": 2, "argv": ["x"], "env": {}}), json.dumps({"v": 1, "argv": [], "env": {}}),
                 json.dumps({"v": 1, "argv": ["x"], "env": {"A": 1}})):
        (tmp_path / "bad.json").write_text(text)
        bad = run_wrapper(tmp_path / "bad.json")
        assert bad.returncode == winsandbox.COULD_NOT_START_EXIT and "could not read its settings" in bad.stderr, text
    assert run_wrapper(tmp_path / "missing.json").returncode == winsandbox.COULD_NOT_START_EXIT


def test_the_wrapper_and_the_module_agree_on_the_could_not_start_status():
    assert winwrap.COULD_NOT_START == winsandbox.COULD_NOT_START_EXIT == llm.COULD_NOT_START_EXIT == 197


# ---- the probe -----------------------------------------------------------------------------------------------------------------------

def test_the_probe_reads_ready_from_a_provisioned_user_with_a_saved_password(exe):
    run = FakeSrtWin((0, json.dumps(STATUS_READY), ""))
    got = winsandbox.probe(exe, runner=run)
    assert (got.state, got.reason, got.setup_possible) == (winsandbox.READY, "the sandbox user is set up", False)
    assert run.calls == [[str(exe), "user", "status"]]


@pytest.mark.parametrize("status, reason", [(STATUS_NO_USER, "the sandbox user is not set up on this PC"),
                                            (STATUS_NO_CRED, "the sandbox user's saved password is missing")])
def test_the_probe_says_needs_setup_when_the_user_or_its_password_is_missing(exe, status, reason):
    got = winsandbox.probe(exe, runner=FakeSrtWin((0, json.dumps(status), "")))
    assert (got.state, got.reason, got.setup_possible) == (winsandbox.NEEDS_SETUP, reason, True)


def test_a_disabled_secondary_logon_service_means_setup_cannot_help(exe):
    got = winsandbox.probe(exe, runner=FakeSrtWin((0, json.dumps(STATUS_NO_SECLOGON), "")))
    assert (got.state, got.setup_possible) == (winsandbox.NEEDS_SETUP, False)
    assert got.reason == "the Secondary Logon service is disabled on this PC, and the sandbox needs it"
    broken = winsandbox.probe(exe, runner=FakeSrtWin((0, json.dumps({**STATUS_READY, "seclogon": "missing"}), "")), force=True)
    assert broken.state == winsandbox.BROKEN and "Secondary Logon service is missing" in broken.reason


def test_the_probe_is_broken_when_srt_win_is_missing_fails_hangs_or_prints_something_else(tmp_path, exe):
    assert winsandbox.probe(tmp_path / "nope.exe", runner=FakeSrtWin((0, "{}", ""))).reason == f"srt-win.exe is missing from this copy of Sutra Pro ({tmp_path / 'nope.exe'})"
    assert winsandbox.probe(None).state == winsandbox.BROKEN
    cases = {
        "exits": ((1, "", "Error: access denied\n"), "srt-win.exe user status exited 1 (Error: access denied)"),
        "garbage": ((0, "hello", ""), "srt-win.exe user status printed something that is not its status"),
        "not a status": ((0, "[1, 2]", ""), "srt-win.exe user status printed something that is not its status"),
        "cannot start": (OSError(193, "%1 is not a valid Win32 application"), "srt-win.exe could not be started (%1 is not a valid Win32 application)"),
        "hangs": (subprocess.TimeoutExpired("srt-win", 15), "srt-win.exe did not answer within 15 seconds"),
    }
    for name, (answer, reason) in cases.items():
        got = winsandbox.probe(exe, runner=FakeSrtWin(answer), force=True)
        assert (got.state, got.reason, got.setup_possible) == (winsandbox.BROKEN, reason, False), name


def test_the_probe_tries_the_dispatch_argument_when_plain_srt_win_does_not_answer(exe):
    run = FakeSrtWin((2, "", "unknown command: user"), (0, json.dumps(STATUS_READY), ""))
    got = winsandbox.probe(exe, runner=run)
    assert got.state == winsandbox.READY and got.facts["form"] == ["--srt-win"]
    assert run.calls == [[str(exe), "user", "status"], [str(exe), "--srt-win", "user", "status"]]


def test_the_probe_is_kept_for_thirty_seconds_and_a_forced_check_asks_again(exe):
    now, run = [100.0], FakeSrtWin((0, json.dumps(STATUS_NO_USER), ""))
    clock = lambda: now[0]
    assert winsandbox.probe(exe, runner=run, clock=clock).state == winsandbox.NEEDS_SETUP
    run.answers = [(0, json.dumps(STATUS_READY), "")]
    now[0] = 129.0
    assert winsandbox.probe(exe, runner=run, clock=clock).state == winsandbox.NEEDS_SETUP and len(run.calls) == 1
    now[0] = 131.0
    assert winsandbox.probe(exe, runner=run, clock=clock).state == winsandbox.READY and len(run.calls) == 2
    run.answers = [(0, json.dumps(STATUS_NO_USER), "")]
    assert winsandbox.probe(exe, runner=run, clock=clock).state == winsandbox.READY
    assert winsandbox.probe(exe, runner=run, clock=clock, force=True).state == winsandbox.NEEDS_SETUP


def test_srt_win_is_looked_for_by_architecture():
    base = Path("/srt")
    pkg = "node_modules/@anthropic-ai/sandbox-runtime"
    assert winsandbox.srt_win_exe(base, pkg, "AMD64") == base / pkg / "vendor" / "srt-win" / "x64" / "srt-win.exe"
    assert winsandbox.srt_win_exe(base, pkg, "ARM64") == base / pkg / "vendor" / "srt-win" / "arm64" / "srt-win.exe"
    assert (llm.SRT_DIR / llm.SRT_PACKAGE / "vendor" / "srt-win" / "x64" / "srt-win.exe").is_file()      # shipped in the bundle (names only)


# ---- a launch srt-win refused is "could not start", never a failed test ---------------------------------------------------------------

@pytest.mark.parametrize("code, exit_, said", [("mapped_drive_cwd", 16, "mapped network drive"), ("seclogon_disabled", 18, "Secondary Logon service is turned off"),
                                               ("wfp_loopback_mismatch", 19, "loopback setting"), ("kept_grants_in_use", 22, "still using folders"),
                                               ("profile_operation_in_progress", 25, "try again in a few minutes"), ("session_ended", 26, "session ended")])
def test_srt_win_s_own_refusal_is_read_only_when_its_code_and_its_exit_status_agree(code, exit_, said):
    line = json.dumps({"code": code, "message": "x"})
    assert said in winsandbox.launch_failure(exit_, f"noise\n{line}\n")
    assert winsandbox.launch_failure(1, f"{line}\n") == ""        # the program's own exit 1: a failure of the program
    assert winsandbox.launch_failure(exit_, "the program printed 18 and exited with it\n") == ""
    assert winsandbox.launch_failure(0, f"{line}\n") == ""


def test_the_stand_in_and_the_wrapper_status_is_the_could_not_start_signal():
    assert winsandbox.launch_failure(197, "the sandbox runtime cannot start: x. Restore it\n") == "the sandbox runtime cannot start: x. Restore it"
    assert winsandbox.launch_failure(197, "noise\nsutra-sandbox-wrapper: could not read its settings: x\n") == "sutra-sandbox-wrapper: could not read its settings: x"
    assert winsandbox.launch_failure(197, "") == "" and winsandbox.launch_failure(197, "my program says goodbye\n") == ""      # a program's own 197
    assert winsandbox.launch_failure(1, "the sandbox runtime cannot start: x") == ""      # a test that fails stays a failure
    assert winsandbox.launch_failure(None, "") == ""


# ---- the one-time setup: every ending in plain words ---------------------------------------------------------------------------------

@pytest.mark.parametrize("code, phase, sentence", [
    (0, "done", "The sandbox is set up. Windows asked for permission once and will not ask again."),
    (2, "cancelled", "Setup was cancelled at the Windows prompt. Nothing was changed on this PC."),
    (10, "cancelled", "Setup was cancelled at the Windows prompt. Nothing was changed on this PC."),
    (12, "blocked", "This PC does not allow it: Windows refused to add the network rules the sandbox needs. A work or school PC often blocks this."),
    (14, "blocked", "This PC does not allow it: Windows would not create the local sandbox user."),
    (17, "blocked", "This PC does not allow it: Windows would not finish the sandbox user's rights."),
    (18, "blocked", "This PC does not allow it: the Secondary Logon service is turned off, and the sandbox needs it. A work or school PC often blocks this."),
    (13, "failed", "A different sandbox setup already exists on this PC, so this one was not applied. Ask whoever set up this PC, or remove the old setup first."),
    (1, "failed", "Setup did not finish (exit 1): Error: disk full."),
    (9, "failed", "Setup did not finish (exit 9)."),
])
def test_every_exit_of_the_setup_is_a_sentence(code, phase, sentence):
    got = winsandbox.setup_outcome(code, "Error: disk full.\n" if code == 1 else "")
    assert (got.phase, got.sentence, got.exit) == (phase, sentence, code)


def test_the_node_cli_s_error_line_is_read_for_srt_win_s_code_names_and_the_odd_endings_have_words():
    assert winsandbox.setup_outcome(1, "Error: install_wfp_failed: filters\n").phase == "blocked"
    assert winsandbox.setup_outcome(1, "Error: seclogon_disabled\n").sentence.startswith("This PC does not allow it: the Secondary Logon")
    assert winsandbox.setup_outcome(1, "Error: install_config_conflict\n").sentence.startswith("A different sandbox setup already exists")
    assert winsandbox.setup_outcome(None, timed_out=True).sentence == "Setup was still running after 35 minutes and was stopped."
    assert winsandbox.setup_outcome(None, error="no such file").sentence == "Setup could not start: no such file."


def test_the_setup_runs_once_at_a_time_in_the_background_and_says_how_it_ended():
    calls, gate = [], __import__("threading").Event()

    def spawn(argv, env, timeout):
        calls.append((argv, env, timeout))
        gate.wait(10)
        return 2, "Install cancelled at the UAC prompt. Nothing changed.\n", "", False
    seen, setup = [], winsandbox.Setup(spawn)
    assert setup.snapshot() == {"phase": "idle", "sentence": None, "exit": None}
    assert setup.start(["node", "srt.mjs", "windows-install"], {"ELECTRON_RUN_AS_NODE": "1"}, seen.append) is True
    assert setup.snapshot()["phase"] == "running" and setup.start(["x"], {}, None) is False      # a second click starts nothing
    gate.set()
    setup.wait(10)
    assert calls == [(["node", "srt.mjs", "windows-install"], {"ELECTRON_RUN_AS_NODE": "1"}, winsandbox.SETUP_TIMEOUT)]
    assert setup.snapshot() == {"phase": "cancelled", "sentence": "Setup was cancelled at the Windows prompt. Nothing was changed on this PC.", "exit": 2}
    assert [o.phase for o in seen] == ["cancelled"]
    assert setup.start(["again"], {}, None) is True      # after it ended, the owner may try again
    setup.wait(10)


def test_a_setup_that_raises_still_ends_in_words():
    def spawn(argv, env, timeout):
        raise RuntimeError("boom")
    setup = winsandbox.Setup(spawn)
    setup.start(["x"], {}, None)
    setup.wait(10)
    assert setup.snapshot() == {"phase": "failed", "sentence": "Setup stopped by an error: RuntimeError.", "exit": None}


def test_the_install_is_a_real_subprocess_the_tests_never_elevate(tmp_path):
    """spawn_install on a recording stand-in for `node srt.mjs windows-install`: argv and environment arrive, the exit status comes back."""
    log = tmp_path / "argv.json"
    fake = tmp_path / "fake-node"
    fake.write_text(f"#!{sys.executable}\nimport json, os, sys\nopen({str(log)!r}, 'w').write(json.dumps([sys.argv[1:], os.environ.get('ELECTRON_RUN_AS_NODE')]))\n"
                    "sys.stderr.write('Install cancelled at the UAC prompt. Nothing changed.\\n')\nsys.exit(2)\n")
    fake.chmod(0o755)
    code, tail, error, timed_out = winsandbox.spawn_install([str(fake), "srt.mjs", "windows-install"], {**os.environ, "ELECTRON_RUN_AS_NODE": "1"}, 30)
    assert (code, error, timed_out) == (2, "", False) and "UAC prompt" in tail
    assert json.loads(log.read_text()) == [["srt.mjs", "windows-install"], "1"]
    assert winsandbox.spawn_install([str(tmp_path / "missing")], {}, 5)[2] != ""


# ---- the decision: ready, needs setup, broken, off -----------------------------------------------------------------------------------

@pytest.fixture
def win(monkeypatch, tmp_path):
    """Windows, live, nothing set, the bundle fine; each test says what srt-win answers (`ask`)."""
    for name in ("J2_SANDBOX", "J2_SANDBOX_CMD", "SUTRA_ELECTRON_NODE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(llm.sys, "platform", "win32")
    monkeypatch.setattr(llm, "MOCK", False)
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: (["node", "srt.mjs"], None, "bundled srt 0.0.83 at C:\\srt, node 24.22.1"))

    def ask(status=None, *, reason=None, state=None):
        probe = winsandbox.Probe(state or winsandbox.READY, reason or "the sandbox user is set up", status is True, {})
        monkeypatch.setattr(llm.winsandbox, "probe", lambda exe, **kw: probe)
    return ask


def test_windows_is_ready_when_the_sandbox_user_is_set_up(win):
    win()
    state = llm.sandbox_state(mock=False)
    assert (state.state, state.on, state.reason, state.setup_possible) == ("ready", True, "The sandbox is ready on this PC.", False)
    assert state.why == "bundled srt 0.0.83 at C:\\srt, node 24.22.1; the sandbox user is set up"
    assert llm.sandbox_status(mock=False) == (True, state.why) and llm.real_run_refusal(mock=False) == ""


def test_windows_needs_setup_is_on_and_fails_closed_and_says_what_to_do(win):
    win(True, reason="the sandbox user is not set up on this PC", state=winsandbox.NEEDS_SETUP)
    state = llm.sandbox_state(mock=False)
    assert (state.state, state.on, state.reason, state.setup_possible) == ("needs_setup", True, "The sandbox needs one-time setup on this PC.", True)
    assert state.hint == llm.SETUP_HINT == ("Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data")
    assert llm.sandbox_status(mock=False) == (True, "the sandbox user is not set up on this PC")


def test_windows_where_setup_cannot_help_says_this_pc_does_not_allow_it(win):
    win(False, reason="the Secondary Logon service is disabled on this PC, and the sandbox needs it", state=winsandbox.NEEDS_SETUP)
    state = llm.sandbox_state(mock=False)
    assert state.state == "needs_setup" and not state.setup_possible and state.hint == llm.CHECK_HINT
    assert state.reason == ("The sandbox needs one-time setup on this PC. This PC does not allow it: the Secondary Logon service is disabled on this PC, "
                            "and the sandbox needs it.")


def test_windows_broken_names_the_reason(win):
    win(False, reason="srt-win.exe is missing from this copy of Sutra Pro (C:\\x)", state=winsandbox.BROKEN)
    state = llm.sandbox_state(mock=False)
    assert (state.state, state.on, state.reason) == ("broken", True, "The sandbox is broken: srt-win.exe is missing from this copy of Sutra Pro (C:\\x).")


def test_a_broken_bundle_on_windows_is_broken_without_asking_srt_win(win, monkeypatch):
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: (["node", "srt.mjs"], "the bundled sandbox runtime needs node >= 22.12 (no node on PATH)", ""))
    monkeypatch.setattr(llm.winsandbox, "probe", lambda *a, **k: pytest.fail("srt-win is not asked when the bundle cannot start"))
    state = llm.sandbox_state(mock=False)
    assert state.state == "broken" and "needs node >= 22.12" in state.reason


def test_j2_sandbox_0_is_off_on_purpose_and_lets_a_real_run_start(win, monkeypatch):
    win(True, reason="x", state=winsandbox.NEEDS_SETUP)
    assert llm.real_run_refusal(mock=False) != ""
    monkeypatch.setenv("J2_SANDBOX", "0")
    state = llm.sandbox_state(mock=False)
    assert (state.state, state.on, state.reason) == ("off", False, "The sandbox is off because J2_SANDBOX=0 is set.")
    assert llm.sandbox_status(mock=False) == (False, "J2_SANDBOX=0") and llm.real_run_refusal(mock=False) == ""


def test_j2_sandbox_1_on_windows_still_needs_a_ready_sandbox(win, monkeypatch):
    monkeypatch.setenv("J2_SANDBOX", "1")
    win(True, reason="the sandbox user is not set up on this PC", state=winsandbox.NEEDS_SETUP)
    assert llm.sandbox_state(mock=False).state == "needs_setup" and llm.real_run_refusal(mock=False).startswith(llm.REAL_RUN_REFUSAL_MARK)
    win()
    assert llm.sandbox_state(mock=False).state == "ready" and llm.real_run_refusal(mock=False) == ""


def test_offline_windows_is_off_and_never_refuses(win):
    win(True, reason="x", state=winsandbox.NEEDS_SETUP)
    state = llm.sandbox_state(mock=True)
    assert (state.state, state.on, state.reason) == ("off", False, "The sandbox is off in offline mode.")
    assert llm.real_run_refusal(mock=True) == ""


def test_a_sandbox_command_override_on_windows_is_not_probed(win, monkeypatch, tmp_path):
    monkeypatch.setattr(llm.winsandbox, "probe", lambda *a, **k: pytest.fail("an override is the owner's own runner"))
    monkeypatch.setattr(llm.shutil, "which", lambda name: None)
    monkeypatch.setenv("J2_SANDBOX_CMD", "no-such-sandbox-program")
    gone = llm.sandbox_state(mock=False)
    assert (gone.state, gone.on) == ("broken", True) and "is not found" in gone.why      # unfenced is never the answer on Windows
    monkeypatch.setattr(llm.shutil, "which", lambda name: r"C:\tools\my-srt.cmd")
    monkeypatch.setenv("J2_SANDBOX_CMD", "my-srt.cmd --debug")
    assert llm.sandbox_state(mock=False).state == "ready" and llm.real_run_refusal(mock=False) == ""


def test_the_refusal_of_a_real_run_has_exact_words(win):
    win(True, reason="the sandbox user is not set up on this PC", state=winsandbox.NEEDS_SETUP)
    assert llm.real_run_refusal(mock=False) == ("this PC has no sandbox ready (it needs one-time setup), so the real run was not started. "
                                                "Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data")
    win(False, reason="the Secondary Logon service is disabled on this PC, and the sandbox needs it", state=winsandbox.NEEDS_SETUP)
    assert llm.real_run_refusal(mock=False) == ("this PC has no sandbox ready (this PC does not allow it: the Secondary Logon service is disabled on this PC, and the "
                                                "sandbox needs it), so the real run was not started. Open Settings > Engine and press Check again, or turn on Run without the "
                                                "sandbox there for a PC that uses made-up data")
    win(False, reason="srt-win.exe did not answer within 15 seconds", state=winsandbox.BROKEN)
    assert llm.real_run_refusal(mock=False) == ("this PC has no sandbox ready (it is broken: srt-win.exe did not answer within 15 seconds), so the real run was not started. "
                                                "Open Settings > Engine and press Check again, or turn on Run without the sandbox there for a PC that uses made-up data")


@pytest.mark.parametrize("platform", ["darwin", "linux"])
def test_macos_and_linux_are_unchanged_a_real_run_is_never_refused_and_the_sandbox_is_on(monkeypatch, platform):
    for name in ("J2_SANDBOX", "J2_SANDBOX_CMD"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(llm.sys, "platform", platform)
    monkeypatch.setattr(llm.winsandbox, "probe", lambda *a, **k: pytest.fail("only Windows asks srt-win"))
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: (["node", "srt.mjs"], None, "bundled srt 0.0.83 at /opt/srt, node 24.22.1"))
    assert llm.sandbox_status(mock=False) == (True, "bundled srt 0.0.83 at /opt/srt, node 24.22.1")
    assert llm.real_run_refusal(mock=False) == "" and llm.sandbox_state(mock=False).state == "ready"


def test_builder_tool_calls_are_never_marked_sandboxed_on_windows(win, monkeypatch, tmp_path):
    """D571: srt does not cover them and the Claude CLI has no sandbox on native Windows, so the grant stays as it was before this decision."""
    win()
    seen = []

    class Port:
        def describe(self):
            return llm.PortInfo(provider="claude", model="m", mock=False)

        def complete(self, req, on_progress=None):
            seen.append(req.run_tools)
            return llm.CompletionResult(text="x", model="m", provider="claude")
    llm.configure(Port(), mock=False)
    try:
        folder = tmp_path / "f"
        folder.mkdir()
        tools = {"tools": ["Read"], "allow": ["Read"], "cwd": str(folder), "root": str(tmp_path), "usd": 1.0, "log_chars": 10}
        llm.ask("s", "u", None, tools=tools)
        assert seen[-1].sandbox is False
        monkeypatch.setattr(llm.sys, "platform", "darwin")
        monkeypatch.setattr(llm.winsandbox, "probe", lambda *a, **k: None)
        llm.ask("s", "u", None, tools=tools)
        assert seen[-1].sandbox is True
    finally:
        llm.configure()


# ---- the commands that start things --------------------------------------------------------------------------------------------------

def test_the_stand_in_when_the_sandbox_needs_setup_says_so_and_exits_with_the_could_not_start_status(win, tmp_path):
    win(True, reason="the sandbox user is not set up on this PC", state=winsandbox.NEEDS_SETUP)
    argv = shlex.split(llm.sandbox_cmd())
    assert argv[:2] == [sys.executable, "-c"]
    ran = subprocess.run(argv + ["-s", "x", "-c", "touch should-not-exist"], capture_output=True, text=True, cwd=tmp_path, timeout=30)
    assert ran.returncode == llm.COULD_NOT_START_EXIT
    assert ran.stderr.strip() == ("the sandbox runtime cannot start: the sandbox needs one-time setup on this PC. Open Settings > Engine and press Set up the sandbox, "
                                  "or turn on Run without the sandbox there for a PC that uses made-up data")
    assert not (tmp_path / "should-not-exist").exists()


def test_a_ready_windows_launch_goes_through_the_sidecar_and_the_node_runs_as_node_without_env(win, monkeypatch, tmp_path):
    win()
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([r"C:\Sutra Pro\Sutra Pro.exe", r"C:\srt\srt.mjs"], None, "x"))
    monkeypatch.setenv("SUTRA_ELECTRON_NODE", r"C:\Sutra Pro\Sutra Pro.exe")
    monkeypatch.setenv("HOME", r"C:\Users\Ana")
    for name in winsandbox.PORTABLE_NAMES:
        monkeypatch.delenv(name, raising=False)
    conf = settings_file(tmp_path)
    cmd = llm.sandbox_cmd()
    assert "env" not in shlex.split(cmd)
    launch = llm.sandbox_launch(cmd, str(conf), ["python", "tool.py"], {"A": "b"}, cwd=str(tmp_path), scratch=str(tmp_path))
    try:
        assert launch.argv[:4] == [r"C:\Sutra Pro\Sutra Pro.exe", r"C:\srt\srt.mjs", "-s", str(conf)] and launch.argv[4] == "-c"
        assert msvcrt_argv(cmd_s_c('"' + launch.argv[5] + '"'))[1:3] == ["-I", str(winsandbox.WRAPPER)]
        assert launch.env["ELECTRON_RUN_AS_NODE"] == "1" and launch.env["HOME"] == r"C:\Users\Ana" and "A" not in launch.env      # names reach the program, never srt
        assert json.loads(Path(launch.cleanup[0]).read_text())["env"] == {"A": "b"}
    finally:
        for f in launch.cleanup:
            os.unlink(f)


def test_a_windows_launch_with_no_ready_sandbox_runs_the_stand_in_and_writes_no_sidecar(win, tmp_path):
    win(True, reason="x", state=winsandbox.NEEDS_SETUP)
    conf = settings_file(tmp_path)
    launch = llm.sandbox_launch(llm.sandbox_cmd(), str(conf), ["prog"], {"A": "b"}, cwd=str(tmp_path), scratch=str(tmp_path))
    assert launch.cleanup == [] and launch.refused == "" and launch.argv[-4:] == ["-s", str(conf), "-c", "refused"]
    assert list(tmp_path.glob(".sandbox-*")) == []


def test_the_posix_launch_is_what_j2_always_built(monkeypatch, tmp_path):
    """macOS and Linux: `env NAME=value` inside a shlex-joined `-c` string, the base environment plus the names only when there are none to wrap."""
    monkeypatch.setattr(llm.sys, "platform", "darwin")
    plain = llm.sandbox_launch("srt --debug", "c.json", ["python", "a b.py", "x'y"], None, cwd="/w", scratch="/s")
    assert plain.argv == ["srt", "--debug", "-s", "c.json", "-c", "python 'a b.py' 'x'\"'\"'y'"] and plain.env == llm.run_env() and plain.cleanup == []
    wrapped = llm.sandbox_launch("srt", "c.json", ["python", "a.py"], {"K": "v w"}, cwd="/w", scratch="/s")
    assert wrapped.argv == ["srt", "-s", "c.json", "-c", "env 'K=v w' python a.py"] and wrapped.env == llm.run_env()


def test_the_node_probe_gets_the_names_windows_needs(monkeypatch):
    seen = {}

    def run(argv, **kw):
        seen.update(kw["env"])
        return subprocess.CompletedProcess(argv, 0, stdout="24.1.0\n", stderr="")
    monkeypatch.setattr(llm.subprocess, "run", run)
    monkeypatch.setenv("SYSTEMROOT", r"C:\Windows")
    llm._NODE_VERSIONS.clear()
    assert llm._node_version("node") == (24, 1, 0)
    assert seen["SYSTEMROOT"] == r"C:\Windows" and seen["ELECTRON_RUN_AS_NODE"] == "1"
    llm._NODE_VERSIONS.clear()


def test_the_setup_command_is_the_bundled_srt_s_windows_install_with_the_app_as_node(win, monkeypatch):
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([r"C:\Sutra Pro\Sutra Pro.exe", r"C:\srt\srt.mjs"], None, "x"))
    monkeypatch.setenv("SUTRA_ELECTRON_NODE", r"C:\Sutra Pro\Sutra Pro.exe")
    argv, env = llm.sandbox_setup_command()
    assert argv == [r"C:\Sutra Pro\Sutra Pro.exe", r"C:\srt\srt.mjs", "windows-install"] and env["ELECTRON_RUN_AS_NODE"] == "1"
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([], "the bundled sandbox runtime is missing at C:\\srt", ""))
    assert llm.sandbox_setup_command() == "the bundled sandbox runtime is missing at C:\\srt"


# ---- the check a person runs on a real Windows PC (docs/WINDOWS-SANDBOX-CHECK.md) -------------------------------------------------

def check_script():
    import importlib.util
    spec = importlib.util.spec_from_file_location("windows_sandbox_check", Path(__file__).resolve().parents[2] / "scripts" / "windows_sandbox_check.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_the_windows_check_script_is_for_windows_and_never_installs_or_elevates(monkeypatch, capsys):
    script = check_script()
    assert script.main() == 2 and "for a Windows PC" in capsys.readouterr().out
    monkeypatch.setattr(script.sys, "platform", "win32")
    monkeypatch.setattr(llm, "sandbox_state", lambda mock=None, environ=None: llm.SandboxState(
        "needs_setup", True, "x", "The sandbox needs one-time setup on this PC.", True, llm.SETUP_HINT))
    assert script.main() == 1
    said = json.loads(capsys.readouterr().out)
    assert said["state"] == "needs_setup" and said["next"].startswith("Set the sandbox up first: Settings, Engine, Set up the sandbox")
    assert "windows-install" not in Path(script.__file__).read_text(encoding="utf-8")      # it never starts the install itself


def test_the_windows_check_script_launches_through_the_one_launch_every_run_uses(monkeypatch, tmp_path, capsys):
    """With a ready sandbox (a fake srt that runs the real wrapper) the script's own program reports what it saw; the script removes what it made."""
    script = check_script()
    monkeypatch.setattr(script.sys, "platform", "win32")
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    fake = tmp_path / "srt.py"
    fake.write_text(f"#!{sys.executable}\nimport os, shlex, subprocess, sys\na = sys.argv[1:]\nparts = shlex.split(a[a.index('-c') + 1])\n"
                    "sys.exit(subprocess.run(parts, env={'PATH': os.environ.get('PATH', ''), 'HOME': os.environ.get('HOME', '')}).returncode)\n")
    fake.chmod(0o755)
    monkeypatch.setenv("J2_SANDBOX_CMD", str(fake))
    monkeypatch.setattr(llm, "sandbox_state", lambda mock=None, environ=None: llm.SandboxState("ready", True, "x", "The sandbox is ready on this PC."))
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setattr(script.os.path, "expanduser", lambda p: str(home) if p == "~" else p)
    code = script.main()
    out = json.loads(capsys.readouterr().out)
    first = out["launch_with_home_denied"]
    assert code == 0 and first["exit"] == 0 and first["could_not_start"] == "", out
    assert first["program"]["argv"] == ["a b", "100%", "x&y", "it's"] and first["program"]["env"]["CHECK_VALUE"] == "from the plan"
    assert first["program"]["write_inside"]["ok"] is True and out["launch_without_home_deny"]["exit"] == 0
    assert not list(home.iterdir()), "the canary and the outside file are removed (a Mac has no sandbox, so the outside write succeeded here and was cleaned up)"


def test_the_startup_line_on_windows_says_what_is_true_and_that_builder_commands_are_not_fenced(win, monkeypatch):
    from sutra_app.connectors import engine_port
    note = "Builder commands on this PC are not fenced."
    tools = "Builder tools: off (J2_AGENT_TOOLS=0): J2 builds through its section path. "
    win(True, reason="the sandbox user is not set up on this PC", state=winsandbox.NEEDS_SETUP)
    assert engine_port.builder_tools_line(None, offline=False, agent_tools=False) == (
        tools + f"Sandbox: needs one-time setup on this PC (the sandbox user is not set up on this PC). {note}")
    win()
    assert engine_port.builder_tools_line(None, offline=False, agent_tools=False) == (
        tools + f"Sandbox: ready (bundled srt 0.0.83 at C:\\srt, node 24.22.1; the sandbox user is set up). {note}")
    win(False, reason="srt-win.exe is missing", state=winsandbox.BROKEN)
    assert engine_port.builder_tools_line(None, offline=False, agent_tools=False).endswith(f"Sandbox: broken (srt-win.exe is missing). {note}")
    assert engine_port.builder_tools_line(None, offline=False, agent_tools=False, sandbox=False) == tools + f"Sandbox: off (J2_SANDBOX=0). {note}"
    assert engine_port.builder_tools_line(None, offline=True, agent_tools=False) .endswith(f"Sandbox: off (offline: J2's default (J2_SANDBOX=1 turns it on)). {note}")


def test_the_startup_line_on_macos_is_the_one_it_always_was(monkeypatch):
    from sutra_app.connectors import engine_port
    for name in ("J2_SANDBOX", "J2_SANDBOX_CMD"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(llm.sys, "platform", "darwin")
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: (["node", "srt.mjs"], None, "bundled srt 0.0.83 at /opt/srt, node 24.22.1"))
    assert engine_port.builder_tools_line(None, offline=False, agent_tools=False) == (
        "Builder tools: off (J2_AGENT_TOOLS=0): J2 builds through its section path. Sandbox: on (bundled srt 0.0.83 at /opt/srt, node 24.22.1).")


def test_what_an_ending_means_is_kept_before_the_ending_is_shown():
    """A read that sees "cancelled" must see "Not now" kept too: the done callback runs while the setup still says running."""
    seen = []
    setup = winsandbox.Setup(lambda argv, env, timeout: (2, "", "", False))
    setup.start(["x"], {}, lambda outcome: seen.append((outcome.phase, setup.snapshot()["phase"])))
    setup.wait(10)
    assert seen == [("cancelled", "running")] and setup.snapshot()["phase"] == "cancelled"
