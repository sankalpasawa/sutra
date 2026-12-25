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
import uuid
from pathlib import Path
from typing import Any

from ..env import work_caches
from .profiles import ToolError, ToolSpec

NAME = "run_command"
DEFAULT_SECONDS, MAX_SECONDS = 120, 600
HEAD, TAIL = 6_000, 24_000      # characters of a long output that are kept: its start and its end
PYTHON_SECONDS = 180.0
MARK = ".running-"               # and the server's process id: a command that is running now
STATE_DAYS = 7                  # a build's own tools folder that nobody used for so long is removed
# the owner's own network (a router, a file server, another computer) is no part of a build; this PC and cloud metadata addresses are refused with them (srt, and the any-host switch of srt.mjs)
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
        self.own = os.path.join(self.base, "own")      # what the server itself keeps here: no command may read or change it, so none can change how the next one is started
        self.temp, self.home = os.path.join(self.base, "temp"), os.path.join(self.base, "home")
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

    def _python(self, tested: list[str]) -> tuple[str, str]:
        """(folder, "") of the build's own Python: an environment made from the interpreter the engine runs built programs with, so `python`, `python3` and `pip install` work and
        change nothing of the app's or the computer's; ("", why) when it cannot be made. It is made once, in a new folder that no command has seen, and then named in a file
        no command can change: what a command did to its folder is never run or cleared from outside the sandbox. When two builders of one folder make one at the same time, the first to be named is used."""
        from sutra_app.engine import runenv
        # `tested` (_tested_with): its packages are found by a .pth file put in before any command has seen the folder, not by PYTHONPATH, which a test that sets its own would lose
        mark = os.path.join(self.own, "python" + (f"-{os.path.basename(tested[0])}" if tested else ""))
        while True:
            try:
                with open(mark, encoding="utf-8") as f:
                    made = os.path.join(self.base, f.read())
                if os.path.isdir(made):
                    return made, ""
                _remove(mark)      # a command removed the whole of it: a new one
            except FileNotFoundError:
                pass
            found, why = runenv.interpreter()
            if not found:
                return "", why
            name = f"python-{uuid.uuid4().hex[:8]}"
            folder, scripts = os.path.join(self.base, name), os.path.join(self.base, name, "Scripts")
            try:
                subprocess.run([runenv.base_python(found), "-m", "venv", folder], capture_output=True, timeout=PYTHON_SECONDS, stdin=subprocess.DEVNULL, check=True)
                shutil.copyfile(os.path.join(scripts, "python.exe"), os.path.join(scripts, "python3.exe"))      # `python3` is the name a form's runner and most instructions use
                if tested:
                    with open(os.path.join(folder, "Lib", "site-packages", "tested_with.pth"), "w", encoding="utf-8") as f:
                        f.write(os.path.join(tested[0], "Lib", "site-packages") + "\n")
                with open(f"{mark}-{name}", "w", encoding="utf-8") as f:
                    f.write(name)
                os.link(f"{mark}-{name}", mark)      # fails when there is one: the other builder's is used
                return folder, ""
            except FileExistsError:
                shutil.rmtree(folder, ignore_errors=True)
            except (OSError, subprocess.SubprocessError) as exc:
                shutil.rmtree(folder, ignore_errors=True)
                return "", f"{type(exc).__name__}: {exc}"
            finally:
                _remove(f"{mark}-{name}")

    def _tested_with(self) -> list[str]:
        """The folders of the environment code made from this folder's requirements.txt and runs its tests in (`runenv.plan`); [] when there is none. A call without the internet (Audit's) cannot
        install a package itself, so its Python gets these, and it runs the tests with the very packages code ran them with."""
        from sutra_app.engine import runenv
        ready = None if self.any_host else runenv.plan(self.root)
        return list(ready["reads"]) if ready and ready["ready"] else []

    def _env(self, python: str, tested: list[str]) -> dict[str, str]:
        path = os.pathsep.join([*([os.path.join(python, "Scripts")] if python else []), os.environ.get("PATH", ""), *([os.path.join(tested[0], "Scripts")] if tested else [])])
        return {"PATH": path, "TEMP": self.temp, "TMP": self.temp, "TMPDIR": self.temp, "HOME": self.home, "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1",
                "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never",      # nobody is there to answer
                "NODE_USE_ENV_PROXY": "1",      # node's own fetch reads the proxy of the sandbox only when told to
                **({"VIRTUAL_ENV": python} if python else {}), **work_caches(self.root)}      # D822: downloads kept in the folder, never the home folder

    def settings(self, folders: list[str], reads: list[str]) -> dict:
        from sutra_app.engine.j2 import SANDBOX_DENY_WRITE      # lazily: j2 is the engine
        return {"network": {"allowedDomains": [], "deniedDomains": [], "deniedResolvedAddresses": list(PRIVATE_NETWORKS)},
                "filesystem": {"denyRead": ["~"], "allowRead": [*folders, *reads], "allowWrite": folders, "denyWrite": list(SANDBOX_DENY_WRITE)}}

    def settle(self) -> None:
        """After a call that was cut off (the AI program ran past its time, or was stopped): this server ended with it, in the middle of a command, so nobody handed back what the command had made.
        A folder it made private then belongs to the sandbox account alone, and neither the next attempt nor the owner could read or delete it. The mark of a command whose server is
        gone says which folders; they are handed back now. Another server's running command on the same folder (a wave) keeps its own."""
        from sutra_app import oslayer
        from sutra_app.engine import llm
        for name in os.listdir(self.own) if os.path.isdir(self.own) else ():
            pid = name[len(MARK):].split("-")[0] if name.startswith(MARK) else ""
            if not pid.isdigit() or oslayer.pid_alive(int(pid)):
                continue
            path = os.path.join(self.own, name)
            try:
                with open(path, encoding="utf-8") as f:
                    folders = [x for x in json.load(f) if isinstance(x, str)]
            except (OSError, ValueError):
                folders = []
            _remove(path)
            llm.take_back(folders, self.own)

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
        for folder in (self.own, self.temp, self.home):
            os.makedirs(folder, exist_ok=True)
        os.utime(self.base)      # used now: `_sweep` goes by it
        self.settle()
        tested = self._tested_with()
        python, no_python = self._python(tested)
        folders = [self.root, self.temp, self.home, *([python] if python else [])]
        mark = os.path.join(self.own, f"{MARK}{os.getpid()}-{uuid.uuid4().hex[:8]}")      # there while a command runs: `settle`
        conf, launch, said = "", None, [os.path.join(self.own, f"{n}-{uuid.uuid4().hex}") for n in ("output", "errors")]
        try:
            fd, conf = tempfile.mkstemp(prefix=".command-", suffix=".json", dir=self.own)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(self.settings(folders, tested), f)
            launch = llm.sandbox_launch(llm.sandbox_cmd(any_host=self.any_host), conf, [*self.shells[name], command], self._env(python, tested), cwd=self.root, scratch=self.own)
            if launch.refused:
                raise ToolError("sandbox", f"the command was not started: {launch.refused}")
            with open(mark, "w", encoding="utf-8") as f:
                json.dump(folders, f)
            started, code = time.monotonic(), None
            with open(said[0], "wb") as out, open(said[1], "wb") as err:      # files, not pipes: an output of any size costs no memory, and nothing a command leaves open is waited for
                try:
                    code = subprocess.run(launch.argv, cwd=os.environ.get("SystemRoot") or None, env=launch.env, stdout=out, stderr=err, timeout=seconds, stdin=subprocess.DEVNULL).returncode      # the command itself starts in `root` (the wrapper); the launcher in a folder its account can open and no command can put a program into
                except subprocess.TimeoutExpired:
                    pass
            output, errors = (_kept(path) for path in said)
            note = {"note": f"`python` and `pip` are the computer's, not this build's own, which could not be made ({no_python})"} if no_python else {}
            if code is None:
                llm.take_back(folders, self.own)
                return {"exit": None, "stopped": f"still running after {seconds} seconds, so it was stopped", "output": output, "errors": errors, **note}
            if why := llm.launch_failure(code, errors):
                raise ToolError("sandbox", f"the command was not started: {why}")
            return {"exit": code, "seconds": round(time.monotonic() - started, 1), "output": output, "errors": errors, **note}
        except OSError as exc:
            raise ToolError("sandbox", f"the command was not started: {type(exc).__name__}: {exc}") from None
        finally:
            for path in [conf, mark, *said, *(launch.cleanup if launch else [])]:
                _remove(path)


def _remove(path: str) -> None:
    try:
        os.unlink(path)
    except OSError:
        pass


def _kept(path: str) -> str:
    """What is kept of an output file: all of a short one, the start and the end of a long one. Four bytes hold any one character."""
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        if size <= 4 * (HEAD + TAIL):
            return clip(f.read().decode("utf-8", "replace"))
        start = f.read(4 * HEAD).decode("utf-8", "ignore")[:HEAD]
        f.seek(size - 4 * TAIL)
        end = f.read().decode("utf-8", "ignore")[-TAIL:]
    return f"{start}\n[... the middle of {size} bytes left out ...]\n{end}"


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
        + ("(code runs your tests and your program in another one, made from the requirements.txt at the top of your folder: pin there every package you installed that they need), "
           if any_host else "(with the packages of the requirements.txt at the top of your folder that code installed to run its tests, if it has one: nothing can be downloaded here), ")
        + f"and whatever else is on this computer's PATH can be used. {internet}. Each call is a new shell that starts in your folder; a program left in the background ends with the call, so start a "
        "server and use it in the same command. Everything runs in a sandbox, as another Windows user: it writes only in your folder, its own Python, home and temp, and cannot read the owner's home folder. Temporary files go in $TMPDIR, which is this build's own; in bash, /tmp can be another build's and closed to you. A program that "
        "makes a sandbox of its own (Chrome, Edge) cannot make it inside this one: start it with its own switched off (--no-sandbox) when the environment variable SUTRA_SANDBOXED is set, "
        "which it is here and when code runs your tests. A headless browser now and then never finishes a download (about 1 in 50, in any sandbox or none): a test of an export checks the text the page hands over "
        "(the Blob or the response), or clicks again when no file came in 10 seconds; it is not your page's fault. curl and PowerShell's web commands cannot open https here (they use Windows' own TLS, which this user has no access to): download with Python, node, git, pip or npm.",
        {"type": "object", "properties": {
            "command": {"type": "string", "maxLength": 100_000, "description": "the command, or a script of several lines"},
            "shell": {"type": "string", "enum": names},
            "timeout_seconds": {"type": "integer", "minimum": 1, "maximum": MAX_SECONDS, "description": f"default {DEFAULT_SECONDS}"}},
         "required": ["command"], "additionalProperties": False},
        commands.run, read_only=False)]


if __name__ == "__main__":      # what this computer has: no command is run
    print(json.dumps(shells(), indent=1), file=sys.stdout)
