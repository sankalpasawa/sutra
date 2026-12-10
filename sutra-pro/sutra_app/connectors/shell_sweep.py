"""What a builder's shell can leave behind that the host must not follow (D612).

A shell can make things the file tools cannot: a symbolic link to a place outside the builder's folder, a named pipe, a socket. Inside the sandbox a link to a secret cannot be read, but the host reads the
folder afterwards (`os.stat`, hashing changed files, reading the main file) and follows links, so a link called `index.html` would put a secret into the next model prompt, and a named pipe would block the
host's `open` for ever. `sweep` removes both, after the call and before the engine looks at the folder. It removes with `os.unlink` only (never `rmtree`, never through a link), never raises, and returns
the relative names it dealt with. A sweep is one moment, though: a process the shell left running (it can leave the call's process group with `setsid`, and the call's `killpg` then does not reach it) can make
a link again afterwards. So `reap` ends such processes first, and the host never trusts the sweep alone: its own reads of the folder refuse links (`sutra_app/linksafe.py`, patch P139). Hard links are not touched (a link to a file the sandbox could not read cannot be made; deleting every file with a second name would destroy honest work).
"""
from __future__ import annotations

import os
import signal
import stat
import subprocess
import sys

__all__ = ["TOKEN_ENV", "reap", "sweep"]

TOKEN_ENV = "SUTRA_SHELL_CALL"      # the environment variable that carries a call's token (D612, round 6): what a process the shell leaves running keeps whatever folder it moves to


def _inside(real: str, folder: str) -> bool:
    return real == folder or real.startswith(folder.rstrip(os.sep) + os.sep)


def _builders_own(folder: str) -> str:
    """The real path of the folder a builder call ran in, or "" for a name that must not be acted on: empty or relative ("" would be the host's own current folder, and a relative name depends on it), no folder at
    all, the root or the home folder (the one guard of `sweep` and `reap`). A folder that became a link is the router's to refuse (`Router._sweep_after_shell`): by its own name it may be reached through one."""
    if not folder or not os.path.isabs(str(folder)):
        return ""
    base = os.path.realpath(folder)
    if not os.path.isdir(base) or base == os.path.realpath(os.sep) or base == os.path.realpath(os.path.expanduser("~")):
        return ""
    return base


def sweep(folder: str) -> list[str]:
    """Remove, inside `folder`, every symlink whose real target is not inside the folder (a dangling one too) and every named pipe or socket. A regular file is never removed here, whatever its size: a shell can
    write a file of any size in a moment (`truncate -s 1G` takes no time), but the engine measures the folder after the call and a folder over the step's byte limit is a `BuilderToolFault('limits')` that
    the builder is told about (review round 2: a sweep that removed the file first made that fault impossible and the step lost the file without a word). The host's reads of a file are bounded
    on their own (`linksafe`, `read_cap`, patches P139 to P141). Returns the relative names removed; a name that could not be removed is listed as `<name> (kept: <errno>)`. Nothing is raised."""
    done: list[str] = []
    try:
        base = _builders_own(folder)
    except OSError:
        return done
    if not base:
        return done
    for here, dirs, files in os.walk(base, followlinks=False):
        for name in [*dirs, *files]:
            path = os.path.join(here, name)
            shown = os.path.relpath(path, base)
            try:
                mode = os.lstat(path).st_mode
                if stat.S_ISLNK(mode):
                    if _inside(os.path.realpath(path), base):
                        continue
                elif not (stat.S_ISFIFO(mode) or stat.S_ISSOCK(mode)):
                    continue
                os.unlink(path)
                done.append(shown)
            except OSError as exc:
                done.append(f"{shown} (kept: {exc.errno})")
    return done


def _cwd_of_processes() -> dict[int, str]:
    """{pid: current folder} of the processes of this user that can be read. Linux: /proc; macOS: `lsof -d cwd` (the only way to read another process's folder there). {} when it cannot be told."""
    found: dict[int, str] = {}
    if sys.platform.startswith("linux"):
        try:
            pids = [int(x) for x in os.listdir("/proc") if x.isdigit()]
        except OSError:
            return found
        for pid in pids:
            try:
                found[pid] = os.readlink(f"/proc/{pid}/cwd")
            except OSError:
                continue
        return found
    try:
        out = subprocess.run(["lsof", "-a", "-u", str(os.getuid()), "-d", "cwd", "-Fpn"], capture_output=True, text=True, timeout=15, check=False).stdout
    except (OSError, subprocess.SubprocessError, AttributeError):
        return found
    pid = 0
    for line in out.splitlines():
        if line.startswith("p") and line[1:].isdigit():
            pid = int(line[1:])
        elif line.startswith("n") and pid:
            found[pid] = line[1:]
    return found


def _with_token(token: str) -> set[int]:
    """The processes of this user whose environment holds `TOKEN_ENV=<token>`: what a shell's process keeps when it moves to another folder (`chdir('/')`), which the folder test of `reap` cannot see. Linux: the
    `environ` file of each process. macOS: `ps -E` (the environment is printed after the command, for the user's own processes). A token that is not a long enough run of hex digits (it would match
    everything) or a table that cannot be read gives the empty set."""
    found: set[int] = set()
    if not (len(token) >= 16 and all(ch in "0123456789abcdef" for ch in token)):
        return found
    needle = f"{TOKEN_ENV}={token}"
    if sys.platform.startswith("linux"):
        try:
            pids = [int(x) for x in os.listdir("/proc") if x.isdigit()]
        except OSError:
            return found
        for pid in pids:
            try:
                with open(f"/proc/{pid}/environ", "rb") as handle:
                    if needle.encode() in handle.read(1 << 20).split(b"\0"):
                        found.add(pid)
            except OSError:
                continue
        return found
    try:
        out = subprocess.run(["ps", "-Eww", "-u", str(os.getuid()), "-o", "pid=,command="], capture_output=True, text=True, timeout=15, check=False).stdout
    except (OSError, subprocess.SubprocessError, AttributeError):
        return found
    for line in out.splitlines():
        head, _, rest = line.strip().partition(" ")
        if head.isdigit() and f" {needle}" in f" {rest}":
            found.add(int(head))
    return found


def _ancestors() -> set[int]:
    mine = {os.getpid()}
    try:
        pid = os.getppid()
        while pid > 1 and pid not in mine:
            mine.add(pid)
            out = subprocess.run(["ps", "-o", "ppid=", "-p", str(pid)], capture_output=True, text=True, timeout=5, check=False).stdout.strip()
            pid = int(out) if out.isdigit() else 0
    except (OSError, subprocess.SubprocessError, ValueError):
        pass
    return mine


def _descendants() -> set[int]:
    """The processes that descend from this one (the connector's other live program children, among them a concurrent builder call of the same run). A process the shell left behind has been given to
    init or launchd when the program ended, so it is not one. `ps` is on every macOS and Linux; when it cannot be read the answer is "all of them are descendants of nothing", which is why `reap`
    then ends nothing (it asks for the table first)."""
    out = subprocess.run(["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True, timeout=10, check=True).stdout
    kids: dict[int, list[int]] = {}
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
            kids.setdefault(int(parts[1]), []).append(int(parts[0]))
    seen: set[int] = set()
    todo = [os.getpid()]
    while todo:
        for kid in kids.get(todo.pop(), ()):
            if kid not in seen:
                seen.add(kid)
                todo.append(kid)
    return seen


def reap(folder: str, *, rounds: int = 3, token: str = "") -> list[int]:
    """End every process of this user whose current folder is `folder` or below it, or whose environment carries the call's `token` (what a builder's shell left running: a command that called `setsid` and forked is not
    in the call's process group, and on macOS no PID namespace ends it; one that moved to `/` is still found by the token, round 6). SIGKILL, repeated up to `rounds` times because a process may fork before it dies; the host's own process and its parents are never touched. Returns the pids signalled.
    Best effort and never raises: a process that changed folder is found only by the token (when the program passed its environment on to the shell, which the real program has been shown to do only by test, not in a real call), which is why the host's reads refuse links as well (P139)."""
    done: list[int] = []
    try:
        base = _builders_own(folder)
        if not base:
            return done
        skip = _ancestors() | _descendants() | {0, 1}          # never the host, its parents or its own live children; a failure to read the table ends the whole attempt below
        for _ in range(max(1, rounds)):
            marked = _with_token(token) if token else set()
            hit = sorted({pid for pid, cwd in _cwd_of_processes().items() if pid not in skip and _inside(cwd, base)} | (marked - skip))
            if not hit:
                break
            for pid in hit:
                try:
                    os.kill(pid, signal.SIGKILL)
                    done.append(pid)
                except OSError:
                    continue
    except Exception:                                       # noqa: BLE001  (best effort; the folder is swept and read link-safe regardless)
        return done
    return done
