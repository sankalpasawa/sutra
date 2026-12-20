#!/usr/bin/env python3
"""The Windows sandbox, proved on a real Windows machine (D573): the `windows-sandbox` job of sutra-pro-ci runs this.

    python scripts\\windows_sandbox_ci.py --out <folder>        (a GitHub-hosted Windows runner: a throwaway VM with an administrator account)

Every step is an assertion. A step that fails records ONE line (what it was, what it must be) and the run goes on with the steps that do not depend
on it; the exit status is 1 when any step failed. Results and seconds per step go to `<out>/results.json`, a short table to `<out>/summary.md`, the
raw answers (srt-win's own JSON, the server's answers, each check's report, the server logs) next to them; the job uploads the folder whether it passed or not.

  1  GET /api/engine/sandbox on a real server, before setup: win32, needs_setup, setup possible, the plain words, the start-up line
  1b the refusal of a real run, as the engine process of a run decides it (its own environment, `engine.json` layered over it, `llm.real_run_refusal`): the plain
     words before the setup; the server's J2_SANDBOX does not reach the engine, engine.json's `"sandbox": false` does; the owner's switch "run without the
     sandbox" (D574): refused without `confirm`, on with it, the engine the launcher then builds, gone once ready (3b: no refusal once ready, the switch refused), not back after step 6
  2  `srt-win.exe user status` in both forms the app tries, the exact JSON shape, and what `winsandbox.probe` makes of it
  2b the bundled srt as the packaged app starts it (D589): node with process.versions.electron set and no process.defaultApp, the way Electron's
     own node runs with ELECTRON_RUN_AS_NODE=1; `windows-install --help` must print that command's own help, not srt's default action
  3  the one-time setup with no click: POST /api/engine/sandbox/setup, the same route the button uses, on the real srt-win; then ready, the local
     user, the local group and the registry key `windows-install` really makes
  4  scripts/windows_sandbox_check.py --assert (a real sandboxed launch, every field asserted) from a folder with a SPACE (4a) and with an accented letter (4b), and
     (4c) as an administrator whose process is not elevated (an administrator account's ordinary app)
  5  the ordinary case: a standard local user (member of Users only) runs the same check (5a); after step 6, what a standard user sees and gets when
     setup was NOT done (5b: GET, then POST setup, with whatever Windows does when it needs an administrator that nobody can answer)
  6  `windows-uninstall` (the bundled srt's own command) and the state is needs_setup again, the user and the group gone

No model call: the throwaway server answers only the sandbox routes and health (SUTRA_OFFLINE=1). It never touches `~/.sutra-pro`: the data folders are throwaway.
Exit status: 0 every step passed, 1 a step failed, 2 not Windows."""
import argparse
import ctypes
import json
import os
import platform
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path
from collections.abc import Mapping
from typing import Any, Callable, Optional

SCHEMA = "windows-sandbox-ci/1"
SANDBOX_USER, SANDBOX_GROUP, REGISTRY_KEY = "srt-sandbox", "sandbox-runtime-users", r"HKLM:\SOFTWARE\sandbox-runtime"
STANDARD_USER = "winci-std"
USERS_SID = "S-1-5-32-545"
TOKEN_HEADER = "X-Sutra-Token"
FLAGS = {"SUTRA_WEBUI": "1", "SUTRA_VAULT_V1": "1", "SUTRA_NODES_V1": "1", "SUTRA_WORK_V1": "1", "SUTRA_RECIPES_V1": "1", "SUTRA_OFFLINE": "1",
         "J2_SANDBOX": "1", "PYTHONUTF8": "1"}      # the e2e job's flags; J2_SANDBOX=1 because offline alone turns the sandbox "off" and the probe would never be asked
SETUP_TIMEOUT_S = 600.0         # the setup took 2 or 3 seconds on GitHub's runners; ten minutes is a hang
STANDARD_SETUP_WAIT_S = 90.0    # how long a standard user's setup is watched (it may wait for a Windows prompt nobody can answer)
CHECK_TIMEOUT_S = 420.0      # a check took 35 to 60 seconds on GitHub's runners (the first launch of the sandbox account is 30 to 40 of them)

# the plain words the app gives (docs/WINDOWS-SANDBOX-CHECK.md quotes them): written out here on purpose, so a change of wording is a change in two places
WORDS = {
    "needs_setup": "The sandbox needs one-time setup on this PC.",
    "ready": "The sandbox is ready on this PC.",
    "done": "The sandbox is set up. Windows asked for permission once and will not ask again.",
    "running": "Setting up the sandbox. Windows will ask for permission once; this can take a few minutes.",
    "cancelled": "Setup was cancelled at the Windows prompt. Nothing was changed on this PC.",
    "setup_hint": "Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data",
    "builder_note": "Builders run no commands on this PC while the sandbox is not ready.",
    "builder_note_ready": "Builders run their commands in the sandbox too.",      # D768
}
# every sentence a setup can end with (winsandbox.setup_outcome), as a pattern; a sentence that matches none is not plain words
SETUP_SENTENCES = {
    "done": re.compile(re.escape(WORDS["done"]) + "$"),
    "cancelled": re.compile(re.escape(WORDS["cancelled"]) + "$"),
    "blocked": re.compile(r"This PC does not allow it: .+\.( A work or school PC often blocks this\.)?$"),
    "conflict": re.compile(r"A different sandbox setup already exists on this PC, so this one was not applied\. .+\.$"),
    "could_not_start": re.compile(r"Setup could not start: .+\.$"),
    "timed_out": re.compile(r"Setup was still running after 35 minutes and was stopped\.$"),
    "stopped_by_error": re.compile(r"Setup stopped by an error: \w+\.$"),
    "did_not_finish": re.compile(r"Setup did not finish \(exit -?\d+\)(: .+)?\. The full output is in server\.log\.$"),
    "running": re.compile(re.escape(WORDS["running"]) + "$"),
}


# node that looks like the packaged app's Electron run as node (D589): process.versions.electron set, process.defaultApp not
ELECTRON_STUB = 'data:text/javascript,Object.defineProperty(process.versions,"electron",{value:"33.0.0",enumerable:true});'


def say(text: str) -> None:
    print(text, flush=True)


REFUSAL_BEFORE_SETUP = ("this PC has no sandbox ready (it needs one-time setup), so the real run was not started. "
                        "Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data")
ENGINE_VIEW = r'''
import json, os, sys
from sutra_app.engine import llm
from sutra_app.engine.spec import EngineSettings, read_settings_file
from sutra_app.engine.winsandbox import UNFENCED_ENV
said = os.environ.pop(UNFENCED_ENV, None) == "1"      # the launcher's word, which the host takes out of the environment (engine/host/loop.py, D574)
settings = EngineSettings.layered(os.environ, read_settings_file(sys.argv[1]) or {}, None, {})
os.environ.update(settings.to_env())      # what the engine's host does before a run (engine/host/loop.py)
print(json.dumps({"J2_SANDBOX": os.environ.get("J2_SANDBOX"), "marker": said, "unfenced": said and settings.sandbox is False,
                  "state": llm.sandbox_state(mock=False).state, "refusal": llm.real_run_refusal(mock=False)}))
'''


def ephemeral_ports(count: int = 12) -> dict:
    """What this machine's loopback gives `bind(0)` (D462 S3): `count` ports from binds that each close their port at once, then `count` from binds that
    keep theirs. srt's fence check binds, closes and binds again; a run whose third launch failed with "could not bind a loopback listener outside the WFP
    permit range [60080,60089] in 5 attempts" would be explained by ports that follow one another and come back after a close. Recorded, not asserted."""
    def take(keep: bool) -> list[int]:
        held, ports = [], []
        try:
            for _ in range(count):
                s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                s.bind(("127.0.0.1", 0))
                ports.append(s.getsockname()[1])
                (held.append(s) if keep else s.close())
        finally:
            for s in held:
                s.close()
        return ports
    try:
        return {"closed_each": take(False), "kept": take(True)}
    except OSError as exc:
        return {"error": str(exc)}


class Failed(Exception):
    """A step's assertion failed: the message is the one-line reason."""


def expect(condition: Any, reason: str) -> None:
    if not condition:
        raise Failed(reason)


def expect_eq(name: str, got: Any, want: Any) -> None:
    if got != want:
        raise Failed(f"{name}: was {json.dumps(got, ensure_ascii=False)[:200]}, must be {json.dumps(want, ensure_ascii=False)[:200]}")


def one_line(text: Any, limit: int = 900) -> str:
    return " ".join(str(text).split())[:limit]


def plain_sentence(sentence: Any) -> Optional[str]:
    """Which of the setup's plain-words endings `sentence` is, or None (a traceback, an empty text, a raw error are not plain words)."""
    if not isinstance(sentence, str):
        return None
    return next((name for name, pattern in SETUP_SENTENCES.items() if pattern.fullmatch(sentence)), None)


# ---- what is recorded ------------------------------------------------------------------------------------------------------------------

class Recorder:
    """The steps, their seconds and reasons, written to results.json after every step (so a run that is killed still leaves what it knew)."""

    def __init__(self, out: Path, clock: Callable[[], float] = time.monotonic, announce: Callable[[str], None] = say) -> None:
        self.out, self.clock, self.announce = Path(out), clock, announce
        self.steps: list[dict] = []
        self.runner: dict = {}
        self.started = clock()

    def passed(self, sid: str) -> bool:
        return any(s["id"] == sid and s["ok"] for s in self.steps)

    def step(self, sid: str, name: str, fn: Callable[[dict], None], requires: tuple[str, ...] = ()) -> bool:
        entry: dict = {"id": sid, "name": name, "ok": False, "seconds": 0.0, "reason": "", "detail": {}}
        begun = self.clock()
        missing = next((r for r in requires if not self.passed(r)), None)
        if missing is not None:
            entry["reason"], entry["skipped"] = f"not run: step {missing} did not pass", True
        else:
            try:
                fn(entry["detail"])
                entry["ok"] = True
            except Failed as exc:
                entry["reason"] = one_line(exc)
            except Exception as exc:  # noqa: BLE001  (a crash is a failed step with its traceback kept, never a silent pass)
                entry["reason"] = one_line(f"crashed: {type(exc).__name__}: {exc}")
                entry["detail"]["traceback"] = traceback.format_exc()[-3000:]
        entry["seconds"] = round(self.clock() - begun, 2)
        self.steps.append(entry)
        verdict = "PASS" if entry["ok"] else ("SKIP" if entry.get("skipped") else "FAIL")
        self.announce(f"[{sid}] {verdict} {name} ({entry['seconds']}s)" + (f": {entry['reason']}" if entry["reason"] else ""))
        if verdict == "FAIL":
            self.announce(f"::error title=windows-sandbox step {sid}::{entry['reason']}")
        self.write()
        return entry["ok"]

    @property
    def ok(self) -> bool:
        return bool(self.steps) and all(s["ok"] for s in self.steps)

    def results(self) -> dict:
        return {"schema": SCHEMA, "ok": self.ok, "runner": self.runner, "seconds": round(self.clock() - self.started, 2),
                "timings": {s["id"]: s["seconds"] for s in self.steps}, "steps": self.steps}

    def write(self) -> None:
        self.out.mkdir(parents=True, exist_ok=True)
        (self.out / "results.json").write_text(json.dumps(self.results(), indent=1, ensure_ascii=False), encoding="utf-8")
        (self.out / "summary.md").write_text(self.summary(), encoding="utf-8")

    def summary(self) -> str:
        runner = self.runner
        lines = [f"### Windows sandbox on a real runner: {'PASSED' if self.ok else 'FAILED'}", "",
                 f"{runner.get('os', '?')} {runner.get('build', '')} ({runner.get('arch', '?')}), image {runner.get('image', '?')}", "",
                 "| step | result | seconds | reason |", "|---|---|---|---|"]
        for s in self.steps:
            verdict = "pass" if s["ok"] else ("not run" if s.get("skipped") else "FAIL")
            lines.append(f"| {s['id']} {s['name']} | {verdict} | {s['seconds']} | {s['reason'].replace('|', '/')} |")
        return "\n".join(lines) + "\n"


# ---- the shape of what srt-win and the server answer (pure: the tests run these on the recorded answers) ---------------------------------

USER_STATUS_KEYS = {"user", "cred_present", "setup_version", "seclogon", "marker_version", "profile_grant", "persistent_grants"}
USER_KEYS = {"exists", "group_exists", "in_builtin_users", "in_sandbox_group", "hidden_from_logon", "name"}


def parse_user_status(text: str) -> dict:
    """srt-win's `user status` JSON as a dict, or a Failed that says what it was instead."""
    try:
        doc = json.loads(text)
    except ValueError:
        raise Failed(f"user status did not print JSON: {one_line(text, 160)!r}") from None
    expect(isinstance(doc, dict) and isinstance(doc.get("user"), dict), f"user status is not an object with a `user` object: {one_line(text, 160)!r}")
    return doc


def status_problems(doc: dict, *, installed: bool) -> list[str]:
    """What is wrong with srt-win's `user status` for a machine on which the sandbox is (installed) or is not set up; every field `winsandbox.parse_status` reads."""
    user, problems = doc["user"], []
    missing = sorted(USER_STATUS_KEYS - set(doc)) + sorted(f"user.{k}" for k in USER_KEYS - set(user))
    if missing:
        problems.append(f"fields missing from user status: {', '.join(missing)}")
    for field, got, want in (("user.exists", user.get("exists"), installed), ("cred_present", doc.get("cred_present"), installed),
                             ("user.name", user.get("name"), SANDBOX_USER), ("seclogon", doc.get("seclogon"), "ok"), ("setup_version", doc.get("setup_version"), 3)):
        if got != want:
            problems.append(f"{field} was {got!r}, must be {want!r}")
    if installed:
        for field, got, want in (("user.group_exists", user.get("group_exists"), True), ("user.in_sandbox_group", user.get("in_sandbox_group"), True),
                                 ("user.in_builtin_users", user.get("in_builtin_users"), True), ("user.hidden_from_logon", user.get("hidden_from_logon"), True),
                                 ("marker_version == setup_version", doc.get("marker_version") == doc.get("setup_version"), True),
                                 ("profile_grant.state", (doc.get("profile_grant") or {}).get("state"), "present")):
            if got != want:
                problems.append(f"{field} was {got!r}, must be {want!r}")
    elif doc.get("marker_version") is not None:
        problems.append(f"marker_version was {doc.get('marker_version')!r}, must be null before setup")
    return problems


def view_problems(view: dict, *, state: str, setup_possible: bool, reason: str, hint: str = "", phase: str = "idle", bypass: tuple[bool, bool] = (True, False)) -> list[str]:
    """What is wrong with a `GET /api/engine/sandbox` body, for a Windows PC in `state`: the whole body, every field. `bypass` is (available, on): the owner's switch
    "run without the sandbox" (D574) is available while the sandbox is not ready, and is on only after the owner's explicit yes."""
    wanted = {"schema": "engine-sandbox/1", "platform": "win32", "state": state, "reason": reason, "hint": hint, "setup_possible": setup_possible,
              "prompt": "ask", "builder_note": WORDS["builder_note_ready" if state == "ready" else "builder_note"], "bypass": {"available": bypass[0], "on": bypass[1]}}
    problems = [f"{k} was {view.get(k)!r}, must be {v!r}" for k, v in wanted.items() if view.get(k) != v]
    if set(view) != set(wanted) | {"setup"}:
        problems.append(f"the body's fields were {sorted(view)}, must be {sorted(set(wanted) | {'setup'})}")
    setup = view.get("setup") or {}
    if setup.get("phase") != phase:
        problems.append(f"setup.phase was {setup.get('phase')!r}, must be {phase!r}")
    if phase == "idle" and (setup.get("sentence"), setup.get("exit")) != (None, None):
        problems.append(f"setup was {setup!r}, must be idle with no sentence and no exit")
    return problems


def redact(text: str, *secrets_: str) -> str:
    for secret in secrets_:
        if secret:
            text = text.replace(secret, "***")
    return text


# ---- Windows and the app (only here do things touch the machine) --------------------------------------------------------------------------

def powershell(script: str, work: Path, *, env: Optional[dict] = None, timeout: float = 180) -> subprocess.CompletedProcess:
    """Windows PowerShell 5.1 runs `script` from a file (UTF-8 with a mark, so accents survive) and stops at its first error. Its output goes to files, not
    pipes: a process it starts as another user (and that outlives it) would otherwise keep a pipe open and `subprocess.run` would never return."""
    work.mkdir(parents=True, exist_ok=True)
    stamp = time.time_ns()
    path, out, err = (work / f"ps-{stamp}.{ext}" for ext in ("ps1", "out", "err"))
    path.write_text("$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n$ProgressPreference = 'SilentlyContinue'\n" + script, encoding="utf-8-sig")
    try:
        with open(out, "wb") as o, open(err, "wb") as e:
            try:
                done = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(path)], stdout=o, stderr=e,
                                      stdin=subprocess.DEVNULL, timeout=timeout, env=env)
            except subprocess.TimeoutExpired:
                raise Failed(f"PowerShell did not finish within {timeout:g} seconds") from None
        read = lambda f: f.read_text(encoding="utf-8", errors="replace")  # noqa: E731
        return subprocess.CompletedProcess(done.args, done.returncode, read(out), read(err))
    finally:
        for leftover in (path, out, err):
            try:
                leftover.unlink()
            except OSError:
                pass


def ps_json(script: str, work: Path, *, env: Optional[dict] = None) -> Any:
    """The JSON a PowerShell script prints (None when it printed nothing); Failed with its error text when it failed."""
    done = powershell(script, work, env=env)
    if done.returncode != 0:
        raise Failed(f"PowerShell failed ({done.returncode}): {one_line(done.stderr or done.stdout, 300)}")
    text = done.stdout.strip()
    return json.loads(text) if text else None


def local_user(work: Path, name: str) -> Optional[dict]:
    return ps_json(f"$u = Get-LocalUser -Name '{name}' -ErrorAction SilentlyContinue\n"
                   "if ($u) { [ordered]@{ Name = $u.Name; Enabled = $u.Enabled; Sid = $u.SID.Value; Description = $u.Description } | ConvertTo-Json -Compress }", work)


def local_group(work: Path, name: str) -> Optional[dict]:
    return ps_json(f"$g = Get-LocalGroup -Name '{name}' -ErrorAction SilentlyContinue\n"
                   "if ($g) { [ordered]@{ Name = $g.Name; Sid = $g.SID.Value; Description = $g.Description } | ConvertTo-Json -Compress }", work)


def registry_key(work: Path) -> Optional[dict]:
    """What `HKLM:\\SOFTWARE\\sandbox-runtime` holds, by NAME: the values, the subkeys, SandboxUser and MarkerVersion; the saved password is never read."""
    return ps_json(f"$k = Get-Item -LiteralPath '{REGISTRY_KEY}' -ErrorAction SilentlyContinue\n"
                   "if ($k) { $p = Get-ItemProperty -LiteralPath $k.PSPath\n"
                   "  [ordered]@{ values = @($k.Property); subkeys = @($k.GetSubKeyNames()); SandboxUser = $p.SandboxUser; MarkerVersion = $p.MarkerVersion } | ConvertTo-Json -Compress }", work)


def group_names_of(work: Path, name: str) -> list[str]:
    """The local groups that list `name` as a member."""
    found = ps_json("$out = @(); foreach ($g in Get-LocalGroup) { $m = Get-LocalGroupMember -Group $g -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*\\" + name + "' }\n"
                    "  if ($m) { $out += $g.Name } }\n$out | ConvertTo-Json -Compress", work)
    return [found] if isinstance(found, str) else list(found or [])


# srt-win checks the egress fence by starting a probe, and for that it needs READ_CONTROL and WRITE_DAC on the BaseNamedObjects folder of its own session. The user who is
# logged in on a PC has that; a user started from another account on the runner (the only way a job can run as one) has not: "broker lacks WRITE_DAC on the session BNO
# (not the interactive user?)". So the standard user is given what an interactive user has, on that one folder, and nothing else.
BNO_GRANT = r'''
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Bno {
  [StructLayout(LayoutKind.Sequential)] struct UNICODE_STRING { public ushort Length; public ushort MaximumLength; public IntPtr Buffer; }
  [StructLayout(LayoutKind.Sequential)] struct OBJECT_ATTRIBUTES { public int Length; public IntPtr RootDirectory; public IntPtr ObjectName; public uint Attributes; public IntPtr SecurityDescriptor; public IntPtr SecurityQualityOfService; }
  [DllImport("ntdll.dll")] static extern int NtOpenDirectoryObject(out IntPtr handle, uint access, ref OBJECT_ATTRIBUTES attributes);
  [DllImport("ntdll.dll")] static extern int NtClose(IntPtr handle);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetKernelObjectSecurity(IntPtr handle, uint info, byte[] sd, uint length, out uint needed);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool SetKernelObjectSecurity(IntPtr handle, uint info, byte[] sd);
  public static IntPtr Open(string path, uint access) {
    UNICODE_STRING us = new UNICODE_STRING();
    us.Buffer = Marshal.StringToHGlobalUni(path); us.Length = (ushort)(path.Length * 2); us.MaximumLength = (ushort)(us.Length + 2);
    IntPtr usPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(UNICODE_STRING))); Marshal.StructureToPtr(us, usPtr, false);
    OBJECT_ATTRIBUTES oa = new OBJECT_ATTRIBUTES(); oa.Length = Marshal.SizeOf(typeof(OBJECT_ATTRIBUTES)); oa.ObjectName = usPtr; oa.Attributes = 0x40;
    IntPtr h; int status = NtOpenDirectoryObject(out h, access, ref oa);
    if (status != 0) throw new Exception("NtOpenDirectoryObject " + path + ": NTSTATUS 0x" + status.ToString("X8"));
    return h;
  }
  public static byte[] Get(IntPtr h) {
    uint need; GetKernelObjectSecurity(h, 4, null, 0, out need);
    byte[] sd = new byte[need];
    if (!GetKernelObjectSecurity(h, 4, sd, need, out need)) throw new Exception("GetKernelObjectSecurity " + Marshal.GetLastWin32Error());
    return sd;
  }
  public static void Set(IntPtr h, byte[] sd) { if (!SetKernelObjectSecurity(h, 4, sd)) throw new Exception("SetKernelObjectSecurity " + Marshal.GetLastWin32Error()); }
  public static void Close(IntPtr h) { NtClose(h); }
}
'@
$session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
$path = "\Sessions\$session\BaseNamedObjects"
$sid = (New-Object System.Security.Principal.NTAccount($env:COMPUTERNAME, $env:WINCI_NAME)).Translate([System.Security.Principal.SecurityIdentifier])
$h = [Bno]::Open($path, 0x60000)
try {
  $rsd = New-Object System.Security.AccessControl.RawSecurityDescriptor([Bno]::Get($h), 0)
  $mask = 0x6000F
  $ace = New-Object System.Security.AccessControl.CommonAce([System.Security.AccessControl.AceFlags]::None, [System.Security.AccessControl.AceQualifier]::AccessAllowed, $mask, $sid, $false, $null)
  $rsd.DiscretionaryAcl.InsertAce(0, $ace)
  $out = New-Object byte[] $rsd.BinaryLength
  $rsd.GetBinaryForm($out, 0)
  [Bno]::Set($h, $out)
} finally { [Bno]::Close($h) }
[ordered]@{ session = $session; path = $path; sid = $sid.Value; mask = "0x{0:X}" -f $mask } | ConvertTo-Json -Compress
'''


def is_admin() -> bool:
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())      # type: ignore[attr-defined]
    except (AttributeError, OSError):
        return False


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Http:
    """The app's own routes over HTTP; no proxy is ever used (the sandbox's own proxy variables are not set here, but the runner may have some)."""

    def __init__(self, base: str, token: str) -> None:
        self.base, self.token = base, token
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def call(self, method: str, path: str, body: Optional[dict] = None, *, token: bool = False, timeout: float = 60) -> tuple[int, Any]:
        data = json.dumps(body).encode() if body is not None else (b"" if method in ("POST", "PUT") else None)
        request = urllib.request.Request(self.base + path, data=data, method=method,
                                         headers={"Content-Type": "application/json", **({TOKEN_HEADER: self.token} if token else {})})
        try:
            with self.opener.open(request, timeout=timeout) as answer:
                status, raw = answer.status, answer.read()
        except urllib.error.HTTPError as exc:
            status, raw = exc.code, exc.read()
        try:
            return status, json.loads(raw.decode("utf-8")) if raw else None
        except ValueError:
            return status, {"unreadable": raw.decode("utf-8", "replace")[:300]}

    def wait_health(self, alive: Callable[[], bool], seconds: float = 120) -> float:
        began = time.monotonic()
        while time.monotonic() - began < seconds:
            try:
                if self.call("GET", "/api/health", timeout=3)[0] == 200:
                    return round(time.monotonic() - began, 2)
            except (urllib.error.URLError, OSError):
                pass
            expect(alive(), "the server ended before it answered /api/health")
            time.sleep(1)
        raise Failed(f"the server did not answer /api/health within {seconds:g} seconds")


class HttpAs(Http):
    """The same, asked by a program that runs as another Windows user: the app answers only programs of the user who started it (D768). `run` starts a .cmd body as that user."""

    def __init__(self, base: str, token: str, folder: Path, run: Callable[[str], None]) -> None:
        super().__init__(base, token)
        self.folder, self.run = folder, run

    def call(self, method: str, path: str, body: Optional[dict] = None, *, token: bool = False, timeout: float = 60) -> tuple[int, Any]:
        asked, answer = self.folder / "ask.json", self.folder / "answer.json"
        answer.unlink(missing_ok=True)
        asked.write_text(json.dumps({"base": self.base, "token": self.token, "call": [method, path, body], "send_token": token, "timeout": timeout}), encoding="utf-8")
        try:
            self.run(f'"{sys.executable}" "{Path(__file__).resolve()}" --ask "{asked}" "{answer}"')
            got = json.loads(answer.read_text(encoding="utf-8"))
        finally:
            asked.unlink(missing_ok=True)      # it holds the throwaway token
        if "error" in got:
            raise urllib.error.URLError(got["error"])
        return got["status"], got["body"]


def ask(asked: Path, answer: Path) -> int:
    """`--ask`: the other end of `HttpAs`, one request of this program's own user."""
    want = json.loads(asked.read_text(encoding="utf-8"))
    try:
        status, body = Http(want["base"], want["token"]).call(*want["call"], token=want["send_token"], timeout=want["timeout"])
        got = {"status": status, "body": body}
    except (urllib.error.URLError, OSError) as exc:
        got = {"error": str(exc)}
    answer.write_text(json.dumps(got), encoding="utf-8")
    return 0


class Job:
    """The whole run: the paths, the throwaway server, the standard user and the steps."""

    def __init__(self, out: Path, repo: Path, *, announce: Callable[[str], None] = say) -> None:
        self.out, self.repo = Path(out).resolve(), Path(repo).resolve()
        self.rec = Recorder(self.out, announce=announce)
        self.token = secrets.token_hex(16)
        self.password = "Zz9!" + secrets.token_urlsafe(18)
        self.http: Optional[Http] = None
        self.server: Optional[subprocess.Popen] = None
        self.server_log: Optional[Path] = None
        self.standard_ready = False
        self.server_environ: dict = {}
        self.std_pids: list[int] = []
        self.said = announce
        os.environ.setdefault("PYTHONUTF8", "1")
        self.said(f"::add-mask::{self.password}")
        self.said(f"::add-mask::{self.token}")

    # -- files and servers
    def save(self, name: str, content: Any) -> Path:
        path = self.out / name
        path.parent.mkdir(parents=True, exist_ok=True)
        text = content if isinstance(content, str) else json.dumps(content, indent=1, ensure_ascii=False)
        path.write_text(redact(text, self.token, self.password), encoding="utf-8")
        return path

    def server_env(self, data: Path) -> dict:
        data.mkdir(parents=True, exist_ok=True)
        return {**os.environ, "SUTRA_DATA_DIR": str(data), "SUTRA_TOKEN": self.token, **FLAGS}

    def start_server(self) -> Http:
        port = free_port()
        self.server_log = self.out / "server-admin.log"
        self.out.mkdir(parents=True, exist_ok=True)
        log = open(self.server_log, "wb")
        self.server_environ = self.server_env(Path(tempfile.mkdtemp(prefix="winci-data-")))
        self.server = subprocess.Popen([sys.executable, "-m", "sutra_app", "--port", str(port), "--no-browser"], cwd=self.repo,
                                       env=self.server_environ, stdout=log, stderr=subprocess.STDOUT)
        self.http = Http(f"http://127.0.0.1:{port}", self.token)
        return self.http

    def stop_server(self) -> None:
        if self.server is not None and self.server.poll() is None:
            self.server.terminate()
            try:
                self.server.wait(15)
            except subprocess.TimeoutExpired:
                self.server.kill()

    def log_text(self, path: Optional[Path]) -> str:
        return path.read_text(encoding="utf-8", errors="replace") if path and path.exists() else ""

    # -- the app's own view of srt
    def srt_win(self) -> Path:
        from sutra_app.engine import llm, winsandbox
        return winsandbox.srt_win_exe(llm.SRT_DIR, llm.SRT_PACKAGE)

    def user_status(self, *form: str) -> subprocess.CompletedProcess:
        return subprocess.run([str(self.srt_win()), *form, "user", "status"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)

    # -- step 1
    def step_state_before(self, detail: dict) -> None:
        began = time.monotonic()
        http = self.start_server()
        assert self.server is not None
        detail["server_start_seconds"] = http.wait_health(lambda: self.server.poll() is None)
        detail["server_start_total_seconds"] = round(time.monotonic() - began, 2)
        status, view = http.call("GET", "/api/engine/sandbox")
        self.save("state-before.json", view)
        detail["view"] = view
        expect_eq("GET /api/engine/sandbox status", status, 200)
        if view.get("state") == "ready":
            raise Failed("the runner already has the sandbox user (state is ready before the setup): this job cannot prove the setup, and it will not skip")
        problems = view_problems(view, state="needs_setup", setup_possible=True, reason=WORDS["needs_setup"], hint=WORDS["setup_hint"])
        expect(not problems, "; ".join(problems))
        time.sleep(1)      # the start-up line is printed by the server after it listens
        line = next((x for x in self.log_text(self.server_log).splitlines() if x.startswith("Builder tools:")), "")
        detail["startup_line"] = line
        expect("Sandbox: needs one-time setup on this PC (the sandbox user is not set up on this PC)." in line and line.endswith(WORDS["builder_note"]),
               f"the server's start-up line did not say the sandbox needs setup and what builders may run: {line!r}")
        expect(local_user(self.out, SANDBOX_USER) is None and local_group(self.out, SANDBOX_GROUP) is None and registry_key(self.out) is None,
               "the runner already has the sandbox user, group or registry key before the setup")

    # -- steps 1b and 3b: what a run's own engine process makes of the sandbox
    def engine_view(self, server_environ: Mapping[str, str], engine_json: Optional[dict] = None, *, unfenced: bool = False) -> dict:
        """What the ENGINE process of a run decides about the sandbox, without a run and without a model: its environment is what the server's own launcher
        (`ProcessLauncher.environment`: `child_environment`, and the owner's `unfenced` switch, D574) makes of the server's (a real app is live, so no SUTRA_OFFLINE), then
        what the engine's host does before a run (`engine.json` layered over that environment, `to_env()` exported), then the very function a run asks before a real run
        (`llm.real_run_refusal`, P97). `engine_json` is written to a folder of its own; `unfenced` is what the server answered to "would a run started now be unfenced"."""
        from sutra_app.orchestrator.models import RunSpec
        from sutra_app.orchestrator.runs import ProcessLauncher
        spec = RunSpec.model_validate({"run_id": "j2-20261207-100000-aaaa", "task_id": "tsk_000000000001", "dept_id": "web", "dept_label": "Web", "user_text": "x", "settings": {}})
        env = ProcessLauncher(environ={k: v for k, v in server_environ.items() if k != "SUTRA_OFFLINE"}).environment(spec, unfenced=unfenced)
        folder = Path(tempfile.mkdtemp(prefix="winci-engine-"))
        if engine_json is not None:
            (folder / "engine.json").write_text(json.dumps(engine_json), encoding="utf-8")
        done = subprocess.run([sys.executable, "-c", ENGINE_VIEW, str(folder / "engine.json")], env=env, cwd=self.repo, capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=120, stdin=subprocess.DEVNULL)
        shutil.rmtree(folder, ignore_errors=True)
        expect(done.returncode == 0, f"the engine's view of the sandbox failed ({done.returncode}): {one_line(done.stderr or done.stdout, 300)}")
        return json.loads(done.stdout.strip().splitlines()[-1])

    def sandbox_bypass(self, body: dict) -> tuple[int, Any]:
        assert self.http is not None
        return self.http.call("PUT", "/api/engine/sandbox/bypass", body, token=True)

    def step_refusal_before_setup(self, detail: dict) -> None:
        assert self.http is not None
        got = self.engine_view(self.server_environ)
        detail["engine"] = got
        expect_eq("J2_SANDBOX in the engine's environment (the server's J2_SANDBOX=1 is not passed on)", got["J2_SANDBOX"], None)
        expect_eq("the engine's sandbox state before the setup", got["state"], "needs_setup")
        expect_eq("the refusal of a real run before the setup (plain words)", got["refusal"], REFUSAL_BEFORE_SETUP)
        off_in_server = self.engine_view({**self.server_environ, "J2_SANDBOX": "0"})
        detail["server_environment_off"] = off_in_server
        expect_eq("(J2_SANDBOX in the engine's environment, a real run refused) with J2_SANDBOX=0 in the server's environment", (off_in_server["J2_SANDBOX"], bool(off_in_server["refusal"])), (None, True))
        off_in_file = self.engine_view(self.server_environ, {"sandbox": False})
        detail["engine_json_off"] = off_in_file
        expect_eq("\"sandbox\": false in engine.json: the engine's J2_SANDBOX, its state, its refusal", (off_in_file["J2_SANDBOX"], off_in_file["state"], off_in_file["refusal"]), ("0", "off", ""))
        # D574: the owner's switch "run without the sandbox": off by default; on only with an explicit yes; then the engine is given its own bypass, by the launcher alone
        status, refused = self.sandbox_bypass({"on": True})
        expect(status == 422 and refused["error"]["code"] == "validation" and refused["error"]["details"]["violations"][0]["code"] == "confirm_needed",
               f"the switch turned on without confirm: was {status} {one_line(refused, 200)}, must be 422 validation confirm_needed")
        expect_eq("the switch after a refused turn-on", self.http.call("GET", "/api/engine/sandbox")[1]["bypass"], {"available": True, "on": False})
        status, on = self.sandbox_bypass({"on": True, "confirm": True})
        expect_eq("PUT bypass on with confirm: status and the body's bypass", (status, on.get("bypass")), (200, {"available": True, "on": True}))
        expect_eq("the state still says the truth while the switch is on", (on["state"], on["reason"]), ("needs_setup", WORDS["needs_setup"]))
        unfenced = self.engine_view(self.server_environ, unfenced=on["bypass"]["on"])
        detail["switch_on"] = unfenced
        expect_eq("the engine a run gets while the switch is on: J2_SANDBOX, the marker, the host's unfenced, the state, the refusal",
                  (unfenced["J2_SANDBOX"], unfenced["marker"], unfenced["unfenced"], unfenced["state"], unfenced["refusal"]), ("0", True, True, "off", ""))
        status, off = self.sandbox_bypass({"on": False})
        expect_eq("PUT bypass off (no confirm needed): status and the body's bypass", (status, off.get("bypass")), (200, {"available": True, "on": False}))
        status, again = self.sandbox_bypass({"on": True, "confirm": True})
        expect_eq("the switch turned on again, and left on: step 3 must find it removed once the sandbox is ready", (status, again.get("bypass")), (200, {"available": True, "on": True}))

    def step_no_refusal_when_ready(self, detail: dict) -> None:
        assert self.http is not None
        got = self.engine_view(self.server_environ)
        detail["engine"] = got
        expect_eq("the engine's sandbox state after the setup, and its refusal", (got["state"], got["refusal"]), ("ready", ""))
        status, refused = self.sandbox_bypass({"on": True, "confirm": True})
        expect(status == 409 and refused["error"]["code"] == "sandbox_ready", f"the switch turned on while the sandbox is ready: was {status} {one_line(refused, 200)}, must be 409 sandbox_ready")
        expect_eq("the switch while the sandbox is ready", self.http.call("GET", "/api/engine/sandbox")[1]["bypass"], {"available": False, "on": False})

    # -- step 2
    def step_user_status(self, detail: dict) -> None:
        from sutra_app.engine import llm, winsandbox
        exe = self.srt_win()
        expect(exe.is_file(), f"srt-win.exe is not where the app looks for it: {exe}")
        answers: dict = {}
        for label, form in (("plain", ()), ("--srt-win", ("--srt-win",))):
            done = self.user_status(*form)
            answers[label] = {"exit": done.returncode, "stdout": done.stdout.strip(), "stderr": done.stderr.strip()[-300:]}
        self.save("user-status-before.json", answers)
        detail["answers"] = {k: {"exit": v["exit"], "keys": sorted(json.loads(v["stdout"])) if v["stdout"].startswith("{") else None} for k, v in answers.items()}
        for label, got in answers.items():
            expect_eq(f"srt-win.exe {label} user status exit", got["exit"], 0)
        doc = parse_user_status(answers["plain"]["stdout"])
        detail["answers_first_form"] = "plain"
        detail["shape"] = {"top": sorted(doc), "user": sorted(doc["user"]), "seclogon": doc.get("seclogon"), "setup_version": doc.get("setup_version")}
        problems = status_problems(doc, installed=False)
        expect(not problems, "; ".join(problems))
        expect_eq("the two forms answer the same", json.loads(answers["--srt-win"]["stdout"]), doc)
        winsandbox.reset_cache()
        probe = winsandbox.probe(exe, force=True)
        detail["probe"] = {"state": probe.state, "reason": probe.reason, "setup_possible": probe.setup_possible, "form": probe.facts.get("form")}
        expect_eq("winsandbox.probe", (probe.state, probe.setup_possible, probe.facts.get("form")), ("needs_setup", True, []))
        top = subprocess.run([str(exe), "status"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
        detail["top_level_status_keys"] = sorted(json.loads(top.stdout)) if top.returncode == 0 and top.stdout.strip().startswith("{") else None
        expect(llm.SRT_DIR.is_dir(), "the bundled srt folder is missing")

    # -- step 2b
    def step_electron_argv(self, detail: dict) -> None:
        from sutra_app.engine import llm
        argv, problem, _ = llm.bundled_srt()
        expect(problem is None, f"the bundled srt cannot be started: {problem}")
        node, launcher = argv[-2], argv[-1]
        done = subprocess.run([node, "--import", ELECTRON_STUB, launcher, *"windows-install --help".split()], capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=60, env=llm.node_env(), stdin=subprocess.DEVNULL)
        self.save("electron-argv.txt", f"exit {done.returncode}\n{done.stdout}\n{done.stderr}")
        first = (done.stdout.strip().splitlines() or [""])[0]
        detail["first_line"] = first
        expect_eq("windows-install --help on Electron's node, first line", first, "Usage: srt windows-install [options]")

    # -- step 3
    def step_setup(self, detail: dict) -> None:
        assert self.http is not None
        began = time.monotonic()
        status, view = self.http.call("POST", "/api/engine/sandbox/setup", token=True)
        expect_eq("POST /api/engine/sandbox/setup status", status, 202)
        expect_eq("setup.phase right after the POST", view["setup"]["phase"], "running")
        expect_eq("the progress sentence", view["setup"]["sentence"], WORDS["running"])
        status2, again = self.http.call("POST", "/api/engine/sandbox/setup", token=True)
        detail["second_post"] = {"status": status2, "phase": again["setup"]["phase"], "state": again["state"]}
        expect(status2 in (200, 202) and again["setup"]["phase"] in ("running", "done"), f"a second POST while the setup runs must not start another: {status2} {again.get('setup')}")
        last: dict = {}
        while time.monotonic() - began < SETUP_TIMEOUT_S:
            last = self.http.call("GET", "/api/engine/sandbox")[1]
            if last["setup"]["phase"] != "running":
                break
            time.sleep(1)
        detail["setup_seconds"] = round(time.monotonic() - began, 2)
        detail["setup"] = last.get("setup")
        expect_eq("setup.phase when it ended", last["setup"]["phase"], "done")
        expect_eq("setup.exit", last["setup"]["exit"], 0)
        expect_eq("setup.sentence (plain words)", last["setup"]["sentence"], WORDS["done"])
        expect(plain_sentence(last["setup"]["sentence"]) == "done", "the setup's ending is not one of the plain-words sentences")
        status3, fresh = self.http.call("GET", "/api/engine/sandbox?fresh=1")
        self.save("state-after-setup.json", fresh)
        expect_eq("GET ?fresh=1 status", status3, 200)
        problems = view_problems(fresh, state="ready", setup_possible=False, reason=WORDS["ready"], phase="done", bypass=(False, False))      # the owner's switch of step 1b is gone: a ready sandbox is always used
        expect(not problems, "; ".join(problems))
        status4, third = self.http.call("POST", "/api/engine/sandbox/setup", token=True)
        expect_eq("POST setup when it is ready", (status4, third["state"], third["setup"]["phase"]), (200, "ready", "done"))
        # what `windows-install` really made
        user, group, reg = local_user(self.out, SANDBOX_USER), local_group(self.out, SANDBOX_GROUP), registry_key(self.out)
        detail["local_user"], detail["local_group"], detail["registry"] = user, group, reg
        expect(user is not None and user["Enabled"] is True, f"Get-LocalUser {SANDBOX_USER}: {user!r}, must exist and be enabled")
        expect(group is not None, f"Get-LocalGroup {SANDBOX_GROUP} does not exist")
        expect(reg is not None, f"{REGISTRY_KEY} does not exist")
        expect_eq(f"{REGISTRY_KEY} SandboxUser", reg["SandboxUser"], SANDBOX_USER)
        expect_eq(f"{REGISTRY_KEY} MarkerVersion", reg["MarkerVersion"], 3)
        expect({"SandboxUser", "SandboxUserSid", "SandboxGroupSid", "MarkerVersion"} <= set(reg["values"]) and "Cred" in reg["subkeys"],
               f"{REGISTRY_KEY} lacks values or its Cred key: {reg}")
        doc = parse_user_status(self.user_status().stdout)
        self.save("user-status-after.json", doc)
        problems = status_problems(doc, installed=True)
        expect(not problems, "; ".join(problems))
        expect_eq("the sandbox user's sid", doc["user"]["sid"], user["Sid"])

    # -- steps 4 and 5
    def check_command(self, workroot: Optional[str], json_out: Path, *, unelevated: bool) -> list[str]:
        return [sys.executable, str(self.repo / "scripts" / "windows_sandbox_check.py"), "--assert", "--json-out", str(json_out),
                *(["--workroot", workroot] if workroot else []), *(["--expect-unelevated"] if unelevated else [])]

    def run_check(self, label: str, workroot: Path) -> dict:
        """The check as the administrator from a folder named `workroot` (it is the script's work root AND its working directory)."""
        workroot.mkdir(parents=True, exist_ok=True)
        json_out = self.out / f"check-{label}.json"
        done = subprocess.run(self.check_command(str(workroot), json_out, unelevated=False), cwd=workroot, capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=CHECK_TIMEOUT_S)
        self.save(f"check-{label}.stderr.txt", done.stderr)
        report = json.loads(json_out.read_text(encoding="utf-8")) if json_out.exists() else {}
        problems = report.get("problems") or [line.replace("CHECK FAILED ", "") for line in done.stderr.splitlines() if line.startswith("CHECK FAILED")]
        expect(done.returncode == 0 and not problems and report, f"check ({label}) exit {done.returncode}: " + ("; ".join(problems) or one_line(done.stderr or done.stdout, 300)))
        return report

    def step_check_in(self, label: str, folder: str) -> Callable[[dict], None]:
        def run(detail: dict) -> None:
            root = Path(tempfile.gettempdir()) / folder
            report = self.run_check(label, root)
            expect(str(root).lower() in str(report["launch_with_home_denied"]["program"]["cwd"]).lower(), f"the program did not start inside {root}")
            detail.update(seconds={k: report[k]["seconds"] for k in ("launch_with_home_denied", "launch_with_home_denied_again", "launch_without_home_deny")},
                          workroot=str(root), caller=report["caller"], proxy=report["launch_with_home_denied"]["program"]["env"].get("HTTPS_PROXY"),
                          blocked=report["launch_with_home_denied"]["program"]["reach_not_allowed_host"]["detail"])
        return run

    def make_standard_user(self) -> None:
        if self.standard_ready:
            return
        env = {**os.environ, "WINCI_NAME": STANDARD_USER, "WINCI_PW": self.password}
        done = powershell("$u = Get-LocalUser -Name $env:WINCI_NAME -ErrorAction SilentlyContinue\nif ($u) { Remove-LocalUser -Name $env:WINCI_NAME }\n"
                          "New-LocalUser -Name $env:WINCI_NAME -Password (ConvertTo-SecureString $env:WINCI_PW -AsPlainText -Force) -AccountNeverExpires "
                          "-PasswordNeverExpires -Description 'W2-WINCI throwaway standard user' | Out-Null\n"
                          f"Add-LocalGroupMember -Group (Get-LocalGroup -SID '{USERS_SID}') -Member $env:WINCI_NAME\n"
                          f"New-Item -ItemType Directory -Force -Path '{self.out / 'std'}' | Out-Null\n"
                          f"icacls '{self.out / 'std'}' /grant \"${{env:WINCI_NAME}}:(OI)(CI)M\" | Out-Null", self.out, env=env)
        expect(done.returncode == 0, f"could not create the standard user: {redact(one_line(done.stderr or done.stdout, 300), self.password)}")
        self.standard_ready = True

    def as_standard_user(self, cmd_file: Path, workdir: Path, *, wait: bool, timeout: float) -> tuple[Optional[int], Optional[int], str]:
        """Start `cmd_file` as the standard user with its profile loaded: (exit status or None when not waited, the process id, the error text)."""
        env = {**os.environ, "WINCI_NAME": STANDARD_USER, "WINCI_PW": self.password, "WINCI_CMD": str(cmd_file), "WINCI_CWD": str(workdir)}
        script = ("$cred = New-Object System.Management.Automation.PSCredential(\".\\$env:WINCI_NAME\", (ConvertTo-SecureString $env:WINCI_PW -AsPlainText -Force))\n"
                  "$argline = '/d /s /c \"\"' + $env:WINCI_CMD + '\"\"'\n"
                  + ("$p = Start-Process -FilePath $env:ComSpec -ArgumentList $argline -Credential $cred -LoadUserProfile -WorkingDirectory $env:WINCI_CWD -WindowStyle Hidden -PassThru -Wait\n"
                     "[ordered]@{ exit = $p.ExitCode; pid = $p.Id } | ConvertTo-Json -Compress\n" if wait else
                     "$p = Start-Process -FilePath $env:ComSpec -ArgumentList $argline -Credential $cred -LoadUserProfile -WorkingDirectory $env:WINCI_CWD -WindowStyle Hidden -PassThru\n"
                     "[ordered]@{ exit = $null; pid = $p.Id } | ConvertTo-Json -Compress\n"))
        done = powershell(script, self.out, env=env, timeout=timeout)
        if done.returncode != 0:
            return None, None, redact(one_line(done.stderr or done.stdout, 400), self.password)
        got = json.loads(done.stdout.strip())
        return got["exit"], got["pid"], ""

    def standard_cmd(self, name: str, body: str, *, extra_env: Optional[dict] = None) -> Path:
        """A .cmd that gives the standard user's own profile variables (Start-Process hands over the administrator's), then runs `body`."""
        home = rf"C:\Users\{STANDARD_USER}"
        sets = {"USERPROFILE": home, "LOCALAPPDATA": rf"{home}\AppData\Local", "APPDATA": rf"{home}\AppData\Roaming", "TEMP": rf"{home}\AppData\Local\Temp",
                "TMP": rf"{home}\AppData\Local\Temp", "HOMEDRIVE": "C:", "HOMEPATH": rf"\Users\{STANDARD_USER}", "USERNAME": STANDARD_USER,
                "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1", **(extra_env or {})}
        lines = ["@echo off", *[f'set "{k}={v}"' for k, v in sets.items()], 'if not exist "%TEMP%" mkdir "%TEMP%"', body]
        path = self.out / "std" / f"{name}.cmd"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\r\n".join(lines) + "\r\n", encoding="ascii", errors="replace")
        return path

    def give_to(self, user: str) -> list[str]:
        """The app and its Python become `user`'s own, as a per-user install makes them: Sutra Pro installs into `%LOCALAPPDATA%\\Programs\\Sutra Pro` (D432), and srt-win must
        be able to change the access rights of the Python and the files it grants to the sandbox account, which only their owner (or an elevated administrator) can. A
        runner's checkout and Python belong to the Administrators group. Here the checkout, its virtual environment and the base Python are given to `user`."""
        owned = []
        for path in dict.fromkeys((str(self.repo), sys.base_prefix, os.path.realpath(sys.base_prefix))):      # the real folder too: uv's `cpython-3.11-...` is a link to `cpython-3.11.18-...`
            done = subprocess.run(["icacls", path, "/setowner", user, "/T", "/C", "/Q"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                                  stdin=subprocess.DEVNULL, timeout=300)
            expect(done.returncode == 0, f"icacls /setowner {user} on {path} exited {done.returncode}: {one_line(done.stderr or done.stdout, 300)}")
            owned.append(path)
        return owned

    def step_unelevated_check(self, detail: dict) -> None:
        """The same check as the administrator's own account WITHOUT the administrator's token: how every administrator runs an app that was not started as
        administrator (UAC hides the Administrators group in that token: `runas /trustlevel` makes the same token). Most colleagues who are administrators are this."""
        me = os.environ["USERNAME"]
        detail["owned_by"], detail["user"] = self.give_to(me), me
        folder = self.out / "unelevated"
        folder.mkdir(parents=True, exist_ok=True)
        json_out, log, marker, cmd = folder / "check.json", folder / "check.log", folder / "done.txt", folder / "run-check.cmd"
        for leftover in (json_out, log, marker):
            leftover.unlink(missing_ok=True)
        line = " ".join([f'"{sys.executable}"', f'"{self.repo / "scripts" / "windows_sandbox_check.py"}"', "--assert", "--expect-unelevated", "--json-out", f'"{json_out}"',
                         ">", f'"{log}"', "2>&1"])
        cmd.write_text("\r\n".join(["@echo off", f'cd /d "{self.repo}"', line, f'echo %ERRORLEVEL% > "{marker}"']) + "\r\n", encoding="ascii")      # a space before `>`: `echo 1> file` redirects handle 1 and prints "ECHO is off."
        started = subprocess.run(["runas", "/trustlevel:0x20000", f'cmd.exe /d /c "{cmd}"'], capture_output=True, text=True, encoding="utf-8", errors="replace",
                                 stdin=subprocess.DEVNULL, timeout=120)
        detail["runas"] = {"exit": started.returncode, "said": one_line(started.stdout + " " + started.stderr, 200)}
        expect(started.returncode == 0, f"runas /trustlevel:0x20000 could not start the check: {one_line(started.stdout + started.stderr, 300)}")
        began = time.monotonic()
        while not marker.exists() and time.monotonic() - began < CHECK_TIMEOUT_S:
            time.sleep(2)
        self.save("check-unelevated.log", self.log_text(log))
        expect(marker.exists(), f"the unelevated check did not finish within {CHECK_TIMEOUT_S:g} seconds: {one_line(self.log_text(log)[-300:])}")
        code = int(marker.read_text(encoding="ascii", errors="replace").strip() or -1)
        report = json.loads(json_out.read_text(encoding="utf-8")) if json_out.exists() else {}
        self.save("check-unelevated.json", report)
        problems = report.get("problems") or [x.replace("CHECK FAILED ", "") for x in self.log_text(log).splitlines() if x.startswith("CHECK FAILED")]
        detail["exit"] = code
        expect(code == 0 and report and not problems, f"the check without the administrator's token exit {code}: " + ("; ".join(problems) or one_line(self.log_text(log)[-300:])))
        detail["seconds"] = {k: report[k]["seconds"] for k in ("launch_with_home_denied", "launch_with_home_denied_again", "launch_without_home_deny")}
        detail["caller"] = report["caller"]

    def prepare_standard_user(self, detail: dict) -> None:
        """What a real colleague has and a fresh runner does not: (1) the app and its Python are the user's own (`give_to`); (2) the user is the interactive one
        (BNO_GRANT)."""
        detail["owned_by_the_standard_user"] = self.give_to(STANDARD_USER)
        env = {**os.environ, "WINCI_NAME": STANDARD_USER}
        done = powershell(BNO_GRANT, self.out, env=env)
        expect(done.returncode == 0, f"could not give {STANDARD_USER} the rights of the interactive user on its session's BaseNamedObjects: {one_line(done.stderr or done.stdout, 400)}")
        detail["session_namespace_grant"] = json.loads(done.stdout.strip().splitlines()[-1])

    def step_standard_check(self, detail: dict) -> None:
        self.make_standard_user()
        groups = group_names_of(self.out, STANDARD_USER)
        detail["groups"] = groups
        expect_eq("the standard user's groups", groups, ["Users"])
        self.prepare_standard_user(detail)
        json_out = self.out / "std" / "check-standard.json"
        log = self.out / "std" / "check-standard.log"
        cmd = self.standard_cmd("run-check", " ".join([f'"{sys.executable}"', f'"{self.repo / "scripts" / "windows_sandbox_check.py"}"', "--assert", "--expect-unelevated",
                                                       "--json-out", f'"{json_out}"', ">", f'"{log}"', "2>&1"]) + "\r\nexit /b %ERRORLEVEL%")
        code, pid, error = self.as_standard_user(cmd, self.repo, wait=True, timeout=CHECK_TIMEOUT_S)
        detail["exit"], detail["pid"] = code, pid
        self.save("check-standard.log", self.log_text(log))
        detail["log_tail"] = self.log_text(log)[-600:]
        expect(not error, f"could not run the check as {STANDARD_USER}: {error}")
        report = json.loads(json_out.read_text(encoding="utf-8")) if json_out.exists() else {}
        self.save("check-standard.json", report)
        problems = report.get("problems") or [line for line in self.log_text(log).splitlines() if line.startswith("CHECK FAILED")]
        expect(code == 0 and report and not problems, f"the check as {STANDARD_USER} exit {code}: " + ("; ".join(problems) or one_line(self.log_text(log)[-300:])))
        expect_eq("the check ran as the standard user", (str(report["caller"]["user"]).lower(), report["caller"]["is_admin"]), (STANDARD_USER, False))
        detail["seconds"] = {k: report[k]["seconds"] for k in ("launch_with_home_denied", "launch_with_home_denied_again", "launch_without_home_deny")}
        detail["granted"] = ("the check's output folder (icacls: modify for the user); nothing else: the checkout and the Python install are read and run through BUILTIN\\Users, "
                             "which every runner image grants")

    # -- step 6
    def step_uninstall(self, detail: dict) -> None:
        from sutra_app.engine import llm
        argv, problem, _ = llm.bundled_srt()
        expect(problem is None, f"the bundled srt cannot be started: {problem}")
        began = time.monotonic()
        done = subprocess.run([*argv, "windows-uninstall"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300, env=llm.node_env(),
                              stdin=subprocess.DEVNULL)
        detail["seconds"] = round(time.monotonic() - began, 2)
        self.save("windows-uninstall.txt", f"exit {done.returncode}\n{done.stdout}\n{done.stderr}")
        expect_eq("windows-uninstall exit", done.returncode, 0)
        assert self.http is not None
        status, view = self.http.call("GET", "/api/engine/sandbox?fresh=1")
        self.save("state-after-uninstall.json", view)
        expect_eq("GET status", status, 200)
        problems = view_problems(view, state="needs_setup", setup_possible=True, reason=WORDS["needs_setup"], hint=WORDS["setup_hint"], phase="done", bypass=(True, False))      # off: the switch stored before the setup was removed when the sandbox was read as ready, so it asks again
        expect(not problems, "; ".join(problems))
        expect(local_user(self.out, SANDBOX_USER) is None, f"Get-LocalUser {SANDBOX_USER} still finds the user after windows-uninstall")
        expect(local_group(self.out, SANDBOX_GROUP) is None, f"Get-LocalGroup {SANDBOX_GROUP} still finds the group after windows-uninstall")
        reg = registry_key(self.out)
        detail["registry_after"] = reg
        expect(reg is None or ("SandboxUser" not in reg["values"] and "Cred" not in reg["subkeys"]), f"{REGISTRY_KEY} still holds the install after windows-uninstall: {reg}")
        doc = parse_user_status(self.user_status().stdout)
        problems = status_problems(doc, installed=False)
        expect(not problems, "after the uninstall: " + "; ".join(problems))

    # -- step 5b
    def step_standard_without_setup(self, detail: dict) -> None:
        self.make_standard_user()
        port = free_port()
        data, log = self.out / "std" / "data", self.out / "std" / "server.log"
        data.mkdir(parents=True, exist_ok=True)
        env = {"SUTRA_DATA_DIR": str(data), "SUTRA_TOKEN": self.token, **FLAGS}
        cmd = self.standard_cmd("run-server", f'"{sys.executable}" -m sutra_app --port {port} --no-browser > "{log}" 2>&1', extra_env=env)
        code, pid, error = self.as_standard_user(cmd, self.repo, wait=False, timeout=120)
        expect(not error and pid, f"could not start a server as {STANDARD_USER}: {error}")
        self.std_pids.append(pid)
        base = f"http://127.0.0.1:{port}"

        def as_the_user(body: str) -> None:
            _, _, why = self.as_standard_user(self.standard_cmd("ask", body), self.repo, wait=True, timeout=120)
            expect(not why, f"could not ask as {STANDARD_USER}: {why}")
        http = HttpAs(base, self.token, self.out / "std", as_the_user)
        try:
            detail["server_start_seconds"] = http.wait_health(lambda: True, 120)
            status, refused = Http(base, self.token).call("GET", "/", timeout=30)      # D768: this job's own account is another user, as the sandbox's is
            expect_eq("the page asked for by another Windows user", (status, refused.get("error", {}).get("code")), (403, "other_user"))
            status, view = http.call("GET", "/api/engine/sandbox")
            self.save("std-state-before-setup.json", view)
            detail["view"] = view
            expect_eq("GET /api/engine/sandbox status as the standard user", status, 200)
            problems = view_problems(view, state="needs_setup", setup_possible=True, reason=WORDS["needs_setup"], hint=WORDS["setup_hint"])
            expect(not problems, "the standard user's GET: " + "; ".join(problems))
            began = time.monotonic()
            status, view = http.call("POST", "/api/engine/sandbox/setup", token=True)
            detail["post_status"] = status
            expect_eq("POST setup as the standard user: status", status, 202)
            last = view
            while time.monotonic() - began < STANDARD_SETUP_WAIT_S and last["setup"]["phase"] == "running":
                time.sleep(2)
                last = http.call("GET", "/api/engine/sandbox")[1]
            detail["setup_watched_seconds"] = round(time.monotonic() - began, 2)
            detail["setup"] = last["setup"]
            self.save("std-state-after-setup-attempt.json", last)
            sentence = plain_sentence(last["setup"]["sentence"])
            detail["sentence_kind"] = sentence
            expect(sentence is not None, f"the standard user's setup answer is not a plain-words sentence: {last['setup']}")
            expect(last["state"] != "ready" and local_user(self.out, SANDBOX_USER) is None,
                   f"a standard user's setup must not have created the sandbox user (state {last['state']!r})")
            expect(last["state"] == "needs_setup" and last["reason"] != "", f"the state after the standard user's attempt is {last['state']!r}, must stay needs_setup")
        finally:
            self.stop_standard_user_processes()
            self.save("std-server.log", self.log_text(log))

    # -- the facts about the runner, and the end
    def runner_facts(self, detail: dict) -> None:
        info = ps_json("$o = Get-CimInstance Win32_OperatingSystem\n$l = Get-ItemProperty HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\n"
                       "[ordered]@{ caption = $o.Caption; version = $o.Version; build = $o.BuildNumber; product_type = $o.ProductType; arch = $o.OSArchitecture;\n"
                       "  enable_lua = $l.EnableLUA; consent_admin = $l.ConsentPromptBehaviorAdmin; consent_user = $l.ConsentPromptBehaviorUser;\n"
                       "  seclogon = (Get-Service seclogon).Status.ToString(); seclogon_start = (Get-Service seclogon).StartType.ToString() } | ConvertTo-Json -Compress", self.out)
        node = subprocess.run(["node", "--version"], capture_output=True, text=True, shell=False).stdout.strip()
        self.rec.runner = {"os": info["caption"], "build": info["build"], "version": info["version"], "product_type": info["product_type"], "arch": platform.machine(),
                           "image": f"{os.environ.get('ImageOS', '?')} {os.environ.get('ImageVersion', '?')}", "python": platform.python_version(), "node": node,
                           "user": os.environ.get("USERNAME"), "is_admin": is_admin(), "uac": {k: info[k] for k in ("enable_lua", "consent_admin", "consent_user")},
                           "seclogon": f"{info['seclogon']} ({info['seclogon_start']})", "runner_os": os.environ.get("RUNNER_OS"), "runner_arch": os.environ.get("RUNNER_ARCH")}
        detail.update(self.rec.runner)
        detail["ephemeral_ports"] = ephemeral_ports()
        expect(is_admin(), "the job must run as an administrator (a GitHub-hosted Windows runner does)")

    def stop_standard_user_processes(self) -> None:
        """Everything the standard user still runs (its server, a stuck setup, a prompt nobody can answer) is stopped: a file one of them holds cannot be uploaded."""
        for pid in self.std_pids:
            subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, stdin=subprocess.DEVNULL)
        try:
            powershell(f"Get-Process -IncludeUserName | Where-Object {{ $_.UserName -like '*\\{STANDARD_USER}' }} | Stop-Process -Force -ErrorAction SilentlyContinue", self.out, timeout=60)
        except Failed:
            pass

    def cleanup(self) -> None:
        self.stop_server()
        if self.standard_ready:
            self.stop_standard_user_processes()
            powershell(f"Remove-LocalUser -Name '{STANDARD_USER}' -ErrorAction SilentlyContinue", self.out)
        for leftover in (*(self.out / "std").glob("*.cmd"), ):      # the .cmd files hold the throwaway token; the server's data folder is nobody's business
            leftover.unlink(missing_ok=True)
        shutil.rmtree(self.out / "std" / "data", ignore_errors=True)

    def run(self) -> int:
        r = self.rec
        try:
            r.step("0", "the runner", self.runner_facts)
            r.step("1", "state before setup (GET /api/engine/sandbox)", self.step_state_before)
            r.step("2", "srt-win user status, both forms", self.step_user_status)
            r.step("2b", "the bundled srt as the packaged app starts it (Electron's node)", self.step_electron_argv)
            r.step("1b", "the engine's refusal of a real run before the setup", self.step_refusal_before_setup, requires=("1",))
            r.step("3", "the one-time setup with no click (POST setup)", self.step_setup, requires=("1", "2"))
            r.step("3b", "the engine does not refuse a real run once the sandbox is ready", self.step_no_refusal_when_ready, requires=("3",))
            r.step("4a", "the check from a folder with a space", self.step_check_in("space", "Sutra Pro check"), requires=("3",))
            r.step("4b", "the check from a folder with an accented letter", self.step_check_in("accent", "Zo\u00eb \u00dcnal"), requires=("3",))
            r.step("4c", "the check as an administrator without the administrator's token", self.step_unelevated_check, requires=("3",))
            r.step("5a", "the check as a standard user", self.step_standard_check, requires=("3",))
            r.step("6", "windows-uninstall, then needs_setup again", self.step_uninstall, requires=("3",))
            r.step("5b", "a standard user, setup not done: GET and POST setup", self.step_standard_without_setup, requires=("6",))
        finally:
            self.cleanup()
            r.write()
        return 0 if r.ok else 1


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Prove the Windows sandbox on a real Windows machine (every step is an assertion).")
    parser.add_argument("--out", default="windows-sandbox-results", help="the folder results.json, summary.md and the raw answers go to")
    parser.add_argument("--repo", default=str(Path(__file__).resolve().parents[1]), help="the product folder (sutra-pro)")
    parser.add_argument("--ask", nargs=2, type=Path, metavar=("ASKED", "ANSWER"), help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if args.ask:
        return ask(*args.ask)
    if not sys.platform.startswith("win"):
        print("This job is for a Windows machine; the sandbox on macOS and Linux is the one srt always had.")
        return 2
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.path.insert(0, args.repo)
    return Job(Path(args.out), Path(args.repo)).run()


if __name__ == "__main__":
    sys.exit(main())
