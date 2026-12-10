"""Whether a project step's builder call is given a shell, decided in one place and failing closed (D612).

`decide(grant, tag, facts)` is pure: it reads what it is handed and nothing else, so the whole condition matrix is a table test. The host facts are gathered by `facts_from_host`; it looks at the machine
(files, the PATH, the program's own bytes) and starts only small probes: the sandbox backend's, the read of a planted process (`peers_hidden`) and the program's sign-in status (the router then asks the program for its sandbox status). The first condition that fails names the reason; all must hold for `offered`. Any
failure means the builder keeps the file tools exactly as before (D380). Nothing here reads a word a model wrote: the facts are the engine's own sandbox state on the grant, the engine's own role on the tag,
the machine, and the settings keys the app itself sends.

    1 switch     `SUTRA_BUILDER_SHELL`: unset or an explicit on word is on, any other value is off (and says so in the log)
    2 builder    the call is a builder's (the engine's own tag: `role` builder, never a judge, an auditor or a planner) and the call is a step of a project (this runs only for those)
    3 platform   macOS or Linux (the program has no OS sandbox on native Windows here, D571)
    4 bypass     the owner's "run without the sandbox" switch (D574) is not in force: `J2_SANDBOX` is unset, empty or `1` (the engine reads every other value as a sandbox that is off, `llm.sandbox_state`)
    5 on         the engine's sandbox is on for this grant
    6 ready      the engine's sandbox is READY, not merely on (a broken or half-set-up one is "on" and fails J2's launches closed, which does not stop the program's shell)
    7 backend    the program's sandbox backend is there and starts: macOS `sandbox-exec` runs; Linux `bwrap` runs with the namespaces the program asks for, and `socat` is on the PATH
      peers      a sandboxed program cannot read the environment of a process outside the sandbox, where other programs of the owner keep keys. Shown, not assumed (`peers_hidden`): the app plants a made-up
                 value in a process of its own and reads that process from inside a sandbox. macOS gives it to any program of the same user, sandboxed or not (measured on 27.0.1; no profile rule tried stops it,
                 and the real program's shell did read it), so on macOS this fails and no shell is offered (review round 9)
    8 program    the `claude` program's own bytes contain every settings key the shell's settings rely on (an older program drops a key it does not know without a word, and a missing
                 `failIfUnavailable` would run the shell unconfined), AND the program ACCEPTS the exact settings of the call: `claude --settings <them> sandbox status` (no model call) reports the
                 sandbox enabled, in strict mode and with the Bash auto-allow the settings ask for (a program drops the WHOLE settings object, silently, when one value has a type it does not expect:
                 the keys are then in its bytes and the shell would run with no sandbox block at all)
    9 policy     no managed Claude policy file or profile, and none sent by an organisation (a policy outranks `--settings` and can switch the sandbox off, or open the network: shown with the real program, a
                 server policy that allows one domain let the confined shell reach it). A server policy is read from the program's own copy of it (`remote-settings.json` in the configuration folder of the child's
                 environment; anything there but an empty object, or an unreadable one, closes). That copy does not exist before the first fetch and a policy can be added at any moment, so the sign-in is
                 asked too: `claude auth status --json` (no model call) must show a personal claude.ai plan (`PERSONAL_PLANS`), the one kind of sign-in the program never fetches an organisation's settings for.
                 An organisation's plan, an API key, another provider, no answer: closed
   10 folder     the builder's folder is strictly inside the run folder and its path holds no wild-card or control character (a `*` in an allowed path would widen it to siblings)

What this does not establish, because it needs a real model call: that the program really confines a command with these settings. D612 says so, and gives the probe that was run by hand.
"""
from __future__ import annotations

import glob
import json
import logging
import os
import secrets
import shutil
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any, Optional

log = logging.getLogger("sutra_app.connectors.shell_gate")

__all__ = ["ShellFacts", "ShellVerdict", "REASONS", "OFFERED", "ENV_SWITCH", "decide", "decide_host", "closed_by_host", "folder_is_plain", "facts_from_host", "switch_is_off", "program_knows", "program_accepts", "backend_starts", "peers_hidden",
           "sign_in_takes_no_server_policy", "MANAGED_DIRS", "MANAGED_PROFILES", "ON_WORDS", "PERSONAL_PLANS", "SERVER_POLICY_FILE"]

ENV_SWITCH = "SUTRA_BUILDER_SHELL"
ON_WORDS = ("1", "true", "yes", "on")
OFFERED = "offered"
REASONS = ("kill_switch", "not_a_builder", "windows", "platform", "sandbox_bypassed", "sandbox_off", "sandbox_not_ready", "backend_missing", "process_env_readable", "program_unverified", "program_rejects_settings", "managed_policy",
           "folder_not_plain", OFFERED)

MANAGED_DIRS = {"darwin": "/Library/Application Support/ClaudeCode", "linux": "/etc/claude-code"}          # where the program reads a managed policy file (managed-settings.json, managed-settings.d)
MANAGED_PROFILES = ("/Library/Managed Preferences/com.anthropic.claudecode.plist", "/Library/Managed Preferences/*/com.anthropic.claudecode.plist")      # macOS configuration profiles (MDM)
_WILD = frozenset("*?[]{}\\")
SERVER_POLICY_FILE = "remote-settings.json"      # where the program keeps the settings its organisation sends it (claude.ai), in its configuration folder
_POLICY_MOVERS = ("CLAUDE_CODE_MANAGED_SETTINGS_PATH", "CLAUDE_CODE_REMOTE_SETTINGS_PATH")      # variables that make the program read a policy from somewhere this module does not look
# The program's own words for the personal claude.ai plans (`claude auth status --json`, `subscriptionType`). Its rule for who is sent an organisation's settings (read in 2.1.308) leaves these two out and takes in
# an organisation's plans, an unknown plan and an API key. A yes list on purpose: a plan this list does not know is a no.
PERSONAL_PLANS = ("pro", "max")


@dataclass(frozen=True)
class ShellFacts:
    """What the host looks like at the moment of a call. `j2_sandbox` is the engine process's `J2_SANDBOX` (None when unset). Every field defaults to the closed value."""

    platform: str = ""
    killed: bool = True
    j2_sandbox: Optional[str] = None
    backend: bool = False
    program: bool = False
    managed_policy: bool = True
    peers_hidden: bool = False


@dataclass(frozen=True)
class ShellVerdict:
    offered: bool
    reason: str


def folder_is_plain(cwd: str, root: str) -> bool:
    """The builder's folder is strictly inside the run folder (real paths) and neither path holds a wild-card, a backslash or a control character."""
    if not cwd or not root:
        return False
    real_cwd, real_root = os.path.realpath(cwd), os.path.realpath(root)
    if real_cwd == real_root or not real_cwd.startswith(real_root.rstrip(os.sep) + os.sep):
        return False
    return not any(ch in _WILD or ord(ch) < 32 or ord(ch) == 127 for ch in real_cwd + real_root)


def decide(grant: Any, tag: Any, facts: ShellFacts) -> ShellVerdict:
    """The conditions, in order. Pure: it reads its three arguments only."""
    if facts.killed:
        return ShellVerdict(False, "kill_switch")
    if getattr(tag, "role", None) != "builder" or getattr(tag, "node_role", "") not in ("", "worker"):
        return ShellVerdict(False, "not_a_builder")
    return decide_host(grant, facts)


def decide_host(grant: Any, facts: ShellFacts) -> ShellVerdict:
    """The conditions of `decide` that do not need the call's tag (all but `not_a_builder`), in the same order: what the host and the grant say. The connector that starts the program asks this too
    (`closed_by_host`), so a grant handed to it without the router is held to the same switch, platform, bypass, policy and folder conditions."""
    def no(reason: str) -> ShellVerdict:
        return ShellVerdict(False, reason)

    if facts.killed:
        return no("kill_switch")
    if facts.platform == "win32":
        return no("windows")
    if facts.platform not in ("darwin", "linux"):
        return no("platform")
    if facts.j2_sandbox not in (None, "", "1"):      # as the engine reads it (`llm.sandbox_state`): any value but unset, empty or "1" is a sandbox that is off, not only "0"
        return no("sandbox_bypassed")
    if not getattr(grant, "sandbox", False):
        return no("sandbox_off")
    if not getattr(grant, "sandbox_ready", False):
        return no("sandbox_not_ready")
    if not facts.backend:
        return no("backend_missing")
    if not facts.peers_hidden:
        return no("process_env_readable")
    if not facts.program:
        return no("program_unverified")
    if facts.managed_policy:
        return no("managed_policy")
    if not folder_is_plain(getattr(grant, "cwd", ""), getattr(grant, "root", "")):
        return no("folder_not_plain")
    return ShellVerdict(True, OFFERED)


def _managed_policy(plat: str) -> bool:
    """A managed Claude policy file or profile exists (or the platform has no shell at all: an unknown one must not be taken for "no policy")."""
    folder = MANAGED_DIRS.get(plat)
    policy = bool(folder) and (os.path.exists(os.path.join(folder, "managed-settings.json")) or os.path.isdir(os.path.join(folder, "managed-settings.d")))
    if plat == "darwin" and not policy:
        policy = any(glob.glob(pattern) for pattern in MANAGED_PROFILES)
    return policy or plat not in ("darwin", "linux")


def _server_policy_path(env: Mapping[str, str]) -> str:
    """Where the program of a child with the environment `env` keeps its server policy; "" when that cannot be told (a configuration folder that is not an absolute path would be read against the child's folder)."""
    folder = env.get("CLAUDE_CONFIG_DIR")
    if folder is None:
        folder = os.path.join(env.get("HOME") or os.path.expanduser("~"), ".claude")
    return os.path.join(folder, SERVER_POLICY_FILE) if os.path.isabs(folder) else ""


def _server_policy(env: Mapping[str, str]) -> bool:
    """The program of a child with the environment `env` holds a server-managed policy, or it cannot be told that it does not: False only when its copy is not there or is an empty object."""
    path = _server_policy_path(env)
    if not path or any(name in env for name in _POLICY_MOVERS):
        return True
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle) != {}
    except FileNotFoundError:
        return False
    except (OSError, ValueError, RecursionError):
        return True


def sign_in_takes_no_server_policy(exe: str, env: Optional[Mapping[str, str]] = None, run: Optional["Capture"] = None) -> bool:
    """Is the sign-in a call of the program `exe` would use one that no organisation can send settings to? Asked of the program itself (`auth status --json`, no model call), with the child's environment `env`
    and the same `--setting-sources ""` as the call. True only for a signed-in personal claude.ai plan (`PERSONAL_PLANS`) with no API key beside it; anything else, and no answer, is False. Not remembered: the
    owner can sign in to another account between two calls."""
    try:
        path = _program_file(exe)
        if not os.path.isfile(path):
            return False
        report = json.loads((run or _capture)([path, "--setting-sources", "", "auth", "status", "--json"], env))
        return (isinstance(report, dict) and report.get("loggedIn") is True and report.get("authMethod") == "claude.ai" and report.get("apiProvider") == "firstParty"
                and report.get("subscriptionType") in PERSONAL_PLANS and "apiKeySource" not in report)
    except (OSError, ValueError, TypeError):
        return False


def closed_by_host(grant: Any, environ: Optional[Mapping[str, str]] = None, platform: Optional[str] = None, peers: Optional[Callable[[str], bool]] = None, *,
                   child: Optional[Mapping[str, str]] = None, exe: str = "") -> str:
    """Why a grant marked `confined_shell` must not be started with its shell, from what the connector can ask for itself ("" when nothing here says no): the kill switch, the platform, the owner's bypass, the
    engine's own sandbox flags on the grant, a managed policy (the machine's, and the server's copy in the configuration folder of `child`, the environment the program will be started with; `environ` when not
    given), the folder, whether a sandboxed program can read another process's environment (`peers_hidden`) and, when `exe` names the program, whether its sign-in can be sent a policy
    (`sign_in_takes_no_server_policy`). The last two start small programs. The backend and the program's keys are not asked here (the router asked them, the connector looks at the program itself). Never
    raises: whatever cannot be read closes it."""
    try:
        env = os.environ if environ is None else environ
        given = env if child is None else child
        plat = "linux" if (platform or sys.platform).startswith("linux") else (platform or sys.platform)
        facts = ShellFacts(platform=plat, killed=switch_is_off(env.get(ENV_SWITCH)), j2_sandbox=env.get("J2_SANDBOX"), backend=True, program=True,
                           managed_policy=_managed_policy(plat) or _server_policy(given), peers_hidden=True)
        verdict = decide_host(grant, facts)
        if verdict.offered and not (peers or peers_hidden)(plat):      # asked last: nothing is started for a shell that is closed anyway
            verdict = ShellVerdict(False, "process_env_readable")
        if verdict.offered and exe and not sign_in_takes_no_server_policy(exe, given):
            verdict = ShellVerdict(False, "managed_policy")
    except Exception:                                   # noqa: BLE001  (any doubt is the closed value)
        return "host_unreadable"
    return "" if verdict.offered else verdict.reason


def switch_is_off(raw: Optional[str]) -> bool:
    """`SUTRA_BUILDER_SHELL`: unset or empty leaves the shell to the other conditions (the default); a value is on only if it is an explicit on word (`1 true yes on`, any case, spaces ignored). Any other
    value ('0', 'off', 'disabled', 'no', a typo) is off: the switch exists to stop the shell, so a value nobody can read as on never leaves it on."""
    text = (raw or "").strip().lower()
    return bool(text) and text not in ON_WORDS


_KNOWS: dict[tuple, frozenset] = {}
_KNOWS_LOCK = threading.Lock()          # two calls of one run read the program at once; the cache is shared
_KNOWS_KEPT = 16
_CHUNK = 8 * 1024 * 1024


def _program_file(exe: str) -> str:
    """The file a call would start for the program named `exe`, "" when the name does not say which: only an absolute path does. A bare or relative name is looked up by the spawn on the CHILD's PATH and against
    the call's folder (the builder's own), by the checks here on the host's, so they could vouch for one file and start another. Discovery stores an absolute path."""
    return os.path.realpath(exe) if os.path.isabs(exe) else ""


def program_knows(exe: str, keys: tuple[str, ...]) -> bool:
    """Do the bytes of the program `exe` contain every name in `keys`? The settings the shell gets name keys that a program drops without a word when it does not know them, so a program that lacks one is
    not trusted with them. Read in chunks (a program of this kind is 100 to 300 MB), remembered per file (path, size, time) and per set of names asked for. A program that cannot be found or read, is not named by an absolute path (`_program_file`), or an empty `keys`, is False. This is
    evidence that the key exists in the program, not that the program enforces it: D612 says so."""
    try:
        path = _program_file(exe)
        info = os.stat(path)
        if not keys or not os.path.isfile(path):
            return False
        mark = (path, info.st_size, info.st_mtime_ns, frozenset(keys))          # the names are part of the key: what was found for one set says nothing about another
        with _KNOWS_LOCK:
            known = _KNOWS.get(mark)
        if known is None:
            need = {k: k.encode() for k in keys}
            found: set[str] = set()
            tail = b""
            overlap = max(len(v) for v in need.values()) - 1
            with open(path, "rb") as handle:
                while len(found) < len(need):
                    chunk = handle.read(_CHUNK)
                    if not chunk:
                        break
                    window = tail + chunk
                    found.update(k for k, v in need.items() if k not in found and v in window)
                    tail = window[-overlap:] if overlap else b""
            known = frozenset(found)
            with _KNOWS_LOCK:
                _KNOWS[mark] = known
                while len(_KNOWS) > _KNOWS_KEPT:
                    _KNOWS.pop(next(iter(_KNOWS)), None)
        return set(keys) <= known
    except (OSError, ValueError):
        return False


Runner = Callable[[list], int]
Capture = Callable[[list, Optional[Mapping[str, str]]], str]


_PROBE_SECONDS = 10


def _run(argv: list) -> int:
    """The exit status of a small program; -1 when it cannot be started or does not end within `_PROBE_SECONDS` (10) seconds."""
    try:
        return subprocess.run(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=_PROBE_SECONDS, check=False).returncode
    except (OSError, subprocess.SubprocessError, ValueError):
        return -1


def _capture(argv: list, env: Optional[Mapping[str, str]] = None) -> str:
    """The standard output of a small program ('' when it cannot be started, does not end within `_PROBE_SECONDS` seconds or fails)."""
    try:
        done = subprocess.run(argv, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=_PROBE_SECONDS, check=False, env=None if env is None else dict(env))
    except (OSError, subprocess.SubprocessError, ValueError):
        return ""
    return done.stdout if done.returncode == 0 else ""


def _shape(value: Any) -> Any:
    """The structure of a settings value with every leaf replaced by its type name: what the program's acceptance depends on (a wrong TYPE drops the whole object), not the folder names. Two calls of a run
    have the same shape, so the program is asked once per shape, not once per call."""
    if isinstance(value, dict):
        return tuple(sorted((str(k), _shape(v)) for k, v in value.items()))
    if isinstance(value, (list, tuple)):
        return ("list", frozenset(_shape(v) for v in value))
    return type(value).__name__


_ACCEPTS: dict[tuple, tuple[bool, float]] = {}      # (the answer, when it was asked): an answer stands for a while only (round 6: a probe that failed once must not keep the shell off until restart, and one that passed must not outlive a policy that was locked since)
_STANDS_S = {True: 300.0, False: 30.0}      # seconds an answer of the probe stands: a yes is looked at again every five minutes, a no after half a minute (it costs a process of up to `_PROBE_SECONDS`, so it is not asked on every call)


def _now() -> float:
    return time.monotonic()
_WARNED: set = set()          # the values of the kill switch that were already reported in the log


def _policy_mark(env: Mapping[str, str]) -> tuple:
    """What an answer of the program's probe also depends on: the configuration folder it reads and the server policy there (its time and size, None when there is none)."""
    path = _server_policy_path(env)
    try:
        info = os.stat(path)
        policy = (info.st_mtime_ns, info.st_size)
    except (OSError, ValueError):
        policy = None
    return env.get("CLAUDE_CONFIG_DIR"), env.get("HOME"), policy


def program_accepts(exe: str, settings: Mapping[str, Any], env: Optional[Mapping[str, str]] = None, run: Capture = _capture) -> bool:
    """Does the program `exe` take the exact `settings` of a builder's shell? Asked of the program itself: `exe --setting-sources "" --settings <json> sandbox status` prints its effective sandbox posture
    as one JSON line (no model is called). A program that does not accept a value drops the whole object without a word, and then its posture says the sandbox is OFF; so the answer must show what the
    settings ask for: `enabled` and `strictMode` (no unsandboxed commands) true, `autoAllowBashIfSandboxed` equal to the settings' own value, and no policy lock (a policy the machine cannot read may relax the
    sandbox). Anything else, a program that cannot be run, an answer that is not one JSON line, is False. Remembered per program file (path, size, time), per SHAPE of the settings (their structure and the
    types of their values, not the folder names) and per configuration folder and server policy (`_policy_mark`), so the probe does not run for every call. An answer stands for a while only (`_STANDS_S`): a probe that failed once (it timed out, the machine was busy) is asked again
    after half a minute, and a yes after five, so neither a transient failure keeps the shell off until the app restarts nor an old yes outlives a policy that locked the sandbox since."""
    try:
        path = _program_file(exe)
        info = os.stat(path)
        box = settings.get("sandbox") if isinstance(settings, Mapping) else None
        if not os.path.isfile(path) or not isinstance(box, Mapping) or box.get("enabled") is not True or box.get("allowUnsandboxedCommands") is not False or not isinstance(box.get("autoAllowBashIfSandboxed"), bool):
            return False      # (round 5, finding 3) a shell whose settings ask for unsandboxed commands is no shell this probe vouches for, whatever the status says: the probe does not take its expectation from a weak request
        want = {"enabled": True, "strictMode": True, "autoAllowBashIfSandboxed": box.get("autoAllowBashIfSandboxed")}
        mark = (path, info.st_size, info.st_mtime_ns, _shape(settings), tuple(sorted(want.items(), key=lambda kv: kv[0])), _policy_mark(os.environ if env is None else env))
        with _KNOWS_LOCK:
            kept = _ACCEPTS.get(mark)
        known = kept[0] if kept is not None and _now() - kept[1] < _STANDS_S[kept[0]] else None
        if known is None:
            out = run([path, "--setting-sources", "", "--settings", json.dumps(settings, ensure_ascii=False), "sandbox", "status"], env)
            line = next((x for x in reversed(out.splitlines()) if x.strip()), "")
            try:
                status = json.loads(line)
            except ValueError:
                status = None
            known = isinstance(status, dict) and all(status.get(k) is v for k, v in want.items()) and status.get("policyLocked") is not True
            with _KNOWS_LOCK:
                _ACCEPTS.pop(mark, None)
                _ACCEPTS[mark] = (known, _now())
                while len(_ACCEPTS) > _KNOWS_KEPT:
                    _ACCEPTS.pop(next(iter(_ACCEPTS)), None)
        return bool(known)
    except (OSError, ValueError, TypeError):
        return False


def backend_starts(platform: str, run: Runner = _run, which: Callable[[str], Optional[str]] = shutil.which) -> bool:
    """The program's own sandbox backend is there AND starts (a file on disk is not enough: user namespaces can be switched off, an app may itself run inside a sandbox). macOS: `sandbox-exec` runs a
    program under an allow-all profile. Linux: `bwrap` runs a program in new user, process and network namespaces over a read-only root, and `socat` is on the PATH (the program's own install hint is
    `apt install bubblewrap socat`). Anything else, or any failure, is False."""
    if platform == "darwin":
        return os.path.exists("/usr/bin/sandbox-exec") and run(["/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)", "/usr/bin/true"]) == 0
    if platform == "linux":
        bwrap, socat = which("bwrap"), which("socat")
        if not (bwrap and socat):
            return False
        return run([bwrap, "--unshare-user", "--unshare-pid", "--unshare-net", "--ro-bind", "/", "/", "--dev", "/dev", "true"]) == 0
    return False


# What the planted process is read with. It prints `seen` or `hidden` only after it really tried the read: any other failure ends it with no answer, which closes the gate. macOS: `sysctl` KERN_PROCARGS2 gives a
# process's arguments and environment; Linux: `/proc/<pid>/environ`. A refusal (EPERM, EACCES) or an answer without the planted value is `hidden`.
_PEER_READER = r"""
import errno, sys
pid, mark = int(sys.argv[1]), sys.argv[2].encode()
REFUSED = (errno.EPERM, errno.EACCES)
got = b""
if sys.platform == "darwin":
    import ctypes
    libc = ctypes.CDLL(None, use_errno=True)
    mib, size = (ctypes.c_int * 3)(1, 49, pid), ctypes.c_size_t(0)      # CTL_KERN, KERN_PROCARGS2
    if libc.sysctl(mib, 3, None, ctypes.byref(size), None, 0) == 0:
        room = ctypes.create_string_buffer(size.value)
        if libc.sysctl(mib, 3, room, ctypes.byref(size), None, 0) == 0:
            got = room.raw[:size.value]
        elif ctypes.get_errno() not in REFUSED:
            sys.exit(2)
    elif ctypes.get_errno() not in REFUSED:
        sys.exit(2)
else:
    try:
        with open("/proc/%d/environ" % pid, "rb") as handle:
            got = handle.read()
    except OSError as error:
        if error.errno not in REFUSED:
            sys.exit(2)
print("seen" if mark in got else "hidden")
"""
_PEER_NAME = "SUTRA_PLANTED_PROBE"
_PEERS: dict[tuple, tuple[bool, float]] = {}      # as `_ACCEPTS`: an answer stands for a while only


def _weakest_sandbox(platform: str, which: Callable[[str], Optional[str]]) -> Optional[list]:
    """The argv prefix of the loosest sandbox of the platform's backend: macOS `sandbox-exec` with a profile that allows everything; Linux `bwrap` in a user namespace over the whole disk, no other namespace.
    The program's own sandbox only takes away from this, so what is hidden here is hidden from its shell. (It can also take away more, which this cannot see: the answer is then a cautious no.)"""
    if platform == "darwin":
        return ["/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)"]
    if platform == "linux" and (bwrap := which("bwrap")):
        return [bwrap, "--unshare-user", "--ro-bind", "/", "/", "--dev", "/dev"]
    return None


def _probe_peers(platform: str, run: Capture, which: Callable[[str], Optional[str]], python: str) -> bool:
    wrapper = _weakest_sandbox(platform, which)
    if wrapper is None:
        return False
    mark = secrets.token_hex(16)
    planted = subprocess.Popen([python, "-I", "-c", "import sys; sys.stdin.read()"], env={_PEER_NAME: mark}, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)      # lives until its input closes
    try:
        read = [python, "-I", "-c", _PEER_READER, str(planted.pid), mark]
        if run(read, None).strip() != "seen":          # the control: a reader outside any sandbox must see it, or "hidden" inside would prove nothing
            return False
        inside = run([*wrapper, *read], None).strip()
        return inside == "hidden" and planted.poll() is None
    finally:
        planted.kill()
        planted.communicate()


def peers_hidden(platform: str, run: Capture = _capture, which: Callable[[str], Optional[str]] = shutil.which, python: str = "") -> bool:
    """Is the environment of a process outside the sandbox hidden from a sandboxed program here? True only when it was shown: a process with a made-up value in its environment is started, a reader outside any
    sandbox sees the value, and the same reader inside the loosest sandbox of the platform (`_weakest_sandbox`) runs and does not. Anything else is False. Remembered for a while (`_STANDS_S`). Never raises."""
    try:
        mark = (platform, python or sys.executable, run, which)
        with _KNOWS_LOCK:
            kept = _PEERS.get(mark)
        if kept is not None and _now() - kept[1] < _STANDS_S[kept[0]]:
            return kept[0]
        answer = _probe_peers(platform, run, which, python or sys.executable)
        with _KNOWS_LOCK:
            _PEERS.pop(mark, None)
            _PEERS[mark] = (answer, _now())
            while len(_PEERS) > _KNOWS_KEPT:
                _PEERS.pop(next(iter(_PEERS)), None)
        return answer
    except Exception:                                   # noqa: BLE001  (any doubt is the closed value)
        log.warning("whether a sandboxed program can read another process's environment could not be checked", exc_info=True)
        return False


def facts_from_host(*, exe: str = "", keys: tuple[str, ...] = (), environ: Optional[Mapping[str, str]] = None, platform: Optional[str] = None,
                    run: Runner = _run, which: Callable[[str], Optional[str]] = shutil.which, peers: Optional[Callable[[str], bool]] = None,
                    child: Optional[Mapping[str, str]] = None) -> ShellFacts:
    """Looks at the host for one call: the platform, `SUTRA_BUILDER_SHELL`, `J2_SANDBOX`, the backend, the program `exe`, the managed policy places and the server policy and sign-in of a child with the
    environment `child` (`environ` when not given). Never raises: whatever cannot be read is the closed value."""
    env = os.environ if environ is None else environ
    given = env if child is None else child
    plat = "linux" if (platform or sys.platform).startswith("linux") else (platform or sys.platform)
    raw = env.get(ENV_SWITCH)
    killed = switch_is_off(raw)
    if killed:
        with _KNOWS_LOCK:
            first = raw not in _WARNED
            _WARNED.add(raw)
        (log.warning if first else log.debug)("%s=%r is not an on word (%s): no builder gets a shell", ENV_SWITCH, raw, "/".join(ON_WORDS))      # said once per value and process: the gate is asked on every call
    policy = True
    backend = program = hidden = False
    try:
        policy = _managed_policy(plat) or _server_policy(given)
        if not killed:                                  # nothing is started or read for a shell that is off anyway
            backend = backend_starts(plat, run, which)
            hidden = backend and (peers or peers_hidden)(plat)
            program = program_knows(exe, keys)
            if program and hidden and not policy:       # asked last, only when the shell hangs on it
                policy = not sign_in_takes_no_server_policy(exe, given)
    except Exception:                                   # noqa: BLE001  (any doubt is the closed value)
        log.warning("the host could not be inspected for a builder shell", exc_info=True)
        return ShellFacts(platform=plat, killed=True, j2_sandbox=env.get("J2_SANDBOX"))
    return ShellFacts(platform=plat, killed=killed, j2_sandbox=env.get("J2_SANDBOX"), backend=backend, program=program, managed_policy=policy, peers_hidden=hidden)
