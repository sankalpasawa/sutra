"""The sandbox on Windows (D571): is it ready, how a program is started inside it, and the one-time setup.

srt 0.0.83 ships `srt-win.exe` (x64 and arm64) and runs a program as a separate local user, `srt-sandbox`, that a one-time
`windows-install` creates (one UAC prompt). This module is everything Windows-specific that `llm.py` and the vendored `j2.py` need:

  probe          is the sandbox `ready`, does it `need_setup` (srt-win is there, the sandbox user is not), or is it `broken`; read from
                 `srt-win.exe user status` (JSON), cached for PROBE_TTL seconds, never raises
  cmd_line       the one string cmd.exe reads, double quotes only, no shlex: `"python.exe" -I "winwrap.py" "sidecar.json"`; REFUSED (a
                 plain sentence, nothing runs) when a path holds a character cmd.exe reads as a command (CMD_UNSAFE)
  windows_launch the whole launch: the sidecar JSON (argv, environment, folder), the settings file translated for Windows, the argv of
                 the bundled srt; nothing but paths in double quotes reaches the command line, so no value and no secret can
  launch_failure reads srt-win's own refusal (a JSON line with a `code` on stderr, gated on its exit code, or one of two plain-text lines at exit 1: D573) so a sandbox that cannot start
                 is never reported as a failed test
  Setup          the owner's explicit click: runs `<node> srt.mjs windows-install` once in the background (it elevates itself, one UAC
                 prompt), and says in plain words how it ended (`setup_outcome`: every exit code a sentence)

Pure functions take `sys.platform` at call time (tests patch it: the pattern of tests/engine/test_sandbox_runtime.py); the only side effects
are `probe` (one short `srt-win.exe` process), `windows_launch` (a sidecar file) and `Setup` (the install process). Never imported for its side
effects, never run elevated by a test: the tests give `Setup` a fake spawn and `probe` a fake runner.
"""
import json
import logging
import os
import platform
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

__all__ = ["COULD_NOT_START_EXIT", "READY", "NEEDS_SETUP", "BROKEN", "Probe", "probe", "reset_cache", "srt_win_exe", "parse_status", "cmd_refusal", "cmd_line",
           "Launch", "windows_launch", "translate_policy", "deny_roots", "profile_entries", "launch_failure", "SetupOutcome", "setup_outcome", "install_reason", "log_install", "Setup", "spawn_install", "is_windows",
           "builder_note", "WORDS", "PORTABLE_NAMES", "CMD_UNSAFE", "WRAPPER", "SETUP", "SANDBOX_ENV", "UNFENCED_ENV", "UNFENCED_LINE"]

COULD_NOT_START_EXIT = 197      # the exit status of "the sandbox could not start": no test runner uses it (ticket-sandbox-cannot-start); winwrap.py repeats it
READY, NEEDS_SETUP, BROKEN = "ready", "needs_setup", "broken"
WRAPPER = Path(__file__).with_name("winwrap.py")
PROBE_TTL = 30.0                # seconds a probe answer is kept; "Check again" and a finished setup drop it
STATUS_TIMEOUT = 15.0
STALL_AFTER_S = 120.0           # a setup still "running" after this long is most likely waiting for a Windows prompt nobody can approve (D686)
STALL_SENTENCE = ("Still waiting for the Windows permission prompt. If you do not see one, or this account cannot approve it (a standard account), "
                  "ask an administrator of this PC to approve it, or choose \"Run without the sandbox\" in Settings, Engine (runs are then not fenced).")
SETUP_TIMEOUT = 35 * 60.0       # the profile grant may take 30 minutes on a large profile (upstream's own limit), plus the prompt
PROBE_FORMS: tuple[tuple[str, ...], ...] = ((), ("--srt-win",))      # srt-win.exe itself, then through the dispatch argument upstream's packaged binary uses
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)      # 0 off Windows
log = logging.getLogger(__name__)


def builder_note(state: str) -> str:
    """What is true of a builder's commands on Windows in this state of the sandbox (D768): they run in it, and while it is not ready there are none."""
    return "Builders run their commands in the sandbox too." if state == READY else "Builders run no commands on this PC while the sandbox is not ready."


# D574, the owner's switch "run without the sandbox" (Windows, only while the sandbox is not ready): the engine's own bypass is J2_SANDBOX=0 in the ENGINE'S environment,
# which only the launcher of the server sets (`orchestrator/runs.ProcessLauncher`); UNFENCED_ENV is its companion, said once to the engine host so the run's own feed can
# say so. Neither name can come from a task's settings, an `extra` of a test or the server's own environment (`runs.child_environment` drops both).
SANDBOX_ENV = "J2_SANDBOX"
UNFENCED_ENV = "SUTRA_RUN_UNFENCED"
UNFENCED_LINE = "This run was not fenced (you chose this on this PC)."      # the one `system` line a run started this way posts (host/loop.py `_serve`)
# characters cmd.exe reads as a command even inside double quotes (% expands, ^ & | < > ! are its operators and delayed expansion) or as the end of the quote
CMD_UNSAFE = frozenset('%^!&|<>"')
PORTABLE_NAMES = ("LANG", "LC_ALL", "LC_CTYPE", "TZ", "TERM", "PYTHONUTF8", "PYTHONIOENCODING")      # kept from the app's environment; HOME, USERPROFILE, TEMP, ... are the sandbox account's own

WORDS = {
    "ready": "The sandbox is ready on this PC.",
    "needs_setup": "The sandbox needs one-time setup on this PC.",
    "off": "The sandbox is off because J2_SANDBOX=0 is set.",
    "not_allowed": "This PC does not allow it: {why}.",
}


def is_windows() -> bool:
    return sys.platform.startswith("win")


# ---- the probe --------------------------------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class Probe:
    """`state` is READY, NEEDS_SETUP or BROKEN; `reason` says why in plain words (no final period); `setup_possible` is False when setup would not
    help on this PC (the Secondary Logon service is off); `facts` is what the probe read, for the log and the check list."""
    state: str
    reason: str
    setup_possible: bool = False
    facts: Mapping[str, Any] = field(default_factory=dict)


_CACHE: dict[str, tuple[float, Probe]] = {}
_CACHE_LOCK = threading.Lock()
_PROFILE: dict[str, tuple[float, bool]] = {}      # srt-win.exe path -> (when asked, is the profile guarded by srt's own grant)
PROFILE_TTL = 300.0
_LOOPBACK_OK: set[str] = set()      # srt-win.exe paths whose installed loopback mode is the one a test rerun asks for (open): asked once per process
LOOPBACK_MISMATCH_EXIT = 19      # `srt-win wfp verify`: the installed loopback mode is not the one `--allow-loopback` names


def reset_cache() -> None:
    with _CACHE_LOCK:
        _CACHE.clear()
        _LOOPBACK_OK.clear()
        _PROFILE.clear()


def srt_win_exe(srt_dir: Path, package: str, machine: Optional[str] = None) -> Path:
    """Where the bundled srt keeps `srt-win.exe` for this machine: <srt dir>/<package>/vendor/srt-win/<x64|arm64>/srt-win.exe."""
    arch = "arm64" if (machine or platform.machine()).lower() in ("arm64", "aarch64") else "x64"
    return Path(srt_dir) / package / "vendor" / "srt-win" / arch / "srt-win.exe"


def _seclogon(value: Any) -> str:
    """The Secondary Logon service's state as `user status` reports it ("disabled", "missing", "running", ...), "" when it says nothing."""
    state = value.get("state") if isinstance(value, Mapping) else value
    return state.strip().lower() if isinstance(state, str) else ""


def parse_status(text: str, *, form: tuple[str, ...] = ()) -> Optional[Probe]:
    """The Probe `srt-win user status` JSON stands for, or None when `text` is not that JSON. Read: `user.exists` (the sandbox user is there),
    `cred_present` (its saved password is), `seclogon` (the Secondary Logon service the launch needs), `setup_version`."""
    try:
        doc = json.loads(text)
    except ValueError:
        return None
    if not isinstance(doc, dict) or not isinstance(doc.get("user"), dict):
        return None
    user = doc["user"]
    exists, cred, seclogon = user.get("exists") is True, doc.get("cred_present") is True, _seclogon(doc.get("seclogon"))
    facts = {"user_exists": exists, "cred_present": cred, "seclogon": seclogon or None, "setup_version": doc.get("setup_version"), "form": list(form)}
    if seclogon in ("disabled", "missing"):
        return Probe(BROKEN if exists and cred else NEEDS_SETUP, f"the Secondary Logon service is {seclogon} on this PC, and the sandbox needs it",
                     setup_possible=False, facts=facts)
    if exists and cred:
        return Probe(READY, "the sandbox user is set up", False, facts)
    return Probe(NEEDS_SETUP, "the sandbox user is not set up on this PC" if not exists else "the sandbox user's saved password is missing", True, facts)


def _last_line(text: str) -> str:
    return next((x.strip() for x in reversed((text or "").splitlines()) if x.strip()), "")


_ERROR_LINE = re.compile(r"^(?:Uncaught )?[A-Za-z]*(?:Error|Exception)\b[:\]]")                  # node's `Error: ...`, `TypeError [ERR_X]: ...`
_NOISE_LINE = re.compile(r"^(?:at\s|Node\.js v\d|\^+$|throw\b|file:///|node:internal)")         # a stack frame, node's version banner, the caret


def install_reason(text: str) -> str:
    """The line of the install's output that says why it failed: the first `...Error: ...` line (node prints the stack and its own version
    after it, so the last line is often `Node.js v22.x`), else the last line that is not a stack frame or that banner, else ""."""
    lines = [x.strip() for x in (text or "").splitlines() if x.strip()]
    found = next((x for x in lines if _ERROR_LINE.match(x)), None)
    if found is None:
        found = next((x for x in reversed(lines) if not _NOISE_LINE.match(x)), "")
    return found


def probe(exe: Optional[Path], *, runner: Callable[..., Any] = subprocess.run, force: bool = False, clock: Callable[[], float] = time.monotonic) -> Probe:
    """Ask `srt-win.exe user status`. READY / NEEDS_SETUP from its JSON; BROKEN when srt-win is missing, cannot start, does not answer in
    STATUS_TIMEOUT seconds, exits non-zero or prints something else. Kept PROBE_TTL seconds per exe unless `force`. Never raises."""
    key = str(exe)
    with _CACHE_LOCK:
        hit = _CACHE.get(key)
    if hit is not None and not force and clock() - hit[0] < PROBE_TTL:
        return hit[1]
    result = _probe(exe, runner)
    with _CACHE_LOCK:
        _CACHE[key] = (clock(), result)
    return result


def _probe(exe: Optional[Path], runner: Callable[..., Any]) -> Probe:
    if exe is None or not Path(exe).is_file():
        return Probe(BROKEN, f"srt-win.exe is missing from this copy of Sutra Pro ({exe})", False, {"srt_win": str(exe)})
    failure = ""
    for form in PROBE_FORMS:
        try:
            done = runner([str(exe), *form, "user", "status"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                          timeout=STATUS_TIMEOUT, creationflags=NO_WINDOW)
        except subprocess.TimeoutExpired:
            return Probe(BROKEN, f"srt-win.exe did not answer within {STATUS_TIMEOUT:g} seconds", False, {"srt_win": str(exe)})
        except OSError as exc:
            return Probe(BROKEN, f"srt-win.exe could not be started ({exc.strerror or exc})", False, {"srt_win": str(exe)})
        if done.returncode == 0 and (got := parse_status(done.stdout or "", form=form)) is not None:
            if got.state == READY and (hint := loopback_mismatch(exe, form, runner)):      # the sandbox user is there, but its network rules are the old ones
                return Probe(NEEDS_SETUP, "the sandbox was set up before a test rerun could open a server on this PC, so it needs its setup once more"
                             f" ({hint})", True, {**got.facts, "srt_win": str(exe), "loopback_mismatch": True})
            return Probe(got.state, got.reason, got.setup_possible, {**got.facts, "srt_win": str(exe)})
        failure = (f"srt-win.exe user status exited {done.returncode}" + (f" ({_last_line(done.stderr)[:160]})" if _last_line(done.stderr) else "")
                   if done.returncode != 0 else "srt-win.exe user status printed something that is not its status")
    return Probe(BROKEN, failure, False, {"srt_win": str(exe)})


def profile_guarded(exe: Optional[Path], runner: Callable[..., Any] = subprocess.run, clock: Callable[[], float] = time.monotonic) -> bool:
    """D681: is the profile guarded by srt's own grant? `srt-win profile status` says `state: "current"` for this profile (`same_profile`), with
    its exclusions listed and nothing `unprotected`, `not_granted` or `unverifiable`. Then the sandbox account reads only the granted tool folders.
    Any doubt (no srt-win, no answer, another state) is False, and the old denial of `~` stays. Kept PROFILE_TTL seconds per exe. Never raises."""
    if exe is None or not Path(exe).is_file():
        return False
    key = str(exe)
    with _CACHE_LOCK:
        hit = _PROFILE.get(key)
    if hit is not None and clock() - hit[0] < PROFILE_TTL:
        return hit[1]
    guarded = False
    for form in PROBE_FORMS:
        try:
            done = runner([str(exe), *form, "profile", "status"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                          timeout=STATUS_TIMEOUT, creationflags=NO_WINDOW)
        except (subprocess.TimeoutExpired, OSError):
            break
        if done.returncode != 0:
            continue
        try:
            doc = json.loads(next((x for x in (done.stdout or "").splitlines() if x.strip().startswith("{")), ""))
        except ValueError:
            continue
        guarded = (isinstance(doc, dict) and doc.get("state") == "current" and doc.get("same_profile") is True and bool(doc.get("exclusions"))
                   and not any(doc.get(k) for k in ("unprotected", "not_granted", "unverifiable")))
        break
    with _CACHE_LOCK:
        _PROFILE[key] = (clock(), guarded)
    return guarded


def loopback_mismatch(exe: Path, form: tuple[str, ...], runner: Callable[..., Any]) -> str:
    """P160 (D637) sets `network.allowLocalBinding` for a test rerun, so srt refuses every launch on a PC whose network rules were installed with
    loopback closed (`windows-install` without `--allow-loopback`, as this app ran it before D680). `srt-win wfp verify --allow-loopback` compares
    the installed mode first, needs no elevation, and exits LOOPBACK_MISMATCH_EXIT with `allow_loopback_mismatch: true` when they differ: then
    the hint it gives, else "". When the modes match it goes on to probe as the sandbox user; that is not waited for (a timeout means the
    comparison passed). A match is remembered for the process, so the probe is made once."""
    key = str(exe)
    if key in _LOOPBACK_OK:
        return ""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:      # the target the probe connects to: a listener of our own on loopback
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        try:
            done = runner([str(exe), *form, "wfp", "verify", "--allow-loopback", "--target", f"127.0.0.1:{listener.getsockname()[1]}"],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=STATUS_TIMEOUT, creationflags=NO_WINDOW)
        except (subprocess.TimeoutExpired, OSError):
            done = None
    if done is not None and done.returncode == LOOPBACK_MISMATCH_EXIT:
        for line in (done.stdout or "").splitlines():
            try:
                doc = json.loads(line)
            except ValueError:
                continue
            if isinstance(doc, dict) and doc.get("allow_loopback_mismatch") is True:
                return str(doc.get("hint") or "its network rules keep local servers closed")[:300]
    _LOOPBACK_OK.add(key)
    return ""


# ---- the command line cmd.exe reads -----------------------------------------------------------------------------------------------

def cmd_refusal(paths: Iterable[str]) -> str:
    """"" when every path may sit in double quotes on the line cmd.exe /d /s /c reads; else the plain sentence that says which path holds what
    (a character of CMD_UNSAFE, a control character, or a trailing backslash that would swallow the closing quote). Spaces and non-ASCII are fine."""
    for p in paths:
        bad = sorted({c for c in p if c in CMD_UNSAFE or ord(c) < 32})
        if p.endswith("\\"):
            bad.append("a final \\")
        if not p:
            bad = ["nothing"]
        if bad:
            return (f"the sandbox was not started: the path {p or '(empty)'} holds {' '.join(bad)}, which Windows' command shell reads as a command, "
                    "not as a name; use a folder without it")
    return ""


def cmd_line(python: str, wrapper: str, sidecar: str) -> str:
    """`"python.exe" -I "winwrap.py" "sidecar.json"`: the whole command line cmd.exe /d /s /c is given. Double quotes only, no shlex. Call
    `cmd_refusal` on the three paths first (`windows_launch` does)."""
    return " ".join([f'"{python}"', "-I", f'"{wrapper}"', f'"{sidecar}"'])


# ---- the launch -------------------------------------------------------------------------------------------------------------------

@dataclass
class Launch:
    """What `subprocess.run` gets: `argv` and `env` (None: the caller's own), the files to delete afterwards, and `refused` (a plain sentence:
    when set the program is never started)."""
    argv: list[str]
    env: Optional[dict[str, str]] = None
    cleanup: list[str] = field(default_factory=list)
    refused: str = ""


def python_homes(extra: Iterable[str] = ()) -> list[str]:
    """Where the Python that runs the wrapper lives (the app's bundled one sits under the profile, which the sandbox account cannot read
    unless the policy allows it): its prefixes and its own folder, each once."""
    found = [sys.prefix, sys.base_prefix, getattr(sys, "exec_prefix", ""), getattr(sys, "base_exec_prefix", ""),
             os.path.dirname(sys.executable or ""), *extra]
    return list(dict.fromkeys(p for p in found if p))


def _posix_only(path: str) -> bool:
    return path.startswith("/") and not path.startswith("//")


FILE_ATTRIBUTE_SYSTEM, FILE_ATTRIBUTE_REPARSE_POINT = 0x4, 0x400


def profile_entries(home: str) -> list[str]:
    """What sits directly inside the profile folder `home`: its folders and files, sorted, without reparse points (junctions such as `Application Data` point at
    folders that are listed under their own names) and without system files (`NTUSER.DAT` and its logs, which Windows holds). Empty when `home` cannot be listed."""
    found = []
    try:
        with os.scandir(home) as entries:
            for entry in entries:
                try:
                    attributes = getattr(entry.stat(follow_symlinks=False), "st_file_attributes", 0)
                    if entry.is_symlink() or attributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_SYSTEM):
                        continue
                except OSError:
                    continue
                found.append(entry.path)
    except OSError:
        return []
    return sorted(found)


def deny_roots(deny: Iterable[str], home: Optional[str] = None) -> list[str]:
    """The folders srt-win is asked to deny reading, for a policy that denies `~` (D573). srt-win makes a denied folder safe against being renamed away by also
    denying FILE_DELETE_CHILD on its PARENT, and that needs the right to change the access rights of the parent: `C:\\Users` for `~`, which only an elevated
    administrator has (a run as a standard user, or as an administrator whose process is not elevated, failed with "srt-win: deny_fdc '\\\\?\\C:\\Users' ...
    WIN32_ERROR=0x00000005" and exit 1). So `~` is asked as what is directly in it, whose parent is the profile folder the user owns: the same denial, with the
    same exceptions (the allowRead entries below a denied folder still win), in a form every user can make. An empty or unreadable profile folder keeps `~`."""
    home = home or os.path.expanduser("~")
    same = lambda a, b: os.path.normcase(os.path.normpath(a)) == os.path.normcase(os.path.normpath(b))  # noqa: E731
    out: list[str] = []
    for path in (str(p) for p in deny):
        if path.rstrip("/\\") == "~" or same(path, home):
            out.extend(profile_entries(home) or [path])
        else:
            out.append(path)
    return list(dict.fromkeys(out))


def translate_policy(settings: Mapping[str, Any], *, reads: Iterable[str] = (), home: Optional[str] = None, home_guarded: bool = False) -> dict[str, Any]:
    """The shared settings schema, fixed for Windows: the POSIX-only write denials (/tmp/claude) are dropped (no such path), and the files and
    folders the sandboxed Python needs (its home, the wrapper, the sidecar: `reads`) are allowed to be read next to what the plan allows, when
    the policy denies reading the home folder (the allow-list form: `denyRead: ["~"]` plus allowRead, as on macOS and Linux), and the denial of `~`
    is made of what is inside it (`deny_roots`, `home` is the profile folder: the user's own unless a test names one).
    D681: with `home_guarded` (srt's own profile grant is current: `profile_guarded`) the denial of `~` is left out. The sandbox account is a
    user of its own, which reads nothing of the profile but the tool folders `windows-install` granted, and srt keeps the secret folders out of
    those; denying `~` again made srt-win walk the whole profile on every launch (minutes on a real profile).
    D712: `network.allowLocalBinding` is true in EVERY Windows launch. The setup installs the network rules with loopback open (D680) and srt refuses a launch whose
    setting differs from what is installed, so a real run or a package install that said closed was refused ("WFP filters ... do not match network.allowLocalBinding"),
    as was the CI check. Only a test rerun said open (D637). Everything beyond this computer stays closed; what changes is that a program in the sandbox may now
    reach a server on 127.0.0.1, as a test rerun already could."""
    fs = dict(settings.get("filesystem") or {})
    fs["denyWrite"] = [p for p in fs.get("denyWrite") or [] if not _posix_only(str(p))]
    if home_guarded and fs.get("denyRead"):
        own = home or os.path.expanduser("~")
        fs["denyRead"] = [p for p in fs["denyRead"] if not (str(p).rstrip("/\\") == "~" or
                                                              os.path.normcase(os.path.normpath(str(p))) == os.path.normcase(os.path.normpath(own)))]
    if fs.get("denyRead") or home_guarded:      # D681 fix: with the denial of `~` left out, what the wrapper needs is still granted, or the sandbox user cannot read it
        fs["allowRead"] = list(dict.fromkeys([*(fs.get("allowRead") or []), *reads]))
    if fs.get("denyRead"):
        fs["denyRead"] = deny_roots(fs["denyRead"], home)
    return {**settings, "network": {**(settings.get("network") or {}), "allowLocalBinding": True}, "filesystem": fs}


def system_tool(name: str) -> str:
    return os.path.join(os.environ.get("SystemRoot") or r"C:\Windows", "System32", name)


_USER_SID: list[str] = []


def user_sid() -> str:
    """The security id of the user this process runs as ("" when Windows does not say), asked once."""
    if not _USER_SID:
        try:
            said = subprocess.run([system_tool("whoami.exe"), "/user", "/fo", "csv", "/nh"], capture_output=True, text=True, errors="replace", timeout=15,
                                  stdin=subprocess.DEVNULL).stdout
        except (OSError, subprocess.SubprocessError):
            return ""
        found = re.search(r"S-1-[0-9-]+", said or "")
        if not found:
            return ""
        _USER_SID.append(found.group(0))
    return _USER_SID[0]


OWNER_RIGHTS = "S-1-3-4"      # Windows' name for "whoever owns the file", the same in every language


def keep_owner(folders: Iterable[str]) -> list[str]:
    """D767: the folders of `folders` (what a launch may write) in which this user keeps full rights on whatever is made there next. A run's folder is private (mode
    0700), which on Windows means "the owner of each file", and the owner of a file the sandbox writes is the sandbox account: the app could not read a
    run's results, copy them or delete them. The right goes to the user who owns the folder already, so the sandbox account gets nothing by it.
    The folder also keeps the rights it has and takes no new ones from above (/inheritance:d): where srt's own profile grant is not in force the home folder is
    denied to the sandbox account for the launch (D573), that denial reached into the run's folder, and Windows refused every private folder there.
    Whoever makes a file there has full rights on it ("owner rights"), as in a folder of mode 0700. The sandbox account has "modify" from srt, which leaves out setting access rights,
    and Windows then refuses to make a private folder (Python's `os.mkdir(path, 0o700)`, access denied). `tempfile.mkdtemp` takes that for a name already in use and tries the next one
    without end: pip stood still for its whole time limit, silent, on one busy core, in every writable folder not below a 0700 one.
    A folder whose rights cannot be changed (no such folder, a disk without rights) is left as it is: the launch is not refused for it."""
    sid, kept = user_sid(), []
    for folder in dict.fromkeys(str(x) for x in folders):
        if not sid or not os.path.isdir(folder):
            continue
        try:
            done = subprocess.run([system_tool("icacls.exe"), folder, "/grant", f"*{sid}:(OI)(CI)F", f"*{OWNER_RIGHTS}:(OI)(CI)F", "/inheritance:d", "/Q"], capture_output=True, timeout=60, stdin=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError):
            continue
        if done.returncode == 0:
            kept.append(folder)
    if len(kept) < len(set(folders)):
        log.warning("the sandbox's files in %d of %d folder(s) may stay unreadable to this user", len(set(folders)) - len(kept), len(set(folders)))
    return kept


SANDBOX_GROUP = "sandbox-runtime-users"      # the group srt's setup puts its account in
_PASSED: set[str] = set()


def let_pass(folders: Iterable[str], home: Optional[str] = None) -> list[str]:
    """D768: every folder between the profile folder and one of `folders` may be passed by the sandbox account: it can ask what the folder is (its attributes), not list it nor read
    anything in it. A run's folders are private all the way down, and a program that looks at the folders above its own, as git does to make one and PowerShell does to start
    in one, was refused: `git clone` ended "unable to create directory", and PowerShell started in C:\\. Each is changed once by a process, and keeps the right; it is of that folder alone, not inherited."""
    own, passed = os.path.normcase(os.path.realpath(home or os.path.expanduser("~"))), []
    for folder in folders:
        parent = os.path.dirname(os.path.realpath(str(folder)))
        while os.path.normcase(parent).startswith(own + os.sep):
            key = os.path.normcase(parent)
            if key not in _PASSED:
                try:
                    done = subprocess.run([system_tool("icacls.exe"), parent, "/grant", f"{SANDBOX_GROUP}:(RA,X,RC,S)", "/Q"], capture_output=True, timeout=30, stdin=subprocess.DEVNULL)
                except (OSError, subprocess.SubprocessError):
                    break
                if done.returncode:
                    break
                _PASSED.add(key)
                passed.append(parent)
            parent = os.path.dirname(parent)
    return passed


def may_change_rights(path: str) -> bool:
    """Whether this user may change the access rights of a file or folder (Windows is asked to open it for that, and nothing is changed)."""
    import ctypes
    if not hasattr(ctypes, "WinDLL"):      # not Windows: nothing to ask
        return True
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)      # type: ignore[attr-defined]
    kernel.CreateFileW.restype, kernel.CreateFileW.argtypes = ctypes.c_void_p, [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p,
                                                                              ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p]
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    write_dac, share_all, open_existing, backup_semantics = 0x40000, 0x7, 3, 0x02000000
    handle = kernel.CreateFileW(path, write_dac, share_all, None, open_existing, backup_semantics, None)
    if handle in (None, ctypes.c_void_p(-1).value):
        return False
    kernel.CloseHandle(handle)
    return True


def askable_reads(reads: Iterable[str], home: Optional[str] = None) -> list[str]:
    """D767: the folders of `allowRead` srt-win is asked to open to the sandbox account: not one outside the profile whose rights this user may not change. srt-win
    refuses the whole launch for a single such folder, and there is nothing to ask: what belongs to the system there (a Python or an app installed for all users)
    Windows already lets every account read. Leaving a folder out opens nothing; one the account cannot read after all fails in the program, by name.
    Inside the profile every folder is still asked for, so a refusal there is said as before."""
    own = os.path.normcase(os.path.realpath(home or os.path.expanduser("~")))

    def asked(path: str) -> bool:
        real = os.path.normcase(os.path.realpath(path))
        return real == own or real.startswith(own + os.sep) or not os.path.exists(path) or may_change_rights(path)
    kept, left = [], []
    for path in reads:
        (kept if asked(path) else left).append(path)
    if left:      # readable to every account, as a rule; when one is not, the program fails and this line says why
        log.info("not asked to open to the sandbox, as Windows alone may change them: %s", ", ".join(left))
    return kept


def windows_launch(prefix: list[str], conf: str, run: list[str], extra: Optional[Mapping[str, str]], *, cwd: str, scratch: str,
                   base_env: Mapping[str, str], python: Optional[str] = None, wrapper: Optional[str] = None, home_guarded: bool = False) -> Launch:
    """The launch of `run` (the program and its arguments) in the sandbox on Windows. `prefix` is the argv of the bundled srt, `conf` its
    settings file (rewritten here for Windows), `extra` the plan's settings and secret-file paths, `cwd` where the program starts, `scratch` the
    folder the sidecar is made in, `base_env` the environment srt itself starts with (never the program's). The program's argv and
    environment go in the sidecar; `-c` carries only `cmd_line`. A path cmd.exe would read as a command gives `Launch(..., refused=<sentence>)`
    and nothing is written."""
    python, wrapper = python or sys.executable, wrapper or str(WRAPPER)
    if why := cmd_refusal([python, wrapper, scratch]):
        return Launch([], refused=why)
    fd, sidecar = tempfile.mkstemp(prefix=".sandbox-", suffix=".json", dir=scratch)
    try:
        if why := cmd_refusal([sidecar]):
            raise ValueError(why)
        env = {n: base_env[n] for n in PORTABLE_NAMES if n in base_env}
        env.update({str(k): str(v) for k, v in (extra or {}).items()})
        with open(conf, encoding="utf-8") as f:
            settings = json.load(f)
        writes = [str(p) for p in (settings.get("filesystem") or {}).get("allowWrite") or []]
        if is_windows():      # D767: the user keeps rights on what the sandbox writes, and the wrapper hands back what a program made private
            keep_owner(writes)
            let_pass([*writes, cwd])
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"v": 1, "argv": [str(x) for x in run], "env": env, "cwd": cwd, "hand_back": writes}, f, ensure_ascii=False)
        policy = translate_policy(settings, reads=python_homes([wrapper, sidecar]), home_guarded=home_guarded)
        if is_windows() and policy["filesystem"].get("allowRead"):      # D767
            policy["filesystem"]["allowRead"] = askable_reads(policy["filesystem"]["allowRead"])
        with open(conf, "w", encoding="utf-8") as f:
            json.dump(policy, f)
    except (OSError, ValueError) as exc:
        try:
            os.unlink(sidecar)
        except OSError:
            pass
        return Launch([], refused=str(exc))
    return Launch([*prefix, "-s", conf, "-c", cmd_line(python, wrapper, sidecar)], dict(base_env), [sidecar])


NO_PYTHON_EXIT = 103      # what a venv's python.exe exits with when it cannot open the Python it was made from
OWN_LINES = ("the sandbox runtime cannot start:", "sutra-sandbox-wrapper:")      # what `llm.refusal_cmd` and winwrap.py print before they exit COULD_NOT_START_EXIT
# srt-win's own refusals: a JSON line `{"code": ...}` on stderr, and an exit status of its own. Both must agree, so a program that happens
# to exit 18 is never taken for srt-win (upstream: "gate on the srt-win exit code before parsing").
LAUNCH_FAILURES: dict[str, tuple[tuple[int, ...], str]] = {
    "mapped_drive_cwd": ((16,), "the run folder is on a mapped network drive, which the sandbox cannot start in"),
    "seclogon_disabled": ((18,), "the Secondary Logon service is turned off on this PC, and the sandbox needs it"),
    "wfp_loopback_mismatch": ((19,), "this PC's sandbox was set up with a different loopback setting than the one asked for"),
    "kept_grants_in_use": ((22,), "another sandboxed program is still using folders this run needs"),
    "profile_grant_blocked_by_session": ((24,), "another sandboxed program is running while the profile access is being changed"),
    "profile_operation_in_progress": ((25,), "the sandbox is busy changing access to this PC's profile; try again in a few minutes"),
    "session_ended": ((26,), "the sandbox session ended before the program started"),
}


# srt-win's and srt's plain-text refusals, seen on GitHub's Windows runners (D573): they carry no code, and the exit status is the generic 1. A line that starts
# with one of these prefixes, at exit status 1, is the sandbox refusing to start (a standard user whose launch needs a change of access rights to a folder it does
# not own: "5 of 8 path(s) could not be granted"; a user who is not the interactive one: "WFP egress fence could not be verified"; no loopback port to check the fence
# with: "verifyWindowsWfpEgress: could not bind a loopback listener", seen once on a windows-11-arm runner, 2026-12-10). A program's own exit 1 stays its own.
REFUSAL_PREFIXES: tuple[tuple[str, str], ...] = (
    ("srt-win: error: ", "Windows would not let the sandbox change who may read folders this run needs"),
    ("Error: The session would grant a path that reaches one excluded", "the run asked to read a place in your profile the sandbox keeps locked"),      # D859: srt's profile_exclusion_read_grant, in its CLI's words
    ("Error: WFP egress fence could not be verified", "the sandbox could not check its network fence on this PC"),
    ("Error: verifyWindowsWfpEgress: ", "the sandbox could not prepare the check of its network fence on this PC"),      # srt's own check found no free port outside the proxy's range (D462 S3)
    ("Error: WFP filters under sublayer", "the sandbox was set up before a test rerun could open a server on this PC; run its setup once more in Settings"),      # D680: loopback closed, P160 asks it open
)


def launch_failure(returncode: Optional[int], stderr: str) -> str:
    """The plain sentence for a launch srt-win itself refused (so the program never ran), or "" when it did not (the program's own failure, or a
    pass). Reads the JSON lines of `stderr` that carry a `code` and takes one only when the exit status is one that code is known to give;
    the stand-in `refusal_cmd` and the wrapper's own COULD_NOT_START_EXIT are the same signal: the sandbox could not start."""
    if returncode == COULD_NOT_START_EXIT:      # only with a line the stand-in or the wrapper itself writes: a program that happens to exit 197 is its own
        line = next((x.strip() for x in (stderr or "").splitlines() if x.strip().startswith(OWN_LINES)), "")
        if line:
            return line
    if returncode == NO_PYTHON_EXIT and (stderr or "").lstrip().startswith("No Python at"):      # D767: Windows' launcher of an environment, before any program ran
        return ("the sandbox could not start: the Python this environment was made from cannot be started by the sandbox's Windows account (the Microsoft Store's "
                "Python belongs to one user); use a Python from python.org or uv")
    if returncode == 1:      # srt-win's and srt's own errors have no code; they print one line that starts as below, and exit 1
        for line in (x.strip() for x in (stderr or "").splitlines()):
            for prefix, plain in REFUSAL_PREFIXES:
                if line.startswith(prefix):
                    said = (line[len("srt-win: error: "):] if prefix.startswith("srt-win") else line[len("Error: "):]).rstrip(".")
                    return f"the sandbox could not start: {plain} ({said if len(said) <= 200 else '...' + said[-197:]})"      # the reason is at the end of a long line
    for line in (stderr or "").splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            doc = json.loads(line)
        except ValueError:
            continue
        code = doc.get("code") if isinstance(doc, dict) else None
        known = LAUNCH_FAILURES.get(code) if isinstance(code, str) else None
        if known and returncode in known[0]:
            return known[1]
    return ""


# ---- the one-time setup -----------------------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class SetupOutcome:
    """How a setup ended: `phase` is "done", "cancelled", "blocked" (this PC does not allow it) or "failed"; `sentence` is what the owner reads."""
    phase: str
    sentence: str
    exit: Optional[int] = None


_BLOCKED = {
    12: "Windows refused to add the network rules the sandbox needs",
    14: "Windows would not create the local sandbox user",
    17: "Windows would not finish the sandbox user's rights",
    18: "the Secondary Logon service is turned off, and the sandbox needs it",
}
# the words of the node CLI's `Error: <message>` (exit 1), which carry srt-win's code names; matched as plain text, case-insensitively
_BLOCKED_WORDS = {"install_wfp_failed": 12, "install_user_failed": 14, "install_ambient_failed": 17, "seclogon_disabled": 18}
CANCELLED = "Setup was cancelled at the Windows prompt. Nothing was changed on this PC."
CONFLICT = "A different sandbox setup already exists on this PC, so this one was not applied. Ask whoever set up this PC, or remove the old setup first."


def setup_outcome(returncode: Optional[int], stderr: str = "", *, error: str = "", timed_out: bool = False) -> SetupOutcome:
    """Every way `windows-install` ends, in plain words. Exit 0 is done; 2 (the node CLI) and 10 (srt-win) are the prompt cancelled; 12, 14, 17 and
    18 are "this PC does not allow it" (a work or school PC often blocks them); 13 is another setup in the way; exit 1 is the CLI's `Error:`
    line, read for srt-win's code names; anything else is said with its number and the line that says why (`install_reason`)."""
    if timed_out:
        return SetupOutcome("failed", "Setup was still running after 35 minutes and was stopped.")
    if error:
        return SetupOutcome("failed", f"Setup could not start: {error}.")
    if returncode == 0:
        return SetupOutcome("done", "The sandbox is set up. Windows asked for permission once and will not ask again.", 0)
    if returncode in (2, 10):
        return SetupOutcome("cancelled", CANCELLED, returncode)
    code = returncode if returncode in _BLOCKED else next((c for w, c in _BLOCKED_WORDS.items() if w in (stderr or "").lower()), None)
    if code is not None:
        return SetupOutcome("blocked", WORDS["not_allowed"].format(why=_BLOCKED[code]) + (" A work or school PC often blocks this." if code in (12, 18) else ""),
                            returncode)
    if returncode == 13 or "install_config_conflict" in (stderr or "").lower():
        return SetupOutcome("failed", CONFLICT, returncode)
    why = install_reason(stderr)[:400].rstrip(".")
    return SetupOutcome("failed", f"Setup did not finish (exit {returncode})" + (f": {why}" if why else "") + ". The full output is in server.log.",
                        returncode)


def spawn_install(argv: list[str], env: Mapping[str, str], timeout: float) -> tuple[Optional[int], str, str, bool]:
    """Run the install and wait: (exit status, its output, the OS error or "", timed out). Never raises. The only place the install
    starts; tests replace it. Its whole output, stdout and stderr, goes to server.log; the output returned is stderr then stdout, so the
    reason `setup_outcome` shows is read from all of it."""
    try:
        done = subprocess.run(argv, env=dict(env), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout,
                              stdin=subprocess.DEVNULL, creationflags=NO_WINDOW)
    except subprocess.TimeoutExpired as exc:
        log_install(None, _text(exc.stdout), _text(exc.stderr), note=f"stopped after {timeout:.0f} s")
        return None, "", "", True
    except OSError as exc:
        log.warning("sandbox setup could not start %s: %s", argv, exc)
        return None, "", exc.strerror or str(exc), False
    log_install(done.returncode, done.stdout or "", done.stderr or "")
    return done.returncode, "\n".join(x for x in (done.stderr or "", done.stdout or "") if x), "", False


def _text(value: Any) -> str:
    return value.decode("utf-8", "replace") if isinstance(value, bytes) else (value or "")


def log_install(code: Optional[int], stdout: str, stderr: str, *, note: str = "") -> None:
    """Every line the install printed, in server.log: INFO when it was done, WARNING otherwise."""
    level = logging.INFO if code == 0 else logging.WARNING
    log.log(level, "sandbox setup (windows-install) ended: exit %s%s\n--- stdout ---\n%s\n--- stderr ---\n%s", code, f" ({note})" if note else "",
            stdout.rstrip() or "(nothing)", stderr.rstrip() or "(nothing)")


class Setup:
    """The setup, one at a time, on the owner's explicit click: `start` runs it in a background thread and `snapshot` says where it is
    (phase "idle", "running", then the outcome's). The server never waits on it and never starts it by itself."""

    def __init__(self, spawn: Optional[Callable[..., tuple[Optional[int], str, str, bool]]] = None, clock: Callable[[], float] = time.monotonic) -> None:
        self._spawn, self._clock, self._began = spawn, clock, 0.0
        self._lock = threading.Lock()
        self._snap: dict[str, Any] = {"phase": "idle", "sentence": None, "exit": None}
        self._thread: Optional[threading.Thread] = None

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            snap = dict(self._snap)
            if snap["phase"] == "running" and self._clock() - self._began > STALL_AFTER_S:     # D711: say what to do, rather than "Setting up..." for 35 minutes
                snap["sentence"] = STALL_SENTENCE
            return snap

    def start(self, argv: list[str], env: Mapping[str, str], done: Optional[Callable[[SetupOutcome], None]] = None) -> bool:
        """False when a setup is already running (nothing is started); else the thread is started and True is returned."""
        with self._lock:
            if self._snap["phase"] == "running":
                return False
            self._began = self._clock()
            self._snap = {"phase": "running", "sentence": "Setting up the sandbox. Windows will ask for permission once; this can take a few minutes.", "exit": None}
            self._thread = threading.Thread(target=self._run, args=(list(argv), dict(env), done), name="sandbox-setup", daemon=True)
        self._thread.start()
        return True

    def _run(self, argv: list[str], env: dict[str, str], done: Optional[Callable[[SetupOutcome], None]]) -> None:
        try:
            code, tail, error, timed_out = (self._spawn or spawn_install)(argv, env, SETUP_TIMEOUT)
            outcome = setup_outcome(code, tail, error=error, timed_out=timed_out)
        except Exception as exc:  # noqa: BLE001  (a thread must always end in an outcome the owner can read)
            outcome = SetupOutcome("failed", f"Setup stopped by an error: {type(exc).__name__}.")
        reset_cache()
        if done is not None:      # what the owner's answer or this PC's refusal means is kept BEFORE the ending is shown: a read that sees "cancelled" sees "Not now" too
            try:
                done(outcome)
            except Exception:  # noqa: BLE001
                pass
        with self._lock:
            self._snap = {"phase": outcome.phase, "sentence": outcome.sentence, "exit": outcome.exit}

    def wait(self, timeout: Optional[float] = None) -> None:
        """Join the setup thread (tests)."""
        thread = self._thread
        if thread is not None:
            thread.join(timeout)


SETUP = Setup()
