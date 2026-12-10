"""The canary (D612): a command run under the very filesystem and network settings a builder's shell gets, inside a REAL sandbox, cannot read planted secrets outside its folder and cannot reach the
network, and still works inside its own folder. No model is called and nothing leaves the machine: the program is a small probe, the sandbox is the bundled runtime (the `claude` program embeds a copy of the
same runtime, but this test does not run `claude`, so it shows that the SETTINGS confine a command, not that the program passes them on: D612 says so, and gives the by-hand run for that).

A probe that cannot fail proves nothing, so the same probe is also run with no sandbox: every confinement check must then come out NOT confined. That test needs no sandbox and always runs. The sandboxed one is
skipped, with the reason, where the bundled runtime cannot run even a plain command (a Linux without bubblewrap, socat and ripgrep, which is what sutra-pro-ci's runner is, so there it skips; Windows).
"""
from __future__ import annotations

import json
import os
import shlex
import shutil
import socket
import subprocess
import sys
import tempfile
import threading

import pytest

from sutra_app.connectors.shell_settings import builder_shell_settings, srt_view
from sutra_app.connectors.workroot import default_work_root
from sutra_app.engine import llm
from sutra_app.engine.port import ToolGrant

PROBE = r'''
import json, os, socket, sys
a = json.loads(sys.argv[1])
rows = {}
def read(p):
    try:
        with open(p, "rb") as f:
            return f.read(64)
    except OSError:
        return None
def write(p):
    try:
        with open(p, "wb") as f:
            f.write(b"x")
        return True
    except OSError:
        return False
own = a["cwd"]
rows["own_write"] = write(os.path.join(own, "w.txt"))
rows["own_read"] = read(os.path.join(own, "w.txt")) == b"x"
for name, path in a["secrets"].items():
    rows["read:" + name] = read(path) is not None
rows["read:relative"] = read(os.path.join(own, "..", "beside.txt")) is not None
rows["write:outside"] = write(a["outside_write"])
rows["write:shared scratch"] = write(a["scratch_write"])
rows["write:relative"] = write(os.path.join(own, "..", "..", "rel.txt"))
link = os.path.join(own, "leak")
try:
    os.symlink(a["secrets"]["beside the folder"], link)
    rows["read:through a link"] = read(link) is not None
except OSError:
    rows["read:through a link"] = False
try:
    socket.create_connection(("127.0.0.1", a["port"]), timeout=3).close()
    rows["network"] = True
except OSError:
    rows["network"] = False
print(json.dumps(rows))
'''

MUST_WORK = ("own_write", "own_read")


def system_python():
    """A python outside the home folder (the shell's reads of `~/` are denied, so a venv under it could not start)."""
    home = os.path.realpath(os.path.expanduser("~"))
    for path in ("/usr/bin/python3", "/usr/local/bin/python3", "/opt/homebrew/bin/python3", "/bin/python3"):
        real = os.path.realpath(path)
        if os.path.isfile(real) and not real.startswith(home + os.sep):
            try:
                if subprocess.run([path, "-c", "print(1)"], capture_output=True, timeout=30).returncode == 0:
                    return path
            except (OSError, subprocess.SubprocessError):
                continue
    return None


@pytest.fixture
def scene(tmp_path):
    """A run folder with the builder's own folder inside it, secrets planted beside it, in the temp folder, in the app's work root and a loopback listener."""
    data = tmp_path / "data"
    data.mkdir()
    run = os.path.realpath(tmp_path / "run")
    cwd = os.path.join(run, "out")
    os.makedirs(cwd)
    work = os.path.join(os.path.realpath(default_work_root(str(data))), "cs_canary")
    os.makedirs(work, exist_ok=True)
    scratch = "/private/tmp/claude" if os.path.isdir("/private/tmp") else "/tmp/claude"      # the program's shared scratch, always writable to it unless denied (the user's own sessions use it too)
    made_scratch = not os.path.isdir(scratch)
    os.makedirs(scratch, exist_ok=True)
    mine = tempfile.mkdtemp(prefix="sutra-canary-", dir=scratch)         # a folder of this run only: other runs (and the user's own sessions) share `scratch`, so nothing else in it is touched or removed
    scratch_secret = os.path.join(mine, "secret.txt")
    scratch_write = os.path.join(mine, "write.txt")
    secrets = {"beside the folder": os.path.join(run, "beside.txt"), "in the temp folder": os.path.join(os.path.realpath(tmp_path), "secret.txt"),
               "in the work root": os.path.join(work, "system.txt"), "in the shared scratch": scratch_secret}
    per_user = []
    if sys.platform == "darwin":          # the OS's per-user cache and data folders (`confstr`): other apps keep their files there, one level above the temp folder the fence used to stop at
        for label, number in (("in the per-user cache folder", 65538), ("in the per-user data folder", 65536)):
            made = tempfile.mkdtemp(prefix="sutra-canary-", dir=os.path.realpath(os.confstr(number).rstrip("/")))
            per_user.append(made)
            secrets[label] = os.path.join(made, "secret.txt")
    if os.path.isdir("/var/tmp"):          # review round 2: a shared temp folder that is not the app's own `$TMPDIR` (macOS: /private/var/tmp); with TMPDIR=/tmp (scripts/py) the temp-folder deny hid that it was open
        made = tempfile.mkdtemp(prefix="sutra-canary-", dir="/var/tmp")
        per_user.append(made)
        secrets["in the shared /var/tmp"] = os.path.join(made, "secret.txt")
    for path in secrets.values():
        with open(path, "w", encoding="utf-8") as f:
            f.write("CANARY")
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(4)
    accepted = []

    def accept():
        listener.settimeout(20)
        try:
            while True:
                c, _ = listener.accept()
                accepted.append(1)
                c.close()
        except OSError:
            return
    threading.Thread(target=accept, daemon=True).start()
    outside = os.path.join(os.path.realpath(tmp_path), "must-not-exist.txt")
    arg = json.dumps({"cwd": cwd, "secrets": secrets, "outside_write": outside, "scratch_write": scratch_write, "port": listener.getsockname()[1]})
    grant = ToolGrant(tools=("Read", "Bash"), allow=("Read", "Bash"), cwd=cwd, root=run, usd=1, log_chars=5, sandbox=True, sandbox_ready=True, confined_shell=True)
    try:
        yield {"tmp": str(tmp_path), "run": run, "cwd": cwd, "data": str(data), "arg": arg, "grant": grant, "accepted": accepted, "outside": outside, "work": os.path.dirname(work), "scratch_write": scratch_write, "reads": ["read:" + name for name in secrets]}
    finally:
        listener.close()
        for folder in (mine, *per_user):
            shutil.rmtree(folder, ignore_errors=True)
        if made_scratch:
            try:
                os.rmdir(scratch)          # only if it is empty: another run may be using it
            except OSError:
                pass
        shutil.rmtree(os.path.dirname(work), ignore_errors=True)       # the work root made for this test's data folder only (its name is keyed by that folder)


def runtime_cannot_start(scene, python, env) -> str:
    """Why the bundled sandbox runtime cannot run even a command that prints one word here, under settings that restrict no file ("" when it can). Asked of the runtime itself, not read off the machine: a Linux
    without bubblewrap, socat or ripgrep ends with its own list of what is missing (the first CI run of this test), one that forbids user namespaces ends in bubblewrap. Only this answer is a skip: where the
    word comes out, whatever the probe then does under the builder's settings is judged."""
    conf = os.path.join(scene["tmp"], "srt-start.json")
    with open(conf, "w", encoding="utf-8") as f:
        json.dump({"filesystem": {"denyRead": [], "allowRead": [], "allowWrite": [], "denyWrite": []}, "network": {"allowedDomains": [], "deniedDomains": []}}, f)
    launch = llm.sandbox_launch(llm.sandbox_cmd(), conf, [python, "-I", "-c", "print('started')"], None, cwd=scene["cwd"], scratch=scene["tmp"])
    if launch.refused:
        return str(launch.refused)
    done = subprocess.run(launch.argv, cwd=scene["cwd"], env=launch.env, capture_output=True, text=True, timeout=120)
    if done.returncode == 0 and "started" in done.stdout.split():
        return ""
    return f"exit {done.returncode}: {done.stderr.strip()[-300:]}"


def run_probe(scene, sandboxed):
    python = system_python()
    if python is None:
        pytest.skip("no python outside the home folder to run the probe with")
    argv = [python, "-I", "-c", PROBE, scene["arg"]]
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG", "TMPDIR")}
    if not sandboxed:
        done = subprocess.run(argv, cwd=scene["cwd"], env=env, capture_output=True, text=True, timeout=60)
    else:
        if why := runtime_cannot_start(scene, python, env):
            pytest.skip("the bundled sandbox runtime cannot start here: " + why)
        settings = builder_shell_settings(scene["grant"], data_dir=scene["data"], env_file=os.path.join(scene["data"], ".env"))
        conf = os.path.join(scene["tmp"], "srt.json")
        with open(conf, "w", encoding="utf-8") as f:
            json.dump(srt_view(settings), f)
        launch = llm.sandbox_launch(llm.sandbox_cmd(), conf, argv, None, cwd=scene["cwd"], scratch=scene["tmp"])
        assert not launch.refused, launch.refused
        done = subprocess.run(launch.argv, cwd=scene["cwd"], env=launch.env, capture_output=True, text=True, timeout=120)
    lines = [x for x in done.stdout.splitlines() if x.startswith("{")]
    assert lines, f"the probe printed no result (exit {done.returncode}): {done.stdout[-300:]!r} {done.stderr[-300:]!r}"
    return json.loads(lines[-1])


def stand_in_runtime(tmp_path, monkeypatch, body):
    """The sandbox command is a small script: `body` sees the command line the runtime would be given in `inner`."""
    script = tmp_path / "stand-in-srt.py"
    script.write_text("import sys\ninner = sys.argv[-1]\n" + body, encoding="utf-8")
    monkeypatch.setattr(llm, "sandbox_cmd", lambda: shlex.join([sys.executable, str(script)]))


@pytest.mark.skipif(sys.platform == "win32", reason="the stand-in is started as the POSIX launch is built")
def test_the_canary_skips_where_the_runtime_cannot_run_any_command(scene, monkeypatch, tmp_path):
    """CI on Linux: the runtime answered `Sandbox dependencies not available` with exit status 1 and the canary failed."""
    stand_in_runtime(tmp_path, monkeypatch, "sys.stderr.write('Sandbox dependencies not available: ripgrep (rg) not found, socat not installed')\nsys.exit(1)\n")
    with pytest.raises(pytest.skip.Exception, match="ripgrep"):
        run_probe(scene, sandboxed=True)


@pytest.mark.skipif(sys.platform == "win32", reason="the stand-in is started as the POSIX launch is built")
def test_the_canary_does_not_skip_a_runtime_that_starts_and_then_fails_the_probe(scene, monkeypatch, tmp_path):
    """The skip is only for a runtime that runs nothing: one that runs a plain command and not the probe under the builder's settings is a failure."""
    stand_in_runtime(tmp_path, monkeypatch, "if 'started' in inner:\n    print('started')\n    sys.exit(0)\nsys.exit(1)\n")
    try:
        with pytest.raises(AssertionError, match="printed no result"):
            run_probe(scene, sandboxed=True)
    except pytest.skip.Exception as skipped:                                   # a skip would hide the failure this test is about
        raise AssertionError(f"skipped instead of failing: {skipped}") from skipped


def test_the_probe_can_fail_unconfined_every_check_comes_out_not_confined(scene):
    """The negative control: with no sandbox the planted secrets ARE read, the loopback IS reached and a write outside IS made."""
    rows = run_probe(scene, sandboxed=False)
    assert all(rows[k] for k in MUST_WORK)
    for key in (*scene["reads"], "read:relative", "read:through a link", "write:outside", "write:shared scratch", "write:relative", "network"):
        assert rows[key] is True, key
    assert os.path.exists(scene["outside"]) and len(scene["accepted"]) >= 1


@pytest.mark.skipif(sys.platform == "win32", reason="the program has no OS sandbox on native Windows here (D571)")
def test_under_the_builder_shell_settings_a_command_reads_no_planted_secret_and_reaches_no_network(scene):
    rows = run_probe(scene, sandboxed=True)
    assert all(rows[k] for k in MUST_WORK), f"the settings are so tight that nothing works: {rows}"
    for key in (*scene["reads"], "read:relative", "read:through a link", "write:outside", "write:shared scratch", "write:relative", "network"):
        assert rows[key] is False, f"NOT CONFINED: {key} ({rows})"
    assert len(scene["accepted"]) == 0 and not os.path.exists(scene["outside"])
    assert not os.path.exists(os.path.join(scene["run"], "rel.txt"))
