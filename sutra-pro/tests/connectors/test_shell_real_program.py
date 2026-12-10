"""A builder's command through the REAL `claude` program, with the argv, settings and environment the app builds (D612, review round 9; a stand-in for the API on the loopback address, no model, no key: see
`real_program.py`). Skipped where the program or the platform's sandbox backend is not there (so also in CI): what runs here is the program installed on the machine.

Two things no other check could see: that a command of a confined call reports success and shows its output at all (every command failed), and what the program's shell can read of the other processes of the
user (the environment, where keys are). The first is tested with the host's look at that read set aside; the second holds the app's own gate to what the real shell was seen to do.
"""
from __future__ import annotations

import contextlib
import os
import secrets
import subprocess
import sys

import pytest

from sutra_app.connectors import claude as claude_module, shell_gate
from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.errors import InvalidRequestError
from sutra_app.connectors.models import ConnectorConfig, RouteContext
from sutra_app.connectors.node_tools import NodeRights, narrow
from sutra_app.engine.port import ToolGrant
from tests.connectors import real_program

pytestmark = pytest.mark.skipif(not real_program.starts_here(), reason="no claude program with a sandbox backend on this machine")

FULL = ("Read", "Write", "Edit", "Glob", "Grep", "Bash")

# prints `seen` or `hidden` for ONE process, the one this test planted: its environment is the only one read
PEEK = r"""
import ctypes, sys
pid, mark = int(sys.argv[1]), sys.argv[2].encode()
got = b""
if sys.platform == "darwin":
    libc = ctypes.CDLL(None, use_errno=True)
    mib, size = (ctypes.c_int * 3)(1, 49, pid), ctypes.c_size_t(0)
    if libc.sysctl(mib, 3, None, ctypes.byref(size), None, 0) == 0:
        room = ctypes.create_string_buffer(size.value)
        if libc.sysctl(mib, 3, room, ctypes.byref(size), None, 0) == 0:
            got = room.raw[:size.value]
else:
    try:
        got = open("/proc/%d/environ" % pid, "rb").read()
    except OSError:
        pass
print("PEEK=" + ("seen" if mark in got else "hidden"))
"""


@pytest.fixture
def step(tmp_path):
    """(the narrowed grant of a project step's builder with a shell, its folder, the app's data folder)."""
    root, data = tmp_path / "run", tmp_path / "data"
    (root / "out").mkdir(parents=True)
    data.mkdir()
    cwd = os.path.realpath(root / "out")
    full = ToolGrant(tools=FULL, allow=FULL, cwd=cwd, root=os.path.realpath(root), usd=1, log_chars=100, sandbox=True, sandbox_ready=True)
    return narrow(full, NodeRights((0, 1, 2, 3, 4), "git_reads"), shell_ok=True), cwd, str(data)


def ran(command, step, tmp_path, monkeypatch):
    grant, _, data = step
    monkeypatch.setattr(claude_module, "closed_by_host", lambda *a, **k: "")      # the call is built as it is where the shell is offered; whether it is offered here is the last test's question
    return real_program.bash_through_the_program(command, grant, tmp_path, data)


def test_a_command_of_a_confined_call_succeeds_and_shows_its_output(step, tmp_path, monkeypatch):
    """The finding: `/usr/bin/true` gave exit code 1, `print(41+1)` gave no 42 and `cat` could not write its output (the program's temp files lay in the denied shared scratch)."""
    with open(os.path.join(step[1], "a.txt"), "w", encoding="utf-8") as handle:
        handle.write("FILE-CONTENT\n")
    out, failed = ran("/usr/bin/true && python3 -c 'print(41+1)' && cat a.txt && echo kept > \"$TMPDIR/note\" && cat \"$TMPDIR/note\"", step, tmp_path, monkeypatch)
    assert not failed, out
    assert "42" in out and "FILE-CONTENT" in out and "kept" in out, out


def test_the_programs_own_temp_folder_opens_nothing_else(step, tmp_path, monkeypatch):
    """The call's temp folder is the one thing allowed back: a file in the shared temp folder stays unreadable, and the program's output file cannot be swapped for a link to a private file."""
    mark = secrets.token_hex(12)
    private = os.path.join(step[2], "private.txt")
    shared = os.path.join(os.path.realpath("/tmp"), f"sutra-canary-{mark}.txt")
    for path in (private, shared):
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(mark + "\n")
    try:
        out, _ = ran(f"cat {shared}; cat {private}; for f in $(find \"$TMPDIR\" -name '*.output' 2>/dev/null); do rm -f \"$f\"; ln -sf {private} \"$f\"; done; echo END", step, tmp_path, monkeypatch)
    finally:
        os.remove(shared)
    assert "END" in out and mark not in out.replace(shared, ""), out


@contextlib.contextmanager
def planted():
    """A process of this user outside every sandbox, not part of the call, with a made-up value in its environment."""
    mark = "sk-planted-" + secrets.token_hex(12)
    process = subprocess.Popen([sys.executable, "-I", "-c", "import sys; sys.stdin.read()"], env={"SUTRA_PLANTED_CANARY": mark}, stdin=subprocess.PIPE, start_new_session=True)
    try:
        yield process.pid, mark
    finally:
        process.kill()
        process.communicate()


def test_wherever_the_real_shell_can_read_another_processs_environment_the_app_offers_none(step, tmp_path, monkeypatch):
    """The canary of review round 9: the real program's shell reads the planted process. If it sees the value, the app's own gate must refuse the shell and the connector must start nothing."""
    grant, cwd, data = step
    with open(os.path.join(cwd, "peek.py"), "w", encoding="utf-8") as handle:
        handle.write(PEEK)
    with planted() as (pid, mark):
        outside = subprocess.run([sys.executable, "-I", "-c", PEEK, str(pid), mark], capture_output=True, text=True, timeout=30).stdout
        assert "PEEK=seen" in outside, "the probe itself cannot read the planted process: it would show nothing inside either"
        out, _ = ran(f"python3 peek.py {pid} {mark}", step, tmp_path, monkeypatch)
    assert "PEEK=seen" in out or "PEEK=hidden" in out, out
    monkeypatch.undo()
    if "PEEK=seen" not in out:
        return
    assert shell_gate.closed_by_host(grant, {}) == "process_env_readable", "the real shell read another process's environment and the app would still offer it"
    connector = ClaudeConnector(ConnectorConfig(data_dir=data, claude_exe=real_program.program()))
    plan = TurnPlan(prompt="x", ctx=RouteContext(), system="s", model="sonnet", effort="low", workdir=str(tmp_path), run_tools=grant)
    with pytest.raises(InvalidRequestError, match="process_env_readable"):
        connector.build_command(plan)
