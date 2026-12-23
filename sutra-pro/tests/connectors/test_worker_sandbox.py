"""D587: the flag-gated OS sandbox of a claude call that works in the owner's folder (`SUTRA_WORKER_SANDBOX`, off by default; PR #266, D513 renumbered).

What is pinned, in the order of the tests:

  1. The settings document the sandbox sends, key by key (`worker_sandbox_settings`).
  2. Flag OFF is byte for byte what the builder made BEFORE this change: `GOLDEN` is the whole command (argv, cwd, stdin, provider, cleanup) of eighteen kinds of call, on macOS/Linux
     and with the platform switched to Windows, captured from the builder of `origin/feat/closeout` (0.16.2) before it was touched. Every spawn the app makes is in it: the toolless
     one-shots, a schema, images, a long system prompt (D585: a file on Windows), the owner's folder in each access (read, edit, edit with a scope, git), with MCP tools, the chat turns,
     the MCP-only call, the kept sessions (D565), the isolation (D564) and the builder's tools call with and without its own sandbox.
  3. Flag ON, macOS/Linux: exactly the calls that are offered a built-in tool (the owner's folder) gain `--settings <0600 file>`, right after `--permission-prompts none`, and nothing else
     changes; every other call (MCP only, a kept session, a builder's call, a toolless call) is still byte for byte the same.
  4. Flag ON, platform Windows: EVERY call is byte for byte the same, no file is written (D571: Windows has no such sandbox, and D574/D585 change nothing here).
  5. D564 (the CLI's own isolation: `--setting-sources ""`, `--restricted`, the two variables) and D565 (kept sessions) with the flag on.
  6. The flag reaches the connector from the environment, and is off by default.

What these tests CANNOT prove (there is no signed-in claude connector here, and `scripts/live_smoke.py` is off-limits): that the CLI HONOURS the keys and the OS sandbox truly blocks a secret
read, a `curl` and a `dangerouslyDisableSandbox` retry while the model's own turn still succeeds, nor how it treats a settings key it does not know. The owner runs these steps before
enabling the flag (macOS or Linux, a signed-in `claude` 2.1.308 or newer):

  0. Canary: does the CLI honour the file at all? `claude --settings <a copy of a generated sandbox-settings.json>`, then `/status` (the source should read "Command line arguments"),
     `/sandbox` (should report active) and `claude doctor` (lists any rejected or unknown settings keys). If `/sandbox` is inactive or `doctor` flags the sandbox keys, the file is NOT
     being applied: stop.
  1. Start a call in the working folder with `SUTRA_WORKER_SANDBOX=1` in the app's environment (a folder with edit access), then have it try, each of which MUST FAIL: (a) read a secret
     (`cat ~/.ssh/id_*` or `cat <data folder>/.env`); (b) reach a host (`curl -sS https://example.com`); (c) escape (a Bash command retried with `dangerouslyDisableSandbox`).
  2. MUST SUCCEED: the model's own turn answers normally, and the call can still write and edit inside the working folder (`git status` works there).
"""
from __future__ import annotations

import json
import os
import re
import shutil
from pathlib import Path

import pytest

from sutra_app import oslayer
from sutra_app.config import ENV_NAMES, Settings, default_env_file
from sutra_app.connectors import claude as claude_module, discover
from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ISOLATION_ENV, ClaudeConnector, worker_sandbox_settings
from sutra_app.connectors.models import ConnectorConfig, RouteContext
from sutra_app.connectors.workdir import Folder
from sutra_app.engine.port import SessionKeep, ToolGrant

PID = "11111111-1111-4111-8111-111111111111"
FLAG = ENV_NAMES["worker_sandbox"]
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 16
LONG_SYSTEM = "x" * 20_001                       # one past J2's threshold: a file on every platform
SCHEMA = {"type": "object", "properties": {"answer": {"type": "string"}}}


# ---- the calls: one TurnPlan for each kind of spawn the app makes --------------------------------------------------------------

def _dirs(tmp):
    for name in ("owner", "work", "wd", "run/out", "run/agent-sessions/identity"):
        (tmp / name).mkdir(parents=True, exist_ok=True)
    (tmp / "pic.png").write_bytes(PNG)


def _plan(tmp, **kw) -> TurnPlan:
    base = dict(prompt="do it", ctx=RouteContext(), system="S", model="sonnet", effort="high", workdir=str(tmp / "wd"))
    base.update(kw)
    return TurnPlan(**base)


def _owner(tmp, **kw) -> Folder:
    return Folder(str(tmp / "owner"), **kw)


def _grant(tmp, sandbox: bool) -> ToolGrant:
    return ToolGrant(tools=("ToolA",), allow=("ToolA",), cwd=str(tmp / "run" / "out"), root=str(tmp / "run"), usd=0.5, log_chars=10, sandbox=sandbox)


# name -> (the plan, whether the call is offered a built-in tool: only then does the flag add anything)
CASES = {
    "toolless_text": (lambda t: _plan(t), False),
    "toolless_schema": (lambda t: _plan(t, schema=SCHEMA, kind="json"), False),
    "toolless_images": (lambda t: _plan(t, images=(str(t / "pic.png"),)), False),
    "toolless_long_system": (lambda t: _plan(t, system=LONG_SYSTEM), False),
    "toolless_budget": (lambda t: _plan(t, max_budget_usd=0.25), False),
    "toolless_kept_session": (lambda t: _plan(t, persist=True, provider_session_id=PID, workdir=str(t / "run" / "agent-sessions" / "identity")), False),
    "mcp_only": (lambda t: _plan(t, tools=("sutra",)), False),
    "mcp_only_kept_session": (lambda t: _plan(t, tools=("sutra", "github"), persist=True, provider_session_id=PID,
                                              workdir=str(t / "run" / "agent-sessions" / "identity")), False),
    "grant_unsandboxed": (lambda t: _plan(t, run_tools=_grant(t, False), persist=True, provider_session_id=PID), False),
    "grant_sandboxed": (lambda t: _plan(t, run_tools=_grant(t, True), persist=True, provider_session_id=PID), False),
    "folder_read": (lambda t: _plan(t, folder=_owner(t)), True),
    "folder_read_schema_budget": (lambda t: _plan(t, folder=_owner(t), schema=SCHEMA, kind="json", max_budget_usd=0.5), True),
    "folder_git": (lambda t: _plan(t, folder=_owner(t, git=True)), True),
    "folder_edit": (lambda t: _plan(t, folder=_owner(t, edit=True)), True),
    "folder_edit_scope": (lambda t: _plan(t, folder=_owner(t, edit=True, scope=("src", "docs"))), True),
    "folder_edit_mcp": (lambda t: _plan(t, folder=_owner(t, edit=True), tools=("sutra", "github")), True),
    "chat_new_folder_read": (lambda t: _plan(t, folder=_owner(t), oneshot=False, partials=True, provider_session_id=PID), True),
    "chat_resume_folder_edit": (lambda t: _plan(t, folder=_owner(t, edit=True), oneshot=False, resume=True, partials=True, provider_session_id=PID), True),
}


def _connector(tmp, **over) -> ClaudeConnector:
    return ClaudeConnector(ConnectorConfig(data_dir=tmp / "data", work_root=tmp / "work", claude_exe="/bin/claude", **over))


def _norm(text: str, tmp: Path) -> str:
    """A path of the test's own folders, and the random name of a private directory, as a stable word; so too the app's Python and checkout, which
    page_check's inline MCP entry names (D750)."""
    import sutra_app
    text = text.replace(str(ConnectorConfig(data_dir=tmp).python), "<PYTHON>").replace(str(Path(sutra_app.__file__).resolve().parent.parent), "<CHECKOUT>")
    for root in sorted({os.path.realpath(tmp), str(tmp)}, key=len, reverse=True):
        text = text.replace(root, "<TMP>")
    return re.sub(r"(/_(?:files|oneshot)/claude-)[A-Za-z0-9_]+", r"\1<R>", text)


def build(conn, tmp, name, windows, monkeypatch):
    """The real argv builder on one case, with the platform switch set for this one call only (a real child must start normally). The caller removes `cmd.cleanup`."""
    plan = CASES[name][0](tmp)
    with monkeypatch.context() as patch:
        patch.setattr(oslayer, "IS_WINDOWS", windows)
        return conn.build_command(plan)


def snapshot(cmd, tmp) -> dict:
    """The whole command, stable across runs: this test's folders and the random name of a private directory as words."""
    return {"argv": [_norm(a, tmp) for a in cmd.argv], "cwd": _norm(cmd.cwd, tmp), "stdin": _norm(cmd.stdin_text or "", tmp)[:120],
            "provider": cmd.provider, "cleanup": [_norm(c, tmp) for c in cmd.cleanup]}


def capture(conn, tmp, name, windows, monkeypatch) -> dict:
    cmd = build(conn, tmp, name, windows, monkeypatch)
    try:
        return snapshot(cmd, tmp)
    finally:
        rm(cmd)


def rm(*cmds) -> None:
    for cmd in cmds:
        for path in cmd.cleanup:
            shutil.rmtree(path, ignore_errors=True)


# The command of every case before this change: captured from the builder of origin/feat/closeout (0.16.2: D564 isolation, D565 kept sessions, D571, D574, D585 Windows files) with no
# flag in existence, by running THIS file's `capture` against that builder. Changing a line is changing what the app starts: that is a decision, not a fixture refresh.
# Two decisions since: (a) the review of 0.17.4 (D604) made the fence's `denyRead` the home folder plus the data folder, the `.env`, the credential stores and the app's work folder (`claude.deny_read_paths`, `_withheld`);
# (b) D604 added `sandbox.failIfUnavailable: true` to the settings of a builder call that has the sandbox on and is offered more than the file tools; the two
# `grant_sandboxed` lines carry it (the sandbox's other keys, and every other case, are as captured); (c) SUT-73 closed the sandbox runtime's own temp folder
# (`j2.SANDBOX_DENY_WRITE`) to the same calls, for reads and writes: the two `grant_sandboxed` lines carry it too; (d) D750 gave every builder call
# page_check (an inline `--mcp-config` naming only Sutra's page server, the tool first in `--allowedTools`) and dropped `--safe-mode`, which would turn that
# server off: the four `grant_` lines carry it.
GOLDEN: dict = json.loads(r'''
{"chat_new_folder_read|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "Read,Glob,Grep,LS", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111", "--include-partial-messages", "--restricted", "--allowedTools", "Read,Glob,Grep,LS", "--disallowedTools", "Bash,PowerShell,Edit,MultiEdit,Write,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": [], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "chat_new_folder_read|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "Read,Glob,Grep,LS", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111", "--include-partial-messages", "--restricted", "--allowedTools", "Read,Glob,Grep,LS", "--disallowedTools", "Bash,PowerShell,Edit,MultiEdit,Write,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "chat_resume_folder_edit|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--resume", "11111111-1111-4111-8111-111111111111", "--include-partial-messages", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*)", "--disallowedTools", "PowerShell,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*),Edit(.git),Edit(.git/**),Edit(**/.git/**)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": [], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "chat_resume_folder_edit|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--resume", "11111111-1111-4111-8111-111111111111", "--include-partial-messages", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*)", "--disallowedTools", "PowerShell,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*),Edit(.git),Edit(.git/**),Edit(**/.git/**)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_edit_mcp|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--mcp-config", "<TMP>/work/_files/claude-<R>/mcp.json", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*),mcp__sutra__*", "--disallowedTools", "PowerShell,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*),Edit(.git),Edit(.git/**),Edit(**/.git/**)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_edit_mcp|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--mcp-config", "<TMP>/work/_files/claude-<R>/mcp.json", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*),mcp__sutra__*", "--disallowedTools", "PowerShell,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*),Edit(.git),Edit(.git/**),Edit(**/.git/**)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_edit_scope|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Edit(src),Edit(src/**),Edit(docs),Edit(docs/**),Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*)", "--disallowedTools", "PowerShell,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*),Edit(.git),Edit(.git/**),Edit(**/.git/**)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": [], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_edit_scope|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Edit(src),Edit(src/**),Edit(docs),Edit(docs/**),Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*)", "--disallowedTools", "PowerShell,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*),Edit(.git),Edit(.git/**),Edit(**/.git/**)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_edit|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*)", "--disallowedTools", "PowerShell,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*),Edit(.git),Edit(.git/**),Edit(**/.git/**)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": [], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_edit|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Edit,MultiEdit,Write,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*)", "--disallowedTools", "PowerShell,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*),Edit(.git),Edit(.git/**),Edit(**/.git/**)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_git|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "Read,Glob,Grep,LS,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*)", "--disallowedTools", "PowerShell,Edit,MultiEdit,Write,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": [], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_git|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "Read,Glob,Grep,LS,Bash", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--restricted", "--allowedTools", "Read,Glob,Grep,LS,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*)", "--disallowedTools", "PowerShell,Edit,MultiEdit,Write,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite,Bash(git*--output*),Bash(git*--no-index*),Bash(git*--ext-diff*),Bash(git*--textconv*),Bash(git*-c *),Bash(git*--exec-path*)", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_read_schema_budget|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "Read,Glob,Grep,LS", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--json-schema", "{\"type\":\"object\",\"properties\":{\"answer\":{\"type\":\"string\"}}}", "--restricted", "--allowedTools", "Read,Glob,Grep,LS", "--disallowedTools", "Bash,PowerShell,Edit,MultiEdit,Write,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite", "--permission-mode", "dontAsk", "--permission-prompts", "none", "--max-budget-usd", "0.5"], "cleanup": [], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_read_schema_budget|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "Read,Glob,Grep,LS", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--json-schema", "{\"type\":\"object\",\"properties\":{\"answer\":{\"type\":\"string\"}}}", "--restricted", "--allowedTools", "Read,Glob,Grep,LS", "--disallowedTools", "Bash,PowerShell,Edit,MultiEdit,Write,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite", "--permission-mode", "dontAsk", "--permission-prompts", "none", "--max-budget-usd", "0.5"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_read|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "Read,Glob,Grep,LS", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--restricted", "--allowedTools", "Read,Glob,Grep,LS", "--disallowedTools", "Bash,PowerShell,Edit,MultiEdit,Write,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": [], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "folder_read|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "Read,Glob,Grep,LS", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--restricted", "--allowedTools", "Read,Glob,Grep,LS", "--disallowedTools", "Bash,PowerShell,Edit,MultiEdit,Write,NotebookEdit,WebFetch,WebSearch,Task,Agent,TodoWrite", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/owner", "provider": "claude", "stdin": "do it"},
 "grant_sandboxed|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "ToolA", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111", "--mcp-config", "{\"mcpServers\": {\"sutra_page\": {\"command\": \"<PYTHON>\", \"args\": [\"-m\", \"sutra_app.connectors.tools.page_tools\", \"--root\", \"<TMP>/run/out\"], \"env\": {\"PYTHONPATH\": \"<CHECKOUT>\", \"PYTHONSAFEPATH\": \"1\"}}}}", "--allowedTools", "mcp__sutra_page__page_check ToolA", "--restricted","--permission-mode", "dontAsk", "--permission-prompts", "none", "--settings", "{\"sandbox\": {\"enabled\": true, \"autoAllowBashIfSandboxed\": true, \"allowUnsandboxedCommands\": false, \"filesystem\": {\"denyRead\": [\"~/\", \"<TMP>/data\", \"<TMP>/.env\", \"~/.ssh\", \"~/.aws\", \"~/.gnupg\", \"~/.config/gcloud\", \"~/.config/gh\", \"~/.kube\", \"~/.docker\", \"~/.azure\", \"~/.netrc\", \"~/.npmrc\", \"~/.pypirc\", \"~/.git-credentials\", \"<TMP>/work\", \"/tmp/claude\", \"/private/tmp/claude\"], \"allowRead\": [\"<TMP>/run/out\"], \"allowWrite\": [\"<TMP>/run/out\"], \"denyWrite\": [\"/tmp/claude\", \"/private/tmp/claude\"]}, \"network\": {\"allowLocalBinding\": true}, \"failIfUnavailable\": true}, \"permissions\": {\"allow\": [\"ToolA\"], \"additionalDirectories\": [], \"blockReadsOutsideWorkingDirectories\": true}}", "--max-budget-usd", "0.5"], "cleanup": [], "cwd": "<TMP>/run/out", "provider": "claude", "stdin": "do it"},
 "grant_sandboxed|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "ToolA", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111", "--mcp-config", "{\"mcpServers\": {\"sutra_page\": {\"command\": \"<PYTHON>\", \"args\": [\"-m\", \"sutra_app.connectors.tools.page_tools\", \"--root\", \"<TMP>/run/out\"], \"env\": {\"PYTHONPATH\": \"<CHECKOUT>\", \"PYTHONSAFEPATH\": \"1\"}}}}", "--allowedTools", "mcp__sutra_page__page_check ToolA", "--restricted","--permission-mode", "dontAsk", "--permission-prompts", "none", "--settings", "{\"sandbox\": {\"enabled\": true, \"autoAllowBashIfSandboxed\": true, \"allowUnsandboxedCommands\": false, \"filesystem\": {\"denyRead\": [\"~/\", \"<TMP>/data\", \"<TMP>/.env\", \"~/.ssh\", \"~/.aws\", \"~/.gnupg\", \"~/.config/gcloud\", \"~/.config/gh\", \"~/.kube\", \"~/.docker\", \"~/.azure\", \"~/.netrc\", \"~/.npmrc\", \"~/.pypirc\", \"~/.git-credentials\", \"<TMP>/work\", \"/tmp/claude\", \"/private/tmp/claude\"], \"allowRead\": [\"<TMP>/run/out\"], \"allowWrite\": [\"<TMP>/run/out\"], \"denyWrite\": [\"/tmp/claude\", \"/private/tmp/claude\"]}, \"network\": {\"allowLocalBinding\": true}, \"failIfUnavailable\": true}, \"permissions\": {\"allow\": [\"ToolA\"], \"additionalDirectories\": [], \"blockReadsOutsideWorkingDirectories\": true}}", "--max-budget-usd", "0.5"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/run/out", "provider": "claude", "stdin": "do it"},
 "grant_unsandboxed|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "ToolA", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111", "--mcp-config", "{\"mcpServers\": {\"sutra_page\": {\"command\": \"<PYTHON>\", \"args\": [\"-m\", \"sutra_app.connectors.tools.page_tools\", \"--root\", \"<TMP>/run/out\"], \"env\": {\"PYTHONPATH\": \"<CHECKOUT>\", \"PYTHONSAFEPATH\": \"1\"}}}}", "--allowedTools", "mcp__sutra_page__page_check ToolA", "--restricted","--permission-mode", "dontAsk", "--permission-prompts", "none", "--settings", "{\"permissions\": {\"allow\": [\"ToolA\"], \"additionalDirectories\": [], \"blockReadsOutsideWorkingDirectories\": true}}", "--max-budget-usd", "0.5"], "cleanup": [], "cwd": "<TMP>/run/out", "provider": "claude", "stdin": "do it"},
 "grant_unsandboxed|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "ToolA", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111", "--mcp-config", "{\"mcpServers\": {\"sutra_page\": {\"command\": \"<PYTHON>\", \"args\": [\"-m\", \"sutra_app.connectors.tools.page_tools\", \"--root\", \"<TMP>/run/out\"], \"env\": {\"PYTHONPATH\": \"<CHECKOUT>\", \"PYTHONSAFEPATH\": \"1\"}}}}", "--allowedTools", "mcp__sutra_page__page_check ToolA", "--restricted","--permission-mode", "dontAsk", "--permission-prompts", "none", "--settings", "{\"permissions\": {\"allow\": [\"ToolA\"], \"additionalDirectories\": [], \"blockReadsOutsideWorkingDirectories\": true}}", "--max-budget-usd", "0.5"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/run/out", "provider": "claude", "stdin": "do it"},
 "mcp_only_kept_session|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111", "--mcp-config", "<TMP>/work/_files/claude-<R>/mcp.json", "--restricted", "--allowedTools", "mcp__sutra__*", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/run/agent-sessions/identity", "provider": "claude", "stdin": "do it"},
 "mcp_only_kept_session|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111", "--mcp-config", "<TMP>/work/_files/claude-<R>/mcp.json", "--restricted", "--allowedTools", "mcp__sutra__*", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/run/agent-sessions/identity", "provider": "claude", "stdin": "do it"},
 "mcp_only|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--mcp-config", "<TMP>/work/_files/claude-<R>/mcp.json", "--restricted", "--allowedTools", "mcp__sutra__*", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "mcp_only|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--mcp-config", "<TMP>/work/_files/claude-<R>/mcp.json", "--restricted", "--allowedTools", "mcp__sutra__*", "--permission-mode", "dontAsk", "--permission-prompts", "none"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "toolless_budget|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--max-budget-usd", "0.25"], "cleanup": [], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "toolless_budget|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--max-budget-usd", "0.25"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "toolless_images|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--input-format", "stream-json"], "cleanup": [], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"image\", \"source\": {\"type\": \"base64\", \"media_type\": \"i"},
 "toolless_images|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--input-format", "stream-json"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": [{\"type\": \"image\", \"source\": {\"type\": \"base64\", \"media_type\": \"i"},
 "toolless_kept_session|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111"], "cleanup": [], "cwd": "<TMP>/run/agent-sessions/identity", "provider": "claude", "stdin": "do it"},
 "toolless_kept_session|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--session-id", "11111111-1111-4111-8111-111111111111"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/run/agent-sessions/identity", "provider": "claude", "stdin": "do it"},
 "toolless_long_system|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "toolless_long_system|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "toolless_schema|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--json-schema", "{\"type\":\"object\",\"properties\":{\"answer\":{\"type\":\"string\"}}}"], "cleanup": [], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "toolless_schema|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence", "--json-schema", "{\"type\":\"object\",\"properties\":{\"answer\":{\"type\":\"string\"}}}"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "toolless_text|posix": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt", "S", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence"], "cleanup": [], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"},
 "toolless_text|windows": {"argv": ["/bin/claude", "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high", "--system-prompt-file", "<TMP>/work/_files/claude-<R>/system.md", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence"], "cleanup": ["<TMP>/work/_files/claude-<R>"], "cwd": "<TMP>/wd", "provider": "claude", "stdin": "do it"}}
''')


# ---- 1. the settings document ------------------------------------------------------------------------------------------------------

def test_the_settings_document_is_exactly_this():
    """Every key and value, so a weakened key is a red test (and no key is sent that the shipped CLI, 2.1.308, does not contain: `denyInsteadOfPrompting` is not)."""
    doc = worker_sandbox_settings("/w/folder", "/d/data", "/d/data/.env")
    assert doc == {
        "sandbox": {
            "enabled": True, "failIfUnavailable": True, "allowUnsandboxedCommands": False, "excludedCommands": [], "autoAllowBashIfSandboxed": True,
            "filesystem": {"allowWrite": [os.path.realpath("/w/folder")],
                           "denyRead": [os.path.realpath("/d/data"), os.path.realpath("/d/data/.env"),
                                        "~/.ssh", "~/.aws", "~/.gnupg", "~/.config/gcloud", "~/.config/gh", "~/.kube", "~/.docker", "~/.azure",
                                        "~/.netrc", "~/.npmrc", "~/.pypirc", "~/.git-credentials"]},
            "network": {"strictAllowlist": True, "allowedDomains": []},
        },
        "permissions": {
            "deny": ["WebFetch", "WebSearch", f"Read(//{os.path.realpath('/d/data').lstrip('/')}/**)", f"Read(//{os.path.realpath('/d/data/.env').lstrip('/')})",
                     "Read(~/.ssh/**)", "Read(~/.aws/**)", "Read(~/.gnupg/**)", "Read(~/.config/gcloud/**)", "Read(~/.config/gh/**)", "Read(~/.kube/**)",
                     "Read(~/.docker/**)", "Read(~/.azure/**)", "Read(~/.netrc)", "Read(~/.npmrc)", "Read(~/.pypirc)", "Read(~/.git-credentials)"],
            "blockReadsOutsideWorkingDirectories": True,
        },
    }


# ---- 2. flag OFF: the command the builder made before, on both platforms ---------------------------------------------------------

ALL = sorted(CASES)
FOLDER_CASES = sorted(name for name, (_, offered) in CASES.items() if offered)
OTHER_CASES = sorted(name for name, (_, offered) in CASES.items() if not offered)
PLATFORMS = pytest.mark.parametrize("windows", [False, True], ids=["posix", "windows"])


@pytest.fixture
def tmp(tmp_path, monkeypatch):
    _dirs(tmp_path)
    monkeypatch.setenv(ENV_NAMES["env_file"], str(tmp_path / ".env"))      # the `.env` a call's shell is denied (D604 review) is the test's own, not the checkout's
    return tmp_path


def golden(name: str, windows: bool) -> dict:
    return GOLDEN[f"{name}|{'windows' if windows else 'posix'}"]


def test_the_golden_holds_every_case_on_both_platforms():
    assert sorted(GOLDEN) == sorted(f"{name}|{platform}" for name in CASES for platform in ("posix", "windows"))
    assert len(CASES) == 18 and len(FOLDER_CASES) == 8 and len(OTHER_CASES) == 10


@PLATFORMS
@pytest.mark.parametrize("name", ALL)
def test_flag_off_is_the_command_the_builder_made_before_this_change(name, windows, tmp, monkeypatch):
    assert capture(_connector(tmp), tmp, name, windows, monkeypatch) == golden(name, windows)                      # the default
    assert capture(_connector(tmp, worker_sandbox=False), tmp, name, windows, monkeypatch) == golden(name, windows)  # said out loud


# ---- 3. flag ON, macOS and Linux: the owner's folder, and only it ----------------------------------------------------------------

@pytest.mark.parametrize("name", FOLDER_CASES)
def test_flag_on_adds_one_0600_settings_file_to_a_call_in_the_owners_folder_and_changes_nothing_else(name, tmp, monkeypatch):
    conn = _connector(tmp, worker_sandbox=True)
    cmd = build(conn, tmp, name, False, monkeypatch)
    try:
        argv = list(cmd.argv)
        at = argv.index("--settings")
        assert argv[at - 2:at] == ["--permission-prompts", "none"], "right after the permission flags of the restricted posture, before any budget flag"
        settings = Path(argv[at + 1])
        assert settings.name == "sandbox-settings.json" and oct(settings.stat().st_mode & 0o777) == "0o600"
        assert json.loads(settings.read_text(encoding="utf-8")) == worker_sandbox_settings(str(tmp / "owner"), tmp / "data", default_env_file())
        assert str(settings.parent) in cmd.cleanup, "it sits in a folder the command removes when the child ends"
        got = snapshot(cmd, tmp)
        want = golden(name, False)
        assert got["argv"][:at] + got["argv"][at + 2:] == want["argv"], "nothing but the pair `--settings <file>` is new"
        assert got["argv"][at:at + 2] == ["--settings", "<TMP>/work/_files/claude-<R>/sandbox-settings.json"]
        assert {k: v for k, v in got.items() if k not in ("argv", "cleanup")} == {k: v for k, v in want.items() if k not in ("argv", "cleanup")}
        assert got["cleanup"] == (want["cleanup"] or ["<TMP>/work/_files/claude-<R>"]), "a call that had no private folder gets one; one that had (MCP) shares it"
    finally:
        rm(cmd)


@pytest.mark.parametrize("name", OTHER_CASES)
def test_flag_on_leaves_every_call_without_a_built_in_tool_exactly_as_it_was(name, tmp, monkeypatch):
    """A call with no file tool has no command or file to confine (`--tools ""`): MCP tools only, a kept session (D565), a planner, a judge. And a builder's call keeps its own sandbox."""
    assert capture(_connector(tmp, worker_sandbox=True), tmp, name, False, monkeypatch) == golden(name, False)
    assert list((tmp / "work").rglob("sandbox-settings.json")) == []


def test_a_build_that_fails_after_making_its_private_folder_removes_it(tmp, monkeypatch):
    """The folder is made before the settings file is written: a failure there must not leave the folder behind (the file holds the data folder's path)."""
    real = claude_module.write_private_file

    def fails_on_the_settings(path, text):
        if Path(path).name == "sandbox-settings.json":
            raise OSError("disk full")
        return real(path, text)

    monkeypatch.setattr(claude_module, "write_private_file", fails_on_the_settings)
    with pytest.raises(OSError, match="disk full"):
        build(_connector(tmp, worker_sandbox=True), tmp, "folder_read", False, monkeypatch)
    assert list((tmp / "work" / "_files").iterdir()) == []


# ---- 4. flag ON, Windows: nothing changes ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("name", ALL)
def test_on_windows_the_flag_changes_nothing_even_when_it_is_set(name, tmp, monkeypatch):
    """D571: Windows has no such OS sandbox (its builder commands are not fenced either), and D574/D585 stay as they are: the command is the one the builder made before the flag existed."""
    assert capture(_connector(tmp, worker_sandbox=True), tmp, name, True, monkeypatch) == golden(name, True)
    assert list((tmp / "work").rglob("sandbox-settings.json")) == []


def test_the_connector_says_no_on_windows_whatever_the_flag_and_yes_elsewhere(tmp, monkeypatch):
    on, off = _connector(tmp, worker_sandbox=True), _connector(tmp)
    monkeypatch.setattr(oslayer, "IS_WINDOWS", True)
    assert (on._worker_sandbox_on(), off._worker_sandbox_on()) == (False, False)
    monkeypatch.setattr(oslayer, "IS_WINDOWS", False)
    assert (on._worker_sandbox_on(), off._worker_sandbox_on()) == (True, False)


def test_a_windows_app_that_read_the_flag_from_its_environment_builds_the_same_command(tmp, monkeypatch):
    """The whole way in: the environment, `discover.connector_config` on Windows, the connector. The flag is carried (it is a setting like any other) and does nothing."""
    with monkeypatch.context() as patch:
        patch.setattr(oslayer, "IS_WINDOWS", True)
        set_on = discover.connector_config(tmp / "data", environ={FLAG: "1"}, work_root=tmp / "work")
        unset = discover.connector_config(tmp / "data", environ={}, work_root=tmp / "work")
    assert set_on.worker_sandbox is True and unset.worker_sandbox is False
    plan = CASES["folder_edit"][0](tmp)
    cmds = []
    for cfg in (set_on, unset):
        with monkeypatch.context() as patch:
            patch.setattr(oslayer, "IS_WINDOWS", True)
            cmds.append(ClaudeConnector(cfg).build_command(plan))
    try:
        assert snapshot(cmds[0], tmp) == snapshot(cmds[1], tmp)
        assert "--settings" not in cmds[0].argv
    finally:
        rm(*cmds)


# ---- 5. D564 (the CLI's own isolation) and D565 (kept sessions) with the flag on --------------------------------------------------

def test_d564_the_isolation_flags_and_variables_are_untouched_and_not_loosened(tmp):
    plan = CASES["folder_edit"][0](tmp)
    off, on = _connector(tmp), _connector(tmp, worker_sandbox=True)
    c_off, c_on = off.build_command(plan), on.build_command(plan)
    try:
        for cmd in (c_off, c_on):
            argv = list(cmd.argv)
            assert argv[argv.index("--setting-sources") + 1] == "" and "--restricted" in argv, "no user, project or local settings, no CLAUDE.md of them (D564 point 8)"
            assert {name: cmd.env.get(name) for name in ISOLATION_ENV} == ISOLATION_ENV, "the CLI's own memory and CLAUDE.md files stay switched off"
        assert c_on.env == c_off.env and c_on.cwd == c_off.cwd, "the sandbox file is the one more thing the CLI reads (`--settings`): the environment and the folder are the same"
        assert "--bare" not in c_on.argv and "--safe-mode" not in c_on.argv, "`--safe-mode` would switch the MCP servers off; `--bare` drops the sign-in"
    finally:
        rm(c_off, c_on)


def test_d565_a_kept_session_and_the_sandbox_never_meet_in_one_call(fake, tmp_path):
    """A kept call (`keep`) has no folder of the owner's: the router drops `keep` for a call in the owner's folder, and a kept call has no built-in tool to confine. With both switches
    on, each call is what its own switch makes it: the function agent keeps its session and has no sandbox file; the call in the owner's folder has the sandbox file and keeps nothing."""
    owner = tmp_path / "owner"
    owner.mkdir()
    keep_dir = tmp_path / "run" / "agent-sessions" / "identity"
    keep_dir.mkdir(parents=True)
    keep = SessionKeep(cwd=str(keep_dir), root=str(tmp_path / "run"))
    conn = ClaudeConnector(ConnectorConfig(**dict(fake.config_kwargs(tmp_path), worker_sandbox=True)))
    fake.sequence("ok_plain", "ok_plain", "ok_plain").reply(text="ok")
    conn.call_text("identity", system="s", tools=["sutra"], keep=keep)                                              # a function agent with Sutra's tools, keeping its session
    conn.call_text("read it", system="s", folder=Folder(str(owner), edit=True), keep=keep)                           # in the owner's folder: keeps nothing (D565 point 2)
    conn.call_text("planner", system="s", keep=keep)                                                                # the planner or the judge: no tool at all
    kept_mcp, in_folder, kept_plain = (c for c in fake.model_calls("claude"))
    assert "--session-id" in kept_mcp["argv"] and "--restricted" in kept_mcp["argv"] and "--settings" not in kept_mcp["argv"] and "--safe-mode" not in kept_mcp["argv"]
    assert "--no-session-persistence" in in_folder["argv"] and "--session-id" not in in_folder["argv"] and "--settings" in in_folder["argv"]
    assert "--session-id" in kept_plain["argv"] and "--settings" not in kept_plain["argv"] and "--restricted" not in kept_plain["argv"]
    assert os.path.realpath(in_folder["cwd"]) == os.path.realpath(owner) and os.path.realpath(kept_mcp["cwd"]) == os.path.realpath(keep_dir)


# ---- 6. the flag: off by default, read from the environment ----------------------------------------------------------------------

@pytest.mark.parametrize("raw,on", [("1", True), ("true", True), ("YES", True), ("on", True), (" 1 ", True), ("0", False), ("", False), ("off", False), ("no", False), ("false", False)])
def test_connector_config_reads_the_flag_the_way_the_settings_do(tmp_path, raw, on):
    base = {"PATH": "", "HOME": str(tmp_path)}
    assert discover.connector_config(tmp_path / "data", environ={**base, FLAG: raw}).worker_sandbox is on


def test_the_flag_is_off_when_nothing_sets_it_and_a_given_field_wins(tmp_path):
    base = {"PATH": "", "HOME": str(tmp_path)}
    assert discover.connector_config(tmp_path / "data", environ=base).worker_sandbox is False
    assert ConnectorConfig(data_dir=tmp_path).worker_sandbox is False
    assert discover.connector_config(tmp_path / "data", environ={**base, FLAG: "1"}, worker_sandbox=False).worker_sandbox is False


def test_the_setting_is_off_by_default_is_named_in_the_environment_table_and_is_not_public(tmp_path):
    assert FLAG == "SUTRA_WORKER_SANDBOX"
    off = Settings.load({}, data_dir=tmp_path / "d", env_file=tmp_path / ".env")
    on = Settings.load({FLAG: "1"}, data_dir=tmp_path / "d", env_file=tmp_path / ".env")
    assert off.worker_sandbox is False and on.worker_sandbox is True
    assert on.public() == off.public(), "no route tells the browser how the worker is fenced"


# ---- end to end against the fake CLI: the file is 0600 while the child runs and gone afterwards --------------------------------

def test_the_sandbox_file_is_0600_while_the_child_runs_and_removed_after(fake, tmp_path):
    work = tmp_path / "repo"
    work.mkdir()
    fake.sequence("ok_plain")
    conn = ClaudeConnector(ConnectorConfig(**dict(fake.config_kwargs(tmp_path), worker_sandbox=True)))
    conn.call_text("look", folder=Folder(str(work), edit=True))
    settings = fake.model_calls("claude")[0]["files"]["--settings"][0]
    assert settings["mode"] == "0600" and not os.path.exists(settings["path"]), "0600 while it lived, gone afterwards"
    doc = json.loads(settings["content"])
    assert doc["sandbox"]["enabled"] is True and doc["sandbox"]["network"] == {"strictAllowlist": True, "allowedDomains": []}
    assert doc["sandbox"]["filesystem"]["allowWrite"] == [os.path.realpath(str(work))]
