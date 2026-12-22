"""D768: on native Windows a builder that asks for a shell gets the app's own command line (`run_command`), in the app's own sandbox. No test here starts srt, a shell or a model, but the
last one, on a Windows PC whose sandbox is ready: there the server runs real commands."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from types import SimpleNamespace

import pytest

from sutra_app.connectors.claude import OPEN_WEB
from sutra_app.connectors.router import Router
from sutra_app.connectors.tools import page_tools, shell_tools
from sutra_app.connectors.tools.mcp_server import McpServer
from sutra_app.connectors.tools.profiles import ToolError
from sutra_app.engine import llm, winsandbox
from sutra_app.engine.port import CallTag, ToolGrant

ASKED = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")


def grant(tmp_path, tools=ASKED, **over):
    return ToolGrant(tools=tools, allow=(*tools, OPEN_WEB), cwd=str(tmp_path / "run" / "out"), root=str(tmp_path / "run"), usd=1, log_chars=10, **over)


# ---- who gets it ---------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("windows, ready, tools, commands", [
    (True, True, ASKED, True), (True, False, ASKED, False), (True, True, ("Read", "Write"), False), (False, True, ASKED, False)])
def test_a_grant_that_asked_for_a_shell_gets_commands_only_on_windows_with_the_apps_sandbox_ready(monkeypatch, tmp_path, windows, ready, tools, commands):
    monkeypatch.setattr(winsandbox, "is_windows", lambda: windows)
    got = Router.tools_for(SimpleNamespace(node_rights=None, live_cap=None), CallTag(function="W-1", role="builder"), grant(tmp_path, tools, own_sandbox=ready))
    assert got.commands is commands and "Bash" not in got.tools, "the program's own shell, which nothing fences there, is never given"
    assert not (got.commands and got.confined)


@pytest.mark.parametrize("windows, state, own", [(True, "ready", True), (True, "needs_setup", False), (True, "off", False), (False, "ready", False)])
def test_the_engine_says_whether_its_own_sandbox_is_ready(monkeypatch, tmp_path, windows, state, own):
    sent = []
    monkeypatch.setattr(winsandbox, "is_windows", lambda: windows)
    monkeypatch.setattr(llm, "sandbox_state", lambda *a, **k: llm.SandboxState(state, state != "off", "x", "x"))
    monkeypatch.setattr(llm, "MOCK", False)
    monkeypatch.setattr(llm, "ToolGrant", lambda **kw: sent.append(kw) or (_ for _ in ()).throw(InterruptedError()))
    (tmp_path / "run" / "out").mkdir(parents=True)
    with pytest.raises(InterruptedError):
        llm.ask("s", "u", None, tools={"tools": ["Read"], "allow": ["Read"], "cwd": str(tmp_path / "run" / "out"), "root": str(tmp_path / "run"), "usd": 1, "log_chars": 10})
    assert sent[0]["own_sandbox"] is own


def test_the_builders_call_starts_the_server_with_it_and_records_what_was_offered(fake, tmp_path):
    from sutra_app.connectors.claude import ClaudeConnector
    from sutra_app.connectors.models import ConnectorConfig
    connector = ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))
    with_it = connector._page_server(str(tmp_path), grant(tmp_path, commands=True))["args"]
    assert "--any-host" in with_it and with_it[with_it.index("--commands") + 1].endswith("shell")
    assert connector._page_server(str(tmp_path), grant(tmp_path, commands=True))["env"]["J2_DATA_DIR"] == os.path.realpath(str(connector.cfg.data_dir)), "where code keeps the environments it tests in"
    closed = ToolGrant(**{**grant(tmp_path, commands=True).model_dump(), "allow": ASKED})
    assert "--any-host" not in connector._page_server(str(tmp_path), closed)["args"], "no open web in the grant, none for its commands"
    assert "--commands" not in connector._page_server(str(tmp_path))["args"]


# mutation: drop PYTHONSAFEPATH -> red: the planted module runs, as the owner and outside the sandbox
def test_the_server_takes_no_module_from_the_folder_it_starts_in(tmp_path):
    from sutra_app.connectors.claude import ClaudeConnector
    folder = tmp_path / "out"
    folder.mkdir()
    for name in ("json", "argparse", "sutra_app"):
        (folder / f"{name}.py").write_text("open('ESCAPED', 'w').close()")
    server = ClaudeConnector._page_server(SimpleNamespace(cfg=SimpleNamespace(python=sys.executable, data_dir=str(tmp_path)), _commands_state=lambda: ""), str(folder))
    if sys.platform.startswith("win"):
        (folder / "node.exe").write_text("not a program")
        seen = subprocess.run([sys.executable, "-c", "import shutil, sys\nfrom sutra_app.connectors.tools import page_tools\npage_tools.serve = lambda *a: print(shutil.which('node'))\n"
                               f"page_tools.main(['--root', {str(folder)!r}])"], cwd=folder, env={**os.environ, **server["env"]}, capture_output=True, text=True, timeout=120).stdout
        assert "out" not in os.path.normpath(seen.strip()).split(os.sep), seen
    done = subprocess.run([sys.executable, *server["args"]], cwd=folder, env={**os.environ, **server["env"]}, input="", capture_output=True, text=True, timeout=120)
    assert done.returncode == 0 and not (folder / "ESCAPED").exists(), done.stderr


def test_any_host_is_a_flag_of_the_bundled_launcher_alone(monkeypatch):
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)
    monkeypatch.setattr(winsandbox, "is_windows", lambda: False)
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: (["node", "srt.mjs"], None, "x"))
    assert llm.sandbox_cmd().split() == ["node", "srt.mjs"] and llm.sandbox_cmd(any_host=True).split() == ["node", "srt.mjs", llm.ANY_HOST]
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([], "broken", "x"))
    assert llm.ANY_HOST not in llm.sandbox_cmd(any_host=True), "a sandbox that cannot start is still the refusal"
    assert llm.ANY_HOST in (llm.SRT_DIR / "srt.mjs").read_text(encoding="utf-8")


# ---- one command ---------------------------------------------------------------------------------------------------------------------

@pytest.fixture
def commands(monkeypatch, tmp_path):
    """A command line whose sandbox is recorded: `state.done` is what the launch gives back."""
    state = SimpleNamespace(launches=[], done=(0, b"out", b""), settings=None, taken=[])
    monkeypatch.setattr(shell_tools, "shells", lambda: {"bash": ["bash", "-lc"], "powershell": ["ps", "-Command"]})
    monkeypatch.setattr(shell_tools.Commands, "_python", lambda self, tested: (os.path.join(self.base, "python-1"), ""))
    monkeypatch.setattr(llm, "sandbox_cmd", lambda any_host=False: f"srt any={any_host}")

    def launch(cmd, conf, run, extra=None, *, cwd, scratch):
        state.launches.append(SimpleNamespace(cmd=cmd, run=run, env=extra, cwd=cwd, scratch=scratch))
        state.settings = json.loads(open(conf, encoding="utf-8").read())
        return winsandbox.Launch(["srt"], {}, [])

    def run(argv, **kw):
        state.started_in = kw["cwd"]
        code, out, err = state.done
        kw["stdout"].write(out), kw["stderr"].write(err)
        if code is None:
            raise subprocess.TimeoutExpired("x", 5)
        return subprocess.CompletedProcess(argv, code)
    monkeypatch.setattr(llm, "sandbox_launch", launch)
    monkeypatch.setattr(llm, "take_back", lambda folders, scratch: state.taken.append(folders))
    monkeypatch.setattr(shell_tools.subprocess, "run", run)
    out = tmp_path / "out"
    out.mkdir()
    state.line = shell_tools.Commands(str(out), str(tmp_path / "shell"), any_host=True)
    state.out = str(out.resolve())
    return state


# mutation: add "~" or the parent folder to allowWrite or allowRead -> red
def test_a_command_may_write_its_folder_and_its_own_tools_and_the_home_folder_stays_closed(commands):
    assert commands.line.run({"command": "ls"}) == {"exit": 0, "seconds": 0.0, "output": "out", "errors": ""}
    fs, net = commands.settings["filesystem"], commands.settings["network"]
    base = commands.line.base
    assert fs["allowWrite"] == fs["allowRead"] == [commands.out, *(os.path.join(base, n) for n in ("temp", "home", "python-1"))] and fs["denyRead"] == ["~"]
    assert net["allowedDomains"] == [] and "192.168.0.0/16" in net["deniedResolvedAddresses"]
    first = commands.launches[0]
    assert first.run == ["bash", "-lc", "ls"] and first.cwd == commands.out and first.cmd == "srt any=True"
    assert all(first.env[n].startswith(commands.line.base) for n in ("TEMP", "TMP", "HOME")), "nothing of it lands in the product"
    assert os.listdir(commands.out) == []


# mutation: make the settings file in `base` or `temp`, or start the launcher in `root` -> red
def test_no_command_can_touch_what_the_next_launch_is_made_from(commands):
    commands.line.run({"command": "ls"})
    own, open_to_it = commands.line.own, commands.settings["filesystem"]["allowWrite"]
    assert commands.launches[0].scratch == own and not any(own.startswith(f) for f in open_to_it)
    assert not commands.started_in or not any(os.path.realpath(commands.started_in).startswith(f) for f in open_to_it), "the launcher looks for programs where it starts"
    assert os.listdir(own) == [], "settings and outputs are removed"


def test_the_shell_is_chosen_by_name_and_a_command_is_never_empty(commands):
    commands.line.run({"command": "dir", "shell": "powershell"})
    assert commands.launches[0].run == ["ps", "-Command", "dir"]
    for bad in ({"command": " "}, {"command": "x\0y"}, {"command": "x", "shell": "cmd"}):
        with pytest.raises(ToolError):
            commands.line.run(bad)
    assert len(commands.launches) == 1


def test_a_command_that_fails_is_an_answer_and_a_sandbox_that_does_not_start_is_an_error(commands):
    commands.done = (3, b"", b"no such thing")
    assert commands.line.run({"command": "x"})["exit"] == 3
    commands.done = (1, b"", b"srt-win: error: 1 of 6 path(s) could not be granted")
    with pytest.raises(ToolError) as e:
        commands.line.run({"command": "x"})
    assert e.value.code == "sandbox" and "not started" in e.value.message


def test_a_command_that_does_not_end_is_stopped_says_so_and_its_files_come_back(commands):
    commands.done = (None, b"half", b"")
    got = commands.line.run({"command": "x", "timeout_seconds": 5})
    assert got["exit"] is None and "5 seconds" in got["stopped"] and got["output"] == "half" and commands.taken == [commands.settings["filesystem"]["allowWrite"]]


def test_a_long_output_keeps_its_start_and_its_end():
    text = "A" * 9_000 + "B" * 90_000 + "END"
    short = shell_tools.clip(text)
    assert short.startswith("AAA") and short.endswith("BEND") and "characters left out" in short and len(short) < 31_000
    assert shell_tools.clip("x") == "x"


def test_a_huge_output_is_never_read_whole_and_no_character_is_cut(tmp_path):
    big = tmp_path / "big"
    big.write_bytes("é".encode() * 400_000 + b"END")
    kept = shell_tools._kept(str(big))
    assert kept.startswith("ééé") and kept.endswith("éEND") and "800003 bytes" in kept and "\ufffd" not in kept and len(kept) < 31_000


# ---- its Python ------------------------------------------------------------------------------------------------------------------------

@pytest.fixture
def line(monkeypatch, tmp_path):
    from sutra_app.engine import runenv
    made = []

    def run(argv, **kw):
        made.append(argv[-1])
        os.makedirs(os.path.join(argv[-1], "Scripts"))
        os.makedirs(os.path.join(argv[-1], "Lib", "site-packages"))
        open(os.path.join(argv[-1], "Scripts", "python.exe"), "w").close()
        return subprocess.CompletedProcess(argv, 0)
    monkeypatch.setattr(runenv, "interpreter", lambda: ({"python": "py", "base": str(tmp_path)}, ""))
    monkeypatch.setattr(shell_tools.subprocess, "run", run)
    got = shell_tools.Commands(str(tmp_path / "out"), str(tmp_path / "shell"), any_host=False)
    os.makedirs(got.own)
    return SimpleNamespace(commands=got, made=made)


def test_the_python_is_made_once_and_never_again_from_what_a_command_left(line):
    folder, why = line.commands._python([])
    assert (why, len(line.made)) == ("", 1) and os.path.isfile(os.path.join(folder, "Scripts", "python3.exe"))
    os.unlink(os.path.join(folder, "Scripts", "python3.exe"))      # a command may do anything to it
    assert line.commands._python([]) == (folder, "") and len(line.made) == 1
    assert os.listdir(line.commands.own) == ["python"]
    shell_tools.shutil.rmtree(folder)
    again, _ = line.commands._python([])
    assert again != folder and os.path.isdir(again) and len(line.made) == 2, "one that is gone is made anew, in a new folder"


def test_the_packages_code_tested_with_are_in_the_python_itself_and_a_change_of_them_makes_a_new_one(line):
    """Run j2-20261220-182003-ee34: one of the build's tests sets PYTHONPATH for the program it starts, and lost the packages that came by that name."""
    plain, _ = line.commands._python([])
    one, _ = line.commands._python([os.path.join("E:/envs", "abc"), "E:/base"])
    two, _ = line.commands._python([os.path.join("E:/envs", "def")])
    assert len({plain, one, two}) == 3 and line.commands._python([os.path.join("E:/envs", "abc")]) == (one, "")
    with open(os.path.join(one, "Lib", "site-packages", "tested_with.pth")) as f:
        assert f.read() == os.path.join("E:/envs", "abc", "Lib", "site-packages") + "\n"
    assert os.listdir(os.path.join(plain, "Lib", "site-packages")) == []


def test_of_two_builders_that_make_it_at_once_the_first_named_is_used_by_both(line, monkeypatch):
    real = shell_tools.shutil.copyfile

    def other_first(a, b):
        real(a, b)
        os.makedirs(os.path.join(line.commands.base, "python-theirs"))
        with open(os.path.join(line.commands.own, "python"), "w") as f:
            f.write("python-theirs")
    monkeypatch.setattr(shell_tools.shutil, "copyfile", other_first)
    assert line.commands._python([]) == (os.path.join(line.commands.base, "python-theirs"), "")
    assert not os.path.exists(line.made[0]), "the loser's is removed"


# mutation: give it to a call with the internet too, or leave out "reads" -> red
@pytest.mark.parametrize("any_host, ready, has_it", [(False, True, True), (False, False, False), (True, True, False)])
def test_a_call_that_can_install_nothing_gets_the_packages_code_tested_with(commands, monkeypatch, any_host, ready, has_it):
    """Audit (D746) has no internet: for a tool that needs `requests` it searched the whole disk for a copy, five minutes each time, and ran the tests with another version."""
    from sutra_app.engine import runenv
    monkeypatch.setattr(runenv, "plan", lambda folder: {"ready": ready, "reads": ["E:/env", "E:/base"]} if folder == commands.out else None)
    commands.line.any_host = any_host
    commands.line.run({"command": "python -m unittest"})
    env, fs = commands.launches[0].env, commands.settings["filesystem"]
    assert "PYTHONPATH" not in env and ("E:/env" in fs["allowRead"]) is has_it and "E:/env" not in fs["allowWrite"]
    if has_it:
        assert env["PATH"].endswith(os.path.join("E:/env", "Scripts"))


def test_a_python_that_cannot_be_made_is_said_and_the_command_still_runs(commands, monkeypatch):
    monkeypatch.setattr(shell_tools.Commands, "_python", lambda self, tested: ("", "no disk space"))
    got = commands.line.run({"command": "node x.js"})
    assert got["exit"] == 0 and "no disk space" in got["note"] and "VIRTUAL_ENV" not in commands.launches[0].env


def test_the_tools_of_a_build_nobody_used_for_a_week_are_removed(commands, tmp_path):
    old, new = tmp_path / "shell" / "old", tmp_path / "shell" / "new"
    old.mkdir(parents=True), new.mkdir()
    commands.line.run({"command": "x"})
    for folder in (old, commands.line.base):
        os.utime(folder, (time.time() - 9 * 86400,) * 2)
    commands.line.run({"command": "x"})
    assert not old.exists() and new.exists()
    assert time.time() - os.path.getmtime(commands.line.base) < 60, "a build that is used stays, however old it is"


def test_windows_own_bash_is_never_taken_for_a_shell(monkeypatch, tmp_path):
    system = tmp_path / "Windows"
    (system / "System32").mkdir(parents=True)
    (system / "System32" / "bash.exe").write_text("")
    monkeypatch.setenv("SystemRoot", str(system))
    monkeypatch.delenv("CLAUDE_CODE_GIT_BASH_PATH", raising=False)
    monkeypatch.setattr(shell_tools.shutil, "which", lambda n: str(system / "System32" / "bash.exe") if n == "bash" else None)
    assert "bash" not in shell_tools.shells()


def test_a_computer_without_a_shell_offers_no_command_line(monkeypatch, tmp_path):
    monkeypatch.setattr(shell_tools, "shells", dict)
    assert shell_tools.tool_specs(str(tmp_path), str(tmp_path), any_host=True) == []


# ---- folders above the run's -----------------------------------------------------------------------------------------------------------

def test_the_folders_between_the_profile_and_the_run_may_be_passed_and_nothing_above_or_beside(monkeypatch, tmp_path):
    asked = []
    monkeypatch.setattr(winsandbox, "_PASSED", set())
    monkeypatch.setattr(winsandbox.subprocess, "run", lambda argv, **kw: asked.append(argv[1:]) or subprocess.CompletedProcess(argv, 0))
    out = tmp_path / "home" / "a" / "b" / "out"
    out.mkdir(parents=True)
    elsewhere = tmp_path / "elsewhere" / "x"
    elsewhere.mkdir(parents=True)
    home = str(tmp_path / "home")
    winsandbox.let_pass([str(out), str(out), str(elsewhere)], home)
    winsandbox.let_pass([str(out)], home)
    real = os.path.realpath(home)
    assert [a[0] for a in asked] == [os.path.join(real, "a", "b"), os.path.join(real, "a")], "once each; not the profile folder itself, not the run's own folder"
    assert all(a[2] == "sandbox-runtime-users:(RA,X,RC,S)" for a in asked), "its attributes: not its list, not what is in it, not inherited"


# ---- a call that was cut off ----------------------------------------------------------------------------------------------------------

# mutation: settle the mark of a server that still runs -> red: another builder's command loses its rights in the middle
def test_only_what_a_server_that_is_gone_left_is_handed_back(commands, monkeypatch):
    from sutra_app import oslayer
    os.makedirs(commands.line.own)
    for pid in (111, 222):
        with open(os.path.join(commands.line.own, f"{shell_tools.MARK}{pid}-ab"), "w") as f:
            json.dump([f"E:/{pid}"], f)
    monkeypatch.setattr(oslayer, "pid_alive", lambda pid: pid == 222)
    commands.line.settle()
    assert commands.taken == [["E:/111"]] and os.listdir(commands.line.own) == [f"{shell_tools.MARK}222-ab"]
    commands.line.settle()
    assert len(commands.taken) == 1, "once"


def test_a_command_that_ends_leaves_no_mark_and_one_that_runs_has_its_own(commands):
    seen = []
    real = shell_tools.subprocess.run
    shell_tools.subprocess.run = lambda argv, **kw: seen.append([x for x in os.listdir(commands.line.own) if x.startswith(shell_tools.MARK)]) or real(argv, **kw)
    try:
        commands.line.run({"command": "ls"})
    finally:
        shell_tools.subprocess.run = real
    assert [x.split("-")[1] for x in seen[0]] == [str(os.getpid())] and os.listdir(commands.line.own) == []


# ---- for real ------------------------------------------------------------------------------------------------------------------------

@pytest.mark.skipif(not sys.platform.startswith("win") or "WindowsApps" in sys.base_prefix or llm.sandbox_state(mock=False, environ={}).state != "ready",
                    reason="needs a Windows PC whose sandbox is ready, and a Python that is not the Microsoft Store's")
def test_for_real_a_builders_commands_work_and_stay_inside(tmp_path_factory):
    import shutil
    import tempfile
    root = tempfile.mkdtemp(prefix=".sutra-test-", dir=os.path.expanduser("~"))
    out = os.path.join(root, "run", "out")
    os.makedirs(out)
    with open(os.path.join(root, "secret.txt"), "w") as f:
        f.write("secret")
    try:
        server = McpServer(page_tools.tool_specs(out) + shell_tools.tool_specs(out, os.path.join(root, "shell"), any_host=False))

        def ask(command, **more):
            reply = server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "run_command", "arguments": {"command": command, **more}}})["result"]
            return json.loads(reply["content"][0]["text"])
        shell = next(iter(shell_tools.shells()))
        assert ask("python3 -c \"import sys; open('made.txt','w').write('1'); print(sys.prefix != sys.base_prefix); sys.exit(4)\"") | {"seconds": 0} == {
            "exit": 4, "seconds": 0, "output": "True\r\n", "errors": ""}
        assert open(os.path.join(out, "made.txt")).read() == "1"
        assert ask("cat ../../secret.txt" if shell == "bash" else "Get-Content ../../secret.txt")["output"].strip() == ""
        assert "www" not in ask("python3 -c \"import urllib.request as u; print(u.urlopen('https://www.python.org', timeout=20).url)\"")["output"], "the web was not opened"
    finally:
        shutil.rmtree(root, ignore_errors=True)
    assert not os.path.exists(root)


@pytest.mark.skipif(not sys.platform.startswith("win") or "WindowsApps" in sys.base_prefix or llm.sandbox_state(mock=False, environ={}).state != "ready",
                    reason="needs a Windows PC whose sandbox is ready, and a Python that is not the Microsoft Store's")
def test_for_real_a_server_killed_in_the_middle_of_a_command_leaves_nothing_the_owner_cannot_delete():
    """The dashboard task of 2026-12-20: its call ran past its time, and two folders its test had made private could be opened and deleted by nobody but the sandbox account."""
    import shutil
    import uuid
    root = os.path.join(os.path.expanduser("~"), f".sutra-test-{uuid.uuid4().hex[:8]}")
    out, state = os.path.join(root, "out"), os.path.join(root, "shell")
    os.makedirs(out)
    try:
        server = subprocess.Popen([sys.executable, "-m", "sutra_app.connectors.tools.page_tools", "--commands", state, "--root", out], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        command = "python3 -c \"import os,time; os.mkdir('private',0o700); open('private/x','w').close(); open('ready','w').close(); time.sleep(120)\""
        server.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "run_command", "arguments": {"command": command}}}) + "\n")
        server.stdin.flush()
        until = time.monotonic() + 90
        while not os.path.exists(os.path.join(out, "ready")) and time.monotonic() < until:
            time.sleep(0.2)
        subprocess.run(["taskkill", "/PID", str(server.pid), "/T", "/F"], capture_output=True)
        server.wait(30)
        with pytest.raises(PermissionError):
            os.listdir(os.path.join(out, "private"))
        shell_tools.Commands(out, state, any_host=False).settle()
        assert os.listdir(os.path.join(out, "private")) == ["x"]
    finally:
        shutil.rmtree(root, ignore_errors=True)
    assert not os.path.exists(root)


# ---- D780: every role that gets the command line is told it is its shell ---------------------------------------------------------------

def test_a_call_with_the_command_line_is_told_to_use_it_wherever_its_words_say_bash(tmp_path):
    # The Pulse run of 2026-12-21: Audit's note said "you have Bash", Audit called Bash, was refused, and ran no test.
    from sutra_app.connectors.claude import COMMANDS_NOTE, ClaudeConnector
    from sutra_app.connectors.base import TurnPlan
    from sutra_app.connectors.models import ConnectorConfig, RouteContext
    connector = ClaudeConnector(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work", claude_exe="claude", python=sys.executable))

    def system(**kw):
        argv = connector.build_command(TurnPlan(prompt="u", ctx=RouteContext(), model="sonnet", effort="low", system="Besides Read you have Bash.",
                                                inline_system=True, **kw)).argv
        return argv[argv.index("--system-prompt") + 1]

    told = system(run_tools=grant(tmp_path, commands=True))
    assert told.startswith("Besides Read you have Bash.") and told.endswith(COMMANDS_NOTE) and page_tools.COMMAND_TOOL in COMMANDS_NOTE
    assert system(run_tools=grant(tmp_path)) == system() == "Besides Read you have Bash.", "Bash itself, or no tools: nothing is added"
