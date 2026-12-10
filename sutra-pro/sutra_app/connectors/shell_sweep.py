"""What a builder's shell can leave behind that the host must not follow (D612).

A shell can make things the file tools cannot: a symbolic link to a place outside the builder's folder, a named pipe, a socket. Inside the sandbox a link to a secret cannot be read, but the host reads the
folder afterwards (`os.stat`, hashing changed files, reading the main file) and follows links, so a link called `index.html` would put a secret into the next model prompt, and a named pipe would block the
host's `open` for ever. `sweep` removes both, after the call and before the engine looks at the folder. It judges every link of the whole tree before it removes any (a link to a link that leaves must not become
"a name inside the folder" because its target went first, which made the result depend on the order of the listing). It removes with `os.unlink` only (never `rmtree`, never through a link), never raises, and returns
the relative names it dealt with. It never acts on a PATH below the folder: another builder of the same wave can still be writing there, and can swap a subfolder for a link to the owner's folder between the
listing and the removal (shown with the real sandbox: the host then removed the owner's own links). So every folder is held by a handle reached from the builder's folder one part at a time with `O_NOFOLLOW`,
and every look and every removal names an entry of that handle (`dir_fd`); where the system cannot do that (Windows, where no shell is offered) nothing is removed. A sweep is one moment, though: a process the shell left running (it can leave the call's process group with `setsid`, and the call's `killpg` then does not reach it) can make
a link again afterwards. So `reap` ends such processes first, and the host never trusts the sweep alone: its own reads of the folder refuse links (`sutra_app/linksafe.py`, patch P139). Hard links are not touched (a link to a file the sandbox could not read cannot be made; deleting every file with a second name would destroy honest work).
"""
from __future__ import annotations

import os
import signal
import stat
import subprocess
import sys
from collections.abc import Callable

__all__ = ["TOKEN_ENV", "reap", "sweep"]

_DIRECTORY = getattr(os, "O_DIRECTORY", 0)
_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
# Looked up once: the sets hold the functions of `os` as they were when it was loaded.
_FD_SAFE = bool(_DIRECTORY and _NOFOLLOW) and {os.open, os.stat, os.unlink, os.readlink} <= os.supports_dir_fd and os.listdir in os.supports_fd
_FOLDER = os.O_RDONLY | _DIRECTORY | _NOFOLLOW      # a folder, opened only if the name itself is one: a link is refused
Doomed = dict[tuple[int, int], dict[str, str]]      # {a folder (device, inode): {name to remove: its path as it is said}}

TOKEN_ENV = "SUTRA_SHELL_CALL"      # the environment variable that carries a call's token (D612, round 6): what a process the shell leaves running keeps whatever folder it moves to


def _inside(real: str, folder: str) -> bool:
    return real == folder or real.startswith(folder.rstrip(os.sep) + os.sep)


def _builders_own(folder: str, itself: bool = False) -> str:
    """The real path of the folder a builder call ran in, or "" for a name that must not be acted on: empty or relative ("" would be the host's own current folder, and a relative name depends on it), no folder at
    all, the root or the home folder (the one guard of `sweep` and `reap`). `itself`: the folder's own name is not resolved, only the folders above it (the router's use): a shell that swaps its folder for a link
    at this moment cannot make the host act on what the link names. Without it a folder reached through a link is judged by its real path."""
    if not folder or not os.path.isabs(str(folder)):
        return ""
    if itself:
        above, name = os.path.split(os.path.normpath(str(folder)))
        base = os.path.join(os.path.realpath(above), name)
    else:
        base = os.path.realpath(folder)
    if not os.path.isdir(base) or base == os.path.realpath(os.sep) or base == os.path.realpath(os.path.expanduser("~")):
        return ""
    return base


def _folder_id(fd: int) -> tuple[int, int]:
    st = os.fstat(fd)
    return st.st_dev, st.st_ino


def _no_host_read(mode: int) -> bool:
    return stat.S_ISLNK(mode) or stat.S_ISFIFO(mode) or stat.S_ISSOCK(mode)


def _judge(fd: int, parts: list[str], base: str, doomed: Doomed, done: list[str]) -> list[str]:
    """Note, in the ONE folder held by `fd` (`parts` below `base`), what a host read must not follow or block on, and remove NOTHING: a link is judged by where it leads while every other link of the tree is still
    there (`chain -> a -> outside` leaves; judged after `a` was removed it would look like a name inside the folder). Returns the names of the real folders in it. Every look is an entry of `fd`; the path is used
    for one thing only: to say where a relative link points."""
    try:
        names = os.listdir(fd)
    except OSError:
        return []
    below: list[str] = []
    for name in names:
        try:
            mode = os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode
            if stat.S_ISDIR(mode):
                below.append(name)
                continue
            if not _no_host_read(mode):
                continue
            if stat.S_ISLNK(mode) and _inside(os.path.realpath(os.path.join(base, *parts, os.readlink(name, dir_fd=fd))), base):
                continue
            doomed.setdefault(_folder_id(fd), {})[name] = os.path.join(*parts, name)          # the path is built only to be said: building it for every folder of a very deep tree costs the square of the depth
        except OSError as exc:
            done.append(f"{os.path.join(*parts, name)} (kept: {exc.errno})")
    return below


def _remove(fd: int, parts: list[str], doomed: Doomed, done: list[str]) -> list[str]:
    """Remove from the ONE folder held by `fd` what `_judge` noted for it (the folder is known by its device and inode, so a folder a live shell renamed meanwhile is still cleared), only while the name is still a
    link, a pipe or a socket; returns the names of the real folders in it. Every look and removal is an entry of `fd`, so nothing outside that folder can be removed, whatever its path has come to mean."""
    try:
        names = os.listdir(fd)
    except OSError:
        return []
    mine = doomed.get(_folder_id(fd), {})
    below: list[str] = []
    for name in names:
        try:
            mode = os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode
            if stat.S_ISDIR(mode):
                below.append(name)
            elif name in mine and _no_host_read(mode):
                os.unlink(name, dir_fd=fd)
                done.append(mine[name])
        except OSError as exc:
            if name in mine:
                done.append(f"{mine[name]} (kept: {exc.errno})")
    return below


def _again(root: int, parts: list[str], ids: list[tuple[int, int]]) -> tuple[int, int]:
    """(handle, depth) of the deepest folder of `parts` that is still the one it was, reached again from `root` one part at a time and never through a link. Used when the walk's way up is not the way it came."""
    fd, depth = os.dup(root), 0
    for name, want in zip(parts, ids[1:]):
        try:
            nxt = os.open(name, _FOLDER, dir_fd=fd)
        except OSError:
            break
        if _folder_id(nxt) != want:
            os.close(nxt)
            break
        os.close(fd)
        fd, depth = nxt, depth + 1
    return fd, depth


def _walk(root: int, visit: Callable[[int, list[str]], list[str]]) -> None:
    """`visit(handle, parts)` (which returns the names of the real folders in it) on the folder `root` and every real folder below it. Two handles at a time and no recursion, however deep a builder nests. The way down opens one name with `O_NOFOLLOW`; the way up opens `..` and
    checks that it is the folder the walk came from (a live shell can move the folder the walk stands in, and its `..` then names another place)."""
    fd = os.dup(root)
    try:
        parts: list[str] = []
        ids = [_folder_id(fd)]
        todo = [visit(fd, parts)]
        while True:
            if todo[-1]:
                name = todo[-1].pop()
                try:
                    nxt = os.open(name, _FOLDER, dir_fd=fd)
                except OSError:          # gone, or no folder any more (a link now): nothing is followed
                    continue
                os.close(fd)
                fd = nxt
                parts.append(name)
                ids.append(_folder_id(fd))
                todo.append(visit(fd, parts))
                continue
            todo.pop()
            ids.pop()
            if not todo:
                return
            parts.pop()
            try:
                up = os.open("..", _FOLDER, dir_fd=fd)
            except OSError:
                up = -1
            if up < 0 or _folder_id(up) != ids[-1]:
                if up >= 0:
                    os.close(up)
                up, depth = _again(root, parts, ids)
                del parts[depth:], ids[depth + 1:], todo[depth + 1:]
            os.close(fd)
            fd = up
    finally:
        os.close(fd)


def sweep(folder: str, *, itself: bool = False) -> list[str]:
    """Remove, inside `folder`, every symlink whose real target is not inside the folder (a dangling one too) and every named pipe or socket. A regular file is never removed here, whatever its size: a shell can
    write a file of any size in a moment (`truncate -s 1G` takes no time), but the engine measures the folder after the call and a folder over the step's byte limit is a `BuilderToolFault('limits')` that
    the builder is told about (review round 2: a sweep that removed the file first made that fault impossible and the step lost the file without a word). The host's reads of a file are bounded
    on their own (`linksafe`, `read_cap`, patches P139 to P141). `itself`: see `_builders_own`. Returns the relative names removed; a name that could not be removed is listed as `<name> (kept: <errno>)`.
    Nothing is raised, and nothing is removed through a link (module text)."""
    done: list[str] = []
    if not _FD_SAFE:
        return done
    try:
        base = _builders_own(folder, itself)
        if not base:
            return done
        root = os.open(base, _FOLDER)
        try:
            doomed: Doomed = {}
            _walk(root, lambda fd, parts: _judge(fd, parts, base, doomed, done))          # first the whole tree is judged, then anything is removed: what is removed does not depend on the order of a listing
            if doomed:
                _walk(root, lambda fd, parts: _remove(fd, parts, doomed, done))
        finally:
            os.close(root)
    except OSError:
        return done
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


def reap(folder: str, *, rounds: int = 3, token: str = "", itself: bool = False) -> list[int]:
    """End every process of this user whose current folder is `folder` or below it, or whose environment carries the call's `token` (what a builder's shell left running: a command that called `setsid` and forked is not
    in the call's process group, and on macOS no PID namespace ends it; one that moved to `/` is still found by the token, round 6). SIGKILL, repeated up to `rounds` times because a process may fork before it dies; the host's own process and its parents are never touched. Returns the pids signalled.
    Best effort and never raises: a process that changed folder is found only by the token (when the program passed its environment on to the shell, which the real program has been shown to do only by test, not in a real call), which is why the host's reads refuse links as well (P139)."""
    done: list[int] = []
    try:
        base = _builders_own(folder, itself)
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
