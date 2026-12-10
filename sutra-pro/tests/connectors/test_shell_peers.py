"""The shell is off wherever a sandboxed program can read the environment of a process outside the sandbox (D612, review round 9): the owner's other programs keep keys there.

The app does not go by the name of the system: it plants a made-up value in a process of its own and reads that process from inside a sandbox (`shell_gate.peers_hidden`). Every doubt is a no.
"""
from __future__ import annotations

import os
import sys

import pytest

from sutra_app.connectors import shell_gate
from sutra_app.connectors.shell_gate import closed_by_host, facts_from_host, peers_hidden
from sutra_app.connectors.shell_settings import CLI_KEYS
from sutra_app.engine.port import ToolGrant


@pytest.fixture(autouse=True)
def forget():
    shell_gate._PEERS.clear()
    yield
    shell_gate._PEERS.clear()


class Reader:
    """Stands for the program runner: what the reader outside any sandbox prints, and what it prints inside one."""

    def __init__(self, outside="seen\n", inside="hidden\n"):
        self.outside, self.inside, self.ran = outside, inside, []

    def __call__(self, argv, env=None):
        self.ran.append(argv)
        return self.inside if os.path.basename(argv[0]) in ("sandbox-exec", "bwrap") else self.outside


WHICH = {"bwrap": "/usr/bin/bwrap"}.get
posix = pytest.mark.skipif(sys.platform == "win32", reason="the probe starts a process with a one-name environment; no shell is offered on Windows and nothing is probed there")


@posix
@pytest.mark.parametrize("platform", ["darwin", "linux"])
def test_hidden_only_when_the_read_outside_worked_and_the_read_inside_a_sandbox_did_not_see_it(platform):
    reader = Reader()
    assert peers_hidden(platform, reader, WHICH) is True
    control, inside = reader.ran
    assert control[0] == sys.executable and inside[0].endswith("sandbox-exec" if platform == "darwin" else "bwrap")
    assert inside[-len(control):] == control, "the same read, of the same planted process, inside the sandbox"


@pytest.mark.parametrize("outside, inside", [
    ("seen\n", "seen\n"),          # the finding: the sandboxed program reads it
    ("seen\n", ""),                # the sandboxed read did not run (or failed): no answer is not "hidden"
    ("seen\n", "hidden or not\n"),
    ("hidden\n", "hidden\n"),      # the control cannot see it either: "hidden" inside shows nothing
    ("", "hidden\n"),
])
@pytest.mark.parametrize("platform", ["darwin", "linux"])
def test_every_doubt_is_a_no(platform, outside, inside):
    assert peers_hidden(platform, Reader(outside, inside), WHICH) is False


def test_no_sandbox_to_try_it_in_and_a_runner_that_raises_are_a_no():
    reader = Reader()
    assert peers_hidden("freebsd", reader, WHICH) is False and peers_hidden("win32", reader, WHICH) is False
    assert peers_hidden("linux", reader, lambda name: None) is False and reader.ran == []

    def broken(argv, env=None):
        raise RuntimeError("cannot run")
    assert peers_hidden("darwin", broken, WHICH) is False


@posix
def test_the_value_is_planted_in_a_process_of_its_own_that_is_alive_while_it_is_read_and_gone_after():
    seen = {}

    def reader(argv, env=None):
        pid, mark = int(argv[-2]), argv[-1]
        os.kill(pid, 0)      # alive
        seen.setdefault("marks", set()).add(mark)
        seen["pid"] = pid
        return "hidden\n" if argv[0].endswith("sandbox-exec") else "seen\n"
    assert peers_hidden("darwin", reader, WHICH) is True
    assert seen["pid"] != os.getpid() and len(seen["marks"]) == 1 and len(next(iter(seen["marks"]))) >= 32
    with pytest.raises(ProcessLookupError):
        os.kill(seen["pid"], 0)


@posix
def test_an_answer_stands_for_a_while_and_is_then_asked_again(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(shell_gate, "_now", lambda: clock[0])
    reader = Reader()
    assert peers_hidden("darwin", reader, WHICH) is True
    reader.inside = "seen\n"
    clock[0] += shell_gate._STANDS_S[True] - 1
    assert peers_hidden("darwin", reader, WHICH) is True and len(reader.ran) == 2
    clock[0] += 2
    assert peers_hidden("darwin", reader, WHICH) is False and len(reader.ran) == 4


@posix
def test_the_real_probe_reads_the_planted_process_outside_a_sandbox():
    """The real reader on this machine: it sees a planted value when nothing stands in the way, so its "hidden" means something."""
    platform = "linux" if sys.platform.startswith("linux") else sys.platform
    results = []

    def real(argv, env=None):
        results.append((argv[0], shell_gate._capture(argv, env).strip()))
        return results[-1][1] + "\n"
    answer = peers_hidden(platform, real)
    if not results:
        pytest.skip("no sandbox to try it in")
    assert results[0][1] == "seen", results
    assert answer is (len(results) == 2 and results[1][1] == "hidden"), results


def grant(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return ToolGrant(tools=("Read", "Bash"), allow=("Read", "Bash"), cwd=os.path.realpath(root / "out"), root=os.path.realpath(root), usd=1, log_chars=5, sandbox=True, sandbox_ready=True)


@pytest.fixture
def mac_backend(monkeypatch):
    """The gate's look for macOS's `sandbox-exec` says it is there, whatever machine the test runs on (the program run is a stand-in): without it `backend_starts("darwin")` is False on Linux and nothing is asked."""
    real = os.path.exists
    monkeypatch.setattr(shell_gate.os.path, "exists", lambda path: True if path == "/usr/bin/sandbox-exec" else real(path))


BACKENDS = {"darwin": lambda name: None, "linux": lambda name: "/usr/bin/" + name}      # what `which` finds: Linux's backend is bubblewrap and socat


@pytest.mark.parametrize("platform", ["darwin", "linux"])
def test_the_gate_and_the_connectors_second_look_both_ask(tmp_path, mac_backend, platform):
    here = grant(tmp_path)
    assert closed_by_host(here, {}, platform, peers=lambda p: False) == "process_env_readable"
    assert closed_by_host(here, {}, platform, peers=lambda p: True) in ("", "managed_policy")
    asked = []
    look = {"exe": "", "keys": CLI_KEYS, "environ": {}, "platform": platform, "run": lambda argv: 0, "which": BACKENDS[platform]}
    facts = facts_from_host(**look, peers=lambda p: asked.append(p) or True)
    assert facts.peers_hidden is True and asked == [platform]
    assert facts_from_host(**look, peers=lambda p: False).peers_hidden is False


def test_without_a_stand_in_they_use_the_real_probe(tmp_path, monkeypatch, mac_backend):
    asked = []
    monkeypatch.setattr(shell_gate, "peers_hidden", lambda platform: asked.append(platform) or False)
    assert closed_by_host(grant(tmp_path), {}, "darwin") == "process_env_readable"
    assert facts_from_host(exe="", keys=CLI_KEYS, environ={}, platform="darwin", run=lambda argv: 0).peers_hidden is False
    assert asked == ["darwin", "darwin"]


def test_nothing_is_started_for_a_shell_that_is_closed_anyway(tmp_path, mac_backend):
    def never(platform):
        raise AssertionError("asked for a shell that is off")
    assert closed_by_host(grant(tmp_path), {shell_gate.ENV_SWITCH: "0"}, "darwin", peers=never) == "kill_switch"
    assert facts_from_host(exe="", keys=CLI_KEYS, environ={shell_gate.ENV_SWITCH: "0"}, platform="darwin", run=lambda argv: 0, peers=never).peers_hidden is False
    assert facts_from_host(exe="", keys=CLI_KEYS, environ={}, platform="darwin", run=lambda argv: 1, peers=never).peers_hidden is False      # no backend


@posix
def test_the_real_reader_gives_no_answer_for_a_process_that_does_not_exist():
    """A read that failed for any reason but a refusal must not count as "hidden": the reader ends with no answer, which closes the gate."""
    import subprocess

    gone = subprocess.Popen([sys.executable, "-c", "pass"])
    gone.wait()
    done = subprocess.run([sys.executable, "-I", "-c", shell_gate._PEER_READER, str(gone.pid), "0" * 32], capture_output=True, text=True, timeout=30)
    assert done.stdout.strip() == "" and done.returncode == 2, (done.returncode, done.stdout, done.stderr[-300:])
