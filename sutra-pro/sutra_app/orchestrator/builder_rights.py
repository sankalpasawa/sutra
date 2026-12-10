"""What the builder tools of a step of a project may be, as a pure rule (D380, D386): no process, no file, no database, no connector. The Gatekeeper's grant line (`grants.py`) and the router's narrowing
(`connectors/node_tools.py`) both read it, so the words and the enforcement cannot drift apart.

    Read, Glob, Grep       always
    Write, Edit            only inside the step's own working folder
    a shell (Bash)         only when the host has VERIFIED, for this one call, that the program's own OS sandbox will confine it (D612: `connectors/shell_gate.py`; D592 gave the shell to every sandboxed
                           call, which is wider than that). Otherwise never (tier 3 is the four git reads of the owner's folder, not a shell)
    WebSearch, WebFetch    never in version 1, whatever the grant holds (D386): tier 4 is "Read GitHub, read only" and it travels the separate tool-profile path, not the builder call

The table is the same for every step. `NodeRights` carries the grant's tiers and commands level to the router so that a router that was made for a node knows it is one (and narrows every builder call of
it, whatever its tag says), and so that a later, deliberate level has somewhere to be read; nothing in it opens a tool today. There is no shell level in the code: the shell follows what the host verified
about the call's sandbox (`shell_ok`, from `connectors/shell_gate.decide`, which reads the engine's own sandbox state), never a string that a grant could happen to hold (D387, m8; D592; D612).
"""
from __future__ import annotations

from dataclasses import dataclass

__all__ = ["NodeRights", "READ_TOOLS", "LISTING_TOOLS", "WRITE_TOOLS", "SHELL_TOOLS", "FILE_TOOLS", "NARROWEST", "allowed_tools", "words"]

# The one place the file tools of the Claude CLI are named (D604). `connectors/workdir.py` (a chat's tools) and `connectors/claude.py` (`FILE_TOOLS`, which tells a call that holds only these tools from one
# that holds more) read it, so a tool cannot be a file tool in one list and not in another.
READ_TOOLS = ("Read", "Glob", "Grep")          # what a step of a project is always given
LISTING_TOOLS = ("LS",)                        # read-only too, and given to a chat with a folder, but a step is not offered it
WRITE_TOOLS = ("Edit", "MultiEdit", "Write")
SHELL_TOOLS = ("Bash",)      # D592, D612: only when the host verified the call's sandbox
FILE_TOOLS = frozenset((*READ_TOOLS, *LISTING_TOOLS, *WRITE_TOOLS))      # the tools the CLI runs in its own process, under the permission rules; any other tool is fenced by the sandbox or by nothing


@dataclass(frozen=True)
class NodeRights:
    """The two parts of a frozen grant that decide the builder tools: its tiers and its commands level."""

    tiers: tuple[int, ...] = ()
    commands: str = "none"


NARROWEST = NodeRights()


def allowed_tools(rights: NodeRights, shell_ok: bool = False) -> tuple[str, ...]:
    """The tool names a step may be offered, in a fixed order. `rights` is read by nobody yet, on purpose (see the top of the file). `shell_ok` is the host's verdict for THIS call
    (`shell_gate.decide`: the engine says its sandbox is ready, the program's own sandbox is present and knows the settings, nothing else can switch it off): only then is the shell offered (D612)."""
    return (*READ_TOOLS, *WRITE_TOOLS, *(SHELL_TOOLS if shell_ok else ()))


def words(rights: NodeRights) -> str:
    """The short, plain part of the grant line that says what the builder tools of the step may do (short: the audit line is cut at 200 characters, D387). It does not say a shell exists: whether
    a call has one is decided when the call is made (D612), and the call's own record says which it was."""
    return "own folder; shell if verified; no web"
