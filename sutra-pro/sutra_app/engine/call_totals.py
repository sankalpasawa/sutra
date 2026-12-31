"""What the Map says of a saved run's AI calls: who made each, how long it took and its tokens, read from `calls.jsonl` once per version of the file.

A row of that file holds the whole prompt and reply, so the file of a large run is tens of megabytes; the Map and the groups of files need three small
values of each row and are asked for on every opening of a project. What is kept is those values only, never a prompt or a reply. The file is looked at
on every call (its time and size), so a changed file is read again. Not a J2 file; `j2_map.build` asks it (P327)."""
import json
import os
from functools import lru_cache

KEPT_RUNS = 32


@lru_cache(maxsize=KEPT_RUNS)
def _read(path, mtime_ns, size):
    try:
        with open(path, encoding="utf-8") as f:
            return tuple({"fn": c.get("fn"), "seconds": c.get("seconds"), "tokens": c.get("tokens")} for c in (json.loads(x) for x in f if x.strip()))
    except (OSError, ValueError):
        return ()          # as `j2_map._jsonl`: a file that cannot be read whole says nothing


def rows(d):
    """One small row per call of the run folder `d`, in the order of the file; empty when there is no file or it cannot be read. The rows are shared: read them only."""
    path = os.path.join(d, "calls.jsonl")
    try:
        st = os.stat(path)
    except OSError:
        return ()
    return _read(path, st.st_mtime_ns, st.st_size)
