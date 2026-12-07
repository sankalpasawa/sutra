"""Audit's own evidence about what a built program does (patch P88, D550).

Sutra's own module, not a vendored file: `j2.py` imports it as `j2_probe`. Before P88 Audit judged a program from its text,
the builder's own test (one exit code for many items) and, once at the very end, a real run it saw 1500 characters of. Three
pieces give it evidence of behaviour:

  entry_problem(...)      why a planned real run's command would not start, looked up on every audit (condition C6 of the
                          agent form), so a broken entry point goes back to the build and is not found by the real run
  scenario_files(code)    Audit's own scenarios (code it wrote from the brief) and the harness that runs them, written into
                          the test rerun's copy of the folder; scenario_results() reads what the harness printed
  file_view(...)          what the files a real run created or changed hold afterwards, as text (a SQLite file as its
                          tables), for Audit's reading of the real run
  reply_tokens(rows)      Audit's reply budget: 1600 tokens were about 50 a finding for a 25-item charter
"""
import json
import os
import re
import shutil
import sqlite3
import subprocess

from . import runenv

SCENARIOS = "_audit_scenarios.py"
HARNESS = "_audit_harness.py"
MARK = "AUDIT-SCENARIO "
DETAIL = 600          # characters of one scenario's failure kept
FILE_CHARS = 4000     # characters of one file file_view shows
ROWS = 10             # rows of a SQLite table file_view shows

# Looks a module up the way `python -m` would, from the working directory: only its parent packages' __init__ run.
_SPEC = ("import importlib.util, sys\n"
         "try:\n    found = importlib.util.find_spec(sys.argv[1]) is not None\n"
         "except Exception as e:\n    print(f'{type(e).__name__}: {e}'); sys.exit(3)\n"
         "sys.exit(0 if found else 3)\n")

_HARNESS = f'''import json, sys, traceback
sys.path.insert(0, ".")


def say(name, result, detail=""):
    print({MARK!r} + json.dumps({{"name": name, "result": result, "detail": detail[-{DETAIL}:]}}), flush=True)


try:
    import _audit_scenarios as s
except BaseException:
    say("(loading the scenarios)", "error", traceback.format_exc(limit=3))
    sys.exit(0)
for name in sorted(n for n in dir(s) if n.startswith("scenario_") and callable(getattr(s, n))):
    try:
        getattr(s, name)()
        say(name, "passed")
    except AssertionError as e:
        say(name, "failed", str(e) or traceback.format_exc(limit=2))
    except SystemExit as e:
        say(name, "passed") if e.code in (0, None) else say(name, "error", f"SystemExit({{e.code!r}})")
    except BaseException:
        say(name, "error", traceback.format_exc(limit=3))
'''


def entry_problem(command, folder, out_dir, env=None, timeout=60):
    """"" when a real run's command would start; else why not. `command` is as code runs it (its environment's python
    swapped in), `folder` the plan's folder (the real run's working directory), `out_dir` the built folder (a script argument
    resolves there first, as real_run resolves it). Only a python command is looked into: `-m module` is looked up from
    `folder` with `env` (the run's environment), a script must exist, compile and have its imports resolve. Nothing is run."""
    cmd = [str(x) for x in command or []]
    if not cmd:
        return "it names no command"
    if not os.path.isdir(folder):
        return f"its folder {folder} is not a folder"
    if not runenv.is_python(cmd[0]):
        return ""
    exe = cmd[0] if os.path.sep in cmd[0] else shutil.which(cmd[0])
    if not exe:
        return f"{cmd[0]} is not on this computer"
    if "-m" in cmd[1:]:
        mod = (cmd[cmd.index("-m", 1) + 1:] or [""])[0]
        try:
            p = subprocess.run([exe, "-c", _SPEC, mod], cwd=folder, capture_output=True, text=True, timeout=timeout, env=env)
        except (OSError, subprocess.TimeoutExpired) as e:
            return f"python -m {mod} could not be looked up: {e}"
        said = (p.stdout + p.stderr).strip().splitlines()
        return "" if p.returncode == 0 else (f"python -m {mod} would not start: no module {mod} is found from {folder}"
                                             + (f" ({said[-1][:200]})" if said else ""))
    script = next((x for x in cmd[1:] if x.endswith(".py")), None)
    if not script:
        return ""
    path = next((p for p in ([script] if os.path.isabs(script) else [os.path.join(out_dir, script), os.path.join(folder, script)])
                 if os.path.isfile(p)), None)
    if not path:
        return f"{script} is in neither the built folder nor {folder}"
    try:
        with open(path, encoding="utf-8") as f:
            compile(f.read(), path, "exec")
    except (SyntaxError, UnicodeDecodeError, ValueError) as e:
        return f"{script} does not compile: {e}"
    missing = runenv.missing_imports(exe, path, timeout)
    return f"{script} imports {', '.join(missing)}, which do not resolve" if missing else ""


def scenario_files(code):
    """{relative path: text}: Audit's scenarios and the harness, for sandbox_rerun's `extra` (target HARNESS)."""
    return {SCENARIOS: code, HARNESS: _HARNESS}


def scenario_results(output):
    """[{name, item, result ("passed" | "failed" | "error"), detail}] from the harness's lines in `output`; item is the
    number in scenario_<n>_..., else None."""
    out = []
    for line in str(output or "").splitlines():
        if not line.startswith(MARK):
            continue
        try:
            x = json.loads(line[len(MARK):])
        except ValueError:
            continue
        m = re.match(r"scenario_(\d+)_", x.get("name", ""))
        out.append({"name": x.get("name", ""), "item": int(m.group(1)) if m else None, "result": x.get("result"),
                    "detail": x.get("detail", "")})
    return out


def _sqlite(path):
    """A SQLite file as text: each table, its columns, row count and first ROWS rows. None when it is not one."""
    try:
        with open(path, "rb") as f:
            if f.read(16) != b"SQLite format 3\x00":
                return None
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    except (OSError, sqlite3.Error):
        return None
    try:
        out = []
        for (t,) in con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"):
            q = '"' + t.replace('"', '""') + '"'
            cur = con.execute(f"SELECT * FROM {q} LIMIT {ROWS}")
            cols = [d[0] for d in cur.description]
            n = con.execute(f"SELECT COUNT(*) FROM {q}").fetchone()[0]
            out.append(f"table {t} ({', '.join(cols)}): {n} row(s)" + "".join(f"\n  {repr(r)[:300]}" for r in cur.fetchall()))
        return "\n".join(out) or "a SQLite database with no table"
    except sqlite3.Error as e:
        return f"a SQLite database that could not be read: {e}"
    finally:
        con.close()


def _text(path):
    """A file's text (a log or JSON lines file: its end), or what it is when it is not text."""
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as f:
            raw = f.read(1 << 20)
    except OSError as e:
        return f"unreadable ({e.strerror or e})"
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return f"not text, {size:,} bytes"
    if "\x00" in text:
        return f"not text, {size:,} bytes"
    if len(text) <= FILE_CHARS:
        return text
    tail = path.endswith((".jsonl", ".log", ".csv", ".tsv"))
    return (f"[its last {FILE_CHARS:,} of {size:,} bytes]\n" + text[-FILE_CHARS:]) if tail else \
        (text[:FILE_CHARS] + f"\n[its first {FILE_CHARS:,} of {size:,} bytes]")


def file_view(folder, paths, cap=12000, redact=None):
    """What the files at `paths` (relative to `folder`) hold now, at most `cap` characters, each after a --- path --- line;
    `redact` (a callable) hides secrets. "none" without paths."""
    parts, left, shown = [], cap, 0
    for rel in paths:
        p = os.path.join(folder, rel)
        piece = f"--- {rel} ---\n" + ((_sqlite(p) or _text(p)) if os.path.isfile(p) else "not there")
        if len(piece) > left:
            if left > 200:
                parts.append(piece[:left] + "\n[cut by code]")
                shown += 1
            break
        parts.append(piece)
        left -= len(piece)
        shown += 1
    text = "\n".join(parts) + (f"\n({len(paths) - shown} more file(s) not shown)" if shown < len(paths) else "")
    return (redact(text) if redact else text) if paths else "none"


def reply_tokens(rows):
    """Audit's reply budget for `rows` findings and rubric rows: 1600 up to 10, then 120 more a row, at most 8000."""
    return min(8000, 1600 + 120 * max(0, rows - 10))
