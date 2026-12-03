"""What a run recorded about the program it built (D475): its entry script, the command of its real run, its test scripts.

Sutra's own module (not vendored). The library's Artifacts shelf shows a program's scripts apart from its notes and its data, and
says which script is the entry and which is a test. Those two are FACTS OF THE RUN, read here from what code wrote while the run
worked; nothing is guessed from a file's name:

    receipts.jsonl   `real_run` rows (the engine's receipt of each real run): `command`, `folder`, `settings` and `secret_files`
                     (names only are given out), `ran`, `exit`, `t`, and `sha256`, whose keys are the BUILT FILES the command names
                     (j2.real_run records exactly those). The entry script is the built file of the last real run's command.
                     `test-passed` rows (code's own run of a test): `target` is the test script, `pass`, `evidence`, `t`.
    run_output/<id>.json   the record of a real run that started (P49): its `status` (passed, partial, failed, not_judged).
    snapshot.json    the output type as the run had it: `entry_file` (when the type names one concrete file) and the form's
                     `test_runner`. Used only when no real run named a built file.

    facts(run_dir, folder, project=None, home=None)
                             -> {"entry": [...], "entry_from": "real run" | "type" | None, "command": [...] | None,
                                 "folder": str | None, "given": [names], "real_run": {...} | None, "real_runs": n,
                                 "tests": [{"file", "pass", "time", "evidence"}], "test_runner": [...] | None}
                                or None when the run folder cannot be read. Paths are relative to the program's folder.

NAMES ONLY (D480). This is a view: the record on disk keeps what ran, and what is given out says no more than a person needs to read it.
    `given`     the names of the settings and secret files, never a value (D475).
    `command`   shown_command: an argument that is the value of a setting or the path of a secret file is `<ITS_NAME>`; any other
                absolute or home path is the file's name alone; a path inside the folder it ran in is relative to it. `--flag=value` is
                treated by its value. Everything else is as recorded.
    `folder`    shown_folder: relative to the project's folder (`project`: "." when it is that folder), else `~/...` under the home
                folder, else the folder's name alone. Never an absolute path.
Nothing here raises: a record that is missing or damaged leaves its part empty."""
import json
import os

__all__ = ["facts", "shown_command", "shown_folder", "EVIDENCE_MAX"]

EVIDENCE_MAX = 200          # characters of a receipt's evidence line the catalog carries
RECEIPTS_MAX = 5_000_000    # a receipts file larger than this is not read (a run writes a few hundred KB)
STATUSES = ("passed", "partial", "failed", "not_judged")


def _json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _rows(path):
    try:
        if os.path.getsize(path) > RECEIPTS_MAX:
            return []
        with open(path, encoding="utf-8", errors="replace") as f:
            lines = f.read().splitlines()
    except OSError:
        return []
    out = []
    for line in lines:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if isinstance(row, dict):
            out.append(row)
    return out


def _inside(folder, name):
    """`name` as a path inside the program's folder ("" when it is not a plain relative path): "./a.py" and "<folder>/a.py" are "a.py"."""
    if not isinstance(name, str) or not name or os.path.isabs(name) or "\\" in name:
        return ""
    parts = [p for p in name.replace(os.sep, "/").split("/") if p not in ("", ".")]
    if not parts or ".." in parts:
        return ""
    if folder and parts[0] == folder and len(parts) > 1:
        parts = parts[1:]
    return "/".join(parts)


def _names(value):
    return sorted(str(k) for k in value) if isinstance(value, dict) else []


def _status(run_dir, row):
    """How the real run of a receipt row ended: the record's own word when it has one, else what the receipt says."""
    link = row.get("run_output")
    if isinstance(link, str) and link.startswith("run_output/") and ".." not in link.split("/") and link.endswith(".json"):
        record = _json(os.path.join(run_dir, link))
        if isinstance(record, dict) and record.get("status") in STATUSES:
            return record["status"]
    if not row.get("ran"):
        return "not run"
    return "ran" if row.get("exit") == 0 else "failed"


def _under(path, base):
    """`path` relative to `base` when it is that folder or inside it, else None. Both absolute; compared as written and as real paths."""
    if not (isinstance(path, str) and isinstance(base, str) and os.path.isabs(path) and os.path.isabs(base)):
        return None
    for p, b in ((os.path.normpath(path), os.path.normpath(base)), (os.path.realpath(path), os.path.realpath(base))):
        if p == b:
            return "."
        if p.startswith(b.rstrip(os.sep) + os.sep):
            return os.path.relpath(p, b)
    return None


def shown_folder(folder, project=None, home=None):
    """The folder a real run ran in, as the view names it: never an absolute path."""
    if not isinstance(folder, str) or not folder:
        return None
    if not os.path.isabs(folder):
        return _inside("", folder) or None
    inside = _under(folder, project) if project else None
    if inside is not None:
        return inside
    home = home if home is not None else os.path.expanduser("~")
    inside = _under(folder, home) if home and os.path.isabs(home) else None
    if inside is not None:
        return "~" if inside == "." else "~/" + inside.replace(os.sep, "/")
    return os.path.basename(os.path.normpath(folder)) or None


def shown_command(command, ran_in=None, settings=None, secret_files=None):
    """The command of a real run, as the view shows it (see NAMES ONLY above). `settings` and `secret_files` are the receipt's own
    {name: value}; a value of two characters or fewer is not looked for (it would match ordinary arguments)."""
    if not isinstance(command, list):
        return None
    named = {}
    for source in (settings, secret_files):
        for name, value in (source.items() if isinstance(source, dict) else ()):
            if isinstance(value, str) and len(value) > 2:
                named.setdefault(value, str(name))

    def one(arg):
        if arg in named:
            return f"<{named[arg]}>"
        if arg.startswith("~") or os.path.isabs(arg):
            inside = _under(arg, ran_in) if ran_in and os.path.isabs(arg) else None
            if inside not in (None, "."):
                return inside.replace(os.sep, "/")
            return os.path.basename(os.path.normpath(arg)) or "."
        return arg

    out = []
    for arg in (str(x) for x in command):
        flag, eq, value = arg.partition("=")
        out.append(flag + eq + one(value) if eq and flag.startswith("-") else one(arg))
    return out


def facts(run_dir, folder, project=None, home=None):
    if not run_dir or not os.path.isdir(run_dir):
        return None
    folder = str(folder or "").strip("/")
    receipts = _rows(os.path.join(run_dir, "receipts.jsonl"))
    real = [r for r in receipts if r.get("type") == "real_run"]
    last = real[-1] if real else None
    entry, entry_from, command = [], None, None
    if last is not None:
        command = [str(x) for x in last.get("command")] if isinstance(last.get("command"), list) else None
        built = last.get("sha256") if isinstance(last.get("sha256"), dict) else {}
        named = [x for x in (command or [])[1:] if x in built]              # in the command's own order
        entry = [p for p in (_inside(folder, x) for x in named) if p]
        entry_from = "real run" if entry else None
    snapshot = _json(os.path.join(run_dir, "snapshot.json")) or {}
    kind = (snapshot.get("types") or {}).get(snapshot.get("output")) if isinstance(snapshot.get("types"), dict) else None
    if not entry and isinstance(kind, dict):
        named = _inside(folder, kind.get("entry_file"))
        if named and "*" not in named:
            entry, entry_from = [named], "type"
    runner = snapshot.get("test_runner")
    tests = {}
    for r in receipts:                                                       # the last receipt of each test script
        if r.get("type") == "test-passed" and _inside(folder, r.get("target")):
            tests[_inside(folder, r.get("target"))] = {"file": _inside(folder, r.get("target")), "pass": r.get("pass") is True,
                                                        "time": r.get("t") if isinstance(r.get("t"), str) else None,
                                                        "evidence": str(r.get("evidence") or "")[:EVIDENCE_MAX]}
    ran_in = last.get("folder") if last is not None and isinstance(last.get("folder"), str) else None
    return {"entry": entry, "entry_from": entry_from,
            "command": shown_command(command, ran_in, last.get("settings"), last.get("secret_files")) if last is not None else None,
            "folder": shown_folder(ran_in, project, home),
            "given": sorted(set(_names(last.get("settings")) + _names(last.get("secret_files")))) if last is not None else [],
            "real_run": None if last is None else {"id": last.get("id") if isinstance(last.get("id"), str) else None, "workflow": last.get("workflow"),
                                                    "ran": bool(last.get("ran")), "exit": last.get("exit") if isinstance(last.get("exit"), int) else None,
                                                    "status": _status(run_dir, last), "time": last.get("t") if isinstance(last.get("t"), str) else None},
            "real_runs": len(real), "tests": [tests[k] for k in sorted(tests)],
            "test_runner": [str(x) for x in runner] if isinstance(runner, list) and runner else None}
