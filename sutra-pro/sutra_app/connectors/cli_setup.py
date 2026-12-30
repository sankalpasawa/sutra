"""Guided setup of a model CLI: download it, install it, point Sutra Pro at it, sign in, check it answers (D685, D711 on Windows, amends D34).

A Mac with neither the Claude Code nor the Codex command-line tool cannot run a chat ("No model is available"). This module is what the
Settings group "Set up a model" drives, so the owner never has to open Terminal:

    CliSetup(router, data_dir).status()              each provider: installed, signed in, where, and how Sutra could install it
    CliSetup.start(provider)  -> Job                 a background install; one running job per provider
    CliSetup.job(id) / .cancel(id)                   the job as the page polls it / a stop request (SIGTERM, never SIGKILL)

A job is a list of steps, each `pending | running | done | failed | skipped | waiting`:

    download  fetch the vendor's own installer over https (Claude Code: https://claude.ai/install.sh, on Windows install.ps1) into a private temp folder
    install   run it. Claude Code: `bash install.sh` (the vendor's script; it puts the command in ~/.local/bin and checks its own download); on Windows
              `powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1` (Bypass for that one process only; the file goes to ~/.local/bin/claude.exe
              and the file is stored in bins.json, because Windows has no folder discovery and the installer's PATH change is not in this process).
              Codex: `npm install -g --prefix <data>/cli/codex @openai/codex`, a folder of Sutra's own, so no sudo and no touching the
              owner's global npm. It needs npm; without it the step fails and says so, and Claude Code is the way that needs nothing else.
    locate    find the command (discover.find_cli) and make the running router use it at once (discover.use_cli); Codex's file is stored
              in bins.json because its folder is not one an installer is known to use
    sign_in   Claude: `claude auth login` (opens the browser itself); Codex: the device sign-in Sutra already runs (link and code shown).
              State `waiting` until the owner finishes; skipped when already signed in
    verify    `connector status` again: the command runs and says it is signed in. No model is asked, so it costs nothing

What went wrong is told in a plain sentence (`Job.reason`); what the program or the network said about it goes to the app's log.

What it never does: ask for a password or a key (D7), run anything the owner did not start with the button, install without the owner's
yes (the page asks first), or touch the owner's shell files. Every command is a fixed argv, never a shell string built from input.
"""
from __future__ import annotations

import logging
import os
import re
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import urllib.request
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Mapping, Optional

from sutra_app import oslayer

from .bins import BinStore
from .discover import find_cli, use_cli
from .errors import ConnectorError

__all__ = ["CliSetup", "Job", "Step", "INSTALL_URLS", "SetupError"]

log = logging.getLogger("sutra_app.connectors.cli_setup")

INSTALL_URLS = {"claude": "https://claude.ai/install.sh", "claude_windows": "https://claude.ai/install.ps1"}
# The variables a Windows installer needs and nothing else (no tokens, no keys): a child started with a bare environment cannot find its profile or temp folder.
WIN_ENV_KEYS = ("SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA",
                "PROGRAMFILES", "PROGRAMFILES(X86)", "TEMP", "TMP", "USERNAME", "COMPUTERNAME", "PROCESSOR_ARCHITECTURE", "PROCESSOR_ARCHITEW6432")
CODEX_PACKAGE = "@openai/codex"
MAX_SCRIPT_BYTES = 2 * 1024 * 1024
DOWNLOAD_TIMEOUT_S = 60
INSTALL_TIMEOUT_S = 900
SIGN_IN_TIMEOUT_S = 600
POLL_S = 2.0
LOG_LINES = 40
MAX_LOG = 400
LABELS = {"claude": "Claude Code", "codex": "Codex"}
STEP_LABELS = (("download", "Download"), ("install", "Install"), ("locate", "Connect to Sutra Pro"),
               ("sign_in", "Sign in"), ("verify", "Check that it runs"))
_URL = re.compile(r"https://\S+")


class SetupError(Exception):
    """A step that cannot go on; the message is the sentence the owner reads."""


@dataclass
class Step:
    id: str
    label: str
    state: str = "pending"
    detail: str = ""
    extra: dict = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return {"id": self.id, "label": self.label, "state": self.state, "detail": self.detail, **({"extra": self.extra} if self.extra else {})}


@dataclass
class Job:
    id: str
    provider: str
    state: str = "running"                    # running | done | failed | cancelled
    steps: list[Step] = field(default_factory=list)
    log: list[str] = field(default_factory=list)
    reason: str = ""
    started_at: float = 0.0
    cancel: threading.Event = field(default_factory=threading.Event, repr=False)
    proc: Optional[subprocess.Popen] = field(default=None, repr=False)
    script: Optional[Path] = field(default=None, repr=False)

    def step(self, step_id: str) -> Step:
        return next(s for s in self.steps if s.id == step_id)

    def as_dict(self) -> dict[str, Any]:
        return {"id": self.id, "provider": self.provider, "label": LABELS[self.provider], "state": self.state, "reason": self.reason,
                "steps": [s.as_dict() for s in self.steps], "log": self.log[-LOG_LINES:], "started_at": self.started_at}


class _HttpsOnly(urllib.request.HTTPRedirectHandler):
    """A redirect to anything but https is refused, so an https address can never hand the script over a plain connection."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith("https://"):
            raise SetupError("The installer address redirected to a connection that is not https, so it was not downloaded.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _download(url: str, dest: Path) -> None:
    """The vendor's installer over https only (also across redirects), at most MAX_SCRIPT_BYTES, and it must be a script (`#!`), to `dest`."""
    if not url.startswith("https://"):
        raise SetupError("The installer address is not https, so it was not downloaded.")
    req = urllib.request.Request(url, headers={"User-Agent": "sutra-pro-setup"})
    try:
        with urllib.request.build_opener(_HttpsOnly).open(req, timeout=DOWNLOAD_TIMEOUT_S) as resp:
            data = resp.read(MAX_SCRIPT_BYTES + 1)
    except SetupError:
        raise
    except OSError as err:
        log.warning("the installer at %s could not be downloaded: %s", url, err)
        raise SetupError("It could not be downloaded. Check the internet connection, then try again.") from None
    if not data or len(data) > MAX_SCRIPT_BYTES:
        raise SetupError("The download was empty or far larger than an installer should be, so it was not run.")
    if dest.suffix.lower() == ".ps1":                                    # the Windows installer: PowerShell has no `#!`, so it must be text that names the vendor's own download host
        text = data.decode("utf-8-sig", errors="replace")
        if text.lstrip().startswith("<") or "downloads.claude.ai" not in text or "\x00" in text:
            raise SetupError("The download was not an installer script (a web page, perhaps), so it was not run.")
    elif not data.startswith(b"#!"):
        raise SetupError("The download was not an installer script (a web page, perhaps), so it was not run.")
    dest.write_bytes(data)


def _end(proc: subprocess.Popen) -> None:
    """SIGTERM to the child's whole process group (the installer's own children too), never SIGKILL."""
    try:
        if oslayer.IS_WINDOWS:
            proc.terminate()
        else:
            os.killpg(proc.pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError, OSError):
        pass


def _stream(argv: list[str], env: Mapping[str, str], job: Job, timeout_s: float, cwd: Optional[str] = None) -> int:
    """Run a fixed argv; each output line goes to the job's log. A cancel sends SIGTERM and ends the step."""
    try:
        proc = subprocess.Popen(argv, env=dict(env), cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, errors="replace", start_new_session=not oslayer.IS_WINDOWS,
                                **({"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)} if oslayer.IS_WINDOWS else {}))
    except OSError as err:
        log.warning("%s could not be started: %s", argv[0], err)
        raise SetupError("The installer could not be started. Try again.") from None
    job.proc = proc
    deadline = time.monotonic() + timeout_s

    def pump() -> None:
        assert proc.stdout is not None
        for line in proc.stdout:
            line = line.rstrip()
            if line:
                job.log.append(line[:300])
                del job.log[:-MAX_LOG]

    reader = threading.Thread(target=pump, daemon=True)
    reader.start()
    try:
        while proc.poll() is None:
            if job.cancel.is_set() or time.monotonic() > deadline:
                _end(proc)
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    pass
                if job.cancel.is_set():
                    raise SetupError("Stopped.")
                raise SetupError("It took too long and was stopped.")
            time.sleep(0.2)
    finally:
        reader.join(timeout=2)
        job.proc = None
    return proc.returncode if proc.returncode is not None else -1


class CliSetup:
    def __init__(self, router: Any, data_dir: Path, *, environ: Optional[Mapping[str, str]] = None, home: Optional[str] = None,
                 download: Callable[[str, Path], None] = _download, stream: Callable[..., int] = _stream,
                 poll_s: float = POLL_S, sign_in_timeout_s: float = SIGN_IN_TIMEOUT_S) -> None:
        self.router, self.data_dir = router, Path(data_dir)
        self.environ = os.environ if environ is None else environ
        self.home = home or self.environ.get("HOME") or os.path.expanduser("~")
        self._download, self._stream = download, stream
        self.poll_s, self.sign_in_timeout_s = poll_s, sign_in_timeout_s
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()

    # ---- what is here ------------------------------------------------------------------------------------------------------
    def _which(self, name: str) -> Optional[str]:
        return shutil.which(name, path=self.environ.get("PATH", "")) or next(
            (os.path.join(d, name) for d in ("/opt/homebrew/bin", "/usr/local/bin") if os.access(os.path.join(d, name), os.X_OK)), None)

    def _powershell(self) -> Optional[str]:
        """Windows PowerShell (always in Windows 10 and 11) or PowerShell 7: the vendor's installer is a .ps1."""
        found = self._which("powershell") or self._which("pwsh")
        if found:
            return found
        root = next((v for k, v in self.environ.items() if k.upper() == "SYSTEMROOT"), "")
        fixed = os.path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe") if root else ""
        return fixed if fixed and os.path.isfile(fixed) else None

    def _env(self, path: Optional[str] = None) -> dict[str, str]:
        """The environment of an installer or a login. POSIX: PATH and HOME only. Windows: PATH and the profile and temp variables, nothing else."""
        path = self.environ.get("PATH", "") if path is None else path
        if not oslayer.IS_WINDOWS:
            return {"PATH": path or "/usr/bin:/bin:/usr/sbin:/sbin", "HOME": self.home, "LANG": "C.UTF-8", "TERM": "dumb"}
        upper = {k.upper(): v for k, v in self.environ.items()}
        return {**{k: upper[k] for k in WIN_ENV_KEYS if k in upper}, "PATH": path, "HOME": self.home}

    def methods(self) -> dict[str, dict[str, Any]]:
        """How each provider could be installed here, and what is missing when it cannot."""
        windows = oslayer.IS_WINDOWS
        claude_ok = bool(self._powershell()) if windows else bool(self._which("bash"))
        codex_ok = bool(self._which("npm"))
        return {
            "claude": {"can_install": claude_ok, "how": "The installer from claude.ai (PowerShell), run once" if windows else "The installer from claude.ai, run once",
                       "blocker": "" if claude_ok else "Claude Code cannot be installed from here on this computer."},
            "codex": {"can_install": codex_ok, "how": "npm, into a folder of Sutra Pro's own",
                      "blocker": "" if codex_ok else "Codex installs through npm, and npm (Node.js) is not on this computer. Claude Code needs nothing else."},
        }

    def status(self, refresh: bool = True) -> dict[str, Any]:
        methods, out = self.methods(), {}
        for name in ("claude", "codex"):
            summary = self.router.provider_summary(name, refresh=refresh) if name in self.router.connectors else None
            found = find_cli(name, stored=BinStore(self.data_dir).load().get(name), path=self.environ.get("PATH", ""), home=self.home,
                             environ=self.environ)
            out[name] = {"label": LABELS[name], "installed": bool(summary.installed) if summary else False,
                         "signed_in": bool(summary and summary.signed_in), "detail": summary.detail if summary else "",
                         "path": found.exe if found.source != "none" else None, **methods[name], "job": None}
            job = self._current(name)
            if job and not (job["state"] == "done" and not (out[name]["installed"] and out[name]["signed_in"])):    # an old "done" is not shown beside a state that has changed
                out[name]["job"] = job
        ready = [n for n, p in out.items() if p["installed"] and p["signed_in"]]
        return {"ready": bool(ready), "ready_providers": ready, "providers": out}

    def _current(self, provider: str) -> Optional[dict]:
        with self._lock:
            jobs = [j for j in self._jobs.values() if j.provider == provider]
        return max(jobs, key=lambda j: j.started_at).as_dict() if jobs else None

    # ---- jobs --------------------------------------------------------------------------------------------------------------
    def start(self, provider: str) -> Job:
        if provider not in LABELS:
            raise SetupError(f"{provider} is not a model Sutra Pro can set up.")
        method = self.methods()[provider]
        if not method["can_install"]:
            raise SetupError(method["blocker"])
        with self._lock:
            if any(j.provider == provider and j.state == "running" for j in self._jobs.values()):
                raise SetupError(f"{LABELS[provider]} is already being set up.")
            job = Job(id=uuid.uuid4().hex[:12], provider=provider, steps=[Step(i, label) for i, label in STEP_LABELS], started_at=time.time())
            self._jobs[job.id] = job
            for old in [k for k, j in self._jobs.items() if j.state != "running"][:-8]:
                del self._jobs[old]
        threading.Thread(target=self._run, args=(job,), daemon=True, name=f"cli-setup-{provider}").start()
        return job

    def job(self, job_id: str) -> Optional[Job]:
        with self._lock:
            return self._jobs.get(job_id)

    def cancel(self, job_id: str) -> bool:
        found = self.job(job_id)
        if found is None:
            return False
        found.cancel.set()
        proc = found.proc                                                    # read once: the stream thread clears it when its child ends
        if proc is not None and proc.poll() is None:
            _end(proc)
        return True

    def _run(self, job: Job) -> None:
        try:
            for step_id, action in (("download", self._s_download), ("install", self._s_install), ("locate", self._s_locate),
                                    ("sign_in", self._s_sign_in), ("verify", self._s_verify)):
                step = job.step(step_id)
                if job.cancel.is_set():
                    raise SetupError("Stopped.")
                step.state = "running"
                try:
                    note = action(job, step)
                except SetupError:
                    step.state = "failed"
                    raise
                if step.state == "running":
                    step.state = "done"
                if note:
                    step.detail = note
            job.state = "done"
        except SetupError as err:
            job.reason = str(err)
            job.state = "cancelled" if job.cancel.is_set() else "failed"
        except Exception:                                                  # a bug must end the job, never leave it "running"
            for s in job.steps:
                if s.state in ("running", "waiting"):
                    s.state = "failed"
            log.exception("the set-up of %s ended with a fault", job.provider)
            job.reason, job.state = "Something went wrong while it was set up. Try again.", "failed"
        finally:
            for s in job.steps:
                if s.state in ("pending", "running", "waiting"):
                    s.state = "skipped" if job.state == "done" else "pending"
            shutil.rmtree(job.script.parent, ignore_errors=True) if job.script is not None else None

    # ---- the steps ---------------------------------------------------------------------------------------------------------
    def _tmp(self, job: Job) -> Path:
        base = self.data_dir / "cli" / "tmp"
        base.mkdir(parents=True, exist_ok=True, mode=0o700)
        return Path(tempfile.mkdtemp(prefix=f"{job.provider}-", dir=base))

    def _installed(self, name: str) -> bool:
        try:
            return bool(self.router.provider_summary(name, refresh=True).installed)
        except ConnectorError:
            return False

    def _s_download(self, job: Job, step: Step) -> str:
        if self._installed(job.provider):                                    # only the sign-in or the connection was missing
            step.state = "skipped"
            return "Already installed"
        if job.provider == "codex":
            step.state = "skipped"
            return "npm fetches it in the next step"
        folder = self._tmp(job)
        windows = oslayer.IS_WINDOWS
        script, url = folder / ("install.ps1" if windows else "install.sh"), INSTALL_URLS["claude_windows" if windows else "claude"]
        self._download(url, script)
        job.log.append(f"Downloaded {url} ({script.stat().st_size} bytes)")
        job.script = script
        return "From claude.ai"

    def _s_install(self, job: Job, step: Step) -> str:
        if job.script is None and (job.provider == "claude" or self._installed(job.provider)):
            step.state = "skipped"
            return "Already installed"
        env = self._env()
        if job.provider == "claude":
            if oslayer.IS_WINDOWS:     # `-ExecutionPolicy Bypass` is for this one process and this one script (the vendor's, fetched over https just now); the PC's own policy is not changed
                shell = self._powershell()
                assert shell
                argv = [shell, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(job.script)]
            else:
                argv = ["bash", str(job.script)]
            code = self._stream(argv, env, job, INSTALL_TIMEOUT_S)
        else:
            npm = self._which("npm")
            assert npm
            prefix = self.data_dir / "cli" / "codex"
            prefix.mkdir(parents=True, exist_ok=True)
            env["PATH"] = os.pathsep.join([os.path.dirname(npm), env["PATH"]])
            code = self._stream([npm, "install", "-g", "--prefix", str(prefix), CODEX_PACKAGE], env, job, INSTALL_TIMEOUT_S)
        if code != 0:
            log.warning("the installer of %s ended with exit code %s: %s", job.provider, code, " ".join(job.log[-2:])[:240])
            raise SetupError(f"The installer of {LABELS[job.provider]} stopped before it was done. Check the internet connection, then try again.")
        return "Installed"

    def _s_locate(self, job: Job, step: Step) -> str:
        name = job.provider
        stored = BinStore(self.data_dir).load().get(name)
        if oslayer.IS_WINDOWS:                                               # no folder discovery on Windows, and the installer's PATH change is not in this process: store the file
            candidate = (self.data_dir / "cli" / "codex" / "codex.cmd") if name == "codex" else Path(self.home) / ".local" / "bin" / "claude.exe"
            if candidate.exists():
                stored = BinStore(self.data_dir).set(name, str(candidate))
        elif name == "codex":
            candidate = self.data_dir / "cli" / "codex" / "bin" / "codex"
            if candidate.exists():
                stored = BinStore(self.data_dir).set("codex", str(candidate))
        found = use_cli(self.router, name, stored, environ=self.environ, home=self.home)
        if found.source == "none":
            raise SetupError(f"It was installed, but {LABELS[name]} was not found afterwards. Try again, or choose its program file in Settings, Models.")
        npm = self._which("npm") if name == "codex" else None
        if npm:                                                              # the Codex file is a `#!/usr/bin/env node` script: node must be on its PATH
            connector = self.router.connectors[name]
            extra = dict(connector.cfg.extra_env)
            parts = [p for p in extra.get("PATH", self.environ.get("PATH", "")).split(os.pathsep) if p]
            if os.path.dirname(npm) not in parts:
                extra["PATH"] = os.pathsep.join([*parts, os.path.dirname(npm)])
                connector.cfg = connector.cfg.model_copy(update={"extra_env": extra})
                connector.forget_cli()
        return found.exe

    def _signed_in(self, name: str) -> bool:
        try:
            return bool(self.router.provider_summary(name, refresh=True).signed_in)
        except ConnectorError:
            return False

    def _s_sign_in(self, job: Job, step: Step) -> str:
        name = job.provider
        if self._signed_in(name):
            step.state = "skipped"
            return "Already signed in"
        connector = self.router.connectors[name]
        sign_id, login = "", {"thread": None}
        mark = len(job.log)
        if name == "codex":
            start = connector.begin_sign_in()
            step.extra = {"url": start.url, "code": start.code}
            sign_id = start.id
        else:
            env = self._env(connector.cfg.extra_env.get("PATH", self.environ.get("PATH", "")))
            login["thread"] = threading.Thread(target=self._claude_login, args=(job, connector.cfg.claude_exe, env), daemon=True)
            login["thread"].start()
        step.state = "waiting"
        step.detail = "Finish signing in in the browser window that opened." if name == "claude" else "Open the link and enter the code."
        deadline = time.monotonic() + self.sign_in_timeout_s
        try:
            while time.monotonic() < deadline:
                if job.cancel.is_set():
                    raise SetupError("Stopped.")
                if name == "claude" and "url" not in step.extra:                 # only what the login printed, never the installer's lines
                    link = next((m.group(0).rstrip(".,)") for m in map(_URL.search, job.log[mark:]) if m), None)
                    if link:
                        step.extra = {"url": link}
                if name == "codex":
                    state = connector.sign_in_poll(sign_id).get("state")
                    if state in ("failed", "expired"):
                        raise SetupError("The Codex sign-in did not finish. Press Try again.")
                    if state == "signed_in":
                        self.router.health.forget_auth("codex")
                        return "Signed in"
                else:
                    if self._signed_in(name):
                        return "Signed in"
                    thread = login["thread"]
                    if thread is not None and not thread.is_alive() and not self._signed_in(name):
                        raise SetupError("The sign-in window closed before you finished. Press Try again.")
                time.sleep(self.poll_s)
            raise SetupError("Signing in took too long. Press Try again when you are ready.")
        except BaseException:
            if name == "codex" and sign_id:                                      # a sign-in that did not finish is not left pending
                try:
                    connector.cancel_sign_in(sign_id)
                except ConnectorError:
                    pass
            elif job.proc is not None:
                _end(job.proc)
            raise

    def _claude_login(self, job: Job, exe: str, env: dict) -> None:
        """`claude auth login` opens the browser and waits for it; the wait loop shows its link (when it prints one) in case the browser did not."""
        try:
            self._stream([exe, "auth", "login"], env, job, self.sign_in_timeout_s)
        except SetupError:
            return

    def _s_verify(self, job: Job, step: Step) -> str:
        summary = self.router.provider_summary(job.provider, refresh=True)
        if not summary.installed:
            log.warning("%s cannot be run after its set-up: %s", job.provider, summary.detail)
            raise SetupError(f"{LABELS[job.provider]} cannot be run yet. Try again.")
        if summary.signed_in is not True:
            log.warning("%s is not signed in after its set-up: %s", job.provider, summary.detail)
            raise SetupError(f"{LABELS[job.provider]} runs, but it is not signed in. Try again.")
        return f"{LABELS[job.provider]} is installed and signed in"
