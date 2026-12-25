"""`ClaudeConnector`: `claude -p` driven in stream-json (connectors design 3.4, D28).

    claude -p --output-format stream-json --verbose --model <alias|full> --effort <e> --system-prompt <text|file>
      --tools "" --strict-mcp-config --disable-slash-commands --setting-sources ""
      [--no-session-persistence | --session-id <uuid> | --resume <uuid>] [--include-partial-messages]
      [--json-schema <one line>] [--input-format stream-json] [--mcp-config <file> --restricted ...] [--max-budget-usd <left>]

The prompt goes on stdin, never argv. The final `result` line decides; failures are classified by `assistant.error` first,
then by the result's fields, then by stderr (`CLAUDE_ERROR_MAP` is the table of 3.4 as data, rows C1 to C25). `is_error`
and `subtype` are separate facts: a failed call can carry `subtype "success"`.

Counters: `result.usage` is per turn; `total_cost_usd` and `modelUsage` are cumulative for a session, so a turn's usd is the
difference to the session's `cum_usd`; a counter that goes backwards (new session, CLI change) is taken whole (3.8).
Everything here is deterministic given the child's output.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import re
import shutil
from dataclasses import replace
from pathlib import Path
from typing import Any, Mapping, Optional

from sutra_app import oslayer
from sutra_app.config import DB_FILENAME, default_env_file

from . import model_catalog
from .base import LineParser, ModelConnector, TurnPlan, write_private_file
from .env import child_env, work_caches
from .errors import (
    AccountBlockedError, CallCancelledError, CallTimeoutError, CommandTooLongError, ConnectorError, CliMissingError, CrashedError,
    EmptyReplyError, EnvelopeExceededError, FlagUnsupportedError, InvalidRequestError, ModelNotFoundError, NotSignedInError,
    OverloadedError, ProtocolError, ProviderError, QuotaError, RateLimitedError, ReplyTruncatedError, ServerError, SessionLostError,
    StructuredError,
)
from .models import AuthStatus, Capabilities, ConnectorEvent, ModelInfo, Quota, SessionState, TurnResult, Usage
from .process import Command, ExitInfo
from .quota_windows import windows_from_claude
from .tools import page_tools
from .workdir import DOT_GIT_DENY, EDIT_TOOLS, GIT_DENY, GIT_READ, READ_TOOLS

__all__ = ["ClaudeConnector", "ClaudeParser", "CLAUDE_ERROR_MAP", "SYSTEM_FILE_THRESHOLD", "WINDOWS_INLINE_SYSTEM_MAX", "PROBED_FLAGS", "MODEL_ENV_NAMES", "ISOLATION_ENV", "ONESHOT_CACHE_ENV"]

log = logging.getLogger("sutra_app.connectors.claude")

SYSTEM_FILE_THRESHOLD = 20000        # a system prompt longer than this goes in a 0600 file (J2 llm.py:117-123); on Windows every system prompt does (D585, `_system_in_file`)
# D585: the most characters of system prompt the app puts on a Windows command line by itself (the retry for a CLI that does not know `--system-prompt-file`). npm's `claude.cmd` runs through cmd.exe,
# which takes about 8,191 characters for the whole line; the other arguments (`--json-schema`, `--allowedTools`, `--settings`) share them, so a prompt past this is never sent inline.
WINDOWS_INLINE_SYSTEM_MAX = 6000
_CMD_LINE_TOO_LONG = "the command line is too long"      # cmd.exe's own words (stderr, lower case), D585
MODEL_ENV_NAMES = ("SUTRA_CLAUDE_MODEL", "CLAUDE_CLI_MODEL")     # override the policy's model, first one wins
PROBED_FLAGS = (
    "--output-format", "--verbose", "--model", "--effort", "--system-prompt", "--tools", "--strict-mcp-config",
    "--disable-slash-commands", "--setting-sources", "--no-session-persistence", "--session-id", "--resume",
    "--include-partial-messages", "--json-schema", "--input-format", "--mcp-config", "--restricted", "--allowedTools",
    "--permission-mode", "--permission-prompts", "--max-budget-usd", "--disallowedTools", "--safe-mode", "--settings",
    "--plugin-dir",
)
# D564: what the CLI could read BY ITSELF, besides what Sutra hands it. `--setting-sources ""` (on every call) leaves out the user, project and local settings and the CLAUDE.md files that belong to them (read in the
# shipped CLI: its CLAUDE.md loaders run only for an enabled setting source; `--restricted` and `--safe-mode` close the same door a second time), but the CLI's own auto-memory (`~/.claude/projects/<folder>/memory`,
# what the owner's own Claude Code sessions wrote down) is on by default and is NOT tied to a setting source: only this variable closes it. Both are set for every child of this connector, so no call of any
# team can be told what the owner once wrote to Claude Code about another project: not by a CLAUDE.md in the project's folder or in a folder above it, not by a memory file.
ISOLATION_ENV = {"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1"}
# D874: how long Anthropic keeps the prompt of an engine call in its cache. On a Claude subscription the CLI asks for one hour, which costs 2x the input price to write; five minutes costs 1.25x, and an
# engine call's prompt is rarely read again (Claude Code 2.1.242 or later reads the variable). A value in `ConnectorConfig.extra_env` wins, so there is one setting to undo it.
ONESHOT_CACHE_ENV = {"CLAUDE_CODE_PROMPT_CACHE_TTL": "5m"}
_MCP_SERVER = "sutra"
_ALLOWED_TOOLS = f"mcp__{_MCP_SERVER}__*"
# D780: said to every call that gets the app's own command line (D768, Windows) in place of the Claude program's Bash. Audit's note said "you have Bash", the
# Pulse run of 2026-12-21's Audit called Bash, was refused, and judged the build from its code text alone.
COMMANDS_NOTE = (f"COMMANDS ON THIS COMPUTER: there is no Bash tool here. Run every command with the {page_tools.COMMAND_TOOL} tool: it runs in the "
                 "same sandbox and folder that Bash would have. Wherever these instructions say Bash or a shell, use it.")
# with an owner's working folder (GAP3-workdir): the only tools are the four read-only ones (with "edit": and the three that change files, and
# four read-only git commands), and everything else that writes, runs a command or reaches the network is denied by name as well, so no setting
# or later default can widen it
_DENIED_TOOLS = ("Bash", "PowerShell", "Edit", "MultiEdit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "Task", "Agent", "TodoWrite")


def _folder_tools(folder: str) -> tuple[list[str], list[str], list[str]]:
    """`(the tools the CLI offers, the allow rules, the names denied)` of a turn in the owner's folder. A folder the owner let the team change adds
    Edit, MultiEdit, Write and Bash restricted to the git reads; the deny list drops exactly what is offered, and adds the two ways the allowed ones
    could do more than they say: a write into the repository's own `.git` (its config can name a program that git status and git diff then run) and a
    git option that writes a file or reads one outside the repository (`--output`, `--no-index`, `--ext-diff`, `--textconv`)."""
    edit = bool(getattr(folder, "edit", False))
    git = bool(getattr(folder, "git", False)) and not edit          # a call that checks what changed (Audit, D135): the git reads, and no tool that writes
    offered = [*READ_TOOLS] + ([*EDIT_TOOLS, "Bash"] if edit else ["Bash"] if git else [])
    scope = tuple(getattr(folder, "scope", ()) or ())
    if edit and scope:                                           # a step with a write scope: the edit tools only inside its paths (rules `Edit(path/**)` bind Write and MultiEdit too); the rest is not allowed
        inside = [rule for entry in scope for rule in (f"Edit({entry.rstrip('/')})", f"Edit({entry.rstrip('/')}/**)")]
        allowed = [*READ_TOOLS, *inside, *GIT_READ]
    else:
        allowed = [*READ_TOOLS] + ([*EDIT_TOOLS, *GIT_READ] if edit else [*GIT_READ] if git else [])
    denied = [name for name in _DENIED_TOOLS if name not in offered]
    return offered, allowed, denied + ([*GIT_DENY, *DOT_GIT_DENY] if edit else [*GIT_DENY] if git else [])
_IMAGE_MAGIC = ((b"\x89PNG\r\n\x1a\n", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF87a", "image/gif"), (b"GIF89a", "image/gif"),
                (b"%PDF-", "application/pdf"))        # a PDF goes as a document block (ABS-4)
JSON_BUFFER_MAX = 8192             # the most of a tool block's streamed input kept to compute its title (never sent anywhere)
_RESULT_TEXT_CHARS = 300             # how much of the CLI's own text an error keeps
_AUTH_MARKERS = ("not logged in", "please run /login", "login expired", "oauth token revoked")

# The table of 3.4 as data: row id -> the error code it must produce. The tests run one case per row.
CLAUDE_ERROR_MAP: dict[str, str] = {
    "C1": "cli_missing", "C2": "cli_flag_unsupported", "C3a": "invalid_request", "C3b": "cli_flag_unsupported",
    "C4": "not_signed_in", "C5": "not_signed_in", "C6a": "account_blocked", "C6b": "account_blocked", "C6c": "account_blocked",
    "C7": "quota", "C8": "rate_limited", "C9": "quota", "C10": "overloaded", "C11": "server_error", "C12": "invalid_request",
    "C13": "model_not_found", "C14": "reply_truncated", "C15": "structured", "C16": "session_lost", "C17": "provider_error",
    "C18": "envelope_exceeded", "C19a": "not_signed_in", "C19b": "not_signed_in", "C19c": "not_signed_in",
    "C19d": "rate_limited", "C19e": "server_error", "C20": "crashed", "C21": "protocol_error", "C22": "timeout",
    "C23": "cancelled", "C24": "empty_reply", "C25": "ok",
}


def _count(value: Any) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def _text_of(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(str(part.get("text", "")) for part in content if isinstance(part, dict) and part.get("type") == "text")
    return ""


def _quota_of(info: Mapping[str, Any]) -> Quota:
    status = {"allowed": "ok", "allowed_warning": "warning", "rejected": "exhausted"}.get(str(info.get("status")), "unknown")
    window = info.get("rateLimitType")
    window = window if isinstance(window, str) else None
    windows = info.get("unifiedWindows")
    used = None
    if isinstance(windows, Mapping) and window in windows and isinstance(windows[window], Mapping):
        used = windows[window].get("utilization")
    if used is None:
        used = info.get("utilization")
    resets = info.get("resetsAt")
    return Quota(status=status, window=window,
                 used=float(used) if isinstance(used, (int, float)) and not isinstance(used, bool) else None,
                 resets_at=float(resets) if isinstance(resets, (int, float)) and not isinstance(resets, bool) else None,
                 source="rate_limit_event", windows=windows_from_claude(info))


def _system_in_file(plan: TurnPlan) -> bool:
    """Does this call's system prompt travel in a private file (`--system-prompt-file`) and not on the command line? macOS and Linux: only a prompt longer than
    `SYSTEM_FILE_THRESHOLD`, as J2 does. Windows (D585): every prompt there is, because the whole command line of a `.cmd` launcher is about 8,191 characters
    and a prompt between roughly 8,000 and 20,000 used to go inline and be refused. `inline_system` (the retry for a CLI without the flag) puts it back on the line;
    an empty prompt stays `--system-prompt ""`, as on every platform."""
    if plan.inline_system:
        return False
    if oslayer.IS_WINDOWS:
        return bool(plan.system)
    return len(plan.system) > SYSTEM_FILE_THRESHOLD


class ClaudeParser(LineParser):
    """Stream-json lines -> events, then the `result` line -> a TurnResult or the error of the table in 3.4."""

    provider = "claude"

    def __init__(self, plan: TurnPlan, *, version: Optional[str] = None) -> None:
        self.plan = plan
        self.version = version
        self.skipped = 0
        self.objects = 0
        self.session_id: Optional[str] = None
        self.init_model: Optional[str] = None
        self.assistant_error: Optional[str] = None
        self.assistant_text = ""
        self.final_text: Optional[str] = None      # D879: the text of the last assistant message with no tool call: the answer, if the turn ended
        self.quota: Optional[Quota] = None
        self.result: Optional[dict] = None
        self.cum_usd = None
        self.cum_usage = None
        self._json: dict[int, Optional[list[str]]] = {}      # a tool block's input pieces by block index (of the current message), bounded at JSON_BUFFER_MAX
        self.tool_calls: list[dict] = []                      # a builder tools call (D245): every tool call in order, J2's _tool_meta shape
        self._tool_by_id: dict[Any, dict] = {}

    # ---- lines -> events -----------------------------------------------------------------------------------------------------
    def feed(self, line: str) -> list[ConnectorEvent]:
        try:
            obj = json.loads(line)
        except ValueError:
            obj = None
        if not isinstance(obj, dict):
            self.skipped += 1                    # noise between events (C25): ignored, counted
            return []
        self.objects += 1
        kind = obj.get("type")
        if isinstance(obj.get("session_id"), str):
            self.session_id = obj["session_id"]
        handler = getattr(self, f"_on_{kind}", None) if isinstance(kind, str) and kind.isidentifier() else None
        return handler(obj) if handler is not None else []        # an unknown type is ignored

    def _on_system(self, obj: dict) -> list[ConnectorEvent]:
        if obj.get("subtype") != "init":
            return []
        self.init_model = obj.get("model") if isinstance(obj.get("model"), str) else None
        servers = obj.get("mcp_servers") if isinstance(obj.get("mcp_servers"), list) else []
        events = [ConnectorEvent(kind="started", data={
            "session_id": obj.get("session_id"), "model": self.init_model,
            "tools": obj.get("tools") if isinstance(obj.get("tools"), list) else [], "mcp_servers": servers})]
        for server in servers:
            if isinstance(server, dict) and server.get("status") != "connected":
                events.append(ConnectorEvent(kind="notice", data={
                    "text": f"MCP server {server.get('name')} is {server.get('status')}, not connected",
                    "server": server.get("name"), "status": server.get("status")}))
        return events

    def _on_stream_event(self, obj: dict) -> list[ConnectorEvent]:
        if not self.plan.partials:
            return []
        event = obj.get("event")
        if not isinstance(event, dict):
            return []
        kind = event.get("type")
        if kind == "message_start":                           # block indexes restart at 0 in every assistant message
            self._json.clear()
            return [ConnectorEvent(kind="message_boundary")]
        if kind == "content_block_start":
            return self._block_start(event)
        if kind == "content_block_stop":
            return self._block_stop(event)
        if kind != "content_block_delta":
            return []
        delta = event.get("delta")
        if not isinstance(delta, dict):
            return []
        if delta.get("type") == "text_delta" and isinstance(delta.get("text"), str):
            return [ConnectorEvent(kind="text_delta", data={"text": delta["text"], "kind": "text"})]
        if delta.get("type") == "input_json_delta" and isinstance(delta.get("partial_json"), str):
            index = event.get("index")
            if isinstance(index, int) and index in self._json:
                buffer = self._json[index]
                if buffer is not None:
                    buffer.append(delta["partial_json"])
                    if sum(len(piece) for piece in buffer) > JSON_BUFFER_MAX:
                        self._json[index] = None              # too big to keep: the whole `tool_call` event still carries the input
            return [ConnectorEvent(kind="text_delta", data={"text": delta["partial_json"], "kind": "json"})]
        return []

    def _block_start(self, event: dict) -> list[ConnectorEvent]:
        block = event.get("content_block")
        index = event.get("index")
        if not isinstance(block, dict) or not isinstance(index, int) or isinstance(index, bool):
            return []
        kind = block.get("type")
        if kind == "text":
            return [ConnectorEvent(kind="block_start", data={"index": index, "type": "text"})]
        if kind in ("thinking", "redacted_thinking"):
            return [ConnectorEvent(kind="block_start", data={"index": index, "type": "thinking"})]
        if kind in ("tool_use", "server_tool_use") and isinstance(block.get("name"), str):
            self._json[index] = []                            # the input arrives as `input_json_delta` pieces; kept privately, parsed at the block's stop
            return [ConnectorEvent(kind="block_start", data={"index": index, "type": "tool_use", "tool_id": block.get("id") if isinstance(block.get("id"), str) else None,
                                                             "name": block["name"]})]
        return []

    def _block_stop(self, event: dict) -> list[ConnectorEvent]:
        index = event.get("index")
        if not isinstance(index, int) or isinstance(index, bool):
            return []
        data: dict[str, Any] = {"index": index}
        pieces = self._json.pop(index, None)
        if pieces:
            try:
                parsed = json.loads("".join(pieces))
            except ValueError:
                parsed = None
            if isinstance(parsed, dict):
                data["input"] = parsed                        # for the block's title and target when no `assistant` message carried the input; never sent to a page
        return [ConnectorEvent(kind="block_stop", data=data)]

    def _on_assistant(self, obj: dict) -> list[ConnectorEvent]:
        message = obj.get("message") if isinstance(obj.get("message"), dict) else {}
        content = message.get("content") if isinstance(message.get("content"), list) else []
        if isinstance(obj.get("error"), str) and self.assistant_error is None:
            self.assistant_error = obj["error"]
        events: list[ConnectorEvent] = []
        errored = isinstance(obj.get("error"), str) or obj.get("is_api_error_message") is True
        texts = [b["text"] for b in content if isinstance(b, dict) and b.get("type") == "text" and isinstance(b.get("text"), str)]
        calls = any(isinstance(b, dict) and b.get("type") == "tool_use" for b in content)
        if calls or errored:
            self.final_text = None
        elif texts:
            self.final_text = "".join(texts)
        for block in content:
            if not isinstance(block, dict):
                continue
            if block.get("type") == "text" and isinstance(block.get("text"), str):
                self.assistant_text += block["text"]
                if not errored:                   # an error's text is not the model's answer
                    events.append(ConnectorEvent(kind="text", data={"text": block["text"]}))
            elif block.get("type") == "tool_use":
                events.append(ConnectorEvent(kind="tool_call", data={
                    "id": block.get("id"), "name": block.get("name"), "input": block.get("input")}))
                if self.plan.run_tools is not None:
                    self._tool_by_id[block.get("id")] = {"n": len(self.tool_calls) + 1, "name": block.get("name"),
                                                         "input": _short(block.get("input"), self.plan.run_tools.log_chars), "ok": None}
                    self.tool_calls.append(self._tool_by_id[block.get("id")])
        return events

    def _on_user(self, obj: dict) -> list[ConnectorEvent]:
        self.final_text = None      # D879: the model has more to answer
        message = obj.get("message") if isinstance(obj.get("message"), dict) else {}
        content = message.get("content") if isinstance(message.get("content"), list) else []
        events = []
        for block in content:
            if isinstance(block, dict) and block.get("type") == "tool_result" and block.get("tool_use_id") in self._tool_by_id:
                self._tool_by_id[block["tool_use_id"]]["ok"] = not block.get("is_error")
            if isinstance(block, dict) and block.get("type") == "tool_result":
                events.append(ConnectorEvent(kind="tool_result", data={
                    "tool_use_id": block.get("tool_use_id"), "content": _text_of(block.get("content"))[:2000],
                    "truncated": len(_text_of(block.get("content"))) > 2000, "is_error": bool(block.get("is_error"))}))
        return events

    def _on_rate_limit_event(self, obj: dict) -> list[ConnectorEvent]:
        info = obj.get("rate_limit_info")
        if not isinstance(info, dict):
            return []
        self.quota = _quota_of(info)
        return [ConnectorEvent(kind="quota", data=self.quota.model_dump())]

    def _on_result(self, obj: dict) -> list[ConnectorEvent]:
        self.result = obj
        return []

    # ---- the end: success or one of the errors of 3.4 ----------------------------------------------------------------------
    def _error(self, cls: type, message: str = "", **detail: Any) -> ConnectorError:
        detail.setdefault("cli", "claude")
        if self.version:
            detail.setdefault("version", self.version)
        resets_at = detail.pop("resets_at", None)
        return cls(message, provider="claude", detail=detail, resets_at=resets_at)

    def finish(self, exit: ExitInfo) -> TurnResult:
        try:
            return self._finish(exit)
        except ConnectorError as e:          # SUT-20 (D467): a failed one-shot call still says what it cost. A session's total is cumulative: its next turn counts it
            total = (self.result or {}).get("total_cost_usd")
            if self.plan.session is None and isinstance(total, (int, float)) and not isinstance(total, bool) and total >= 0:
                e.usd = float(total)
            raise

    def _finish(self, exit: ExitInfo) -> TurnResult:
        if exit.reason == "idle_timeout" and self.result is None and self.plan.schema is None and (self.final_text or "").strip():
            # D879: the model answered and ended its turn, then the CLI stayed open with no output (it waits for a command the model ran in the
            # background): the answer stands. The CLI never wrote its result line, so the cost of this call is not known (usd 0)
            return self._turn_result({"subtype": "success", "session_id": self.session_id}, self.final_text, None)
        if exit.reason in ("total_timeout", "idle_timeout"):                      # C22
            which = "idle" if exit.reason == "idle_timeout" else "total"
            seconds = self.plan.idle_timeout_s if which == "idle" else self.plan.timeout_s
            raise self._error(CallTimeoutError, which=which, seconds=seconds)
        if exit.reason == "cancelled":                                            # C23
            raise self._error(CallCancelledError, "stopped")
        if self.result is None:
            raise self._without_result(exit)
        res = self.result
        text = res.get("result") if isinstance(res.get("result"), str) else ""
        failure = self._from_assistant_error(res, text) or self._from_result(res, text, exit)
        if failure is not None:
            raise failure
        structured = res.get("structured_output")
        if self.plan.schema is not None and structured is None:                   # C15, J2 llm.py:170-173
            raise self._error(StructuredError, subtype=res.get("subtype"), present=False)
        if not text.strip() and structured is None:                               # C24
            raise self._error(EmptyReplyError)
        return self._turn_result(res, text, structured)

    def _from_assistant_error(self, res: dict, text: str) -> Optional[ConnectorError]:
        """C4 to C14: `assistant.error` decides before anything else."""
        err = self.assistant_error
        if err is None:
            return None
        shown = (text or self.assistant_text)[:_RESULT_TEXT_CHARS]
        if err == "authentication_failed":
            return self._error(NotSignedInError, shown, reason=err)
        if err in ("oauth_org_not_allowed", "account_on_hold", "verification_required"):
            return self._error(AccountBlockedError, shown, reason=err)
        if err == "rate_limit":
            rejected = self.quota is not None and self.quota.status == "exhausted"
            if rejected or "hit your limit" in (text or self.assistant_text).lower():
                return self._error(QuotaError, shown, reason=err, resets_at=self.quota.resets_at if self.quota else None)
            return self._error(RateLimitedError, shown, reason=err)
        if err == "billing_error":
            return self._error(QuotaError, shown, reason=err)                         # the HealthBook cools it down 15 min
        if err == "overloaded":
            return self._error(OverloadedError, shown, reason=err)
        if err == "server_error":
            return self._error(ServerError, shown, reason=err)
        if err == "invalid_request":
            return self._error(InvalidRequestError, shown or "Claude refused the request as invalid", reason=err)
        if err == "model_not_found":
            return self._error(ModelNotFoundError, shown, model=self.plan.model, reason=err)
        if err == "max_output_tokens":
            return self._error(ReplyTruncatedError, shown, reason=err, partial=self.assistant_text[:2000])
        return None                                       # unknown, cloud_credential_error, ...: the result's fields decide

    def _from_result(self, res: dict, text: str, exit: ExitInfo) -> Optional[ConnectorError]:
        """C15 to C19, then the exit code."""
        subtype = res.get("subtype")
        if subtype == "error_max_structured_output_retries":                      # C15
            return self._error(StructuredError, subtype=subtype, present=res.get("structured_output") is not None)
        if subtype == "error_during_execution":
            errors = res.get("errors") if isinstance(res.get("errors"), list) else []
            said = " ".join(str(e) for e in errors) + " " + exit.stderr_tail
            if _count(res.get("num_turns")) == 0 and "No conversation found" in said:   # C16
                return self._error(SessionLostError, "no conversation found", num_turns=0)
            return self._error(ProviderError, (" ".join(str(e) for e in errors) or text or "error during execution")[:_RESULT_TEXT_CHARS],
                               subtype=subtype)                                          # C17
        if subtype == "error_max_budget_usd":                                      # C18
            return self._error(EnvelopeExceededError, "Claude stopped at the money limit", subtype=subtype)
        if res.get("is_error"):                                                   # C19
            return self._from_status(res, text)
        if isinstance(subtype, str) and subtype != "success":
            return self._error(ProviderError, f"Claude ended with {subtype}", subtype=subtype)
        if exit.returncode != 0:                                                  # a result, then a bad exit
            return self._error(CrashedError, exit=_exit_label(exit), stderr=exit.stderr_tail[-_RESULT_TEXT_CHARS:])
        return None

    def _from_status(self, res: dict, text: str) -> ConnectorError:
        status = res.get("api_error_status")
        status = status if isinstance(status, int) and not isinstance(status, bool) else None
        shown = text[:_RESULT_TEXT_CHARS]
        if status in (401, 403) or any(m in text.lower() for m in _AUTH_MARKERS):
            return self._error(NotSignedInError, shown, status=status)
        if status == 429:
            return self._error(RateLimitedError, shown, status=status)
        if status == 529:
            return self._error(OverloadedError, shown, status=status)
        if status is not None and 500 <= status <= 599:
            return self._error(ServerError, shown, status=status)
        return self._error(ProviderError, shown or "Claude reported an error", status=status, subtype=res.get("subtype"))

    def _without_result(self, exit: ExitInfo) -> ConnectorError:
        """C2, C3, C20, C21: the stream has no `result` line."""
        stderr = exit.stderr_tail
        low = stderr.lower()
        if self.objects == 0 and exit.returncode not in (0, None):
            if _CMD_LINE_TOO_LONG in low:                                         # C20, D585: cmd.exe refused the line; claude itself never started
                return self._command_too_long(exit)
            unknown = re.search(r"unknown option '([^']+)'", stderr)
            if unknown or low.lstrip().startswith("error: unknown option"):       # C2
                return self._error(FlagUnsupportedError, stderr.strip()[:200], flag=unknown.group(1) if unknown else None)
            if "--json-schema is not valid json" in low:                          # C3a
                return self._error(InvalidRequestError, "the JSON schema was refused as not valid JSON", flag="--json-schema")
            if "system prompt file not found" in low:                             # C3b
                return self._error(FlagUnsupportedError, "the system prompt file was not found", flag="--system-prompt-file")
        if "no conversation found" in low:
            return self._error(SessionLostError, "no conversation found")
        if exit.returncode != 0:                                                  # C20: killed by a signal, or a bad exit
            return self._error(CrashedError, exit=_exit_label(exit), stderr=stderr[-_RESULT_TEXT_CHARS:])
        return self._error(ProtocolError, "the stream ended without a result line")   # C21

    def _command_too_long(self, exit: ExitInfo) -> ConnectorError:
        """cmd.exe said "The command line is too long." (Windows runs npm's `claude.cmd` through it). The log gets the two sizes that vary from call to call, never the text."""
        plan = self.plan
        schema_chars = len(json.dumps(plan.schema, ensure_ascii=False, separators=(",", ":"))) if plan.schema is not None else 0
        in_file = _system_in_file(plan)
        log.warning("Windows refused to start claude: cmd.exe says the command line is too long (about 8,191 characters for all of it). The system prompt is %d characters (%s), "
                    "the --json-schema is %d characters, exit %s", len(plan.system), "in a file" if in_file else "on the command line", schema_chars, _exit_label(exit))
        return self._error(CommandTooLongError, exit=_exit_label(exit), system_chars=len(plan.system), system_in_file=in_file, schema_chars=schema_chars)

    def _turn_result(self, res: dict, text: str, structured: Any) -> TurnResult:
        raw = res.get("usage") if isinstance(res.get("usage"), dict) else {}
        out = _count(raw.get("output_tokens"))
        details = raw.get("output_tokens_details") if isinstance(raw.get("output_tokens_details"), dict) else {}
        usage = Usage(input_tokens=_count(raw.get("input_tokens")), cached_input_tokens=_count(raw.get("cache_read_input_tokens")),
                      cache_write_tokens=_count(raw.get("cache_creation_input_tokens")), output_tokens=out,
                      reasoning_tokens=min(out, _count(details.get("thinking_tokens"))))
        total = res.get("total_cost_usd")
        total = float(total) if isinstance(total, (int, float)) and not isinstance(total, bool) and total >= 0 else 0.0
        before = self.plan.cum_usd
        usd = round(total - before if total >= before else total, 10)           # a counter that went backwards is taken whole
        self.cum_usd = total
        self.cum_usage = self.plan.cum_usage + usage
        models = res.get("modelUsage") if isinstance(res.get("modelUsage"), dict) else {}
        model = self._main_model(models)
        duration = res.get("duration_ms")
        session = res.get("session_id") if isinstance(res.get("session_id"), str) else self.session_id
        return TurnResult(
            text=text, structured=structured, provider="claude", model=model, provider_session_id=session, usage=usage, usd=usd,
            usd_basis="reported", quota=self.quota,
            duration_ms=int(duration) if isinstance(duration, (int, float)) and not isinstance(duration, bool) else None,
            subtype=res.get("subtype") if isinstance(res.get("subtype"), str) else None, tool_record=self.tool_record(res))

    def _main_model(self, models: dict) -> Optional[str]:
        """D790: the model that did the turn. `modelUsage` also lists the models the CLI uses for its own small jobs in a tools session
        (Haiku, for one), in no promised order, so its first key could name Haiku for a turn Sonnet did (pulse-slack-28: three fix
        builders logged as Haiku). The model the session started with (`system/init`) when it is listed, else the one that cost the most."""
        if self.init_model and (self.init_model in models or not models):
            return self.init_model
        def cost(name: str) -> float:
            v = models[name].get("costUSD") if isinstance(models[name], dict) else None
            return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else 0.0
        return max(models, key=cost) if models else None

    def tool_record(self, res: Optional[dict], stop: Optional[str] = None) -> Optional[dict]:
        """J2's LAST_META record of a builder tools call (J2 `llm._tool_meta`): the tool calls in order, how many the rules refused, and why it stopped (done, budget,
        timeout, or the CLI's own subtype). A one-shot that kept its session without a builder grant (D565) has only `{"session"}`; any other call has none."""
        res = res or {}
        session = res.get("session_id") if isinstance(res.get("session_id"), str) else self.session_id
        if self.plan.run_tools is None:
            return {"session": session} if self.plan.persist and session else None
        sub = res.get("subtype")
        return {"tool_calls": list(self.tool_calls), "denied": len(res.get("permission_denials") or []), "session": session,
                "allowed": list(self.plan.run_tools.allow),          # D604: what the program was really started with (after the router narrowed it), for J2's record: the rules,
                "offered": [*self.plan.run_tools.tools, *([page_tools.COMMAND_TOOL] if self.plan.run_tools.commands else [])],      # the tools (`--tools`, and D768's command line),
                "sandboxed": bool(self.plan.run_tools.sandbox),      # and whether the CLI's own sandbox was asked for (`run_tools_settings`)
                "stop": stop or ("done" if sub == "success" else "budget" if sub == "error_max_budget_usd" else sub or "no result")}


OPEN_WEB = "WebFetch(domain:*)"      # the allow rule that also opens the network of a builder's shell (artifacts/types.json, `builder_tools`)


def _short(value: Any, limit: int) -> Any:
    """A tool call's input as J2 logs it (J2 `llm._short`): a string longer than `limit` becomes its length and sha256 (a file's whole text stays in the
    file), dicts and lists item by item."""
    if isinstance(value, str) and len(value) > limit:
        return {"chars": len(value), "sha256": hashlib.sha256(value.encode("utf-8")).hexdigest()}
    if isinstance(value, dict):
        return {k: _short(x, limit) for k, x in value.items()}
    if isinstance(value, list):
        return [_short(x, limit) for x in value]
    return value


def run_tools_settings(grant: Any, withheld: Any = ()) -> dict:
    """The `--settings` of a builder tools call (J2 `llm.cli_settings`): the grant's rules as allow rules, the file tools refused outside the working
    folders, and with the sandbox on the CLI's own sandbox: reads fenced (home folder denied, then `withheld`: the app's own folders and credential
    stores wherever they are, `deny_read_paths`; the folders allowed back), writes only in the folders. `withheld` matters when a shell is in the grant
    (D604 keeps one for a ready sandbox): a data folder, an `.env` or a temp work folder outside the home folder would otherwise be readable by it."""
    folders = [os.path.realpath(grant.cwd)] + [os.path.realpath(x) for x in grant.extra]
    perms = {"permissions": {"allow": list(grant.allow), "additionalDirectories": folders[1:], "blockReadsOutsideWorkingDirectories": True}}
    if not grant.sandbox:
        return perms
    fence = {"enabled": True, "autoAllowBashIfSandboxed": True, "allowUnsandboxedCommands": False,
             "filesystem": {"denyRead": ["~/", *[str(x) for x in withheld]], "allowRead": folders + [os.path.realpath(x) for x in grant.reads],      # D806: read only
                            "allowWrite": folders},
             # D800: a command may start a server on this computer's own address, as a test rerun's srt launch may (P160, D637): Audit reruns
             # the product's tests here, and a test that opens a local port failed only in Audit. The internet stays closed (no allowed host)
             "network": {"allowLocalBinding": True}}
    if not grant.confined:
        fence["failIfUnavailable"] = True      # D604, as D587: a call that is not confined to the file tools (D619: the router says so, no name is read) is not started when the CLI cannot start its sandbox, instead of running a shell or the web unconfined
        from sutra_app.engine.j2 import SANDBOX_DENY_WRITE      # SUT-73: the runtime's own temp folder, writable by default, closed both ways (the list a real run uses); lazy: j2 is the engine
        fence["filesystem"]["denyRead"] += list(SANDBOX_DENY_WRITE)
        fence["filesystem"]["denyWrite"] = list(SANDBOX_DENY_WRITE)
    return {"sandbox": fence, **perms}


# Known credential/secret locations a tool-enabled worker must never read, split so the permission `Read()` rules match
# correctly (a directory as `dir/**`, a file as the file itself). The OS sandbox `denyRead` handles both forms directly.
# `~` is expanded by srt (the sandbox) and accepted by the permission matcher, so it is left literal here (no home path is
# written into the file for these). The data dir and the `.env` are added per-spawn because they are absolute and dynamic.
_SECRET_DIRS = ("~/.ssh", "~/.aws", "~/.gnupg", "~/.config/gcloud", "~/.config/gh", "~/.kube", "~/.docker", "~/.azure")
_SECRET_FILES = ("~/.netrc", "~/.npmrc", "~/.pypirc", "~/.git-credentials")


def deny_read_paths(data_dir: Any, env_file: Any) -> list[str]:
    """What no tool-enabled call's commands may read (D587), in one place for `worker_sandbox_settings` and `run_tools_settings`: the data folder, the
    `.env` and the known credential stores. The first two are absolute (real paths); the rest start with `~`, which the sandbox expands."""
    return [os.path.realpath(str(data_dir)), os.path.realpath(str(env_file)), *_SECRET_DIRS, *_SECRET_FILES]


def worker_sandbox_settings(work_folder: str, data_dir: Any, env_file: Any) -> dict:
    """The locked `--settings` of a tool-enabled claude worker when `SUTRA_WORKER_SANDBOX` is on (D587): the OS sandbox
    (Seatbelt on macOS, bubblewrap on Linux) confines the worker's commands and file tools so they cannot read the data
    dir, the `.env` or known credential stores (`~/.ssh`, `~/.aws`, ...), and cannot reach the network, while the worker's
    own model turn (the CLI process, not a sandboxed command) still runs.

    `failIfUnavailable` fails the spawn closed rather than silently running unsandboxed; `allowUnsandboxedCommands` false
    makes a `dangerouslyDisableSandbox` retry a no-op; `autoAllowBashIfSandboxed` lets sandboxed Bash run with no prompt UI
    (as in `run_tools_settings`). Network is a strict empty allowlist: the worker's commands reach nothing (a `curl` is
    stopped here, never by a `permissions.deny` rule, which cannot match a program by path). Every key here is one the CLI
    this was written against (2.1.308) contains; `permissions.denyInsteadOfPrompting` is not, so it is not sent (the spawn
    already passes `--permission-mode dontAsk --permission-prompts none`). The caller emits this only for a spawn that is
    offered a built-in tool, and never on native Windows: see `ClaudeConnector._worker_sandbox_on` and `build_command`."""
    folder = os.path.realpath(str(work_folder))
    data_dir = os.path.realpath(str(data_dir))
    env_file = os.path.realpath(str(env_file))
    deny_read = deny_read_paths(data_dir, env_file)
    read_rules = ([f"Read(//{data_dir.lstrip('/')}/**)", f"Read(//{env_file.lstrip('/')})"]
                  + [f"Read({d}/**)" for d in _SECRET_DIRS] + [f"Read({f})" for f in _SECRET_FILES])
    return {
        "sandbox": {
            "enabled": True,
            "failIfUnavailable": True,
            "allowUnsandboxedCommands": False,
            "excludedCommands": [],
            "autoAllowBashIfSandboxed": True,
            "filesystem": {"allowWrite": [folder], "denyRead": deny_read},
            "network": {"strictAllowlist": True, "allowedDomains": []},
        },
        "permissions": {
            "deny": ["WebFetch", "WebSearch", *read_rules],
            "blockReadsOutsideWorkingDirectories": True,
        },
    }


def _exit_label(exit: ExitInfo) -> Any:
    return exit.signal_name or exit.returncode


class ClaudeConnector(ModelConnector):
    name = "claude"
    default_model = "sonnet"
    capabilities = Capabilities(native_schema=True, resume=True, images=True, partials=True, mcp=True, run_tools=True, keeps_session=True)

    def _env(self, plan: Optional[TurnPlan] = None) -> dict[str, str]:
        """The child's environment: the allowlist (`env.child_env`) plus `ISOLATION_ENV`, which nothing the owner sets can switch off. `plan` is the call it is
        for (None: a probe). A one-shot call that belongs to no chat session (the engine's: a function agent, the planner, the judge, a builder, also one that keeps
        or resumes its session) also gets `ONESHOT_CACHE_ENV` (D874); a chat keeps the CLI's own hour, because people pause for longer than five minutes."""
        cache = ONESHOT_CACHE_ENV if plan is not None and plan.oneshot and not plan.ctx.session_id else {}
        return child_env(self.name, {**cache, **self.cfg.extra_env, **ISOLATION_ENV})

    # ---- model and tools -----------------------------------------------------------------------------------------------------
    def resolve_model(self, requested: Optional[str], *, environ: Optional[Mapping[str, str]] = None) -> str:
        """`SUTRA_CLAUDE_MODEL`, then `CLAUDE_CLI_MODEL` (J2 SETUP.md:94) override the policy's model; default `sonnet`."""
        source = os.environ if environ is None else environ
        for env_name in MODEL_ENV_NAMES:
            if source.get(env_name):
                return super().resolve_model(source[env_name])
        return super().resolve_model(requested)

    def models(self) -> list[ModelInfo]:
        """Claude's table (model_catalog.py): the CLI has no list command, so the ids are the ones probed on the tested CLI."""
        return [ModelInfo(slug=o.slug, label=o.label, efforts=list(o.efforts), context_window=o.context_window, images=True, listed=True,
                          note=o.note, group=o.group) for o in model_catalog.claude_options()]

    def mcp_servers(self, tools: tuple[str, ...]) -> dict[str, Any]:
        """The MCP entry for a tool profile: the app's own stdlib server, one server for `sutra` and `github` tools. CN-8's
        `tools/profiles.py` can replace this by overriding the method; the server's env holds a path, never a secret."""
        import sutra_app
        root = str(Path(sutra_app.__file__).resolve().parent.parent)
        profile = ",".join(tools)
        return {_MCP_SERVER: {"command": self.cfg.python,
                              "args": ["-m", "sutra_app.connectors.tools.mcp_server", "--profile", profile],
                              "env": {"PYTHONPATH": root, "SUTRA_DB_RO": str(Path(self.cfg.data_dir) / DB_FILENAME)}}}

    def after_tools_call(self, grant: Any) -> None:
        """D768: a command that was running when the call was cut off gets its files handed back to the owner (`Commands.settle`)."""
        if not grant.commands:
            return
        from .tools import shell_tools
        try:
            shell_tools.Commands(grant.cwd, self._commands_state(), any_host=False).settle()
        except OSError as exc:
            log.warning("what a stopped command left could not be handed back: %s", type(exc).__name__)

    def _commands_state(self) -> str:
        return os.path.join(os.path.realpath(str(self.cfg.data_dir)), "shell")

    def _page_server(self, folder: str, commands: Any = None, trial_hosts: Optional[tuple[str, ...]] = None) -> dict[str, Any]:
        """D750: the MCP entry of `tools/page_tools.py` for one folder. The CLI starts it outside the sandbox (Chrome does not start inside);
        it opens only HTML files inside `folder`. Its env holds a path, never a secret. `commands` (D768), a grant the router
        gave the app's own command line to, adds `run_command`: the folder for its Python and temp files, and whether the internet is open (as for the grant's shell elsewhere)."""
        import sutra_app
        return {"command": self.cfg.python,
                "args": ["-m", "sutra_app.connectors.tools.page_tools",
                         *(["--commands", self._commands_state(), *(["--any-host"] if OPEN_WEB in commands.allow else [])] if commands else []),
                         *(["--trial-hosts", json.dumps(list(trial_hosts))] if trial_hosts is not None else []),      # D797: try_real_run
                         "--root", os.path.realpath(folder or ".")],
                # D768: the CLI starts this in the builder's own folder, and it runs outside the sandbox: no module is ever taken from there (nor a program: page_tools.main leaves the folder)
                "env": {"PYTHONPATH": str(Path(sutra_app.__file__).resolve().parent.parent), "PYTHONSAFEPATH": "1",
                        **({"J2_DATA_DIR": os.path.realpath(str(self.cfg.data_dir)),      # where the environments code tests in are kept (runenv.data_dir)
                            **{n: os.environ[n] for n in ("SUTRA_ELECTRON_NODE",) if n in os.environ}} if commands or trial_hosts is not None else {})}}      # D797: the trial needs both      # the node the sandbox runs on in the packaged app

    # ---- the four hooks --------------------------------------------------------------------------------------------------------
    def _worker_sandbox_on(self) -> bool:
        """Whether this connector adds the OS-sandbox hardening layer to a tool-enabled spawn (D587): the `SUTRA_WORKER_SANDBOX`
        flag is on (carried on `ConnectorConfig.worker_sandbox`) AND the platform runs the sandbox. Native Windows has no OS
        sandbox (D571: a builder's commands are not fenced there either), so there the flag changes nothing, whatever it is
        set to. `oslayer.IS_WINDOWS` is read at call time so a test can switch the platform."""
        return self.cfg.worker_sandbox and not oslayer.IS_WINDOWS

    def _withheld(self) -> list[str]:
        """What a builder call's commands are denied beyond the home folder (D604; the deny list of D587): the data folder, the `.env`, the credential
        stores, and this app's own work folder (its session files and the calls' private files; in the temp directory unless `work_root` says
        otherwise, so outside the home folder, which the fence's `~/` does not cover). Never the work folder's parent: a configured work root may sit anywhere."""
        return [*deny_read_paths(self.cfg.data_dir, default_env_file()), str(self.cfg.resolved_work_root())]

    def _library_plugin(self, cleanup: list[str]) -> str:
        """D745: the workflow library's skills as a plugin folder for `--plugin-dir`, so a tools call loads one when it needs it
        (Claude's Skill tool) instead of only the ones Adaptation named being pasted into its brief. Made fresh for each call in a private folder under
        the work root, which the call's own commands cannot read or change (`_withheld`). Only what `wf_skills_read.handout` hands out (no dropped skill,
        no text that is not the recorded one); never the owner's own skills or plugins, which `--setting-sources ""` still leaves out. "" with no skill."""
        from sutra_app.engine import wf_skills_read as library
        found = [h for h in (library.handout(n) for n in library.names()) if h]
        if not found:
            return ""
        folder = self._private_dir("skills")
        cleanup.append(str(folder))
        (folder / ".claude-plugin").mkdir()
        write_private_file(folder / ".claude-plugin" / "plugin.json",
                           json.dumps({"name": "sutra-library", "version": "1.0.0", "description": "The skills of this Sutra's workflow library"}))
        for h in found:
            (folder / "skills" / h["name"]).mkdir(parents=True)
            write_private_file(folder / "skills" / h["name"] / "SKILL.md",
                               f"---\nname: {h['name']}\ndescription: {json.dumps(h['description'], ensure_ascii=False)}\n---\n{h['body']}")
        return str(folder)

    def build_command(self, plan: TurnPlan) -> Command:
        if plan.run_tools is not None and plan.run_tools.commands:      # D780: whatever the role's own words say of a shell, its shell here is the app's command line
            plan = replace(plan, system=f"{plan.system}\n\n{COMMANDS_NOTE}".lstrip())
        argv = [self.cfg.claude_exe, "-p", "--output-format", "stream-json", "--verbose", "--model", plan.model,
                "--effort", plan.effort]
        files = ""
        cleanup: list[str] = []
        stdin = plan.prompt
        try:
            if _system_in_file(plan):
                files = str(self._private_dir("files"))
                cleanup.append(files)
                path = Path(files) / "system.md"
                write_private_file(path, plan.system)
                argv += ["--system-prompt-file", str(path)]
            else:
                argv += ["--system-prompt", plan.system]
            offered, allowed_here, denied_here = _folder_tools(plan.folder) if plan.folder else ([], [], [])
            grant = plan.run_tools
            if grant is not None:            # J2's builder tools (D245): only the grant's tools and rules, in its folder (J2 llm._ask_claude_cli)
                offered = list(grant.tools)
            plugin = self._library_plugin(cleanup) if grant is not None else ""      # D745
            if plugin:
                offered.append("Skill")
            argv += ["--tools", ",".join(offered), "--strict-mcp-config"] + ([] if plugin else ["--disable-slash-commands"]) + ["--setting-sources", ""]
            if plugin:
                argv += ["--plugin-dir", plugin]
            if plan.oneshot and not plan.persist:
                argv.append("--no-session-persistence")
            elif plan.persist:               # D549: a builder tools call keeps its session file, so its tool results and thinking can be read back
                argv += ["--resume" if plan.resume else "--session-id", plan.provider_session_id or ""]      # D753: a retry or fix continues its session
            elif plan.resume:
                argv += ["--resume", plan.provider_session_id or ""]
            else:
                argv += ["--session-id", plan.provider_session_id or ""]
            if plan.partials:
                argv.append("--include-partial-messages")
            if plan.schema is not None:
                argv += ["--json-schema", json.dumps(plan.schema, ensure_ascii=False, separators=(",", ":"))]
            if plan.images:
                argv += ["--input-format", "stream-json"]
                stdin = self._image_line(plan)
            if grant is not None:            # D750: page_check, a browser outside the sandbox that opens only this call's own folder's pages (no secret in it: inline)
                argv += ["--mcp-config", json.dumps({"mcpServers": {page_tools.SERVER_NAME: self._page_server(grant.cwd, grant if grant.commands else None, grant.trial_hosts)}}, ensure_ascii=False)]
            elif plan.tools:
                if not files:
                    files = str(self._private_dir("files"))
                    cleanup.append(files)
                config = Path(files) / "mcp.json"
                write_private_file(config, json.dumps({"mcpServers": self.mcp_servers(plan.tools)}, ensure_ascii=False))
                argv += ["--mcp-config", str(config)]
            if grant is not None:
                # D745, D750: `--safe-mode` also turns off every plugin and MCP server, the library's skills and page_check too, so a tools call runs
                # without it; the owner's settings, plugins, hooks and CLAUDE.md stay out by `--setting-sources ""` and ISOLATION_ENV, and other MCP
                # servers by `--strict-mcp-config` (checked on CLI 2.1: only Claude's built-in plugins load; with --safe-mode no MCP server starts)
                argv += ["--allowedTools", " ".join([page_tools.TOOL] + ([page_tools.COMMAND_TOOL] if grant.commands else []) + ([page_tools.TRIAL_TOOL] if grant.trial_hosts is not None else []) + list(grant.allow) + (["Skill"] if plugin else [])), "--restricted", "--permission-mode", "dontAsk",
                         "--permission-prompts", "none", "--settings",
                         json.dumps(run_tools_settings(grant, self._withheld()), ensure_ascii=False),
                         "--max-budget-usd", format(float(grant.usd), "g")]
            elif plan.tools or plan.folder:
                allowed = allowed_here + ([_ALLOWED_TOOLS] if plan.tools else [])
                argv += ["--restricted", "--allowedTools", ",".join(allowed)]
                if plan.folder:
                    argv += ["--disallowedTools", ",".join(denied_here)]
                argv += ["--permission-mode", "dontAsk", "--permission-prompts", "none"]
                # D587: the OS sandbox, only for a spawn that is offered a built-in tool (the owner's folder: its file tools, and git or edit commands) and never on Windows.
                # Flag off, a call with MCP tools only (`--tools ""`; a kept session, D565, is one) or Windows: this is skipped and the argv is byte-identical to before
                if offered and self._worker_sandbox_on():
                    if not files:
                        files = str(self._private_dir("files"))
                        cleanup.append(files)
                    settings_file = Path(files) / "sandbox-settings.json"
                    write_private_file(settings_file, json.dumps(worker_sandbox_settings(plan.folder, self.cfg.data_dir, default_env_file()), ensure_ascii=False))
                    argv += ["--settings", str(settings_file)]
            if plan.max_budget_usd is not None and grant is None:
                argv += ["--max-budget-usd", format(plan.max_budget_usd, ".6f").rstrip("0").rstrip(".") or "0"]
            return Command(argv=tuple(argv), cwd=(grant.cwd if grant is not None else "") or plan.folder or plan.workdir,
                           env={**self._env(plan), **(work_caches(grant.cwd) if grant is not None and grant.sandbox else {})}, stdin_text=stdin, cleanup=tuple(cleanup),
                           provider="claude")      # D822: a sandboxed builder's package caches in its folder (env.work_caches)
        except BaseException:
            for path in cleanup:
                shutil.rmtree(path, ignore_errors=True)
            raise

    @staticmethod
    def _image_line(plan: TurnPlan) -> str:
        """stdin for images: ONE json line, the image blocks first and then the text (J2 llm.py:97-106, 153-154)."""
        blocks: list[dict] = []
        for path in plan.images:
            try:
                data = Path(path).read_bytes()
            except OSError as e:
                raise InvalidRequestError(f"image cannot be read: {path} ({e.strerror or e})", provider="claude") from None
            media = next((m for magic, m in _IMAGE_MAGIC if data.startswith(magic)), None)
            if media is None:
                if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
                    media = "image/webp"
                else:
                    raise InvalidRequestError(f"not a PNG or JPEG image (or a GIF, WebP or PDF): {path}", provider="claude")
            blocks.append({"type": "document" if media == "application/pdf" else "image", "source": {"type": "base64", "media_type": media,
                                                       "data": base64.b64encode(data).decode("ascii")}})
        blocks.append({"type": "text", "text": plan.prompt})
        return json.dumps({"type": "user", "message": {"role": "user", "content": blocks}}, ensure_ascii=False) + "\n"

    def new_parser(self, plan: TurnPlan) -> ClaudeParser:
        return ClaudeParser(plan, version=self._version)

    def recover(self, plan: TurnPlan, error: ConnectorError) -> Optional[TurnPlan]:
        """C3b: this CLI does not know `--system-prompt-file`; retry ONCE with the text inline. On Windows (D585) a prompt past `WINDOWS_INLINE_SYSTEM_MAX` is not put on
        the command line: Windows would refuse the line, so the call ends here in the plain error for that (`CommandTooLongError`) instead of a second spawn that cannot work."""
        if error.code == "cli_flag_unsupported" and error.detail.get("flag") == "--system-prompt-file" and _system_in_file(plan):
            if oslayer.IS_WINDOWS and len(plan.system) > WINDOWS_INLINE_SYSTEM_MAX:
                log.warning("Windows cannot take a %d character system prompt on the command line (the app allows %d), and this claude does not accept "
                            "--system-prompt-file: the call stops here", len(plan.system), WINDOWS_INLINE_SYSTEM_MAX)
                raise CommandTooLongError(provider="claude", detail={"cli": "claude", "flag": "--system-prompt-file", "system_chars": len(plan.system),
                                                                     "inline_max": WINDOWS_INLINE_SYSTEM_MAX, **({"version": self._version} if self._version else {})}) from error
            return replace(plan, inline_system=True)
        return None

    def probe_auth(self) -> AuthStatus:
        """`claude auth status`: JSON on stdout, exit 0 or 1, no model call."""
        now = self._clock()
        try:
            info, lines = self._run_probe([self.cfg.claude_exe, "auth", "status"])
        except CliMissingError as e:
            return AuthStatus(provider="claude", installed=False, signed_in=None, detail=e.user_message(), checked_at=now)
        version = self.version()
        doc: Any = None
        try:
            doc = json.loads("\n".join(lines))
        except ValueError:
            pass
        if not isinstance(doc, dict) or not isinstance(doc.get("loggedIn"), bool):
            tail = (info.stderr_tail.strip() or "\n".join(lines).strip() or "no answer")[:200]
            return AuthStatus(provider="claude", installed=True, version=version, signed_in=None,
                              detail=f"claude auth status gave no usable answer (exit {info.returncode}): {tail}", checked_at=now)
        method = doc.get("authMethod") if isinstance(doc.get("authMethod"), str) else None
        lowered = (method or "").lower()
        billing = "api_key" if ("api" in lowered or "console" in lowered) else "subscription" if method else "unknown"
        signed_in = doc["loggedIn"]
        return AuthStatus(
            provider="claude", installed=True, version=version, signed_in=signed_in, method=method, billing=billing,
            plan=doc.get("subscriptionType") if isinstance(doc.get("subscriptionType"), str) else None,
            account=doc.get("email") if isinstance(doc.get("email"), str) else None,
            detail="signed in" if signed_in else "not signed in: run `claude auth login`", checked_at=now)

    def version(self) -> Optional[str]:
        """The CLI's version from `claude --version` ("2.1.308 (Claude Code)"), read once; None when it cannot be read."""
        if self._version is None:
            try:
                _, lines = self._run_probe([self.cfg.claude_exe, "--version"])
            except ConnectorError:
                return None
            found = re.search(r"\d+\.\d+\.\d+\S*", " ".join(lines))
            self._version = found.group(0) if found else None
        return self._version

    def probe_flags(self) -> dict[str, bool]:
        """Feature detection from `--help`, not a version table. `--system-prompt-file` is not listed in the help although it
        works, so it is not probed (C3b handles a CLI without it). Raises CliMissingError when the CLI is not there."""
        present = self._help_flags([self.cfg.claude_exe, "--help"])
        return {flag: flag in present for flag in PROBED_FLAGS}

    def forget_command(self, s: SessionState) -> list[str]:
        return [self.cfg.claude_exe, "purge", "-y", s.workdir]
