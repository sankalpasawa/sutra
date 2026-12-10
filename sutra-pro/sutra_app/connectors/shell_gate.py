"""Whether a sandboxed program on this computer can read the environment of a process outside its sandbox, where other programs of the owner keep API keys (D628).

It is asked, never assumed from the system's name or version: the app plants a made-up value in a process of its own, a reader outside any sandbox must see it (the control), and the same reader inside the
loosest sandbox of the platform must run and not see it (`peers_hidden`). A probe that errors, a control that sees nothing, a platform with no sandbox to try it in and an answer that has gone stale are all
"not hidden". The names and the behaviour here are those of the project-step shell's gate (D612), which holds the same probe, so the two merge into one file. `connectors/builder_shell.py` is what reads it.
"""
from __future__ import annotations

import logging
import secrets
import shutil
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Mapping
from typing import Optional

log = logging.getLogger("sutra_app.connectors.shell_gate")

__all__ = ["peers_hidden"]

_KNOWS_LOCK = threading.Lock()
_KNOWS_KEPT = 16

Capture = Callable[[list, Optional[Mapping[str, str]]], str]


_PROBE_SECONDS = 10


def _capture(argv: list, env: Optional[Mapping[str, str]] = None) -> str:
    """The standard output of a small program ('' when it cannot be started, does not end within `_PROBE_SECONDS` seconds or fails)."""
    try:
        done = subprocess.run(argv, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=_PROBE_SECONDS, check=False, env=None if env is None else dict(env))
    except (OSError, subprocess.SubprocessError, ValueError):
        return ""
    return done.stdout if done.returncode == 0 else ""


_STANDS_S = {True: 300.0, False: 30.0}      # seconds an answer of the probe stands: a yes is looked at again every five minutes, a no after half a minute (it costs a process of up to `_PROBE_SECONDS`, so it is not asked on every call)


def _now() -> float:
    return time.monotonic()


# What the planted process is read with. It prints `seen` or `hidden` only after it really tried the read: any other failure ends it with no answer, which closes the gate. macOS: `sysctl` KERN_PROCARGS2 gives a
# process's arguments and environment; Linux: `/proc/<pid>/environ`. A refusal (EPERM, EACCES) or an answer without the planted value is `hidden`.
_PEER_READER = r"""
import errno, sys
pid, mark = int(sys.argv[1]), sys.argv[2].encode()
REFUSED = (errno.EPERM, errno.EACCES)
got = b""
if sys.platform == "darwin":
    import ctypes
    libc = ctypes.CDLL(None, use_errno=True)
    mib, size = (ctypes.c_int * 3)(1, 49, pid), ctypes.c_size_t(0)      # CTL_KERN, KERN_PROCARGS2
    if libc.sysctl(mib, 3, None, ctypes.byref(size), None, 0) == 0:
        room = ctypes.create_string_buffer(size.value)
        if libc.sysctl(mib, 3, room, ctypes.byref(size), None, 0) == 0:
            got = room.raw[:size.value]
        elif ctypes.get_errno() not in REFUSED:
            sys.exit(2)
    elif ctypes.get_errno() not in REFUSED:
        sys.exit(2)
else:
    try:
        with open("/proc/%d/environ" % pid, "rb") as handle:
            got = handle.read()
    except OSError as error:
        if error.errno not in REFUSED:
            sys.exit(2)
print("seen" if mark in got else "hidden")
"""
_PEER_NAME = "SUTRA_PLANTED_PROBE"
_PEERS: dict[tuple, tuple[bool, float]] = {}      # (the answer, when it was asked): an answer stands for a while only, so neither a passing failure nor an old yes is kept for good


def _weakest_sandbox(platform: str, which: Callable[[str], Optional[str]]) -> Optional[list]:
    """The argv prefix of the loosest sandbox of the platform's backend: macOS `sandbox-exec` with a profile that allows everything; Linux `bwrap` in a user namespace over the whole disk, no other namespace.
    The program's own sandbox only takes away from this, so what is hidden here is hidden from its shell. (It can also take away more, which this cannot see: the answer is then a cautious no.)"""
    if platform == "darwin":
        return ["/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)"]
    if platform == "linux" and (bwrap := which("bwrap")):
        return [bwrap, "--unshare-user", "--ro-bind", "/", "/", "--dev", "/dev"]
    return None


def _probe_peers(platform: str, run: Capture, which: Callable[[str], Optional[str]], python: str) -> bool:
    wrapper = _weakest_sandbox(platform, which)
    if wrapper is None:
        return False
    mark = secrets.token_hex(16)
    planted = subprocess.Popen([python, "-I", "-c", "import sys; sys.stdin.read()"], env={_PEER_NAME: mark}, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)      # lives until its input closes
    try:
        read = [python, "-I", "-c", _PEER_READER, str(planted.pid), mark]
        if run(read, None).strip() != "seen":          # the control: a reader outside any sandbox must see it, or "hidden" inside would prove nothing
            return False
        inside = run([*wrapper, *read], None).strip()
        return inside == "hidden" and planted.poll() is None
    finally:
        planted.kill()
        planted.communicate()


def peers_hidden(platform: str, run: Capture = _capture, which: Callable[[str], Optional[str]] = shutil.which, python: str = "") -> bool:
    """Is the environment of a process outside the sandbox hidden from a sandboxed program here? True only when it was shown: a process with a made-up value in its environment is started, a reader outside any
    sandbox sees the value, and the same reader inside the loosest sandbox of the platform (`_weakest_sandbox`) runs and does not. Anything else is False. Remembered for a while (`_STANDS_S`). Never raises."""
    try:
        mark = (platform, python or sys.executable, run, which)
        with _KNOWS_LOCK:
            kept = _PEERS.get(mark)
        if kept is not None and _now() - kept[1] < _STANDS_S[kept[0]]:
            return kept[0]
        answer = _probe_peers(platform, run, which, python or sys.executable)
        with _KNOWS_LOCK:
            _PEERS.pop(mark, None)
            _PEERS[mark] = (answer, _now())
            while len(_PEERS) > _KNOWS_KEPT:
                _PEERS.pop(next(iter(_PEERS)), None)
        return answer
    except Exception:                                   # noqa: BLE001  (any doubt is the closed value)
        log.warning("whether a sandboxed program can read another process's environment could not be checked", exc_info=True)
        return False
