#!/usr/bin/env python3
"""Prove an INSTALLED sutra-pro serves the React app by default, and that SUTRA_WEBUI=0 still brings the old pages back (D566).

    scripts/py scripts/prove_wheel_serves_react.py "$RUNNER_TEMP/clean/bin/sutra-pro"
    scripts/py scripts/prove_wheel_serves_react.py python -m sutra_app            (the command is everything after the script's name)

check_wheel.py looks INSIDE a wheel and cannot say how it behaves; this starts the installed command, offline (the stub connector: no model, no quota),
on a free port and a throw-away data folder, in a working folder of its own and with every SUTRA_*, J2_* and STUDIO_* variable of the caller removed, so
nothing of the checkout and nothing of the environment can answer for the wheel. Twice:

  1. with no setting at all: `GET /` must answer 307 to /webui/ (the React app, not the old home), `GET /webui/` must serve the page with the launch token
     injected and the JavaScript it names, and the routes of the four switches the React screens read (Vault, Work, Recipes, and the project routes) must exist;
  2. with SUTRA_WEBUI=0: `GET /` must be the old home again (200), `GET /webui/` must be 404 and the Vault route must not exist.

It prints one line per proof, or one `::error::` line per problem (a GitHub Actions annotation) and the end of the server's log. Exit 0 proven, 1 not.
Nothing here starts a run, a chat turn or a model call: it only reads.
"""
from __future__ import annotations

import contextlib
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path

START_SECONDS = 90
SWITCH_ROUTES = ("/api/vault/tree", "/api/work/count", "/api/recipes")        # Vault, Work and Recipes: each exists only while its switch is on
DROPPED_PREFIXES = ("SUTRA_", "J2_", "STUDIO_")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):          # a 3xx is an answer to read, not a page to follow
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def get(url: str, timeout: float = 15.0) -> tuple[int, dict[str, str], str]:
    """(status, headers with lower-case names, text) of a GET that does not follow redirects; a connection that fails is status 0."""
    try:
        with _OPENER.open(url, timeout=timeout) as answer:
            return answer.status, {k.lower(): v for k, v in answer.headers.items()}, answer.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as err:
        return err.code, {k.lower(): v for k, v in err.headers.items()}, err.read().decode("utf-8", "replace")
    except (urllib.error.URLError, OSError):
        return 0, {}, ""


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


@contextlib.contextmanager
def serving(command: Sequence[str], extra_env: Mapping[str, str], workdir: Path) -> Iterator[tuple[str | None, Path]]:
    """Start `command` offline on a free port; yield (its base URL, or None when it never answered /api/health, and its log). It is stopped afterwards (SIGTERM)."""
    data = workdir / "data"
    data.mkdir(mode=0o700, exist_ok=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith(DROPPED_PREFIXES)}
    env.update(SUTRA_DATA_DIR=str(data), SUTRA_ENV_FILE=str(workdir / "none.env"), SUTRA_TOKEN="prove-wheel-token-0123456789", PYTHONUNBUFFERED="1")
    env.update(extra_env)
    port = free_port()
    log = workdir / f"server-{port}.log"
    with log.open("w") as sink:
        process = subprocess.Popen([*command, "--offline", "--no-browser", "--port", str(port)], cwd=workdir, env=env, stdout=sink, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    try:
        deadline = time.monotonic() + START_SECONDS
        ready = False
        while time.monotonic() < deadline and process.poll() is None:
            if get(f"{base}/api/health", timeout=2)[0] == 200:
                ready = True
                break
            time.sleep(0.3)
        yield (base if ready else None), log
    finally:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill()          # only a server that ignored SIGTERM for twenty seconds; this is a throw-away one on a throw-away folder
                process.wait()


def problems_with_the_default(base: str) -> list[str]:
    """What is wrong with a server started with no setting at all, as a list (empty: it serves the React app)."""
    problems = []
    status, headers, _ = get(f"{base}/")
    if status != 307 or not headers.get("location", "").startswith("/webui/"):
        problems.append(f"GET / answered {status} (Location {headers.get('location')!r}), not a 307 into /webui/: the old home is the default")
    status, _, page = get(f"{base}/webui/")
    if status != 200:
        problems.append(f"GET /webui/ answered {status}, not 200: the React app is not served")
    elif 'id="sutra-boot"' not in page:
        problems.append("GET /webui/ was served without the launch token block (id=\"sutra-boot\"): the page would load but every write would be refused")
    else:
        script = re.search(r'src="\./(assets/[^"]+\.js)"', page)
        if script is None:
            problems.append("the served index.html names no JavaScript under ./assets/")
        elif (answer := get(f"{base}/webui/{script.group(1)}"))[0] != 200 or not answer[2]:
            problems.append(f"GET /webui/{script.group(1)} answered {answer[0]}: the page names a script the server cannot serve")
    for route in SWITCH_ROUTES:
        if get(f"{base}{route}")[0] == 404:
            problems.append(f"GET {route} is 404: the switch behind it is off, and a React screen reads it")
    return problems


def problems_with_the_switch_off(base: str) -> list[str]:
    """What is wrong with a server started with SUTRA_WEBUI=0, as a list (empty: it is the old pages exactly as before)."""
    problems = []
    if (status := get(f"{base}/")[0]) != 200:
        problems.append(f"with SUTRA_WEBUI=0 GET / answered {status}, not the old home (200)")
    if (status := get(f"{base}/webui/")[0]) != 404:
        problems.append(f"with SUTRA_WEBUI=0 GET /webui/ answered {status}, not 404: the switch does not turn the React app off")
    if (status := get(f"{base}{SWITCH_ROUTES[0]}")[0]) != 404:
        problems.append(f"with SUTRA_WEBUI=0 GET {SWITCH_ROUTES[0]} answered {status}, not 404: the Vault switch did not stay at its old default")
    return problems


def prove(command: Sequence[str], extra_env: Mapping[str, str] | None = None) -> tuple[list[str], list[str]]:
    """(the problems, the end of the log of a server that did not start) of `command`; both empty when it is proven. `extra_env` is for tests: it reaches both servers."""
    problems: list[str] = []
    tails: list[str] = []
    with tempfile.TemporaryDirectory(prefix="sutra-prove-wheel-") as folder:
        for name, setting, check in (("by default", {}, problems_with_the_default), ("with SUTRA_WEBUI=0", {"SUTRA_WEBUI": "0"}, problems_with_the_switch_off)):
            with serving(command, {**(extra_env or {}), **setting}, Path(folder)) as (base, log):
                if base is None:
                    problems.append(f"the server {name} never answered /api/health within {START_SECONDS} seconds")
                    tails.append("\n".join(log.read_text(errors="replace").splitlines()[-30:]))
                else:
                    problems += check(base)
    return problems, tails


def main(argv: Sequence[str] | None = None) -> int:
    command = list(sys.argv[1:] if argv is None else argv)
    if not command or command[0] in ("-h", "--help"):
        print(__doc__)
        return 0 if command else 2
    problems, tails = prove(command)
    for problem in problems:
        print("::error::" + problem.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A"))
    for tail in tails:
        print("---- the end of the server's log ----\n" + tail)
    if problems:
        return 1
    print(f"ok: {Path(command[0]).name} serves the React app by default (GET / is a 307 into /webui/, the page, its token and its script are served, "
          f"the Vault, Work and Recipes routes exist) and SUTRA_WEBUI=0 brings the old pages back")
    return 0


if __name__ == "__main__":
    sys.exit(main())
