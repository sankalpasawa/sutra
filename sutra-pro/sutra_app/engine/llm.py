"""J2's `llm` module, kept at its call syntax and rebuilt on a `ModelPort` (engine design 4.2, D17).

J2 called a model provider here. This shim sends every call through one seam instead: `ask(...)` builds a
`CompletionRequest` with a `CallTag` and hands it to the configured `ModelPort` (the connector layer's router, or
`ScriptedPort`, J2's mock mode). The five J2 call sites keep their syntax (they only gain a `tagged(...)` block); the
host calls `configure(...)` BEFORE the vendored `j2` module is imported because J2 reads `MOCK` at import.

    ask            J2's signature (`timeout` included) plus a keyword `tag`; the reply text, stripped (unstripped in mock mode, as J2)
    CallTimeout    what `ask` raises when the port reports a timeout (J2's `except llm.CallTimeout`, D170)
    can_read_files False: the agents' file tools are bound to the owner's working folder, never to a run folder (D170)
    tools_on, can_use_tools, TOOLS   builder tools (D245, superseding D240): on for a live run when the provider that would take a builder
                                     call can run one (the Claude CLI), unless J2_AGENT_TOOLS=0; else J2 takes its section path. Offline,
                                     J2_AGENT_TOOLS=1 turns J2's general path on with scripted replies, as in J2
    keep_sessions_on, kept_session   one-shot calls that keep their Claude session (D565): the engine setting `keep_sessions` (default off) turns it on for the five function agents'
                                     turns, the planner and the judge, in a folder of the run (`configure(run_dir=...)`); `ask` then sets LAST_META `session` and `session_cwd`
    sandbox_on, sandbox_status       the sandbox (D245, D462, D571): J2_SANDBOX decides when it is set; unset, a live engine has it on for macOS, Linux and
                                     Windows (the bundled srt; a broken bundle, or on Windows a sandbox that is not set up yet, keeps it on and every launch
                                     fails closed); offline it is J2's (J2_SANDBOX=1)
    sandbox_state                    the same decision as a SandboxState: ready, needs_setup, broken or off, in plain words (D571; what Settings shows)
    grant_sandbox_flags              (on, ready) of a builder ToolGrant from one SandboxState: `ready` is stricter than `on` (D604)
    sandbox_cmd, bundled_srt         which srt J2 launches (D462): the bundled, patched srt, or J2_SANDBOX_CMD with a warning; never ""
    sandbox_launch                   the argv and environment of one sandboxed program, the same call on every OS (D571: Windows goes through winsandbox)
    real_run_refusal                 why a real run does not start on Windows without a ready sandbox ("" everywhere else, D571)
    sandbox_bypass, bypass_possible  the owner's switch "run without the sandbox" (D574): in force only on Windows, only while the sandbox is on and not ready; the launcher then
                                     gives the engine J2_SANDBOX=0, the engine's own bypass
    inside                           J2's helper: a path strictly inside a folder
    run_env, RUN_PASS_NAMES          the allowlisted environment of a script the engine runs, plus what its plan states (D446)
    is_loader_name, RUN_LOADER_NAMES a fixed safety guardrail of loader and proxy names, not a secret detector (D446, D449)
    login_homes                      where the CLI sign-ins and the app's data live: never a plan's secret file (D446)
    LAST_META      cleared before each call, then filled from the result (model, provider, tokens, usd, duration_ms,
                   structured); a mock call leaves it empty, as J2's did. One record for each thread (D604, `CallMeta`)
    MOCK, PROVIDER, MODEL    what J2 reads; fixed by `configure`. In mock mode PROVIDER and MODEL are None, as in J2
    configure      choose the port, mock mode and the base tag (run, department, task)
    tagged         `with tagged(function="audit", step=7): ask(...)`: nested blocks merge over each other and the base tag
    bind_atom      the atom id a call is charged to when its own tag names none (S4-fnodes-07)
    ScriptedPort   J2's mock mode as a ModelPort, with the same usage row as the stub connector
    extract_json, close_json   the library's: ONE copy (S2-models-12). extract_html, partial_html: verbatim from J2

There is no silent offline mode (D36): with no port and mock mode off, `ask` raises `NoModelAvailable`. J2's own providers
(the Anthropic API, Gemini, the `claude -p` runner) are gone; the router chooses models. The engine never retries a failed
call; the envelope belongs to `J2Run` (S1-contracts-06). In dollar mode every process of every call passes the run's `RunBudget`
(SUT-20, D467): `set_budget`, run_budget.py.
"""
import itertools
import json
import logging
import math
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterator, Mapping
import contextlib
from contextlib import contextmanager
from dataclasses import dataclass
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Optional

import sutra_app.engine.winsandbox as winsandbox
from sutra_app.connectors.env import WINDOWS_PASS_NAMES
from sutra_app.library.replies import close_json, extract_json     # re-exported: one copy, tested in test_lib_replies.py
from sutra_app.library.types import clip

from .port import (
    Allowance, CallTag, CompletionRequest, CompletionResult, ModelError, ModelPort, NoModelAvailable, PortInfo, PreflightResult,
    SessionKeep, ToolGrant, UsageRecorder,
)
from .run_budget import BudgetReached, CallGate, RunBudget

__all__ = [
    "ask", "call_models", "audit_limit", "CallTimeout", "can_read_files", "tools_on", "can_use_tools", "keep_sessions_on", "kept_session", "sandbox_on", "sandbox_status", "sandbox_state", "SandboxState", "grant_sandbox_flags", "sandbox_cmd", "bundled_srt",
    "sandbox_launch", "take_back", "sandbox_setup_command", "launch_failure", "real_run_refusal", "REAL_RUN_REFUSAL_MARK", "BYPASS_STATES", "bypass_possible", "sandbox_bypass", "COULD_NOT_START_EXIT", "inside", "TOOLS", "configure", "tagged", "current_tag", "bind_atom", "bound_atom", "env_mock", "step_label", "ScriptedPort",
    "EmptyReply", "extract_json", "close_json", "extract_html", "partial_html", "LAST_META", "MOCK", "PROVIDER", "MODEL",
    "MOCK_ENV", "TAG_HOOKS", "PROGRESS_HOOKS", "NodeMeter", "NodeCapReached", "meter_hold", "CAP_WORDS", "CAP_STOP", "cap_outcome", "cap_reached", "BudgetReached", "RunBudget", "set_budget",
    "RUN_PASS_NAMES", "RUN_LOADER_NAMES", "run_env", "is_loader_name", "login_homes",
]

MOCK_ENV = ("SUTRA_MOCK", "SUTRA_OFFLINE", "STUDIO_MOCK")     # any of them set to "1" means mock mode (D36)


def env_mock(environ: Optional[Mapping[str, str]] = None) -> bool:
    """True when SUTRA_MOCK, SUTRA_OFFLINE or STUDIO_MOCK is exactly "1" (J2 compared STUDIO_MOCK the same way)."""
    env = os.environ if environ is None else environ
    return any(env.get(name) == "1" for name in MOCK_ENV)


# Capability hooks (engine/capabilities, D126), filled by `capabilities.install` once per process and read on EVERY call of every
# output, so a capability reaches every agent with no change to a caller. A tag hook is `hook(tag) -> dict` (fields to add to the tag:
# only fields that are still empty on it are taken); a progress hook is `hook(tag, event) -> None`. A hook that raises is skipped with one
# stderr line: a capability can add to a call, never stop it.
TAG_HOOKS: list = []
PROGRESS_HOOKS: list = []

class CallMeta(dict):
    """`LAST_META`: the record of the model call the CALLING THREAD made last (D604). It was one dict for the whole process ("one model call at a time per process"), but a
    host runs several J2 runs in one process, each on its own thread (a follow-up beside a scheduled run), and one call's `clear()` or `update()` could land in the middle of
    another's: a row of `calls.jsonl` then named a grant that was not the call's own. J2 asks and then reads in the same thread, so the record is kept per thread.

    It stays a `dict` (the engine's tests pin that: J2 treats it as one) whose every operation works on the calling thread's own dict; the dict's own storage is never used.
    Read it the way J2 does (`[]`, `get`, `dict(LAST_META)`, `{**LAST_META}`, `==`, `update`, `clear`, `|`, `|=`). A copy of it (`copy.copy`, `copy.deepcopy`, `pickle`, `.copy()`, `|`) is a plain
    `dict`: a snapshot of the calling thread's record, never a second handle on the thread-local. `json.dumps(LAST_META)` is the one thing that cannot be made right (the encoder reads the
    unused storage of a dict and writes `{}`), so dump `dict(LAST_META)`."""

    __slots__ = ("_local",)

    def __init__(self) -> None:
        super().__init__()
        self._local = threading.local()

    def _mine(self) -> dict:
        data = getattr(self._local, "data", None)
        if data is None:
            data = self._local.data = {}
        return data

    def __getitem__(self, key):
        return self._mine()[key]

    def __setitem__(self, key, value) -> None:
        self._mine()[key] = value

    def __delitem__(self, key) -> None:
        del self._mine()[key]

    def __iter__(self):
        return iter(list(self._mine()))

    def __len__(self) -> int:
        return len(self._mine())

    def __contains__(self, key) -> bool:
        return key in self._mine()

    def __eq__(self, other) -> bool:
        return self._mine() == (other._mine() if isinstance(other, CallMeta) else other)

    def __ne__(self, other) -> bool:
        return not self == other

    __hash__ = None  # type: ignore[assignment]

    def __repr__(self) -> str:
        return f"CallMeta({self._mine()!r})"

    def get(self, key, default=None):
        return self._mine().get(key, default)

    def keys(self):
        return list(self._mine().keys())

    def values(self):
        return list(self._mine().values())

    def items(self):
        return list(self._mine().items())

    def update(self, *args, **kwargs) -> None:
        self._mine().update(*args, **kwargs)

    def clear(self) -> None:
        self._mine().clear()

    def pop(self, *args):
        return self._mine().pop(*args)

    def popitem(self):
        return self._mine().popitem()

    def setdefault(self, key, default=None):
        return self._mine().setdefault(key, default)

    def copy(self) -> dict:
        return dict(self._mine())

    def __or__(self, other):
        return self._mine().__or__(other)      # `dict.__or__` would copy the unused storage of the dict; `other | LAST_META` needs nothing, it reads this through `keys` and `[]`

    def __ior__(self, other):
        self._mine().update(other)
        return self

    def __reduce__(self):
        return (dict, (dict(self._mine()),))      # copy, deepcopy and pickle give a snapshot of this thread's record (a thread-local can be neither copied nor pickled)


LAST_META = CallMeta()                  # per thread (D604): see `CallMeta`
MOCK: bool = env_mock()
PROVIDER: Optional[str] = None
MODEL: Optional[str] = None
_PORT: Optional[ModelPort] = None
_METER: "Optional[NodeMeter]" = None
_BUDGET: Optional[RunBudget] = None      # the run's dollar limit (SUT-20, D467); None: dollar mode is off
_DEFAULT_PORT: Optional["ScriptedPort"] = None     # mock mode with no port configured: made on first use
_BASE_TAG: CallTag = CallTag()
_RUN_DIR: Optional[str] = None           # the run's folder (D565): where a call that keeps its session runs, in a folder of its own below it; None: no call keeps one
_BOUND_ATOM: Optional[str] = None
_TAG: ContextVar[Optional[CallTag]] = ContextVar("sutra_engine_call_tag", default=None)


class CallTimeout(RuntimeError):
    """J2's own name for a model call stopped at its time limit (`J2Run.call` retries it once). Raised by `ask` for a
    `ModelError` with code `timeout`; the original is `__cause__`. D170."""

    code = "timeout"          # what the P8 run_error hook reports when a timed-out call ends the run


def can_read_files() -> bool:
    """J2 asks whether the agent can read files at a path; here it never can: the agents' file tools are bound to the owner's
    working folder, never to a run folder, so J2's "read the rest at <path>" hint would point at nothing (D170)."""
    return False


# Builder tools (D245, superseding D240). J2 gives a builder Claude's built-in tools in a folder of the run (`ask(tools=...)`, its "general path")
# when `llm.tools_on()`. Live, the call goes through the router as a `CompletionRequest.run_tools` grant, and only a connector that can run one
# takes it (the Claude CLI): the router plans no other, so a tools call never falls back to Codex. When no such connector is usable (the Claude
# CLI missing or signed out, a Codex-only router) tools are off and J2 builds through its section path, as with J2_AGENT_TOOLS=0. Offline the
# switch is J2's own (J2_AGENT_TOOLS=1, mock only). `TOOLS` maps a provider name to whether it can run a tools call.
TOOLS: dict = {"claude": True, "codex": False, "stub": False}
TOOL_KEYS = ("tools", "allow", "cwd", "root", "usd", "log_chars")      # J2's tools request: every key given (J2 llm.TOOL_KEYS)


def tools_provider() -> Optional[str]:
    """The provider a builder tools call would go to now, or None: mock mode, no port, or a port that can run none (from the router's cached
    status: no model call)."""
    if MOCK or _PORT is None:
        return None
    probe = getattr(_PORT, "tools_provider", None)
    try:
        return probe() if callable(probe) else None
    except Exception:                    # a probe that fails is "no tools": J2 takes its section path
        return None


def tools_on() -> bool:
    """J2 asks whether builders get tools. Live: unless J2_AGENT_TOOLS=0, when a connector can run the call (`can_use_tools`). Offline (mock) only
    when J2_AGENT_TOOLS=1, as in J2: the scripted replies stand for the builders' writes, so J2's own flow test can walk the general path."""
    if MOCK:
        return os.getenv("J2_AGENT_TOOLS") == "1"
    return os.getenv("J2_AGENT_TOOLS") != "0" and can_use_tools()


def can_use_tools() -> bool:
    """J2 asks whether the current provider can run a call with tools in a folder: live, when the router has a connector that can (D245)."""
    return bool(TOOLS.get(tools_provider() or "", False))


SANDBOX_PLATFORMS = ("darwin", "linux", "win32")      # where the sandbox runtime works (D571: srt 0.0.83 ships srt-win.exe; Windows needs a one-time setup)
launch_failure = winsandbox.launch_failure      # j2.py asks it of every sandboxed run: "" or why the sandbox could not start (D571)
COULD_NOT_START_EXIT = winsandbox.COULD_NOT_START_EXIT      # what the stand-in and the wrapper exit with when the sandbox could not start (never a test failure)


log = logging.getLogger("sutra_app.engine.llm")
TAKE_BACK_SECONDS = 120.0      # D767: the launch that hands back what a stopped program left
SRT_DIR = Path(__file__).resolve().parents[1] / "vendor" / "srt"     # the bundled, patched srt (D462): scripts/vendor_srt.py writes it
SRT_PACKAGE = "node_modules/@anthropic-ai/sandbox-runtime"
SRT_NODE_MIN = (22, 12, 0)                                            # srt 0.0.83's engines.node
RESTORE = "Restore it: reinstall Sutra Pro, or in a checkout run scripts/py scripts/vendor_srt.py"
SETUP_HINT = "Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data"      # D574: the owner's switch, not an environment variable
CHECK_HINT = "Open Settings > Engine and press Check again, or turn on Run without the sandbox there for a PC that uses made-up data"
REAL_RUN_REFUSAL_MARK = "this PC has no sandbox ready"      # the web card finds a refused real run by these words (webui/src/api/sandbox.ts; a test compares them)


_NODE_VERSIONS: dict[str, tuple[int, int, int]] = {}      # successful probes only: a failed one is tried again (review R1-4)


def _node_version(node: str) -> Optional[tuple[int, int, int]]:
    """The version `node` reports (Electron's executable answers as node with ELECTRON_RUN_AS_NODE=1); None on any failure."""
    if node in _NODE_VERSIONS:
        return _NODE_VERSIONS[node]
    try:
        done = subprocess.run([node, "-p", "process.versions.node"], capture_output=True, text=True, timeout=10,
                              env={"PATH": os.environ.get("PATH", ""), "ELECTRON_RUN_AS_NODE": "1",
                                   **{n: os.environ[n] for n in ("SYSTEMROOT", "WINDIR") if n in os.environ}})      # Windows' node does not start without them
    except (OSError, subprocess.SubprocessError):
        return None
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", done.stdout.strip()) if done.returncode == 0 else None
    if not m:
        return None
    _NODE_VERSIONS[node] = tuple(int(x) for x in m.groups())
    return _NODE_VERSIONS[node]


def bundled_srt(environ: Optional[Mapping[str, str]] = None) -> tuple[list[str], Optional[str], str]:
    """(argv prefix, problem or None, description) of the bundled srt (D462). Node: SUTRA_ELECTRON_NODE (the desktop app's own executable,
    run as node), else `node` on PATH; it must be >= 22.12. On Windows there is no `env` program: the argv is `[node, srt.mjs]` and the caller sets
    ELECTRON_RUN_AS_NODE=1 in the environment (`node_env`, D571)."""
    env = os.environ if environ is None else environ
    launcher = SRT_DIR / "srt.mjs"
    electron = env.get("SUTRA_ELECTRON_NODE") or ""
    node = electron or shutil.which("node") or "node"
    argv = (["env", "ELECTRON_RUN_AS_NODE=1", node, str(launcher)] if electron and not winsandbox.is_windows() else [node, str(launcher)])
    try:
        version = json.loads((SRT_DIR / SRT_PACKAGE / "package.json").read_text(encoding="utf-8"))["version"]
        ok = launcher.is_file() and (SRT_DIR / SRT_PACKAGE / "dist" / "cli.js").is_file()
    except (OSError, ValueError, KeyError, TypeError):
        ok = False
    if not ok:
        return argv, f"the bundled sandbox runtime is missing at {SRT_DIR}", ""
    if not electron and not shutil.which("node"):
        return argv, f"the bundled sandbox runtime at {SRT_DIR} needs node >= 22.12 (no node on PATH)", ""
    found = _node_version(node)
    if found is None or found < SRT_NODE_MIN:
        seen = ".".join(map(str, found)) if found else "no version"
        return argv, f"the bundled sandbox runtime at {SRT_DIR} needs node >= 22.12 (found {seen} at {node})", ""
    return argv, None, f"bundled srt {version} at {SRT_DIR}, node {'.'.join(map(str, found))}"


def refusal_cmd(problem: str, hint: str = RESTORE) -> list[str]:
    """A command that stands in for srt when the sandbox can't start (fail closed, D462): it says why on stderr and exits COULD_NOT_START_EXIT, a
    status of its own that no test runner gives, so a caller can tell "the sandbox could not start" from "the test failed" (D571; the ticket
    untested-not-failing/ticket-sandbox-cannot-start). srt's own `-s conf -c cmd` arguments land in sys.argv[2:] and are ignored, so the
    plan's command never runs, sandboxed or not."""
    code = "import sys; print(sys.argv[1], file=sys.stderr); sys.exit(%d)" % COULD_NOT_START_EXIT
    return [sys.executable, "-c", code, f"the sandbox runtime cannot start: {problem}. {hint}"]


@dataclass(frozen=True)
class SandboxState:
    """The sandbox decision in full (D571). `state`: "ready", "needs_setup" (Windows: srt-win is there, the sandbox user is not), "broken" or "off"
    (J2_SANDBOX=0, or offline); `on` is what J2 acts on (needs_setup and broken are ON: every launch fails closed); `why` is the technical
    reason (the second member of `sandbox_status`); `reason` is one plain sentence for the owner; `setup_possible` says the one-time setup could
    work here; `hint` is the way out in plain words ("" when there is none to give)."""
    state: str
    on: bool
    why: str
    reason: str
    setup_possible: bool = False
    hint: str = ""


def _windows_state(environ: Optional[Mapping[str, str]] = None) -> tuple[winsandbox.Probe, str]:
    """(the probe, the bundle's description) on Windows: the bundle and node first (`bundled_srt`), then `srt-win.exe user status`."""
    _, problem, description = bundled_srt(environ)
    if problem:
        return winsandbox.Probe(winsandbox.BROKEN, problem), ""
    return winsandbox.probe(winsandbox.srt_win_exe(SRT_DIR, SRT_PACKAGE)), description


def _windows_problem() -> tuple[str, str]:
    """("", "") when the bundled srt can be launched on Windows now; else (why not, what to do) for the stand-in command."""
    probe, _ = _windows_state()
    if probe.state == winsandbox.READY:
        return "", ""
    if probe.state == winsandbox.NEEDS_SETUP and probe.setup_possible:
        return "the sandbox needs one-time setup on this PC", SETUP_HINT
    if probe.state == winsandbox.NEEDS_SETUP:
        return f"this PC does not allow the sandbox: {probe.reason}", CHECK_HINT
    return probe.reason, CHECK_HINT


def node_env(environ: Optional[Mapping[str, str]] = None) -> dict[str, str]:
    """The environment the bundled srt's node runs with on Windows: the allowlisted base plus ELECTRON_RUN_AS_NODE=1 when the node is the app's
    own executable (there is no `env` program there to set it, D571)."""
    env = os.environ if environ is None else environ
    return run_env(({"ELECTRON_RUN_AS_NODE": "1"} if env.get("SUTRA_ELECTRON_NODE") else None), env)


ANY_HOST = "--sutra-any-host"      # D768: srt.mjs reads it: a site no rule names is allowed (srt's own question for such a site, answered yes)


READ_SIGN_IN = "--sutra-read-sign-in"      # D854: srt.mjs reads it and the file after it: a sign-in srt's profile grant leaves out, readable in this launch alone


def sandbox_cmd(*, any_host: bool = False, sign_in: str = "") -> str:
    """The sandbox command J2 launches (D462): J2_SANDBOX_CMD when set (logged as a WARNING every time: the bundled srt is not used), else
    the bundled srt, else `refusal_cmd`. Never "": an empty command would make the install step run unsandboxed (runenv.install). On Windows the
    bundled srt is used only when `srt-win.exe user status` says the sandbox is set up (D571); else the stand-in says what to do.
    `sign_in` (D854): the one sign-in file this launch may read although srt's grant on the Windows profile leaves it out."""
    override = (os.getenv("J2_SANDBOX_CMD") or "").strip()
    if override:
        try:
            program = shlex.split(override)[0]
        except (ValueError, IndexError):
            program = override
        log.warning("J2_SANDBOX_CMD is set, so the sandbox runs %s, not the bundled srt (D462)", shutil.which(program) or program)
        return override
    argv, problem, _ = bundled_srt()
    if problem:
        return shlex.join(refusal_cmd(problem))
    if winsandbox.is_windows() and (why := _windows_problem())[0]:
        return shlex.join(refusal_cmd(*why))
    return shlex.join([*argv, *([ANY_HOST] if any_host else []), *([READ_SIGN_IN, sign_in] if sign_in else [])])


def sandbox_launch(cmd: str, conf: str, run: list[str], extra: Optional[Mapping[str, str]] = None, *, cwd: str, scratch: str) -> winsandbox.Launch:
    """The launch of `run` (a program and its arguments) in the sandbox command `cmd` (`sandbox_cmd()`), settings file `conf`: argv, the environment
    to give `subprocess.run`, files to delete afterwards, and `refused` (a plain sentence) when it must not start. `extra` is the plan's settings and
    secret-file paths (D446), `cwd` where the program starts, `scratch` where a sidecar may be made. POSIX: as J2 always did, `env NAME=value` names
    inside the `-c` string (the names reach the script, never srt) and `shlex.join` for it. Windows (D571): srt gives the program no environment and
    cmd.exe reads the `-c` string, so argv and environment travel in a sidecar the wrapper reads (winwrap.py), and the string holds only quoted paths."""
    if not winsandbox.is_windows():
        wrap = bool(extra)
        inner = ["env", *(f"{k}={v}" for k, v in extra.items()), *run] if wrap else list(run)
        return winsandbox.Launch(shlex.split(cmd) + ["-s", conf, "-c", shlex.join(inner)], run_env(None if wrap else extra))
    override = (os.getenv("J2_SANDBOX_CMD") or "").strip()
    prefix = shlex.split(cmd)
    if not override and _windows_problem()[0]:
        return winsandbox.Launch([*prefix, "-s", conf, "-c", "refused"], node_env())      # `cmd` is already the stand-in: it prints why and exits COULD_NOT_START_EXIT
    guarded = False if override else winsandbox.profile_guarded(winsandbox.srt_win_exe(SRT_DIR, SRT_PACKAGE))      # D681: srt's own profile grant holds
    return winsandbox.windows_launch(prefix, conf, run, extra, cwd=cwd, scratch=scratch, base_env=run_env() if override else node_env(),
                                     home_guarded=guarded)


def take_back(folders: list[str], scratch: str) -> None:
    """D767: the host's own turn to hand back, for a program stopped at its time limit (P259): one more launch in the Windows sandbox, of a program that does nothing, whose wrapper
    then gives what lies in `folders` the rights of its parent (winwrap.hand_back). Nothing elsewhere, and never raises: it is a clean-up, the run's result stands."""
    here = [f for f in folders if f and os.path.isdir(f)]
    if not winsandbox.is_windows() or not here:
        return
    conf, launch = "", None
    try:
        fd, conf = tempfile.mkstemp(prefix=".take-back-", suffix=".json", dir=scratch)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"network": {"allowedDomains": [], "deniedDomains": []},
                       "filesystem": {"denyRead": ["~"], "allowRead": here, "allowWrite": here, "denyWrite": []}}, f)
        launch = sandbox_launch(sandbox_cmd(), conf, [sys.executable, "-I", "-c", ""], None, cwd=here[0], scratch=scratch)
        if not launch.refused:
            done = subprocess.run(launch.argv, cwd=here[0], env=launch.env, capture_output=True, timeout=TAKE_BACK_SECONDS)
            if done.returncode:
                log.warning("what a stopped program left in the sandbox could not be handed back (exit %s)", done.returncode)
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        log.warning("what a stopped program left in the sandbox could not be handed back: %s", type(exc).__name__)
    finally:
        for x in [conf, *(launch.cleanup if launch else [])]:
            with contextlib.suppress(OSError):
                if x:
                    os.unlink(x)


def sandbox_setup_command(environ: Optional[Mapping[str, str]] = None) -> tuple[list[str], dict[str, str]] | str:
    """(argv, environment) of the one-time `windows-install` of the bundled srt, or the plain sentence of why it cannot be started (D571). The app never
    starts it by itself: the owner's click does (api/sandbox.py)."""
    argv, problem, _ = bundled_srt(environ)
    if problem:
        return problem
    return [*argv, "windows-install", "--allow-loopback", "--force"], node_env(environ)      # D680: loopback open, as P160's test rerun asks; --force replaces a setup made with it closed


def sandbox_state(mock: Optional[bool] = None, environ: Optional[Mapping[str, str]] = None) -> SandboxState:
    """The sandbox decision (D245, D462, D571) with its state in plain words. J2_SANDBOX set: exactly that (on Windows "1" still needs a ready
    sandbox: not ready is ON and every launch fails closed). Offline (mock): J2's default, off. Live and unset: on, on macOS, Linux and Windows.
    J2_SANDBOX_CMD set: its program found on PATH (else off, on Windows broken and on); unset: the bundled srt, and a broken bundle keeps the sandbox on
    with the problem as the reason (each launch then fails closed, `sandbox_cmd`). On Windows the bundled srt is also asked whether its sandbox user is
    set up (`winsandbox.probe`). `environ` (default the process's) is where J2_SANDBOX is read."""
    value = (os.environ if environ is None else environ).get("J2_SANDBOX")
    windows = winsandbox.is_windows()
    override = (os.getenv("J2_SANDBOX_CMD") or "").strip()

    def plain(state: str, on: bool, why: str) -> SandboxState:
        if windows:
            words = winsandbox.WORDS["off"] if value == "0" else "The sandbox is off in offline mode." if state == "off" else f"The sandbox is {state}: {why}."
            return SandboxState(state, on, why, words)
        return SandboxState(state, on, why, f"The sandbox is {'on' if on else 'off'}: {why}.")

    if value not in (None, "") and (value != "1" or not windows or override):
        if value != "1":
            return plain("off", False, f"J2_SANDBOX={value}")
        return plain("ready", True, f"J2_SANDBOX={value}")
    if value in (None, "") and (MOCK if mock is None else mock):
        return plain("off", False, "offline: J2's default (J2_SANDBOX=1 turns it on)")
    if not sys.platform.startswith(SANDBOX_PLATFORMS):
        return plain("off", False, f"not on {sys.platform}")
    if override:
        try:
            program = shlex.split(override)[0]
        except (ValueError, IndexError):
            return plain("broken" if windows else "off", windows, "J2_SANDBOX_CMD can't be read")
        found = shutil.which(program)
        if found is None:
            return plain("broken" if windows else "off", windows, f"J2_SANDBOX_CMD overrides the bundled srt, but {program} is not found")
        return plain("ready", True, f"J2_SANDBOX_CMD overrides the bundled srt: {program} at {found}")
    if windows:
        probe, description = _windows_state(environ)
        if probe.state == winsandbox.READY:
            return SandboxState("ready", True, f"{description}; {probe.reason}", winsandbox.WORDS["ready"])
        if probe.state == winsandbox.NEEDS_SETUP and probe.setup_possible:
            return SandboxState("needs_setup", True, probe.reason, winsandbox.WORDS["needs_setup"], True, SETUP_HINT)
        if probe.state == winsandbox.NEEDS_SETUP:
            return SandboxState("needs_setup", True, probe.reason,
                                f"{winsandbox.WORDS['needs_setup']} {winsandbox.WORDS['not_allowed'].format(why=probe.reason)}", False, CHECK_HINT)
        return SandboxState("broken", True, probe.reason, f"The sandbox is broken: {probe.reason}.", False, CHECK_HINT)
    _, problem, description = bundled_srt(environ)
    if problem:
        return SandboxState("broken", True, problem, f"The sandbox is on, but it cannot start: {problem}.")
    return SandboxState("ready", True, description, f"The sandbox is on: {description}.")


def sandbox_status(mock: Optional[bool] = None, environ: Optional[Mapping[str, str]] = None) -> tuple[bool, str]:
    """(on, why) of `sandbox_state`: J2's sandbox for builders' commands, the test rerun and a real run (D245, D462, D571)."""
    state = sandbox_state(mock, environ)
    return state.on, state.why


def sandbox_on() -> bool:
    """J2's switch: builders' commands, the test rerun and a real run go through a sandbox (`sandbox_status`)."""
    return sandbox_status()[0]


BYPASS_STATES = (winsandbox.NEEDS_SETUP, winsandbox.BROKEN)      # the states with a switch: the sandbox is ON and not ready. Ready is always used; off is already off


def bypass_possible(state: str, *, windows: Optional[bool] = None) -> bool:
    """Can the owner's switch "run without the sandbox" exist now (D574)? Windows only, and only while the sandbox is on and not ready (`needs_setup`, `broken`):
    a ready sandbox is always used, and an off one (J2_SANDBOX=0, `sandbox: false` in engine.json, offline) has nothing to switch. macOS and Linux never."""
    return (winsandbox.is_windows() if windows is None else windows) and state in BYPASS_STATES


def sandbox_bypass(setting: bool, state: str, *, windows: Optional[bool] = None) -> bool:
    """The effective bypass (D574): the owner's stored switch AND Windows AND the sandbox not ready (and on). This is the one rule; the launcher gives the engine J2_SANDBOX=0
    exactly when it is true, and the run says so in its own feed."""
    return bool(setting) and bypass_possible(state, windows=windows)


def real_run_refusal(mock: Optional[bool] = None, environ: Optional[Mapping[str, str]] = None) -> str:
    """Why a planned real run does not start, or "" (D571, reverses D452's assumption A-1 for Windows only): on Windows, live, J2_SANDBOX not 0 on
    purpose and the sandbox not ready, the run is refused in plain words that name the way out. macOS and Linux behave exactly as before."""
    if not winsandbox.is_windows():
        return ""
    state = sandbox_state(mock, environ)
    if state.state in ("ready", "off"):
        return ""
    cause = ("it needs one-time setup" if state.setup_possible else f"this PC does not allow it: {state.why}" if state.state == "needs_setup"
             else f"it is broken: {state.why}")
    return f"{REAL_RUN_REFUSAL_MARK} ({cause}), so the real run was not started. {state.hint}"


# D565: which one-shot calls keep their Claude session when the engine setting `keep_sessions` is on. A builder's tools call always does (D549, its own grant); these are the others
# the owner asked for: a function agent's turn, and the planner and the judge (`Session.ask` names their `role`). Every other one-shot (the summary, the reviewer, the template and
# change calls, a builder's call on J2's section path) stays one-shot, as D549 left it.
KEEP_ENV = "SUTRA_KEEP_SESSIONS"          # the engine setting `keep_sessions` as the host exports it (`EngineSettings.to_env`); "1" is on
KEEP_FUNCTIONS = ("identity", "adaptation", "priority", "coordination", "audit")
KEEP_ROLES = ("planner", "judge")
KEEP_PURPOSES = ("agent_turn", "plan", "judge")
KEEP_FOLDER = "agent-sessions"            # below the run folder: one folder for each of them, the cwd its calls run in, so the CLI keys their session files by it


def keep_sessions_on() -> bool:
    """The engine setting `keep_sessions` (D565), off unless it is exactly "1"; never offline (a scripted call has no session). The host exports the setting once, when the run starts."""
    return not MOCK and os.getenv(KEEP_ENV) == "1"


def _keep_for(tag: CallTag) -> Optional[SessionKeep]:
    """The folder a call keeps its session in (D565), or None when it keeps none: the switch is off, the host named no run folder, the call is not one of the kinds above, or the folder
    could not be made (the call then runs as it always did, and its row says no session)."""
    if _RUN_DIR is None or not keep_sessions_on() or tag.purpose not in KEEP_PURPOSES:
        return None
    name = tag.role if tag.role in KEEP_ROLES else tag.function if tag.function in KEEP_FUNCTIONS else ""
    if not name:
        return None
    root = os.path.realpath(_RUN_DIR)
    cwd = os.path.join(root, KEEP_FOLDER, name)
    try:
        os.makedirs(cwd, mode=0o700, exist_ok=True)
    except OSError:
        return None
    return SessionKeep(cwd=cwd, root=root)


def kept_session(meta: Mapping) -> Optional[dict]:
    """The `tools` of a `calls.jsonl` row of a one-shot that kept its session (D565), from the LAST_META of its call: `{"cwd": <its folder, relative to the run folder>, "session": <id>}`, the two
    keys the transcript route reads in a builder's row; None when it kept none."""
    session, cwd = meta.get("session"), meta.get("session_cwd")
    return {"cwd": cwd, "session": session} if isinstance(session, str) and session and isinstance(cwd, str) and cwd else None


# D446: the whole environment of a script the engine runs (real run, dry run, test rerun) is an allowlist, never a blocklist.
# Common, never secret; Windows' own (USERNAME, USERPROFILE, TEMP, ...) come from WINDOWS_PASS_NAMES. Proxies stay out, and a plan may not set them either (D449).
RUN_PASS_NAMES: tuple[str, ...] = ("PATH", "HOME", "USER", "LOGNAME", "SHELL", "TZ", "TERM", "LANG", "LC_ALL", "LC_CTYPE",
                                   "TMPDIR") + WINDOWS_PASS_NAMES
# D446: a fixed safety guardrail, not a secret detector: names that change how a runtime or the dynamic loader starts a
# program, or (D449) where it connects. Entries ending "_" are prefixes. Never extended by pattern.
RUN_LOADER_NAMES: tuple[str, ...] = ("LD_", "DYLD_", "NODE_OPTIONS", "PYTHONSTARTUP", "PYTHONPATH", "PERL5OPT", "RUBYOPT",
                                     "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY")


def run_env(extra: Optional[Mapping[str, str]] = None, environ: Optional[Mapping[str, str]] = None) -> dict[str, str]:
    """The whole environment of a script the engine runs (real run, dry run, test rerun; D446): the RUN_PASS_NAMES found in
    environ (default os.environ), then extra (the plan's settings and secret-file paths, checked by _register) on top."""
    source = os.environ if environ is None else environ
    return {**{n: source[n] for n in RUN_PASS_NAMES if n in source}, **(extra or {})}


def is_loader_name(name: str) -> bool:
    """D446, D449: True when name (upper-cased) is in RUN_LOADER_NAMES, or starts with one of its "_"-ending prefixes."""
    n = name.upper()
    return any(n.startswith(x) if x.endswith("_") else n == x for x in RUN_LOADER_NAMES)


SIGN_INS = ("claude",)      # D793: the sign-ins a real run may declare it uses (`real_run.sign_ins`)
SIGN_IN_HOSTS = {"claude": ("api.anthropic.com",)}


def sign_in_access(names, environ: Optional[Mapping[str, str]] = None) -> dict:
    """D793: what a real run that declared `sign_ins` may reach so the program it runs can use the owner's own sign-in, read only:
    {"reads": paths srt may read, "hosts": hosts it may reach, "path": folders to put first on PATH, "env": names set for the program,
    "locked": on Windows the credential among the reads that srt opens only when asked by name (`sandbox_cmd(sign_in=)`, D854), else ""}. For "claude", the Claude Code
    program the app itself uses (`connector_config`: the owner's chosen file, PATH, the known folders), resolved: the folder it really
    lives in goes on PATH and is read, or the outermost `.app` bundle it is in; its sign-in, which macOS keeps in the Keychain and
    other systems in `<CLAUDE_CONFIG_DIR or ~/.claude>/.credentials.json`. Nothing else of ~/.claude (other sessions) is opened.
    Tested on macOS with the bundled srt (`claude -p` answers); a program not found adds no read and no PATH folder."""
    env = os.environ if environ is None else environ
    reads, hosts, path, extra, locked = [], [], [], {}, ""
    if "claude" in (names or ()):
        from sutra_app.connectors.discover import connector_config      # lazily: the app's own discovery of the CLI
        from . import paths
        exe = connector_config(paths.default_data_dir(env), environ=env).claude_exe or ""
        if exe and not os.path.isabs(exe):      # D854: on Windows the app keeps the bare name and lets PATH find it
            exe = shutil.which(exe, path=env.get("PATH")) or ""
        if os.path.isabs(exe) and os.path.exists(exe):
            real = os.path.realpath(exe)
            path.append(os.path.dirname(real))
            bundle = real[:real.find(".app" + os.sep) + 4] if ".app" + os.sep in real else os.path.dirname(real)
            reads.append(bundle)
        home = os.path.normpath(os.path.expanduser(env.get("CLAUDE_CONFIG_DIR") or "~/.claude"))
        credential = os.path.join(home, ".credentials.json")
        if os.path.isfile(credential):
            reads.append(credential)
            if winsandbox.is_windows():      # D854: the sandbox is a user of its own, whose home holds no sign-in
                locked, extra = credential, {"CLAUDE_CONFIG_DIR": home}
        if sys.platform == "darwin":
            reads.append(os.path.expanduser("~/Library/Keychains"))
        hosts += SIGN_IN_HOSTS["claude"]
    return {"reads": list(dict.fromkeys(reads)), "hosts": list(dict.fromkeys(hosts)), "path": list(dict.fromkeys(path)), "env": extra, "locked": locked}


def login_homes(environ: Optional[Mapping[str, str]] = None) -> list[str]:
    """Where the sign-ins the app relies on live, and the app's own data: a plan may never hand a script a file there (D446).
    Claude ($CLAUDE_CONFIG_DIR, ~/.claude, ~/.claude.json), Codex ($CODEX_HOME, ~/.codex), gh ($GH_CONFIG_DIR,
    ${XDG_CONFIG_HOME:-~/.config}/gh, %APPDATA%/GitHub CLI), the app ($SUTRA_DATA_DIR, $SUTRA_ENV_FILE,
    paths.default_data_dir(), paths.default_env_file(), and both channels' data folders, desktop/src/channels.json
    dataDirName, whichever channel runs). Unset ones left out; duplicates dropped."""
    from . import paths      # lazily: paths is the host's module
    env = os.environ if environ is None else environ
    xdg = env.get("XDG_CONFIG_HOME") or "~/.config"
    appdata = env.get("APPDATA")
    found = [env.get("CLAUDE_CONFIG_DIR"), "~/.claude", "~/.claude.json", env.get("CODEX_HOME"), "~/.codex", env.get("GH_CONFIG_DIR"),
             os.path.join(xdg, "gh"), appdata and os.path.join(appdata, "GitHub CLI"), env.get("SUTRA_DATA_DIR"),
             env.get("SUTRA_ENV_FILE"), str(paths.default_data_dir(env)), str(paths.default_env_file(env)),
             "~/.sutra-pro", "~/.sutra-pro-beta"]      # the stable and the beta app's data (channels.json), locked by both
    return list(dict.fromkeys(os.path.expanduser(p) for p in found if p))


def _tool_problems(tools) -> list:
    """Why a tools request can't be run ([] when it can), as J2 checks it: every key given, the lists not empty, the folder there and inside the
    run folder (root) once symlinks are resolved."""
    if not isinstance(tools, Mapping):
        return ["tools must be an object"]
    out = [f"tools needs {k}" for k in TOOL_KEYS if tools.get(k) in (None, "", [], ())]
    if not out and not os.path.isdir(tools["cwd"]):
        out.append(f"tools cwd {tools['cwd']} is not a folder")
    elif not out and not inside(tools["cwd"], tools["root"]):
        out.append(f"tools cwd {tools['cwd']} does not resolve inside the run folder {tools['root']}")
    return out


def inside(path, root) -> bool:
    """J2's helper, verbatim in meaning: True when `path` resolves (symlinks followed) to a path strictly inside `root`."""
    p, r = os.path.realpath(path), os.path.realpath(root)
    return p != r and p.startswith(r.rstrip(os.sep) + os.sep)


class EmptyReply(ModelError):
    """A real model answered with no text. J2's providers treated that as a failed call too."""

    code = "empty_reply"


def _as_tag(tag: Any) -> CallTag:
    if tag is None:
        return CallTag()
    if isinstance(tag, CallTag):
        return tag
    if isinstance(tag, Mapping):
        return CallTag(**tag)
    raise TypeError("a tag is a CallTag or a mapping of its fields")


CAP_WORDS = {"calls": "used up its model calls", "usd": "used up its dollars", "wall": "ran out of time"}      # what a node that reached a cap says, in plain words
CAP_STOP = "stopped: this step "              # an outcome that says a step reached a cap starts with this, then one of CAP_WORDS' words, then optionally ` (limit: <words>)`


def cap_outcome(which: str, limit: Optional[str] = None) -> str:
    """The outcome a host writes for a node that reached the cap `which` (D610): `stopped: this step ran out of time (limit: 5 hours of working time)`. The one place the sentence is built; `cap_reached` is the one place it is read back."""
    return f"{CAP_STOP}{CAP_WORDS.get(which, 'reached a limit')}" + (f" (limit: {limit})" if limit and which in CAP_WORDS else "")


def cap_reached(outcome: str) -> Optional[tuple]:
    """`(which, limit words)` when `outcome` was written by `cap_outcome` (`which` is a key of CAP_WORDS, the limit words are "" when an older engine wrote none), else None. Built from CAP_WORDS, so
    a cap added to it is read here without a second list (D610)."""
    text = (outcome or "").strip()
    for which, words in CAP_WORDS.items():
        head = CAP_STOP + words
        if text.lower().startswith(head.lower()):
            rest = text[len(head):].rstrip(". ")
            if not rest:
                return which, ""
            if rest.startswith(" (limit: ") and rest.endswith(")"):
                return which, rest[len(" (limit: "):-1].strip()
    return None


def _span(seconds: float) -> str:
    """A length of time in plain words: whole hours when it is, else whole minutes, else seconds (`5 hours`, `30 minutes`, `90 seconds`)."""
    n = int(round(seconds))
    for unit, size in (("hour", 3600), ("minute", 60)):
        if n >= size and n % size == 0:
            return f"{n // size} {unit}" + ("" if n // size == 1 else "s")
    return f"{n} second" + ("" if n == 1 else "s")


class NodeCapReached(ModelError):
    """A node of a multi-agent project used up what its grant lets it spend: `which` is `calls`, `usd` or `wall`. A `ModelError`, so J2's own failure paths end the run; the host then says why
    in the run's outcome (MAN-9). Never retryable: the next call would be refused too."""

    code = "node_cap"
    retryable = False

    def __init__(self, which: str) -> None:
        super().__init__(f"this step {CAP_WORDS[which]}")
        self.which = which


class NodeMeter:
    """What one node of a project has spent across ALL its calls, and what is left (MAN-9, D272): calls, dollars and wall time. The router's allowance is per request; this meter makes it
    cumulative for the process, so a node that makes many small calls is still stopped. `check()` raises `NodeCapReached` before a call that would go past a cap; `allowance()` is what one
    request may still spend, `charge()` adds a finished call. A cap of None is not checked. With no meter (every run that is not a node) `ask` sends the allowance it always sent: none."""

    def __init__(self, *, max_calls: Optional[int] = None, max_usd: Optional[float] = None, wall_s: Optional[float] = None, clock: Callable[[], float] = time.time) -> None:
        self.max_calls, self.max_usd, self.wall_s, self._clock = max_calls, max_usd, wall_s, clock
        self.started = clock()
        self.calls = 0
        self.usd = 0.0
        self.reached: Optional[str] = None
        self._paused_at: Optional[float] = None                  # while the run waits for the Requester (D610): when the wait began
        self._paused_total = 0.0                                 # the seconds of finished waits: working time is wall time minus these
        self._held, self._held_at = 0, None                      # D692: real or dry runs reading now, and when the first of them began
        self._lock = threading.Lock()

    def _deadline(self) -> Optional[float]:
        """When the node's working time runs out. Time spent waiting for the Requester is not working time (D610): the deadline moves later by every finished wait, and while a wait is open it moves with the clock."""
        if self.wall_s is None:
            return None
        waiting = max(0.0, self._clock() - self._paused_at) if self._paused_at is not None else 0.0
        reading = max(0.0, self._clock() - self._held_at) if self._held_at is not None else 0.0
        return self.started + self.wall_s + self._paused_total + waiting + reading

    def pause(self) -> None:
        """The run now waits for the Requester: the wall clock stops counting. Idempotent."""
        with self._lock:
            if self._paused_at is None:
                self._paused_at = self._clock()

    def resume(self) -> None:
        """The run goes on: the time since `pause` is not counted. Idempotent."""
        with self._lock:
            self._resume_locked()

    def _resume_locked(self) -> None:
        if self._paused_at is not None:
            self._paused_total += max(0.0, self._clock() - self._paused_at)
            self._paused_at = None

    @contextmanager
    def hold(self):
        """D692: while the product's own real or dry run reads, the working time does not run out. That run has its own time limit
        (`real_run_timeout`), so a long first read is not stopped twice (run e3d7 was stopped mid-read at 5 hours). Nested holds count once."""
        with self._lock:
            self._held += 1
            if self._held == 1:
                self._held_at = self._clock()
        try:
            yield
        finally:
            with self._lock:
                self._held -= 1
                if self._held == 0 and self._held_at is not None:
                    self._paused_total += max(0.0, self._clock() - self._held_at)
                    self._held_at = None

    @property
    def paused(self) -> bool:
        return self._paused_at is not None

    @property
    def waited_s(self) -> float:
        """The seconds the run has waited for the Requester so far, an open wait included."""
        with self._lock:
            return self._paused_total + (max(0.0, self._clock() - self._paused_at) if self._paused_at is not None else 0.0)

    def limit_words(self, which: str) -> str:
        """The limit that `which` (`calls`, `usd`, `wall`) stands for, in plain words with its value: `400 model calls`, `5 hours of working time` (D610). "" when the meter has no such limit set: no value is made up."""
        if which == "calls" and self.max_calls is not None:
            return f"{self.max_calls} model call" + ("" if self.max_calls == 1 else "s")
        if which == "wall" and self.wall_s is not None:
            return f"{_span(self.wall_s)} of working time"
        if which == "usd" and self.max_usd is not None:
            return f"${self.max_usd:g}"
        return ""

    def check(self) -> None:
        with self._lock:
            which = ("calls" if self.max_calls is not None and self.calls >= self.max_calls else "usd" if self.max_usd is not None and self.usd >= self.max_usd
                     else "wall" if self._deadline() is not None and self._clock() >= self._deadline() else None)
            if which is not None:
                self.reached = self.reached or which
                raise NodeCapReached(which)

    def allowance(self) -> Allowance:
        with self._lock:
            return self._allowance()

    def _allowance(self) -> Allowance:
        return Allowance(max_calls=None if self.max_calls is None else max(0, self.max_calls - self.calls), max_usd=None if self.max_usd is None else max(0.0, self.max_usd - self.usd),
                         deadline=self._deadline())

    def begin(self) -> Allowance:
        """Check the caps AND count the call in one step under the lock (two threads cannot both take the last call), and give what this one request may still spend."""
        with self._lock:
            self._resume_locked()                                # a call starting means the run is working, whatever the host has noticed yet (D610)
            which = ("calls" if self.max_calls is not None and self.calls >= self.max_calls else "usd" if self.max_usd is not None and self.usd >= self.max_usd
                     else "wall" if self._deadline() is not None and self._clock() >= self._deadline() else None)
            if which is not None:
                self.reached = self.reached or which
                raise NodeCapReached(which)
            allowance = self._allowance()
            self.calls += 1
            return allowance

    def refund(self) -> None:
        """Take back the count of a call that never started a model program (it waited for a machine-wide slot and gave up: PB-14)."""
        with self._lock:
            self.calls = max(0, self.calls - 1)

    def charge(self, usd: Optional[float]) -> None:
        """Add what a finished call cost (the call itself was counted by `begin`)."""
        with self._lock:
            self.usd += float(usd or 0.0)


def meter_hold():
    """D692: `NodeMeter.hold` of this process's meter, or nothing to hold when the run is not a node."""
    return _METER.hold() if _METER is not None else contextlib.nullcontext()


def configure(port: Optional[ModelPort] = None, *, mock: Optional[bool] = None,
              base_tag: Optional[CallTag | Mapping] = None, meter: "Optional[NodeMeter]" = None, run_dir: "Optional[str | os.PathLike]" = None) -> None:
    """Set the model port, mock mode and the tag every call starts from. Each call replaces the whole configuration:
    `configure()` is the environment's default (mock only if `env_mock()`, no port, an empty tag).

    mock: True/False, else the port's `describe().mock`, else `env_mock()`. In mock mode `PROVIDER` and `MODEL` stay None
    (J2 wrote null provider and model into its run files in mock mode); otherwise they come from `port.describe()`.
    With `mock` true and no port, `ask` uses a `ScriptedPort` made on first use. `run_dir` is the run's folder (D565): the calls that keep their session run in a folder of their own below it."""
    global _PORT, _BASE_TAG, MOCK, PROVIDER, MODEL, _METER, _BUDGET, _RUN_DIR
    info: Optional[PortInfo] = port.describe() if port is not None else None
    if mock is not None:
        is_mock = bool(mock)
    elif info is not None:
        is_mock = info.mock
    else:
        is_mock = env_mock()
    _PORT = port
    _BUDGET = None                       # a run sets its own when it works (`set_budget`)
    _METER = meter                       # a node's meter, or None: every run that is not a node (MAN-9)
    _BASE_TAG = _as_tag(base_tag)
    _RUN_DIR = os.fspath(run_dir) if run_dir is not None else None
    MOCK = is_mock
    PROVIDER, MODEL = (None, None) if is_mock or info is None else (info.provider, info.model)


def set_budget(budget: Optional[RunBudget]) -> None:
    """The run's dollar limit that every call of this process passes (SUT-20, D467); None: no limit. `J2Run` sets its own."""
    global _BUDGET
    _BUDGET = budget


def current_tag() -> CallTag:
    """The tag a call gets now: the innermost `tagged` block's, else the base tag from `configure`."""
    return _TAG.get() or _BASE_TAG


def call_models(**tag_fields: Any) -> "Optional[list[tuple[str, str]]]":
    """The `(provider, model)` pairs a call tagged with `tag_fields` (over the current tag) may run on, in the router's order (D602, P125). No
    model is called and no process is started: the port's plan is pure. None in mock mode or with no port: there is no model, so no window.
    A port without `models_for`, one that raises, or one that lists nothing gives the run's first plan (`PROVIDER`, `MODEL`), and `[]`
    (a model that is not known) when even that is not set. It never raises: it sizes a prompt, it never stops a call."""
    if MOCK or _PORT is None:
        return None
    maker = getattr(_PORT, "models_for", None)
    if maker is not None:
        try:
            with tagged(**tag_fields) as tag:
                pairs = [(str(p), str(m)) for p, m in maker(_hooked_tag(tag))]
            if pairs:
                return pairs
        except Exception:  # noqa: BLE001
            pass
    return [(PROVIDER, MODEL or "")] if PROVIDER else []


def audit_limit(floor: int, *, rest: int = 0, **tag_fields: Any) -> int:
    """How many characters of a folder or a document Audit is sent (D602, P125): `floor` or more, by the room of the models the Audit call
    (tagged with `tag_fields`) may run on. `rest`: the characters of the prompt that are not that text. The window of each model is the port's
    own catalog first (`window_of`, when the port has one). The characters per token are the declared ones: a run's own rows hold only the
    provider's total input tokens (cache and CLI overhead included), which say nothing of a text's density. `engine/audit_window.py` holds the
    rule; this is the one name the vendored engine calls."""
    from .audit_window import audit_input_limit
    return audit_input_limit(call_models(**tag_fields), floor, rest=rest, window_of=getattr(_PORT, "window_of", None))


@contextmanager
def tagged(**fields: Any) -> Iterator[CallTag]:
    """`with tagged(function="audit", step=7, call_no=12): ...` Fields not named keep the enclosing block's values (or the
    base tag's): a helper call inside a function's turn names only its purpose and role. Unknown or invalid fields raise
    at once. The tag is restored when the block ends, also by an exception."""
    tag = CallTag.model_validate({**current_tag().model_dump(), **fields})
    token = _TAG.set(tag)
    try:
        yield tag
    finally:
        _TAG.reset(token)


def bind_atom(atom_id: Optional[str]) -> None:
    """The atom a call is charged to when its tag has none. The host binds the run overhead key at `run_started`; the layer
    binds the turn's atom after `open_atom` and the overhead key again at `turn_finished` and on every run end path. A tag
    that names an atom (a builder's J2 id) wins. `None` clears the binding and is for tests: a process makes one model call
    at a time, so a module-level binding is safe."""
    global _BOUND_ATOM
    if atom_id is not None and (not isinstance(atom_id, str) or not atom_id):
        raise ValueError("an atom id is a non-empty string, or None to clear the binding")
    _BOUND_ATOM = atom_id


def bound_atom() -> Optional[str]:
    return _BOUND_ATOM


def _active_port() -> ModelPort:
    global _DEFAULT_PORT
    if _PORT is not None:
        return _PORT
    if MOCK:
        if _DEFAULT_PORT is None:
            _DEFAULT_PORT = ScriptedPort()
        return _DEFAULT_PORT
    raise NoModelAvailable("no model is available: no port was configured (llm.configure) and mock mode is off")


def _hook_failed(kind: str, hook: Any, exc: BaseException) -> None:
    name = getattr(hook, "capability", None) or getattr(hook, "__name__", "hook")
    print(f"{kind} hook {name} failed: {type(exc).__name__}: {str(exc)[:300]}", file=sys.stderr)


def _hooked_tag(tag: CallTag) -> CallTag:
    """`tag` with what each tag hook adds. A field already set on the tag (by J2, by an earlier hook) is never replaced, and a field the
    tag does not have is ignored: `workspace` is empty until a capability sets it, whatever any other capability says."""
    for hook in tuple(TAG_HOOKS):
        try:
            extra = hook(tag) or {}
            fill = {name: value for name, value in extra.items()
                    if name in CallTag.model_fields and getattr(tag, name) == CallTag.model_fields[name].default}
            if fill:
                tag = CallTag.model_validate({**tag.model_dump(), **fill})
        except Exception as exc:  # noqa: BLE001
            _hook_failed("tag", hook, exc)
    return tag


def _hooked_progress(tag: CallTag, on_progress: Optional[Callable[[dict], None]]) -> Optional[Callable[[dict], None]]:
    """`on_progress` and every progress hook as one callback; `on_progress` unchanged (maybe None) when no hook is installed, so a
    process without such a capability asks for no partials it did not ask for before."""
    hooks = tuple(PROGRESS_HOOKS)
    if not hooks:
        return on_progress

    def composed(event: dict) -> None:
        for hook in hooks:
            try:
                hook(tag, event)
            except Exception as exc:  # noqa: BLE001
                _hook_failed("progress", hook, exc)
        if on_progress is not None:
            on_progress(event)
    return composed


def grant_sandbox_flags(state: SandboxState, windows: bool) -> tuple[bool, bool]:
    """(on, ready) for a builder `ToolGrant`, from ONE read of the sandbox state (D604). `on` is what the grant has always carried: J2's sandbox is on and this is not native
    Windows, where the Claude CLI has no sandbox (D571). `ready` is stricter: the state is `ready`, so a sandbox that is on but broken or not set up (every J2 launch then fails
    closed, and the program's own shell is not stopped by that) never counts. Both come from the same `state`, so they cannot disagree."""
    return state.on and not windows, state.state == "ready" and not windows


def ask(system, user, mock, max_tokens=1500, effort="high", on_progress=None, json_mode=False, images=None,
        schema=None, timeout=None, tools=None, *, tag=None, provider=None, model=None) -> str:
    """One model call. `mock` is J2's scripted reply (a callable); only the stub path calls it. `images` are PNG paths and
    the ones that do not exist are dropped. `schema` is a JSON Schema the reply should follow (advisory: the engine checks
    the reply itself). `timeout` is J2's per-call limit in seconds (D170): it becomes `CompletionRequest.timeout_s`, which the
    router honours and cuts to the envelope's deadline; a `ModelError` with code `timeout` is re-raised as `CallTimeout`.
    `tag` names the call; default `current_tag()`. `provider` and `model` are the plan's pick for this call (with `effort`): the router uses them only when the owner made no pick. Raises a `ModelError` when the port does. `tools` is J2's tools request (D245): checked as J2 checks it,
    then sent as a `ToolGrant` with the sandbox choice; LAST_META then gets J2's tool record ("tool_calls", "denied", "stop"). Mock mode
    ignores it, as J2 does."""
    grant = None
    if tools is not None and not MOCK:      # mock mode ignores tools, as J2's own mock does
        if bad := _tool_problems(tools):
            raise RuntimeError("; ".join(bad))
        state = sandbox_state()
        sandbox, ready = grant_sandbox_flags(state, winsandbox.is_windows())      # D571: the Claude CLI has no sandbox on native Windows; D604: and whether it is READY, from the same read
        grant = ToolGrant(tools=tuple(tools["tools"]), allow=tuple(tools["allow"]), cwd=os.path.realpath(tools["cwd"]),
                          root=os.path.realpath(tools["root"]), usd=float(tools["usd"]), log_chars=int(tools["log_chars"]),
                          own_sandbox=winsandbox.is_windows() and state.state == "ready",      # D768
                          extra=tuple(tools.get("extra") or ()), sandbox=sandbox, sandbox_ready=ready,
                          reads=tuple(tools.get("reads") or ()),      # D806
                          resume=tools.get("resume") or None,      # D753
                          trial_hosts=tuple(tools["trial_hosts"]) if tools.get("trial_hosts") is not None else None)      # D797
    images = [p for p in images or [] if p and os.path.exists(p)]
    LAST_META.clear()
    port = _active_port()
    tag = current_tag() if tag is None else _as_tag(tag)
    if tag.atom is None and _BOUND_ATOM is not None:
        tag = tag.model_copy(update={"atom": _BOUND_ATOM})
    tag = _hooked_tag(tag)
    keep = _keep_for(tag) if tools is None else None        # D565: a builder's tools call keeps its session on its own (D549)
    meter, budget = _METER, _BUDGET
    allowance = meter.begin() if meter is not None else None       # a node past its calls, dollars or time makes no call (raises `NodeCapReached`); the call is counted here, under a lock
    gate = CallGate(budget, tag.purpose, len(system) + len(user)) if budget is not None else None      # SUT-20 (D467)
    hold = None
    if gate is not None and not getattr(port, "gates_budget", False):      # a port that gates each process itself (the router's) is left to it
        hold = gate.begin(None, grant.usd if grant is not None else None)                 # what is left must cover it, or it is not started (raises `BudgetReached`)
        if grant is not None:
            grant = grant.model_copy(update={"usd": hold.cap})
        elif allowance is None:
            allowance = Allowance(max_usd=hold.cap)
    request = CompletionRequest(system=system, user=user, max_tokens=max_tokens, effort=effort, json_mode=json_mode,
                                images=images, json_schema=schema, timeout_s=timeout or None, tag=tag, allowance=allowance,
                                scripted=mock, run_tools=grant, keep=keep, budget=gate if hold is None else None, provider=provider, model=model)
    try:
        result = port.complete(request, _hooked_progress(tag, on_progress))
    except ModelError as exc:
        if hold is not None:
            gate.finish(hold, usd=getattr(exc, "usd", None), code=exc.code, provider=getattr(exc, "provider", None))
        if gate is not None and exc.code == "envelope_exceeded" and (gate.stopped or budget.used >= budget.limit):      # the provider stopped it at a cap that was what the run had left;
            raise BudgetReached(budget.used, budget.limit, 0.0, stopped=True) from exc      # D815 (R-149): or at its own cap, and its price used up the run's (pulse-slack-32: Audit's $3.21 past $30 crashed the run)
        if meter is not None and (getattr(exc, "detail", None) or {}).get("slots") is True:
            meter.refund()                                                    # it never started a program: not a call (PB-14)
        if exc.code == "timeout":
            raise CallTimeout(str(exc)) from exc
        raise
    except BaseException:                                                    # not the model's failure (a bug, an interrupt): its price is unknown
        if hold is not None:
            gate.finish(hold, code="crashed")
        raise
    else:
        if meter is not None:
            meter.charge(result.usd)
        if hold is not None:
            tokens = {"input": result.input_tokens, "output": result.output_tokens} if not MOCK and (result.input_tokens or result.output_tokens) else None
            gate.finish(hold, usd=None if MOCK else result.usd, tokens=tokens, chars={"prompt": gate.prompt, "reply": len(result.text)},
                        provider=None if MOCK else result.provider)
        if gate is not None:
            LAST_META.update(usd_counted=gate.usd, usd_estimated=gate.estimated)
    if MOCK:                          # J2 reported nothing for a mock reply, and returned it as it was
        return result.text
    meta = {"model": result.model, "provider": result.provider, "input_tokens": result.input_tokens,
            "output_tokens": result.output_tokens, "usd": result.usd, "duration_ms": result.duration_ms,
            "structured": result.structured}
    LAST_META.update({key: value for key, value in meta.items() if value is not None})
    if grant is not None:
        LAST_META.update(result.tool_record or {"tool_calls": [], "denied": 0, "stop": "no result"})
    elif keep is not None and isinstance((result.tool_record or {}).get("session"), str):      # D565: only when the answering connector kept it (Codex, a call in the owner's folder: none)
        LAST_META.update(session=result.tool_record["session"], session_cwd=os.path.relpath(keep.cwd, keep.root))
    if not result.text.strip():
        raise EmptyReply(f"{result.provider or 'the model'} returned no text")
    return result.text.strip()


# ---- J2's mock mode as a port -----------------------------------------------------------------------------------

def step_label(tag: CallTag) -> Optional[str]:
    """The `step` of a usage row: a builder's workflow id (W-3), else J2's step label for the number 1..8 (J2.a .. J2.h),
    else None."""
    if re.fullmatch(r"W-[0-9]+", tag.function):
        return tag.function
    return "J2." + "abcdefgh"[tag.step - 1] if 1 <= tag.step <= 8 else None


def _clean_delay(value: Any) -> float:
    """Seconds as a finite number >= 0; anything else is no delay."""
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        return 0.0
    return seconds if math.isfinite(seconds) and seconds > 0 else 0.0


def _mock_delay() -> float:
    """STUDIO_MOCK_DELAY: seconds a mock reply takes, to try the progress UI (J2's llm.py:53). A bad value is no delay."""
    return _clean_delay(os.getenv("STUDIO_MOCK_DELAY", "0"))


class ScriptedPort(ModelPort):
    """J2's mock mode as a `ModelPort`, without the connectors package. `complete` returns `req.scripted()` (a built-in
    canned reply when it is None), streamed as `{"chars", "text"}` progress events (30 chunks when a delay is set, one
    otherwise; STUDIO_MOCK_DELAY or `delay`). For every request, a failed one included, it hands ONE usage row to
    `usage_sink.record(row)`, the same row the stub connector builds: provider `stub`, model `scripted`, tokens = characters
    / 4, usd 0.0, how `stub`. The row is a plain dict with the keys of the connector's `UsageIn`. `close()` ends a request
    that is waiting out its delay, like killing a CLI child."""

    def __init__(self, usage_sink: Optional[UsageRecorder] = None, *, delay: Optional[float] = None):
        self.usage_sink = usage_sink
        self.delay = _mock_delay() if delay is None else _clean_delay(delay)
        self._requests = itertools.count(1)
        self._closed = threading.Event()

    @property
    def closed(self) -> bool:
        return self._closed.is_set()

    def describe(self) -> PortInfo:
        return PortInfo(provider=None, model=None, mock=True)

    def preflight(self) -> PreflightResult:
        return PreflightResult(ok=True, message="mock mode: no model is called", providers=[])

    def close(self) -> None:
        self._closed.set()

    def complete(self, req: CompletionRequest, on_progress: Optional[Callable[[dict], None]] = None) -> CompletionResult:
        started = time.monotonic()
        request_id = next(self._requests)
        text = ""
        try:
            if self._closed.is_set():
                raise ModelError("the model port was closed")
            text = self._reply(req)
            self._stream(text, on_progress)
        except Exception as exc:
            self._record(req, request_id, started, None, getattr(exc, "code", type(exc).__name__))
            raise
        self._record(req, request_id, started, text, None)
        return CompletionResult(text=text, model="scripted", provider="stub", input_tokens=self._tokens(req.system + req.user),
                                output_tokens=self._tokens(text), usd=0.0,
                                duration_ms=round((time.monotonic() - started) * 1000))

    @staticmethod
    def _tokens(text: str) -> int:
        return len(text) // 4

    @staticmethod
    def _reply(req: CompletionRequest) -> str:
        if req.scripted is not None:
            text = req.scripted()
            if not isinstance(text, str):
                raise TypeError("a scripted reply is text")
            return text
        if req.json_schema is not None or req.json_mode:
            return "{}"
        return "[stub] " + req.user[:60]

    def _stream(self, text: str, on_progress: Optional[Callable[[dict], None]]) -> None:
        steps = 30 if self.delay else 1
        for i in range(1, steps + 1):
            part = text[:len(text) * i // steps]
            if on_progress is not None:
                on_progress({"chars": len(part), "text": part})
            if self.delay and self._closed.wait(self.delay / steps):
                raise ModelError("the model port was closed")

    def _record(self, req: CompletionRequest, request_id: int, started: float, text: Optional[str], failure: Optional[str]) -> None:
        if self.usage_sink is None:
            return
        tag = req.tag
        self.usage_sink.record({
            "provider": "stub", "model": "scripted", "purpose": tag.purpose, "session_id": None, "node_id": None,
            "task_id": tag.task_id, "dept_id": tag.dept_id or None, "fn": tag.function, "step": step_label(tag),
            "atom_id": tag.atom, "tokens_in": self._tokens(req.system + req.user),
            "tokens_out": 0 if text is None else self._tokens(text), "usd": 0.0,
            "seconds": round(time.monotonic() - started, 3), "ok": failure is None, "how": "stub",
            "call_ref": f"{tag.run_id}:{tag.call_no}" if tag.call_no > 0 else f"r:{request_id}",
            "detail": None if failure is None else {"note": clip(str(failure), 200)}})


# ---- kept verbatim from J2's llm.py:298-320 (the older studio's HTML helpers) -----------------------------------

def extract_html(text):
    m = re.search(r"```html\s*(.*?)```", text, re.S | re.I)
    if m:
        return m.group(1).strip()
    i = text.lower().find("<!doctype")
    if i == -1:
        i = text.lower().find("<html")
    if i == -1:
        raise ValueError("no HTML in reply")
    return text[i:].strip()


def partial_html(text):
    """HTML written so far in a streaming reply (for the live preview), or '' if none yet."""
    low = text.lower()
    i = low.find("<!doctype")
    if i == -1:
        i = low.find("<html")
    if i == -1:
        return ""
    html = text[i:]
    end = html.find("```")
    return html[:end] if end != -1 else html
