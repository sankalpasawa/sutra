"""What a builder's shell can leave in its own folder that the host cannot read (D612, review round 9): its own file without the read right, a folder without the search or the list right, and a file whose
whole path is longer than the system takes. `left` makes one of them below `folder` and takes it away again, so the test's temporary folder can be removed."""
from __future__ import annotations

import contextlib
import os
import shutil
import sys
from pathlib import Path

import pytest

KINDS = ("no_read_file", "no_search_folder", "no_list_folder", "past_path_limit")

needs_rights = pytest.mark.skipif(sys.platform == "win32" or getattr(os, "geteuid", lambda: 0)() == 0, reason="no file rights to take away here (Windows, or the root user, whom they do not stop)")


@contextlib.contextmanager
def left(folder: Path, kind: str):
    """Yields (the entry the host cannot read, a file name at or below it), both relative to `folder` with `/`."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    if kind == "no_read_file":
        (folder / "locked.txt").write_text("x", encoding="utf-8")
        os.chmod(folder / "locked.txt", 0)
        try:
            yield "locked.txt", "locked.txt"
        finally:
            os.chmod(folder / "locked.txt", 0o600)
    elif kind in ("no_search_folder", "no_list_folder"):
        (folder / "sub").mkdir()
        (folder / "sub" / "a.txt").write_text("x", encoding="utf-8")
        os.chmod(folder / "sub", 0o600 if kind == "no_search_folder" else 0)
        try:
            yield ("sub/a.txt" if kind == "no_search_folder" else "sub"), "sub/a.txt"
        finally:
            os.chmod(folder / "sub", 0o700)
    else:
        limit = os.pathconf(folder, "PC_PATH_MAX")
        here, parts, back = len(os.path.realpath(folder)), [], os.getcwd()
        try:
            os.chdir(folder)
            while limit - here > 200:      # folders the system still lists
                os.mkdir("d" * 100)
                os.chdir("d" * 100)
                parts.append("d" * 100)
                here += 101
            name = "f" * (limit - here + 20)      # the whole path of this one file is past the limit
            Path(name).write_text("x", encoding="utf-8")
            parts.append(name)
        finally:
            os.chdir(back)
        try:
            yield "/".join(parts), "/".join(parts)
        finally:
            shutil.rmtree(folder / parts[0], ignore_errors=True)
