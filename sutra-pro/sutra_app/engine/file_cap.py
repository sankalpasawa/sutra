"""The one byte limit a host copy of a builder's file obeys (D612, review round 7).

A builder's shell can make a sparse file of any size in a moment (`truncate -s 200G`: 0 blocks on disk), and a copy of it is a real file of that size. The engine already limits what one file of a builder's folder may be (the
step's own `J2_AGENT_MAX_BYTES`, `j2.read_cap`: a folder with a file over it makes the builder's call a `limits` fault, and every host read of the folder refuses a file over it). The host's other copies of that folder (the
backup, the team export, the continued run) take the same limit from here, so no copy is larger than the step itself would have accepted.
"""
from __future__ import annotations

__all__ = ["step_file_cap"]


def step_file_cap() -> int:
    """The most one file of a builder's folder may be: the step's own byte limit (`J2_AGENT_MAX_BYTES`, its default when unset or no number). Looked up when called: j2 reads its environment when it is imported."""
    from . import j2
    return j2.read_cap()
