"""What the builder tools of a step of a project may be, enforced (D380): the router takes J2's tool list for a call of a node down to what the node's frozen grant allows. The rule itself is pure and lives in
`orchestrator/builder_rights.py` (the grant line reads it too); this module applies it to a `ToolGrant`.

J2's builder asks for Claude's whole tool list in its own folder. For an ordinary run that is how it has always been. A step of a project holds a GRANT, which is the owner's word about what the step may do, so
the host (the router, never the vendored engine) narrows the list before the call is planned. A tool the rule does not name is never allowed (deny by default). A step whose rights are not known gets the
narrowest list, never the widest.
"""
from __future__ import annotations

import re
from pathlib import Path

from sutra_app.engine.port import ToolGrant
from sutra_app.orchestrator.builder_rights import (
    NARROWEST, READ_TOOLS, WRITE_TOOLS, NodeRights, allowed_tools, words,
)

__all__ = ["NodeRights", "READ_TOOLS", "WRITE_TOOLS", "NARROWEST", "allowed_tools", "narrow", "tool_note", "words"]


_GLOB_OR_SYNTAX = re.compile(r"([\\*?\[\]()])")
_DRIVE = re.compile(r"^([A-Za-z]):(?:/|$)")


def confined_rules(path: str) -> list[str]:
    """Permission rules that let the file tools write only below `path` (D387, m2). `Edit(./**)` is the one that confines: it is relative to the call's working folder, which is this folder, and it
    needs no spelling of a path. The absolute rule is a second line and is only as good as its spelling: the program's form is `//<path from the root>`; a Windows path `C:\\a\\b` is `//c/a/b`; a character
    that is part of a rule's own syntax (`* ? [ ] ( )` and the backslash) in the folder's name is escaped, so a folder called `(work)` is not read as a pattern."""
    slashed = path.replace("\\", "/") if _DRIVE.match(path.replace("\\", "/")) else Path(path).as_posix()
    drive = _DRIVE.match(slashed)
    if drive:
        absolute = "//" + drive.group(1).lower() + slashed[2:]
    else:
        absolute = "/" + slashed if slashed.startswith("/") else "//" + slashed
    escaped = _GLOB_OR_SYNTAX.sub(lambda m: "\\" + m.group(1), absolute)
    return [f"Edit({escaped.rstrip('/')}/**)", "Edit(./**)"]


def narrow(grant: ToolGrant, rights: NodeRights) -> ToolGrant:
    """`grant` taken down to `rights`: only the tools that rights allow, the allow rules of the ones kept, and the file-writing tools allowed only inside the call's own folder."""
    allowed = set(allowed_tools(rights))
    tools = tuple(name for name in grant.tools if name in allowed) or READ_TOOLS
    writes = any(name in WRITE_TOOLS for name in tools)
    rules: list[str] = []
    for rule in grant.allow:
        base = rule.split("(", 1)[0].strip()
        if base in WRITE_TOOLS:
            continue                                   # replaced below by the rules that stay inside the folder
        if base in tools and rule not in rules:
            rules.append(rule)
    for name in tools:                                 # a tool the engine named without a rule still needs its plain rule
        if name not in WRITE_TOOLS and name not in rules and not any(r.split("(", 1)[0].strip() == name for r in rules):
            rules.append(name)
    if writes:
        rules.extend(confined_rules(grant.cwd))
    return grant.model_copy(update={"tools": tools, "allow": tuple(rules)})


_NOTE_ORDER = (*READ_TOOLS, *WRITE_TOOLS)
_WEB_TOOLS = ("WebSearch", "WebFetch")


def tool_note(grant: ToolGrant) -> str:
    """The note a builder is given about its own tools when the router took them down to file tools (D601): the prompt J2 wrote for it says to run commands, run the test and use the
    web, which is true of an ordinary run and not of a step of a project (D380, D387). The note is built from the grant that is really sent, so the words and the enforcement cannot drift:
    a grant that holds `Bash` gets `""` and the prompt stays as it was. Pure text, ASCII, no secret, no brace."""
    if "Bash" in grant.tools:
        return ""
    names = [name for name in _NOTE_ORDER if name in grant.tools]
    writes = any(name in WRITE_TOOLS for name in names)
    web = any(name in grant.tools for name in _WEB_TOOLS)
    lines = [
        "YOUR TOOLS IN THIS STEP (this is the truth, and it overrides any line above or in your task that tells you to run a command, run the test, or use the web or the network):",
        f"You have file tools only: {', '.join(names) or 'none'}. "
        + ("You can write and edit files only inside your own working folder. " if writes else "You cannot write or edit any file. ")
        + "You cannot run any command: there is no shell, so you cannot run the test, the program or a package manager."
        + ("" if web else " You have no web search or fetch."),
        "If your workflow names a test, the host runs it itself after your call, on a copy of your folder with the form's runner, and gives you the result if it fails. "
        "So write the files and the test so that they pass when the host runs them, and read your code against your test before you finish. Do not say that you ran anything. "
        "Do not report the work as untested or failed only because you could not run it: a test you did not run is checked by the host, not by you.",
        "A program that needs a service credential (an API key, a token) is verified by the owner's real run, not by you: you have no credential. "
        "Write it to take the credential from its settings or its environment, and test it against a fake service.",
    ]
    return "\n".join(lines)
