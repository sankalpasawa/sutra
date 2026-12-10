"""The one place that says whether a BUILDER call may have a shell (D628).

Where a sandboxed command can read the environment of the owner's other programs (API keys are often kept there), a builder gets no shell, whatever the provider, and keeps its file tools. It is the probe of
`shell_gate.peers_hidden` that says which computer is which; every doubt is "no shell". No setting, switch or variable turns it back on.

A builder call is one that carries the engine's builder tools (`run_tools`) or whose tag says `role` builder (the engine's own tag). Nothing here reads a tool's name, a model's text or a system's version.

    closed()          True while no builder may have a shell
    hold_grant(g)     the tools grant a builder call may be started with
    hold(plan)        what of a `TurnPlan` changes for a builder call. `TurnPlan` itself asks, so no caller can make a plan that skips it
    line()            one plain sentence for the owner while the shell is off, else ""
"""
from __future__ import annotations

import sys
from typing import Any

from . import shell_gate
from .node_tools import NARROWEST, narrow

__all__ = ["closed", "is_builder", "hold_grant", "hold", "line", "OFF_LINE"]

OFF_LINE = ("Builders have no shell on this computer: the app could not show that a command run in a sandbox here is kept away from your other programs' environment variables, where API keys are often kept. "
            "Builders keep their file tools, with no commands and no web. This does not cover every call: some others, such as Codex calls that are not a builder's, may still be able to read those variables.")


def closed() -> bool:
    """Is the builder shell off on this computer now? The platform only picks which sandbox the probe tries; one with none to try is closed."""
    try:
        platform = "linux" if sys.platform.startswith("linux") else sys.platform
        return not shell_gate.peers_hidden(platform)
    except Exception:                                   # noqa: BLE001  (any doubt is the closed value)
        return True


def is_builder(tag: Any, run_tools: Any = None) -> bool:
    return run_tools is not None or getattr(tag, "role", None) == "builder"


def hold_grant(grant: Any) -> Any:
    """`grant` as a builder call may be started with it. A grant already taken down to the file tools (`confined`, D619) is returned as it is. Any other keeps its whole list only when the engine's sandbox
    is on and ready (D604) and `closed()` says no; else it is the list of a step of a project: the file tools in its own folder, no shell and no web."""
    if grant is None or grant.confined:
        return grant
    if grant.sandbox and grant.sandbox_ready and not closed():
        return grant
    return narrow(grant, NARROWEST)


def hold(plan: Any) -> dict[str, Any]:
    """The fields of `plan` that must change, {} for any call that is not a builder's: the tools grant (`hold_grant`) and, while `closed()`, `shell` (a provider whose program brings a shell of its own
    turns it off) and the owner's folder without its commands."""
    if not is_builder(getattr(plan.ctx, "tag", None), plan.run_tools):
        return {}
    changes: dict[str, Any] = {}
    grant = hold_grant(plan.run_tools)
    if grant is not plan.run_tools:
        changes["run_tools"] = grant
    if closed():
        changes["shell"] = False
        if plan.folder and getattr(plan.folder, "commands", True):
            from .workdir import without_commands          # late: workdir imports base, which imports this module
            changes["folder"] = without_commands(plan.folder)
    return changes


def line() -> str:
    return OFF_LINE if closed() else ""
