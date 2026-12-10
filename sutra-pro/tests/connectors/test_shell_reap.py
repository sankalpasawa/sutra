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
    monkeypatch.setattr(router_module.shell_sweep, "sweep", lambda f, *a, **kw: calls.append("sweep") or [])
    router_module.Router._sweep_after_shell(SimpleNamespace(confined_shell=True, cwd=str(folder)))
    assert calls == ["reap", "sweep", "reap", "sweep"]
    calls.clear()
    router_module.Router._sweep_after_shell(SimpleNamespace(confined_shell=False, cwd=str(folder)))
    assert calls == []                                                 # any other call: nothing is touched


# ---- review round 2: what reap signals, and how hard ---------------------------------------------------------------------------------------

import signal
import subprocess as _subprocess


def record_kills(monkeypatch):
    sent = []
    monkeypatch.setattr(shell_sweep.os, "kill", lambda pid, sig: sent.append((pid, sig)))
    return sent


def test_reap_signals_with_sigkill_and_nothing_weaker(area, monkeypatch):
    """SIGTERM can be caught or ignored by the very process the shell left behind."""
    tmp, folder = area
    sent = record_kills(monkeypatch)
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: {999991: str(folder)})
    assert reap(str(folder), rounds=1) == [999991] and sent == [(999991, signal.SIGKILL)]


def test_reap_of_one_folder_never_signals_a_process_in_a_sibling_whose_name_starts_the_same(tmp_path, monkeypatch):
    """Reaping `w-1` must not end a process of `w-10` (a concurrent step's folder): the 'inside' test needs the path separator."""
    one, ten = tmp_path / "w-1", tmp_path / "w-10"
    (one / "sub").mkdir(parents=True)
    ten.mkdir()
    sent = record_kills(monkeypatch)
    real = os.path.realpath
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: {999991: real(ten), 999992: real(one / "sub"), 999993: real(one), 999994: real(ten / "x")})
    assert reap(str(one), rounds=1) == [999992, 999993] and [pid for pid, _ in sent] == [999992, 999993]


def test_reap_ends_nothing_when_the_process_table_cannot_be_read(area, monkeypatch):
    """Without the table the host's own live children cannot be told from a survivor, so the whole attempt ends before the first signal (the `ps` call must be checked)."""
    tmp, folder = area
    sent = record_kills(monkeypatch)
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: {999991: str(folder)})

    def ps_fails(argv, **kw):
        if kw.get("check"):
            raise _subprocess.CalledProcessError(1, argv)
        return _subprocess.CompletedProcess(argv, 1, "", "")
    monkeypatch.setattr(shell_sweep.subprocess, "run", ps_fails)
    assert reap(str(folder)) == [] and sent == []


def test_reap_goes_on_for_three_rounds_because_a_process_can_fork_before_it_dies(area, monkeypatch):
    tmp, folder = area
    sent = record_kills(monkeypatch)
    rounds = iter([{999991: str(folder)}, {999992: str(folder)}, {999993: str(folder)}, {999994: str(folder)}])
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: next(rounds, {}))
    assert reap(str(folder)) == [999991, 999992, 999993]              # the default is three rounds: a fourth is never asked for
    assert reap(str(folder), rounds=1) == [999994]


def test_reap_stops_as_soon_as_a_round_finds_nothing(area, monkeypatch):
    tmp, folder = area
    record_kills(monkeypatch)
    asked = []
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: asked.append(1) or {})
    assert reap(str(folder)) == [] and len(asked) == 1


def test_reap_never_signals_process_zero_or_one(area, monkeypatch):
    """Whatever a process table says, init or launchd (pid 1) and pid 0 are not a survivor of a shell: a detached test run has pid 1 as its parent."""
    tmp, folder = area
    sent = record_kills(monkeypatch)
    monkeypatch.setattr(shell_sweep, "_cwd_of_processes", lambda: {0: str(folder), 1: str(folder), 999991: str(folder)})
    assert reap(str(folder), rounds=1) == [999991] and [pid for pid, _ in sent] == [999991]


def test_the_router_sweeps_the_folder_without_a_byte_limit(area, monkeypatch):
    tmp, folder = area
    seen = []
    monkeypatch.setattr(router_module.shell_sweep, "reap", lambda f, **kw: [])
    monkeypatch.setattr(router_module.shell_sweep, "sweep", lambda f, *a, **kw: seen.append((f, a, kw)) or [])
    router_module.Router._sweep_after_shell(SimpleNamespace(confined_shell=True, cwd=str(folder), max_bytes=1234))
    assert seen == [(str(folder), (), {"itself": True})]      # no byte limit by position or by name; the folder's own name is never resolved
