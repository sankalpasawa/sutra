"""Continue a finished run in a new process: `J2Run.rehydrate(src_dir)` (engine design 4.8, patch P11, S1-contracts-12).

A follow-up after Done is a NEW task with a new run id, folder and process; the old folder is read-only history. When the
earlier run was a finished run of one product (project work or a folder), this module brings its state back into a
fresh `J2Run`, so the team keeps its charter, workflows, findings and files and treats the next message as a change request.
Otherwise it raises `RehydrateRefused(reason)` and the host starts a fresh run with the old files under `upstream/<old run id>/`
(a refusal is not an error). Nothing is written until the source has been read and checked, and a copy that fails half-way is undone.

Allowed (all of them, or the run is refused): the source ended (`done`, `done_with_open_items`, `stopped` or `crashed`: D787), as its `summary.json` says; a run whose process
was ended hard (a power cut) wrote none and counts as crashed, by what it published last (`_ending`), and a file that was cut off with it is mended (`_state`); its `chat.jsonl`
header says an output that never builds stages (project work, a folder); the run ran as one product (below);
`goal.json` and `workflows.json` exist and can be read. Realization on or off is NOT a condition: the pause once seen with realization on was
J2's mock reply without `estimated_resources` (the validator found every workflow free and refused it), not a defect here. A run saved
before D840 (j2_types.pre_d840: a page run, or a chain of documents) is refused (PRE_D840_REFUSED): it opens read-only as its files and
its report, and the page, document and section readers that continuing it would need went (D841).

What happens, in this order:
  1. `check_source(src_dir)` reads and checks the source (writes nothing);
  2. the source's JSON and JSONL files (not the host's own: task, settings, events, trace, inbox, snapshot, live; and not `summary.json`, which says how the earlier run ended) and its
     `site/` and `artifacts/` trees are copied into the new run folder, so the files J2 appends to (chat, calls, receipts)
     continue where the old run stopped;
  3. these `J2Run` attributes are set, and no others: chat (the copied `chat.jsonl` without its header), goal, stamped,
     workflows, conflicts, audits, sections, sites, request, calls, cycle, spent, budget, receipts, decisions, done,
     status, outcome and, when `realization.json` exists, real, real_summary and real_asked (D841: auto-reuse and the change planner went, so
     neither `auto_pick` nor `real_base` is set any more).

A run that ran in stages is not continued (D591): a run of one product followed by a send (a `stage-<product>.json` beside the send's
receipt). It is refused in plain words, which the host says in the new run's chat, and the new run starts fresh with the old files as
upstream, as a run saved before D840 is.

The first message then gets J2's change-request handling (`user_says` marks it `change` because `done` is true). The host
calls `rehydrate` BEFORE it posts any line of its own (framing, the upstream list): the copied `chat.jsonl` must be the
folder's first. Not restored (not needed for a change): the message board, `call_log` (the old calls stay readable by id through
calls.jsonl) and board re-checks in audits.json.
"""
import json
import os
import re
import shutil
from pathlib import Path

from . import forms
from .events import END_STATUSES

__all__ = ["RehydrateRefused", "has_work", "check_source", "rehydrate", "continuing_line", "resuming_line", "fresh_line", "HOST_FILES", "RUN_TREES",
           "RESTORED", "RESTORED_REALIZATION", "RESTORED_TYPE", "PRE_D840_REFUSED",
           "STAGES_REFUSED"]

HOST_FILES = ("task.json", "settings.json", "snapshot.json", "live.json", "events.jsonl", "trace.jsonl", "inbox.jsonl",
              "choices.json", "node_context.json",           # the server's notes to a run's agents (D131, D132): plumbing, never a follow-up's seed
              "deliverable.json",                             # what the host recorded at the end of a run for the team's chat (D135)
              "export.json",                                  # and what it saved into the project's folder (D428): the new run writes its own
              "agent_live.json",                              # the live view of an agent's call (D133); also kept out of a builder's writes (P21, D245)
              "run.stdout.log", "run.stderr.log")             # D780: the engine process's own output, written whenever the engine prints (a warning mid-build too)
RUN_TREES = ("site", "artifacts", "workflow_templates", "workflow_skills", "template_choice")      # P152 (D628): a workflow template is kept on disk only; P195 (D679): so is what a builder was given of its skills; P298 (D819): so is a workflow's template pick
RESTORED = ("chat", "goal", "stamped", "workflows", "conflicts", "audits", "sections", "sites", "request", "calls",
            "cycle", "spent", "budget", "receipts", "decisions", "done", "status", "outcome")
RESTORED_REALIZATION = ("real", "real_summary", "real_asked")
RESTORED_TYPE = ("output", "out", "doc")              # a single stage when nothing was chosen for the new run: the earlier run's type (no default exists)
# D731 (P228): restoring the type also sets its atom rules
RESTORED_TYPE += ("ATOM_RULES",)
RESTORED_TYPE += ("folder", "WF_FMT", "GRANT_FMT")      # D840: set_output sets them for the one path too
SITE_VERSION = re.compile(r"v(\d+)\.md")      # the host document's versions (D841: a page's v<n>.html of a run saved before D840 is none)

CONTINUING = ("Continuing from run {run_id}: the team keeps its charter, workflows, findings and files and treats your "
              "message as a change request.")
RESUMING = ("Continuing run {run_id}, which stopped before it finished: the team keeps its charter, workflows, findings and "
            "files, and finishes what is left.")      # D694: the owner's Continue on a stopped step
FRESH = "Starting a new run. Your earlier files from run {run_id} are in upstream/{run_id}/ for reference. Reason: {reason}."
# D841: a run saved before D840 (a page run, or a chain of documents made before D472) opens read-only as its files and report;
# D591: a run that ran in stages is not continued. Each says why in words a team can read (no final full stop: FRESH adds it)
PRE_D840_REFUSED = "this run was saved before D840, so it opens read-only as its files and report: this message starts a new run"
STAGES_REFUSED = "a run that sent something after its product is not continued: this message starts a new run"


class RehydrateRefused(Exception):
    """The earlier run cannot be continued. `reason` is plain words for the system line, with no final full stop."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def continuing_line(run_id: str) -> str:
    """The system line of a continued run (fixed wording, engine design 4.8)."""
    return CONTINUING.format(run_id=run_id)


def resuming_line(run_id: str) -> str:
    """D694: the system line of a stopped run that is continued."""
    return RESUMING.format(run_id=run_id)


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


def _state(src: Path, name: str, kind, shown: dict, mended: dict, missing: str = ""):
    """A file of the run's state; one without `missing` need not be there. J2 writes it into the old one, so a hard end in that moment leaves half a file:
    then what the run showed last stands in for it, and `mended` keeps that for the new run's folder."""
    if not missing and not (src / name).is_file():
        return kind()
    try:
        return _json(src, name, missing, kind)
    except RehydrateRefused:
        rows = shown.get(name.removesuffix(".json"))
        if not (src / name).is_file() or not isinstance(rows, kind) or (missing and not rows):
            raise
        mended[name] = rows
        return rows


def _jsonl(src: Path, name: str) -> list:
    """The lines of a JSONL file that parse as objects (J2 skips the others; one can be cut off inside of a letter); no file is no lines."""
    path = src / name
    if not path.is_file() or path.is_symlink():
        return []
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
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


def _files(src: Path) -> list:
    """Paths (relative, POSIX) to copy: top-level JSON and JSONL files that are not the host's, and the files of the trees. Not `summary.json`: the new run writes its own,
    and one that is ended hard before that would be told by how the earlier run ended ("is ready")."""
    found = []
    for entry in sorted(os.scandir(src), key=lambda e: e.name):
        if entry.is_file(follow_symlinks=False) and entry.name.endswith((".json", ".jsonl")) \
                and entry.name not in (*HOST_FILES, "summary.json") and not entry.name.startswith("."):
            found.append(entry.name)
    for tree in RUN_TREES:
        base = src / tree
        if base.is_dir() and not base.is_symlink():
            for root, dirs, names in os.walk(base, followlinks=False):
                dirs.sort()
                found += [Path(root, n).relative_to(src).as_posix() for n in sorted(names)
                          if not Path(root, n).is_symlink()]
    return found


def _sites(src: Path) -> list:
    """The texts of the host document's versions in order: `site/v<n>.md`."""
    folder = src / "site"
    if not folder.is_dir():
        return []
    versions = sorted((int(m[1]), f.name) for f in folder.iterdir()
                      if f.is_file() and not f.is_symlink() and (m := SITE_VERSION.fullmatch(f.name)))
    try:
        return [(folder / name).read_text(encoding="utf-8") for _, name in versions]
    except (OSError, UnicodeDecodeError):
        raise RehydrateRefused("a site version of the earlier run cannot be read") from None


def _output_info(kind, src: Path | None = None) -> dict | None:
    """What decides whether a run without a document chain can be continued: the type's `output` ("file" or "folder"), its folder and file,
    and the capability's `single` flag (project work). None for no known output type."""
    if not kind:
        return None
    _, j2_types = _types()
    if kind not in j2_types.names() and not (src is not None and kind in j2_types.recorded(str(src))):
        return None      # D840: a deliverable this process did not declare is known by the run that recorded it
    info = j2_types.info(kind)
    from .capabilities import SPECS
    spec = SPECS.get(kind)
    return {"output": info.get("output"), "folder": info.get("folder"), "file": info.get("file"), "single": bool(spec and spec.single)}


def _continuable(kind, src: Path | None = None) -> bool:
    """Named projects, R2.1: a run is continued when its output never builds a chain: a single-file capability output (project work) or
    a folder output. A plain document run that lost its chain is not."""
    info = _output_info(kind, src)
    return bool(info) and (info["single"] or info["output"] == forms.FOLDER)


def _output_files(src: Path, kind) -> list:
    """The files of a single or folder output to bring into the follow-up (relative, POSIX): the type's file (and its .docx), or every file
    of its folder at any depth. Dotfiles, dot-folders and links are left out."""
    info = _output_info(kind, src) or {}
    found = []
    if info.get("output") == forms.FOLDER and _plain_name(info.get("folder")):
        base = src / info["folder"]
        if base.is_dir() and not base.is_symlink():
            for root, dirs, names in os.walk(base, followlinks=False):
                dirs[:] = sorted(d for d in dirs if not d.startswith(".") and not os.path.islink(os.path.join(root, d)))
                found += [Path(root, n).relative_to(src).as_posix() for n in sorted(names)
                          if not n.startswith(".") and not Path(root, n).is_symlink()]
        return sorted(found)
    name = info.get("file")
    if _plain_name(name):
        for candidate in (name, os.path.splitext(name)[0] + ".docx"):
            if (src / candidate).is_file() and not (src / candidate).is_symlink():
                found.append(candidate)
    return found


def _plain_name(value) -> bool:
    return isinstance(value, str) and bool(value) and value == os.path.basename(value) and value not in (".", "..")


def has_work(src: Path) -> bool:
    """A run with a charter and workflows holds work that another run can go on with (D787)."""
    return (src / "goal.json").is_file() and (src / "workflows.json").is_file()


def _answered(chat: list) -> list:
    """The questions of a run and what was answered, as its chat has them: a pause of the engine and the next line of the owner."""
    found, waits = [], None
    for row in chat:
        if row.get("pause"):
            waits = row
        elif waits is not None and row.get("who") == "user":
            found.append({"kind": waits["pause"], "asked": [str(waits.get("text") or "")], "answer": str(row.get("text") or "")})
            waits = None
    return found


def _known(src: Path, name: str) -> dict:
    """A file that a run can go on without: nothing when it is not there or cannot be read. A power cut can leave zeros in the place of any file of the last seconds."""
    try:
        return _optional(src, name, {}, dict)
    except RehydrateRefused:
        return {}


def _ending(src: Path, chat: list, shown: dict) -> dict:
    """How the run ended, as its `summary.json` has it. A run whose process was ended hard (a power cut, a restart of Windows by itself) wrote none; if it had gone on from
    an earlier run, the summary beside it may be that one's (runs from before D896 copied it). Then what the run showed last and its chat stand in for it. Nothing is written into the old folder."""
    cut_off = shown.get("status") == "running" or bool(shown.get("paused"))
    if (src / "summary.json").is_file() and not cut_off:
        return _json(src, "summary.json", "summary.json cannot be read", dict)
    return {"status": "crashed", "outcome": "Crashed: the app was closed while it ran.", "output_type": shown.get("output"),
            "budget": {"used": shown.get("spent"), "granted": shown.get("budget")}, "ai_calls": shown.get("calls"),
            "cycles": shown.get("cycle"), "site_versions": shown.get("versions"), "questions_to_user": _answered(chat)}


def check_source(src_dir) -> dict:
    """Read and check the earlier run's folder. Returns the records `rehydrate` needs; raises `RehydrateRefused` otherwise.
    Writes nothing. A run that stopped or crashed is continued like one that finished (D787: the owner's Continue and a
    follow-up message alike), as long as it has a charter and its work."""
    src = Path(src_dir)
    if not src.is_dir() or src.is_symlink():
        raise RehydrateRefused("the earlier run's folder is not there")
    chat, shown, mended = _jsonl(src, "chat.jsonl"), _known(src, "snapshot.json"), {}
    summary = _ending(src, chat, shown)
    status = summary.get("status")
    if status not in END_STATUSES:
        raise RehydrateRefused(f"the earlier run did not finish ({status or 'no status'})")
    if not chat or not chat[0].get("meta"):
        raise RehydrateRefused("the earlier run's chat.jsonl has no header")
    j2, j2_types = _types()
    if j2_types.pre_d840(str(src)):      # D841: a page run or a chain of documents (D591: made before D472) opens as its files only
        raise RehydrateRefused(PRE_D840_REFUSED)
    if any(src.glob("stage-*.json")):      # D591: a product and then a send
        raise RehydrateRefused(STAGES_REFUSED)
    named = _known(src, "deliverables.json").get("deliverables")      # written with the plan, long before the end
    kind = j2.output_type(chat[0].get("output") or summary.get("output_type") or (named[0] if isinstance(named, list) and named else None))
    if not _continuable(kind, src):      # R2.1: an output that never builds stages: project work, a folder
        raise RehydrateRefused("the earlier run's output is neither a folder nor a host output, so it can't be continued")
    goal = _state(src, "goal.json", dict, shown, mended, "the earlier run has no charter (goal.json)")
    workflows = _state(src, "workflows.json", list, shown, mended, "the earlier run has no workflows (workflows.json)")
    files = _files(src)
    files += [f for f in _output_files(src, kind) if f not in files]
    audits = _state(src, "audits.json", list, shown, mended)
    return {
        "summary": summary, "kind": kind, "chat": [m for m in chat if not m.get("meta")], "goal": goal, "workflows": workflows,
        "conflicts": _state(src, "conflicts.json", list, shown, mended), "mended": mended,
        "audits": [a for a in audits if isinstance(a, dict) and a.get("kind") != "recheck"],      # a board re-check is no audit
        "sections": _optional(src, "sections.json", {}, dict), "sites": _sites(src), "receipts": _jsonl(src, "receipts.jsonl"), "calls_logged": _jsonl(src, "calls.jsonl"),
        "realization": _known(src, "realization.json") or None, "files": files,
    }


# ---- bringing it back -------------------------------------------------------------------------------------------------
def _copy(src: Path, dst: Path, files: list, mended: dict) -> None:
    """Copy the files into the new run folder, the mended ones whole; on a failure undo what was copied (a half-restored folder would mislead a
    fresh start) and refuse."""
    copied = []
    try:
        dst.mkdir(parents=True, exist_ok=True)
        for rel in files:
            target = dst / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            if rel in mended:
                target.write_text(json.dumps(mended[rel], indent=2, ensure_ascii=False), encoding="utf-8")
            else:
                shutil.copyfile(src / rel, target)
            copied.append(target)
            if rel.endswith(".jsonl"):
                _drop_half_line(target)
    except OSError as exc:
        for target in reversed(copied):
            try:
                target.unlink()
            except OSError:
                pass
        for tree in RUN_TREES:                      # folders made for the copy, deepest first
            for root, _, _ in sorted(os.walk(dst / tree), reverse=True):
                try:
                    os.rmdir(root)
                except OSError:
                    pass
        raise RehydrateRefused(f"the earlier files could not be copied ({exc.strerror or type(exc).__name__})") from None


def _drop_half_line(path: Path) -> None:
    """A last line that a hard end cut off goes: what the run appends next would be glued to it, and neither could be read."""
    data = path.read_bytes()
    whole, _, last = data.rpartition(b"\n")
    if not last:
        return
    try:
        json.loads(last)
        path.write_bytes(data + b"\n")
    except ValueError:
        path.write_bytes(whole + b"\n" if whole else b"")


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


def folder_version(run, summary=None) -> None:
    """D776: the versions of a folder output (an app, a tool). Only a page's and a document's versions are files in `site/`; a folder's are the folder itself, so a continued
    run had every file and version 0: code's checks read an empty page, nothing could pass, and the finished work was built again. The last version is the folder as it is now;
    of the earlier ones only their number is known, so they read the same. `summary` None: the folder changed since (the owner's own edits), the number stays."""
    if not run.out or run.out.get("sections"):      # D841: a host document has sections; every other output is a folder
        return
    count = len(run.sites)
    if summary is not None and not count:
        done = [w.get("version") for w in run.workflows if isinstance(w, dict) and w.get("status") == "done"]
        count = max([n for n in (*done, summary.get("site_versions")) if isinstance(n, int) and not isinstance(n, bool)], default=0)
    if count and (text := run._out_text()):
        run.sites = [text] * count


def rehydrate(run, src_dir) -> dict:
    """Continue the finished run in `src_dir` inside `run`, a fresh `J2Run` whose folder is the new run's. See the module
    docstring. Returns {"source", "files", "messages", "workflows", "sites", "realization"}; raises `RehydrateRefused`
    (nothing changed) when the earlier run cannot be continued, and ValueError when `run` has already started."""
    if run.chat or run.status != "idle" or run.goal or os.path.exists(os.path.join(run.dir, "chat.jsonl")):
        raise ValueError("rehydrate continues a run that has not started: this one already holds a chat")
    rec = check_source(src_dir)
    src, summary = Path(src_dir), rec["summary"]
    _copy(src, Path(run.dir), rec["files"], rec["mended"])
    budget = summary.get("budget") if isinstance(summary.get("budget"), dict) else {}
    first_user = next((m.get("text") for m in rec["chat"] if m.get("who") == "user"), "")
    run.chat = rec["chat"]
    run.goal, run.stamped = rec["goal"], True
    run.workflows, run.conflicts, run.audits = rec["workflows"], rec["conflicts"], rec["audits"]
    j2, _ = _types()
    for w in run.workflows:      # D885: J2 names a workflow's agent when it registers the workflow; this process never registered these
        if j2.is_wf_agent(w.get("id")):
            j2.add_workflow_agent(w["id"])
        if w.get("status") == "running":      # D887: its call ended with the earlier process; waiting again, it is run (or replaced) like any other
            w["status"] = "registered"
    run.sections, run.sites = rec["sections"], rec["sites"]
    run.request = summary.get("brief") or first_user or ""
    run.calls = max(int(summary.get("ai_calls") or 0), max((int(c.get("id") or 0) for c in rec["calls_logged"]), default=0))
    run.cycle = int(summary.get("cycles") or 0)
    run.spent, run.budget = int(budget.get("used") or 0), int(budget.get("granted") or run.budget)
    # D470: only what J2 keeps in memory (its checks' rows); a real run's, a send's or an install's row has no atom or check, and stopped the
    # follow-up's first build or ruling
    run.receipts, run.decisions = [r for r in rec["receipts"] if "atom" in r and "check" in r], list(summary.get("questions_to_user") or [])
    run.done, run.status, run.outcome = True, "waiting", summary.get("outcome")
    if rec["realization"] is not None:
        planned = summary.get("realization") if isinstance(summary.get("realization"), dict) else {}
        run.real = rec["realization"]
        run.real_summary = {k: v for k, v in planned.items() if k != "applied"}
        run.real_asked = True           # the plan's blocking facts were asked in the earlier run
    restore_documents(run, src)      # D472
    if run.out is None:                     # a single stage: the run is the earlier run's type (nothing is chosen for it: there is no default type)
        run._apply_output(rec["kind"])
    folder_version(run, summary)      # D776
    return {"source": Path(src_dir).name, "files": len(rec["files"]), "messages": len(run.chat),
            "workflows": len(run.past_workflows) + len(run.workflows), "sites": len(run.sites), "realization": rec["realization"] is not None}
