"""Reads and copies of a folder that a builder's shell has written in, which never follow a link (D612).

A shell can make a symbolic link, and a process it leaves running can make one at any moment, also after the router's sweep (`connectors/shell_sweep`) and while the host reads. A read that follows such a link
puts the target (a secret) into a model prompt or into the run's `site/` folder. So the host's reads of a builder folder go through here instead of `open` and `shutil.copytree`:

    read_bytes / read_text   open each part of the path below `root` with `O_NOFOLLOW`, one part at a time from a directory handle, so a link in ANY part (the file or a folder above it) is refused with an
                             `OSError` (ELOOP), and only a regular file is read (a named pipe would block `open` for ever; it is refused too). Nothing between a check and the open can be swapped.
    read_text(limit=)        reads in blocks only until it has `limit` characters; `max_bytes` refuses a file larger than that (a shell can make a sparse file of any size)
    digest                   sha256 and size of a file, hashed in blocks (memory stays one block)
    copy_file                one file copied in blocks by the same rule (`dst_root=`: into a builder's folder, written like `write_bytes`)
    copy_function            the `copy_function` of `shutil.copytree` for a builder's folder: `copy_file`, a refusal leaves the file out (and lists it) instead of failing or following the name
    write_bytes              the file `path` below `root` written whole through a temp name in its own folder and an atomic rename, so a link or a pipe that sits on the name is REPLACED, never written through
    exists_regular           True when the path is a regular file reached with no link in any part (the same refusal as a read, for a question about a name)
    copy_tree                the tree below `src` copied to `dst` file by file, in blocks; a link, a pipe, a socket, a name in `skip`, a file over `max_bytes` and what is past `max_total` or `max_files` are left out and listed in the result.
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
import uuid
from collections.abc import Iterable
from typing import Callable, Optional

__all__ = ["copy_file", "copy_function", "copy_tree", "digest", "exists_regular", "open_regular", "read_bytes", "read_text", "write_bytes"]

_BLOCK = 1 << 20

Admit = Callable[[os.stat_result], Optional[int]]      # asked about an opened file: the most bytes of it to read (None: no limit), or OSError

_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_DIRECTORY = getattr(os, "O_DIRECTORY", 0)
_NONBLOCK = getattr(os, "O_NONBLOCK", 0)
_BINARY = getattr(os, "O_BINARY", 0)
_FD_SAFE = bool(_NOFOLLOW and _DIRECTORY) and os.open in os.supports_dir_fd
_FD_WRITE = _FD_SAFE and os.rename in os.supports_dir_fd and os.unlink in os.supports_dir_fd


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


def _asked(st: os.stat_result, max_bytes: Optional[int], admit: Optional[Admit]) -> Optional[int]:
    """The most of the opened file that may be read: `max_bytes` and what `admit` says of its status, the smaller (None: no limit). `admit` may refuse it with an OSError."""
    allowed = admit(st) if admit is not None else None
    return min((n for n in (max_bytes, allowed) if n is not None), default=None)


def _read_with_stat(root: str, path: str, max_bytes: Optional[int] = None, admit: Optional[Admit] = None) -> tuple[bytes, os.stat_result]:
    with open_regular(root, path) as (handle, st):
        _too_big(st, max_bytes, path)
        max_bytes = _asked(st, max_bytes, admit)
        data = handle.read() if max_bytes is None else handle.read(max_bytes + 1)
        if max_bytes is not None and len(data) > max_bytes:          # it grew while it was read
            raise OSError(errno.EFBIG, f"larger than the {max_bytes} bytes allowed", path)
        return data, st


def read_bytes(root: str, path: str, max_bytes: Optional[int] = None, admit: Optional[Admit] = None) -> bytes:
    """The bytes of the regular file `path` below `root`. Raises OSError (ELOOP for a link in any part of the path, EINVAL for a file that is not a regular one, EACCES for a path outside `root`, EFBIG
    for a file larger than `max_bytes` when that is given: a shell can make a sparse file of any size, and a read that loads it whole would exhaust the host's memory). `admit`: as for `copy_file`."""
    return _read_with_stat(root, path, max_bytes, admit)[0]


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


def digest(root: str, path: str, *, inside_links: bool = False, max_bytes: Optional[int] = None) -> tuple[str, int]:
    """(sha256 hex, size in bytes) of the regular file `path` below `root`, hashed in blocks (memory stays one block whatever the size). Refuses what `open_regular` refuses, and, when `max_bytes` is given, a file
    larger than that (EFBIG), also one that grows past it while it is hashed: a shell can make a sparse file of any size, and hashing it is time the host does not get back."""
    h = hashlib.sha256()
    size = 0
    with open_regular(root, path, inside_links=inside_links) as (handle, st):
        _too_big(st, max_bytes, path)
        for block in iter(lambda: handle.read(_BLOCK), b""):
            h.update(block)
            size += len(block)
            if max_bytes is not None and size > max_bytes:
                raise OSError(errno.EFBIG, f"larger than the {max_bytes} bytes allowed", path)
    return h.hexdigest(), size


def exists_regular(root: str, path: str, max_bytes: Optional[int] = None) -> bool:
    """True when `path` is a regular file below `root`, no part of it is a link and, when `max_bytes` is given, it is no larger than that (a pipe, a socket, a device, a missing name, a path outside `root` or a file over
    the limit is False). Nothing is read. It answers a question about a name; what is then read must still be read through `read_bytes`, `read_text`, `digest` or `copy_file`, which refuse by themselves: the answer can be
    out of date by the next call."""
    try:
        with open_regular(root, path) as (_handle, st):
            return max_bytes is None or st.st_size <= max_bytes
    except OSError:
        return False


def copy_tree(src: str, dst: str, skip: Iterable[str] = (), max_bytes: Optional[int] = None, max_total: Optional[int] = None, max_files: Optional[int] = None) -> list[str]:
    """Copy the regular files and folders below `src` into `dst` (made when missing, files replaced) without following any link, in blocks. A link, a named pipe, a socket, any entry whose name is in `skip`
    (a folder with its content) and, when `max_bytes` is given, any file larger than that are left out; returns their names relative to `src`. A file that turns into a link while the copy runs is refused by
    the read and listed too. `max_total` and `max_files`: the most bytes and files copied in all (a shell can make thousands of sparse files, each under any per-file limit); what is past them is left out and listed."""
    left_out: list[str] = []
    total = count = 0

    def room(st: os.stat_result) -> Optional[int]:
        if max_files is not None and count >= max_files:
            raise OSError(errno.EFBIG, f"past the {max_files} files allowed")
        if max_total is None:
            return None
        if st.st_size > max_total - total:
            raise OSError(errno.EFBIG, f"past the {max_total} bytes allowed in all")
        return max_total - total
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
                total += copy_file(src, os.path.join(here, name), os.path.join(target, name), max_bytes=max_bytes, admit=room)
                count += 1
            except OSError:
                left_out.append(shown)
    return left_out


def copy_file(root: str, src: str, dst: str, max_bytes: Optional[int] = None, dst_root: Optional[str] = None, admit: Optional[Admit] = None) -> int:
    """Copy the regular file `src` below `root` to `dst` (replaced), in blocks, never following a link in any part of `src` (see `open_regular`). Raises OSError for what `open_regular` refuses and for a file larger
    than `max_bytes` when that is given. Only the permission bits and the times are carried over: a setuid or sticky bit is not. It is the `copy_function` for `shutil.copytree` of a builder's folder (see `copy_function`): a
    name that is swapped for a link or a pipe between the listing and the copy is refused here, not followed or waited on. `dst_root`: `dst` is below a folder a builder's shell can write in (a reused template's files go
    into the builder's folder): it is then written as `write_bytes` writes, through a temp name and a rename, with the folders above it made one part at a time with `O_NOFOLLOW`, so what is planted there is replaced or
    refused, never written through. Without it `dst` is the host's own place: a link on the name itself is removed, and the folders above are not looked at.

    `admit(status)` is asked about the file that was OPENED and answers the most bytes of it to read (None: no limit), or raises OSError to refuse it: a running budget over many files (`engine/file_cap.RunCopy`).
    The read is counted: a file that grows past its limit while it is copied is refused (EFBIG) and what was written of it is removed. Returns the bytes copied."""
    copied = 0
    with open_regular(root, src) as (handle, st):
        _too_big(st, max_bytes, src)
        limit = _asked(st, max_bytes, admit)
        _too_big(st, limit, src)
        mode = stat.S_IMODE(st.st_mode) & 0o777      # permission bits only: a setuid or sticky bit is not carried into `site/`
        times = (st.st_atime_ns, st.st_mtime_ns)

        def fill(sink) -> None:
            nonlocal copied
            for block in iter(lambda: handle.read(_BLOCK), b""):
                copied += len(block)
                if limit is not None and copied > limit:
                    raise OSError(errno.EFBIG, f"grew past the {limit} bytes allowed while it was copied", src)
                sink.write(block)
        if dst_root is not None:
            _write_into(dst_root, dst, fill, mode=mode, times=times, parents=True)
            return copied
        if os.path.islink(dst):
            os.unlink(dst)              # the host's own folder, but never write through a link
        try:
            with open(dst, "wb") as sink:
                fill(sink)
        except OSError:
            with contextlib.suppress(OSError):
                os.unlink(dst)              # no half file is left
            raise
    os.chmod(dst, mode)
    os.utime(dst, ns=times)
    return copied


def copy_function(root: str, max_bytes: Optional[int] = None, left_out: Optional[list] = None, max_total: Optional[int] = None) -> Callable[[str, str], None]:
    """The `copy_function` for `shutil.copytree(src, dst, copy_function=...)` of a builder's folder `root` (also the one the copy of a folder beside it uses): every file is opened through `copy_file`, so a name that a
    surviving process swaps for a link or a pipe after the listing is refused at the open, never followed or waited on. A file that is refused (a link, a pipe, a socket, a device, a file over `max_bytes`, one that
    vanished or cannot be read) is left out of the copy and its source path is appended to `left_out` when that list is given, so the caller can say it. A full disk is not a refusal and is raised.
    `max_total`: the most bytes all the files together may be; a file that would pass it is left out too."""
    total = 0

    def room(st: os.stat_result) -> Optional[int]:
        if max_total is None:
            return None
        if st.st_size > max_total - total:
            raise OSError(errno.EFBIG, f"past the {max_total} bytes allowed in all")
        return max_total - total

    def one(src: str, dst: str) -> None:
        nonlocal total
        try:
            total += copy_file(root, src, dst, max_bytes=max_bytes, admit=room)
        except OSError as e:
            if e.errno in (errno.ENOSPC, errno.EDQUOT):
                raise
            if left_out is not None:
                left_out.append(src)
    return one


def _temp_name(name: str) -> str:
    """A name for the temp file beside `name`. It does not hold `name`: a name of 252 characters plus `.md` is a legal file name, and the same name with a prefix and a suffix is not (the file system's limit is
    on the whole name), so an export of such a document used to fail where a shorter one did not (round 6)."""
    return f".sutra-{uuid.uuid4().hex}.tmp"


def _write_into(root: str, path: str, fill: Callable, *, mode: int = 0o644, times: Optional[tuple[int, int]] = None, parents: bool = False) -> None:
    """The one writer below a builder's folder: `fill(sink)` writes the content into a new temp file beside the name, which is then renamed onto the name (a link, a pipe or a file there is REPLACED, never opened or
    followed). The folders above the file are opened with `O_NOFOLLOW` one part at a time (made first when `parents`); a link in any of them is refused. The temp file is removed when anything fails."""
    base = os.path.realpath(root)
    parts = _parts(root, path)
    if not _FD_WRITE:
        here = base
        for part in parts[:-1]:
            here = os.path.join(here, part)
            if _is_link(here):
                raise OSError(errno.ELOOP, "a link is not followed", here)
            if parents:
                os.makedirs(here, exist_ok=True)
        target, tmp = os.path.join(here, parts[-1]), os.path.join(here, _temp_name(parts[-1]))
        try:
            with open(tmp, "xb") as sink:
                fill(sink)
            os.chmod(tmp, mode)
            if times is not None:
                os.utime(tmp, ns=times)
            os.replace(tmp, target)
        finally:
            if os.path.lexists(tmp):
                os.unlink(tmp)
        return
    fd = os.open(base, os.O_RDONLY | _DIRECTORY)
    try:
        for part in parts[:-1]:
            if parents:
                try:
                    os.mkdir(part, 0o755, dir_fd=fd)
                except FileExistsError:
                    pass
            nxt = os.open(part, os.O_RDONLY | _DIRECTORY | _NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = nxt
        tmp = _temp_name(parts[-1])
        leaf = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | _NOFOLLOW | _BINARY, 0o600, dir_fd=fd)
        try:
            with os.fdopen(leaf, "wb") as sink:
                fill(sink)
                sink.flush()      # the times are set after the last byte is written
                os.fchmod(sink.fileno(), mode)
                if times is not None:
                    os.utime(sink.fileno(), ns=times)
            os.rename(tmp, parts[-1], src_dir_fd=fd, dst_dir_fd=fd)
        except BaseException:
            try:
                os.unlink(tmp, dir_fd=fd)
            except OSError:
                pass
            raise
    finally:
        os.close(fd)


def write_bytes(root: str, path: str, data: bytes, *, parents: bool = False) -> None:
    """Write `data` to the file `path` below `root`, without ever writing through what the builder's shell planted: the folders above the file are opened with `O_NOFOLLOW` one part at a time (a link in any of them is
    refused; `parents` makes the missing ones), the data goes to a new temp file in that folder and is renamed onto the name, which REPLACES a link, a pipe or a file that sits there instead of following or opening it.
    A name that is a folder is an error and leaves nothing behind. Where `dir_fd` is missing (Windows) the same is done by a check of every part first: no builder shell is offered there, so that is a floor."""
    _write_into(root, path, lambda sink: sink.write(data), parents=parents)
