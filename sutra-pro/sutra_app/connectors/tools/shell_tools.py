"""D768: `run_command`, the command line of a builder (and of Audit) on native Windows: `python -m sutra_app.connectors.tools.page_tools --commands ...`.

On macOS and Linux the Claude program runs a builder's commands in a sandbox of its own. It has none on native Windows (D571), so the shell was taken away there
(D604, D684), while the builder's instructions still say "run commands": in 39 runs on one PC nearly every "I could not" was that one thing. The app has had a
working Windows sandbox since D571 (srt, another Windows account), which runs built tests and real runs. This tool starts the builder's command in that sandbox, with the rules its
shell has elsewhere (`claude.run_tools_settings`): it writes in the call's folder only, reads nothing of the owner's home folder, and reaches the internet when the grant
opens it. The CLI starts this server outside any sandbox; the command itself never runs outside.

Nothing here knows a language, a package registry or a program: what the computer has on its PATH, and what can be downloaded, can be used.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Optional

from .profiles import ToolError, ToolSpec

NAME = "run_command"
DEFAULT_SECONDS, MAX_SECONDS = 120, 600
HEAD, TAIL = 6_000, 24_000      # characters of a long output that are kept: its start and its end
PYTHON_SECONDS = 180.0
STATE_DAYS = 7                  # a build's own tools folder that nobody used for so long is removed
# the owner's own network (a router, a file server, another computer) is no part of a build; loopback, this PC and cloud metadata addresses srt refuses by itself
PRIVATE_NETWORKS = ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7")


def shells() -> dict[str, list[str]]:
    """The shells of this computer a command can be given to, best first: {name: argv before the command}. bash is the one that comes with git (never Windows' own bash.exe, which
    starts a Linux system); PowerShell is part of Windows."""
    system = os.path.normcase(os.environ.get("SystemRoot") or r"C:\Windows")
    found: dict[str, list[str]] = {}
    git = shutil.which("git")
    beside = [str(Path(git).resolve().parents[i] / "bin" / "bash.exe") for i in (1, 2)] if git and len(Path(git).resolve().parents) > 2 else []
    for path in (os.environ.get("CLAUDE_CODE_GIT_BASH_PATH"), shutil.which("bash"), *beside):
        if path and os.path.isfile(path) and not os.path.normcase(path).startswith(system):
            found["bash"] = [path, "-lc"]
            break
    powershell = os.path.join(system, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    if os.path.isfile(powershell):
        found["powershell"] = [powershell, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command"]
    return found


def clip(text: str) -> str:
    if len(text) <= HEAD + TAIL:
        return text
    return f"{text[:HEAD]}\n[... {len(text) - HEAD - TAIL} characters left out ...]\n{text[-TAIL:]}"


class Commands:
    """The commands of one call: `root` is the folder it works in, `state` the app's folder for what such a call needs beside it (a Python environment, a temp and a home folder),
    so nothing of it lands in the product."""

    def __init__(self, root: str, state: str, *, any_host: bool) -> None:
        self.root, self.any_host = os.path.realpath(root), any_host
        self.base = os.path.join(os.path.realpath(state), hashlib.sha256(os.path.normcase(self.root).encode()).hexdigest()[:12])
        self.shells = shells()

    # ---- what a command finds -------------------------------------------------------------------------------------------------
    def _sweep(self) -> None:
        parent = os.path.dirname(self.base)
        for name in os.listdir(parent) if os.path.isdir(parent) else ():
            path = os.path.join(parent, name)
            try:
                if path != self.base and time.time() - os.path.getmtime(path) > STATE_DAYS * 86400:
                    shutil.rmtree(path, ignore_errors=True)
            except OSError:
                continue

    def _python(self) -> Optional[str]:
        """The folder of the build's own Python: an environment made from the interpreter the engine runs built programs with, so `python`, `python3` and `pip install` work and
        change nothing of the app's or the computer's. Made once; when two builders of one folder ask at the same time the second waits for the first. None when it cannot be made."""
        from sutra_app.engine import runenv
        home = os.path.join(self.base, "python")
        scripts, making = os.path.join(home, "Scripts"), os.path.join(self.base, ".making-python")
        last = os.path.join(scripts, "python3.exe")      # written last: its presence says the environment is whole
        until = time.monotonic() + PYTHON_SECONDS
        while not os.path.isfile(last):
            try:
                os.mkdir(making)
            except FileExistsError:
                if time.monotonic() > until:
                    return None
                time.sleep(0.5)
                continue
            try:
                found, _ = runenv.interpreter()
                if not found:
                    return None
                subprocess.run([runenv.base_python(found), "-m", "venv", "--clear", home], capture_output=True, timeout=PYTHON_SECONDS, stdin=subprocess.DEVNULL, check=True)
                shutil.copyfile(os.path.join(scripts, "python.exe"), last)      # `python3` is the name a form's runner and most instructions use
            except (OSError, subprocess.SubprocessError):
                return None
            finally:
                os.rmdir(making)
        return scripts

    def _env(self) -> dict[str, str]:
        temp, home = os.path.join(self.base, "temp"), os.path.join(self.base, "home")
        for folder in (temp, home):
            os.makedirs(folder, exist_ok=True)
        python = self._python()
        path = os.pathsep.join([*([python] if python else []), os.environ.get("PATH", "")])
        return {"PATH": path, "TEMP": temp, "TMP": temp, "TMPDIR": temp, "HOME": home, "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1",
                "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never",      # nobody is there to answer
                "NODE_USE_ENV_PROXY": "1",      # node's own fetch reads the proxy of the sandbox only when told to
                **({"VIRTUAL_ENV": os.path.dirname(python)} if python else {})}

    def settings(self) -> dict:
        from sutra_app.engine.j2 import SANDBOX_DENY_WRITE      # lazily: j2 is the engine
        folders = [self.root, self.base]
        return {"network": {"allowedDomains": [], "deniedDomains": [], "deniedResolvedAddresses": list(PRIVATE_NETWORKS)},
                "filesystem": {"denyRead": ["~"], "allowRead": folders, "allowWrite": folders, "denyWrite": list(SANDBOX_DENY_WRITE)}}

    # ---- one command ----------------------------------------------------------------------------------------------------------
    def run(self, args: dict) -> dict:
        from sutra_app.engine import llm
        command, seconds = str(args.get("command") or ""), int(args.get("timeout_seconds") or DEFAULT_SECONDS)
        name = str(args.get("shell") or next(iter(self.shells), ""))
        if not command.strip() or "\0" in command:
            raise ToolError("invalid_arguments", "command is empty")
        if name not in self.shells:
            raise ToolError("invalid_arguments", f"shell must be one of {', '.join(self.shells) or 'none: this computer has no shell'}")
        seconds = max(1, min(seconds, MAX_SECONDS))
        self._sweep()
        os.makedirs(self.base, exist_ok=True)
        env = self._env()
        fd, conf = tempfile.mkstemp(prefix=".command-", suffix=".json", dir=self.base)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(self.settings(), f)
        launch, started = None, time.monotonic()
        try:
            launch = llm.sandbox_launch(llm.sandbox_cmd(any_host=self.any_host), conf, [*self.shells[name], command], env, cwd=self.root, scratch=self.base)
            if launch.refused:
                raise ToolError("sandbox", f"the command was not started: {launch.refused}")
            try:
                done = subprocess.run(launch.argv, cwd=self.root, env=launch.env, capture_output=True, timeout=seconds, stdin=subprocess.DEVNULL)
            except subprocess.TimeoutExpired as exc:
                llm.take_back([self.root, self.base], self.base)
                return {"exit": None, "stopped": f"still running after {seconds} seconds, so it was stopped", "output": clip(_text(exc.stdout)), "errors": clip(_text(exc.stderr))}
            errors = _text(done.stderr)
            if why := llm.launch_failure(done.returncode, errors):
                raise ToolError("sandbox", f"the command was not started: {why}")
            return {"exit": done.returncode, "seconds": round(time.monotonic() - started, 1), "output": clip(_text(done.stdout)), "errors": clip(errors)}
        except OSError as exc:
            raise ToolError("sandbox", f"the command was not started: {type(exc).__name__}: {exc}") from None
        finally:
            for path in [conf, *(launch.cleanup if launch else [])]:
                try:
                    os.unlink(path)
                except OSError:
                    pass


def _text(data: Any) -> str:
    return data.decode("utf-8", "replace") if isinstance(data, bytes) else str(data or "")


def tool_specs(root: str, state: str, *, any_host: bool) -> list[ToolSpec]:
    commands = Commands(root, state, any_host=any_host)
    if not commands.shells:
        return []
    names = list(commands.shells)
    internet = ("The internet can be reached, so download what the work needs (packages, fonts, data, source code) with any program that honours the proxy settings of its environment"
                if any_host else "The internet cannot be reached")
    return [ToolSpec(
        NAME,
        f"Your command line on this computer: run any command in your folder and get its exit status and output. This is your shell; use it as you would use Bash: run your program and its tests, "
        f"install packages, look at files, count, convert, start a server and try it. Shells: {', '.join(names)} (default {names[0]}). `python`, `python3` and `pip` are an environment of this build's own "
        f"(code runs your tests and your program in another one, made from the requirements.txt at the top of your folder: pin there every package you installed that they need), "
        f"and whatever else is on this computer's PATH can be used. {internet}. Each call is a new shell that starts in your folder; a program left in the background ends with the call, so start a "
        "server and use it in the same command. Everything runs in a sandbox, as another Windows user: it writes only in your folder and temp, and cannot read the owner's files. A program that "
        "makes a sandbox of its own (Chrome, Edge) cannot make it inside this one: start it with its own switched off (--no-sandbox) when the environment variable SUTRA_SANDBOXED is set, "
        "which it is here and when code runs your tests. curl and PowerShell's web commands cannot open https here (they use Windows' own TLS, which this user has no access to): download with Python, node, git, pip or npm.",
        {"type": "object", "properties": {
            "command": {"type": "string", "maxLength": 100_000, "description": "the command, or a script of several lines"},
            "shell": {"type": "string", "enum": names},
            "timeout_seconds": {"type": "integer", "minimum": 1, "maximum": MAX_SECONDS, "description": f"default {DEFAULT_SECONDS}"}},
         "required": ["command"], "additionalProperties": False},
        commands.run, read_only=False)]


if __name__ == "__main__":      # what this computer has: no command is run
    print(json.dumps(shells(), indent=1), file=sys.stdout)
