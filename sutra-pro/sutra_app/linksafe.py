"""Reads and copies of a folder that a builder's shell has written in, which never follow a link (D612).

A shell can make a symbolic link, and a process it leaves running can make one at any moment, also after the router's sweep (`connectors/shell_sweep`) and while the host reads. A read that follows such a link
puts the target (a secret) into a model prompt or into the run's `site/` folder. So the host's reads of a builder folder go through here instead of `open` and `shutil.copytree`:

    read_bytes / read_text   open each part of the path below `root` with `O_NOFOLLOW`, one part at a time from a directory handle, so a link in ANY part (the file or a folder above it) is refused with an
                             `OSError` (ELOOP), and only a regular file is read (a named pipe would block `open` for ever; it is refused too). Nothing between a check and the open can be swapped.
    read_text(limit=)        reads in blocks only until it has `limit` characters; `max_bytes` refuses a file larger than that (a shell can make a sparse file of any size)
    digest                   sha256 and size of a file, hashed in blocks (memory stays one block)
    copy_file                one file copied in blocks by the same rule (the `copy_function` of `shutil.copytree` for a builder's folder)
    copy_tree                the tree below `src` copied to `dst` file by file, in blocks; a link, a pipe, a socket, a name in `skip` and a file over `max_bytes` are left out and listed in the result.
    open_regular(inside_links=True)   for a folder that is not a builder's own (a plan-named folder may hold honest links to its own files): a link is followed only when it stays inside the folder

Where `O_NOFOLLOW` or `dir_fd` is missing (Windows) the same refusal is made by a check of every part of the path before the open: no builder shell is offered there (D571), so that is a floor, not the fence.
"""
from __future__ import annotations

import codecs
import contextlib
import errno
import hashlib
import os
import stat
from collections.abc import Iterable
from typing import Optional

__all__ = ["copy_file", "copy_tree", "digest", "open_regular", "read_bytes", "read_text"]

_BLOCK = 1 << 20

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


@contextlib.contextmanager
def open_regular(root: str, path: str, *, inside_links: bool = False):
    """The regular file `path` below `root`, opened for reading in binary: yields `(file, stat)`, `stat` being the `fstat` of the open file (its size is the real one). A link in any part of the path, a
    pipe, a socket or a device is refused (OSError), and nothing is read here. `inside_links`: a link is followed only when its real path is still inside `root` (the real path is then opened with the same
    strict rule, so a link swapped in afterwards is refused); for folders that are not a builder's own (a plan-named folder may hold honest links to its own files), never for a builder's."""
    base = os.path.realpath(root)
    if inside_links:
        path = _real_inside(root, path)
    parts = _parts(base if inside_links else root, path)          # the real path is below the real folder: a folder reached through a link (macOS /tmp and /var are links) is the host's own business
    if not _FD_SAFE:
        here = base
        for part in parts:
            here = os.path.join(here, part)
            if _is_link(here):
                raise OSError(errno.ELOOP, "a link is not followed", here)
        if not os.path.isfile(here):
            raise OSError(errno.EINVAL, "not a regular file", here)
        with open(here, "rb") as handle:
            yield handle, os.fstat(handle.fileno())
        return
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
        yield handle, st


def _real_inside(root: str, path: str) -> str:
    """The real path of `path` when it is inside the real `root`, else OSError (a link that leaves the folder, or a path that is not below it)."""
    base, real = os.path.realpath(root), os.path.realpath(path)
    if real == base or not real.startswith(base.rstrip(os.sep) + os.sep):
        raise OSError(errno.ELOOP, "a link that leaves the folder is not followed", path)
    return real


def _too_big(st: os.stat_result, max_bytes: Optional[int], path: str) -> None:
    if max_bytes is not None and st.st_size > max_bytes:
        raise OSError(errno.EFBIG, f"larger than the {max_bytes} bytes allowed", path)


def _read_with_stat(root: str, path: str, max_bytes: Optional[int] = None) -> tuple[bytes, os.stat_result]:
    with open_regular(root, path) as (handle, st):
        _too_big(st, max_bytes, path)
        data = handle.read() if max_bytes is None else handle.read(max_bytes + 1)
        if max_bytes is not None and len(data) > max_bytes:          # it grew while it was read
            raise OSError(errno.EFBIG, f"larger than the {max_bytes} bytes allowed", path)
        return data, st


def read_bytes(root: str, path: str, max_bytes: Optional[int] = None) -> bytes:
    """The bytes of the regular file `path` below `root`. Raises OSError (ELOOP for a link in any part of the path, EINVAL for a file that is not a regular one, EACCES for a path outside `root`, EFBIG
    for a file larger than `max_bytes` when that is given: a shell can make a sparse file of any size, and a read that loads it whole would exhaust the host's memory)."""
    return _read_with_stat(root, path, max_bytes)[0]


def read_text(root: str, path: str, encoding: str = "utf-8", errors: str = "strict", *, limit: Optional[int] = None, max_bytes: Optional[int] = None, inside_links: bool = False) -> str:
    """The file decoded; a text that does not decode raises UnicodeDecodeError (as `open(...).read()` did), unless `errors` says otherwise. `limit`: at most that many characters, and the file is read in
    blocks only until it has them (a huge file costs one block, never its size). `max_bytes`: a file larger than that is refused (EFBIG). See `open_regular` for `inside_links`."""
    with open_regular(root, path, inside_links=inside_links) as (handle, st):
        _too_big(st, max_bytes, path)
        decoder = codecs.getincrementaldecoder(encoding)(errors)
        out: list[str] = []
        have = 0
        while limit is None or have < limit:
            block = handle.read(_BLOCK)
            if not block:
                out.append(decoder.decode(b"", final=True))
                break
            piece = decoder.decode(block)
            out.append(piece)
            have += len(piece)
        text = "".join(out)
        return text if limit is None else text[:max(limit, 0)]


def digest(root: str, path: str, *, inside_links: bool = False) -> tuple[str, int]:
    """(sha256 hex, size in bytes) of the regular file `path` below `root`, hashed in blocks (memory stays one block whatever the size). Refuses what `open_regular` refuses."""
    h = hashlib.sha256()
    size = 0
    with open_regular(root, path, inside_links=inside_links) as (handle, _st):
        for block in iter(lambda: handle.read(_BLOCK), b""):
            h.update(block)
            size += len(block)
    return h.hexdigest(), size


def copy_tree(src: str, dst: str, skip: Iterable[str] = (), max_bytes: Optional[int] = None) -> list[str]:
    """Copy the regular files and folders below `src` into `dst` (made when missing, files replaced) without following any link, in blocks. A link, a named pipe, a socket, any entry whose name is in `skip`
    (a folder with its content) and, when `max_bytes` is given, any file larger than that are left out; returns their names relative to `src`. A file that turns into a link while the copy runs is refused by
    the read and listed too."""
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
                copy_file(src, os.path.join(here, name), os.path.join(target, name), max_bytes=max_bytes)
            except OSError:
                left_out.append(shown)
    return left_out


def copy_file(root: str, src: str, dst: str, max_bytes: Optional[int] = None) -> None:
    """Copy the regular file `src` below `root` to `dst` (replaced), in blocks, never following a link in any part of `src` (see `open_regular`). Raises OSError for what `open_regular` refuses and for a file larger
    than `max_bytes` when that is given. Only the permission bits and the times are carried over: a setuid or sticky bit is not. It is the `copy_function` for `shutil.copytree` of a builder's folder: a name that
    is swapped for a link or a pipe between the listing and the copy is refused here, not followed or waited on."""
    with open_regular(root, src) as (handle, st):
        _too_big(st, max_bytes, src)
        if os.path.islink(dst):
            os.unlink(dst)              # the host's own folder, but never write through a link
        with open(dst, "wb") as sink:
            for block in iter(lambda: handle.read(_BLOCK), b""):
                sink.write(block)
    os.chmod(dst, stat.S_IMODE(st.st_mode) & 0o777)      # permission bits only: a setuid or sticky bit is not carried into `site/`
    os.utime(dst, ns=(st.st_atime_ns, st.st_mtime_ns))
