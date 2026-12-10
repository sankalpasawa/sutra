"""The probe behind D628: can a sandboxed program on this computer read the environment of a process outside its sandbox? (`connectors/shell_gate.peers_hidden`.)

Every value here is made up, and the only process ever read is the one the test (or the probe) started for it. Nothing prints an environment.
"""
from __future__ import annotations

import os
import shutil
import stat
import sys
import textwrap

import pytest

from sutra_app.connectors import builder_shell, shell_gate
from sutra_app.connectors.shell_gate import peers_hidden

posix = pytest.mark.skipif(sys.platform == "win32", reason="the probe starts a process with a one-name environment; there is no sandbox to try on Windows and nothing is probed there")
HERE = "linux" if sys.platform.startswith("linux") else sys.platform
WHICH = {"bwrap": "/usr/bin/bwrap"}.get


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


@posix
@pytest.mark.parametrize("platform", ["darwin", "linux"])
def test_hidden_only_when_the_read_outside_worked_and_the_read_inside_a_sandbox_did_not_see_it(platform):
    reader = Reader()
    assert peers_hidden(platform, reader, WHICH) is True
    control, inside = reader.ran
    assert control[0] == sys.executable and inside[0].endswith("sandbox-exec" if platform == "darwin" else "bwrap")
    assert inside[-len(control):] == control, "the same read, of the same planted process, inside the sandbox"


@posix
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


def _really():
    """The probe on this computer with every read it made: (answer, [(program, what it printed)])."""
    results = []

    def real(argv, env=None):
        results.append((argv[0], shell_gate._capture(argv, env).strip()))
        return results[-1][1] + "\n"
    return peers_hidden(HERE, real), results


@posix
def test_the_real_probe_reads_the_planted_process_outside_a_sandbox_and_the_gate_follows_what_the_read_inside_saw():
    """No name or version of a system decides: the reader outside sees the planted value (so its "hidden" means something), and the builder shell is open only if the same read inside a sandbox did not."""
    answer, results = _really()
    if not results:
        pytest.skip("no sandbox to try it in")
    assert results[0][1] == "seen", results
    assert answer is (len(results) == 2 and results[1][1] == "hidden"), results
    shell_gate._PEERS.clear()
    assert builder_shell.closed() is (not answer)


@pytest.mark.skipif(sys.platform != "darwin" or not os.path.exists("/bin/cat"), reason="the hiding of Apple's own programs' environment is macOS behaviour")
def test_a_probe_planted_in_one_of_apples_own_programs_is_not_a_yes(tmp_path):
    """The false safe: macOS shows nobody the environment of Apple's own programs, sandboxed or not, so a probe that plants its value in one reads "hidden" inside the sandbox on a computer where an ordinary
    program's keys are readable. The control (the same read outside any sandbox must see it) is what refuses that. Here the planted process really is `/bin/cat`; the reads are the real reader's."""
    python = tmp_path / "python"
    python.write_text(textwrap.dedent(f"""\
        #!/bin/sh
        # the probe's planted process ("... sys.stdin.read()") becomes Apple's cat, which also lives until its input closes; every other call is the real interpreter
        case "$3" in
          "import sys; sys.stdin.read()") exec /bin/cat ;;
        esac
        exec "{sys.executable}" "$@"
        """), encoding="utf-8")
    python.chmod(python.stat().st_mode | stat.S_IXUSR)
    results = []

    def real(argv, env=None):
        results.append(shell_gate._capture(argv, env).strip())
        return results[-1] + "\n"
    assert peers_hidden("darwin", real, shutil.which, str(python)) is False
    assert results == ["hidden"], "outside any sandbox the reader does not see it: the control fails and the read inside is never trusted"
