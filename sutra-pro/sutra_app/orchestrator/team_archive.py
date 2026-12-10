"""One zip of every file a team made (the header menu's "Download all files"), and the team folder's path for "Copy folder path".

    archive_of(run_dir, scrub)  -> Archive   the files the run's artifact list names (the Files tab's own list), as one zip
    real_path_of(run_dir, name) -> str|None  where one such file is on this computer (D570: the desktop app's "Open in default app")
    tilde(path, home)           -> str       a path under the owner's home folder written `~/...`

The files are exactly the ones `GET /api/artifacts` lists and `GET /api/artifact` would serve one at a time: the same list
(`j2_artifacts.listing`), the same guard (`views.served_inside`: a name from that list only, no `..`, no absolute path, a regular file of at
most `MAX_FILE` bytes whose real place is inside the run folder, so a link out of the folder is never followed). Nothing else of the folder
is read, and a name in the zip is the name in the list: relative, forward slashes. Text goes through the redactor like every other read of a
run's file; an image or a .docx is stored as it is. The whole zip holds at most `MAX_TOTAL` bytes of files: a file that would pass it is
left out and counted in `skipped`, never cut. Code only: no model call, nothing written to disk.
"""
from __future__ import annotations

import io
import os
import time
import zipfile
from dataclasses import dataclass
from pathlib import PurePath
from typing import Callable

from sutra_app import linksafe
from sutra_app.engine import j2_artifacts
from sutra_app.engine.views import served_inside

__all__ = ["Archive", "MAX_FILE", "MAX_TOTAL", "archive_of", "real_path_of", "tilde"]

MAX_FILE = j2_artifacts.MAX_BYTES                 # 2 MB a file: the cap `GET /api/artifact` reads with
MAX_TOTAL = 20 * 1024 * 1024                      # 20 MB the zip's files together: the cap of an upload (connectors/attachments.py MAX_BYTES)
BINARY = frozenset({".png", ".jpg", ".jpeg", ".gif", ".webp", ".docx", ".pdf"})      # stored as they are; every other file is text and is scrubbed


@dataclass(frozen=True)
class Archive:
    data: bytes
    names: tuple[str, ...]          # what the zip holds, in order
    skipped: int                    # files of the list left out (too big for the total, or not readable)


def archive_of(run_dir: str | None, scrub: Callable[[str], str]) -> Archive:
    """The zip of the run folder's listed files. An empty `names` means there was nothing to put in it."""
    rows = []
    if run_dir:
        found = j2_artifacts.listing(run_dir)
        rows = [*found["deliverables"], *found["records"]]
    out = io.BytesIO()
    names: list[str] = []
    skipped = 0
    total = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for row in rows:
            name = str(row.get("file") or "")
            if not name or name in names:
                continue
            path = served_inside(run_dir, name)
            if path is None:
                continue                                             # not a file of the list, a folder, too big for one file, or outside the run folder
            try:      # (D612, P143): through linksafe, never through a link or a pipe a builder's shell left in the folder after `served_inside` said yes
                with linksafe.open_regular(run_dir, path) as (f, st):
                    body = f.read(MAX_FILE + 1)
            except OSError:
                skipped += 1
                continue
            if len(body) > MAX_FILE:
                continue
            if os.path.splitext(name)[1].lower() not in BINARY:
                body = scrub(body.decode("utf-8", errors="replace")).encode("utf-8")
            if total + len(body) > MAX_TOTAL:
                skipped += 1
                continue
            total += len(body)
            names.append(name)
            info = zipfile.ZipInfo(name, date_time=max(time.localtime(st.st_mtime)[:6], (1980, 1, 1, 0, 0, 0)))      # a zip holds no time before 1980      # the opened file's own time and mode, not those of what the name points to now
            info.external_attr = (st.st_mode & 0xFFFF) << 16
            zf.writestr(info, body, compress_type=zipfile.ZIP_DEFLATED)
    return Archive(out.getvalue(), tuple(names), skipped)


def real_path_of(run_dir: str | None, name: str) -> str | None:
    """The real path of the file `name` of the run, or None when the app would not serve it. The guard is the one `GET /api/artifact` reads with
    (`views.served_inside`: a name from the run's own lists, no `..`, no absolute path, a regular file of at most `MAX_FILE` bytes whose real place is inside
    the run folder), so this names no file the app would not show: a link out of the run folder, a file of another run, a missing file and a folder give None."""
    if not run_dir:
        return None
    path = served_inside(run_dir, name)
    return os.path.realpath(path) if path else None


def tilde(path: str, home: str) -> str:
    """`path` written `~/...` when it lies under `home` (the home folder itself is `~`); any other path is returned as it is."""
    if not path:
        return ""
    try:
        rest = PurePath(path).relative_to(PurePath(home))
    except ValueError:
        return path
    return "~" if str(rest) == "." else "~/" + rest.as_posix()
