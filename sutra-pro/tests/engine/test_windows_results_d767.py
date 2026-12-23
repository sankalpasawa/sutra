"""D767: on Windows what the engine runs in the sandbox starts, and its results come back to the owner. Runs j2-20261220-070242-3ba5 and
j2-20261220-084954-22e5: every test ended "could not run" because the engine took the Microsoft Store's Python, whose folder only Windows may open to the
sandbox account. Behind it lay two more faults: a package install whose records nobody but the sandbox account could read, and a real run whose files the
app could not read. The last test is a real launch, on a Windows PC whose sandbox is ready; the others hold each rule on every system."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

import pytest

from sutra_app.engine import j2, llm, runenv, winsandbox, winwrap

OTHER = {"python": "/store/python3.13", "python_version": "3.13.1", "base": "/store"}
OWN = {"python": sys.executable, "python_version": "3.11.9", "base": sys.base_prefix}


def on(monkeypatch, platform, version=(3, 11, 9)):
    """The engine as if it ran on `platform` with a Python of `version`, on a PC whose PATH has a python3.13 first."""
    monkeypatch.delenv("J2_RUN_PYTHON", raising=False)
    monkeypatch.setattr(runenv, "sys", SimpleNamespace(platform=platform, executable=sys.executable, version_info=version))
    monkeypatch.setattr(runenv, "describe", lambda p: OWN if p == sys.executable else OTHER if p == "python3.13" else None)


# ---- which Python --------------------------------------------------------------------------------------------------------------------

# mutation: drop the own_first() line of interpreter() -> red
def test_on_windows_the_engines_own_python_comes_before_one_on_the_path(monkeypatch):
    on(monkeypatch, "win32")
    assert runenv.interpreter() == (OWN, "")


@pytest.mark.parametrize("platform", ["darwin", "linux"])
def test_elsewhere_the_path_comes_first_as_before(monkeypatch, platform):
    on(monkeypatch, platform)
    assert runenv.interpreter() == (OTHER, "")


def test_on_windows_an_engine_of_a_version_not_accepted_still_looks_on_the_path(monkeypatch):
    on(monkeypatch, "win32", (3, 14, 0))
    assert runenv.interpreter() == (OTHER, "")


def test_a_declared_python_still_wins_on_windows(monkeypatch):
    on(monkeypatch, "win32")
    monkeypatch.setenv("J2_RUN_PYTHON", "python3.13")
    assert runenv.interpreter() == (OTHER, "")


# mutation: keep the VERSIONS of interpreters() on Windows -> red: a command that says python3.13 would run as written, with the Python that cannot start
def test_on_windows_a_command_that_names_a_python_of_the_path_runs_with_the_engines_own(monkeypatch, tmp_path):
    on(monkeypatch, "win32")
    name = "python3.13.exe" if os.name == "nt" else "python3.13"
    (tmp_path / name).write_bytes(b"MZ")
    (tmp_path / name).chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path))
    env = j2.form_python_env("python3.13")
    assert env and j2.run_command(["python3.13", "t.py"], env) == [sys.executable, "t.py"]
    on(monkeypatch, "darwin")
    assert j2.form_python_env("python3.13") is None, "elsewhere it is one the engine resolved, and runs as written"


# ---- environments --------------------------------------------------------------------------------------------------------------------

def recorded(monkeypatch, tmp_path, base):
    """The plan of a folder whose environment is installed and recorded as made from `base`."""
    monkeypatch.setenv("J2_DATA_DIR", str(tmp_path / "data"))
    folder = tmp_path / "build"
    folder.mkdir()
    (folder / "requirements.txt").write_text("six==1.17.0\n")
    first = runenv.plan(str(folder))
    py = Path(runenv.env_python(first["dir"]))
    py.parent.mkdir(parents=True)
    py.write_text("")
    Path(first["dir"], runenv.RECORD).write_text(json.dumps({"requirements_sha256": first["hash"], "base": base, "python_version": "3.11.9"}))
    return runenv.plan(str(folder))


# mutation: drop `and made_here(rec)` from plan() -> red
@pytest.mark.parametrize("platform, base, ready", [("win32", "/store", False), ("win32", sys.base_prefix, True), ("darwin", "/older", True)])
def test_an_environment_made_from_another_python_is_made_again_on_windows_only(monkeypatch, tmp_path, platform, base, ready):
    on(monkeypatch, platform)
    plan = recorded(monkeypatch, tmp_path, base)
    assert plan["ready"] is ready
    if not ready:
        assert plan["base"] == OWN and plan["problem"] == "", "and nothing stops making it again"


def test_an_environment_is_made_with_the_real_file_behind_a_linked_base_on_windows(monkeypatch, tmp_path):
    real = tmp_path / "cpython-3.11.18"
    real.mkdir()
    (real / "python.exe").write_bytes(b"MZ")
    d = {"python": str(tmp_path / "link" / "python.exe"), "base": str(real)}
    on(monkeypatch, "win32")
    assert runenv.base_python(d) == os.path.join(os.path.realpath(real), "python.exe")
    assert runenv.base_python({**d, "base": str(tmp_path / "none")}) == d["python"], "no such file: the interpreter as it was found"
    on(monkeypatch, "darwin")
    assert runenv.base_python(d) == d["python"]


# ---- the results come back -----------------------------------------------------------------------------------------------------------

@pytest.fixture
def tools(monkeypatch):
    """Windows' own programs, recorded: whoami answers with a user, icacls with `exit`."""
    calls, state = [], {"exit": 0, "sid": '"pc\\ana","S-1-5-21-1-2-3-1001"\r\n'}

    def run(argv, **kw):
        calls.append([os.path.basename(str(argv[0]).replace("\\", "/")), *argv[1:]])
        return subprocess.CompletedProcess(argv, state["exit"] if "icacls" in str(argv[0]) else 0, stdout=state["sid"], stderr="")
    monkeypatch.setattr(winsandbox, "_USER_SID", [])
    monkeypatch.setattr(winsandbox.subprocess, "run", run)
    return SimpleNamespace(calls=calls, state=state)


def test_the_user_keeps_rights_on_what_is_written_in_the_writable_folders(tools, tmp_path):
    gone = str(tmp_path / "gone")
    assert winsandbox.keep_owner([str(tmp_path), str(tmp_path), gone]) == [str(tmp_path)]
    assert tools.calls == [["whoami.exe", "/user", "/fo", "csv", "/nh"],
                           ["icacls.exe", str(tmp_path), "/grant", "*S-1-5-21-1-2-3-1001:(OI)(CI)F", "*S-1-3-4:(OI)(CI)F", "/inheritance:d", "/Q"]]      # the user, and whoever makes a file on that file: never the sandbox account on others' files, Users or Everyone


def test_rights_that_cannot_be_given_do_not_stop_the_launch(tools, tmp_path, caplog):
    tools.state["exit"] = 5
    assert winsandbox.keep_owner([str(tmp_path)]) == [] and "may stay unreadable" in caplog.text
    tools.state["sid"] = "nothing"
    winsandbox._USER_SID.clear()
    assert winsandbox.keep_owner([str(tmp_path)]) == []


@pytest.mark.parametrize("windows", [True, False])
def test_a_launch_names_its_writable_folders_and_only_those(monkeypatch, tmp_path, windows):
    asked = []
    monkeypatch.setattr(winsandbox, "is_windows", lambda: windows)
    monkeypatch.setattr(winsandbox, "keep_owner", lambda folders: asked.append(list(folders)))
    conf = tmp_path / "conf.json"
    conf.write_text(json.dumps({"filesystem": {"denyRead": [], "allowRead": ["C:/read"], "allowWrite": ["C:/work", "C:/tmp"], "denyWrite": []}}))
    launch = winsandbox.windows_launch(["srt"], str(conf), ["prog"], None, cwd="C:/work", scratch=str(tmp_path), base_env={})
    assert json.loads(Path(launch.cleanup[0]).read_text(encoding="utf-8"))["hand_back"] == ["C:/work", "C:/tmp"]
    assert asked == ([["C:/work", "C:/tmp"]] if windows else [])
    policy = json.loads(conf.read_text())["filesystem"]
    assert policy["allowWrite"] == ["C:/work", "C:/tmp"] and "C:/tmp" not in policy["allowRead"], "the fence itself is not changed"


@pytest.mark.parametrize("code, status", [("pass", 0), ("import sys; sys.exit(7)", 7)])
@pytest.mark.parametrize("fails", [None, OSError("no icacls"), subprocess.TimeoutExpired("icacls", 1)])
def test_the_wrapper_hands_back_after_the_program_and_keeps_its_exit_status(monkeypatch, tmp_path, code, status, fails):
    seen, real = [], subprocess.run

    def run(argv, **kw):
        if "icacls" not in str(argv[0]):
            seen.append("program")
            return real(argv, **kw)
        seen.append(argv[1:])
        if fails:
            raise fails
        return subprocess.CompletedProcess(argv, 5)
    monkeypatch.setattr(winwrap.subprocess, "run", run)
    side = tmp_path / "side.json"
    side.write_text(json.dumps({"v": 1, "argv": [sys.executable, "-c", code], "env": {}, "cwd": None, "hand_back": ["W1", "W2"]}))
    assert winwrap.main(["winwrap.py", str(side)]) == status
    assert seen == ["program", *[[os.path.join(w, "*"), "/reset", "/T", "/C", "/Q", "/L"] for w in ("W1", "W2")]]


def test_the_wrapper_hands_back_when_the_program_cannot_start_and_refuses_folders_that_are_not_paths(monkeypatch, tmp_path):
    back = []
    monkeypatch.setattr(winwrap, "hand_back", back.append)
    side = tmp_path / "side.json"
    doc = {"v": 1, "argv": [str(tmp_path / "none")], "env": {}, "cwd": None, "hand_back": ["W"]}
    side.write_text(json.dumps(doc))
    assert winwrap.main(["w", str(side)]) == winwrap.PROGRAM_NOT_FOUND and back == [["W"]]
    side.write_text(json.dumps({**doc, "hand_back": [1]}))
    assert winwrap.main(["w", str(side)]) == winwrap.COULD_NOT_START


@pytest.mark.parametrize("windows, refused", [(False, ""), (True, ""), (True, "no")])
def test_the_host_takes_back_what_a_stopped_program_left_and_never_raises(monkeypatch, tmp_path, windows, refused):
    asked = []

    def launch(cmd, conf, run, extra=None, *, cwd, scratch):
        asked.append(json.loads(Path(conf).read_text())["filesystem"]["allowWrite"])
        return winsandbox.Launch([str(tmp_path / "no-such-program")], {}, [], refused=refused)
    monkeypatch.setattr(winsandbox, "is_windows", lambda: windows)
    monkeypatch.setattr(llm, "sandbox_cmd", lambda: "srt")
    monkeypatch.setattr(llm, "sandbox_launch", launch)
    folder = tmp_path / "copy"
    folder.mkdir()
    llm.take_back([str(folder), str(tmp_path / "gone"), None], str(tmp_path))
    assert asked == ([[str(folder)]] if windows else []) and [p.name for p in tmp_path.iterdir()] == ["copy"], "its settings file is removed"


# ---- what is asked of Windows, and what a launch that did not start says ---------------------------------------------------------------

# mutation: return list(reads) from askable_reads -> red
def test_a_folder_of_the_system_outside_the_profile_is_not_asked_for(monkeypatch, tmp_path):
    home, mine, system = tmp_path / "home", tmp_path / "mine", tmp_path / "system"
    for folder in (home / "run", mine, system):
        folder.mkdir(parents=True)
    monkeypatch.setattr(winsandbox, "may_change_rights", lambda p: p == str(mine))
    reads = [str(home / "run"), str(home), str(mine), str(system), str(tmp_path / "gone")]
    assert winsandbox.askable_reads(reads, str(home)) == [x for x in reads if x != str(system)], "a refusal inside the profile, and of a missing folder, is still said"


@pytest.mark.skipif(not sys.platform.startswith("win"), reason="asks Windows")
def test_windows_says_whose_rights_this_user_may_change(tmp_path):
    assert winsandbox.may_change_rights(str(tmp_path)) is True
    assert winsandbox.may_change_rights(str(tmp_path / "none")) is False
    if not __import__("ctypes").windll.shell32.IsUserAnAdmin():
        assert winsandbox.may_change_rights(os.environ["SystemRoot"]) is False


@pytest.mark.parametrize("code, err, says", [(103, "No Python at '\"C:\\x\\python.exe'\n", True), (103, "my own exit\n", False), (1, "No Python at home\n", False)])
def test_a_python_the_sandbox_account_cannot_start_is_not_a_failed_test(code, err, says):
    assert ("could not start" in winsandbox.launch_failure(code, err)) is says


# ---- for real, on a Windows PC whose sandbox is set up ---------------------------------------------------------------------------------

PROGRAM = """import os, tempfile
open('plain.txt', 'w').write('1')
os.mkdir('private', 0o700)
open(os.path.join(tempfile.mkdtemp(dir='private'), 'deep.txt'), 'w').write('2')
try:
    open(os.environ['CANARY']).read()
    print('FENCE BROKEN')
except OSError:
    print('fence held')
"""


needs_the_sandbox = pytest.mark.skipif(not sys.platform.startswith("win") or "WindowsApps" in sys.base_prefix or llm.sandbox_state(mock=False, environ={}).state != "ready", 
                    reason="needs a Windows PC whose sandbox is ready, and a Python that is not the Microsoft Store's")


# mutation: drop P259's take_back from sandbox_rerun or real_run -> red
@needs_the_sandbox
def test_for_real_a_program_stopped_at_its_time_limit_leaves_nothing_nobody_can_remove(monkeypatch):
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)
    monkeypatch.delenv("J2_RUN_PYTHON", raising=False)
    root = Path(tempfile.mkdtemp(prefix=".sutra-test-", dir=os.path.expanduser("~")))
    try:
        build, plan = root / "build", root / "plan"
        build.mkdir(), plan.mkdir()
        (build / "hangs.py").write_text("import os, tempfile, time\nos.mkdir('private', 0o700)\nopen('private/x.txt', 'w').write('1')\ntempfile.mkdtemp()\ntime.sleep(600)\n")
        test = j2.sandbox_rerun(str(build), ["python3", "{target}"], "hangs.py", 25)
        assert test["pass"] is False and "was stopped" in test["evidence"], test
        assert sorted(p.name for p in root.iterdir()) == ["build", "plan"], "the copy, its temp folder and the settings files are gone"
        ran = j2.real_run(str(build), {"command": ["python3", "hangs.py"], "folder": str(plan), "hosts": []}, 25)
        assert "was stopped" in ran["evidence"] and (plan / "private" / "x.txt").read_text() == "1", ran
    finally:
        shutil.rmtree(root, ignore_errors=True)
    assert not root.exists()


@needs_the_sandbox
def test_for_real_a_run_and_a_test_start_and_their_files_come_back(monkeypatch):
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)
    monkeypatch.delenv("J2_RUN_PYTHON", raising=False)
    root = Path(tempfile.mkdtemp(prefix=".sutra-test-", dir=os.path.expanduser("~")))      # private and in the profile, as a run folder is
    try:
        (root / "canary.txt").write_text("secret")
        build, plan = root / "build", root / "plan"
        build.mkdir(), plan.mkdir()
        (build / "go.py").write_text(PROGRAM)
        (build / "test_t.py").write_text("import os\nos.mkdir('made', 0o700)\nopen('made/x.txt', 'w').write('1')\n")
        ran = j2.real_run(str(build), {"command": ["python3", "go.py"], "folder": str(plan), "hosts": [], "settings": {"CANARY": str(root / "canary.txt")}}, 200)
        assert ran["ran"] and ran["exit"] == 0 and "fence held" in ran["output"], ran
        assert sorted(p.read_text() for p in plan.rglob("*.txt")) == ["1", "2"]
        shutil.copytree(plan, root / "copy")
        test = j2.sandbox_rerun(str(build), ["python3", "{target}"], "test_t.py", 200)
        assert test["pass"] is True, test
        assert not [p.name for p in root.iterdir() if p.name.startswith(".rerun")], "the copy a test ran in is removed"
    finally:
        shutil.rmtree(root, ignore_errors=True)
    assert not root.exists()


def test_a_pip_that_stands_still_says_where(tmp_path):
    """The launch line the sandbox gets is pip itself with its own arguments, and a pip that has not ended when it should leaves the line its main thread stood at."""
    import os
    import subprocess
    import sys

    from sutra_app.engine import runenv
    (tmp_path / "pip").mkdir()
    (tmp_path / "pip" / "__init__.py").write_text("", encoding="utf-8")
    (tmp_path / "pip" / "__main__.py").write_text("import sys, time\nprint(sys.argv[1:], flush=True)\nif 'slow' in sys.argv:\n    time.sleep(2.5)\n", encoding="utf-8")

    def pip(seconds, *args):
        return subprocess.run([sys.executable, "-c", runenv.PIP, str(seconds), *args], capture_output=True, text=True, timeout=60, cwd=tmp_path,
                              env={**os.environ, "PYTHONPATH": str(tmp_path)})
    got = pip(60, "install", "-r", "x.txt")
    assert (got.returncode, got.stdout.strip(), got.stderr) == (0, "['install', '-r', 'x.txt']", "")
    got = pip(1, "install", "slow")
    assert got.returncode == 0 and "__main__.py" in runenv.stood_at(got.stderr) and "line 4" in runenv.stood_at(got.stderr), got.stderr
    assert runenv.stood_at("ERROR: no such package") == ""


# mutation: leave OWNER_RIGHTS out of keep_owner -> red: access denied, and mkdtemp never ends
@pytest.mark.skipif(not sys.platform.startswith("win") or "WindowsApps" in sys.base_prefix or llm.sandbox_state(mock=False, environ={}).state != "ready",
                    reason="needs a Windows PC whose sandbox is ready, and a Python that is not the Microsoft Store's")
def test_for_real_a_program_makes_private_folders_in_a_folder_that_is_not_private_itself():
    """pip's first act is `tempfile.mkdtemp`. Below a folder that only inherits its rights from the home folder it was refused, and tried the next name without end."""
    import shutil
    import uuid
    root = os.path.join(os.path.expanduser("~"), f".sutra-test-{uuid.uuid4().hex[:8]}")
    out, own = os.path.join(root, "out"), os.path.join(root, "own")
    os.makedirs(out), os.makedirs(own)      # not mkdtemp: that one is private, and hid this
    conf = os.path.join(own, "conf.json")
    try:
        with open(conf, "w", encoding="utf-8") as f:
            json.dump({"network": {"allowedDomains": [], "deniedDomains": []}, "filesystem": {"denyRead": ["~"], "allowRead": [out], "allowWrite": [out], "denyWrite": []}}, f)
        launch = llm.sandbox_launch(llm.sandbox_cmd(), conf, [sys.executable, "-c", "import os; os.mkdir('private', 0o700); open('private/x', 'w').close(); print('made')"], None, cwd=out, scratch=own)
        done = subprocess.run(launch.argv, cwd=out, env=launch.env, capture_output=True, text=True, timeout=120)
        assert (done.returncode, done.stdout.strip()) == (0, "made"), done.stderr
        assert os.listdir(os.path.join(out, "private")) == ["x"], "and the user reads what it made"
    finally:
        shutil.rmtree(root, ignore_errors=True)
    assert not os.path.exists(root)
