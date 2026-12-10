"""The limits a host copy of a run folder obeys, so no copy of what a builder wrote is larger than the step itself would have accepted (D612, review rounds 7 and 8).

A builder's shell can make a sparse file of any size in a moment (`truncate -s 200G`: 0 blocks on disk), or thousands of them just under any per-file limit, and a copy of them is real files of that size. The engine
already limits what the folder of a step may be: `J2_AGENT_MAX_BYTES` in all (so also for one file, `j2.read_cap`) and `J2_AGENT_MAX_FILES` files; a folder over either makes the builder's call a `limits` fault, and
the files stay in the run folder. The host's copies of a run (the backup, the team export, the continued run, the upstream and seed copies, the export into the owner's project folder) take the same two limits from
here. `RunCopy` is the running budget of one copy of one run folder, and what a file is held to follows from who writes where it lies:

    the run's own records       the files at the run's top level, written by the host: no limit (but the run's output FILE, when the caller names it, takes the byte limit of one file)
    what the host was given     `inputs/`, `upstream/`, `run_output/` (`given_folders`): copies the host made under limits of its own (an attachment may be 20 MiB, a real run's result 5 MiB): no limit here
    what the host publishes     `site/`, `artifacts/` (`PUBLISHED`): the history of the product, every version and screenshot of it, and each follow-up adds to it, so no total and no count of files. One file is
                                held to the byte limit, and so is what the files of one such folder would ADD to the disk: the bytes they claim and do not take (a sparse file). A real file adds nothing
    every other folder          the builder's own (the output folder, a dry run's work folder, any folder the host does not know): one file, all of them together and the number of them take the step's limits

The builder's folder is the one its shell can write in (`connectors/shell_settings`: writes only in the folder of the call), and it is the output folder the run's own records name, so a type called like one of the
host's folders is still treated as the builder's. A file past a limit raises OSError(EFBIG) with the reason as its message: the caller leaves it out and names it.

A builder's shell can also leave a file or folder the host cannot read (`chmod 000` on its own file, a folder without the search right, folders nested past the path limit). One such entry stopped a whole
backup (review round 9). `unreadable` says so of a SOURCE entry, so a copy of a run folder leaves it out and names it; a failure on the writing side is still a failure.
"""
from __future__ import annotations

import errno
import json
import os
from collections.abc import Callable, Iterable
from pathlib import PurePosixPath
from typing import Optional

from sutra_app import linksafe

__all__ = ["INPUTS_FOLDER", "PUBLISHED", "UPSTREAM_FOLDER", "RunCopy", "builder_folders_of", "given_folders", "smallest_first", "step_file_cap", "step_files_cap", "unreadable", "unreadable_why"]

INPUTS_FOLDER = "inputs"          # the files a run was given (D451): `orchestrator/run_inputs.materialize` writes them
UPSTREAM_FOLDER = "upstream"      # earlier work copied in for reference: `engine/host/loop`
PUBLISHED = ("site", "artifacts")      # the trees of a product's history: the engine writes the versions, screenshots and documents (`rehydrate.RUN_TREES`)


def step_file_cap() -> int:
    """The most one file of a builder's folder may be, and the most the folder may hold: the step's own byte limit (`J2_AGENT_MAX_BYTES`, its default when unset or no number). Looked up when called: j2 reads its environment when it is imported."""
    from . import j2
    return j2.read_cap()


def step_files_cap() -> int:
    """The most files a builder's folder may hold: the step's own `J2_AGENT_MAX_FILES` (`j2.files_cap`)."""
    from . import j2
    return j2.files_cap()


def given_folders() -> tuple[str, ...]:
    """The folders of a run that hold what the host was given or recorded, each copied under a limit of its own: the run's inputs, the upstream work and the results of real runs (`run_output.json`'s own folder name)."""
    from . import runout
    return (INPUTS_FOLDER, UPSTREAM_FOLDER, str(runout.config()["folder"]))


def builder_folders_of(run_dir) -> set[str]:
    """The output types the run's own records name (the header of `chat.jsonl`, `summary.json`'s `output_type`): a folder output is built in the folder of its type's name. What cannot be read names nothing."""
    names: set[str] = set()
    try:
        with open(os.path.join(run_dir, "chat.jsonl"), encoding="utf-8") as handle:
            names.add(str(json.loads(handle.readline()).get("output") or ""))
    except (OSError, ValueError, AttributeError):
        pass
    try:
        with open(os.path.join(run_dir, "summary.json"), encoding="utf-8") as handle:
            names.add(str(json.load(handle).get("output_type") or ""))
    except (OSError, ValueError, AttributeError):
        pass
    return names - {""}


# What the system answers when an entry itself cannot be read: no right to it (or to search a folder above it), or a path longer than it takes.
_UNREADABLE = (errno.EACCES, errno.EPERM, errno.ENAMETOOLONG)


def unreadable_why(exc: BaseException) -> str:
    """"cannot be read (...)" when `exc` is the system refusing to read an entry, else ""."""
    return f"cannot be read ({exc.strerror})" if isinstance(exc, OSError) and exc.errno in _UNREADABLE else ""


def unreadable(root, path) -> str:
    """Why the file `path` below `root` cannot itself be read (""): its status is asked by its whole path (a path past the limit is not one the host or a restore can use) and it is opened as `linksafe` opens it.
    Asked after a copy failed, so that only the SOURCE's refusal leaves a file out: a destination that cannot be written is still an error."""
    try:
        os.lstat(path)
        with linksafe.open_regular(str(root), str(path)):
            return ""
    except OSError as exc:
        return unreadable_why(exc)


def smallest_first(paths: Iterable, path_of: Callable = lambda item: item) -> list:
    """`paths` with the smallest files first (a stable order): when a folder is over its limits, the copy keeps as many of its files as it can, and a few huge ones cannot take the place of all the others."""
    def size(item) -> int:
        try:
            return os.lstat(path_of(item)).st_size
        except (OSError, ValueError):      # gone, or no file name at all: the copy says so
            return 0
    return sorted(paths, key=size)


def _over(why: str, rel: str) -> OSError:
    return OSError(errno.EFBIG, why, rel)


class RunCopy:
    """The running budget of ONE copy of ONE run folder (see the module text). `builder`: folder names that are the builder's whatever else they are called; `outputs`: top-level files that are the run's output;
    `file_cap`: the most one published or output file may be when the copier already has a limit of its own that is larger than a step's (the upstream copy); the builder's folders always take the step's."""

    def __init__(self, builder: Iterable[str] = (), outputs: Iterable[str] = (), file_cap: Optional[int] = None):
        self.cap = step_file_cap()
        self.files = step_files_cap()
        self.file_cap = file_cap or self.cap
        self._builder = set(builder)
        self._outputs = set(outputs)
        self._given = set(given_folders())
        self._bytes: dict[str, int] = {}
        self._count: dict[str, int] = {}

    def kind(self, rel: str) -> str:
        """"record", "output", "given", "published" or "builder" for the file `rel` (relative to the run folder, `/`)."""
        parts = PurePosixPath(rel).parts
        if len(parts) < 2:
            return "output" if rel in self._outputs else "record"
        if parts[0] not in self._builder:
            if parts[0] in self._given:
                return "given"
            if parts[0] in PUBLISHED:
                return "published"
        return "builder"

    def admit(self, rel: str, status: os.stat_result) -> Optional[int]:
        """Decide on the file `rel` from the status of the OPENED file: the most bytes of it that may be read (None: no limit). Raises OSError(EFBIG, why) when it is not to be copied."""
        kind = self.kind(rel)
        if kind in ("record", "given"):
            return None
        top = PurePosixPath(rel).parts[0]
        if kind != "builder":
            if status.st_size > self.file_cap:
                raise _over(f"larger than the {self.file_cap} bytes one file of a step's folder may be", rel)
            if kind == "published":
                blocks = getattr(status, "st_blocks", None)      # not told on Windows, where no builder shell is offered (D571)
                added = 0 if blocks is None else max(0, status.st_size - blocks * 512)
                if added and self._bytes.get(top, 0) + added > self.cap:
                    raise _over(f"takes less disk than its size, and the copies of such files of {top}/ would add more than the {self.cap} bytes a step's folder may hold", rel)
                self._bytes[top] = self._bytes.get(top, 0) + added
            return self.file_cap
        if status.st_size > self.cap:
            raise _over(f"larger than the {self.cap} bytes one file of a step's folder may be", rel)
        if self._count.get(top, 0) >= self.files:
            raise _over(f"past the {self.files} files a step's folder may hold", rel)
        left = self.cap - self._bytes.get(top, 0)
        if status.st_size > left:
            raise _over(f"past the {self.cap} bytes a step's folder may hold in all", rel)
        return left

    def took(self, rel: str, size: int) -> None:
        """`size` bytes of `rel` were copied: a file of the builder's folders counts against its folder's limits."""
        if self.kind(rel) == "builder":
            top = PurePosixPath(rel).parts[0]
            self._bytes[top] = self._bytes.get(top, 0) + size
            self._count[top] = self._count.get(top, 0) + 1

    def copy(self, rel: str, copier: Callable[[Callable[[os.stat_result], Optional[int]]], int]) -> int:
        """`copier(admit)` copies the file `rel`, asking `admit` about the file it opened, and returns the bytes it copied; they are charged."""
        size = copier(lambda status: self.admit(rel, status))
        self.took(rel, size)
        return size
