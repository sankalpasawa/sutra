"""The shared connector models (connectors design 3.1). All are closed (`extra="forbid"`).

`Allowance` is the engine's class, re-exported: `engine/port.py` holds the single definition (S1-contracts-02).
`AskRequest.schema` shadows pydantic's deprecated `BaseModel.schema()`; the design names the field `schema`, so the
class bodies are built with that one warning silenced.
"""
from __future__ import annotations

import re
import sys
import os
import warnings
from pathlib import Path
from typing import Any, Callable, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_serializer

from sutra_app.engine.port import Allowance, CallTag, SessionKeep, ToolGrant

from .env import is_secret_name

__all__ = [
    "Provider", "Effort", "Allowance", "CallTag", "RouteContext", "Message", "AskRequest", "JsonRequest", "Usage", "Quota", "QuotaWindow",
    "TurnResult", "JsonResult", "AuthStatus", "ModelInfo", "Capabilities", "SessionSpec", "SessionState",
    "ConnectorEvent", "ConnectorConfig", "SESSION_ID_PATTERN",
]

Provider = Literal["claude", "codex", "stub"]
Effort = Literal["low", "medium", "high", "xhigh", "max"]
SESSION_ID_PATTERN = r"[A-Za-z0-9_-]{1,64}"      # it names a directory, so nothing else is allowed


def _directory_name(value: str) -> str:
    if re.fullmatch(SESSION_ID_PATTERN, value) is None:
        raise ValueError("session_id must be 1 to 64 characters of letters, digits, '_' or '-' (it names a directory)")
    return value


class M(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Pick(M):
    """The owner's choice for ONE agent (or a run, or a team): a provider, and optionally a model and an effort of that provider. An empty provider is
    "Default": nobody chose, the next level of the cascade answers (D131). Shared by the server (it writes `choices.json`) and the engine (it reads it)."""

    provider: str = ""
    model: Optional[str] = Field(None, max_length=100)
    effort: Optional[Literal["low", "medium", "high", "xhigh", "max"]] = None


class Usage(M):
    """One call's tokens, in disjoint parts; `reasoning_tokens` is a subset of `output_tokens`."""

    input_tokens: int = Field(0, ge=0)
    cached_input_tokens: int = Field(0, ge=0)
    cache_write_tokens: int = Field(0, ge=0)
    output_tokens: int = Field(0, ge=0)
    reasoning_tokens: int = Field(0, ge=0)

    @property
    def input_total(self) -> int:
        """What J2 reports as `input_tokens` (llm.py:145-147): fresh + cached + cache writes."""
        return self.input_tokens + self.cached_input_tokens + self.cache_write_tokens

    @property
    def total(self) -> int:
        return self.input_total + self.output_tokens

    def __add__(self, other: "Usage") -> "Usage":
        if not isinstance(other, Usage):
            return NotImplemented
        return Usage(**{name: getattr(self, name) + getattr(other, name) for name in Usage.model_fields})

    def __sub__(self, other: "Usage") -> "Usage":
        """Part by part, never below zero (a counter that goes backwards is the caller's rule, usage.py)."""
        if not isinstance(other, Usage):
            return NotImplemented
        return Usage(**{name: max(0, getattr(self, name) - getattr(other, name)) for name in Usage.model_fields})


class QuotaWindow(M):
    """One usage window of a plan (GAP-providers): `key` as the provider names it (five_hour, seven_day, "120_min"), `label` in words
    ("5-hour", "Weekly"), `used` a fraction (0.62 = 62 %; None when the provider sent no figure, never 0), `resets_at` epoch seconds."""

    key: str = Field(pattern=r"^[a-z0-9_]{1,40}$")
    label: str = Field(min_length=1, max_length=60)
    used: Optional[float] = Field(None, ge=0, allow_inf_nan=False)
    resets_at: Optional[float] = Field(None, ge=0, allow_inf_nan=False)


class Quota(M):
    """The last quota snapshot of a provider. `window`, `used` and `resets_at` describe the window that meters the call now (the one
    the router blocks on); `windows` is every window the plan has (`quota_windows.py`). `seen_at` is when the book got it (epoch s)."""

    status: Literal["ok", "warning", "exhausted", "unknown"] = "unknown"
    window: Optional[str] = None
    used: Optional[float] = None
    resets_at: Optional[float] = None
    plan: Optional[str] = None
    source: Literal["rate_limit_event", "rollout", "error", "none"] = "none"
    windows: list[QuotaWindow] = []
    seen_at: Optional[float] = None


class Message(M):
    role: Literal["user", "assistant", "system"]
    text: str
    images: list[str] = []            # PNG paths


class RouteContext(M):
    """Who a call is for and what it may spend. `avoid` is soft: those providers are tried last. `pick` is the owner's pick for this call, resolved by
    the caller (own, then run, then team: `agent_sessions.effective`): the router uses it for the purposes an agent's pick governs, also when the call
    belongs to a session (D149); None leaves the choice to the session's own provider or the policy."""

    model_config = ConfigDict(extra="forbid", arbitrary_types_allowed=True)

    tag: CallTag = Field(default_factory=CallTag)
    session_id: Optional[str] = None
    node_id: Optional[str] = None
    allowance: Allowance = Field(default_factory=Allowance)
    avoid: list[Provider] = []
    pick: Optional[Pick] = None
    plan_pick: Optional[Pick] = None             # the plan's pick the engine's request carried: used only when nobody else chose (the owner's pick, the session's pill)
    budget: Any = Field(None, exclude=True)      # the run's `run_budget.CallGate` (D467): every process of the request passes it; None: no dollar limit


with warnings.catch_warnings():
    warnings.filterwarnings("ignore", message=r'Field name "schema"')

    class AskRequest(M):
        model_config = ConfigDict(extra="forbid", arbitrary_types_allowed=True)

        system: str = ""
        user: str
        ctx: RouteContext = Field(default_factory=RouteContext)
        kind: Literal["text", "json"] = "text"
        effort: Optional[Effort] = None
        images: list[str] = []
        schema: Optional[dict] = None
        tools: tuple[str, ...] = ()
        timeout_s: Optional[float] = Field(None, gt=0, allow_inf_nan=False)
        partials: bool = False
        scripted: Optional[Callable[[], str]] = Field(None, exclude=True)      # J2's `mock`; only the stub calls it
        run_tools: Optional[ToolGrant] = None          # J2's builder tools (D245): planned only on a connector whose capabilities say run_tools
        keep: Optional[SessionKeep] = None             # the call keeps its Claude session (D565): taken only by a connector whose capabilities say keeps_session; any other answers as it always did

    class JsonRequest(AskRequest):
        kind: Literal["json"] = "json"
        schema: Optional[type[BaseModel] | dict] = None
        # a stop token of the caller (a planner call of a multi-agent project, D291): checked before every attempt, fallback and back-off of the router. It does not reach into a
        # connector's running process (a chat turn's token does, D215): a request asked to stop ends at the next of those points. None for every request there was before.
        cancel: Any = Field(None, exclude=True)                # a `cancel.CancelToken` (typed Any: that module is imported by the connectors, not by this one)


class TurnResult(M):
    text: str
    structured: Any = None
    provider: Provider
    model: Optional[str]
    provider_session_id: Optional[str]
    usage: Usage
    usd: Optional[float]
    usd_basis: Literal["reported", "rate_card", "unknown", "none"]
    duration_ms: Optional[int]
    quota: Optional[Quota] = None
    subtype: Optional[str] = None          # Claude result.subtype, kept for J2's structured record
    tool_record: Optional[dict] = None     # a call with run_tools (D245): {"tool_calls", "denied", "stop", "session", "allowed", "offered", "sandboxed"} (the last three: what the program was started with, D604), J2's LAST_META record of it; a call that kept its session (D565): {"session"}


class JsonResult(M):
    value: Any
    usd: Optional[float]
    how: Literal["native", "prompted", "repaired", "stub"]
    turn: TurnResult
    calls_made: int = Field(ge=0)
    usd_spent: float = Field(ge=0)

    def as_tuple(self) -> tuple[Any, Optional[float], str]:
        """The diagram's (object, usd, how); usd None means unknown (Codex without rates)."""
        return (self.value, self.usd, self.how)


class AuthStatus(M):
    provider: Provider
    installed: bool
    version: Optional[str] = None
    signed_in: Optional[bool] = None          # None: cannot tell
    method: Optional[str] = None
    billing: Literal["subscription", "api_key", "unknown"] = "unknown"
    plan: Optional[str] = None
    account: Optional[str] = Field(None, repr=False)      # PII: shown to the local user, never logged
    detail: str = ""
    checked_at: float


class ModelInfo(M):
    slug: str
    label: str
    efforts: list[Effort]
    context_window: Optional[int]
    images: bool
    listed: bool
    note: str = ""                                   # one short line for a picker (model_catalog.py); empty when the provider has none
    group: Literal["main", "more"] = "main"          # "more": behind the "More models" fold (pinned snapshots, explicit 1M spellings)


class Capabilities(M):
    native_schema: bool
    resume: bool
    images: bool
    partials: bool
    mcp: bool
    run_tools: bool = False               # can run J2's builder tools call in a run folder (D245): only the Claude CLI
    keeps_session: bool = False           # can keep a one-shot call's session file in a folder of the run (D565): only the Claude CLI


class SessionSpec(M):
    session_id: str
    provider: Optional[Provider] = None
    model: Optional[str] = None
    effort: Optional[Effort] = None
    tool_profile: str = "none"
    system: str = ""

    _check_id = field_validator("session_id")(_directory_name)


class SessionState(M):
    """`<work_root>/<session_id>/session.json`: authoritative for the provider session id (S1-contracts-08)."""

    session_id: str
    provider: Provider
    provider_session_id: Optional[str]
    model: str
    effort: Effort
    tool_profile: str = "none"
    workdir: str
    work_folder: str = ""          # the owner's working folder this provider session was started in ("" none); Claude keys a session by its cwd
    thread_mode: str = ""          # `ask` when this provider session was started by an Ask turn (DV-1): Codex keeps the system text of a thread's first turn, so a thread is one mode ("" otherwise)
    context_sig: str = ""          # the hash of the project block this provider session's first prompt held (D451): a Codex thread is one project context; "" for a chat of no project
    turns: int = Field(0, ge=0)
    switches: int = Field(0, ge=0)
    pinned: Optional[Provider] = None
    cum_usd: float = Field(0.0, ge=0)
    cum_usage: Usage = Field(default_factory=Usage)
    created_at: float

    _check_id = field_validator("session_id")(_directory_name)

    @model_serializer(mode="wrap")
    def _no_thread_mode_unless_ask(self, handler: Any) -> dict[str, Any]:
        """session.json of a chat that never asked, and never had a project block, is what it always was: the keys are left out when empty."""
        data = handler(self)
        if not data.get("thread_mode"):
            data.pop("thread_mode", None)
        if not data.get("context_sig"):
            data.pop("context_sig", None)
        return data


class ConnectorEvent(M):
    # The chat-turn kinds added for streaming (D217, D218) come only from a chat turn's parser or the router's chat path, never from an engine call:
    #   message_boundary {}                                     a new assistant message begins (Claude `message_start`): block indexes restart in it
    #   block_start {index, type, tool_id?, name?, input?}      a content block opened (text, thinking, tool_use; Codex: a command item started)
    #   block_stop  {index?, tool_id?, input?, exit_code?, output?}   the block's input (or a command) is complete
    #   route       {event: plan|attempt|failed, ...}           the router's own decisions: which providers, which attempt, why it failed and what happens next
    kind: Literal["started", "text_delta", "text", "tool_call", "tool_result", "quota", "notice", "turn_done",
                  "message_boundary", "block_start", "block_stop", "route"]
    data: dict = {}


class ConnectorConfig(M):
    """Paths and executables; tests point these at the fakes. The running app's comes from `discover.connector_config` (the CLIs where
    installers put them, the owner's chosen file, and `claude_desktop`: Claude Desktop is installed, which ships no `claude` command)."""

    data_dir: Path
    work_root: Optional[Path] = None
    claude_exe: str = "claude"
    codex_exe: str = "codex"
    gh_exe: str = "gh"
    python: str = sys.executable
    extra_env: dict[str, str] = {}
    claude_desktop: bool = False
    claude_skills: bool = False        # D745: SUTRA_CLAUDE_SKILLS, a tools call (a builder, Audit, Adaptation) may load the workflow library's skills (`ClaudeConnector._library_plugin`). Set by `discover.connector_config`
    worker_sandbox: bool = False       # D587: SUTRA_WORKER_SANDBOX, a claude spawn that is offered the owner's folder's tools gets the OS-sandbox `--settings` (macOS/Linux only). Set by `discover.connector_config` from the environment

    @field_validator("extra_env")
    @classmethod
    def _no_secret_names(cls, value: dict[str, str]) -> dict[str, str]:
        bad = sorted(name for name in value if is_secret_name(name))
        if bad:
            raise ValueError(f"extra_env may not carry credentials: {', '.join(bad)} contains KEY, TOKEN, SECRET or PASSWORD")
        return value

    def resolved_work_root(self) -> Path:
        """`work_root`, else `<tempdir>/sutra-app-<uid>/work-<key>` of THIS data folder (workroot.py: two data folders never share session files);
        always through realpath so Claude's per-directory transcript key never changes (CD9). It sits outside the repo so no repo CLAUDE.md or
        AGENTS.md is read."""
        from .workroot import default_work_root
        root = self.work_root or default_work_root(self.data_dir)
        return Path(os.path.realpath(root))
