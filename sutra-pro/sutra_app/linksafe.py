"""Reads and copies of a folder that a builder's shell has written in, which never follow a link (D612).

A shell can make a symbolic link, and a process it leaves running can make one at any moment, also after the router's sweep (`connectors/shell_sweep`) and while the host reads. A read that follows such a link
puts the target (a secret) into a model prompt or into the run's `site/` folder. So the host's reads of a builder folder go through here instead of `open` and `shutil.copytree`:

    read_bytes / read_text   open each part of the path below `root` with `O_NOFOLLOW`, one part at a time from a directory handle, so a link in ANY part (the file or a folder above it) is refused with an
                             `OSError` (ELOOP), and only a regular file is read (a named pipe would block `open` for ever; it is refused too). Nothing between a check and the open can be swapped.
    copy_tree                the tree below `src` copied to `dst` file by file through `read_bytes`; a link, a pipe, a socket and a name in `skip` are left out and listed in the result.

Where `O_NOFOLLOW` or `dir_fd` is missing (Windows) the same refusal is made by a check of every part of the path before the open: no builder shell is offered there (D571), so that is a floor, not the fence.
"""
from __future__ import annotations

import errno
import os
import stat
from collections.abc import Iterable

__all__ = ["copy_tree", "read_bytes", "read_text"]

_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_DIRECTORY = getattr(os, "O_DIRECTORY", 0)
_NONBLOCK = getattr(os, "O_NONBLOCK", 0)
_BINARY = getattr(os, "O_BINARY", 0)
_FD_SAFE = bool(_NOFOLLOW and _DIRECTORY) and os.open in os.supports_dir_fd


def _parts(root: str, path: str) -> list[str]:
    rel = os.path.relpath(os.path.abspath(path), os.path.abspath(root))
    parts = [] if rel == os.curdir else rel.split(os.sep)
    if not parts or rel == os.pardir or rel.startswith(os.pardir + os.sep) or os.path.isabs(rel):
        raise OSError(errno.EACCES, "not a file inside the folder", path)
    return parts


def _is_link(path: str) -> bool:
    if os.path.islink(path):
        return True
    junction = getattr(os.path, "isjunction", None)
    return bool(junction and junction(path))


def _read_with_stat(root: str, path: str) -> tuple[bytes, os.stat_result]:
    parts = _parts(root, path)
    base = os.path.realpath(root)
    if not _FD_SAFE:
        here = base
        for part in parts:
            here = os.path.join(here, part)
            if _is_link(here):
                raise OSError(errno.ELOOP, "a link is not followed", here)
        if not os.path.isfile(here):
            raise OSError(errno.EINVAL, "not a regular file", here)
        with open(here, "rb") as handle:
            return handle.read(), os.fstat(handle.fileno())
    fd = os.open(base, os.O_RDONLY | _DIRECTORY)
    try:
        for part in parts[:-1]:
            nxt = os.open(part, os.O_RDONLY | _DIRECTORY | _NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = nxt
        leaf = os.open(parts[-1], os.O_RDONLY | _NOFOLLOW | _NONBLOCK | _BINARY, dir_fd=fd)
    finally:
        os.close(fd)
    with os.fdopen(leaf, "rb") as handle:
        st = os.fstat(handle.fileno())
        if not stat.S_ISREG(st.st_mode):
            raise OSError(errno.EINVAL, "not a regular file", path)
        return handle.read(), st


def read_bytes(root: str, path: str) -> bytes:
    """The bytes of the regular file `path` below `root`. Raises OSError (ELOOP for a link in any part of the path, EINVAL for a file that is not a regular one, EACCES for a path outside `root`)."""
    return _read_with_stat(root, path)[0]


def read_text(root: str, path: str, encoding: str = "utf-8", errors: str = "strict") -> str:
    """`read_bytes` decoded; a text that does not decode raises UnicodeDecodeError (as `open(...).read()` did), unless `errors` says otherwise."""
    return read_bytes(root, path).decode(encoding, errors)


def copy_tree(src: str, dst: str, skip: Iterable[str] = ()) -> list[str]:
    """Copy the regular files and folders below `src` into `dst` (made when missing, files replaced) without following any link. A link, a named pipe, a socket and any entry whose name is in `skip` (a folder
    with its content) are left out; returns their names relative to `src`. A file that turns into a link while the copy runs is refused by the read and listed too."""
    left_out: list[str] = []
    names = set(skip)
    os.makedirs(dst, exist_ok=True)
    for here, dirs, files in os.walk(src, followlinks=False):
        rel_here = os.path.relpath(here, src)
        target = dst if rel_here == os.curdir else os.path.join(dst, rel_here)
        os.makedirs(target, exist_ok=True)
        keep = []
        for name in sorted(dirs):
            shown = os.path.normpath(os.path.join(rel_here, name))
            if name in names or _is_link(os.path.join(here, name)):
                left_out.append(shown)
            else:
                keep.append(name)
        dirs[:] = keep
        for name in sorted(files):
            shown = os.path.normpath(os.path.join(rel_here, name))
            if name in names:
                left_out.append(shown)
                continue
            try:
                data, st = _read_with_stat(src, os.path.join(here, name))
            except OSError:
                left_out.append(shown)
                continue
            out = os.path.join(target, name)
            if os.path.islink(out):
                os.unlink(out)                  # the host's own folder, but never write through a link
            with open(out, "wb") as handle:
                handle.write(data)
            os.chmod(out, stat.S_IMODE(st.st_mode))
            os.utime(out, ns=(st.st_atime_ns, st.st_mtime_ns))
    return left_out
