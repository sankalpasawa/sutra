"""The program that runs INSIDE the Windows sandbox and starts the real one (D571). Standard library only, one file.

srt on Windows gives a sandboxed program a fresh environment of the sandbox account and offers no way to hand it the run's settings, and
the only thing that may sit on the command line cmd.exe reads is a handful of quoted paths. So the command line is

    "<python.exe>" -I "<this file>" "<sidecar.json>"

and everything else travels in the sidecar, a JSON file Sutra writes next to the run and deletes after the call:

    {"v": 1, "argv": [the program and its arguments, exactly], "env": {name: value, ...}, "cwd": "<folder>" | null}

This file reads it and starts the program with exactly that argv (never through a shell) and the sandbox's own environment with
`env` laid over it. `env` holds the plan's settings and the PATHS of its secret files, never a secret's value. The proxy names the
sandbox sets for the allowed hosts are already in the environment this process got, and they pass through.

Exit status: the program's own; 127 when the program itself cannot be started; 197 (COULD_NOT_START, the same number as
`sutra_app.engine.winsandbox.COULD_NOT_START_EXIT`, compared by a test) when this file cannot read its sidecar.
"""
import json
import os
import subprocess
import sys

COULD_NOT_START = 197
PROGRAM_NOT_FOUND = 127
VERSION = 1


def read(path: str) -> tuple[list, dict, "str | None"]:
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    argv, env, cwd = doc["argv"], doc["env"], doc.get("cwd")
    if doc.get("v") != VERSION or not isinstance(argv, list) or not argv or not all(isinstance(x, str) for x in argv):
        raise ValueError("the sidecar is not the version this wrapper reads")
    if not isinstance(env, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in env.items()):
        raise ValueError("the sidecar's environment is not names and values")
    if cwd is not None and not isinstance(cwd, str):
        raise ValueError("the sidecar's folder is not a path")
    return argv, env, cwd


def main(args: list) -> int:
    try:
        argv, env, cwd = read(args[1])
    except (IndexError, OSError, ValueError, KeyError, TypeError) as exc:
        print(f"sutra-sandbox-wrapper: could not read its settings: {exc}", file=sys.stderr)
        return COULD_NOT_START
    try:
        return subprocess.run(argv, env={**os.environ, **env}, cwd=cwd or None).returncode
    except OSError as exc:
        print(f"sutra-sandbox-wrapper: could not start {argv[0]}: {exc}", file=sys.stderr)
        return PROGRAM_NOT_FOUND


if __name__ == "__main__":
    sys.exit(main(sys.argv))
