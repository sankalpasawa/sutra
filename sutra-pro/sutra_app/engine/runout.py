"""What a real run left behind, kept by code (patch P49, D464).

Sutra's own module, not a vendored file: `j2.py` imports it as `j2_runout` (P49) and calls it from `_real_run_once`; the
routes of `engine/api/run_output.py` read what it wrote. The limits and the Open file list are data (`run_output.json`,
beside this file).

For every real run that started, passed or failed, code writes `<run>/run_output/<receipt id>.json` (schema run-output/1):

    receipt, workflow, command, folder      which run, and where it wrote (folder_shown: the same, the home folder written ~)
    started_at, ended_at, exit, timed_out   exit is None when it was stopped at the time limit
    stdout, stderr                          {tail, lines_total, truncated}: the last lines of each, redacted
    files                                   {created, changed, deleted}: relative paths, sizes, sha256 (a changed file before
                                            and after); files_truncated when the lists stop at max_files
    results                                 the files it wrote that the plan's expect.created names
    main_result                             None, or {path, exists, size, sha256, text, copy, copied, redacted, note, lines}
    expect_mismatch, status, summary        filled by finish(): "passed" | "partial" | "failed" | "not_judged" (Audit's call was refused, P51, D467), and {text, by, at}
    limits                                  the limits it was written with

The main result is the one file the run wrote that the plan's `expect.created` names: created, or already there and
written again (a repeated run). Several such files are listed in `results` and none is picked; a run that failed (a non-zero exit or the time limit) has no main result. Only the main
result is copied, whole, to `<run>/run_output/<receipt id>/result/<name>`, when it is at most copy_cap_bytes: a text file
is redacted before it is written (`redacted` says whether anything was replaced; `sha256` is always the original file's),
any other file is copied as it is. A larger file is not copied, and `note` says so.

The real_run receipt row gains: id, run_output (the record's path, relative to the run folder), result ("" when there is
none), created, changed, deleted (relative paths, at most max_files over the three) and files_truncated.

  snapshot(folder)                {path: {size, sha256}} of every file below a folder; tree() is J2's _tree() shape of it
  record(...)                     writes the record and the copy; returns the row's keys
  finish(run_dir, path, ...)      writes status, expect_mismatch and summary into a record
  code_summary(rec, ...)          the summary code writes when Audit was not called
  summary_of(rec, said, ...)      the summary that is stored: Audit's when it wrote one, else code's
  audit_result_line(run_dir, x)   what Audit is shown of the main result
  preview(run_dir, rec)           the first part of a copied text result, for Audit
  load(run_dir, rid)              a record by its receipt id, or None
  chunk(run_dir, rid, offset, n)  one part of the copied result (text), or the whole of it (not text)
  whole(run_dir, rec)             the copied result's bytes, for a download
  page(run_dir, rid)              the copied result as the app renders it in a frame: a document, a page or a drawing
  target(run_dir, rid, action)    the command that opens the result or shows it in its folder; Refused with plain words
"""
import codecs
import fnmatch
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import time

from sutra_app import linksafe

__all__ = ["SCHEMA", "Refused", "config", "limits", "snapshot", "tree", "output_tail", "rewritten", "as_planned", "main_result", "receipt_id", "redactor",
           "record", "finish", "code_summary", "summary_of", "audit_result_line", "preview", "load", "row_of", "chunk", "whole", "page", "target", "file_command", "text_of"]

SCHEMA = "run-output/1"
HERE = os.path.dirname(os.path.abspath(__file__))
RECEIPT = re.compile(r"rr-[A-Za-z0-9][A-Za-z0-9_.-]{0,80}-[0-9]{1,6}")
BLOCK = 1 << 20
_CONFIG = {}


class Refused(Exception):
    """A result route cannot do what was asked; the message is plain words for the person."""


def config():
    """run_output.json, read once."""
    if not _CONFIG:
        with open(os.path.join(HERE, "run_output.json"), encoding="utf-8") as f:
            _CONFIG.update(json.load(f))
    return _CONFIG


def limits():
    return dict(config()["limits"])


def _sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(BLOCK), b""):
            h.update(block)
    return h.hexdigest()


def snapshot(root):
    """{relative path: {"size", "sha256"}} of every file under root, read in blocks. A file that cannot be read (a broken
    link, no permission) is {"size": None, "sha256": "unreadable"}, never raised (J2's _tree, D452 review R1-3). D612: a named pipe,
    a socket, a device or a link that leaves the folder is unreadable too and is never opened (a pipe a builder's shell made
    would block the read for ever); a link that stays inside the folder is followed, as before."""
    out = {}
    for r, _, fs in os.walk(root):
        for name in fs:
            p = os.path.join(r, name)
            try:
                sha, size = linksafe.digest(root, p, inside_links=True)
                row = {"size": size, "sha256": sha}
            except OSError:
                row = {"size": None, "sha256": "unreadable"}
            out[os.path.relpath(p, root).replace(os.sep, "/")] = row
    return out


def tree(snap):
    """J2's _tree() shape of a snapshot: {relative path: sha256}."""
    return {k: v["sha256"] for k, v in snap.items()}


def output_tail(text, lines, max_bytes):
    """{"tail", "lines_total", "truncated"}: the last `lines` lines of a stream, never more than max_bytes of them."""
    rows = str(text or "").splitlines()
    tail = "\n".join(rows[-lines:]) if lines > 0 else ""
    raw = tail.encode("utf-8")
    cut = raw[-max_bytes:].decode("utf-8", "ignore") if len(raw) > max_bytes else tail
    return {"tail": cut, "lines_total": len(rows), "truncated": len(rows) > lines or cut != tail}


def _named(expect, key, path):
    return any(isinstance(g, str) and fnmatch.fnmatchcase(path, g) for g in (expect.get(key) if isinstance(expect, dict) else None) or [])


def rewritten(expect, changed):
    """The changed files that the plan's expect.created names (and its expect.changed does not): files the run was planned
    to write that were already there, as on every run of a program after its first."""
    return [p for p in changed if _named(expect, "created", p) and not _named(expect, "changed", p)]


def as_planned(expect, diff):
    """A run's {created, changed, deleted} as P35's expect is checked against it: a file expect.created names that was
    already there and was written again counts as created, so a repeated run still does what its plan said. The row and
    the record keep the real lists."""
    moved = set(rewritten(expect, diff.get("changed") or []))
    return {**diff, "created": sorted(set(diff.get("created") or []) | moved),
            "changed": [p for p in diff.get("changed") or [] if p not in moved]}


def main_result(expect, created, changed=()):
    """(the main result or "", the candidates): the files the run wrote that the plan's expect.created names (paths or
    globs, as P35 matches them): created, or already there and written again. One candidate is the main result; none or
    several: "" (no guess)."""
    hits = sorted([p for p in created if _named(expect, "created", p)] + rewritten(expect, changed))
    return (hits[0] if len(hits) == 1 else ""), hits


def receipt_id(run_dir, wid):
    """The id of a real run's receipt, which names its record: rr-<workflow>-<n>, n counting that workflow's records."""
    folder, n = os.path.join(run_dir, config()["folder"]), 1
    while os.path.exists(os.path.join(folder, f"rr-{wid}-{n}.json")):
        n += 1
    return f"rr-{wid}-{n}"


def redactor(rr=None):
    """What hides secrets in everything this module writes: the app's own Redactor (the .env values and the secret-named
    environment), and the contents of the files the plan names in secret_files (read here, never written anywhere)."""
    extra = []
    for p in ((rr or {}).get("secret_files") or {}).values():
        try:
            with open(p, encoding="utf-8", errors="replace") as f:
                extra += [x.strip() for x in f.read().splitlines()]
        except OSError:
            continue
    extra = sorted({x for x in extra if len(x) >= 8}, key=len, reverse=True)
    try:
        from sutra_app.config import default_env_file
        from sutra_app.orchestrator.redact import Redactor
        return Redactor(default_env_file(), extra=extra)
    except Exception:      # the app's Redactor is not there (a bare engine): the plan's secret files are still hidden

        def plain(text):
            for v in extra:
                text = text.replace(v, "[redacted]")
            return text
        return plain


def _inside(path, root):
    path, root = os.path.realpath(path), os.path.realpath(root)
    return path != root and os.path.commonpath([path, root]) == root


def _home(path):
    """A path as a person reads it: the home folder written ~."""
    home, p = os.path.expanduser("~").rstrip(os.sep), str(path)
    return "~" + p[len(home):] if home and (p == home or p.startswith(home + os.sep)) else p


def _text_of(data):
    """The text of a file's bytes, or None when it is not text (a zero byte, or not UTF-8)."""
    if b"\0" in data:
        return None
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return None


def _copy_main(run_dir, rid, folder, rel, redact, cap):
    """The main result's entry of the record, with its copy made when it is small enough."""
    src = os.path.join(folder, rel)
    if not (_inside(src, folder) and os.path.isfile(src)):
        return {"path": rel, "exists": False}
    try:      # D612 (P142): the folder may be a builder's, and a process its shell left running can swap the file for a link or a pipe at any moment: never followed out of the folder, never waited on
        sha, size = linksafe.digest(folder, src, inside_links=True)
    except OSError:
        return {"path": rel, "exists": False}
    main = {"path": rel, "exists": True, "size": size, "sha256": sha, "text": None, "copy": None, "copied": False,
            "redacted": False, "note": ""}
    if size > cap:
        main["note"] = f"larger than {cap:,} bytes, so it was not copied; it is in its folder"
        return main
    try:
        with linksafe.open_regular(folder, src, inside_links=True) as (f, _st):
            data = f.read(cap + 1)
    except OSError:
        main["note"] = "it could not be read, so it was not copied; it is in its folder"
        return main
    if len(data) > cap:      # it grew while it was read
        main["note"] = f"larger than {cap:,} bytes, so it was not copied; it is in its folder"
        return main
    text = _text_of(data)
    copy = f"{config()['folder']}/{rid}/result/{os.path.basename(rel)}"
    dest = os.path.join(run_dir, copy)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if text is None:
        with open(dest, "wb") as f:
            f.write(data)
    else:
        clean = redact(text)
        main["redacted"] = clean != text
        with open(dest, "w", encoding="utf-8", newline="") as f:
            f.write(clean)
    main.update(text=text is not None, copy=copy, copied=True)
    if text is not None:
        main["lines"] = text.count("\n") + (1 if text and not text.endswith("\n") else 0)      # for a table's row count
    return main


def record(run_dir, wid, rr, res, capture, before, after, started_at, ended_at, redact=None, dry_run=False):
    """Write the record of a real run that started (res["ran"]) and, when it has one, the copy of its main result. before
    and after: snapshot() of the folder it writes, just before and just after the command. capture: {"stdout", "stderr"},
    all it printed. Returns what the receipt row gains. dry_run (D502): the record of a real-data dry run, which read the real data
    and sent nothing; it says so ("dry_run": true) and the Result tab labels it."""
    redact = redact or redactor(rr)
    lim, rid, folder = limits(), receipt_id(run_dir, wid), os.path.realpath(rr["folder"])
    files = {"created": [{"path": k, **after[k]} for k in sorted(after) if k not in before],
             "changed": [{"path": k, "before": before[k], "after": after[k]} for k in sorted(after)
                         if k in before and after[k] != before[k]],
             "deleted": [{"path": k, **before[k]} for k in sorted(before) if k not in after]}
    total, left = sum(len(v) for v in files.values()), lim["max_files"]
    result, hits = main_result(rr.get("expect"), [x["path"] for x in files["created"]], [x["path"] for x in files["changed"]])
    for k in files:      # max_files over the three lists, in this order
        files[k], left = files[k][:left], max(0, left - len(files[k]))
    failed = res.get("exit") != 0
    main = None if failed or not result else _copy_main(run_dir, rid, folder, result, redact, lim["copy_cap_bytes"])
    if main is not None and not main["exists"]:
        main = None
    rec = {"schema": SCHEMA, "receipt": rid, "workflow": wid, "command": [redact(str(x)) for x in rr["command"]],
           "folder": rr["folder"], "folder_shown": _home(rr["folder"]), "started_at": started_at, "ended_at": ended_at, "exit": res.get("exit"),
           "timed_out": res.get("exit") is None, "main_result": main, "results": hits, "files": files,
           "files_truncated": total > lim["max_files"],
           "stdout": output_tail(redact(str(capture.get("stdout") or "")), lim["stdout_lines"], lim["tail_bytes"]),
           "stderr": output_tail(redact(str(capture.get("stderr") or "")), lim["stderr_lines"], lim["tail_bytes"]),
           "expect_mismatch": "", "status": "failed" if failed else "passed", "summary": None, "limits": lim,
           **({"dry_run": True} if dry_run else {})}
    path = f"{config()['folder']}/{rid}.json"
    _write(os.path.join(run_dir, path), rec)
    return {"id": rid, "run_output": path, "result": main["path"] if main else "",
            **{k: [x["path"] for x in v] for k, v in files.items()}, "files_truncated": rec["files_truncated"]}


def _write(path, rec):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(rec, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def _read(path):
    try:
        with open(path, encoding="utf-8") as f:
            rec = json.load(f)
    except (OSError, ValueError):
        return None
    return rec if isinstance(rec, dict) and rec.get("schema") == SCHEMA else None


def _counts(rec):
    f = rec.get("files") or {}
    word = lambda n, w: f"{n} file{'' if n == 1 else 's'} {w}"
    parts = [word(len(f.get(k) or []), k) for k in ("created", "changed", "deleted") if f.get(k)]
    return (", ".join(parts) if parts else "no file created, changed or deleted") + (" (the list is cut short)" if rec.get("files_truncated") else "")


def code_summary(rec, mismatch="", unmet=()):
    """(status, text) of a real run when Audit wrote no summary: plain lines from the record alone. status is "failed"
    (a non-zero exit or the time limit), "partial" (it exited 0, but it did not do what the plan said, or an item it
    decides did not pass: unmet, the reasons) or "passed". The words failed and partial are in the text when true."""
    lines, err = [], next((x.strip() for x in reversed((rec.get("stderr") or {}).get("tail", "").splitlines()) if x.strip()), "")
    if rec.get("timed_out"):
        status = "failed"
        lines.append("The run failed: it was stopped at the time limit.")
    elif rec.get("exit") != 0:
        status = "failed"
        lines.append(f"The run failed: it ended with exit code {rec.get('exit')}.")
    elif mismatch or unmet:
        status = "partial"
        lines.append("The run finished, but the result is partial: "
                     + ("it did not do what the plan said (" + mismatch + ")." if mismatch else "not everything asked for was shown done."))
        lines += [f"Not passed: {str(x)[:200]}" for x in list(unmet)[:2]]
    else:
        status = "passed"
        lines.append("The run finished with exit code 0.")
    if status == "failed" and err:
        lines.append(f"Its last error line: {err[:200]}")
    main, hits = rec.get("main_result"), rec.get("results") or []
    if main:
        lines.append(f"Its result is {main['path']} ({main['size']:,} bytes)" + ("" if main.get("copied") else f"; {main.get('note')}") + ".")
    elif status != "failed" and len(hits) > 1:
        lines.append(f"It wrote {len(hits)} files the plan named and none is marked as the result: {', '.join(hits[:5])}.")
    lines.append(("Before it failed: " if status == "failed" else "In its folder: ") + _counts(rec) + ".")
    return status, "\n".join(lines[:5])


def summary_of(rec, said, mismatch="", unmet=()):
    """(status, text, by) of a real run's summary. status is code's (code_summary) and is stored beside the summary, never
    inside it: the app shows it as a line of its own. said: what Audit wrote in the call it makes after a real run, or
    nothing. Audit's words are kept as written (at most 5 lines), by "audit". Without them: code's summary, by "code"."""
    status, text = code_summary(rec, mismatch, unmet)
    lines = [x.strip() for x in str(said or "").splitlines() if x.strip()] if isinstance(said, str) else []
    if not lines:
        return status, text, "code"
    return status, "\n".join(x[:400] for x in lines[:5]), "audit"


def audit_result_line(run_dir, extra):
    """What Audit is shown of a real run's main result (the text after "ITS RESULT FILE (by code): "): the copied, redacted
    text, all of it or its first audit_preview_bytes; or that there is none; or that it is not shown. extra: the row's
    keys record() returned (its id names the record)."""
    rec = load(run_dir, (extra or {}).get("id"))
    main = (rec or {}).get("main_result")
    if not main:
        return "none (the plan names no single created file as the result)"
    cap = limits()["audit_preview_bytes"]
    got = preview(run_dir, rec, cap)
    if got is None:
        return f"{main['path']} ({main['size']:,} bytes; not text, or larger than 5 MB: not shown)"
    return (f"{main['path']} ({main['size']:,} bytes), " + ("all of it:" if got["whole"] else f"its first {cap:,} bytes:")
            + "\n" + got["text"])


def finish(run_dir, path, status, text, by, mismatch=""):
    """Write status, expect_mismatch and summary {text, by, at} into the record at `path` (relative to the run folder)."""
    full = os.path.join(run_dir, path)
    rec = _read(full)
    if rec is None:
        return None
    rec.update(status=status, expect_mismatch=mismatch,
               summary={"text": str(text or "").strip(), "by": by, "at": time.strftime("%Y-%m-%dT%H:%M:%S")})
    _write(full, rec)
    return rec


def load(run_dir, rid):
    """The record of receipt `rid` in a run folder, or None (an id of another shape is never looked up)."""
    if not (run_dir and isinstance(rid, str) and RECEIPT.fullmatch(rid)):
        return None
    return _read(os.path.join(run_dir, config()["folder"], rid + ".json"))


def _copy_path(run_dir, rec):
    """The copied result's path, when the record names one inside its own result folder and the file is there."""
    main = rec.get("main_result") or {}
    copy = main.get("copy") if main.get("copied") else None
    home = os.path.join(run_dir, config()["folder"], rec["receipt"], "result")
    p = os.path.join(run_dir, copy) if isinstance(copy, str) else None
    return p if p and _inside(p, home) and os.path.isfile(p) and not os.path.islink(p) else None


def _cut(run_dir, rec, offset, n):
    """(text, next offset, size) of the copied text result from byte `offset`, at most n bytes, never half a character."""
    p = _copy_path(run_dir, rec)
    if p is None:
        return None
    size = os.path.getsize(p)
    offset = min(max(0, int(offset)), size)
    with open(p, "rb") as f:
        f.seek(offset)
        data = f.read(max(1, int(n)))
    dec = codecs.getincrementaldecoder("utf-8")("ignore")
    text = dec.decode(data)      # a character cut at the end is left for the next part
    return text, offset + len(data) - len(dec.getstate()[0]), size


def preview(run_dir, rec, max_bytes=None):
    """{"text", "size", "whole"} of the copied main result for Audit: its first max_bytes when it is text; None when
    there is no copy or it is not text."""
    if not (rec.get("main_result") or {}).get("text"):
        return None
    got = _cut(run_dir, rec, 0, max_bytes or limits()["audit_preview_bytes"])
    if got is None:
        return None
    text, nxt, size = got
    return {"text": text, "size": size, "whole": nxt >= size}


def chunk(run_dir, rid, offset=0, n=None):
    """One part of the copied result of receipt `rid`. A text result: {"text", "offset", "next", "size", "eof"}, at most
    chunk_bytes a call. A result that is not text: {"bytes", "name", "size"}, whole (it is at most copy_cap_bytes). None
    when there is no such record or no copy."""
    rec = load(run_dir, rid)
    p = _copy_path(run_dir, rec) if rec else None
    if p is None:
        return None
    cap = limits()["chunk_bytes"]
    try:
        offset, n = int(offset or 0), min(int(n or cap), cap)
    except (TypeError, ValueError):
        offset, n = 0, cap
    if rec["main_result"].get("text"):
        text, nxt, size = _cut(run_dir, rec, offset, n)
        return {"text": text, "offset": min(max(0, offset), size), "next": nxt, "size": size, "eof": nxt >= size}
    with open(p, "rb") as f:
        return {"bytes": f.read(limits()["copy_cap_bytes"]), "name": os.path.basename(p), "size": os.path.getsize(p)}


def whole(run_dir, rec):
    """(bytes, file name, is text) of the copied result, for a download; None when there is no copy."""
    p = _copy_path(run_dir, rec)
    if p is None:
        return None
    with open(p, "rb") as f:
        return f.read(limits()["copy_cap_bytes"] + 1), os.path.basename(p), bool(rec["main_result"].get("text"))


PAGE_KINDS = {".md": "doc", ".markdown": "doc", ".html": "page", ".htm": "page", ".svg": "drawing"}


def page(run_dir, rid):
    """{"kind": "doc" | "page" | "drawing", "text", "name"} of the copied result of receipt `rid`, for a frame: Markdown for
    the document reader, HTML to be shown as a page, an SVG to be shown as a picture. None when there is no copy, it is
    not text, it is another kind of file, or it is larger than render_cap_bytes (the app then reads it as text, in parts)."""
    rec = load(run_dir, rid)
    p = _copy_path(run_dir, rec) if rec else None
    kind = PAGE_KINDS.get(os.path.splitext(p)[1].lower()) if p else None
    if kind is None or not rec["main_result"].get("text") or os.path.getsize(p) > limits()["render_cap_bytes"]:
        return None
    with open(p, encoding="utf-8", errors="replace") as f:
        return {"kind": kind, "text": f.read(), "name": os.path.basename(rec["main_result"]["path"])}


ROW_TYPES = ("real_run", "real_data_dry_run")      # D502: a dry run's record has an rr- id too, and Open file and Show in folder work on it


def row_of(run_dir, rid):
    """The real_run (or real-data dry run, D502) receipt row with this id in the run's receipts.jsonl, or None."""
    if not (run_dir and isinstance(rid, str) and RECEIPT.fullmatch(rid)):
        return None
    try:
        with open(os.path.join(run_dir, "receipts.jsonl"), encoding="utf-8") as f:
            rows = [json.loads(line) for line in f if '"real_run"' in line or '"real_data_dry_run"' in line]
    except (OSError, ValueError):
        return None
    return next((r for r in reversed(rows) if isinstance(r, dict) and r.get("type") in ROW_TYPES and r.get("id") == rid), None)


def target(run_dir, rid, action, platform=None):
    """The command for "open" (the result file, with the computer's own program) or "folder" (the result shown in its
    folder, or the folder itself when there is no result). The folder and the result come from the receipt row only,
    never from the request. Refused, with plain words: no such real run, the file or folder is gone or outside the
    folder, and for "open" a folder, a file that may be executed, or a kind of file not in open_extensions."""
    platform = platform or sys.platform
    row = row_of(run_dir, rid)
    if row is None:
        raise Refused("This real run is not on record.")
    if platform != "darwin":
        raise Refused("This button works on a Mac only, for now.")
    folder = str(row.get("folder") or "")
    if not (os.path.isabs(folder) and os.path.isdir(folder)):
        raise Refused("The folder this run wrote to is not there any more.")
    folder, rel = os.path.realpath(folder), str(row.get("result") or "")
    path = os.path.realpath(os.path.join(folder, rel)) if rel else None
    if path is not None and not (_inside(path, folder) and os.path.exists(path)):
        if action == "open":
            raise Refused("The result file is not in its folder any more.")
        path = None      # Show in folder still shows the folder
    if action == "folder":
        return ["open", "-R", path] if path else ["open", folder]
    if action != "open":
        raise Refused("Not a known action.")
    if path is None:
        raise Refused("This run has no result file to open.")
    return file_command(path, "open", platform)


def file_command(path, action, platform=None, root=None):
    """The command that opens the file at `path` with the computer's own program ("open") or shows it in its folder
    ("folder"). `path` is a real path the CALLER already found to be inside the folder it may show (a real run's result:
    `target`; a file of a run's artifact: views.served_inside, D500); this is the one place that decides what may be
    opened. Refused, with plain words: not a Mac, the file is gone, and for "open" a folder, a file that may be executed
    or a kind of file not in open_extensions. `root` (round 6, D612): the folder a builder's shell may have written in, which `path` must lie below as a plain file: it is checked once more here, with no link in any
    part of the path (`linksafe.exists_regular`), right before the command is made, so a name swapped for a link after the caller's own check is not handed to the computer's program."""
    if (platform or sys.platform) != "darwin":
        raise Refused("This button works on a Mac only, for now.")
    if action not in ("open", "folder"):
        raise Refused("Not a known action.")
    if not (isinstance(path, str) and os.path.isabs(path) and os.path.exists(path)):
        raise Refused("The file is not there any more.")
    if root is not None and not linksafe.exists_regular(root, path):
        raise Refused("The file is not there any more.")
    if action == "folder":
        return ["open", "-R", path]
    mode = os.stat(path).st_mode
    if not stat.S_ISREG(mode):
        raise Refused("Only a file can be opened, not a folder.")
    if mode & 0o111:
        raise Refused("This file can be run as a program, so it is not opened from here. Use Show in folder.")
    if os.path.splitext(path)[1].lower() not in config()["open_extensions"]:
        raise Refused("This kind of file is not opened from here. Use Show in folder.")
    return ["open", path]


def text_of(stream):
    """What a stopped command had printed, as text (subprocess hands bytes, or None, with a TimeoutExpired)."""
    return stream.decode("utf-8", "replace") if isinstance(stream, bytes) else str(stream or "")
