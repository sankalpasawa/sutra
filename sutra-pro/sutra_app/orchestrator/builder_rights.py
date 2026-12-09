"""What the builder tools of a step of a project may be, as a pure rule (D380, D386): no process, no file, no database, no connector. The Gatekeeper's grant line (`grants.py`) and the router's narrowing
(`connectors/node_tools.py`) both read it, so the words and the enforcement cannot drift apart.

    Read, Glob, Grep       always
    Write, Edit            only inside the step's own working folder
    a shell (Bash)         only when the call runs inside the OS sandbox (D592): its commands write only in the step's folder, cannot read the home folder
                           and reach no host, so a builder can run its own tests; without the sandbox, never (tier 3 is the four git reads of the owner's
                           folder, not a shell)
    WebSearch, WebFetch    never in version 1, whatever the grant holds (D386): tier 4 is "Read GitHub, read only" and it travels the separate tool-profile path, not the builder call

The table is the same for every step. `NodeRights` carries the grant's tiers and commands level to the router so that a router that was made for a node knows it is one (and narrows every builder call of
it, whatever its tag says), and so that a later, deliberate level has somewhere to be read; nothing in it opens a tool today. There is no shell level in the code: the shell follows the sandbox the call
runs in (`ToolGrant.sandbox`, set by the engine), never a string that a grant could happen to hold (D387, m8; D592).
"""
from __future__ import annotations

from dataclasses import dataclass

__all__ = ["NodeRights", "READ_TOOLS", "WRITE_TOOLS", "SHELL_TOOLS", "NARROWEST", "allowed_tools", "words"]

READ_TOOLS = ("Read", "Glob", "Grep")
WRITE_TOOLS = ("Write", "Edit", "MultiEdit")
SHELL_TOOLS = ("Bash",)      # D592: only inside the OS sandbox


@dataclass(frozen=True)
class NodeRights:
    """The two parts of a frozen grant that decide the builder tools: its tiers and its commands level."""

    tiers: tuple[int, ...] = ()
    commands: str = "none"


NARROWEST = NodeRights()


def allowed_tools(rights: NodeRights, sandboxed: bool = False) -> tuple[str, ...]:
    """The tool names a step may be offered, in a fixed order. The same for every step in version 1: `rights` is read by nobody yet, on purpose (see the top of the file). `sandboxed` is whether
    the call runs inside the OS sandbox (`ToolGrant.sandbox`): only then is the shell offered (D592), so a builder can run what it writes."""
    return (*READ_TOOLS, *WRITE_TOOLS, *(SHELL_TOOLS if sandboxed else ()))


def words(rights: NodeRights) -> str:
    """The short, plain part of the grant line that says what the builder tools of the step may do (short: the audit line is cut at 200 characters, D387)."""
    return "own folder; sandboxed shell; no web"
