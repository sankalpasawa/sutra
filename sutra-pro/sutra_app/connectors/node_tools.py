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

__all__ = ["NodeRights", "READ_TOOLS", "WRITE_TOOLS", "NARROWEST", "WEB_TOOLS", "allowed_tools", "narrow", "keep_web", "words"]

WEB_TOOLS = ("WebSearch", "WebFetch")      # D684: the program's own web tools; they run no command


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


_RELATIVE_PATTERN = re.compile(r"[\w.*?\[\]@+,= /-]+")      # what a path pattern inside the folder may be made of: no `$ % ~ : ( )`, so no variable, home, drive, URL or second rule; no `{ }`: a brace list `{..,x}` names a step the `..` test below does not see


def _stays_inside(rule: str) -> bool:
    """Is this allow rule safe to keep because its path pattern is RELATIVE to the call's own folder (D604)? Deny by default: a pattern is kept only when it is spelled as a relative path (`./x`, `x`,
    `docs/*.md`, `.\\x`), every other spelling is not, whatever it means to the program: `//x` or `/x` (absolute, or the settings' root), a UNC path `\\\\srv\\share`, `\\\\?\\C:\\x`, a drive `C:/x`,
    `~`, `$HOME`, `%USERPROFILE%`, `file:///x`, a `..` step, a parenthesis (a second rule), and text after the closing `)`. A bare tool name has no pattern and stays. A rule that is not kept costs
    nothing: its tool keeps the plain rule, which `blockReadsOutsideWorkingDirectories` bounds."""
    if "(" not in rule:
        return True
    text = rule.strip()
    if not text.endswith(")"):
        return False
    pattern = text.split("(", 1)[1][:-1].strip().replace("\\", "/")
    return bool(_RELATIVE_PATTERN.fullmatch(pattern)) and not pattern.startswith("/") and ".." not in (part.strip() for part in pattern.split("/"))      # each step is stripped: `.. ` may be read as `..`


def narrow(grant: ToolGrant, rights: NodeRights) -> ToolGrant:
    """`grant` taken down to `rights`: only the tools that rights allow, the allow rules of the ones kept (a rule whose path is not spelled relative to the call's folder is dropped, D604:
    the tool then keeps its plain rule, bounded by `blockReadsOutsideWorkingDirectories`), and the file-writing tools allowed only inside the call's own folder. The result is `confined` (D619): it holds only
    what the rights table names, tools the program runs in its own process under its permission rules, and the grant says so, so the settings builder never has to tell one tool from another by its name."""
    allowed = set(allowed_tools(rights))
    tools = tuple(name for name in grant.tools if name in allowed) or READ_TOOLS
    writes = any(name in WRITE_TOOLS for name in tools)
    rules: list[str] = []
    for rule in grant.allow:
        base = rule.split("(", 1)[0].strip()
        if base in WRITE_TOOLS or not _stays_inside(rule):
            continue                                   # a write rule is replaced below by the rules that stay inside the folder; a rule that is not plainly inside it is not kept
        if base in tools and rule not in rules:
            rules.append(rule)
    for name in tools:                                 # a tool the engine named without a rule still needs its plain rule
        if name not in WRITE_TOOLS and name not in rules and not any(r.split("(", 1)[0].strip() == name for r in rules):
            rules.append(name)
    if writes:
        rules.extend(confined_rules(grant.cwd))
    return grant.model_copy(update={"tools": tools, "allow": tuple(rules), "confined": True})


def keep_web(narrowed: ToolGrant, grant: ToolGrant) -> ToolGrant:
    """D684: `narrowed` with the web tools `grant` asked for put back (WebSearch, WebFetch and their own allow rules, `WebFetch(domain:*)` among
    them), for native Windows, where the Claude program has no sandbox (D571) and a builder would otherwise never search or open a page. They run
    no command and write no file; the shell stays out. The result is no longer `confined` (D619): it holds more than the file tools."""
    web = tuple(name for name in grant.tools if name in WEB_TOOLS and name not in narrowed.tools)
    if not web:
        return narrowed
    rules = [r for r in grant.allow if r.split("(", 1)[0].strip() in web and r not in narrowed.allow]
    rules += [name for name in web if not any(r.split("(", 1)[0].strip() == name for r in rules)]
    return narrowed.model_copy(update={"tools": (*narrowed.tools, *web), "allow": (*narrowed.allow, *rules), "confined": False})
