"""Continue a finished run in a new process: `J2Run.rehydrate(src_dir)` (engine design 4.8, patch P11, S1-contracts-12).

A follow-up after Done is a NEW task with a new run id, folder and process; the old folder is read-only history. When the
earlier run was a finished run of one product (a page, project work or an app's folder), this module brings its state back into a
fresh `J2Run`, so the team keeps its charter, workflows, findings and files and treats the next message as a change request.
Otherwise it raises `RehydrateRefused(reason)` and the host starts a fresh run with the old files under `upstream/<old run id>/`
(a refusal is not an error). Nothing is written until the source has been read and checked, and a copy that fails half-way is undone.

Allowed (all of them, or the run is refused): the source `summary.json` says `done` or `done_with_open_items`; its `chat.jsonl`
header says a page, or an output that never builds stages (project work, an app's folder); the run ran as one product (below);
`goal.json` and `workflows.json` exist and can be read. Realization on or off is NOT a condition: the pause once seen with realization on was
J2's mock reply without `estimated_resources` (the validator found every workflow free and refused it), not a defect here.

What happens, in this order:
  1. `check_source(src_dir)` reads and checks the source (writes nothing);
  2. the source's JSON and JSONL files (not the host's own: task, settings, events, trace, inbox, snapshot, live) and its
     `site/` and `artifacts/` trees are copied into the new run folder, so the files J2 appends to (chat, calls, receipts)
     continue where the old run stopped;
  3. these `J2Run` attributes are set, and no others: chat (the copied `chat.jsonl` without its header), goal, stamped,
     workflows, conflicts, audits, sections, style, sites, request, calls, cycle, spent, budget, receipts, decisions, done,
     status, outcome and, when `realization.json` exists, real, real_base, real_summary and real_asked; and `auto_pick`, set to
     `{}` (RESTORED_REUSE, D187: the run counts as having decided about auto-reuse, so a follow-up never scores the run templates again;
     `run_tpl` is deliberately left as it is, None: NOT_RESTORED_REUSE).

A run that ran in stages is not continued (D591). Two kinds leave stage files: a run of one product followed by a send (a
`stage-<product>.json` beside the send's receipt), and a chain of documents made before 1 December 2026 (PRD, HLD, LLD, then
perhaps the website: `documents.json`, `stage-*.json` and a `design_documents` record in `summary.json`; decisions D457, D458, D472).
Each is refused in plain words, which the host says in the new run's chat, and the new run starts fresh with the old files as
upstream. A document chain's files are read as before everywhere else (Files, Documents, the Map); only continuing it is gone.

The first message then gets J2's change-request handling (`user_says` marks it `change` because `done` is true). The host
calls `rehydrate` BEFORE it posts any line of its own (framing, the upstream list): the copied `chat.jsonl` must be the
folder's first. Not restored (off by default or not needed for a change): the message board, the template-library state, the
J2_CHANGE state, `call_log` (the old calls stay readable by id through calls.jsonl) and board re-checks in audits.json.
"""
import copy
import errno
import json
import os
import re
from pathlib import Path

from sutra_app import linksafe      # (D612, P143): a builder's folder is copied only through linksafe
from . import forms
from .file_cap import PUBLISHED, RunCopy, builder_folders_of, smallest_first, unreadable, unreadable_why
from .events import END_STATUSES

__all__ = ["RehydrateRefused", "check_source", "rehydrate", "continuing_line", "fresh_line", "left_out_line", "HOST_FILES", "RUN_TREES",
           "RESTORED", "RESTORED_REALIZATION", "RESTORED_TYPE", "RESTORED_REUSE", "NOT_RESTORED_REUSE", "CHAIN_REFUSED",
           "STAGES_REFUSED"]

HOST_FILES = ("task.json", "settings.json", "snapshot.json", "live.json", "events.jsonl", "trace.jsonl", "inbox.jsonl",
              "choices.json", "node_context.json",           # the server's notes to a run's agents (D131, D132): plumbing, never a follow-up's seed
              "deliverable.json",                             # what the host recorded at the end of a run for the team's chat (D135)
              "agent_live.json")                              # the live view of an agent's call (D133); also kept out of a builder's writes (P21, D245)
RUN_TREES = PUBLISHED
RESTORED = ("chat", "goal", "stamped", "workflows", "conflicts", "audits", "sections", "style", "sites", "request", "calls",
            "cycle", "spent", "budget", "receipts", "decisions", "done", "status", "outcome")
RESTORED_REALIZATION = ("real", "real_base", "real_summary", "real_asked")
# J2 sync 6 (D187): a follow-up is a change request on finished work, so it never re-fires auto-reuse and does not take the earlier run's run template.
# `auto_pick = {}` is J2's own "already decided" marker (`_auto_reuse_pick` returns at once when it is not None); `run_tpl` stays None, because the
# earlier run's template shaped its FIRST plan and its rows and per-workflow state would steer stages that are already done.
RESTORED_REUSE = ("auto_pick",)
NOT_RESTORED_REUSE = ("run_tpl",)
RESTORED_TYPE = ("output", "out", "doc")              # a single page stage when nothing was chosen for the new run: the earlier run's type (no default exists)
SITE_VERSION = re.compile(r"v(\d+)\.(?:html|md)")
ENDED = END_STATUSES[:2]                # `done`, `done_with_open_items`: a run that finished its work (the statuses are events.py's)

CONTINUING = ("Continuing from run {run_id}: the team keeps its charter, workflows, findings and site and treats your "
              "message as a change request.")
FRESH = "Starting a new run. Your earlier files from run {run_id} are in upstream/{run_id}/ for reference. Reason: {reason}."
# D591: the two runs that ran in stages are not continued; each says why in words a team can read (no final full stop: FRESH adds it)
CHAIN_REFUSED = ("a run made as a chain of documents (PRD, HLD, LLD) can no longer be continued: "
                 "this message starts a new run, and the documents of the old one are there to read")
STAGES_REFUSED = "a run that sent something after its product is not continued: this message starts a new run"


class RehydrateRefused(Exception):
    """The earlier run cannot be continued. `reason` is plain words for the system line, with no final full stop."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def continuing_line(run_id: str) -> str:
    """The system line of a continued run (fixed wording, engine design 4.8)."""
    return CONTINUING.format(run_id=run_id)


def left_out_line(left_out: list) -> str:
    """The system line that names the earlier files a continued run did not get because they are past the limits of a step's folder or cannot be read (D612, rounds 7 to 9), or "" when there is none. They are still in the earlier run's folder."""
    if not left_out:
        return ""
    names = ", ".join(str(item["path"]) for item in left_out[:10]) + (f" and {len(left_out) - 10} more" if len(left_out) > 10 else "")
    return f"Not brought along: {len(left_out)} earlier file(s) past the byte limit or the file limit of a step's folder, or that cannot be read: {names}. They are still in the earlier run's folder."


def fresh_line(run_id: str, reason: str) -> str:
    """The system line of a follow-up that starts fresh with the old files as upstream (fixed wording, engine design 4.8)."""
    return FRESH.format(run_id=run_id, reason=str(reason).rstrip(". "))


def _types():
    """J2 and its type data, imported when a run is read, not when this module loads (D167: this module names no type)."""
    from . import j2, j2_types
    return j2, j2_types


# ---- reading the source ---------------------------------------------------------------------------------------------
def _json(src: Path, name: str, missing: str, kind):
    """The parsed file, which must exist and hold a `kind` (dict or list)."""
    path = src / name
    if not path.is_file() or path.is_symlink():
        raise RehydrateRefused(missing)
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise RehydrateRefused(f"{name} cannot be read") from None
    if not isinstance(value, kind):
        raise RehydrateRefused(f"{name} does not hold a {'list' if kind is list else 'JSON object'}")
    return value


def _optional(src: Path, name: str, default, kind):
    return _json(src, name, "", kind) if (src / name).is_file() else default


def _jsonl(src: Path, name: str) -> list:
    """The lines of a JSONL file that parse as objects (J2 skips the others); no file is no lines."""
    path = src / name
    if not path.is_file() or path.is_symlink():
        return []
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        raise RehydrateRefused(f"{name} cannot be read") from None
    rows = []
    for line in lines:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if isinstance(row, dict):
            rows.append(row)
    return rows


def _walk(src: Path, base: Path, unread: list | None):
    """`os.walk` of a folder of the earlier run, naming in `unread` a folder that cannot be listed (D612, round 9)."""
    def not_listed(exc: OSError) -> None:
        if unread is not None and (why := unreadable_why(exc)):
            unread.append({"path": Path(exc.filename).relative_to(src).as_posix(), "why": why})
    return os.walk(base, followlinks=False, onerror=not_listed)


def _files(src: Path, unread: list | None = None) -> list:
    """Paths (relative, POSIX) to copy: top-level JSON and JSONL files that are not the host's, and the files of the trees. A name that cannot be asked about stays in the list: the copy leaves it out and says why."""
    found = []
    for entry in sorted(os.scandir(src), key=lambda e: e.name):
        if entry.is_file(follow_symlinks=False) and entry.name.endswith((".json", ".jsonl")) \
                and entry.name not in HOST_FILES and not entry.name.startswith("."):
            found.append(entry.name)
    for tree in RUN_TREES:
        base = src / tree
        if base.is_dir() and not base.is_symlink():
            for root, dirs, names in _walk(src, base, unread):
                dirs.sort()
                found += [Path(root, n).relative_to(src).as_posix() for n in sorted(names)
                          if not os.path.islink(os.path.join(root, n))]
    return found


def _sites(src: Path) -> list:
    """The texts of the product's versions in order: `site/v<n>.html|md`."""
    folder = src / "site"
    if not folder.is_dir():
        return []
    versions = sorted((int(m[1]), f.name) for f in folder.iterdir()
                      if f.is_file() and not f.is_symlink() and (m := SITE_VERSION.fullmatch(f.name)))
    budget = RunCopy(builder_folders_of(src))      # (D612, round 8): a version is read whole into memory: one over the limits (a sparse file under a version's name) is never loaded
    try:
        return [linksafe.read_text(str(src), str(folder / name), max_bytes=budget.admit(f"site/{name}", os.lstat(folder / name))) for _, name in versions]
    except (OSError, UnicodeDecodeError):
        raise RehydrateRefused("a site version of the earlier run cannot be read") from None


def _output_info(kind, src: Path | None = None) -> dict | None:
    """What decides whether a run without a document chain can be continued: the type's `output` ("file" or "folder"), its folder and file,
    and the capability's `single` flag (project work). None for no known output type."""
    if not kind:
        return None
    _, j2_types = _types()
    if kind not in j2_types.names():
        return None
    info = j2_types.info(kind)
    from .capabilities import SPECS
    spec = SPECS.get(kind)
    return {"output": info.get("output"), "folder": info.get("folder"), "file": info.get("file"), "single": bool(spec and spec.single)}


def _continuable(kind, src: Path | None = None) -> bool:
    """Named projects, R2.1: a run with no page and no document chain is continued when its output never builds a chain: a single-file
    capability output (project work) or a folder output (an app). A plain document run that lost its chain is not."""
    info = _output_info(kind, src)
    return bool(info) and (info["single"] or info["output"] == forms.FOLDER)


def _output_files(src: Path, kind, unread: list | None = None) -> list:
    """The files of a single or folder output to bring into the follow-up (relative, POSIX): the type's file (and its .docx), or every file
    of its folder at any depth. Dotfiles, dot-folders and links are left out."""
    info = _output_info(kind, src) or {}
    found = []
    if info.get("output") == forms.FOLDER and _plain_name(info.get("folder")):
        base = src / info["folder"]
        if base.is_dir() and not base.is_symlink():
            for root, dirs, names in _walk(src, base, unread):
                dirs[:] = sorted(d for d in dirs if not d.startswith(".") and not os.path.islink(os.path.join(root, d)))
                found += [Path(root, n).relative_to(src).as_posix() for n in sorted(names)
                          if not n.startswith(".") and not os.path.islink(os.path.join(root, n))]
        return sorted(found)
    name = info.get("file")
    if _plain_name(name):
        for candidate in (name, os.path.splitext(name)[0] + ".docx"):
            if (src / candidate).is_file() and not (src / candidate).is_symlink():
                found.append(candidate)
    return found


def _plain_name(value) -> bool:
    return isinstance(value, str) and bool(value) and value == os.path.basename(value) and value not in (".", "..")


def check_source(src_dir) -> dict:
    """Read and check the earlier run's folder. Returns the records `rehydrate` needs; raises `RehydrateRefused` otherwise.
    Writes nothing."""
    src = Path(src_dir)
    if not src.is_dir() or src.is_symlink():
        raise RehydrateRefused("the earlier run's folder is not there")
    summary = _json(src, "summary.json", "the earlier run left no summary, so it never finished", dict)
    status = summary.get("status")
    if status not in ENDED:
        raise RehydrateRefused({"stopped": "the earlier run was stopped before it finished",
                                "crashed": "the earlier run crashed"}.get(status, f"the earlier run did not finish ({status or 'no status'})"))
    chat = _jsonl(src, "chat.jsonl")
    if not chat or not chat[0].get("meta"):
        raise RehydrateRefused("the earlier run's chat.jsonl has no header")
    if (src / "documents.json").exists() or isinstance(summary.get("design_documents"), dict):      # D591: made before D472
        raise RehydrateRefused(CHAIN_REFUSED)
    if any(src.glob("stage-*.json")):      # D591: a product and then a send
        raise RehydrateRefused(STAGES_REFUSED)
    single = None
    j2, _ = _types()
    kind = j2.saved_output(str(src))
    if not j2.is_page(kind):                # a page, or (R2.1) an output that never builds stages: project work, an app's folder
        if not _continuable(kind, src):
            raise RehydrateRefused("the earlier run has no page and no document chain")
        single = kind
    goal = _json(src, "goal.json", "the earlier run has no charter (goal.json)", dict)
    workflows = _json(src, "workflows.json", "the earlier run has no workflows (workflows.json)", list)
    unread: list = []
    files = _files(src, unread)
    outputs = _output_files(src, single, unread) if single else []
    files += [f for f in outputs if f not in files]
    folder = (_output_info(single) or {}).get("folder") if single else None
    audits = _optional(src, "audits.json", [], list)
    return {
        "summary": summary, "chat": [m for m in chat if not m.get("meta")], "goal": goal, "workflows": workflows,
        "conflicts": _optional(src, "conflicts.json", [], list),
        "audits": [a for a in audits if isinstance(a, dict) and a.get("kind") != "recheck"],      # a board re-check is no audit
        "sections": _optional(src, "sections.json", {}, dict), "style": _optional(src, "style.json", None, dict),
        "sites": _sites(src), "receipts": _jsonl(src, "receipts.jsonl"), "calls_logged": _jsonl(src, "calls.jsonl"),
        "realization": _optional(src, "realization.json", None, dict), "files": files,
        "outputs": outputs, "builder": sorted(builder_folders_of(src) | ({folder} if folder else set())),
        "unread": list({item["path"]: item for item in unread}.values()),      # (a folder both walks met is named once)
    }


# ---- bringing it back -------------------------------------------------------------------------------------------------
def _copy(src: Path, dst: Path, files: list, builder: list = (), outputs: list = ()) -> list:
    """Copy the files into the new run folder; on a failure undo what was copied (a half-restored folder would mislead a
    fresh start) and refuse. Returns what was left out, each `{"path", "why"}`: a file past the limits of `file_cap.RunCopy`
    (D612, rounds 7 and 8: a shell can make a sparse file of 200 GiB, or thousands just under any per-file limit, that take no
    disk, and the copy would be one that does). The builder's own folder (`builder`: the output folder) takes the step's byte and
    file limits, smallest files first; the product's history (`RUN_TREES`) and the output file take the limit of one file, and the
    history adds no more than a step's folder to the disk. The run's own records are the host's and have no limit here."""
    copied, left_out = [], []
    budget = RunCopy(builder, outputs)
    try:
        dst.mkdir(parents=True, exist_ok=True)
        for rel in smallest_first(files, lambda rel: src / rel):
            target = dst / rel
            try:
                target.parent.mkdir(parents=True, exist_ok=True)
                budget.copy(rel, lambda admit: linksafe.copy_file(str(src), str(src / rel), str(target), admit=admit))      # (D612, P143): the earlier run's folder was a builder's: a name swapped for a link or a pipe after the listing is refused at the open
            except OSError as exc:
                why = exc.strerror if exc.errno == errno.EFBIG else unreadable(src, src / rel)      # (round 9): a file the host cannot read is left out and named, not a run that cannot be continued
                if not why and exc.errno == errno.ENAMETOOLONG:      # the builder chose the name and the depth, and the new run's folder may be the longer one
                    why = f"cannot be copied ({exc.strerror})"
                if not why:
                    raise
                left_out.append({"path": rel, "why": why})
                continue
            copied.append(target)
    except OSError as exc:
        for target in reversed(copied):
            try:
                target.unlink()
            except OSError:
                pass
        for tree in sorted({rel.split("/")[0] for rel in files if "/" in rel}):      # folders made for the copy, deepest first
            for root, _, _ in sorted(os.walk(dst / tree), reverse=True):
                try:
                    os.rmdir(root)
                except OSError:
                    pass
        raise RehydrateRefused(f"the earlier files could not be copied ({exc.strerror or type(exc).__name__})") from None
    return sorted(left_out, key=lambda item: item["path"])


def restore_documents(run, src_dir) -> None:
    """D472: the documents the earlier run's brief named (deliverables.json, plan.documents), so a follow-up exports, records
    and plans them as the earlier run did. Nothing when there is none."""
    try:
        plan = (json.loads((Path(src_dir) / "deliverables.json").read_text(encoding="utf-8")) or {}).get("plan") or {}
    except (OSError, ValueError, AttributeError):
        return
    docs = [{"file": str(d["file"]), "why": str(d.get("why") or "")} for d in plan.get("documents") or []
            if isinstance(d, dict) and isinstance(d.get("file"), str) and d["file"]]
    if docs:
        run.run_documents = docs


def rehydrate(run, src_dir) -> dict:
    """Continue the finished run in `src_dir` inside `run`, a fresh `J2Run` whose folder is the new run's. See the module
    docstring. Returns {"source", "files", "messages", "workflows", "sites", "realization"}; raises `RehydrateRefused`
    (nothing changed) when the earlier run cannot be continued, and ValueError when `run` has already started."""
    if run.chat or run.status != "idle" or run.goal or os.path.exists(os.path.join(run.dir, "chat.jsonl")):
        raise ValueError("rehydrate continues a run that has not started: this one already holds a chat")
    rec = check_source(src_dir)
    src, summary = Path(src_dir), rec["summary"]
    left_out = _copy(src, Path(run.dir), rec["files"], rec["builder"], rec["outputs"])
    copied = len(rec["files"]) - len(left_out)
    left_out = sorted(left_out + rec["unread"], key=lambda item: item["path"])
    budget = summary.get("budget") if isinstance(summary.get("budget"), dict) else {}
    first_user = next((m.get("text") for m in rec["chat"] if m.get("who") == "user"), "")
    run.chat = rec["chat"]
    run.goal, run.stamped = rec["goal"], True
    run.workflows, run.conflicts, run.audits = rec["workflows"], rec["conflicts"], rec["audits"]
    run.sections, run.style, run.sites = rec["sections"], rec["style"], rec["sites"]
    run.request = summary.get("brief") or first_user or ""
    run.calls = max(int(summary.get("ai_calls") or 0), max((int(c.get("id") or 0) for c in rec["calls_logged"]), default=0))
    run.cycle = int(summary.get("cycles") or 0)
    run.spent, run.budget = int(budget.get("used") or 0), int(budget.get("granted") or run.budget)
    # D470: only what J2 keeps in memory (its checks' rows); a real run's, a send's or an install's row has no atom or check, and stopped the
    # follow-up's first build or ruling
    run.receipts, run.decisions = [r for r in rec["receipts"] if "atom" in r and "check" in r], list(summary.get("questions_to_user") or [])
    run.done, run.status, run.outcome = True, "waiting", summary.get("outcome")
    run.auto_pick = {}                      # D187: J2's own "already decided" marker; `run_tpl` stays None (NOT_RESTORED_REUSE)
    if rec["realization"] is not None:
        planned = summary.get("realization") if isinstance(summary.get("realization"), dict) else {}
        run.real, run.real_base = rec["realization"], copy.deepcopy(run.goal)
        run.real_summary = {k: v for k, v in planned.items() if k != "applied"}
        run.real_asked = True           # the plan's blocking facts were asked in the earlier run (needed for J2_CHANGE=1)
    restore_documents(run, src)      # D472
    if run.out is None:                     # a single stage: the run is the earlier run's type (nothing is chosen for it: there is no default type)
        j2, _ = _types()
        run._apply_output(j2.saved_output(str(src)))
    return {"source": Path(src_dir).name, "files": copied, "left_out": left_out, "messages": len(run.chat),
            "workflows": len(run.past_workflows) + len(run.workflows), "sites": len(run.sites), "realization": rec["realization"] is not None}
