"""The environment a built script runs in: code, never the model, makes it (patch P42, D447).

Sutra's own module, not a vendored file: J2's `j2_runenv.py` from the branch `fix-real-run-approval` (J2 main is ahead of the
pinned commit, so the file can't come from the extraction; when a sync moves the pin past it, this copy goes and P42's import
becomes P1's). Everything below the imports is J2's code unchanged but for two marked places (D469: install() starts pip
in the environment's folder; in the sandbox pip may not read the engine's own current folder, the run folder, and stopped at
os.getcwd(). D474: plan() gives None for a requirements.txt that names no package, so nothing is made or installed for it;
D767: on Windows the interpreter is the one this engine runs on, see own_first());
`tests/engine/test_engine_patches.py` compares the two and allows those two differences.

A built folder that holds a requirements.txt gets a virtual environment of its own, and the test rerun and the real run
both use that environment's python, never the system one. j2.py calls install() before the build's checks, with no
question to the Requester (D452).

  interpreter()        J2_RUN_PYTHON when it is set, else the first python3.13, 3.12, 3.11 or 3.10 found (on the
                       PATH, then the interpreter this engine itself runs on when it is one of those versions: in the
                       desktop app, the Python inside the app)
  plan(folder)         None without a requirements.txt, or with one that names no package; else its hash, its
                       packages, the interpreter, the cached environment (ready or not) and what stops it ("problem",
                       or "bad" lines for the builder)
  install(plan, ...)   makes the environment and installs the packages, from PyPI only
  missing_imports(...) the top-level imports of a script that do not resolve with a given python
  tail(text)           the last TAIL characters, what every receipt keeps of stdout and of stderr

Environments are kept by the hash of requirements.txt in the app's data folder (`J2_DATA_DIR`, which the host sets to it:
`DataPaths.j2_env`), in `envs/`, outside every run folder. An environment counts only once its record (RECORD) is
written, after a clean install.
"""
import ast
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time

TAIL = 2000                                          # characters of stdout and of stderr a receipt keeps
VERSIONS = ("3.13", "3.12", "3.11", "3.10")          # the interpreters looked for, newest first
INDEX = "https://pypi.org/simple"                    # the only place packages come from
PYPI_HOSTS = ("pypi.org", "files.pythonhosted.org")  # what the sandbox lets the install step reach, and nothing else
REQUIREMENTS = "requirements.txt"
RECORD = "j2-env.json"                               # written last: an environment without it is not used
PINNED = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*(\[[A-Za-z0-9._,\s-]+\])?\s*==\s*[A-Za-z0-9][A-Za-z0-9._+!-]*")
_PROBE = "import json, sys; print(json.dumps(['%d.%d.%d' % sys.version_info[:3], sys.base_prefix]))"
_FIND = ("import importlib.util, json, sys; sys.path.insert(0, sys.argv[1]); "
         "print(json.dumps([m for m in sys.argv[2:] if importlib.util.find_spec(m) is None]))")


def tail(text):
    """The end of a command's output, as a receipt keeps it (bytes from a stopped command are decoded)."""
    if isinstance(text, bytes):
        text = text.decode("utf-8", "replace")
    return str(text or "")[-TAIL:]


def data_dir():
    """Where environments are kept: J2_DATA_DIR, else ~/.j2. Never the repo, never a run folder."""
    return os.path.realpath(os.path.expanduser(os.getenv("J2_DATA_DIR") or os.path.join("~", ".j2")))


# A program's file name is the one thing a plan check can read about a program it has not seen: telling whether a program is a python means running it, and nothing is run
# before the Requester has approved it. So the engine has ONE test, here (D591; the plan check P106, the dry-run guard P80 and the swap below use it): the file name CPython
# gives its interpreter (python, then a version of dotted numbers and the letters of its build (python3.13t), pythonw, and .exe), OR (D620) the very file of an interpreter the
# engine itself resolved, whatever it is called: a name is no longer the only way in, and a file that is called python and is no such interpreter is judged by the plan check
# (`j2.program_problem`) by what it is.
PYTHON_NAME = re.compile(r"python(?:[0-9]+(?:\.[0-9]+)*[a-z]*)?w?(?:\.exe)?")


def is_python(program):
    """True when a runner's program is a python (python, python3, python3.12, python3.11.4, python3.13t, a path to one, or the file of an interpreter the engine resolved under any
    name): only then is it swapped for the environment's python, and only then does the dry-run guard cover it. The one test of the engine (see PYTHON_NAME)."""
    return bool(PYTHON_NAME.fullmatch(os.path.basename(str(program or "")).lower())) or is_interpreter(program)


def program_file(program):
    """D620: the real path (links followed) of a program given as an absolute path or as a bare name found on PATH, or None when it is neither or is not a file. A relative path with a
    folder in it is never looked up: it would mean one folder now and another when it runs."""
    word = str(program or "").strip()
    found = word if os.path.isabs(word) else shutil.which(word) if word and os.path.basename(word) == word else None
    return os.path.realpath(found) if found and os.path.isfile(found) else None


def interpreters(also=()):
    """D620: the files (real paths) of the interpreters the engine itself resolved: the one J2_RUN_PYTHON declares, each of VERSIONS found on PATH (what `interpreter()` looks for), the
    interpreter this engine runs on, and the programs in `also` (a form's own runner). Found by looking, nothing is run."""
    words = [os.path.expanduser(os.getenv("J2_RUN_PYTHON") or ""), *(() if own_first() else ("python" + v for v in VERSIONS)), sys.executable or "", *also]      # D767
    return {real for word in words if (real := program_file(word))}


def is_interpreter(program, also=()):
    """D620: `program` is the very file of an interpreter the engine resolved (see `interpreters`), under whatever name it is given."""
    real = program_file(program)
    return bool(real) and real in interpreters(also)


def same_program(one, other):
    """D620: both words name the same file (links followed): `py` that leads to the form's `python3` is the form's runner."""
    real = program_file(one)
    return bool(real) and real == program_file(other)


def is_script(path):
    """D620: the file starts with `#!`: a program for another program (a wrapper, a shim), not an interpreter itself, whatever its name."""
    try:
        with open(path, "rb") as f:
            return f.read(2) == b"#!"
    except OSError:
        return False


_seen = {}


def describe(python):
    """{"python": its path, "python_version", "base"} of an interpreter (asked once per path), or None when it can't run."""
    path = python if os.path.sep in str(python) else shutil.which(str(python))
    if not path or not os.path.isfile(path):
        return None
    if path not in _seen:
        try:
            p = subprocess.run([path, "-c", _PROBE], capture_output=True, text=True, timeout=30)
            version, base = json.loads(p.stdout.strip().splitlines()[-1])
            _seen[path] = {"python": path, "python_version": version, "base": base}
        except (OSError, ValueError, IndexError, subprocess.TimeoutExpired):
            _seen[path] = None
    return _seen[path]


def own_first():
    """D767: on Windows the engine's own interpreter (in the app, the one inside it) is used before any other on the PATH. The sandbox there is another Windows
    user, and srt-win must change the access rights of the interpreter's folder to let it in, which only the folder's owner can: the Microsoft Store's Python
    (C:\\Program Files\\WindowsApps) and every Python installed for all users belong to the system, and each launch was refused ("1 of 6 path(s) could not be
    granted"). The engine's own already runs the wrapper of every launch, so it asks for no folder that is not granted anyway."""
    return sys.platform.startswith("win") and bool(sys.executable) and "%d.%d" % sys.version_info[:2] in VERSIONS


def base_python(d):
    """D767: the python an environment is made with. On Windows the real file in the interpreter's base folder: uv's base is a junction, pip resolves the
    environment's home through it, and the sandbox account may read the folder but not the junction. Elsewhere, and when there is no such file, as described."""
    real = os.path.join(os.path.realpath(d["base"]), "python.exe") if sys.platform.startswith("win") else ""
    return real if real and os.path.isfile(real) else d["python"]


def made_here(rec):
    """D767: whether a recorded environment was made from the interpreter in use now. Asked on Windows only: one made earlier from a Python of the system can
    never start in the sandbox, so it is made again. True elsewhere, and when there is no interpreter to compare with."""
    if not sys.platform.startswith("win"):
        return True
    d, _ = interpreter()
    return not d or os.path.normcase(os.path.realpath(str(rec.get("base") or ""))) == os.path.normcase(os.path.realpath(d["base"]))


def interpreter():
    """(what describe() gives, "") for the interpreter environments are made with, or (None, the plain reason)."""
    named = str(os.getenv("J2_RUN_PYTHON") or "").strip()
    if named:
        d = describe(os.path.expanduser(named))
        return (d, "") if d else (None, f"J2_RUN_PYTHON names {named}, which is not a Python that runs")
    if own_first() and (d := describe(sys.executable)):      # D767
        return d, ""
    for v in VERSIONS:
        if d := describe("python" + v):
            return d, ""
    own = describe(sys.executable) if sys.executable else None      # the interpreter this engine runs on, when it is one of them
    if own and own["python_version"].rsplit(".", 1)[0] in VERSIONS:
        return own, ""
    return None, ("no Python " + ", ".join(VERSIONS[::-1]) + " was found on this computer to make its environment "
                  "(install one, or set J2_RUN_PYTHON to one)")


def packages(text):
    """(packages, bad): the lines of a requirements.txt as "name==version", and the lines code will not install: an
    option (another index, a link, an editable install), a URL or path, or a package without an exact version."""
    good, bad = [], []
    for raw in text.splitlines():
        line = raw.split(" #", 1)[0].strip()
        if not line or line.startswith("#"):
            continue
        if PINNED.fullmatch(line):
            good.append(re.sub(r"\s+", "", line))
        else:
            bad.append(line)
    return good, bad


def env_python(env_dir):
    """The python of an environment folder."""
    return os.path.join(env_dir, "Scripts", "python.exe") if os.name == "nt" else os.path.join(env_dir, "bin", "python")


def link_chain(path, limit=40):
    """D636: every symlink met on the way from path to the file it names, each by its own path. A sandbox that may read
    only the real interpreter can't follow them: a venv's bin/python names uv's cpython-3.11-... link, not the
    cpython-3.11.17-... folder it points to, and the run is refused with "Operation not permitted" (exit 126)."""
    path, out = os.path.abspath(path), []
    for _ in range(limit):
        head, rest = os.sep, path.strip(os.sep).split(os.sep)
        for i, part in enumerate(rest):
            here = os.path.join(head, part)
            if os.path.islink(here):
                out.append(here)
                path = os.path.normpath(os.path.join(head, os.readlink(here), *rest[i + 1:]))
                break
            head = here
        else:
            break
    return list(dict.fromkeys(out))


def plan(folder):
    """None when the built folder has no requirements.txt. Else what code needs to know before it asks or runs:
    {"hash" (sha256 of the file), "packages", "bad" (lines for the builder to fix), "requirements" (its path), "dir"
    (the environment's folder), "ready" (installed and recorded), "problem" (why it can't be made: no interpreter,
    bad lines; "" when it can), and, once ready, "python", "python_version", "installed" ({name: version}) and
    "reads" (the folders a sandbox must let it read); before that, "base" (the interpreter it will be made with)}.
    D474: also None when the file names no package and has no bad line."""
    path = os.path.join(folder, REQUIREMENTS)
    try:
        with open(path, "rb") as f:
            raw = f.read()
    except OSError:
        return None
    digest = hashlib.sha256(raw).hexdigest()
    good, bad = packages(raw.decode("utf-8", "replace"))
    if not good and not bad:      # D474: a requirements.txt that names no package gets no environment and no install
        return None
    env_dir = os.path.join(data_dir(), "envs", digest[:24])
    out = {"hash": digest, "packages": good, "bad": bad, "requirements": path, "dir": env_dir, "ready": False,
           "problem": ""}
    try:
        with open(os.path.join(env_dir, RECORD), encoding="utf-8") as f:
            rec = json.load(f)
    except (OSError, ValueError):
        rec = None
    if rec and rec.get("requirements_sha256") == digest and os.path.isfile(env_python(env_dir)) and made_here(rec):      # D767
        return {**out, "ready": True, "python": env_python(env_dir), "python_version": rec.get("python_version"),
                "installed": rec.get("installed") or {},
                "reads": [env_dir] + [x for x in [rec.get("base")] if x] + link_chain(env_python(env_dir))}      # D636
    if bad:
        return {**out, "problem": "requirements.txt has lines code will not install: " + "; ".join(bad)}
    base, why = interpreter()
    return {**out, "base": base, "problem": why}


def bad_lines(p):
    """What the builder is told when its requirements.txt can't be installed as written ("" when it can)."""
    if not p or p["ready"] or not p["bad"]:
        return ""
    return ("- refused: requirements.txt may only name packages from PyPI, each with its exact version "
            "(name==1.2.3), one per line; no options, links or paths. Fix: " + "; ".join(p["bad"]))


def facts(p):
    """What a receipt records of a ready environment: the interpreter's path and version, the requirements hash and
    the installed packages with their versions."""
    return {"python": p["python"], "python_version": p.get("python_version"), "requirements_sha256": p["hash"],
            "installed": p.get("installed") or {}}


# D767: pip started so that it writes where each of its threads stands when it has not ended after STALL_SECONDS. One install stood still in the Windows sandbox for its
# whole time limit with no connection and no output, so nothing said why; now the receipt does.
STALL_SECONDS = 240
PIP = ("import faulthandler, runpy, sys; faulthandler.dump_traceback_later(int(sys.argv.pop(1)), file=sys.stderr); "
       "runpy.run_module('pip', run_name='__main__', alter_sys=True)")


def stood_at(text):
    """D767: the line pip's main thread stood at, out of the dump PIP asks for (the main thread is its last); "" when there is none."""
    _, found, last = tail(text).rpartition("(most recent call first):")
    return next((x.strip() for x in last.splitlines() if x.strip()), "") if found else ""


def install(p, timeout, sandbox=None, env=None):
    """Make the environment of a plan and install its packages, from PyPI only (the index is named, pip's own settings
    and environment variables are ignored). sandbox: the sandbox runtime's command (J2_SANDBOX=1), which then runs the
    install step with the network open to PYPI_HOSTS only and writes only in the environment's folder; making the
    empty environment needs no network and runs as a plain process. The record is written only after a clean install,
    so a failed one is never used; its folder is removed.
    env: the environment variables pip (and a package's own build code) gets; None: this process's own.
    {"ok", "exit", "stdout", "stderr" (tails), "seconds", "command" (the install step), "sandbox" (its settings, or
    None), "evidence", and when ok what facts() gives}."""
    env_dir, base, t0 = p["dir"], p["base"], time.time()
    py = env_python(env_dir)
    cmd = [py, "-m", "pip", "install", "--isolated", "--disable-pip-version-check", "--no-input", "--no-cache-dir",
           "--index-url", INDEX, "-r", p["requirements"]]
    tmp = os.path.join(env_dir, ".tmp")      # pip's working files stay inside the one folder the install may write
    out = {"ok": False, "exit": None, "stdout": "", "stderr": "", "command": cmd, "sandbox": None}
    shutil.rmtree(env_dir, ignore_errors=True)
    os.makedirs(os.path.dirname(env_dir), exist_ok=True)
    conf, sidecars, launch_env = None, [], None      # D571

    def failed(step, proc=None, why=""):
        shutil.rmtree(env_dir, ignore_errors=True)
        if proc is not None:
            out.update(exit=proc.returncode, stdout=tail(proc.stdout), stderr=tail(proc.stderr))
        last = next((x.strip() for x in reversed((out["stderr"] or out["stdout"]).splitlines()) if x.strip()), "no output")
        return {**out, "seconds": round(time.time() - t0, 2),
                "evidence": f"{step} {why or 'exited ' + str(out['exit'])} ({last[:200]})"}
    try:
        made = subprocess.run([base_python(base), "-m", "venv", env_dir], capture_output=True, text=True, timeout=timeout)
        if made.returncode != 0 or not os.path.isfile(py):
            return failed("making the environment", made)
        argv = cmd
        if sandbox:
            settings = {"network": {"allowedDomains": list(PYPI_HOSTS), "deniedDomains": []},
                        "filesystem": {"denyRead": ["~"], "allowWrite": [env_dir], "denyWrite": [],
                                       "allowRead": [env_dir, os.path.dirname(p["requirements"]), base["base"]]
                                                    + link_chain(py)}}      # D636: the links on the way to the interpreter
            fd, conf = tempfile.mkstemp(prefix=".install-", suffix=".json", dir=os.path.dirname(env_dir))
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(settings, f)
            from . import llm      # D571: the launch is llm's: a sidecar and a quoted command line on Windows, the same string as ever elsewhere
            run = [py, "-c", PIP, str(STALL_SECONDS), *cmd[3:]] if sys.platform.startswith("win") else cmd      # D767
            launch = llm.sandbox_launch(sandbox, conf, run, {"TMPDIR": tmp, "TEMP": tmp, "TMP": tmp} if sys.platform.startswith("win") else None,
                                        cwd=env_dir, scratch=os.path.dirname(env_dir))      # D571
            sidecars += launch.cleanup      # D571
            if launch.refused:      # D571
                return failed("the install", why=f"could not start: {launch.refused}")      # D571
            argv, out["sandbox"], launch_env = launch.argv, settings, launch.env      # D571
        os.makedirs(tmp, exist_ok=True)
        got = subprocess.run(argv, capture_output=True, text=True, timeout=timeout, cwd=env_dir,      # D469: pip starts in the one folder it may read
                             env={**(os.environ if env is None else env), **(launch_env or {}), "TMPDIR": tmp, "TEMP": tmp, "TMP": tmp})      # D571
        shutil.rmtree(tmp, ignore_errors=True)
        if got.returncode != 0:
            res = failed("installing the packages", got)
            if sandbox:      # D571: the sandbox could not start: never pip's failure
                from . import winsandbox
                if why := winsandbox.launch_failure(got.returncode, got.stderr or ""):
                    res = {**res, "could_not_start": True, "evidence": f"the sandbox could not start: {why}"}
            return res
        out.update(exit=0, stdout=tail(got.stdout), stderr=tail(got.stderr))
        listed = subprocess.run([py, "-m", "pip", "list", "--isolated", "--disable-pip-version-check", "--format=json"],
                                capture_output=True, text=True, timeout=timeout)
        try:
            installed = {x["name"]: x["version"] for x in json.loads(listed.stdout)}
        except (ValueError, KeyError, TypeError):
            return failed("listing the installed packages", listed)
        rec = {"requirements_sha256": p["hash"], "python_version": base["python_version"], "base": base["base"],
               "made_with": base["python"], "installed": installed, "t": time.strftime("%Y-%m-%dT%H:%M:%S")}
        with open(os.path.join(env_dir, RECORD), "w", encoding="utf-8") as f:
            json.dump(rec, f, indent=1)
        return {**out, "ok": True, "seconds": round(time.time() - t0, 2), "python": py,
                "python_version": base["python_version"], "requirements_sha256": p["hash"], "installed": installed,
                "evidence": f"installed {len(p['packages'])} package(s) from PyPI into {env_dir} "
                            f"(Python {base['python_version']}, {len(installed)} with what they need)"}
    except subprocess.TimeoutExpired as e:
        out.update(stdout=tail(e.stdout), stderr=tail(e.stderr))
        if sandbox:      # D767: stopped, it handed nothing back, and the folder could not be removed
            from . import llm
            llm.take_back([env_dir], os.path.dirname(env_dir))
        at = stood_at(e.stderr)      # D767
        return failed("the install", why=f"ran past {timeout:g}s and was stopped" + (f"; it stood at {at}" if at else ""))
    except OSError as e:
        return failed("the install", why=f"could not start: {e}")
    finally:
        if conf:
            os.unlink(conf)
        for x in sidecars:      # D571
            if os.path.exists(x):
                os.unlink(x)


def top_imports(path):
    """The modules a script imports at its top level (statements of the module itself, not ones inside a function, a
    try or an if), by their first name. [] when the file can't be read as Python."""
    try:
        with open(path, encoding="utf-8") as f:
            tree = ast.parse(f.read())
    except (OSError, SyntaxError, ValueError):
        return []
    names = []
    for node in tree.body:
        if isinstance(node, ast.Import):
            names += [a.name.split(".")[0] for a in node.names]
        elif isinstance(node, ast.ImportFrom) and not node.level and node.module:
            names.append(node.module.split(".")[0])
    return list(dict.fromkeys(names))


_OPTIONAL_ERRORS = {"ImportError", "ModuleNotFoundError", "Exception", "BaseException"}
_NOT_RUN_DIRS = {"tests", "test", "__pycache__", "node_modules", ".venv", "venv", "site-packages", ".git"}


def _optional(handlers):
    """Whether a try's handlers catch a failed import (a bare except, ImportError, ModuleNotFoundError or wider): what it imports is optional."""
    for h in handlers:
        kinds = h.type.elts if isinstance(h.type, ast.Tuple) else [h.type]
        if h.type is None or any(isinstance(k, ast.Name) and k.id in _OPTIONAL_ERRORS for k in kinds):
            return True
    return False


def needed_imports(folder):
    """D780: the modules the code of a built folder imports wherever the import stands (inside a function too), by their first name, when a
    missing one would stop it: not one in a test, an installed folder (one with a pyvenv.cfg), an `if TYPE_CHECKING:` block or a `try` that
    catches the failed import, and never a module of Python's own library (one only some platforms have, `fcntl`, `winreg`, included).
    The Pulse run of 2026-12-21 imported google.auth and requests inside its functions, wrote no requirements.txt, and its first real run
    failed on a ModuleNotFoundError that the look at the script's top-level imports had not seen."""
    stdlib = set(getattr(sys, "stdlib_module_names", ())) | set(sys.builtin_module_names)
    names = []

    def walk(node, skip):
        if isinstance(node, ast.Try):
            inner = skip or _optional(node.handlers)
            for n in node.body:
                walk(n, inner)
            for n in node.handlers + node.orelse + node.finalbody:
                walk(n, skip)
            return
        if isinstance(node, ast.If) and "TYPE_CHECKING" in ast.dump(node.test):
            for n in node.orelse:
                walk(n, skip)
            return
        if not skip and isinstance(node, ast.Import):
            names.extend(a.name.split(".")[0] for a in node.names)
        elif not skip and isinstance(node, ast.ImportFrom) and not node.level and node.module and node.module != "__future__":
            names.append(node.module.split(".")[0])
        for n in ast.iter_child_nodes(node):
            walk(n, skip)

    for here, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if d not in _NOT_RUN_DIRS and not os.path.isfile(os.path.join(here, d, "pyvenv.cfg")))
        for name in sorted(files):
            if not name.endswith(".py") or name.startswith("test_") or name.endswith("_test.py") or name == "conftest.py":
                continue
            try:
                with open(os.path.join(here, name), encoding="utf-8") as f:
                    walk(ast.parse(f.read()), False)
            except (OSError, SyntaxError, ValueError):
                continue
    return [n for n in dict.fromkeys(names) if n not in stdlib]


def script_of(command, folder):
    """The built script a command runs: its first argument that is a .py file in the built folder, or None."""
    for x in list(command or [])[1:]:
        p = os.path.join(folder, x)
        if not os.path.isabs(x) and x.endswith(".py") and os.path.isfile(p):
            return p
    return None


def missing_imports(python, script, timeout=60):
    """The top-level imports of a script, and (D780) the imports the code of its folder needs wherever they stand (`needed_imports`), that do not
    resolve with this python (the script's own folder counts, so a module built beside it resolves). Nothing is imported or run: only looked
    up. None when the lookup could not run."""
    names = list(dict.fromkeys(top_imports(script) + needed_imports(os.path.dirname(os.path.abspath(script)))))
    if not names:
        return []
    exe = python if os.path.sep in str(python) else shutil.which(str(python))
    if not exe:
        return None
    try:
        p = subprocess.run([exe, "-c", _FIND, os.path.dirname(os.path.abspath(script))] + names,
                           capture_output=True, text=True, timeout=timeout, cwd=os.path.dirname(os.path.abspath(script)))
        return list(json.loads(p.stdout.strip().splitlines()[-1]))
    except (OSError, ValueError, IndexError, subprocess.TimeoutExpired):
        return None


if __name__ == "__main__":      # python j2_runenv.py <built folder>: what code would do with it, nothing installed
    print(json.dumps(plan(sys.argv[1]) if len(sys.argv) > 1 else interpreter(), indent=1, default=str))
