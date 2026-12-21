"""What the builder tools of a step of a project may be, as a pure rule (D380, D386): no process, no file, no database, no connector. The Gatekeeper's grant line (`grants.py`) and the router's narrowing
(`connectors/node_tools.py`) both read it, so the words and the enforcement cannot drift apart.

    Read, Glob, Grep       always
    Write, Edit            only inside the step's own working folder
    a shell (Bash)         only inside the Claude program's own sandbox, on and ready (D649, as D604 for any run): writes in the folder, reads fenced, a start that fails closed
    WebSearch, WebFetch    the same (D649); without a ready sandbox neither is offered (D386), except on native Windows, which has no sandbox for the Claude program: there the web tools stay, unsandboxed (D684). Tier 4 ("Read GitHub, read only") still travels the tool-profile path

The table is the same for every step. `NodeRights` carries the grant's tiers and commands level to the router so that a router that was made for a node knows it is one (and narrows every builder call of
it, whatever its tag says), and so that a later, deliberate level has somewhere to be read; nothing in it opens a tool today. There is no shell level in the code: adding one is a decision, with its own
sandbox check, and not a string that a grant could happen to hold (D387, m8).
"""
from __future__ import annotations

from dataclasses import dataclass

__all__ = ["NodeRights", "READ_TOOLS", "LISTING_TOOLS", "WRITE_TOOLS", "NARROWEST", "allowed_tools", "words"]

# The one place the file tools of the Claude CLI are named (D604): the rights table. `connectors/workdir.py` (a chat's tools) reads it, so a tool cannot be a file tool in one list and not in another. Nothing sorts a
# grant's tools into file tools and the rest by these names any more (D619): `connectors/node_tools.narrow` takes a grant down to this table and says so on the grant (`confined`), and the settings builder reads that fact.
READ_TOOLS = ("Read", "Glob", "Grep")          # what a step of a project is always given
LISTING_TOOLS = ("LS",)                        # read-only too, and given to a chat with a folder, but a step is not offered it
WRITE_TOOLS = ("Edit", "MultiEdit", "Write")


@dataclass(frozen=True)
class NodeRights:
    """The two parts of a frozen grant that decide the builder tools: its tiers and its commands level."""

    tiers: tuple[int, ...] = ()
    commands: str = "none"


NARROWEST = NodeRights()


def allowed_tools(rights: NodeRights) -> tuple[str, ...]:
    """The tool names a step may be offered, in a fixed order. The same for every step in version 1: `rights` is read by nobody yet, on purpose (see the top of the file)."""
    return (*READ_TOOLS, *WRITE_TOOLS)


def words(rights: NodeRights, *, ready: bool | None = None, windows: bool | None = None) -> str:
    """The short, plain part of the grant line that says what the builder tools of the step may do (short: the audit line is cut at 200 characters, D387).
    D792: it follows the router's own choice (`Router.tools_for`): with the sandbox on and ready, J2's whole list, a shell and the web inside it (D649);
    without it the file tools only. On native Windows, where the Claude program has no sandbox (D571), the web tools too, unsandboxed (D684), and with the
    app's own sandbox ready its command line in that sandbox (`run_command`, D768) in place of a shell. `ready` is whether the sandbox that fences
    commands is ready (the Claude program's elsewhere, the app's own on Windows) and `windows` the platform, read as `llm.ask` reads them when not given."""
    if ready is None or windows is None:
        live_ready, live_windows = _sandbox_now()
        ready, windows = live_ready if ready is None else ready, live_windows if windows is None else windows
    if windows:      # every line is at most 35 characters, the old one's length, so the longest grant line still fits in 200
        return "own folder; web, sandboxed commands" if ready else "own folder; web, no shell"
    return "own folder; shell and web sandboxed" if ready else "own folder; file tools only"


def _sandbox_now() -> tuple[bool, bool]:
    """(ready, windows) now, from the read a builder call's grant takes (`llm.ask`): `grant_sandbox_flags`'s ready, or on Windows
    `own_sandbox` (D768); a read that fails is not ready."""
    from sutra_app.engine import llm, winsandbox      # lazily: the orchestrator's rule stays importable on its own
    windows = winsandbox.is_windows()
    try:
        state = llm.sandbox_state()
        return (state.state == "ready") if windows else llm.grant_sandbox_flags(state, windows)[1], windows
    except Exception:      # noqa: BLE001  (an unreadable sandbox fences nothing, so the line must not claim one)
        return False, windows
