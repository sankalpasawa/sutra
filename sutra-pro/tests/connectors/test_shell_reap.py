"""What a builder's shell leaves running is ended after the call, before the sweep (D612 review, finding 1).

`setsid` puts a process outside the call's process group, so the call's `killpg` does not reach it, and macOS has no PID namespace to end it with the sandbox. Such a process can plant a link after the sweep;
`shell_sweep.reap` finds it by the folder it runs in and ends it. (Whatever it plants in the meantime is still never followed: `tests/test_linksafe.py`.)
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from types import SimpleNamespace

import pytest

from sutra_app.connectors import router as router_module
from sutra_app.connectors import shell_sweep
from sutra_app.connectors.shell_sweep import reap, sweep


@pytest.fixture
def area(tmp_path):
    folder = tmp_path / "run" / "out"
    folder.mkdir(parents=True)
    (tmp_path / "secret.txt").write_text("canary", encoding="utf-8")
    return tmp_path, folder


class Orphan:
    """A process the way a shell leaves it: started by a launcher that exits at once and in a session of its own, so it belongs to init or launchd and not to this test (a live child of the host is never
    reaped: it may be a concurrent call of the same run)."""

    def __init__(self, code, cwd):
        launcher = ("import subprocess,sys; p=subprocess.Popen([sys.executable,'-c',%r],cwd=%r,start_new_session=True,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);"
                    "print(p.pid)" % (code, str(cwd)))
        self.pid = int(subprocess.run([sys.executable, "-c", launcher], capture_output=True, text=True, check=True, timeout=20).stdout.strip())

    def alive(self):
        try:
            os.kill(self.pid, 0)
        except OSError:
            return False
        try:                                                           # a zombie is gone for our purpose
            state = subprocess.run(["ps", "-o", "stat=", "-p", str(self.pid)], capture_output=True, text=True, timeout=5).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            return True
        return bool(state) and not state.startswith("Z")

    def gone(self, seconds=10.0):
        end = time.time() + seconds
        while time.time() < end:
            if not self.alive():
                return True
            time.sleep(0.05)
        return False

    def kill(self):
        try:
            os.kill(self.pid, 9)
        except OSError:
            pass


def spawn_child(code, cwd):
    return subprocess.Popen([sys.executable, "-c", code], cwd=str(cwd), start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


SLEEP = "import time; time.sleep(120)"


def test_reap_ends_a_process_that_left_the_calls_group_and_leaves_every_other_alone(area):
    tmp, folder = area
    (folder / "sub").mkdir()
    inside, deeper, elsewhere = Orphan(SLEEP, folder), Orphan(SLEEP, folder / "sub"), Orphan(SLEEP, tmp)
    try:
        time.sleep(0.5)
        killed = reap(str(folder))
        assert {inside.pid, deeper.pid} <= set(killed) and elsewhere.pid not in killed
        assert inside.gone() and deeper.gone()
        assert elsewhere.alive()                                       # another folder: not ours to end
    finally:
        for p in (inside, deeper, elsewhere):
            p.kill()


def test_a_live_child_of_the_host_in_the_folder_is_not_reaped(area):
    """A concurrent builder call of the same run is the host's own child and runs in the same folder: the survivor rule (reparented to init) does not reach it."""
    tmp, folder = area
    child = spawn_child(SLEEP, folder)
    try:
        time.sleep(0.5)
        assert child.pid not in reap(str(folder)) and child.poll() is None
    finally:
        child.kill()
        child.wait()


def test_a_survivor_cannot_plant_a_link_once_reaped_and_a_link_it_planted_before_is_swept(area):
    """The reviewer's order: the call ended, the survivor keeps planting. After reap and sweep nothing is left to plant and nothing is linked."""
    tmp, folder = area
    code = ("import os,time\nwhile True:\n    try:\n        os.symlink(%r, 'index.html')\n    except FileExistsError:\n        pass\n    time.sleep(0.05)\n" % str(tmp / "secret.txt"))
    daemon = Orphan(code, folder)
    try:
        time.sleep(0.5)
        assert (folder / "index.html").is_symlink()
        assert daemon.pid in reap(str(folder)) and daemon.gone()
        assert sweep(str(folder)) == ["index.html"]
        time.sleep(0.4)
        assert os.listdir(folder) == []                                # nothing plants it again
    finally:
        daemon.kill()


def test_reap_never_raises_and_does_nothing_for_a_missing_folder(area, monkeypatch):
    tmp, folder = area
    assert reap(str(tmp / "no-such-folder")) == [] and reap("") == []
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: (_ for _ in ()).throw(RuntimeError("boom")))
    assert reap(str(folder)) == []


def test_reap_refuses_a_folder_that_could_be_the_hosts_own(area, monkeypatch):
    """An empty or relative name resolves to the host's current folder, `/` and the home folder hold everything: none of them is ever a folder to clear."""
    tmp, folder = area
    signalled = []
    monkeypatch.setattr(shell_sweep.os, "kill", lambda pid, sig: signalled.append(pid))
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: {999991: os.getcwd(), 999992: os.path.expanduser("~"), 999993: "/"})
    for bad in ("", ".", "out", os.sep, os.path.expanduser("~"), os.getcwd()[0:0]):
        assert reap(bad) == []
    assert signalled == []


def test_reap_never_signals_the_host_or_its_parents(area, monkeypatch):
    tmp, folder = area
    signalled = []
    monkeypatch.setattr(shell_sweep.os, "kill", lambda pid, sig: signalled.append(pid))
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: {os.getpid(): str(folder), os.getppid(): str(folder), 999991: str(folder)})
    assert reap(str(folder), rounds=1) == [999991] and signalled == [999991]


def test_the_router_reaps_before_it_sweeps_and_again_when_something_was_alive(area, monkeypatch):
    tmp, folder = area
    calls = []
    monkeypatch.setattr(router_module.shell_sweep, "reap", lambda f, **kw: calls.append("reap") or ([4242] if calls.count("reap") == 1 else []))
    monkeypatch.setattr(router_module.shell_sweep, "sweep", lambda f: calls.append("sweep") or [])
    router_module.Router._sweep_after_shell(SimpleNamespace(confined_shell=True, cwd=str(folder)))
    assert calls == ["reap", "sweep", "reap", "sweep"]
    calls.clear()
    router_module.Router._sweep_after_shell(SimpleNamespace(confined_shell=False, cwd=str(folder)))
    assert calls == []                                                 # any other call: nothing is touched
