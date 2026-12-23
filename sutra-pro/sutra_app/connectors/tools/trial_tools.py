"""D797: `try_real_run`, a trial of a builder's program in the real run's sandbox, with none of the owner's data.

A builder whose workflow has a real run learns how the sandbox treats its program only when the real dry run fails (pulse-slack-30, 21 Dec:
a CLI flag `--help` hides, then a client that went around the proxy). This tool runs a command the way the real run does (`j2.real_run`:
the same sandbox settings, the plan's hosts, the locked home folder, the program's own environment), but with no key file and no sign-in,
for a short time, in a scratch folder: it can reach the hosts and see the proxy, never read the owner's accounts. It is served by the page
server (`page_tools`), which the CLI starts outside its own sandbox; the command itself runs inside the app's sandbox (srt), never bare."""
from __future__ import annotations

import os
import shutil
import tempfile

from .profiles import ToolError, ToolSpec

NAME = "try_real_run"
SECONDS = 60      # a trial, not a run: long enough to start, sign nothing in and make one request


def trial(root: str, hosts: list[str], args: dict) -> dict:
    from sutra_app.engine import j2
    cmd = args.get("command")
    if not isinstance(cmd, list) or not cmd or not all(isinstance(x, str) and x for x in cmd):
        raise ToolError("invalid_arguments", "command must be a list of strings, e.g. [\"python3\", \"pulse.py\", \"--dry-run\"]")
    os.environ["J2_SANDBOX"] = "1"      # this server's own process only: real_run never runs it outside the sandbox
    scratch = tempfile.mkdtemp(prefix=".trial-", dir=os.path.dirname(os.path.realpath(root)))
    try:
        got = j2.real_run(root, {"command": cmd, "folder": scratch, "hosts": list(hosts), "secret_files": {}, "settings": {}}, SECONDS)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    return {k: got[k] for k in ("ran", "exit", "evidence", "stdout", "stderr", "seconds") if k in got}


def tool_specs(root: str, hosts: list[str]) -> list[ToolSpec]:
    return [ToolSpec(
        NAME,
        f"Run a command of your program the way its real run will, to see how the sandbox treats it before the real dry run: the same "
        f"sandbox, its internet only to these hosts ({', '.join(hosts) or 'none'}), through the proxy in HTTPS_PROXY, the home folder "
        f"locked, its own Python environment. It has none of the owner's key files or sign-ins and stops after {SECONDS} seconds, so it "
        "can show whether a host is reached and whether a library goes through the proxy, never read real data. Returns the exit "
        "code and the end of what it printed.",
        {"type": "object", "properties": {
            "command": {"type": "array", "items": {"type": "string"},
                        "description": "the command, as the real run's command is written: files of your folder by their path in it"}},
         "required": ["command"], "additionalProperties": False},
        lambda a: trial(root, hosts, a))]
