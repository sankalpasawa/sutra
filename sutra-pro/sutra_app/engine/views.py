"""The 43 handlers of J2's server as plain functions (work package E2, engine design 4.6 and 7.1; J2 sync 4 added `plan_map`,
`activity`, `catalog`, `artifacts_groups`, `ask`, `record`, `doc`, `view` and `settings`, D140: `runlist` and `changes` are J2's own
routes now; J2 sync 6 added `run_template`, D183).

    VIEWS[name](ctx: RunCtx, query_or_body: dict) -> Reply

One implementation, two thin adapters: `sutra_app.engine.api` (FastAPI, E4) and `j2_server.py` (the stdlib server of the legacy
tests). A handler never touches a socket, a header or the process: it answers from a `RunCtx`, which says which run the request
is about and where its state comes from:

    live    no `?run=`: the department's current run. `ctx.snap` is `snapshot.json` (what `/api/state` returns, with the whole
            chat), `ctx.extras` is `live.json`, `ctx.dir` is the run folder, `ctx.alive` says whether the process still runs.
    saved   `?run=<id>`: the run folder only, read-only, also while it is running (J2's rule). `ctx.dir` is None when the folder is
            missing: J2's empty shapes follow.
    idle    the department has no run yet or the page was cleared: `ctx.snap` is `idle_snapshot(...)`, `ctx.dir` is None.

The query parameters of J2's routes arrive in the dict (`since`, `id`, `atom`, `who`, `deck`, `section`, `name`); the parts of a
path arrive in it too: `artifact`, `section`, `slug`, `version` ("v3") for `library_item`, `name` for `file`, `key`
for `site`. The four commands (say, ask, output, reset) are done by `ctx.commands` (the orchestrator through `api/`, the in-process
run in the stdlib adapter); the handler keeps J2's validation and J2's body shapes. Bodies are text (or bytes for PNG, DOCX, the
page and the d3 file) and are redacted by the adapter, never here.

`live_state(run)` is the other direction: what the host publishes (`snapshot.json`, `live.json`) built from a `J2Run`.
"""
import base64
import contextlib
import html
import json
import math
import os
import re
import tempfile
import threading
import time
import urllib.parse
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Protocol, Tuple, Union

from sutra_app import oslayer
from sutra_app.config import silent_after_s
from . import j2, j2_agent, j2_artifacts, j2_map, j2_story, j2_studio, j2_template_lib, llm
from . import capabilities, doc_reader, forms, map_links, rawchat
from .paths import pid_alive
from .spec import EngineSettings

capabilities.register(j2)        # D126: the API process, the stdlib adapter and the tests see the same outputs as the run process

__all__ = ["Reply", "MemoryPaths", "Commands", "RunCtx", "Published", "VIEWS", "HANDLER_COUNT", "DOCX", "PROCESS_GONE",
           "EMPTY_LIVE", "LIVE_VIEWS", "ASK_CHARS", "AskBusy", "live_state", "read_published", "idle_snapshot", "effective_snapshot"]

DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PROCESS_GONE = "The department process stopped (exit unknown). Try again."      # engine design 4.6
SNAPSHOT_FILE, LIVE_FILE = "snapshot.json", "live.json"
PNG = "image/png"
HANDLER_COUNT = 42        # J2's rows of engine design 7.1, `timing` (J2 sync 5, D168) and `run_template` (J2 sync 6, D183): 35 GET rows ("site" has two, saved and live, and one entry in VIEWS; D841: `shot` went) and 7 POST rows. A literal because tests/test_traceability.py reads it as text; test_engine_views pins it to the table
ASK_CHARS = 2000          # the longest question `ask` takes: as long as a note to an agent (D147)


class AskBusy(RuntimeError):
    """The function's chat is answering another question. `DeptCommands.ask` raises it when the orchestrator says busy (the engine
    cannot import the orchestrator's `Busy`); the route answers 409 `{"error": "busy"}`."""


@dataclass(frozen=True)
class Reply:
    code: int = 200
    body: Union[str, bytes] = ""
    ctype: str = "application/json"
    name: Optional[str] = None            # the file name of a .docx download
    cache: str = "no-store"


@dataclass
class MemoryPaths:
    lessons: str
    playbooks: str


class Commands(Protocol):
    """What the four POSTs that act do to the run (the two clears only touch memory files, which the views do themselves). The
    handler validates; this object acts."""

    def say(self, text: str, template: Optional[str] = None, workflows: Optional[str] = None, budget: Optional[str] = None,
            usd_budget: Optional[str] = None, start: bool = False) -> bool: ...      # False: busy (409); start: words that begin a run and are nothing else (D896)
    #   template and workflows: a run template and its workflows (J2 sync 6, D182), passed only when the body has a template; budget: the start
    #   page's Budget field as J2_BUDGET text (D251), passed only when the body has one
    def set_output(self, out: Any) -> Tuple[bool, str]: ...    # (accepted, the output type now)
    def reset(self) -> bool: ...                               # False: a run is going on, nothing was touched (409)
    def ask(self, who: str, question: Any, run_id: str) -> dict: ...      # J2's answer {who, answer, from}, plus additive keys; AskBusy: 409
    def settings(self, decide_for_me: Optional[bool]) -> bool: ...    # the Simple view's switch: set it (None: only read); the switch as it is now


@dataclass
class RunCtx:
    mode: str                                     # "live" | "saved" | "idle"
    run_id: Optional[str]
    dir: Optional[str]
    runs_dir: str                                 # this department's folder of runs (the list of /api/runs)
    live_id: Optional[str]                        # the live run's id, "" when there is none
    memory: MemoryPaths
    snap: Optional[dict] = None                   # live and idle: the published snapshot
    extras: Optional[dict] = None                 # live: live.json
    alive: bool = True                            # live: the run's process exists
    dept_id: Optional[str] = None                 # E2 addition: only for the additive `dept_id` key of the live state
    commands: Optional[Commands] = None           # E2 addition: the three POSTs
    here: Optional[str] = None                    # E2 addition: the folder of j2_ui.html, stdlib adapter only
    vendor: Optional[str] = None                  # E2 addition: the folder of d3.min.js, stdlib adapter only
    library: Optional[str] = None                 # J2 sync 4: the one global template library's folder (`<data>/library`, D26); None: J2's own default
    decide_for_me: Optional[bool] = None          # J2 sync 4: the owner's choice for the team's next run (page.json), None: none made; shown where no live process holds the switch


@dataclass(frozen=True)
class Published:
    snap: dict
    live: dict
    alive: bool


EMPTY_LIVE = {"schema": "engine-live/1", "pid": None, "at": "", "output": None, "doc": False, "out_label": None,
              "stages": [], "stage_i": 0, "board": {"schema": "board/1", "entries": []}, "sites": 0}


# ------------------------------------------------------------------------------------------------------------- publishing
def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def live_state(run) -> Tuple[dict, dict]:
    """(snapshot, live) of a `J2Run`: what the host writes as `snapshot.json` and `live.json`, and what the stdlib adapter
    reads per request."""
    snap = {**run.snapshot(0), "saved": None}
    live = {"schema": "engine-live/1", "pid": os.getpid(), "at": _now(), "output": run.output, "doc": bool(run.doc),
            "out_label": (run.out or {}).get("label"), "stages": list(run.stages), "stage_i": run.stage_i,
            "board": run.board, "sites": len(run.sites)}
    return snap, live


def _load_json(path: str) -> Optional[dict]:
    """The object in a file that the run publishes; None when there is no such file or it holds something else. A file that is there and cannot be opened
    raises: told as None it would say that the team never ran, and the page would take the circles of a run at work away."""
    try:
        data = json.loads(oslayer.read_text(path))
    except (FileNotFoundError, NotADirectoryError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def read_published(run_dir) -> Optional[Published]:
    """The published state of a run folder; None when there is no (readable) `snapshot.json`. A missing or torn `live.json`
    reads as {}. `alive` is whether the pid in `live.json` exists; with no pid it is True (nothing says it is gone)."""
    d = os.fspath(run_dir)
    snap = _load_json(os.path.join(d, SNAPSHOT_FILE))
    if snap is None:
        return None
    live = _load_json(os.path.join(d, LIVE_FILE)) or {}
    pid = live.get("pid")
    return Published(snap, live, pid_alive(pid) if isinstance(pid, int) and not isinstance(pid, bool) else True)


_IDLE_LOCK = threading.Lock()


def _rows(path: str) -> List[dict]:
    try:
        with open(path, encoding="utf-8") as f:
            return [json.loads(ln) for ln in f if ln.strip().startswith("{")]
    except (OSError, ValueError):
        return []


def idle_snapshot(settings: EngineSettings, memory: MemoryPaths, run_id: str) -> dict:
    """What `/api/state` answers while the department has no run (the 55 keys of `J2Run.snapshot`; `state` adds `saved`): the
    snapshot of a throw-away `J2Run` (its folder does not exist and is never made), with the department's settings laid over it. The
    throw-away is built under a lock (D841: it no longer sets the rate card's module globals, `RATES` and `OUTPUT`, which went)."""
    missing = os.path.join(tempfile.gettempdir(), f"sutra-idle-{os.getpid()}", str(run_id))
    with _IDLE_LOCK:
        snap = j2.J2Run(run_dir=missing, run_id=str(run_id)).snapshot(0)
    mock = llm.env_mock()
    out = j2.output_type(settings.output)
    memory_on = bool(settings.memory)
    snap.update({"mock": mock, "model": None, "budget": settings.budget, "memory": memory_on,
                 "decide_for_me": bool(settings.decide_for_me),
                 "lessons": _rows(memory.lessons) if memory_on else [], "playbooks": _rows(memory.playbooks) if memory_on else [],
                 **j2.output_info(out, missing, [])})
    return snap


# ------------------------------------------------------------------------------------------------------------------ helpers
def _json(obj: Any, code: int = 200) -> Reply:
    return Reply(code, json.dumps(obj, ensure_ascii=False))


def _text(body: str, code: int = 200, ctype: str = "text/plain") -> Reply:
    return Reply(code, body, ctype)


def _not_found() -> Reply:
    return _text("not found", 404)


def _int(value: Any, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _dir(ctx: RunCtx) -> Optional[str]:
    """The run folder when it exists (J2's `d if d and os.path.isdir(d) else None`)."""
    return ctx.dir if ctx.dir and os.path.isdir(ctx.dir) else None


def _saved(ctx: RunCtx) -> bool:
    return ctx.mode == "saved"


def _live_dict(ctx: RunCtx) -> dict:
    return {**EMPTY_LIVE, **(ctx.extras or {})}


def effective_snapshot(ctx: RunCtx) -> dict:
    """The published snapshot with the process-gone rule: when the process is gone and the snapshot still says running, the
    run is waiting and has an error (engine design 4.6). A run whose process has gone shows the owner's latest Decide for me choice
    for the team's next run when there is one (`page.json`); a live process answers with J2's own `decide_for_me` field."""
    snap = ctx.snap or {}
    if not ctx.alive and snap.get("status") == "running":
        snap = {**snap, "status": "waiting", "error": PROCESS_GONE}
    if ctx.decide_for_me is not None and ctx.mode == "live" and not ctx.alive:      # a run whose process has gone: the owner's latest choice (J2 sync 4)
        snap = {**snap, "decide_for_me": ctx.decide_for_me}
    return snap


def _with_studio(ctx: RunCtx, snap: dict) -> dict:
    """`snap` with its studio block (studio/1) when it has none. The engine before J2 sync 4 (0.2.1 and older) published its snapshot without
    one, so the Simple view of a run it made drew "No parts yet" and a team with nothing to do, while the same run opened by its id (the saved path,
    `j2.saved_snapshot_dir`) showed its parts. It is built the way both paths build it, `j2_studio.build` from the snapshot's own workflows, chat,
    audits and output, and from the whole chat, so call it before the poll's slice is taken. A snapshot that has the block is returned as it is (the
    engine builds it from the whole run), and so is one with no list of workflows, which there is nothing to read parts from."""
    if isinstance(snap.get("studio"), dict) or not isinstance(snap.get("workflows"), list):
        return snap
    return {**snap, "studio": j2_studio.build(snap)}


def _running_or_paused(snap: dict) -> bool:
    return snap.get("status") == "running" or bool(snap.get("paused"))


def _live_map_input(ctx: RunCtx) -> Optional[dict]:
    """The `live` argument of `j2_map.build` and `j2_artifacts.tree`: only while the run is running or paused."""
    if _saved(ctx):
        return None
    snap = effective_snapshot(ctx)
    if not _running_or_paused(snap):
        return None
    return {"snapshot": snap, "stages": list(_live_dict(ctx)["stages"]), "stage_words": j2.J2Run.stage_words(),
            "board": _live_dict(ctx)["board"]}


_LIBRARY_LOCK = threading.RLock()


@contextlib.contextmanager
def _library(ctx: RunCtx):
    """Point J2's template library at the app's one global library (`<data>/library`, D26 and D141) and J2's runs folder at the asking
    team's `runs/` (J2 sync 6, D184) for one call. The server process sets neither `J2_LIBRARY_DIR` nor `J2_RUNS_DIR` (only the engine
    host does, in its own process) and J2 reads both variables on every call, so a view that reads the library sets them here and puts
    the old values back; the lock keeps two requests from interleaving. The runs folder is what makes the Artifacts shelf
    (`catalog_view`, J2's `shelf_artifacts`) the team's own: a finished document holds the business's facts and no team reads another's.
    `ctx.library` None (the stdlib adapter): J2's own resolution of both, which the tests and the legacy server set themselves."""
    if not ctx.library:
        yield
        return
    names = {"J2_LIBRARY_DIR": ctx.library}
    if ctx.runs_dir:
        names["J2_RUNS_DIR"] = ctx.runs_dir
    with _LIBRARY_LOCK:
        old = {name: os.environ.get(name) for name in names}
        os.environ.update(names)
        try:
            yield
        finally:
            for name, value in old.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value


def _read_text(path: Optional[str]) -> str:
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except (OSError, TypeError):
        return ""


# ---------------------------------------------------------------------------------------------------------- rows 1 and 2
def index(ctx: RunCtx, q: dict) -> Reply:
    """Row 1: J2's own page, only when the adapter was given the folder (`SUTRA_J2_CHECKOUT`)."""
    if not ctx.here:
        return _not_found()
    try:
        with open(os.path.join(ctx.here, "j2_ui.html"), encoding="utf-8") as f:
            return Reply(200, f.read(), "text/html")
    except OSError:
        return _not_found()


def vendor(ctx: RunCtx, q: dict) -> Reply:
    """Row 2: the d3 file the Map's Tree view needs."""
    if not ctx.vendor:
        return _not_found()
    try:
        with open(os.path.join(ctx.vendor, "d3.min.js"), "rb") as f:
            return Reply(200, f.read(), "text/javascript", cache="max-age=3600")
    except OSError:
        return _not_found()


# ---------------------------------------------------------------------------------------------------------- rows 3 to 9
def _wall() -> float:
    return time.time()


def _quiet_seconds(ctx: RunCtx, snap: dict) -> Optional[int]:
    """D611: how long a live, running run has had nothing active, or None. Active is any of: somebody thinking, a lane working, a model call in flight (`snap["live"]`). The age is that of
    `snapshot.json`, which the host rewrites only when what the run publishes changed; the host's heartbeat (every 5 s) never touches it, so a run whose agents are idle but whose process is
    alive has an old file. (The orchestrator's silent flag cannot say this: the heartbeat refreshes its own clock.) Display only: nothing is stopped by it, a sleeping computer freezes both sides."""
    if ctx.mode != "live" or not ctx.alive or snap.get("status") != "running" or not _dir(ctx):
        return None
    if snap.get("thinking") or snap.get("live") or any((lane or {}).get("status") == "working" for lane in snap.get("lanes") or []):
        return None
    try:
        age = _wall() - os.stat(os.path.join(ctx.dir, "snapshot.json")).st_mtime
    except OSError:
        return None
    return int(age) if age >= silent_after_s() else None      # the declared setting, the same one the orchestrator calls a run silent by


def state(ctx: RunCtx, q: dict) -> Reply:
    since = max(0, _int(q.get("since"), 0))
    if _saved(ctx):
        d = _dir(ctx)
        snap = j2.saved_snapshot_dir(d, ctx.run_id, since) if d else None
    elif ctx.snap is None:
        snap = None
    else:
        base = _with_studio(ctx, effective_snapshot(ctx))
        snap = {**base, "saved": None, "chat": (base.get("chat") or [])[since:]}
        if ctx.mode == "live":              # additive keys (engine design 4.6): the process, the run and the department
            snap.update(host={"pid": _live_dict(ctx)["pid"], "alive": ctx.alive}, run_id=ctx.run_id, dept_id=ctx.dept_id,
                        live={k: {f: v for f, v in e.items() if f != "text"} for k, e in rawchat.live_tail(_dir(ctx))["agents"].items()})      # D453: who works now, no agent text
            quiet = _quiet_seconds(ctx, snap)
            if quiet is not None:
                snap["quiet"] = {"seconds": quiet}      # D611: additive, and only when the run is live and nothing in it is active
    if snap and (d := _dir(ctx)) and ctx.run_id:      # D744 (R-95): what this run saved in the project folder and was changed there since
        from .host.export import folder_changed
        if changed := folder_changed(d, ctx.run_id):
            snap = {**snap, "folder_changed": changed}
        snap = {**snap, "call_log": rawchat.whole_log(d, snap.get("call_log"))}
    return _json(snap) if snap else _json({"error": "no such run"}, 404)


def runs(ctx: RunCtx, q: dict) -> Reply:
    return _json({"live": ctx.live_id or "", "runs": j2.list_runs(runs_dir=ctx.runs_dir)})


def runlist(ctx: RunCtx, q: dict) -> Reply:
    """Run settings' list of this department's saved runs, newest first (`runlist.run_list`, D140). The live run reads `running`
    only while its process is alive and its snapshot says so; `?run=` is not used: the list is about the department."""
    from . import runlist as rl          # the module has this function's name; imported here to keep the shared file's edit in two bodies
    running = ctx.mode == "live" and ctx.alive and (ctx.snap or {}).get("status") == "running"
    return _json(rl.run_list(ctx.runs_dir, ctx.live_id or "", bool(running)))


def changes(ctx: RunCtx, q: dict) -> Reply:
    """The build journey's stops, one per change request of the run's `change.json` (`runlist.run_changes`, D140); none: an empty list."""
    from . import runlist as rl
    return _json(rl.run_changes(_dir(ctx)))


def call(ctx: RunCtx, q: dict) -> Reply:
    rec = j2.call_record(_dir(ctx), _int(q.get("id"), 0))
    return _json(rec) if rec else _json({"error": "no such call"}, 404)


def preview(ctx: RunCtx, q: dict) -> Reply:
    """A document atom's section, as the page renders markdown, for the atom card's frame; any other atom has none (D841: the page
    section by its anchor, from a page run saved before D840, went)."""
    d = _dir(ctx)
    wfs = (ctx.snap or {}).get("workflows") or [] if not _saved(ctx) else (j2._read(d, "workflows.json", []) if d else [])
    at = next((a for w in wfs for a in w.get("atoms") or [] if a["id"] == q.get("atom")), None)
    if ((at or {}).get("agent_output") or {}).get("kind") == "doc":
        body = j2.atom_section_body(d, wfs, q.get("atom")) if d else None
        return _json({"anchor": None, "html": doc_reader.reader_html(body, "Section", chrome=False) if body else None})
    return _json({"anchor": None, "html": None})


def docs(ctx: RunCtx, q: dict) -> Reply:
    """The Documents tab: every document a run has written, of any document-form type (the host's), read-only (J2's `docs_view`, D168):
    `{type: {asked, text, workflows, label, tag, color}}`; else the files its brief named (`_named_documents`). D841: the documents
    record and the asked-for list of runs saved before D472 went (such a run opens as its files)."""
    d = _dir(ctx)
    d = d if d and os.path.isdir(d) else None                               # a missing run folder: the empty shape
    out = {}
    for t in j2_artifacts.load_types(d)["types"]:
        k = t["name"]
        if t.get("kind") != "type" or not forms.is_document(t):
            continue
        try:
            with open(os.path.join(d, t["file"]), encoding="utf-8") as f:
                text = f.read()
        except (OSError, TypeError):
            continue                                                        # not written: not one of this run's documents
        out[k] = {"asked": True, "text": text, "workflows": [],
                  "label": t.get("label") or k, "tag": t.get("tag") or t.get("label") or k, "color": t.get("color") or "--other"}
    if not out and d:      # D472: a new run's documents are the files the brief named, each written by a workflow of the plan
        out = _named_documents(d)
    return _json(out)


from .artifact_store import NAMED_DOC_KEY      # noqa: E402  D472: the record's own key, spelled where the record is owned


def _named_documents(d):
    """D472: `{file: {asked, text, workflows, label, tag, color}}` for every named document a run wrote (workflow_artifacts.jsonl,
    document true), by its run-relative file, the latest writer last."""
    out = {}
    try:
        with open(os.path.join(d, "workflow_artifacts.jsonl"), encoding="utf-8") as f:
            lines = [json.loads(x) for x in f if x.strip()]
    except (OSError, ValueError):
        return out
    for x in lines:
        if not (isinstance(x, dict) and x.get(NAMED_DOC_KEY) and x.get("file")):
            continue
        p = os.path.join(d, str(x["file"]))
        if ".." in str(x["file"]).replace("\\", "/").split("/") or not os.path.isfile(p):
            continue
        with open(p, encoding="utf-8", errors="replace") as f:
            text = f.read()
        prev = out.get(x["file"], {})
        out[x["file"]] = {"asked": True, "text": text, "workflows": list(dict.fromkeys([*prev.get("workflows", []), x.get("workflow")])),
                          "label": os.path.basename(x["file"]), "tag": os.path.splitext(x["file"])[1].lstrip(".").upper() or "File", "color": "--other"}
    return out


def timing(ctx: RunCtx, q: dict) -> Reply:
    """Run settings' "Time per step" (J2 sync 5, D168): the run folder's `timing.json` (a run from before it, or a live run that has not saved it
    yet: rebuilt from `calls.jsonl`, AI calls only, `from_calls_only`); 404 `{"error": "no timing"}` when there is none."""
    if _saved(ctx):
        d = _dir(ctx)
        t = j2.saved_timing(d) if d and os.path.isdir(d) else None
    else:
        t = _live_timing(ctx)
    return _json(t) if t else _json({"error": "no timing"}, 404)


def _live_timing(ctx: RunCtx) -> Optional[dict]:
    """The live run's timing: the API process has no `J2Run` (the host process holds it), so it reads what the run left in its folder."""
    d = _dir(ctx)
    return j2.saved_timing(d) if d and os.path.isdir(d) else None


def map(ctx: RunCtx, q: dict) -> Reply:       # noqa: A001 - the row's name
    """The Map tab: the run's work in order (map/1) with the links its records hold (`map_links`, D896); a running run is drawn from its live state."""
    return _json(map_links.links(_dir(ctx), j2_map.build(_dir(ctx), _live_map_input(ctx))))


def plan(ctx: RunCtx, q: dict) -> Reply:
    return _json(j2_map.plan_view(_dir(ctx)))


def plan_map(ctx: RunCtx, q: dict) -> Reply:
    """Adaptation, Map: the plan as a map (plan-map/1), from the run's realization, workflow, change and goal files (J2 sync 4, D140)."""
    return _json(j2_map.plan_map(_dir(ctx)))


def activity(ctx: RunCtx, q: dict) -> Reply:
    """One function's feed (activity/1): its messages, AI calls, planning, judging and changes, in order, from the run's own
    records (`?who=`); a run with nothing recorded for it, or no run, is `{"found": false}` (J2 sync 4, D140)."""
    return _json(j2_agent.activity(_dir(ctx), q.get("who")))


# --------------------------------------------------------------------------------------------------------- rows 10 to 12
def library(ctx: RunCtx, q: dict) -> Reply:
    with _library(ctx):
        return _json(j2_template_lib.library_view())


def catalog(ctx: RunCtx, q: dict) -> Reply:
    """The shared library page's data (J2 sync 4, D141): the committed library and the runs that gave it templates. The library is the
    one global one and the index is replaced atomically (P12), so J2's library lock is not needed for a read. The team picks the page and
    the Artifacts shelf: `artifacts` lists the finished runs of the asking team only (J2 sync 6, D184); the templates, the run templates
    and the `runs` rows of the index stay global (D26)."""
    with _library(ctx):
        lib = j2_template_lib.lib_dir()
        view = j2_template_lib.catalog_view()
        if isinstance(view.get("runs"), list):      # D475: a run's library folder is shown only when it is this app's own
            view = {**view, "runs": [{**r, "library": own_library(r.get("library"), lib)} if isinstance(r, dict) and "library" in r else r for r in view["runs"]]}
        if isinstance(view.get("artifacts"), list):      # D475, D500: the form of each artifact's type and whether it is a program (its row says "Program, N files"); no receipts are read
            view = {**view, "artifacts": [artifact_extra(a, ctx.runs_dir) if isinstance(a, dict) else a for a in view["artifacts"]]}
        if isinstance(view.get("shelf"), dict):      # D501: a template or a run template that came from the shared library says so, and who made it
            from . import shared_library
            view = {**view, "shelf": shared_library.mark_shelf(view["shelf"], os.path.dirname(os.path.abspath(lib)))}
        return _json({**view, "library_artifacts": library_artifacts(lib)})


RUN_NAME = re.compile(r"j2-[A-Za-z0-9_-]{1,120}")      # a run's folder name (one path part: no dot, no slash)
def is_program_form(form):
    """D475: a form whose output is a program, told from the form's own data (types.json `forms`): its builder writes a folder and code runs a
    test of what it wrote (`test_runner`). No form is named here: a folder of written notes has no test runner and is not a program."""
    # D840: the one path (j2_types.FORM) has a test runner; "agent" is how runs saved before it named theirs, "notes" had none
    return isinstance(form, str) and form in (j2.j2_types.FORM, "agent") and bool(j2.j2_types.GENERIC.get("test_runner"))


def artifact_extra(a, runs_dir):
    """What views adds to an artifact row of the catalog (D475, D500): `form`, the form of its type, and `is_program`, whether that form makes
    a program (is_program_form). Nothing else: what the run recorded about a program is its own request (program_view, when the artifact's
    detail opens), so the list reads no receipts."""
    form = artifact_form(a, runs_dir)
    return {**a, "form": form, "is_program": is_program_form(form)}


FORM_FILES = ("artifacts.json", "deliverables.json", "summary.json", "templates.json")      # a change of any of these, or of the run folder, reads the forms again
_FORMS: dict = {}          # run folder -> (stamp, {type: form}); what artifact_form read last (D500)
_FORMS_MAX = 2000


def _stamp(path):
    try:
        st = os.stat(path)
    except OSError:
        return None
    return (st.st_mtime_ns, st.st_size)


def run_forms(d):
    """{type: form} of a run folder's deliverables, read again only when the folder or one of FORM_FILES changed (mtime and size). The catalog
    asks for it once for every artifact on every request; a finished run's folder does not change."""
    stamp = (_stamp(d),) + tuple(_stamp(os.path.join(d, name)) for name in FORM_FILES)
    kept = _FORMS.get(d)
    if kept is not None and kept[0] == stamp:
        return kept[1]
    try:
        rows = j2_artifacts.listing(d)
    except Exception:  # noqa: BLE001  a run folder that cannot be read has no form to show; the catalog still answers
        return {}
    found: dict = {}
    for r in rows.get("deliverables") or []:
        if r.get("form") and r.get("type") not in found:
            found[r.get("type")] = r.get("form")
    if len(_FORMS) >= _FORMS_MAX:
        _FORMS.clear()
    _FORMS[d] = (stamp, found)
    return found


def artifact_form(a, runs_dir):
    """D475: the form of the type an artifact of the catalog is (a key of types.json `forms`), read from the run's own artifact rows, where the
    engine recorded it with the type. None when the run's folder or the row is not there."""
    run, kind = a.get("run"), a.get("type")
    d = os.path.join(runs_dir, run) if runs_dir and isinstance(run, str) and RUN_NAME.fullmatch(run) else None
    if not d or not os.path.isdir(d):
        return None
    return run_forms(d).get(kind)


def program_view(ctx: RunCtx, q: dict, project: Optional[str] = None) -> Reply:
    """GET /api/artifact/program?run=&type= (D500): what a run of the asking team recorded about the program it built (program_facts: names
    only). Asked when the artifact's detail opens, never for the list. 404: no such run of this team, no such artifact in it, or its form
    makes no program.
    `project` is the team's working folder (the route reads it the way the engine host does for a run: the team's own folder, else the
    app-wide one). A real run works there, so its folder is shown relative to it; with none, or for a folder outside it, the folder is shown
    from `~`. It is never the app's data folder: no run of a program works in there."""
    run, kind = q.get("run"), q.get("type")
    d = os.path.join(ctx.runs_dir, run) if ctx.runs_dir and isinstance(run, str) and RUN_NAME.fullmatch(run) else None
    if not d or not os.path.isdir(d) or not isinstance(kind, str) or not is_program_form(run_forms(d).get(kind)):
        return _not_found()
    try:
        row = next((x for x in j2_template_lib.run_artifacts(d) if x.get("type") == kind), None)
    except Exception:  # noqa: BLE001
        row = None
    if row is None:
        return _not_found()
    from . import program_facts
    folder = (row.get("listing") or {}).get("folder") if isinstance(row.get("listing"), dict) else None
    return _json({"run": run, "type": kind, "program": program_facts.facts(d, folder or str(row.get("file") or "").strip("/"), project=project or None)})


def own_library(value, lib):
    """D475 (library bug 13): the library folder a run of the catalog names, as the page may show it. A run made here names this app's
    library; a row of the seed names the folder of the machine it was made on (five of them a developer's `/tmp/j2-...`), which says
    nothing here and is not this machine's to show. Any folder that is not this app's library reads "not recorded". The seed file itself
    is vendored data and is not changed (P15 keeps those five values, and the vendoring tests pin them)."""
    if not isinstance(value, str) or value == j2_template_lib.NOT_RECORDED:
        return j2_template_lib.NOT_RECORDED
    try:
        same = os.path.realpath(value) == os.path.realpath(lib)
    except (OSError, ValueError):
        same = False
    return value if same else j2_template_lib.NOT_RECORDED


LIBRARY_TEXT_MAX = 20_000      # D472: the latest version's text the catalog carries, per artifact


def library_artifacts(lib):
    """D472: the shared library's workflow outputs (artifact_store), every team's: each with its versions, its latest version's
    team, run, workflow, stage and zone, and that version's text (up to LIBRARY_TEXT_MAX characters; None when not kept)."""
    from . import artifact_store
    out = []
    for e in artifact_store.listing(lib):
        vs = e.get("versions") or []
        last = vs[-1] if vs else {}
        got = artifact_store.item(lib, e.get("slug"), last.get("version")) if last else None
        text = (got or {}).get("text")
        out.append({"slug": e.get("slug"), "name": e.get("name"), "product": e.get("product"), "file": e.get("file"),
                    "versions": vs, "latest": last, "text": text[:LIBRARY_TEXT_MAX] if isinstance(text, str) else None})
    return out


def library_item(ctx: RunCtx, q: dict) -> Reply:
    """One template version: `artifact`, `section`, `slug` and `version` ("v3") of /api/library/<a>/<s>/<slug>/v<N>. A run that
    used it serves its own copy first (J2 sync 2026-11-04): the view passes the run folder. `shelf` (the template as the library
    page shows it: Summary, Agent-readable, Human-readable) is in every answer the library holds the template for: J2 adds it only
    without a run folder, and a team that has any run always has one, so its library page said "Could not open this." (D475)."""
    artifact, section, slug, version = (str(q.get(k) or "") for k in ("artifact", "section", "slug", "version"))
    ok = (artifact in j2_template_lib.artifacts() and all(re.fullmatch(r"[a-z0-9-]+", x) for x in (section, slug))
          and re.fullmatch(r"v[0-9]+", version))
    d = _dir(ctx)
    with _library(ctx):
        got = j2_template_lib.template_view(artifact, section, slug, int(version[1:]), run_dir=d) if ok else None
        if got and d:      # an example filled from this run's data, when the run used it
            got["example"] = j2_template_lib.run_example(d, got["template"], slug)
        if got and "shelf" not in got:      # D475: with a run folder J2's template_view answers without the library page's view of the template
            got["shelf"] = j2_template_lib.template_skeleton(f"{artifact}/{section}/{slug}/{version}")      # (None when the library does not hold it)
    return _json(got) if got else _json({"error": "no such template"}, 404)


RUN_TEMPLATE_ID = re.compile(r"[a-z0-9-]+")


def run_template(ctx: RunCtx, q: dict) -> Reply:
    """One run template (run-template/1) a library holds, read only (J2 sync 6, D183). `enabled` is always False since D841: no run starts
    from a run template, so the page shows no Use buttons. An id that is not `[a-z0-9-]+`, or no such template: 404 `{"error": "no such run template"}`."""
    tid = str(q.get("id") or "")
    with _library(ctx):
        got = j2_template_lib.run_template_view(tid) if RUN_TEMPLATE_ID.fullmatch(tid) else None
    if not got:
        return _json({"error": "no such run template"}, 404)
    return _json({**got, "enabled": False})


def run_templates(ctx: RunCtx, q: dict) -> Reply:
    """This run's routing decisions, each with where its template is read from; none recorded: an empty list. A run that started from a
    run template (or looked for one, J2_AUTO_REUSE) also has `run_template`, J2's `run_template_use`, and its rows carry the group and
    the kind the Library tab's filters read (`reuse_rows`; J2 sync 6)."""
    d = _dir(ctx)
    with _library(ctx):
        decs = j2_template_lib.run_templates(d) if d else []
        use = j2_template_lib.run_template_use(d) if decs else None       # only a run started from a run template has it
        if use:
            decs = j2_template_lib.reuse_rows(decs)
    on = bool(d) and os.path.isfile(os.path.join(d, "templates.json"))      # D805: the library was on for the run when it wrote its decisions file
    return _json({"decisions": decs, "library_on": on, **({"run_template": use} if use else {})})


# --------------------------------------------------------------------------------------------------------- rows 13 to 17
def artifacts(ctx: RunCtx, q: dict) -> Reply:
    return _json(j2_artifacts.listing(_dir(ctx)))


def agent(ctx: RunCtx, q: dict) -> Reply:
    return _json(j2_agent.view(_dir(ctx), q.get("who")))


def code(ctx: RunCtx, q: dict) -> Reply:
    txt = j2_artifacts.code_text(_dir(ctx), q.get("deck"), q.get("section"))
    return _text(txt) if txt is not None else _not_found()


def artifacts_tree(ctx: RunCtx, q: dict) -> Reply:
    d = _dir(ctx)
    return _json(j2_artifacts.tree(d, j2_map.build(d, _live_map_input(ctx))) if d else j2_artifacts.tree(None))


def artifacts_groups(ctx: RunCtx, q: dict) -> Reply:
    """The Artifacts pane's five groups (artifacts-groups/1), made from the same data as the Map like `artifacts_tree`.

    J2's Documents group knows the documents of the run's own output and the folder it writes. The report of an output a capability added
    (the project report) is
    asked of the registry (`capabilities.documents`, D146), and its row is added to the Documents group and to the top-level
    `documents` map: nothing of J2's constants is edited, and the next output with a report file needs no work here."""
    d = _dir(ctx)
    body = j2_artifacts.groups(d, j2_map.build(d, _live_map_input(ctx))) if d else j2_artifacts.groups(None)
    out = j2.saved_output(d) if _saved(ctx) else _live_dict(ctx)["output"]
    rows = capabilities.documents(out, d) if d else []
    if rows:
        docs = next(g for g in body["groups"] if g["id"] == "documents")
        have = {r["id"] for r in docs["rows"]}
        added = [r for r in rows if r["id"] not in have]          # never a second row, and never over J2's own entry
        docs["rows"] += added
        body["documents"] = {**(body.get("documents") or {}),
                             **{r["id"]: {"sections": {}, "file": r["file"], "kind": forms.DOCUMENT} for r in added}}
    return _json(body)


def served_inside(d, name):
    """J2's `served` (a file the run's own list names, at most 2 MB), and never one whose real place is outside the run folder (D475). J2's check
    reads the name from the run's list and refuses `..` and an absolute path, but it follows a link: a link inside the run folder that points out of it
    was served as the run's file. The library's Artifacts shelf opens files with this, so the file's real path must lie in the run's real folder."""
    p = j2_artifacts.served(d, name)
    if not p:
        return None
    try:
        real, base = os.path.realpath(p), os.path.realpath(d)
    except (OSError, ValueError):
        return None
    return p if real.startswith(base + os.sep) else None


def _too_large(d, name) -> bool:
    """Whether the name is a file really inside the run folder that is over the size the app serves: it is there, and does not open."""
    name = str(name or "")
    if not d or not name or ".." in name.split("/") or os.path.isabs(name):
        return False
    try:
        real, base = os.path.realpath(os.path.join(d, name)), os.path.realpath(d)
        return real.startswith(base + os.sep) and os.path.isfile(real) and os.path.getsize(real) > j2_artifacts.MAX_BYTES
    except (OSError, ValueError):
        return False


def artifact(ctx: RunCtx, q: dict) -> Reply:
    """One file the run's artifact list names, read-only; nothing else is served."""
    p = served_inside(_dir(ctx), q.get("name"))
    if not p:
        return _json({"error": {"code": "too_large", "message": "It is larger than 2 MB."}}, 404) if _too_large(_dir(ctx), q.get("name")) else _not_found()
    ext = os.path.splitext(p)[1]
    with open(p, "rb") as f:
        data = f.read()
    if ext == ".png":
        return Reply(200, data, PNG)
    if ext == ".docx":
        return Reply(200, data, DOCX, os.path.basename(p))
    return Reply(200, data, "text/html" if ext == ".html" else "text/plain")


IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
               ".svg": "image/svg+xml"}      # an <img> never runs an SVG's scripts


def view_page(p: Optional[str], name: str = "", meta: Optional[dict] = None) -> str:
    """A file of a run's artifact list as a page for the Simple view: markdown in the document reader (D455; `name` is the file's name in
    the run, for its Download menu, and `meta` its revision metadata), a page as it is, an image shown inline, anything else (data, code,
    a script) as readable text; no path (a file that is not in the list) is a plain "not written yet" line. J2's own `view_page` lives in
    its server file, which the app does not vendor (D25): this is the same function, the app's."""
    if not p:
        return "<p style='font:15px system-ui;color:#667;padding:24px'>This isn't written yet.</p>"
    ext = os.path.splitext(p)[1].lower()
    if ext in IMAGE_TYPES:      # inline, so a saved run's image shows (/api/artifact would need ?run=) and every type gets its own media type
        with open(p, "rb") as f:
            src = f"data:{IMAGE_TYPES[ext]};base64,{base64.b64encode(f.read()).decode()}"
        return (f"<!doctype html><meta charset='utf-8'><body style='margin:0;display:grid;place-items:center;min-height:100vh;background:#f6f3ee'>"
                f"<img src='{src}' alt='{html.escape(os.path.basename(p))}' style='max-width:100%;height:auto'></body>")
    with open(p, encoding="utf-8", errors="replace") as f:
        text = f.read()
    if ext == ".md":
        meta = meta or {}
        return doc_reader.reader_html(text, meta.get("label") or os.path.basename(p), meta, name=name)
    if ext in (".html", ".htm"):
        return text
    return (f"<!doctype html><meta charset='utf-8'><title>{html.escape(os.path.basename(p))}</title><body style='margin:0;background:#fbfaf7'>"
            f"<pre style='margin:0;padding:24px;font:13px/1.55 ui-monospace,Menlo,monospace;color:#1f2421;white-space:pre-wrap;overflow-wrap:anywhere'>"
            f"{html.escape(text)}</pre></body>")


# A run's page is served at /site/<key>?dept= or /view?name=<file>&dept=: a relative link in it ("style.css") resolves to /site/style.css or /style.css,
# with no dept and no run, so the page's own stylesheet, script and pictures never loaded (a styled site showed as bare HTML, its script dead).
# The page's own files go into the page as data: URLs instead, each only through served_inside (the run's list, inside its folder, 2 MB at most).
# A data: URL keeps everything else as the author wrote it: the order, `defer`, `async`, `media`, `type="module"`.
# A page whose own policy (<meta http-equiv="Content-Security-Policy">) lets scripts stand in it and refuses such an address gets the text of its scripts
# instead: one that waits for the page (`defer`, `async`) then stands at its end.
PAGE_ASSET_TYPES = {".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", **IMAGE_TYPES}
_ASSET_TAG = re.compile(r"<(link|script|img|source)\b[^>]*>", re.I)
_ASSET_ATTR = re.compile(r"""(\s(?:href|src)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))""", re.I)
_STYLESHEET = re.compile(r"""\srel\s*=\s*(?:"[^"]*\bstylesheet\b[^"]*"|'[^']*\bstylesheet\b[^']*'|stylesheet\b)""", re.I)
_SCRIPT = re.compile(r"""<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>\s*</script\s*>""", re.I)
_POLICY = re.compile(r"""<meta\b(?=[^>]*http-equiv\s*=\s*["']?content-security-policy\b)[^>]*?\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')""", re.I)
_NOT_RELATIVE = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|/|#|\?)", re.I)      # a scheme (https:, data:), an absolute or protocol-relative path, an anchor


def _page_file(d, page: str, value: str) -> Optional[tuple[str, str]]:
    """The place and the type of the file that a relative `value` in `page` names, when the run serves that file; None for anything else."""
    v = html.unescape(value).strip()
    if not v or _NOT_RELATIVE.match(v) or "\\" in v:
        return None
    v = urllib.parse.unquote(v.split("#", 1)[0].split("?", 1)[0])
    name = os.path.normpath(os.path.join(os.path.dirname(page), v)).replace("\\", "/")
    kind = PAGE_ASSET_TYPES.get(os.path.splitext(name)[1].lower())
    if not kind or name == ".." or name.startswith("../") or os.path.isabs(name):
        return None
    p = served_inside(d, name)
    return (p, kind) if p else None


def _page_asset(d, page: str, value: str) -> Optional[str]:
    """That file as a data: URL."""
    found = _page_file(d, page, value)
    if not found:
        return None
    with open(found[0], "rb") as f:
        return f"data:{found[1]};base64,{base64.b64encode(f.read()).decode()}"


def _scripts_go_inside(text: str) -> bool:
    """Whether the page's own policy refuses a script from a data: address and lets one stand in the page itself."""
    rules = []
    for m in _POLICY.finditer(text):
        said = {w[0].lower(): [x.lower() for x in w[1:]] for part in html.unescape(m.group(1) or m.group(2) or "").split(";") if (w := part.split())}
        allowed = said.get("script-src-elem", said.get("script-src", said.get("default-src")))
        if allowed is not None:
            rules.append(allowed)
    inline = all("'unsafe-inline'" in r and not any(x.startswith(("'nonce-", "'sha")) for x in r) for r in rules)
    return inline and any("data:" not in r for r in rules)


def _with_scripts_inside(text: str, d, page: str) -> tuple[str, list[str]]:
    """The page with a mark in the place of each script that lies beside it, and the scripts for these marks."""
    scripts, late = [], []

    def mark(whole: str) -> str:
        scripts.append(whole)
        return f"<!--script {len(scripts)} goes here-->"

    def inside(m: "re.Match[str]") -> str:
        src = next((a for a in _ASSET_ATTR.finditer(m.group(1)) if a.group(1).strip().lower().startswith("src")), None)
        found = src and _page_file(d, page, next(g for g in src.groups()[1:] if g is not None))
        if not found or found[1] != "text/javascript":
            return m.group(0)
        with open(found[0], encoding="utf-8-sig", errors="replace") as f:
            code = re.sub(r"<(?=!--|/script)", r"\\x3c", f.read(), flags=re.I)      # in a string or a pattern the same character, and it ends no element
        rest = m.group(1).replace(src.group(0), "", 1)
        whole = f"<script{rest}>{code}</script>"
        if re.search(r"\s(?:defer|async)\b", rest, re.I) and not re.search(r"""\stype\s*=\s*["']?module\b""", rest, re.I):
            late.append(mark(whole))
            return ""
        return mark(whole)
    text = _SCRIPT.sub(inside, text)
    end = text.lower().rfind("</body")
    at = end if end >= 0 else len(text)
    return text[:at] + "".join(late) + text[at:], scripts


def with_page_assets(text: str, d, page: str) -> str:
    """`text`, an HTML page that is the run's file `page`, with the src or href of each of its stylesheets (<link rel=stylesheet>), scripts and
    pictures (<img>, <source>) that names a file of the run beside it replaced by that file's data: URL. Other links are left as they are."""
    if not d or not page:
        return text

    def tag(m: "re.Match[str]") -> str:
        t = m.group(0)
        if m.group(1).lower() == "link" and not _STYLESHEET.search(t):
            return t

        def attr(a: "re.Match[str]") -> str:
            raw = next(g for g in a.groups()[1:] if g is not None)
            url = _page_asset(d, page, raw)
            return f'{a.group(1)}"{url}"' if url else a.group(0)
        return _ASSET_ATTR.sub(attr, t)
    text, scripts = _with_scripts_inside(text, d, page) if _scripts_go_inside(text) else (text, [])
    text = _ASSET_TAG.sub(tag, text)
    for n, whole in enumerate(scripts, 1):
        text = text.replace(f"<!--script {n} goes here-->", whole, 1)
    return text


def _html_page(name: str) -> bool:
    return os.path.splitext(str(name))[1].lower() in (".html", ".htm")


def record(ctx: RunCtx, q: dict) -> Reply:
    """The Simple view's record of one part (`?sec=`) or of one deliverable (`?art=`): goal, method, output and check, built by code from
    the run's snapshot and its artifact list (studio/1, `j2_studio.record` and `deliverable_record`; J2 sync 4).
    Live or saved. 404 `{"error": "no such part"}` for a part or a deliverable the run does not have, and for no run."""
    d = _dir(ctx)
    snap = (j2.saved_snapshot_dir(d, ctx.run_id, 0) if d else None) if _saved(ctx) else effective_snapshot(ctx)
    if q.get("art") is not None:
        row = next((r for r in j2_artifacts.listing(d)["deliverables"] if r["name"] == q["art"]), None)
        rec = j2_studio.deliverable_record(snap, row) if row and snap else None
    else:
        rec = j2_studio.record(snap, q.get("sec")) if snap else None
        if rec:
            rec = {**rec, "how": _part_how(snap, q.get("sec"), d), "questions": _part_questions(ctx, snap, q.get("sec"))}
    return _json(rec) if rec else _json({"error": "no such part"}, 404)


def _part_questions(ctx: RunCtx, snap: dict, sec: Optional[str]) -> list:
    """D890: the board entries (board/1, as `board` serves them) that a workflow of this part asked or was asked, in the order they
    were asked: `{id, asked_by, to, question, answer, answered_by, status}`. Empty when the run has no board."""
    part = next((p for p in j2_studio.parts(snap) if p["sec"] == sec), None)
    ids = set(part["workflows"]) if part else set()
    keep = ("id", "asked_by", "to", "question", "answer", "answered_by", "status")
    return [{k: e.get(k) for k in keep} for e in _board_doc(ctx).get("entries") or []
            if e.get("asked_by") in ids or str(e.get("to") or "").split(".")[0] in ids]


def _part_how(snap: dict, sec: Optional[str], d: Optional[str] = None) -> list:
    """What each workflow of one part runs on (D558): `{workflow, model, effort, template, skills, reason}` for every workflow of the
    part that states its `how`, in workflow order. Empty for a run saved before D558 and for workflows with no certainty zone. Added
    here, beside the record, so `j2_studio.py` stays a byte copy of J2's.
    D805: with the run folder `d`, a workflow the template library routed also has `library` (its decision in templates.json: the
    library template's name, version, action, reason and too_few_facts), and a workflow whose `template` names its D628 workflow
    template ("W-6 template v1", not a library template) has `workflow_template`: that template's files and checks in plain words."""
    part = next((p for p in j2_studio.parts(snap) if p["sec"] == sec), None)
    return workflow_how(snap, set(part["workflows"]) if part else set(), d)


def workflow_how(snap: dict, ids: set, d: Optional[str] = None) -> list:
    """The `how` rows of the workflows `ids` (see `_part_how`)."""
    decisions = _run_decisions(d)
    out = []
    for w in snap.get("workflows") or []:
        if w.get("id") not in ids or not isinstance(w.get("how"), dict):
            continue
        row = {"workflow": w.get("id"), **{k: w["how"].get(k) for k in ("model", "effort", "template", "skills", "reason")}}
        dec = next((x for x in reversed(decisions) if x.get("workflow") == w.get("id")), None)
        if dec:
            row["library"] = _library_ref(dec)
        wt = _workflow_template(d, w["how"].get("template"))
        if wt:
            row["workflow_template"] = wt
        out.append(row)
    return out


def _run_decisions(d: Optional[str]) -> list:
    """The template library's decisions of one run (templates.json), [] when the run has none or the file cannot be read."""
    if not d:
        return []
    try:
        with open(os.path.join(d, "templates.json"), encoding="utf-8") as f:
            got = json.load(f)
    except (OSError, ValueError):
        return []
    return [x for x in got.get("decisions") or [] if isinstance(x, dict)] if isinstance(got, dict) else []


def _library_ref(dec: dict) -> dict:
    """D805: one decision as the run's pages show it: which library template, its version, the action, the reason and too_few_facts."""
    few = dec.get("too_few_facts")
    return {"template": str(dec.get("template") or "")[:200] or None, "version": dec.get("version") if isinstance(dec.get("version"), int) else None,
            "kind": dec.get("kind") if dec.get("kind") in ("generic", "specialised") else None,
            "action": dec.get("action") if dec.get("action") in ("reused", "extended", "created", "generic", "none") else None,
            "reason": str(dec.get("reason") or "")[:2000] or None, "too_few_facts": few if isinstance(few, dict) else None}


WORKFLOW_TEMPLATE_LABEL = re.compile(r"(W-[0-9][0-9A-Za-z.-]{0,20}) template v([0-9]{1,4})")


def _workflow_template(d: Optional[str], label: object) -> Optional[dict]:
    """D805: a D628 workflow template ("W-6 template v1": the file-shape template Adaptation writes for one workflow, kept in the run's
    workflow_templates/<W-n>.json) as the part's panel shows it inline: each file with its format and its checks in plain words. None for
    any other label, or when the run does not hold it."""
    m = WORKFLOW_TEMPLATE_LABEL.fullmatch(str(label or ""))
    if not d or not m:
        return None
    try:
        with open(os.path.join(d, "workflow_templates", f"{m[1]}.json"), encoding="utf-8") as f:
            rec = json.load(f)
    except (OSError, ValueError):
        return None
    t = rec.get("template") if isinstance(rec, dict) and isinstance(rec.get("template"), dict) else {}
    from . import wf_template
    files = []
    for x in t.get("files") or []:
        if not isinstance(x, dict):
            continue
        rules = [r for r in x.get("rules") or [] if isinstance(r, dict)]
        names = [str(n)[:80] for r in rules for k in ("fields", "names", "columns") for n in (r.get(k) or []) if isinstance(r.get(k), list)]
        files.append({"path": str(x.get("path") or "")[:300], "format": str(x.get("format") or "")[:20] or None,
                      "fields": list(dict.fromkeys(names))[:60], "checks": [str(wf_template.describe(r))[:300] for r in rules][:40]})
    return {"label": f"{m[1]} template v{m[2]}", "workflow": m[1], "version": rec.get("version") if isinstance(rec.get("version"), int) else int(m[2]),
            "files": files[:20]}


def doc_meta(d: Optional[str], name: str) -> dict:
    """A document's own revision metadata from the run's artifact list (D455): its version (when the run keeps versions of it), the time
    that version was written, its label, and the Word file the run exported beside it. Never the run's id, time, status or checks: the
    reader shows the document, not the run."""
    if not d:
        return {}
    try:
        rows = j2_artifacts.listing(d)
    except (OSError, ValueError, KeyError, TypeError):
        return {}
    row = next((r for r in rows["deliverables"] + rows["records"] if r.get("file") == name), None) or {}
    out = {k: row[k] for k in ("version", "time", "label") if row.get(k)}
    word = os.path.splitext(name)[0] + ".docx"
    if name.endswith(".md") and served_inside(d, word):
        out["word"] = word          # the Word file the run exported beside the document (j2.export_docx): the Download menu offers it
    return out


def doc(ctx: RunCtx, q: dict) -> Reply:
    """`GET /doc/<name>`: the run's `<name>.md` as a readable page for the Simple view's output tabs. Only a file the
    run's artifact list names is read (`j2_artifacts.served`); anything else is the plain "not written yet" line (J2 sync 4)."""
    d, name = _dir(ctx), f"{q.get('name') or ''}.md"
    p = served_inside(d, name)
    return Reply(200, view_page(p, name, doc_meta(d, name) if p else None), "text/html")


def view(ctx: RunCtx, q: dict) -> Reply:
    """`GET /view?name=<file>`: any file the run's artifact list names, as a readable page (`view_page`): the Simple view's output tabs."""
    d, name = _dir(ctx), str(q.get("name") or "")
    p = served_inside(d, name)
    page = view_page(p, name, doc_meta(d, name) if p else None)
    return Reply(200, with_page_assets(page, d, name) if p and _html_page(name) else page, "text/html")


# --------------------------------------------------------------------------------------------------------- rows 18 to 21
def story(ctx: RunCtx, q: dict) -> Reply:
    """The Board story view (story/1), live or saved."""
    live = None
    if not _saved(ctx):
        snap = effective_snapshot(ctx)
        if snap.get("status") in ("running", "waiting") or snap.get("paused"):
            live = {"snapshot": snap, "board": _live_dict(ctx)["board"]}
    return _json(j2_story.build(_dir(ctx), live))


def board(ctx: RunCtx, q: dict) -> Reply:
    """The Board tab (board/1): the live board while the run runs or waits, else board.json."""
    return _json(_board_doc(ctx))


def _board_doc(ctx: RunCtx) -> dict:
    """board/1: the live board while the run runs or waits, else board.json (D890: a run writes it again), else an empty board."""
    if not _saved(ctx):
        snap = effective_snapshot(ctx)
        if snap.get("status") in ("running", "waiting") or snap.get("paused"):
            return _live_dict(ctx)["board"]
    d = _dir(ctx)
    out = j2._read(d, "board.json", {}) if d else {}
    return out or {"schema": "board/1", "entries": []}


def audits(ctx: RunCtx, q: dict) -> Reply:
    """Earlier stages' audits, condensed to ids and results, for a revise atom's Fixes line."""
    d = _dir(ctx)
    pick = lambda rows, *keys: [{k: r.get(k) for k in keys if k in r} for r in rows or []]      # noqa: E731
    out = [{"stage": st.get("stage"), "cycle": a.get("cycle"), "results": pick(a.get("results"), "id", "verdict", "pass"),
            "extra_issues": pick(a.get("extra_issues"), "id", "verdict"), "rubric": pick(a.get("rubric"), "id", "verdict", "pass"),
            "conditions": pick(a.get("conditions"), "id", "met")}
           for f in sorted(os.listdir(d) if d else []) if re.fullmatch(r"stage-\w+\.json", f)
           for st in [j2._read(d, f, {}) or {}] for a in st.get("audits") or []]
    return _json(out)


def refs(ctx: RunCtx, q: dict) -> Reply:
    """Ids the cards name, with their text: conditions/*.json and every output type's rubric (the types are the data's: J2's `types.json`, the
    local types and the types a capability registered, D168)."""
    conds = {}
    kinds = j2.j2_types.names()
    for f in dict.fromkeys(j2.output_def(k)["conditions"] for k in kinds):      # a capability's is an absolute name: load_conditions joins it as it is
        conds.update({c["id"]: c["text"] for c in j2.load_conditions(f)})
    rub = {i: t for k in kinds for o in [j2.output_def(k)] for i, t in o.get("rubric") or ()}
    return _json({"conditions": conds, "rubric": rub})


# --------------------------------------------------------------------------------------------------------- rows 23 to 25
def file(ctx: RunCtx, q: dict) -> Reply:
    """A document run's file (`<name>.md`) or its Word copy, to download; only the names the output allows (D841: the screenshot row
    and the design documents of runs saved before D472 went)."""
    d, name = _dir(ctx), str(q.get("name") or "")
    out = j2.saved_output(d) if _saved(ctx) else _live_dict(ctx)["output"]
    o = j2.output_def(out) if out else {}          # no type chosen yet: no file of its own
    allowed = [o["file"], o["file"][:-3] + ".docx"] if o.get("file") else []
    path = os.path.join(d or "", name)
    if name not in allowed or not os.path.exists(path):
        return _not_found()
    with open(path, "rb") as f:
        data = f.read()
    return Reply(200, data, DOCX, name) if name.endswith(".docx") else Reply(200, data, "text/markdown")


VERSION_MD = re.compile(r"v([0-9]+)\.md")      # the host document's versions in site/ (D841: a page's v<n>.html of a run saved before D840 is no version)


def _stub(text: str) -> Reply:
    return Reply(200, f"<p style='font:15px system-ui;color:#667;padding:24px'>{html.escape(text, quote=False)}</p>", "text/html")


def _folder_page(ctx: RunCtx, q: dict, noun: str) -> Reply:
    """D841 (item 11): a folder run's result as a page. The run writes no site/ versions, so the page is its folder's own `index.html`
    (its deliverable rows, the shallowest one) shown as `view` shows it; with none, a list of the files it delivered, each opening through
    `/view`. A run saved before D840 (j2_types.pre_d840) gets the list too: it opens as its files."""
    d = _dir(ctx)
    try:
        rows = j2_artifacts.listing(d)["deliverables"] if d else []
    except (OSError, ValueError, KeyError, TypeError):
        rows = []
    files = sorted(dict.fromkeys(str(r["file"]) for r in rows if r.get("file")))
    if not files:
        return _stub(f"Your {noun} will appear here once it's built.")
    page = None if j2.j2_types.pre_d840(d) else min((f for f in files if f.rsplit("/", 1)[-1].lower() == "index.html"),
                                                     key=lambda f: (f.count("/"), f), default=None)
    if page and served_inside(d, page):
        return Reply(200, with_page_assets(view_page(served_inside(d, page), page), d, page), "text/html")
    extra = "".join(f"&{k}={urllib.parse.quote(str(q[k]))}" for k in ("dept", "run") if q.get(k))
    items = "".join(f"<li><a href='/view?name={urllib.parse.quote(f)}{extra}' target='_blank' rel='noopener'>{html.escape(f)}</a></li>"
                    for f in files)
    return Reply(200, "<!doctype html><meta charset='utf-8'><body style='margin:0;padding:24px;font:15px system-ui;color:#1f2421;"
                      f"background:#fbfaf7'><p>The files of this run ({len(files)}):</p><ul>{items}</ul></body>", "text/html")


def site_saved(ctx: RunCtx, q: dict) -> Reply:
    """Row 24: a saved run's result (`latest` or `vN`): the host document's version (`site/v<n>.md`) in the reader; any other run's
    folder (`_folder_page`). D841: the page versions and screenshots of runs saved before D840 are no longer shown as a site."""
    d, key = _dir(ctx), str(q.get("key") or "")
    site = os.path.join(d or "", "site")
    vs = sorted((f for f in os.listdir(site) if VERSION_MD.fullmatch(f)), key=lambda f: int(VERSION_MD.fullmatch(f).group(1))) \
        if d and os.path.isdir(site) and not j2.j2_types.pre_d840(d) else []
    if not vs:
        return _folder_page(ctx, q, "result")
    name = vs[-1] if key == "latest" else next((f for f in vs if f.split(".")[0] == key), None)
    if not name:
        return _stub("No such version in this run.")
    return Reply(200, doc_reader.reader_html(_read_text(os.path.join(site, name))), "text/html")


def _stub_noun(live: dict) -> str:
    """What the live page stub calls the thing being built: the run's type label in lower case, `document` for a document form with no label, and
    `result` while no type is chosen (nothing is assumed, D165)."""
    label = str(live.get("out_label") or "").strip().lower()
    return label or (forms.DOCUMENT if live.get("doc") else "result")


def site_live(ctx: RunCtx, q: dict) -> Reply:
    """Row 25: the live result: the host document's version (markdown rendered) or the "will appear" stub, 404 out of range; any other
    run's folder (`_folder_page`, D841: a folder run writes no site/ versions, so its preview was blank)."""
    live = _live_dict(ctx)
    n = live["sites"]
    if not n:
        return _stub(f"Your {_stub_noun(live)} will appear here once it's built.") if live["doc"] else _folder_page(ctx, q, _stub_noun(live))
    key = str(q.get("key") or "")
    i = n if key == "latest" else _int(key.lstrip("v") or 0, 0)         # J2: int(key.lstrip("v") or 0)
    if not 1 <= i <= n:
        return _not_found()
    if not live["doc"]:
        return _folder_page(ctx, q, _stub_noun(live))      # every version of a folder is its folder as it is now
    d = _dir(ctx)
    text = _read_text(os.path.join(d, "site", f"v{i}.md")) if d else ""
    return Reply(200, doc_reader.reader_html(text, live["out_label"]), "text/html")


def site(ctx: RunCtx, q: dict) -> Reply:
    return site_saved(ctx, q) if _saved(ctx) else site_live(ctx, q)


# --------------------------------------------------------------------------------------------------------- rows 26 to 30
def _no_commands() -> Reply:
    return _json({"error": "this adapter has no command object"}, 501)


def _say_budget(body: dict) -> Tuple[Optional[str], Optional[str]]:
    """(the J2_BUDGET text, the violation) of a `POST /api/say` body's `budget`: the start page's "Budget (work credits)" (D251). Absent or
    empty is None (the team's own budget applies). A whole number (a JSON number or its digits) within the budget setting's limits
    (`spec.py` `EngineSettings.budget`, the same 1 to 100000 as the task setting J2_BUDGET); the violation is the 400's text."""
    raw = body.get("budget")
    if raw is None or raw == "":
        return None, None
    limits = {k: getattr(m, k) for m in EngineSettings.model_fields["budget"].metadata for k in ("ge", "le") if hasattr(m, k)}
    low, high = limits["ge"], limits["le"]
    if isinstance(raw, str) and re.fullmatch(r"[0-9]{1,6}", raw.strip()):
        raw = int(raw.strip())
    if isinstance(raw, bool) or not isinstance(raw, int) or not low <= raw <= high:
        return None, f"budget must be a whole number of work credits from {low} to {high}"
    return str(raw), None


def _say_usd_budget(body: dict) -> Tuple[Optional[str], Optional[str]]:
    """(the J2_USD_BUDGET text, the violation) of a `POST /api/say` body's `usd_budget` (D423): the team page's Budget chip, in dollars (API
    price). Absent or empty is None (the team's own budget applies). A number (or its digits) of dollars with at most two decimals, within
    `EngineSettings.usd_budget`'s limits; the violation is the 400's text."""
    raw = body.get("usd_budget")
    if raw is None or raw == "":
        return None, None
    limits = {k: getattr(m, k) for m in EngineSettings.model_fields["usd_budget"].metadata for k in ("ge", "le") if hasattr(m, k)}
    low, high = limits["ge"], limits["le"]
    if isinstance(raw, str) and re.fullmatch(r"[0-9]{1,5}(\.[0-9]{1,2})?", raw.strip()):
        raw = float(raw.strip())
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw) or round(raw, 2) != raw or not low <= raw <= high:
        return None, f"usd_budget must be dollars from {low} to {high}, at most two decimals"
    return f"{raw:g}", None


SAY_FILES_MAX = 10
_SAY_FILES_WRONG = f"files must be a list of {{id, name}}, at most {SAY_FILES_MAX}"


def _say_files(body: dict) -> Tuple[Optional[list], Optional[str]]:
    """(the files, the violation) of a `POST /api/say` body's `files` (D451): the files of the attachment store that go with these words, `[{id, name}]`, at most ten; the id is the
    store's content hash. Absent, null or an empty list is None. The route only checks the SHAPE; the orchestrator looks each id up (a file that is gone is 404, nothing stored)."""
    raw = body.get("files")
    if raw is None or raw == []:
        return None, None
    if not isinstance(raw, list) or len(raw) > SAY_FILES_MAX:
        return None, _SAY_FILES_WRONG
    out = []
    for item in raw:
        if (not isinstance(item, dict) or set(item) - {"id", "name"} or not isinstance(item.get("id"), str) or not re.fullmatch(r"[0-9a-f]{64}", item["id"])
                or not isinstance(item.get("name"), str) or not 1 <= len(item["name"]) <= 200):
            return None, _SAY_FILES_WRONG
        out.append({"id": item["id"], "name": item["name"]})
    return out, None


def say(ctx: RunCtx, body: dict) -> Reply:
    text = body.get("text")
    text = text.strip() if isinstance(text, str) else ""
    if not text:
        return _json({"error": "empty"}, 400)
    budget, too = _say_budget(body)
    usd, usd_wrong = _say_usd_budget(body)
    files, files_wrong = _say_files(body)
    start = body.get("start")      # D896: these words begin a run. A team that waits for an answer, or works, refuses them (409), else they would be that answer, or a note
    start_wrong = None if start is None or isinstance(start, bool) else "start must be true or false"
    if too or usd_wrong or files_wrong or start_wrong:
        return _json({"error": too or usd_wrong or files_wrong or start_wrong}, 400)
    if ctx.commands is None:
        return _no_commands()
    extra = {**({"budget": budget} if budget else {}),
             **({"usd_budget": usd} if usd else {}), **({"files": files} if files else {}), **({"start": True} if start else {})}
    ok = bool(ctx.commands.say(text, **extra))
    return _json({"ok": ok}, 200 if ok else 409)


def ask(ctx: RunCtx, body: dict) -> Reply:
    """`POST /api/ask {who, q, run}`: a question to one of J2's six functions about a run (J2 sync 4, D147). J2's order and words
    hold: 400 `{"error": "not a function"}` unless `who` is one of `j2_agent.FUNCS`; the answer is `{who, answer, from}`. Who answers is
    the command object's business (the app: the function's own chat session through a port, or the run's records; the stdlib
    adapter: the records, always), so this route is the one door for both."""
    who = str(body.get("who") or "")
    if who not in j2_agent.FUNCS:
        return _json({"error": "not a function"}, 400)
    if ctx.commands is None:
        return _no_commands()
    q = body.get("q")
    if isinstance(q, str) and len(q.strip()) > ASK_CHARS:
        return _json({"error": "question too long"}, 400)
    try:
        return _json(ctx.commands.ask(who, q, str(body.get("run") or "")))
    except AskBusy:
        return _json({"error": "busy"}, 409)


def settings(ctx: RunCtx, body: dict) -> Reply:
    """`POST /api/settings {decide_for_me}`: the Simple view's Decide for me switch (J2's route; J2 sync 4). `decide_for_me` in the body
    sets it; without it nothing changes. The answer is J2's `{"ok": true, "decide_for_me": <the switch now>}`. The command object acts:
    in the app the team's live run is another process, so the switch reaches it as an inbox line the engine host applies."""
    if ctx.commands is None:
        return _no_commands()
    wanted = bool(body["decide_for_me"]) if "decide_for_me" in body else None
    return _json({"ok": True, "decide_for_me": bool(ctx.commands.settings(wanted))})


def playbooks_clear(ctx: RunCtx, body: dict) -> Reply:
    return _json({"ok": True, "cleared": j2.clear_playbooks(ctx.memory.playbooks)})


def lessons_clear(ctx: RunCtx, body: dict) -> Reply:
    return _json({"ok": True, "cleared": j2.clear_lessons(ctx.memory.lessons)})


def output(ctx: RunCtx, body: dict) -> Reply:
    """The start page's output type, before the first message."""
    if ctx.commands is None:
        return _no_commands()
    ok, out = ctx.commands.set_output(body.get("type"))
    return _json({"ok": bool(ok), "output": out}, 200 if ok else 409)


def reset(ctx: RunCtx, body: dict) -> Reply:
    if ctx.commands is None:
        return _no_commands()
    ok = bool(ctx.commands.reset())
    return _json({"ok": ok}, 200 if ok else 409)


VIEWS: Dict[str, Callable[[RunCtx, dict], Reply]] = {fn.__name__: fn for fn in (
    index, vendor, state, runs, call, preview, docs, map, plan, library, library_item, run_template, run_templates, artifacts, agent, code,
    artifacts_tree, artifact, story, board, audits, refs, file, site, say, playbooks_clear, lessons_clear, output, reset,
    runlist, changes, plan_map, activity, catalog, artifacts_groups, ask, record, doc, view, settings, timing)}

# What a request needs from the live run (the stdlib adapter builds `live_state` only for these; the others read the folder).
LIVE_VIEWS = frozenset({"state", "runlist", "preview", "docs", "map", "artifacts_tree", "artifacts_groups", "record", "story", "board",
                        "file", "site"})
