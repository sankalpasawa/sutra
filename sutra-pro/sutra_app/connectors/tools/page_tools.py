"""D750: `page_check`, a browser for the AI calls that build or audit: `python -m sutra_app.connectors.tools.page_tools --root <folder>`.

A tools call's own commands run in the CLI's OS sandbox, where Chrome does not start (crashpad and its profile need what the
fence denies). This MCP server is started by the CLI itself, outside that sandbox, and opens in headless Chrome only an HTML
file inside `--root` (the call's own folder: a builder's output, Audit's copy of it). It reuses code's own page checks
(`engine/j2_check.py`): the render check (script errors, overflow, forms, sizes), behaviour steps if the caller gives some,
and a screenshot sent back as an image, so the model sees the page it made. Nothing outside the folder is read; nothing is
written there (the checks work in temporary folders)."""
from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import tempfile
from typing import Optional

from . import shell_tools, trial_tools
from .mcp_server import McpServer, serve
from .profiles import ToolError, ToolSpec

SERVER_NAME = "sutra_page"                      # Claude's tool: mcp__sutra_page__page_check
TOOL = f"mcp__{SERVER_NAME}__page_check"
COMMAND_TOOL = f"mcp__{SERVER_NAME}__{shell_tools.NAME}"      # D768
TRIAL_TOOL = f"mcp__{SERVER_NAME}__{trial_tools.NAME}"      # D797


def _page(root: str, name: str) -> tuple[str, str]:
    """(path, text) of an HTML file inside root; ToolError for anything else (a path out of the folder, a link out of it, no file)."""
    base = os.path.realpath(root)
    path = os.path.realpath(os.path.join(base, name or "index.html"))
    if not path.startswith(base + os.sep):
        raise ToolError("outside", f"{name!r} is not inside the folder this call works in")
    if not os.path.isfile(path):
        raise ToolError("missing", f"{name!r} is not a file in the folder")
    with open(path, encoding="utf-8", errors="replace") as f:
        return path, f.read()


def check(root: str, args: dict) -> dict:
    from sutra_app.engine import j2_check
    from sutra_app.engine.j2 import with_base
    steps = args.get("steps") or []
    if not isinstance(steps, list) or not all(isinstance(s, str) for s in steps):
        raise ToolError("invalid_arguments", "steps must be a list of strings")
    path, html = _page(root, args.get("file") or "index.html")
    html = with_base(html, os.path.dirname(path))      # the page's own scripts, styles and images load from its folder
    out = {"file": os.path.relpath(path, os.path.realpath(root)), "render": j2_check.check(html)}
    if steps:
        try:
            out["steps"] = j2_check.run_steps(steps, lambda ops: j2_check.behavior(html, ops))
        except ValueError as e:
            raise ToolError("steps", str(e)) from None
    with tempfile.TemporaryDirectory() as tmp:
        shot = j2_check.screenshot(html, os.path.join(tmp, "shot.png"))
        if shot:
            with open(shot, "rb") as f:
                out["_png"] = base64.b64encode(f.read()).decode()
            out["screenshot"] = "the page as it first opens, before any step (phone left, desktop right)"
    return out


def tool_specs(root: str) -> list[ToolSpec]:
    from sutra_app.engine.j2_check import MAX_STEPS, STEP_ARGS
    return [ToolSpec(
        "page_check",
        "Open an HTML file of your folder in a real browser (headless Chrome) and get back: script errors, overflow, forms and sizes at phone, "
        "tablet and desktop widths; the result of each step if you give steps; and a screenshot (phone and desktop) of the page as it first opens, before any step. Use it to see "
        f"that what you built works before you hand it over. Steps (at most {MAX_STEPS}), one per string, start with: {', '.join(STEP_ARGS)}; "
        "e.g. \"click #start\", \"set #q pasta\", \"press Space\", \"wait 1\", \"expect-text #score 1\", \"expect-visible .card\".",
        {"type": "object", "properties": {
            "file": {"type": "string", "description": "the page, relative to your folder (default index.html)"},
            "steps": {"type": "array", "items": {"type": "string"}, "description": "behaviour steps to run on the page, in order"}},
         "additionalProperties": False},
        lambda a: check(root, a))]


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="sutra_app.connectors.tools.page_tools")
    parser.add_argument("--root", required=True, help="the only folder whose pages may be opened")
    parser.add_argument("--commands", metavar="STATE", help="also offer run_command, a command line in the app's Windows sandbox; STATE is the folder for its own files (D768)")
    parser.add_argument("--any-host", action="store_true", help="its commands may reach any site on the internet")
    parser.add_argument("--trial-hosts", metavar="JSON", help="also offer try_real_run: the real run's hosts, a JSON list (D797)")
    args = parser.parse_args(argv)
    args.root = os.path.realpath(args.root)
    if sys.platform.startswith("win"):      # D768: Windows looks for a program by name in the current folder first, and the CLI starts this in the builder's own
        os.chdir(os.environ.get("SystemRoot") or r"C:\Windows")
    trial = trial_tools.tool_specs(args.root, json.loads(args.trial_hosts)) if args.trial_hosts is not None else []      # D797
    serve(McpServer(tool_specs(args.root) + (shell_tools.tool_specs(args.root, args.commands, any_host=args.any_host) if args.commands else []) + trial),
          sys.stdin, sys.stdout)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
