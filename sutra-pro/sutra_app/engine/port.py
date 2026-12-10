"""The model seam between the engine and the connector layer (engine design 4.1, D17).

Everything the engine asks of a model is a `CompletionRequest` with a `CallTag`; everything it gets back is a
`CompletionResult`. The engine calls `ModelPort.complete`; the connector section provides the real port
(`connectors/engine_port.py:make_port(spec: PortSpec, *, usage_sink=...)`), and `llm.ScriptedPort` is J2's mock mode as the
same interface. This module is imported by the connector layer, so it imports nothing from the rest of the app and
`PortSpec` and `Allowance` live here, not in `spec.py` (S1-contracts-02). The router retries once and falls back across
providers before it raises; the engine never retries a failed call itself (D19).
"""
from typing import Any, Callable, Literal, Optional, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field

__all__ = [
    "CallTag", "Allowance", "PortSpec", "ToolGrant", "SessionKeep", "CompletionRequest", "CompletionResult", "PortInfo", "PreflightResult",
    "ModelPort", "UsageRecorder", "ModelError", "NoModelAvailable", "CliMissing", "NotSignedIn", "QuotaExhausted",
    "ModelTimeout", "StructuredOutputFailed", "PURPOSE_PATTERN",
]

PURPOSE_PATTERN = r"^[a-z_]{1,24}$"   # an open string, not a Literal (S1-contracts-07)


class CallTag(BaseModel):
    """Who a model call is for. Frozen: `llm.tagged` builds a new tag for each nested block."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    run_id: str = ""
    dept_id: str = ""
    task_id: Optional[str] = None
    # identity|adaptation|priority|coordination|audit|validator|"W-<n>"|reviewer|summariser|template|chat_agent
    function: str = ""
    role: Optional[str] = None            # planner | judge | builder (inside a function)
    stage: Optional[str] = None           # website|prd|hld|lld|send_email|... (J2Run.stage_kind or the output)
    step: int = Field(0, ge=0)            # the J2 step number 1..8 = J2.a..J2.h, 0 when unknown (never ORCH's string step)
    cycle: int = Field(0, ge=0)
    call_no: int = Field(0, ge=0)         # the "id" of the call in calls.jsonl, 0 for a call J2 does not log
    # The atom this call is charged to: a builder's own J2 id (an explicit tag wins), else the function atom bound with
    # `llm.bind_atom`, else the run overhead key (S4-fnodes-07).
    atom: Optional[str] = None
    # agent_turn, summary, template, review, plan, judge, change, chat_plan, chat; the policy matches it exactly
    purpose: str = Field("agent_turn", pattern=PURPOSE_PATTERN)
    # The most this call may do in the owner's working folder (D127): "none" (no folder), "read" (look at files), "inspect" (also run the four git
    # reads, status, diff, log and show, and change nothing: Audit of a run whose builders edit, so it can check their claims with `git diff`, D135) or
    # "edit" (also change files). Set by the workspace capability; the router (`Router.folder_for`) turns it into a folder, capped by the owner's own
    # access choice.
    workspace: Literal["none", "read", "inspect", "edit"] = "none"
    # What the BUILDERS of this run may do in the owner's folder (the output's own policy), set on every agent's call of a run whose output changes
    # files, so each agent's folder text says what the TEAM may do and not only what its own tools do (D135): Identity's tools only read, and
    # it must not take that for a limit of the run. "none": nothing is said about the team. The router caps it by the owner's access choice.
    team_workspace: Literal["none", "read", "edit"] = "none"
    # Who the call is for when the run is a node of a multi-agent project (D283): the node's id (`nd_<12 hex>`) and role. Empty for every other call, which is every call
    # while SUTRA_NODES_V1 is off. They ride the tag so the usage row, the egress audit row and the router's allowance can name the node; they decide nothing here.
    node_id: str = Field("", pattern=r"^(nd_[0-9a-f]{12})?$")
    node_role: str = Field("", pattern=r"^(planner|worker|reviewer)?$")


class Allowance(BaseModel):
    """What the caller's envelope lets ONE request spend. Closed. The engine sends none in v1: `J2Run` keeps its own
    envelope (credits, model-call and retry counts) and the router applies only its own ceiling (S1-contracts-06)."""

    model_config = ConfigDict(extra="forbid")

    max_calls: Optional[int] = Field(None, ge=0)
    max_usd: Optional[float] = Field(None, ge=0, allow_inf_nan=False)
    deadline: Optional[float] = Field(None, allow_inf_nan=False)    # epoch seconds
    envelope_id: Optional[str] = None


class PortSpec(BaseModel):
    """What `make_port` receives (the host builds it from the task). Frozen and closed."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    mock: bool
    connector: Literal["auto", "claude", "codex", "stub"] = "auto"
    run_id: str
    dept_id: str
    task_id: Optional[str] = None
    data_dir: str
    # the app tools a node of a multi-agent project was granted (`sutra`, `github`; MAN-8, D298). Empty for every run there was before. The RouterPort puts them on the run's own agent-turn
    # calls only, never on a builder-tools call (`run_tools`), so a grant of GitHub reads reaches the agents the engine asks and nothing else.
    tools: tuple[str, ...] = ()
    # the paths of the owner's folder a step of a project may change (MAN-10): the router narrows an editing call's tools to them. Empty for every run that is not a node and for a node with no scope.
    scope: tuple[str, ...] = ()
    slots: bool = False                           # SUTRA_NODES_SLOTS: the router takes a machine-wide slot (a lock file) for each model program it starts (MAN-12)
    # what the frozen grant of a node says about its builder tools (D380): the tiers it holds and its commands level. The router takes a builder tools call of a node down to them. A node whose
    # rights are not given gets the narrowest list; a call with no node in its tag is never touched.
    node_tiers: tuple[int, ...] = ()
    node_commands: str = "none"
    project_id: str = ""                          # the project this node belongs to: its process reads what a call may still spend from the database before each builder call (D409, R-2)
    node: bool = False                            # this process is a node's (its task file has a node block), whatever tiers the block carries: its router narrows every builder call (D407, m-8)


class ToolGrant(BaseModel):
    """J2's tools request for one builder call (J2 `llm.ask(tools=...)`, its "general path"; D245): the call runs in `cwd`, a folder strictly
    inside the run folder `root`, with only `tools` and the permission rules `allow`, and stops past `usd`. `extra` are other folders the
    call may also use (J2 names them; none today). `sandbox` is the engine's choice (`llm.sandbox_on`): the CLI's own sandbox then keeps a
    command's writes in the folder and its reads out of the home folder. Only a connector that can run such a call takes it (the router
    plans no other: no fallback to a provider without tools)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    tools: tuple[str, ...] = Field(min_length=1)
    allow: tuple[str, ...] = Field(min_length=1)
    cwd: str = Field(min_length=1)
    root: str = Field(min_length=1)
    usd: float = Field(gt=0, allow_inf_nan=False)
    log_chars: int = Field(gt=0)
    extra: tuple[str, ...] = ()
    sandbox: bool = False
    # D604: `sandbox` is the engine's decision (on, and not native Windows); `sandbox_ready` is stricter, the sandbox is READY (`llm.grant_sandbox_flags`), because a sandbox that is on but broken or not set up
    # fails J2's own launches closed and says nothing about the program's own shell. Only a grant with both is trusted with a shell by the router.
    sandbox_ready: bool = False
    # D619: a fact the router sets, never a reading of the tools' names: every tool of this grant is one the Claude program runs in its own process under its permission rules (the router took the
    # grant down to the rights table, `connectors/node_tools.narrow`). A grant that says nothing about it is not confined: whatever else it holds is fenced by the sandbox or by nothing.
    confined: bool = False
    # D612: three more facts for a builder shell, all defaulted so every other grant is what it was. `private_paths`: places a shell must never read (the sign-in folders and the app's own data,
    # `llm.login_homes`), filled only when ready. `confined_shell`: set ONLY by `connectors/node_tools.narrow` when it offers `Bash` to a node's builder call; the connector keys the shell's settings on it, never on
    # the word `Bash` (an ordinary run's grant holds `Bash` too, and its settings do not change).
    private_paths: tuple[str, ...] = ()
    confined_shell: bool = False
    shell_token: str = ""      # D612 (round 6): set by the router for a call it gave a shell: a random token that the connector puts in the program's environment (`shell_sweep.TOKEN_ENV`), which a process the shell leaves running keeps, so `shell_sweep.reap` finds it by it even after it changed its folder
    shell_verdict: str = ""      # D612: set by the router when the gate was asked for a call: `offered` or the reason the shell was not (`shell_gate.REASONS`); the call's tool record carries it
    max_bytes: int = 0      # D612: the step's own byte limit for its folder (J2_AGENT_MAX_BYTES; 0 = not known): read by nothing today; the sweep does not remove a file for its size, the engine measures the folder after the call (a folder over the limit is a `limits` fault)


class SessionKeep(BaseModel):
    """A one-shot call that keeps its Claude session (D565, `keep_sessions`): a function agent's turn, the planner or the judge, with the switch on. The CLI runs in `cwd`, a folder
    strictly inside the run folder `root`, with `--session-id <uuid>` and not `--no-session-persistence`, so it writes the session file under the folder it is keyed by (the real
    path of `cwd`) and the transcript route can read it back (`tools.cwd` of the call's row, relative to `root`). It carries no tools and no sandbox: a call that is given the
    owner's folder keeps nothing (that folder, not this one, would be its working folder), and neither does a call that no connector can keep (Codex)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    cwd: str = Field(min_length=1)
    root: str = Field(min_length=1)


class CompletionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", arbitrary_types_allowed=True)

    system: str
    user: str
    max_tokens: int = Field(1500, ge=1)
    effort: Literal["low", "medium", "high", "xhigh", "max"] = "high"
    json_mode: bool = False
    images: list[str] = []                        # PNG paths that exist (llm.ask drops the others)
    json_schema: Optional[dict] = None            # draft-07, advisory: connectors enforce when they can; the engine validates
    timeout_s: Optional[float] = Field(None, gt=0, allow_inf_nan=False)
    tag: CallTag = CallTag()
    allowance: Optional[Allowance] = None         # the engine sends None (S1-contracts-02, S1-contracts-06)
    scripted: Optional[Callable[[], str]] = Field(None, exclude=True)   # J2's `mock`; only the stub path calls it
    run_tools: Optional[ToolGrant] = None         # J2's builder tools for this call (D245); None for every other call
    keep: Optional[SessionKeep] = None            # the call keeps its Claude session (D565); None for every call there was before, and for every call while `keep_sessions` is off
    budget: Any = Field(None, exclude=True)       # a `run_budget.CallGate` every process of this call passes (D467); None: no dollar limit
    # the plan's pick for this call (a provider and a model of it; `effort` above is its effort): the router uses it only when the owner made no pick for the agent, the run or the team
    provider: Optional[str] = None
    model: Optional[str] = Field(None, max_length=100)


class CompletionResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    model: Optional[str] = None
    provider: Optional[str] = None                # claude | codex | stub
    input_tokens: Optional[int] = None            # input_total: cache reads and writes counted, as J2's llm._cli_meta did
    output_tokens: Optional[int] = None
    usd: Optional[float] = None
    duration_ms: Optional[int] = None
    session_id: Optional[str] = None
    structured: Optional[dict] = None             # {"provider", "subtype", "present"} when json_schema was sent
    note: Optional[str] = None                    # e.g. "claude out of quota, answered by codex"
    detail: Optional[dict] = None                 # = UsageIn.detail; copied into calls.jsonl, never read by J2 code
    # a call with `run_tools`: J2's LAST_META record of it (D245): "tool_calls" [{n, name, input (cut to log_chars), ok}], "denied" (how
    # many calls the rules refused) and "stop" (done, budget, timeout or the CLI's own subtype); a call that kept its session (`keep`, D565)
    # has `{"session": <the id the CLI reported>}` only; None for every other call
    tool_record: Optional[dict] = None


class PortInfo(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: Optional[str]
    model: Optional[str]
    mock: bool


class PreflightResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ok: bool
    message: str
    providers: list[dict]                         # name, installed, signed_in, detail


@runtime_checkable
class ModelPort(Protocol):
    def describe(self) -> PortInfo: ...

    def preflight(self) -> PreflightResult: ...

    def complete(self, req: CompletionRequest, on_progress: Optional[Callable[[dict], None]] = None) -> CompletionResult: ...

    def close(self) -> None: ...                  # kills child CLIs


@runtime_checkable
class UsageRecorder(Protocol):
    """What a port hands each usage row to: `connectors.usage.UsageSink` and `events.EventUsageSink` both fit. The row is
    a `UsageIn` or a plain mapping with the same keys; `record` returns a local counter."""

    def record(self, row: Any) -> int: ...


class ModelError(RuntimeError):
    """Every failure of a model call. A RuntimeError, so J2's `except RuntimeError` and its crash path keep working (D19)."""

    code = "model_error"
    retryable = False


class NoModelAvailable(ModelError):
    code = "no_model"


class CliMissing(ModelError):
    code = "cli_missing"


class NotSignedIn(ModelError):
    code = "not_signed_in"


class QuotaExhausted(ModelError):
    code = "quota"


class ModelTimeout(ModelError):
    code = "timeout"
    retryable = True


class StructuredOutputFailed(ModelError):
    code = "structured"
