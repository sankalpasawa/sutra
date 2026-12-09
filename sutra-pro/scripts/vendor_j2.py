#!/usr/bin/env python3
"""Vendor the J2 prototype's engine into `sutra_app/engine/` (work package E1; engine design 3.1 and 3.4, decision D13).

    scripts/py scripts/vendor_j2.py --source /path/to/extraction --commit ee659fb5... [--dest .] [--check]
    scripts/py scripts/vendor_j2.py --from-git [--commit ee659fb5...] [--dest .] [--check]

Since sync 4 (D136), and in syncs 5 and 6 (D160, D176) again, the source is the folder `prototypes/j2` of this repository at the pinned sutra commit, extracted with
`git archive <commit> prototypes/j2 | tar -x --strip-components=2 -C <new, empty folder>` (never the working tree). `--from-git` makes that same extraction
itself, in a temporary folder, from this repository's history (the `sutra-pro-vendor-check` workflow runs `--from-git --check`; D588).

What it does, in this order, and nothing else:

  1. reads the J2 files from `--source`, an extraction of `prototypes/j2` at ONE commit (a plain folder, so an edited working
     tree, a `.pyc` or a stray file is never vendored), with `--commit` naming the commit it was taken from;
  2. copies the 18 code modules (19 until D591 deleted `j2_artifact_lib.py`) and applies the numbered patches (P1 to P5, P7 to P12, P14 to P19 and later; no P6, no P13,
     no P32 or P44, retired by D452) as exact
     text edits: every edit names its old text and how often it must occur, so a J2 change under an anchor stops the run
     instead of producing a silently different file (P1 is a counted rule over every import line, see `apply_p1`; P15 is a
     data patch: see `scrub_seed_index`);
  3. copies the data files byte for byte (but for the edits a patch names for one, D452): role files, the whole `conditions/` and `templates/` trees (types are data, D161:
     no type name is listed here), the `artifacts/` tree (`types.json`, `real_run.md`), the seed template library (but for P15) and the reference docs;
  4. writes `sutra_app/engine/VENDORED.md`: the commit, the sha256 of every J2 file and of its vendored copy, and the patch
     list with the line ranges the patches ended up on.

`--check` changes nothing: it builds the same tree in memory and compares it with `--dest` (exit 1 on any difference,
including a file that should not be there; a file that differs is reported with the lines that differ and the patches whose lines they
are, or "outside every patch": an edit nobody wrote down). Every change to a vendored J2 file is an Edit here: a plain one, or an
overlay (`Over`) when it changes what another patch wrote (D588, 8 Dec 2026: the tree was brought up to date, so `--check` is clean). The files
J2 does not have (Sutra's own data files, `OWN_FILES`) cannot be derived: each is held to its sha256 and is never written or removed.
Re-running the script on an unchanged source writes the same bytes: a re-sync
to a newer commit of `prototypes/j2` is a new extraction, `--source` plus `--commit`, a review of the diff, and a look at the
patch table.

The patched files never `import j2` or `import llm` any more: the siblings are package-relative (P1), so the whole tree
imports as `sutra_app.engine.*`. Only the standard library is used here.
"""
import argparse
import difflib
import hashlib
import io
import os
import re
import subprocess
import sys
import tarfile
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

REPO = Path(__file__).resolve().parent.parent
BASELINE = "ee659fb54aec75bf7f5139516791aee20a0474fa"        # main (sync 8, D244): Kaivan's #205 and the dry-run fix #206 merged; J2 has not tagged it
BASELINE_TREE = "ddc9a7875b4e4d0d2d6af1d8f8764e1f0ddd2d37"   # `git rev-parse <BASELINE>:prototypes/j2`
PREVIOUS_BASELINES = ("9200cf6", "33aeeda", "025e265c", "1d537295", "1adb8ecd", "dee83d5c")       # commits the earlier syncs took the J2 prototype at (025e265c: sync 4, 1d537295: sync 5, tag cut-off/2026-11-12, 1adb8ecd: sync 6): history only, never a source
DESIGNED_AGAINST = "ce2631f"                                  # the design documents' line numbers (`j2.py:n`) are those of this commit: history only
J2_ENV = "SUTRA_J2_CHECKOUT"

CODE = ("j2.py", "j2_agent.py", "j2_agent_models.py", "j2_agent_views.py", "j2_artifact_models.py", "j2_artifacts.py",
        "j2_board.py", "j2_change.py", "j2_check.py", "j2_map.py", "j2_realization.py", "j2_rules.py", "j2_schema.py",
        "j2_send.py", "j2_story.py", "j2_studio.py", "j2_template_lib.py", "j2_types.py")
ROLE_FILES = ("team.md", "identity.md", "adaptation.md", "priority.md", "coordination.md", "audit.md", "builder.md",
              "confidence-judge.md", "rates.json", "stages.json")          # agents/j2/ without the never-read _placeholders/
# P138 (D591): the J2 files of the document types that went with the chain (prd, hld, lld, business_report: their conditions and templates). J2 has
# them and this tree does not: they are not taken (the first three are conditions/, the rest templates/).
REMOVED_TYPE_FILES = ("conditions/hld.json", "conditions/lld.json", "conditions/prd.json",
                      "templates/business_report/generic.json",
                      *(f"templates/{t}/{f}" for t in ("hld", "lld", "prd") for f in ("atom_rules.md", "builder.md", "charter.txt", "generic.json", "intake.md")))
TREES = (("artifacts", "sutra_app/engine/artifacts", ("artifacts/types.local.json",)),      # sync 7: types.json and real_run.md (a run's own types stay out)
         ("conditions", "sutra_app/engine/conditions", REMOVED_TYPE_FILES[:3]),       # (J2 folder, vendored folder, excluded paths below the J2 folder)
         ("templates", "sutra_app/engine/templates", ("templates/README.md",) + REMOVED_TYPE_FILES[3:]))      # D161: whole trees, no type is named here
REF_TOP = ("README.md", "SETUP.md")
REF_DOCS = ("atom-schema.json", "atom-schema.md", "map-schema.md", "realization-schema.json", "realization-axis.md",
            "j2-handoff.md", "j2-prompts.md", "j2-test-plan.md", "agent-views-j2-proposal.md",
            "hardcoding-inventory.md", "library-reuse-order.md",
            "remove-restrictions-plan.md", "remove-group-c-plan.md", "planner-thresholds-proposal.md")      # sync 7: Disha's #202 and #203
REF_TREES = ("docs/superpowers",)
MANAGED = ("sutra_app/engine/agents", "sutra_app/engine/conditions", "sutra_app/engine/artifacts",
           "sutra_app/engine/templates", "sutra_app/engine/seed", "docs/reference/j2")      # stale files in these are removed
VENDORED_MD = "sutra_app/engine/VENDORED.md"


class VendorError(Exception):
    """The source does not look as the patches expect, or a file is missing."""


# ---- the patches --------------------------------------------------------------------------------------------------
@dataclass(frozen=True)
class Edit:
    patch: str          # "P1" .. "P130" (P15 is the data patch below, not an Edit; P20 is reserved)
    file: str
    old: str
    new: str
    count: int = 1      # how often `old` must occur
    overlay: bool = False   # D588: applied after every other edit of the file, to the text they made (see `Over`)


def Over(patch: str, file: str, old: str, new: str) -> Edit:
    """An edit laid over the finished text of the plain ones (D588). A plain edit's `new` text must still be there once all the plain
    edits are done: no edit may undo or split another. An overlay edit may change what a plain one wrote, or insert between its lines,
    which is what a later patch does to an earlier patch's code; the plain edits are checked first, the overlays one by one in order
    (each `old` once, each `new` once at the end), and the line ranges a patch gets are moved with every overlay."""
    return Edit(patch, file, old, new, 1, True)


P1_NOTE = ("sibling imports become package-relative by one counted rule over every code line (not comment) of every code module "
           "(44 lines, `P1_COUNTS`): `import j2_x[ as Y]` and `import llm` -> `from . import ...` (indentation kept), `from j2_x import y` "
           "-> `from .j2_x import y`; `j2_agent_views.py` also loses its `sys.path` insert (an anchor edit)")

# P1 (D162): the rule's expected number of changed lines per code module (a module not named here must have none). A J2 change
# that adds or removes a sibling import changes a count and stops the run, like a missing anchor.
P1_COUNTS = {"j2.py": 15, "j2_agent_views.py": 4, "j2_artifact_models.py": 2, "j2_artifacts.py": 7, "j2_change.py": 2,
             "j2_map.py": 2, "j2_realization.py": 2, "j2_rules.py": 1, "j2_story.py": 2, "j2_template_lib.py": 4, "j2_types.py": 2}
_P1_IMPORT = re.compile(r"^([ \t]*)import (j2_[a-z0-9_]+|llm)((?:[ \t]+as[ \t]+\w+)?)(?=[ \t]*(?:#.*)?$)", re.M)
_P1_FROM = re.compile(r"^([ \t]*)from (j2_[a-z0-9_]+) import ", re.M)
_P1_DONE = re.compile(r"^[ \t]*from \.(?:j2_[a-z0-9_]+ import |[ \t]+import (?:j2_[a-z0-9_]+|llm)\b)", re.M)      # a changed line, as it reads afterwards


def apply_p1(text: str, name: str):
    """P1: the sibling imports of one code module made package-relative. (new text, number of lines changed); a count that
    differs from P1_COUNTS raises VendorError."""
    text, a = _P1_IMPORT.subn(r"\1from . import \2\3", text)
    text, b = _P1_FROM.subn(r"\1from .\2 import ", text)
    want = P1_COUNTS.get(name, 0)
    if a + b != want:
        raise VendorError(f"{name}: P1 expects {want} import line(s) to change, found {a + b}")
    return text, a + b


def p1_lines(text: str):
    """The line numbers of the lines apply_p1 made (found again in the finished text)."""
    return [text.count("\n", 0, m.start()) + 1 for m in _P1_DONE.finditer(text)]

J2_EDITS = (
    # ---- imports (P1) and what the other patches import
    Edit("P8", "j2.py", r'''import shutil
import subprocess
import tempfile
import threading
''', r'''import shutil
import subprocess
import sys
import tempfile
import threading
'''),
    # P1's rule (apply_p1) has already made the sibling imports package-relative when these edits run
    Edit("P8", "j2.py", r'''from . import llm
''', r'''from . import llm
from . import hooks as _hooks                    # P3, P8: NullHooks, TurnInfo, CallInfo, TurnOutcome
from .port import ModelError as _ModelError      # P8: the code of a failed model call, for run_error
from .run_budget import USD_PER_MTOK_FALLBACK, RunBudget, call_usd      # P51 (D467): the run's dollar limit, held by llm.ask
'''),
    # ---- P2: the role files
    Edit("P2", "j2.py", r'''J2_DIR = os.path.join(HERE, "agents", "j2")
''', r'''J2_DIR = os.getenv("J2_AGENTS_DIR") or os.path.join(HERE, "agents", "j2")     # P2: J2_AGENTS_DIR replaces the role-file folder
'''),
    # ---- P7, P8: tagging helper and the step table, beside the other module constants
    Edit("P7", "j2.py", r'''TO_USER = re.compile(r"@(?:requester|user)\b", re.I)
''', r'''TO_USER = re.compile(r"@(?:requester|user)\b", re.I)

# P8: the J2 step (STEPS) each turn sets before its first model call, told to the hooks when the turn starts.
TURN_STEPS = {"identity": {"intake": 1, "approval": 6, "stage_decision": 8, "requester_answered": 8, "limit": 8, "audit": 8,
                           None: 4},      # any other kind: resolve, ruling_budget, question
              "adaptation": {None: 2}, "priority": {"envelope": 6, None: 3}, "coordination": {None: 6}, "audit": {None: 7}}
KEEP_STEP = {("identity", "send_confirm"), ("priority", "dispute"), ("coordination", "dispute"), ("audit", "dispute")}


def turn_step(fn, kind, current):
    """P8: the step (STEPS 1..8) the turn of `fn` sets for a hand-off of `kind`; `current` where it sets none."""
    if is_wf_agent(fn):
        return 6
    steps = TURN_STEPS.get(fn)
    if steps is None or (fn, kind) in KEEP_STEP:
        return current
    return steps.get(kind, steps[None])


def _ask(tag, *args, **kw):
    """P7: llm.ask inside a tagged block. Run, department and task come from the base tag the host set (llm.configure)."""
    with llm.tagged(**tag):
        return llm.ask(*args, **kw)
'''),
    # ---- P5: memory and saved runs with explicit paths
    Edit("P5", "j2.py", r'''def load_lessons():
    if not memory_on() or not os.path.exists(MEMORY_FILE):
        return []
    out = []
    with open(MEMORY_FILE, encoding="utf-8") as f:
''', r'''def load_lessons(path=None):
    path = path or MEMORY_FILE        # P5: another department's file; the old constant is the default
    if not memory_on() or not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as f:
'''),
    Edit("P5", "j2.py", r'''def save_lesson(lesson):
    if not memory_on():
        return
    lesson = {**lesson, **({"mock": True} if llm.MOCK else {})}   # mock memory never reaches a live run
    os.makedirs(os.path.dirname(MEMORY_FILE), exist_ok=True)
    with open(MEMORY_FILE, "a", encoding="utf-8") as f:
''', r'''def save_lesson(lesson, path=None):
    path = path or MEMORY_FILE        # P5
    if not memory_on():
        return
    lesson = {**lesson, **({"mock": True} if llm.MOCK else {})}   # mock memory never reaches a live run
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:
'''),
    Edit("P5", "j2.py", r'''def clear_lessons():
    """Delete memory/lessons.jsonl; returns how many lessons it held."""
    if not os.path.exists(MEMORY_FILE):
        return 0
    with open(MEMORY_FILE, encoding="utf-8") as f:
        n = sum(1 for ln in f if ln.strip())
    os.remove(MEMORY_FILE)
    return n
''', r'''def clear_lessons(path=None):
    """Delete memory/lessons.jsonl; returns how many lessons it held."""
    path = path or MEMORY_FILE        # P5
    if not os.path.exists(path):
        return 0
    with open(path, encoding="utf-8") as f:
        n = sum(1 for ln in f if ln.strip())
    os.remove(path)
    return n
'''),
    Edit("P5", "j2.py", r'''def load_playbooks():
    if not memory_on() or not os.path.exists(PLAYBOOK_FILE):
        return []
    with open(PLAYBOOK_FILE, encoding="utf-8") as f:
''', r'''def load_playbooks(path=None):
    path = path or PLAYBOOK_FILE      # P5
    if not memory_on() or not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
'''),
    Edit("P5", "j2.py", r'''def save_playbook(pb):
    """One playbook per run: a later Done in the same run (after a change request) replaces it."""
    if not memory_on():
        return
    pb = {**pb, **({"mock": True} if llm.MOCK else {})}       # mock memory never reaches a live run
    keep = [x for x in load_playbooks() if x.get("id") != pb["id"]]
    os.makedirs(os.path.dirname(PLAYBOOK_FILE), exist_ok=True)
    with open(PLAYBOOK_FILE, "w", encoding="utf-8") as f:
''', r'''def save_playbook(pb, path=None):
    """One playbook per run: a later Done in the same run (after a change request) replaces it."""
    path = path or PLAYBOOK_FILE      # P5
    if not memory_on():
        return
    pb = {**pb, **({"mock": True} if llm.MOCK else {})}       # mock memory never reaches a live run
    keep = [x for x in load_playbooks(path) if x.get("id") != pb["id"]]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
'''),
    Edit("P5", "j2.py", r'''def clear_playbooks():
    if not os.path.exists(PLAYBOOK_FILE):
        return 0
    with open(PLAYBOOK_FILE, encoding="utf-8") as f:
        n = sum(1 for ln in f if ln.strip())
    os.remove(PLAYBOOK_FILE)
    return n
''', r'''def clear_playbooks(path=None):
    path = path or PLAYBOOK_FILE      # P5
    if not os.path.exists(path):
        return 0
    with open(path, encoding="utf-8") as f:
        n = sum(1 for ln in f if ln.strip())
    os.remove(path)
    return n
'''),
    Edit("P5", "j2.py", r'''def saved_dir(name):
    """A saved run's folder, or None. Only names like j2-20261007-101500 inside RUNS_DIR (no path tricks)."""
    if not SAVED.fullmatch(str(name or "")):
        return None
    d = os.path.join(RUNS_DIR, name)
''', r'''def saved_dir(name, runs_dir=None):
    """A saved run's folder, or None. Only names like j2-20261007-101500 inside RUNS_DIR (no path tricks)."""
    if not SAVED.fullmatch(str(name or "")):
        return None
    d = os.path.join(runs_dir or RUNS_DIR, name)       # P5: another department's runs folder
'''),
    Edit("P5", "j2.py", r'''def list_runs(limit=60):
    out = []
    for name in sorted(os.listdir(RUNS_DIR), reverse=True) if os.path.isdir(RUNS_DIR) else []:
        d = saved_dir(name)
''', r'''def list_runs(limit=60, runs_dir=None):
    runs_dir = runs_dir or RUNS_DIR       # P5
    out = []
    for name in sorted(os.listdir(runs_dir), reverse=True) if os.path.isdir(runs_dir) else []:
        d = saved_dir(name, runs_dir)
'''),
    Edit("P5", "j2.py", r'''def saved_snapshot(name, since=0):
    """The page's state for a saved run, read from its folder (read-only)."""
    d = saved_dir(name)
    if not d:
        return None
    rows = _jsonl(d, "chat.jsonl")
''', r'''def saved_snapshot(name, since=0):
    """The page's state for a saved run, read from its folder (read-only)."""
    d = saved_dir(name)
    return saved_snapshot_dir(d, name, since) if d else None


def saved_snapshot_dir(d, name, since=0):
    """P5: saved_snapshot for a folder the caller has already resolved (the server resolves it per department)."""
    rows = _jsonl(d, "chat.jsonl")
'''),
    # ---- P3: the host names the run folder and id; P8: the hooks
    Edit("P3", "j2.py", r'''class J2Run:
    def __init__(self):
        self.lock = threading.Lock()
        self.reset()

    # ------------------------------------------------------------------ state
    def reset(self):
        self.run_id = time.strftime("%Y%m%d-%H%M%S")
        self.dir = os.path.join(RUNS_DIR, "j2-" + self.run_id)
        n = 2
        while os.path.exists(self.dir):          # two runs started in the same second get separate folders
            self.dir = os.path.join(RUNS_DIR, f"j2-{self.run_id}-{n}")
            n += 1
        self.run_id = os.path.basename(self.dir)[3:]     # and separate ids (lesson and playbook ids use it)
''', r'''class J2Run:
    def __init__(self, *, run_dir=None, run_id=None, hooks=None):
        # P3: the host names the run folder (and the id); without them J2 makes a timestamp folder under RUNS_DIR.
        # P8: `hooks` is where the function nodes and the library look on (engine design 4.3); none by default.
        if run_dir is None and run_id is not None:
            raise ValueError("run_id needs run_dir: the id names a run folder the host has made")
        self.lock = threading.Lock()
        self.summary_lock = threading.RLock()      # P51 (D467)
        self.hooks = hooks if hooks is not None else _hooks.NullHooks()
        self._given = (os.path.abspath(os.fspath(run_dir)) if run_dir is not None else None, run_id)
        self.reset()

    # ------------------------------------------------------------------ state
    def reset(self):
        given, self._given = self._given, (None, None)       # P3: the first reset, from __init__, takes the host's folder
        if given[0]:
            self.dir = given[0]
            self.run_id = str(given[1]) if given[1] else os.path.basename(self.dir)[3:]      # as J2: the folder name without "j2-"
        else:
            self.run_id = time.strftime("%Y%m%d-%H%M%S")
            self.dir = os.path.join(RUNS_DIR, "j2-" + self.run_id)
            n = 2
            while os.path.exists(self.dir):          # two runs started in the same second get separate folders
                self.dir = os.path.join(RUNS_DIR, f"j2-{self.run_id}-{n}")
                n += 1
            self.run_id = os.path.basename(self.dir)[3:]     # and separate ids (lesson and playbook ids use it)
'''),
    Edit("P8", "j2.py", r'''        self.turn, self.handoff, self.outcome = None, {}, None
''', r'''        self.turn, self.handoff, self.outcome = None, {}, None
        self.turn_no = 0            # P8: turns taken in this run, for the hooks
'''),
    # ---- P8: the hook machinery, after _event
    Edit("P8", "j2.py", r'''        self.events.append({"agent": agent, "type": kind, "detail": detail, "msg": len(self.chat) + 1,
                            "cycle": self.cycle, **extra})

    def _raise_budget(self, add, why):
''', r'''        self.events.append({"agent": agent, "type": kind, "detail": detail, "msg": len(self.chat) + 1,
                            "cycle": self.cycle, **extra})

    # ------------------------------------------------------------------ P8: hooks (engine design 4.3)
    def _hook(self, name, *args, **kw):
        """Call one hook and return what it returns. A hook only observes: its error goes to stderr and never reaches the
        run, unless it is fatal (`fatal = True`, or a class named RecordRejected: the library's strict mode)."""
        fn = getattr(self.hooks, name, None)
        if fn is None or type(self.hooks) is _hooks.NullHooks:
            return None
        try:
            return fn(*args, **kw)
        except Exception as e:  # noqa: BLE001
            if getattr(e, "fatal", False) or type(e).__name__ == "RecordRejected":
                raise
            print(f"hook {name} failed: {type(e).__name__}: {str(e)[:300]}", file=sys.stderr)
            return None

    def _observed(self):
        return type(self.hooks) is not _hooks.NullHooks

    def _status_snap(self):
        """What run_status gets: the snapshot's own keys for the state of the run, not the whole snapshot."""
        return {"status": self.status, "done": self.done, "turn": self.turn, "step": self.step, "cycle": self.cycle,
                "calls": self.calls, "error": self.error, "outcome": self.outcome,
                "paused": {"kind": self.paused["kind"], "msg": self.paused["msg"]} if self.paused else None}

    def _run_status(self):
        if self._observed():
            self._hook("run_status", self._status_snap())

    def _ask_tag(self, fn, purpose, call_no=0, atom=None):
        """P7: the CallTag fields of one model call. call_no is the id in calls.jsonl (0: J2 does not log the call)."""
        return {"function": fn, "role": "builder" if is_wf_agent(fn) else None, "purpose": purpose, "step": self.step,
                "cycle": self.cycle, "stage": self.stage_kind or self.output, "call_no": call_no, "atom": atom}

    def _turn_info(self, fn, kind, step):
        tag = llm.current_tag()      # the host's base tag: the orchestrator's run id, department and task
        return _hooks.TurnInfo(
            run_id=tag.run_id or self.run_id, dept_id=tag.dept_id, task_id=tag.task_id, turn_no=self.turn_no, function=fn,
            kind=kind, step=step, step_label=STEPS.get(step, ""), cycle=self.cycle, stage=self.stage_kind or self.output,
            task=str(self.handoff.get("why") or kind or ""),
            context=[tuple(p) for p in self._inputs(fn, "") if p[0] != "task"])

    def _turn_ended(self, info, mark, exc):
        if info is None:
            return
        try:
            chat0, calls0, events0 = mark
            events = self.events[events0:]
            notes = [f"{e['type']}: {e['detail']}" for e in events][:20]
            if exc is not None:
                result, notes = "error", [f"{type(exc).__name__}: {str(exc)[:300]}"] + notes
            elif self.paused:
                result = "paused"
            elif self.relay or any(e["type"] in ("redirect", "invalid_move", "repeat") for e in events):
                result = "redirected"
            else:
                result = "ok"
            out = _hooks.TurnOutcome(result=result, next=self.turn, messages=[m["id"] for m in self.chat[chat0:]],
                                     calls=[c["id"] for c in self.call_log if c["id"] > calls0], notes=notes)
        except Exception as e:  # noqa: BLE001
            print(f"hook turn_finished: could not describe the turn: {type(e).__name__}: {str(e)[:300]}", file=sys.stderr)
            return
        try:
            self._hook("turn_finished", info, out)
        except Exception:
            if exc is None:      # a fatal hook error stops the run, but never hides the error that ended the turn
                raise

    def _dispatch_turn(self):
        """One agent turn. P8: turn_started before it and turn_finished after it (also when it raises). P7: every model call
        of the turn carries its function, step, cycle and stage; a helper call (planner, judge) names only its purpose."""
        self.turn_no += 1
        fn = "adaptation" if self.turn == "change" else self.turn      # a charter-change turn is Adaptation's
        kind = self.handoff.get("kind") or ("change" if self.turn == "change" else None)
        step = turn_step(fn, kind, self.step)
        mark, info = (len(self.chat), self.calls, len(self.events)), None
        if self._observed():
            try:
                info = self._turn_info(fn, kind, step)
            except Exception as e:  # noqa: BLE001  describing a turn can never stop it
                print(f"hook turn_started: could not describe the turn: {type(e).__name__}: {str(e)[:300]}", file=sys.stderr)
            if info is not None:
                self._hook("turn_started", info)
        try:
            with llm.tagged(function=fn, step=step, cycle=self.cycle, stage=self.stage_kind or self.output,
                            **({"purpose": "change"} if self.turn == "change" else {})):
                if is_wf_agent(self.turn):
                    self._turn_workflow_agent(self.handoff)
                else:
                    getattr(self, "_turn_" + self.turn)(self.handoff)
        except BaseException as e:
            self._turn_ended(info, mark, e)
            raise
        self._turn_ended(info, mark, None)

    def _call_finished(self, rec, reply, meta):
        try:
            info = _hooks.CallInfo(
                call_no=rec["id"], function=rec["fn"], step=rec["step"], stage=self.stage_kind or self.output,
                purpose="agent_turn", model=rec["model"], provider=meta.get("provider"), tokens=rec["tokens"],
                usd=meta.get("usd"), seconds=rec["seconds"], session_id=meta.get("session_id"), inputs=rec["inputs"],
                reply=copy.deepcopy(reply) if isinstance(reply, dict) else None, reason=rec["reason"],
                atom=self.atom or llm.bound_atom())
        except Exception as e:  # noqa: BLE001
            print(f"hook call_finished: could not describe the call: {type(e).__name__}: {str(e)[:300]}", file=sys.stderr)
            return
        self._hook("call_finished", info)

    def _raise_budget(self, add, why):
'''),
    # ---- P8: post, save
    Edit("P8", "j2.py", r'''            f.write(json.dumps(m, ensure_ascii=False) + "\n")
        return m

    def _all_wfs(self):
''', r'''            f.write(json.dumps(m, ensure_ascii=False) + "\n")
        if meta.get("act") != "ASK_REQUESTER":      # P8: _ask_user tells the hook itself, once `paused` is set
            self._hook("message_posted", m)
        return m

    def _all_wfs(self):
'''),
    Edit("P8", "j2.py", r'''        os.makedirs(self.dir, exist_ok=True)
        with open(os.path.join(self.dir, name), "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)

    COST_KEYS =''', r'''        os.makedirs(self.dir, exist_ok=True)
        path = os.path.join(self.dir, name)
        if name == "summary.json":      # P51 (D467): two threads write it (the run's and the reviewer's) and others read it meanwhile
            from sutra_app import oslayer
            with self.summary_lock:
                tmp = oslayer.temp_path(path)
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=2, ensure_ascii=False)
                oslayer.replace(tmp, path)
        else:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2, ensure_ascii=False)
        self._hook("record_saved", name, data)      # P8: warnings only; the library's strict mode raises a fatal error

    COST_KEYS ='''),
    # ---- P9, P7: call()
    Edit("P9", "j2.py", r'''        system = system_prompt(fn, reply_format, self._builder_for(fn))
        if self.calls and call_delay():
            time.sleep(call_delay())
        self.calls += 1
        self.thinking = fn
''', r'''        system = system_prompt(fn, reply_format, self._builder_for(fn))
        if self._observed():      # P9: empty unless a node-context file names text for this function
            addendum = self._hook("system_addendum", fn)
            system += addendum if isinstance(addendum, str) else ""
        if self.calls and call_delay():
            time.sleep(call_delay())
        self.calls += 1
        self.thinking = fn
'''),
    Edit("P7", "j2.py", r'''                    raw = llm.ask(system, user, mock, max_tokens=max_tokens, effort="low" if json_reply else "high",
                                  json_mode=json_reply, images=images, schema=schema, timeout=timeout, tools=tools)
                    break
''', r'''                    raw = _ask(self._ask_tag(fn, "agent_turn", self.calls, self.atom or None), system, user, mock,
                               max_tokens=max_tokens, effort="low" if json_reply else "high", json_mode=json_reply,
                               images=images, schema=schema, timeout=timeout, tools=tools)
                    break
'''),
    Edit("P7", "j2.py", r'''        self.summary = llm.ask(
            "You keep a running summary of a team's group chat.''', r'''        self.summary = _ask(self._ask_tag("summariser", "summary"),
            "You keep a running summary of a team's group chat.'''),
    # ---- P8: _log_call
    Edit("P8", "j2.py", r'''               "seconds": round(secs, 2), "model": None if llm.MOCK else meta.get("model") or llm.MODEL,
''', r'''               "seconds": round(secs, 2), "model": None if llm.MOCK else meta.get("model") or llm.MODEL,
               "provider": meta.get("provider"), "usd": meta.get("usd"),      # P8: additive fields (None in mock mode)
'''),
    Edit("P8", "j2.py", r'''            f.write(json.dumps({**rec, "system": system, "prompt": user, "raw": raw}, ensure_ascii=False) + "\n")
        return rec
''', r'''            f.write(json.dumps({**rec, "system": system, "prompt": user, "raw": raw}, ensure_ascii=False) + "\n")
        if self._observed():
            self._call_finished(rec, reply, meta)      # P8
        return rec
'''),
    # ---- P8: _ask_user
    Edit("P8", "j2.py", r'''        self.paused = {"kind": kind, "questions": questions, "to": to, "handoff": handoff or {}, "msg": m["id"]}
''', r'''        self.paused = {"kind": kind, "questions": questions, "to": to, "handoff": handoff or {}, "msg": m["id"], "about": about}
        self._hook("message_posted", m, questions=self.paused["questions"])      # P8: post() left this message to us
'''),
    # ---- P4, P11 (and P8): the entry points
    Edit("P4", "j2.py", r'''    def user_says(self, text):
        with self.lock:
            if self.status == "running":
                return False
            key = os.getenv("J2_OVERRIDE_KEY")
            if key and str(text).strip().startswith(key):
                return self._override(str(text).strip()[len(key):].strip())   # the key is never posted or stored
            self.post("user", text, **({"change": True} if self.done and not self.paused else {}))
            if self.done:
                self.done = False
                if not self.paused:          # an answer to Identity's questions is not a change request
                    self.feedback = text
            self.status = "running"
            threading.Thread(target=self._run_safe, daemon=True).start()
            return True
''', r'''    def user_says(self, text):
        # P4: False at once when the run holds the lock. J2 took `with self.lock` BEFORE it looked at the status, and the run
        # thread holds that lock for the whole run, so a call mid-run waited (1.21 s measured) and then started a new turn.
        if not self.lock.acquire(blocking=False):
            return False
        try:
            if self.status == "running":
                return False
            key = os.getenv("J2_OVERRIDE_KEY")
            if key and str(text).strip().startswith(key):
                return self._override(str(text).strip()[len(key):].strip())   # the key is never posted or stored
            self.post("user", text, **({"change": True} if self.done and not self.paused else {}))
            if self.done:
                self.done = False
                if not self.paused:          # an answer to Identity's questions is not a change request
                    self.feedback = text
            self.status = "running"
            self._run_status()      # P8
            threading.Thread(target=self._run_safe, daemon=True).start()
            return True
        finally:
            self.lock.release()

    def apply_override(self, cmd):
        """P4: the owner's override command (budget +N, ship, drop <item>) without the key: the server checked the key and
        the host passes the command. False at once while the run holds the lock or is running; True once it has been handled."""
        if not self.lock.acquire(blocking=False):
            return False
        try:
            if self.status == "running":
                return False
            return self._override(str(cmd).strip())
        finally:
            self.lock.release()
'''),
    # ---- P11: continue a finished run
    Edit("P11", "j2.py", r'''    def _override(self, cmd):
''', r'''    def rehydrate(self, src_dir):
        """P11: continue a finished run from its folder (rehydrate.py): the team keeps its charter, workflows, findings and
        site, and the next message is a change request. Raises RehydrateRefused when that cannot be done."""
        from . import rehydrate as _rehydrate
        return _rehydrate.rehydrate(self, src_dir)

    def _override(self, cmd):
'''),
    # ---- P8: run end paths
    Edit("P8", "j2.py", r'''                self.post("system", f"Stopped: {self.error}")
                self.outcome = f"Crashed: {self.error}"
                try:
                    self._write_summary()      # code only, before the slow reviewer call
''', r'''                self.post("system", f"Stopped: {self.error}")
                self.outcome = f"Stopped: {self._budget_receipt(e, self.turn)}." if isinstance(e, llm.BudgetReached) else f"Crashed: {self.error}"
                self._hook("run_error", getattr(e, "code", "internal") if isinstance(e, (_ModelError, llm.CallTimeout)) else "internal", self.error)
                try:
                    self._write_summary()      # code only, before the slow reviewer call
'''),
    Edit("P8", "j2.py", r'''                self.turn = None
                self.status = "waiting"

    def _run(self):
''', r'''                self.turn = None
                self.status = "waiting"
                self._run_status()      # P8

    def _run(self):
'''),
    Edit("P8", "j2.py", r'''            if is_wf_agent(self.turn):
                self._turn_workflow_agent(self.handoff)
            else:
                getattr(self, "_turn_" + self.turn)(self.handoff)
            if self.board_failed''', r'''            try:
                self._dispatch_turn()      # P8: the turn, between turn_started and turn_finished
            except llm.BudgetReached as e:      # P51 (D467): the dollar limit is checked before every call, not between turns
                self._budget_stop(e)
                continue
            if self.board_failed'''),
    Edit("P8", "j2.py", r'''        self.save("timing.json", self.timing())
        self._make_report(review=not self.paused)
        self.status = "waiting"

    def timing(self):
''', r'''        self.save("timing.json", self.timing())
        self._make_report(review=not self.paused)
        self.status = "waiting"
        self._run_status()      # P8

    def timing(self):
'''),
    # ---- P7: the template generator and the reviewer
    Edit("P7", "j2.py", r'''        raw = llm.ask(system, user, mock, max_tokens=8000, effort="low", json_mode=True, schema=schema)
''', r'''        raw = _ask(self._ask_tag("template", "template"), system, user, mock, max_tokens=8000, effort="low", json_mode=True,
                   schema=schema)
'''),
    Edit("P7", "j2.py", r'''        raw = llm.ask(
            "You review one test run of J2, a department''', r'''        raw = _ask(self._ask_tag("reviewer", "review"),
            "You review one test run of J2, a department'''),
    # ---- P7 (sync 5, sync 6): the planner call (`_deliverables`, or `_run_tpl_start` which calls it) runs in `_plan_stages`, before Adaptation's turn: no function or step on it
    Edit("P7", "j2.py", r'''        chosen = self._run_tpl_start(said) if self.run_tpl else self._deliverables(said)      # J2_RUN_TEMPLATES=1: the template's stages
''', r'''        with llm.tagged(function="adaptation", step=2, cycle=self.cycle, stage=self.stage_kind or self.output):      # P7: Adaptation's planner call, made before its turn
            chosen = self._run_tpl_start(said) if self.run_tpl else self._deliverables(said)      # J2_RUN_TEMPLATES=1: the template's stages
'''),
    # ---- P14: an output that says `single` is never swapped for the documents a brief names (the project output, D128)
    Edit("P14", "j2.py", r'''        if self.stages or self.goal:
            return
        said = [self.request] + [x["answer"] for x in self.intake]''', r'''        if self.stages or self.goal or (self.out or {}).get("single"):      # P14: `single` outputs (project work) keep their output; no output yet: none
            return
        said = [self.request] + [x["answer"] for x in self.intake]'''),
    # ---- P16: Decide for me's two writes of settings.json add their key to the file the host wrote there; they no longer replace it
    Edit("P16", "j2.py", '''            self.save("settings.json", {"decide_for_me": self.auto})
''', '''            self.save("settings.json", {**(_read(self.dir, "settings.json", {}) or {}), "decide_for_me": self.auto})      # P16: the host's dump stays
'''),
    Edit("P16", "j2.py", '''                self.save("settings.json", {"decide_for_me": True})
''', '''                self.save("settings.json", {**(_read(self.dir, "settings.json", {}) or {}), "decide_for_me": True})      # P16
'''),
    # ---- P21 (D245): the host's own run files written during a builder tools call are not the builder's writes
    Edit("P21", "j2.py", r'''        outside = sorted(k for k in set(before) | set(after)
                         if not mine(k) and before.get(k) != after.get(k) and os.path.normpath(k) not in self.wrote)
        held = [k for k in after if mine(k)]
        size = sum(after[k][0] for k in held)
        over = ([f"{len(held)} files, over J2_AGENT_MAX_FILES ({tools['max_files']})"] if len(held) > tools["max_files"]
                else []) + ([f"{size} bytes, over J2_AGENT_MAX_BYTES ({tools['max_bytes']})"]
                            if size > tools["max_bytes"] else [])
        m = llm.LAST_META
''', r'''        # P21 (D245): the host writes its own run files during the call (rehydrate.HOST_FILES: the live view, the snapshot, the
        # event log); they are not the builder's, unless the CLI's own tool calls name one (then it is still a write outside)
        # (a host file's atomic-write temp file, oslayer.temp_path, is its target: caught mid-write it is the host's too)
        from sutra_app.oslayer import temp_target
        from .rehydrate import HOST_FILES
        m = llm.LAST_META
        said = json.dumps([c.get("input") for c in m.get("tool_calls") or [] if isinstance(c, dict)], ensure_ascii=False)
        host = lambda k: (lambda t: t in HOST_FILES and t not in said and os.path.join(self.dir, t) not in said)(temp_target(k) or k)
        outside = sorted(k for k in set(before) | set(after)
                         if not mine(k) and before.get(k) != after.get(k) and os.path.normpath(k) not in self.wrote and not host(k))
        held = [k for k in after if mine(k)]
        size = sum(after[k][0] for k in held)
        over = ([f"{len(held)} files, over J2_AGENT_MAX_FILES ({tools['max_files']})"] if len(held) > tools["max_files"]
                else []) + ([f"{size} bytes, over J2_AGENT_MAX_BYTES ({tools['max_bytes']})"]
                            if size > tools["max_bytes"] else [])
'''),
    # ---- P22 (D246): a real run's item covered by another workflow; the same rejection twice in a row stops the cycle
    Edit("P22", "j2.py", r'''            if left:
                self._ask_after_audit(left)
            if missing:
                return self._handoff("adaptation", kind="propose", why=(
                    f"Plan gap: the {self.out['noun']} sections {', '.join(missing)} have no registered workflow"
                    + (f" (the validator rejected: {'; '.join(refused)})" if refused else "")
                    + ". Propose the workflow(s) that write them, naming each in \"sections\"; the other sections are "
                    "registered."))
            return self._handoff("coordination", kind="schedule")
        self._say("validator", f"Rejected: {'; '.join(refused) or 'the agreed set was empty'}. Adaptation reshapes or "
                               "parks it.", "adaptation", register=False)
        self._parked("the validator registered nothing")

''', r'''            if left:
                self._ask_after_audit(left)
            # P22 (D246): a repeated rejection stops the cycle; "keep going" then builds what was registered
            nxt = ({"to": "adaptation", "handoff": {"kind": "propose", "why": (
                f"Plan gap: the {self.out['noun']} sections {', '.join(missing)} have no registered workflow"
                + (f" (the validator rejected: {'; '.join(refused)})" if refused else "")
                + ". Propose the workflow(s) that write them, naming each in \"sections\"; the other sections are "
                "registered.")}} if missing else {"to": "coordination", "handoff": {"kind": "schedule"}})
            if ask and not missing:      # P52 (D468); a plan gap goes first: the rejection is asked about when it comes back
                self.repeat_rejected = []
                return self._ask_settle(*ask)
            if self._repeat_stop(nxt):
                return
            return self._handoff(nxt["to"], **nxt["handoff"])
        self._say("validator", f"Rejected: {'; '.join(refused) or 'the agreed set was empty'}. Adaptation reshapes or "
                               "parks it.", "adaptation", register=False)
        if ask:      # P52 (D468)
            self.repeat_rejected = []
            return self._ask_settle(*ask)
        if self._repeat_stop():      # P22 (D246)
            return
        self._parked("the validator registered nothing")

'''),
    Edit("P22", "j2.py", r'''        (_late_judge), and every workflow is placed in a stage with a certainty zone (_place_wf)."""
        remaining, registered, refused, defaults = self.budget - self.spent, [], [], []
        covered = {i for x in self.workflows if x["status"] in ("registered", "held", "running", "done")
                   for i in self._wf_items(x)}
''', r'''        (_late_judge), and every workflow is placed in a stage with a certainty zone (_place_wf)."""
        remaining, registered, refused, defaults = self.budget - self.spent, [], [], []
        n0 = len(self.rejections)      # P22 (D246): this call's rejections, for "the same rejection twice in a row"
        covered = {i for x in self.workflows if x["status"] in ("registered", "held", "running", "done")
                   for i in self._wf_items(x)}
'''),
    Edit("P22", "j2.py", r'''        if plan_ix:
            batch.sort(key=lambda x: plan_ix.get(x.get("name"), 10 ** 6))
        planned = covered | {i for x in batch for i in self._covers(x)}    # every item the plan's workflows cover
        for w in batch:
            c, name = granted(w), w.get("name") or "?"
''', r'''        if plan_ix:
            batch.sort(key=lambda x: plan_ix.get(x.get("name"), 10 ** 6))
        # P22 (D246): an item a real run checks is decided by the run's receipt. A proposal without a real run that covers
        # it is refused, not the real-run workflow (runs/j2-20261118-110800-0c75: "Write run_on_sort_me.md" covered item 3,
        # which the real run of "Build sort_files.py" checks, and the script was refused four times instead)
        # a waiting workflow a proposal of this batch supersedes (named in "replaces", or the same name: _supersede) covers
        # nothing for this check, so following the refusal's advice in one batch lets the real-run workflow register
        gone = {str(r) for x in batch for r in (x.get("replaces") if isinstance(x.get("replaces"), list)
                                               else [x.get("replaces")]) if r} | {x.get("name") for x in batch}
        cover_now = {i for x in self.workflows if x["status"] == "running" or x["status"] in ("registered", "held")      # P54 (D470): a done workflow's coverage never stops a real run
                     and x["id"] not in gone and x["name"] not in gone for i in self._wf_items(x)}
        at0 = self._item_at()
        rr_by = {at0[as_int(i)]: x.get("name") or "?" for x in batch if isinstance(x.get("real_run"), dict)
                 and isinstance(x["real_run"].get("checks"), list) for i in x["real_run"]["checks"] if as_int(i) in at0}
        clash = {id(x): sorted(set(self._covers(x)) & set(rr_by)) for x in batch
                 if x.get("real_run") is None and set(self._covers(x)) & set(rr_by)}
        planned = cover_now | {i for x in batch if id(x) not in clash for i in self._covers(x)}    # every item the plan's workflows cover
        for w in batch:
            c, name = granted(w), w.get("name") or "?"
'''),
    Edit("P22", "j2.py", r'''            reason = (f"a check or report on the {self.out['label']} is Audit's job, not a workflow"
                      if w.get("kind") == "audit"
                      else f"required field(s) missing: {', '.join(missing)}" if missing
                      else "; ".join(no_atom) if no_atom
''', r'''            reason = (f"a check or report on the {self.out['label']} is Audit's job, not a workflow"
                      if w.get("kind") == "audit"
                      else (f"it covers done-when item(s) {', '.join(str(self._no_at(i)) for i in clash[id(w)])}, which "
                            f"the real run of {', '.join(sorted({repr(rr_by[i]) for i in clash[id(w)]}))} checks: a real "
                            "run's receipt decides such an item, so a workflow without a real run doesn't cover it; take "
                            "it out of covers") if id(w) in clash      # P22 (D246)
                      else f"required field(s) missing: {', '.join(missing)}" if missing
                      else "; ".join(no_atom) if no_atom
'''),
    Edit("P22", "j2.py", r'''                             "Requester's files can meet, so name them there"] if not checks
                       else [f"real_run checks item {i}, which is not a done-when item" for i in checks if as_int(i) not in at]
                       + [f"done-when item {i} is checked by the real run's receipt, so no workflow covers it: take it "
                          "out of covers and keep it in real_run checks" for i in checks if at.get(as_int(i)) in planned])
                if bad:
                    refused.append(self._reject(name, "; ".join(bad)))
''', r'''                             "Requester's files can meet, so name them there; or name in fixes the one open finding of the latest "
                             "audit that has no done-when item: it becomes the item this run decides"] if not checks
                       else [f"real_run checks item {i}, which is not a done-when item" for i in checks if as_int(i) not in at]
                       + [self._cover_conflict(i, at[as_int(i)], batch, w, clash)     # P22 (D246): names the other workflow
                          or (f"done-when item {i} is checked by the real run's receipt, so no workflow covers it: take it "
                              "out of covers and keep it in real_run checks")
                          for i in checks if at.get(as_int(i)) in planned])
                if bad:      # key (D431): the rule and the item numbers, never the other workflow's name
                    refused.append(self._reject(name, "; ".join(bad), ("real_run_checks", tuple(
                        as_int(i) for i in checks) if isinstance(checks, list) else ())))
'''),
    Edit("P22", "j2.py", r'''                          + (f" The planning documents {', '.join(docs)} are not revised, so they no longer match "
                             "what is built." if docs else ""), change=c["id"])
        return registered, refused, defaults

    def _supersede(self, wf, replaces=None):
''', r'''                          + (f" The planning documents {', '.join(docs)} are not revised, so they no longer match "
                             "what is built." if docs else ""), change=c["id"])
        # P22 (D246): a rejection the validator's last call also made is a repeated failure. Amended in D431: the same
        # code-set key (the rule and code-made ids, _reject), whatever any workflow is called; the words are for display
        # P52 (D468): and the same line of work (what it covers, fixes or writes), never its name; work already left unbuilt is no repeat
        now = [(x["workflow"], x["reason"], json.dumps([x.get("key"), self._row_line(self.repeat_rows.get(x["workflow"]) or {})]))
               for x in self.rejections[n0:] if (x.get("key") or [None])[0] != "parked"]
        self.repeat_rejected = [x for x in now if x[2] in {k for *_, k in getattr(self, "last_rejected", None) or []}]
        self.last_rejected = now
        twice = self.__dict__.pop("gate_twice", [])      # P64 (D482): the judge's second identical rejection, in a row or not
        twice = list({n: (n, r, k) for n, r, k in reversed(twice)}.values())[::-1]      # P64 amended (D483): one per workflow, the first said
        self.repeat_apart = self.__dict__.pop("gate_apart", set())      # P64 amended (D483): not in a row, so not said so
        self.register_no = getattr(self, "register_no", 0) + 1
        self.repeat_rejected = [x for x in self.repeat_rejected if x[0] not in {n for n, *_ in twice}] + twice
        return registered, refused, defaults

    def _cover_conflict(self, n, pos, batch, w, skip=()):
        """P22 (D246): the refusal when item n (at position pos), which w's real run checks, is covered by another workflow:
        it names that workflow and says the conflict is there. One still waiting (registered or held) can be superseded
        (_supersede) or replaced; one running can't, so the item can't be met in this run, and the same rejection
        twice in a row stops the cycle for the Requester (_repeat_stop). Another proposal of this batch (not one in skip)
        is named too. None when w covers the item itself or nothing else does. Amended in P54 (D470): a done workflow's
        coverage is no conflict."""
        if pos in self._covers(w):
            return None
        head = f"done-when item {n} is checked by this real run, but {{}} covers it, so the conflict is in {{}}: "
        old = next((x for x in self.workflows if x["status"] in ("registered", "held", "running")
                    and pos in self._wf_items(x)), None)
        if old and old["status"] in ("registered", "held"):
            who = f"{old['id']} {old['name']}"
            return (head.format(who, who) + f"it is {old['status']} and not built, so supersede it (name {old['id']} in "
                    f"\"replaces\") or replace it with a workflow that doesn't cover item {n}; this workflow keeps it in "
                    "real_run checks")
        if old:
            who = f"{old['id']} {old['name']}"
            return (head.format(who, who) + f"it is {old['status']} and can't be superseded or replaced, so item {n} can't "
                    "be met by this real run in this run")
        who = next((repr(x.get("name") or "?") for x in batch if x is not w and id(x) not in skip and pos in self._covers(x)), None)
        return who and (head.format(who, who) + f"a real run's receipt decides the item, so {who} takes it out of its covers; "
                                                "this workflow keeps it in real_run checks")

    def _real_run_finding(self, w, checks, planned):
        """P54 (D470): (the finding, None) when w's real run has no item of its own to check (checks is empty, or names only
        items with a check of their own that done workflows cover) and w fixes exactly one open finding of the latest audit
        that has no done-when item; (None, why) when it fixes more than one; else (None, None). Fields only, no words."""
        at, crit = self._item_at(), (self.goal or {}).get("done_when") or []
        built = {i for x in self.workflows if x.get("status") == "done" for i in self._wf_items(x)}
        if not isinstance(checks, list) or not all(
                (p := at.get(as_int(n))) in built and p not in planned and self._own_check(crit[p - 1]) for n in checks):
            return None, None
        fixes, have = {str(f) for f in w.get("fixes") or []}, set((self.goal or {}).get("charter_items") or crit)
        found = [x for x in (self.audits[-1].get("extra_issues") or [] if self.audits else [])
                 if x.get("id") in fixes and x.get("verdict") not in ("PASS", "PASS_WITH_WARNING")
                 and str(x.get("criterion") or "").strip() and str(x["criterion"]).strip() not in have]
        if len(found) > 1:
            return None, (f"real_run checks no item of its own, and fixes names {len(found)} findings with no done-when item "
                          f"({', '.join(x['id'] for x in found)}): name the one this real run decides")
        return (found[0] if found else None), None

    def _item_from_finding(self, f, wf):
        """P54 (D470): the finding's criterion becomes a done-when item that only wf's real run decides; saved and said in one
        line. Its number."""
        g, t = self.goal, str(f["criterion"]).strip()
        g["done_when"] = list(g.get("done_when") or []) + [t]
        n = self._no(t)
        if "item_checks" in g:      # a charter without item_checks has none to add to
            g["item_checks"][t] = {"type": "real-run", "target": None}
        self.finding_items.add(t)
        self.save("goal.json", g)
        own = [i for i in wf["real_run"]["checks"] if i != n]
        self._event("validator", "item_added", f"item {n} from {f['id']}: {t}", workflow=wf["id"])
        self.post("system", f"Done-when item {n} was added from Audit's finding {f['id']}: {t.rstrip('.')}. The real run of {wf['name']} "
                  "decides it, and nothing else." + (f" Item(s) {', '.join(map(str, own))} keep their own check, so this real run does "
                                                     "not decide them." if own else ""))
        return n

    def _repeat_stop(self, resume=None):
        """P22 (D246): the validator rejected a workflow for the same reason as at its last call, so another cycle would
        likely repeat it: the cycle stops and Identity asks the Requester (a safety limit). True when it stopped."""
        rep, self.repeat_rejected = getattr(self, "repeat_rejected", None) or [], []
        # P52 (D468): asked once about this line of work; it is left unbuilt, never asked about again (a question about money is D246's)
        asked = [x for x in rep if self._was_asked(x[2], self.repeat_rows.get(x[0]) or {}) and json.loads(x[2])[0][0] not in NOT_EDITABLE]
        for n, *_ in asked:
            self._park_row(n, self.repeat_rows.get(n) or {})
        rep = [x for x in rep if x not in asked]
        if not rep:
            return False
        self.last_rejected = []
        self.rejects_asked |= {k for *_, k in rep}
        said = "; ".join(f"{n} ({r})" for n, r, *_ in rep)
        self._event("validator", "repeat", said)
        apart = any(x[2] in getattr(self, "repeat_apart", set()) for x in rep)      # P64 amended (D483): the judge's repeat may come back later
        self._handoff("identity", kind="limit", repeat=True, reason=f"The same failure came back twice{'' if apart else ' in a row'}: the validator rejected "
                                                       f"{said} again, so another cycle would likely repeat it.",
                      **({"resume": resume} if resume else {}))
        return True

    # ---- P52 (D468): a repeated hold or rejection changes something: an exact field edit, one agent's decision, or one question
    def _work_state(self):
        """What a rejection was judged against: the Requester's decisions so far and every workflow's status."""
        return [len(self.decisions), [[x["id"], x["status"]] for x in self.workflows]]

    def _sig_finding(self, sig):
        """P54 (D470): whether the latest audit has the one finding that becomes this proposal's item (_real_run_finding)."""
        w = json.loads(sig)
        rr = w.get("real_run")
        return isinstance(rr, dict) and self._real_run_finding(w, rr.get("checks") or [], ())[0] is not None

    def _first_of(self, wid):
        """The first workflow of the line of replacements wid ends (superseded_by), so a replacement is the same line of work."""
        seen = set()
        while wid not in seen:
            seen.add(wid)
            wid = next((x["id"] for x in self.workflows if x.get("superseded_by") == wid and x["id"] not in seen), wid)
        return wid

    def _note_edits(self, who, name, done, why):
        """One visible line and one event per decided edit set: which field of which workflow, and why."""
        fields = and_list(dict.fromkeys(x["field"] for x in done))
        self._event(who, "field_edit", f"{name}: {fields}", edits=done, why=why)
        self.post("system", f"{NAMES[who]} settled a repeated problem in {name} by editing {fields}" + (f": {why}" if why else "."))

    def _decide_edit(self, name, row, fields, problem, proposed=(), asked=None):
        """One agent, Identity, decides a repeated problem: (edits, why, question). `proposed` are the edits of the agent that found
        it (Identity takes them as they are with use_proposed, so no agent edits alone); `asked` is the question the Requester
        answered, with its answer. The question is there only when the charter leaves the choice to the Requester; its recommended
        option is first and says so, and it says what it is about. The problem in plain words is kept for the Requester (plain)."""
        ans = asked and f"YOU ASKED THE REQUESTER: {json.dumps(asked, ensure_ascii=False)}\nMake the edits their answer needs."
        r = self.call("identity", '{"say": str, "use_proposed": bool (take the PROPOSED EDITS as they are), "edits": [{"field": str (a path '
                      'into THE WORKFLOW, like "completion_check" or "atoms.0.constraints.1"), "value": the whole new value of that field, of '
                      'the same type}], "why": str (why this value and not the other, one sentence), "plain": str (the problem for the '
                      'Requester, one sentence in plain words: no field name, workflow id or file path)'
                      + ("" if ans else ', "user_question": {"question": str, "options": [str] (2-4), "recommended": int (the option you '
                         'recommend), ' + ABOUT_FMT + '}|null') + "}",
                      f"THE SAME PROBLEM CAME BACK TWICE in {name}, so it is not sent back again: you decide it.\nTHE PROBLEM: {problem}\n"
                      + (f"PROPOSED EDITS: {json.dumps(list(proposed), ensure_ascii=False)}\n" if proposed else "")
                      + f"THE WORKFLOW: {json.dumps({k: row[k] for k in fields if row.get(k) is not None}, ensure_ascii=False, default=str)}\n"
                      + (ans or "When two fields disagree, choose the value that stands from the charter and the Requester's answers, and "
                         "edit every field that says otherwise. Never remove or loosen a check to make a problem go away, and never change "
                         "what it costs. Ask the Requester (user_question, with edits []) only for a choice that is theirs: purpose, risk, "
                         "access, someone's data or an outside commitment.")
                      + f" You may edit only: {', '.join(fields)}.",
                      lambda: json.dumps({"say": "", "edits": [], "why": "", "plain": "", "user_question": None}))
        raw, q = r.get("user_question"), None
        if str(r.get("plain") or "").strip():
            self.plain[name] = str(r["plain"]).strip()
        if not ans and isinstance(raw, dict) and (qs := clean_questions([raw])) and len(qs[0]["options"]) >= 2:
            opts, k = qs[0]["options"][:4], as_int(raw.get("recommended"))
            k = k if 1 <= k <= len(opts) else 1
            q = {"question": qs[0]["question"], "options": [f"{opts[k - 1]} (recommended)"] + opts[:k - 1] + opts[k:],
                 "about": raw.get("about") if raw.get("about") in ABOUT else "risk"}      # unsaid: it waits for the Requester
        return list(proposed) if r.get("use_proposed") is True and proposed else r.get("edits"), str(r.get("why") or "").strip(), q

    def _edit_held(self, w, edits):
        """Make the edits of a held workflow; none of them when its work atoms would fail a check they passed before. The atoms are
        kept as the validator's own fixes leave them, as at registration."""
        new, done = edit_fields(w, edits, HOLD_FIELDS)
        if any(field_parts(x["field"])[0] == "atoms" for x in done):
            worse = set(self._atom_problems(new)) - set(self._atom_problems(copy.deepcopy(w)))
            if worse:
                self._event("validator", "refused", f"{w['id']}: edit refused ({'; '.join(sorted(worse))})")
                return []
        w.update(new)
        return done

    def _edit_rejected(self, name, row, edits, why):
        """Make the edits of a rejected proposal, or None. The edited row is what _carry and the validator read from now on."""
        new, done = edit_fields(row, edits, REJECT_FIELDS, add=True, types={*self.out["check_types"], *DOC_CHECK_TYPES, "file-exists"})
        if not done:
            return None
        self._note_edits("identity", name, done, why)
        self.proposed_atoms[name] = normalise_checks(new.get("atoms"))
        for k in (new.get("id"), name):
            if k:
                self.proposed_fields[str(k)] = copy.deepcopy(new)
        self.prop_sig[name] = work_sig(new)
        return new

    def _ask_settle(self, say, q, handoff):
        """The one question a repeated problem may cost the Requester; the answer comes back to Identity (_identity_settle)."""
        self.step = 4
        if handoff.get("key"):
            self.rejects_asked.add(handoff["key"])
        self._ask_user(say, [q], "question", to="identity", handoff=handoff)

    def _fix_rejected(self, counter=False):
        """The validator's repeated rejections (repeat_rejected): (rows Identity edited, to be checked again now; the arguments of
        _ask_settle when the choice is the Requester's). A rejection about money or scope, or one already asked about, is left."""
        fixed, ask = [], None
        for name, reason, k in getattr(self, "repeat_rejected", None) or []:
            row, rule = self.repeat_rows.get(name), json.loads(k)[0][0]
            if row is None or rule in NOT_EDITABLE or self._was_asked(k, row) or any(x.get("name") == name for x in fixed):
                continue
            if rule == "judge":      # P64 (D482): the judge's repeat is asked, never edited in place (_repeat_stop)
                continue
            edits, why, q = self._decide_edit(name, row, REJECT_FIELDS, f"the validator rejected it: {reason}")
            if new := self._edit_rejected(name, row, edits, why):
                fixed.append(new)
            elif not ask:
                ask = self._row_ask(name, row, k, reason, q, counter=counter)
        return fixed, ask

    def _row_line(self, w):
        """The line of work a proposal is: what it covers, else fixes (numbers), never its name; one that does neither is known by what
        it writes and its name (nearly every page workflow writes the same file)."""
        return next(([k, sorted(map(str, w[k]))] for k in ("covers", "fixes") if isinstance(w.get(k), list) and w[k]),
                    ["outputs", w.get("outputs"), w.get("name")])

    def _row_ask(self, name, row, k, reason, q, **kw):
        """_ask_settle's arguments for a rejected proposal, or None without a question. A real run's folder that nobody named is
        always the Requester's choice, and code words it: the yes names the folder in full, so that answer is the permission."""
        if json.loads(k)[0][0] == "real_run" and self.unnamed.get(name):
            at = and_list(home_tilde(f) for f in self.unnamed[name])
            kw["paths"] = list(self.unnamed[name])
            denied = self._denied(row["real_run"])
            self.denied_open = self.denied_open and not denied
            no = and_list(dict.fromkeys(home_tilde(p) for _, f, p in denied if p != f))
            q = {"question": f"The one real run of {self._called(name)} would use {at}, which you have not allowed"
                 + (f" (you did not allow {no})" if no else "") + ". May it? (Pick an option: a typed answer does not allow it.)", "about": "access", "options": ["No, it must run without it (recommended)", f"Yes, it may use {at}"]}
        return q and ("One choice is yours before this part can go on.", q, {"kind": "settle", "name": name, "row": row, "key": k,
                                                                            "problem": reason, **kw})

    def _was_asked(self, k, row):
        """Whether the Requester was asked about this rejection already. One about a folder they did not allow (whatever the proposal
        now is) counts as asked until they speak again: then it may be asked once more (_reopen, _row_ask)."""
        return k in self.rejects_asked or json.loads(k)[0][0] == "real_run" and not self.denied_open and \
            isinstance(row.get("real_run"), dict) and bool(self._denied(row["real_run"]))

    def _denied(self, rr):
        """What a real run would use that the Requester did not allow when asked (_row_ask): that folder, one inside it or one that
        holds it, by file identity (a case variant is the same folder). Their words may name it ("never read it"), and naming allows
        a folder everywhere else (D448). A secret file inside it is theirs to name, but not in the answer that refused. Kept on the
        decisions, so a follow-up run reads it; the latest answer stands: picking the option that allows a folder allows it and what is
        in it. [(field, path, the folder not allowed)]"""
        at = lambda f: os.path.expanduser(f)
        refusals = {squash(d.get("answer")) for d in self.decisions if d.get("denied")}
        mine = [self.request] + [d["picked"] for d in self.decisions if d.get("picked")] + [m["text"] for m in self.chat if m["who"] == "user"]
        said = [t for t in map(squash, mine) if t not in refusals]      # never the charter: it may copy the refusal
        files = rr.get("secret_files") if isinstance(rr.get("secret_files"), dict) else {}
        used = [("folder", rr.get("folder"))] + [("reads", x) for x in (rr.get("reads") if isinstance(rr.get("reads"), list) else [])] \
            + [("secret_files", f) for f in files.values()
               if isinstance(f, str) and not any(named_whole(g, said) for g in {at(f), home_tilde(at(f))})]
        out = []
        for what, f in used:
            if not isinstance(f, str) or "\0" in f:
                continue
            no = None
            for d in self.decisions:
                no = next((p for p in d.get("denied") or [] if same_or_inside(at(f), at(p)) or same_or_inside(at(p), at(f))), no)
                if any(same_or_inside(at(f), at(p)) for p in d.get("allowed") or []):
                    no = None
            if no is not None:
                out.append((what, f, no))
        return out

    def _drop_identical(self, wfs):
        """Work already held or refused, proposed again unchanged: (what goes on, the names left out, _ask_settle's arguments).
        Held: the waiting workflow stays as it is, and Coordination's next hold of it is a repeat (that it names the held workflow
        in replaces changes nothing). Refused, with nothing changed since, the rest of the proposal included when the rule that
        refused it reads the rest (BATCH_RULES): Identity's edit goes on in its place, or it is left out. An audit is no change by
        itself: only one that has the finding a real run refused for its checks lacked (P54, D470) sends it to the validator again."""
        keep, same, ask = [], [], None
        batch = self.prop_batch = sorted(work_sig(w) for w in wfs)
        state = self._work_state()
        for w in wfs:
            name, sig = w.get("name") or "?", work_sig(w)
            alone = work_sig({**w, "replaces": None})
            reps = {str(x) for x in (w.get("replaces") if isinstance(w.get("replaces"), list) else [w.get("replaces")]) if x}
            held = next((x for x in self.workflows if x["status"] == "held" and reps <= {x["id"]} and self.wf_sig.get(x["id"]) == alone), None)
            self.prop_sig[name] = sig
            ref = self.refused_sig.get(sig)
            right = ref and ref["key"][0] == "real_run_checks" and not ref["finding"] and self._sig_finding(sig)      # P54 (D470)
            if not held and (right or not (ref and ref["state"] == state and (ref["key"][0] not in BATCH_RULES or ref["batch"] == batch))):
                keep.append(w)
                continue
            new = None
            if not held and not self._was_asked(k := json.dumps([ref["key"], self._row_line(w)]), w):
                edits, why, q = self._decide_edit(name, w, REJECT_FIELDS, f"the validator rejected it: {ref['reason']}")
                new = self._edit_rejected(name, w, edits, why)
                if not new and not ask:      # raw: Priority has not seen it, so after the answer it goes to Priority
                    ask = self._row_ask(name, w, k, ref["reason"], q, raw=True)
            elif not held:      # asked about already, and sent again as it was
                self._park_row(name, w)
            if new:
                keep.append(new)
                continue
            same.append(name)
            self._event("adaptation", "repeat", f"{name}: the same work again")
            self.post("system", f"{name} is the same work as {held['id'] + ', which is on HOLD' if held else 'what the validator refused'}, "
                                "with nothing changed, so it is not resubmitted.")
        return keep, same, ask

    def _hold_problems(self, held, waits):
        """Coordination names each hold that is not waiting for other work, as fields: what is wrong, what it disagrees with, and
        the exact edit that would settle it. Asked only when everything is held, so no scheduling prompt changes."""
        ids = [i for i in held if not waits[i]]
        if not ids:
            return []
        r = self.call("coordination", '{"problems": [{"id": str (the held workflow), "field": str (the path of the field that is wrong, '
                      'like "completion_check"), "check": str (the path of the field it disagrees with), "edits": [{"field": str (a path), '
                      '"value": the whole new value of that field, of the same type}], "why": str}]}',
                      f"YOU HOLD {and_list(ids)}, and nothing they depend on is missing: {json.dumps({i: held[i] for i in ids}, ensure_ascii=False)}\n"
                      "Say each problem as fields of that workflow (STATE.workflows), one entry per field that is wrong, and propose the "
                      f"exact edit that settles it. Editable: {', '.join(HOLD_FIELDS[:2])}, envelope.stop_loss, atoms.N.(goal, constraints, "
                      "how, expected_output, verification).", lambda: json.dumps({"problems": []}))
        return [x for x in r.get("problems") or [] if isinstance(x, dict) and x.get("id") in ids
                and has_field(self._wf(x["id"]), x.get("field"))]      # a path that names no field of it says nothing

    def _settle_holds(self, held, waits, problems):
        """The same line of work held again for the same field and the same check (or unchanged, or more than HOLD_MAX times): it
        does not go back to Adaptation. Identity decides, with the edit Coordination proposes. When Identity edits nothing (or has
        edited the line HOLD_EDITS times already), the Requester is asked, once for a line of work; held again after that, it is left
        unbuilt (_park) and the rest goes on. A hold is never lifted here. True when something changed."""
        changed, parked, ask = [], False, None
        for i in [x for x in held if not waits[x]]:
            w, mine = self._wf(i), [x for x in problems if x["id"] == i]
            log = self.hold_log.setdefault(self._first_of(i), {"pairs": set(), "n": 0, "now": None, "decided": set(), "edits": 0, "q": None,
                                                               "asked": False, "why": None, "answer": None})
            pairs = {(field_key(x.get("field")), field_key(x.get("check"))) if field_key(x.get("check")) else (str(field_parts(x["field"])), "")
                     for x in mine}
            now = json.dumps([w.get(k) for k in HOLD_FIELDS], sort_keys=True, default=str)
            log["n"] += 1
            again = bool(pairs & log["pairs"]) or log["now"] == now or log["n"] > HOLD_MAX
            log.update(pairs=pairs, now=now, why=held[i])
            if not again:
                continue
            self._event("coordination", "repeat", f"{i}: held again ({and_list(sorted({f for f, _ in pairs})) or 'no field named'})")
            if log["asked"]:
                self._park(w, self._plain(i, HELD_PLAIN))
                parked = True
                continue
            if log["edits"] < HOLD_EDITS and not (pairs or {("", "")}) <= log["decided"]:
                log["decided"] |= pairs or {("", "")}
                edits, why, log["q"] = self._decide_edit(i, w, HOLD_FIELDS, held[i], [e for x in mine for e in (
                    x.get("edits") if isinstance(x.get("edits"), list) else [])])
                if done := self._edit_held(w, edits):
                    self._note_edits("identity", i, done, why)
                    log.update(edits=log["edits"] + 1, why=None)
                    changed.append(i)
                    continue
                self._event("identity", "undecided", f"{i}: {why or 'no edit'}")
            if ask:      # one question at a time: it stays held, and is asked about after this answer
                continue
            log["asked"] = True
            own = log["q"] is None      # code's own question: its first option leaves the work unbuilt
            q = log["q"] or {"question": f"{self._called(w['name'])} cannot be built: {self._plain(i, HELD_PLAIN)}. Pick the option, or type what "
                             "is right and the team goes on with that.", "about": "scope",
                             "options": ["Leave this part unbuilt and finish the rest (recommended)"]}
            ask = ("One choice is yours before this part can be built.", q, {"kind": "settle", "wid": i, "problem": held[i],
                                                                           **({"park": 0} if own else {})})
        if not changed and not parked and not ask:
            return False
        for i in changed:
            self._wf(i)["status"] = "registered"
        self.save("workflows.json", self.workflows)
        if ask:
            self._ask_settle(*ask)
        else:
            self._handoff("coordination", kind="schedule")
        return True

    def _identity_settle(self, h):
        """The Requester answered a repeated problem's one question: Identity makes the edits the answer needs, and the work goes on:
        a held workflow to Coordination, a rejected one back to the validator, or to Priority when Priority has not seen it. The
        option of code's own question that leaves it unbuilt does that."""
        self.step = 4
        q, answer = (h.get("asked") or [{}])[0], h.get("answer")
        bare = lambda t: str(t or "").strip().lower()      # an option is picked by its number alone or its full text; other words are words
        i = option_picked(q, answer) if q.get("options") and ONLY_PICK.fullmatch(str(answer or "")) else \
            next((n for n, o in enumerate(q.get("options") or []) if bare(o) == bare(answer)), None)
        said = {"question": q.get("question"), "options": q.get("options"), "answer": q["options"][i] if i is not None else answer}
        if w := self._wf(h.get("wid")):
            if log := self.hold_log.get(self._first_of(w["id"])):
                log["answer"] = said["answer"]
            if i is not None and i == h.get("park"):
                self._park(w, self._plain(w["id"], HELD_PLAIN))
            else:
                edits, why, _ = self._decide_edit(w["id"], w, HOLD_FIELDS, h.get("problem"), asked=said)
                if done := self._edit_held(w, edits):
                    self._note_edits("identity", w["id"], done, why)
                if w["status"] == "held":      # Coordination looks again; held again for this, it is left unbuilt
                    w["status"] = "registered"
            self.save("workflows.json", self.workflows)
        if not h.get("row"):
            return self._handoff("coordination", kind="schedule")
        name = h.get("name") or "?"
        if h.get("paths") and self.decisions:      # only the option that allows a folder allows it: any other answer, whatever it names, does not
            self.decisions[-1]["allowed" if i == 1 else "denied"] = h["paths"]
            if i is None and not h.get("reasked"):      # typed: asked once more for a pick; typed again, it is a no
                return self._ask_settle("I can only take one of the options here.", {**q, "about": "access"},
                                        {**{x: v for x, v in h.items() if x not in ("answer", "asked")}, "reasked": True})
        edits, why, _ = self._decide_edit(name, h["row"], REJECT_FIELDS, f"the validator rejected it: {h.get('problem')}", asked=said)
        row = self._edit_rejected(name, h["row"], edits, why) or h["row"]      # unchanged: the answer itself may settle it
        if h.get("raw"):
            self.a_pos, self.bargain = [row], {"start": time.time(), "calls": self.calls}
            return self._handoff("priority", kind="proposal", table=[row])
        return self._agree([row], counter=bool(h.get("counter")))

    # ---- P52 (D468): work nothing settled is left unbuilt, said in plain words, and never unreported at the end
    # The record is the workflow's own row ("failed", failure ["parked", why]), so a follow-up run reads it too.
    def _plain(self, name, fallback):
        """The problem in plain words: Identity's own sentence, else code's; never an agent's reason, and never a home path."""
        text = requester_words(self.plain.get(name) or "", self._fact_source()).strip().rstrip(".")
        text = fallback if not text or AGENT_MARK.search(text) else text      # an internal id is no plain word
        return text.replace(os.path.expanduser("~"), "~")

    @staticmethod
    def _called(name):
        return str(name or "this part").replace("_", " ")

    @staticmethod
    def _is_parked(w):
        return w.get("status") == "failed" and (w.get("failure") or [None])[0] == "parked"

    def _park(self, w, why):
        """Leave a waiting workflow unbuilt, and with it what waits for it (waits_for); everything else goes on. The Requester is
        told now, and every ending lists it (_parked_lines)."""
        if w.get("status") not in ("registered", "held"):
            return
        w["status"], w["failure"], w["last_check"], w["charged"] = "failed", ["parked", why], why[:2000], False
        self._recalc_spent()
        self._event("system", "parked", f"{w['id']}: {why}")
        self.post("identity", f"@Requester {self._called(w['name'])} is not built: {why}. The rest goes on without it.", to_user=True, next="user")
        keys = lambda x: {str(x[k]) for k in ("id", "name", "proposal_id") if x.get(k)}
        mine = keys(w).difference(*[keys(x) for x in self.workflows if x["status"] in ("registered", "held", "running")])      # nobody else's name
        for x in self.workflows:
            if x["status"] in ("registered", "held") and mine & set(self._schedule_rows([x])[0]["waits_for"]):
                self._park(x, f"it needs {self._called(w['name'])}, which is not built")

    def _park_row(self, name, w):
        """Leave a rejected proposal unbuilt: it gets a row of its own, never charged, so it is on the record (one row for a line of
        work). What the proposal said may be what was wrong with it, so the row's work is code's own words; the proposal is in the chat."""
        why = self._folder_plain(w.get("real_run")) or self._plain(name, REFUSED_PLAIN)
        old = next((x for x in self.workflows if self._is_parked(x) and self.refused_rows.get(x["id"], [None])[0] == self._row_line(w)), None)
        if old:      # the Requester is told again only when the reason is another one
            self.refused_rows[old["id"]][1] = self._same_work(w)
            if old["failure"][1] != why:
                old["status"] = "registered"
                self._park(old, why)
                self.save("workflows.json", self.workflows)
            return
        at, crit, rr = self._item_at(), (self.goal or {}).get("done_when") or [], w.get("real_run")
        nums = list(w.get("covers") or []) + list(rr["checks"] if isinstance(rr, dict) and isinstance(rr.get("checks"), list) else [])
        mine = list(dict.fromkeys(at[as_int(n)] for n in nums if as_int(n) in at))
        wid, words = self._next_wf_id(name), f"{self._called(name)[:200]}: proposed, not built"
        row = {"id": wid, "proposal_id": str(w["id"])[:40] if w.get("id") else None, "name": str(name)[:120],
               "covers": [self._no_at(i) for i in mine], "fixes": [], "covers_text": [crit[i - 1] for i in mine], "purpose": words, "cost": granted(w),
               "estimate": 0, "envelope": {"money_limit": granted(w), **ENVELOPE_DEFAULTS}, "charged": False, "calls_used": 0, "retries_used": 0,
               "outputs": ["not built"], "completion_check": words, "dependencies": [], "status": "registered", "cycle": self.cycle,
               "kind": "build", "section": wid, "revises": None,
               "atoms": [{"id": f"{wid}.a1", "goal": words, "context": ["the proposal"], "constraints": ["not built"],
                          "how": {"kind": "AI", "agent": "Builder", "steps": words},
                          "expected_output": [{"text": words, "kind": "file", "target": "not built"}],
                          "verification": [{"text": words, "type": "file-exists", "target": "not built", "expect": True}]}]}
        self.refused_rows[wid] = [self._row_line(w), self._same_work(w)]
        add_workflow_agent(wid)
        row["agent"] = NAMES[wid]
        self.workflows.append(row)
        self._park(row, why)
        self.save("workflows.json", self.workflows)

    def _folder_plain(self, rr):
        """Why a real run that needs a folder the Requester did not allow is not built, and how to allow it, in code's words ("" else)."""
        no = self._denied(rr) if isinstance(rr, dict) else []
        needs, refused = (and_list(dict.fromkeys(home_tilde(os.path.expanduser(x[n])) for x in no)) for n in (1, 2))
        return f"its one real run needs {needs}, and you did not allow {refused}: to allow it, send a message saying so and pick Yes on the " \
            "folder question" if no else ""

    @staticmethod
    def _same_work(w):
        """work_sig of a proposal as the validator sees it (its atoms' items covered, its real run's folders written out)."""
        atoms = copy.deepcopy(w["atoms"]) if isinstance(w.get("atoms"), list) else None
        return work_sig({**w, "replaces": None, "atoms": normalise_checks(atoms), "real_run": home_expanded(w.get("real_run"))})

    def _left_items(self, w):
        """The done-when items (texts) a workflow left unbuilt was for: what it covers and what its real run checks."""
        at, crit = self._item_at(), (self.goal or {}).get("done_when") or []
        nums = (w.get("real_run") or {}).get("checks") or []
        return list(dict.fromkeys(list(w.get("covers_text") or []) + [crit[at[as_int(n)] - 1] for n in nums if as_int(n) in at]))

    def _left_open(self, w):
        """Whether the Requester still wants it: not when every item it was for has been left out since."""
        items = self._left_items(w)
        return w not in self.workflows or not items or bool(set(items) & set((self.goal or {}).get("done_when") or []))

    def _parked_lines(self):
        """One line per part of this run that is not built because nothing settled its problem: left unbuilt (until the workflow that
        ends its line of work is done), or still on hold, or waiting for such a part. Every ending lists them."""
        by, out = {w["id"]: w for w in self._all_wfs()}, []
        waits = {r["id"]: r["waits_for"] for r in self._schedule_rows([w for w in self._all_wfs() if w["status"] == "registered"])}
        for w in self._all_wfs():
            end = w
            for _ in by:      # at most one step per workflow, whatever a record says
                end = by.get(end.get("superseded_by"), end) if end["status"] == "superseded" else end
            named = end is not w and (end["status"] == "held" or waits.get(end["id"]) or self._is_parked(end))      # its own line says it
            if (w.get("failure") or [None])[0] == "parked" and end["status"] != "done" and not named and self._left_open(w):
                out.append(f"{self._called(w['name'])} is not built: {w['failure'][1]}")
            if (w["status"] == "held" or waits.get(w["id"])) and self._left_open(w):
                out.append(f"{self._called(w['name'])} is not built: " + ("it was on hold and the team did not settle why" if w["status"] == "held"
                                                                          else "it waits for a part that is not built"))
        return list(dict.fromkeys(out))

    def _parked_items(self):
        """{done-when item text: why} of this stage's work left unbuilt, for items no workflow of this run covers or will build."""
        live = {t for x in self.workflows if x["status"] in ("registered", "held", "running", "done") for t in self._left_items(x)}
        return {t: w["failure"][1] for w in self.workflows if self._is_parked(w) for t in self._left_items(w) if t not in live}

    def _parked_by(self, w):
        """The part left unbuilt that proposal w needs, or redoes, unless the Requester has taken it up again (_reopen). A held part is
        redone by a proposal that names it or covers nothing beyond its items (those no done workflow covers); a rejected one only by
        the same work again, since a corrected proposal is the validator's to judge."""
        rep = w.get("replaces") if isinstance(w.get("replaces"), list) else [w.get("replaces")]
        named = {str(x).upper() for x in rep + [w.get("revises")] if x}
        crit, deps = (self.goal or {}).get("done_when") or [], {str(d) for d in w.get("dependencies") or []}
        items = {crit[i - 1] for i in self._covers(w)}
        keys = lambda x: {str(x[k]) for k in ("id", "name", "proposal_id") if x.get(k)}
        deps -= set().union(*[keys(x) for x in self._all_wfs() if x["status"] in ("registered", "held", "running", "done")])
        built = {t for x in self.workflows if x["status"] == "done" for t in x.get("covers_text") or []}
        redoes = lambda x: self._same_work(w) == self.refused_rows[x["id"]][1] if x["id"] in self.refused_rows else \
            x["id"] in named or items and items <= set(self._left_items(x)) and not items <= built
        return next((x for x in self.workflows if self._is_parked(x) and x["id"] not in self.reopened and (redoes(x) or deps & keys(x))), None)

    def _reopen(self):
        """The Requester spoke about the work itself (a message of their own, or "keep going"): what was left unbuilt may be proposed."""
        self.reopened |= {w["id"] for w in self.workflows if self._is_parked(w)}
        self.rejects_asked = {k for k in self.rejects_asked if json.loads(k)[0][0] != "real_run"}
        self.denied_open = True      # a folder may be asked about once more

    def _parked_note(self):
        """Adaptation's line while a part is left unbuilt and not taken up again ("" otherwise, so its prompt is unchanged)."""
        lines = [f"{w['id']} {w['name']}: {w['failure'][1]}" for w in self.workflows if self._is_parked(w) and w["id"] not in self.reopened]
        return "\nLEFT UNBUILT, waiting for the Requester (the validator refuses a workflow that redoes or needs one; propose only other " \
            "work): " + "; ".join(lines) if lines else ""

    def _supersede(self, wf, replaces=None):
'''),
    # ---- P23 (D247): ended_workable is true only for a clean "Done:" end (no accepted items, no real run still waiting)
    Edit("P23", "j2.py", r'''def ended_workable(run_dir):
    """A saved run ended workable: its last audit (audits.json, the board's re-checks left out) passes workable().
    False when there is no audit to read."""
    try:
        with open(os.path.join(run_dir or "", "audits.json"), encoding="utf-8") as f:
            a = [x for x in json.load(f) if isinstance(x, dict) and x.get("kind") != "recheck"]
    except (OSError, ValueError, TypeError):
        return False
    return bool(a) and workable(a[-1]) == []
''', r'''def ended_workable(run_dir):
    """A saved run ended workable: its last audit (audits.json, the board's re-checks left out) passes workable().
    False when there is no audit to read.
    P23 (D247): and only a clean end. summary.json's outcome starts "Done:" (never "Done with open items"), and the last
    audit passes with nothing taken as passing: no item the Requester accepted as it is and no item still waiting for a
    real run (workable() counts both). So a run that ended with open items is never saved as a run template, reused as a
    folder, or served by the content door."""
    try:
        with open(os.path.join(run_dir or "", "audits.json"), encoding="utf-8") as f:
            a = [x for x in json.load(f) if isinstance(x, dict) and x.get("kind") != "recheck"]
        with open(os.path.join(run_dir or "", "summary.json"), encoding="utf-8") as f:
            outcome = str((json.load(f) or {}).get("outcome") or "")
    except (OSError, ValueError, TypeError, AttributeError):
        return False
    return bool(a) and outcome.startswith("Done:") and workable({**a[-1], "accepted": [], "after_real_run": []}) == []
'''),
    # ---- P19 (sync 6, D179): the host's reviewer switch; only an explicit False turns the reviewer off
    Edit("P19", "j2.py", r'''        metrics = self._metrics()
        self.thinking = None
        metrics["ai_calls"] = self.calls + (1 if review else 0)      # counting the reviewer's call
        self.report_gen = getattr(self, "report_gen", 0) + 1
        self._save_report(metrics, {"verdict": "The reviewer is writing its notes; they appear here when done." if review
                                    else "Paused for the Requester; the reviewer runs when the run ends."})
''', r'''        off = review and self._hook("review_enabled") is False      # P19: the host's reviewer setting; only an explicit False switches it off
        review = review and not off
        metrics = self._metrics()
        self.thinking = None
        metrics["ai_calls"] = self.calls + (1 if review else 0)      # counting the reviewer's call
        self.report_gen = getattr(self, "report_gen", 0) + 1
        self._save_report(metrics, {"verdict": "The reviewer is writing its notes; they appear here when done." if review
                                    else "The reviewer is switched off in this team's settings." if off
                                    else "Paused for the Requester; the reviewer runs when the run ends."})
'''),
    # ---- P24 (D250): Priority's move is a workflow's id and its envelope; the validator charges the money limit, rejects a
    # COUNTER without one and a limit below the rate card, and tells Adaptation of any other field the move set (prompt-changing, D249)
    Edit('P24', "j2.py", r'''def granted(w):
    """Rate-card price when the rate card is on; otherwise the money Priority granted (envelope.money_limit),
    and Adaptation's estimate only if no limit was given."""
    c, _ = price(w)
''', r'''def granted(w):
    """The money Priority granted (envelope.money_limit); without a limit, the rate-card price when the rate card is on,
    else Adaptation's estimate. P24 (D250): the limit is what is charged, also with the rate card on, where the rate-card
    price is a floor the validator checks (_register), never a price put in the place of Priority's."""
    m = as_int((w.get("envelope") or {}).get("money_limit"))
    if m > 0:
        return m
    c, _ = price(w)
'''),
    Edit('P24', "j2.py", r'''    c, _ = price(w)
    if c is not None:
        return c
    m = as_int((w.get("envelope") or {}).get("money_limit"))
    return m if m > 0 else wf_cost(w)

''', r'''    c, _ = price(w)
    return c if c is not None else wf_cost(w)

'''),
    Edit('P24', "j2.py", r'''                               '"retry_limit": int, "stop_loss": str}}]')

''', r'''                               '"retry_limit": int, "stop_loss": str}}]')
    # P24 (D250): what Priority sends for each workflow it funds (both pricing turns): the proposal's id and the envelope
    PRICE_FMT = ('[{"id": str (the proposed workflow\'s id), "envelope": {"money_limit": int, "model_call_limit": int, '
                 '"time_limit_minutes": int, "retry_limit": int, "stop_loss": str}}]')

'''),
    Edit('P24', "j2.py", r'''
    PRIORITY_OWNS = ("cost", "estimate", "envelope")      # price, and the envelope: limits, approval, stop-loss

''', r'''
    PRIORITY_OWNS = ("envelope",)      # P24 (D250): Priority's move is a workflow's id and its envelope, nothing else
    NOT_SENT = ("id", "name", "cost", "estimate")      # how a move names a workflow, and what norm() adds to every one

'''),
    Edit('P24', "j2.py", r'''
    def _carry(self, wfs):
        """Priority's GRANT or COUNTER, or a ruling, echoes each workflow; only its price and envelope are Priority's.
        Code registers Adaptation's proposal (found by id, then name) with just PRIORITY_OWNS taken from the echo, so
        the grant can't drop or change a planning field (runs/j2-20261111-124718 dropped "sections";
        runs/release/j2-20261114-130736 dropped "real_run" and set covers [1]). One Adaptation never proposed is
        left as it is."""
        out = []
        for w in wfs:
''', r'''
    def _carry(self, wfs, who="The ruling", shown=None):
        """P24 (D250): a pricing move (Priority's GRANT or COUNTER, or a ruling) is each workflow's id and its envelope;
        the rest of the workflow is Adaptation's proposal (found by id, then name), so it is registered as Adaptation's
        proposal plus the move's envelope (runs/j2-20261111-124718 lost "sections" to an echo; runs/release/
        j2-20261114-130736 lost "real_run"). A field the move sends with another value than Adaptation proposed is
        neither taken nor dropped in silence: Adaptation gets a visible note naming the field and the move's value
        (runs/j2-20261118-090053-4a9c: a COUNTER added F-10 to "fixes" and was logged only as an autofix). A field the
        move leaves out is not part of it. One Adaptation never proposed is left as it is. `shown`: the table Priority
        priced (a ruling's workflows), looked up before the proposals."""
        out, said = [], []
        by = {**self.proposed_fields, **{str(k): x for x in shown or [] for k in (x.get("name"), x.get("id")) if k}}
        # the proposal's atoms carry the item numbers code tagged in place (cover_expected); an echo is compared the same way
        same = lambda k, a, b: a == b or k == "atoms" and isinstance(a, list) and \
            [cover_expected(copy.deepcopy(x)) if isinstance(x, dict) else x for x in a] == b
        for w in wfs:
'''),
    Edit('P24', "j2.py", r'''        for w in wfs:
            src = (self.proposed_fields.get(str(w.get("id"))) or self.proposed_fields.get(str(w.get("name"))) or {}) \
                if isinstance(w, dict) else {}
            if src:
''', r'''        for w in wfs:
            src = (by.get(str(w.get("id"))) or by.get(str(w.get("name"))) or {}) if isinstance(w, dict) else {}
            if src:
'''),
    Edit('P24', "j2.py", r'''            if src:
                put = sorted(k for k in set(src) | set(w) if k not in self.PRIORITY_OWNS and w.get(k) != src.get(k))
                if put:
                    self._autofix(w.get("name") or "?", "carried", "Priority's or the ruling's version dropped or changed "
                                  + ", ".join(put) + "; kept as Adaptation proposed it")
                w = {**copy.deepcopy(src), **{k: w[k] for k in self.PRIORITY_OWNS if k in w}}
''', r'''            if src:
                said += [f"{k} of '{src.get('name') or '?'}' to {json.dumps(w[k], ensure_ascii=False)[:200]}"
                         for k in sorted(w) if k not in self.PRIORITY_OWNS + self.NOT_SENT and not same(k, w[k], src.get(k))]
                w = {**copy.deepcopy(src), **{k: w[k] for k in self.PRIORITY_OWNS if k in w}}
'''),
    Edit('P24', "j2.py", r'''            out.append(w)
        return out
''', r'''            out.append(w)
        if said:
            self.post("validator", f"@Adaptation {who} also set {'; '.join(said)}. Only the envelope is theirs to set, so "
                                   "the workflow stays as you proposed it; propose a revision to make that change.",
                      audience="adaptation")
        return out
'''),
    Edit('P24', "j2.py", r'''                       "@Priority Without any content beyond listings the page feels empty. I can't accept zero.")
                return json.dumps({"say": say, "act": "REVISE", "workflows": with_atoms(offer + [stories], self.out.get("mock_atom")),
                                   "next": "Priority"})
''', r'''                       "@Priority Without any content beyond listings the page feels empty. I can't accept zero.")
                # P24 (D250): the cut to the animations is Adaptation's to make (Priority sends only a money limit of 10)
                cut = [{**w, "parts": ["interactive_feature"]} if "anim" in str(w.get("name")).lower()
                       and as_int((w.get("envelope") or {}).get("money_limit")) == 10 else w for w in offer]
                return json.dumps({"say": say, "act": "REVISE", "workflows": with_atoms(cut + [stories], self.out.get("mock_atom")),
                                   "next": "Priority"})
'''),
    Edit('P24', "j2.py", r'''                                        "the validator.")
            return self._agree(offer)
        if act == "PARK":
''', r'''                                        "the validator.")
            return self._agree(offer, counter=dec == "counter")
        if act == "PARK":
'''),
    Edit('P24', "j2.py", r'''
        def env(w):
            return {**w, "envelope": {"money_limit": w["cost"], "model_call_limit": 2, "time_limit_minutes": 10,
                                      "retry_limit": 1, "stop_loss": "stop if the build fails twice"}}

''', r'''
        def env(w):      # P24 (D250): a move names the workflow and sets its envelope, nothing else
            return {**({"id": w["id"]} if w.get("id") else {}), "name": w.get("name"),
                    "envelope": {"money_limit": w["cost"], "model_call_limit": 2, "time_limit_minutes": 10,
                                 "retry_limit": 1, "stop_loss": "stop if the build fails twice"}}

'''),
    Edit('P24', "j2.py", r'''            if self.cycle == 1 and len(table) >= 4 and any("stories" in w["name"].lower() for w in table):
                offer = [env({**w, "parts": ["interactive_feature"], "cost": 10} if "anim" in w["name"].lower() else w)
                         for w in table if "stories" not in w["name"].lower()]
''', r'''            if self.cycle == 1 and len(table) >= 4 and any("stories" in w["name"].lower() for w in table):
                offer = [env({**w, "cost": 10} if "anim" in w["name"].lower() else w)
                         for w in table if "stories" not in w["name"].lower()]
'''),
    Edit('P24', "j2.py", r'''        fmt = ('{"say": str (address @Adaptation), "decision": "GRANT"|"COUNTER"|"REFUSE", '
               '"workflows": ' + self.GRANT_FMT + ' (what you fund, each with its envelope; for COUNTER, your '
               'smaller version), '
               + next_field(("adaptation", "identity"), f"Adaptation normally; Identity only once {MAX_ATTEMPTS} "
''', r'''        fmt = ('{"say": str (address @Adaptation), "decision": "GRANT"|"COUNTER"|"REFUSE", '
               '"workflows": ' + self.PRICE_FMT + ' (one entry per workflow you fund: its id and your envelope, nothing '
               'else, since the workflow itself stays as Adaptation proposed it; a COUNTER funds fewer workflows or '
               'sets a lower money_limit, and must state every money_limit), '
               + next_field(("adaptation", "identity"), f"Adaptation normally; Identity only once {MAX_ATTEMPTS} "
'''),
    Edit('P24', "j2.py", r'''                      f"Exchange {self.exchanges + 1} of {MAX_ATTEMPTS}; after that Identity rules on both final "
                      "positions." + (" Prices are fixed by the rate card: to spend less, remove parts or whole "
                                      "workflows, not the price." if RATES else "")
                      + (f" CHANGE {self.change['id']}: its planning-document revisions ({', '.join(self.change['docs'])})"
''', r'''                      f"Exchange {self.exchanges + 1} of {MAX_ATTEMPTS}; after that Identity rules on both final "
                      "positions." + (" The rate card is a floor: a money_limit below a workflow's rate-card price is "
                                      "rejected, so to spend less, fund fewer workflows." if RATES else "")
                      + (f" CHANGE {self.change['id']}: its planning-document revisions ({', '.join(self.change['docs'])})"
'''),
    Edit('P24', "j2.py", r'''            dec = str(p.get("decision") or "").lower()
            wfs = norm(p.get("workflows")) or (table if dec == "grant" else [])
            if dec != "grant":
''', r'''            dec = str(p.get("decision") or "").lower()
            wfs = self._carry(norm(p.get("workflows")), "Priority", table) or (table if dec == "grant" else [])
            if dec != "grant":
'''),
    Edit('P24', "j2.py", r'''            p = self.call("priority", fmt, task + "\nYOUR LAST REPLY GRANTED WITHOUT A PRICE: every workflow in "
                          "workflows needs its own cost (or estimated_resources.money) and envelope.money_limit. "
                          "Send the same decision again with those filled in.", mock)
        note = None
''', r'''            p = self.call("priority", fmt, task + "\nYOUR LAST REPLY GRANTED WITHOUT A PRICE: every workflow in "
                          "workflows needs its own envelope.money_limit. Send the same decision again with those "
                          "filled in.", mock)
        note = None
'''),
    Edit('P24', "j2.py", r'''                keep.pop()
            env = lambda w: {**w, "envelope": {"money_limit": w["cost"], "model_call_limit": 2, "retry_limit": 1}}
            return json.dumps({"say": f"@Adaptation Identity's ruling priced: {granted_total(keep)} of {remaining} left.",
''', r'''                keep.pop()
            env = lambda w: {**({"id": w["id"]} if w.get("id") else {}), "name": w.get("name"),      # P24 (D250)
                             "envelope": {"money_limit": w["cost"], "model_call_limit": 2, "retry_limit": 1}}
            return json.dumps({"say": f"@Adaptation Identity's ruling priced: {granted_total(keep)} of {remaining} left.",
'''),
    Edit('P24', "j2.py", r'''                               "workflows": [env(w) for w in keep]})
        p = self.call("priority", '{"say": str, "decision": "GRANT"|"COUNTER"|"REFUSE", "workflows": ' + self.GRANT_FMT
                      + ' (what you fund, each with its envelope)}',
                      f"IDENTITY RULED ON {c['id']}: {(c['identity'] or [{}])[-1].get('say')}\nTHE RULING TO PRICE: "
''', r'''                               "workflows": [env(w) for w in keep]})
        p = self.call("priority", '{"say": str, "decision": "GRANT"|"COUNTER"|"REFUSE", "workflows": ' + self.PRICE_FMT
                      + ' (one entry per workflow you fund: its id and your envelope, nothing else; a COUNTER must state '
                        'every money_limit)}',
                      f"IDENTITY RULED ON {c['id']}: {(c['identity'] or [{}])[-1].get('say')}\nTHE RULING TO PRICE: "
'''),
    Edit('P24', "j2.py", r'''        dec = str(p.get("decision") or "").lower()
        wfs = norm(p.get("workflows")) or (table if dec == "grant" else [])
        if dec == "grant":      # the same rule: an echo without a price keeps the price code computed for the ruling
''', r'''        dec = str(p.get("decision") or "").lower()
        wfs = self._carry(norm(p.get("workflows")), "Priority", table) or (table if dec == "grant" else [])
        if dec == "grant":      # the same rule: an echo without a price keeps the price code computed for the ruling
'''),
    Edit('P24', "j2.py", r'''        self._settle(c, "priority", f"Priority's final answer on Identity's ruling: {dec.upper()} {brief_list(wfs)}.")
        if wfs:
            return self._agree(wfs)
        self.conflict, self.exchanges, self.a_pos, self.p_pos = None, 0, [], []
        self._parked(f"Priority refused Identity's ruling on {c['id']} when pricing it")
''', r'''        self._settle(c, "priority", f"Priority's final answer on Identity's ruling: {dec.upper()} {brief_list(wfs)}.")
        if wfs:
            return self._agree(wfs, counter=dec == "counter")
        self.conflict, self.exchanges, self.a_pos, self.p_pos = None, 0, [], []
        self._parked(f"Priority refused Identity's ruling on {c['id']} when pricing it")
'''),
    Edit('P24', "j2.py", r'''        self._settle(c, "priority", f"The Requester kept Priority's final answer: {brief_list(wfs)}.")
        if wfs:
            return self._agree(wfs)
        self.conflict, self.exchanges, self.a_pos, self.p_pos = None, 0, [], []
        self._parked(f"the Requester kept Priority's refusal on {c['id']}")
''', r'''        self._settle(c, "priority", f"The Requester kept Priority's final answer: {brief_list(wfs)}.")
        if wfs:
            return self._agree(wfs, counter=(c.get("repricing") or {}).get("decision") == "COUNTER")
        self.conflict, self.exchanges, self.a_pos, self.p_pos = None, 0, [], []
        self._parked(f"the Requester kept Priority's refusal on {c['id']}")
'''),
    Edit('P24', "j2.py", r'''
    def _agree(self, wfs):
        self.step = 5
''', r'''
    def _agree(self, wfs, counter=False):
        self.step = 5
'''),
    Edit('P24', "j2.py", r'''        first = self.doc and not self.workflows       # a document stage's first plan
        registered, refused, defaults = self._register(wfs)
        self.cycle_registered = self.cycle_registered or bool(registered)
''', r'''        first = self.doc and not self.workflows       # a document stage's first plan
        planning = bool(self.change and self.change["phase"] == "plan")      # the change plan has its own resend and judge
        registered, refused, defaults = self._register(wfs, counter)
        fixed, ask = ([], None) if planning else self._fix_rejected(counter)      # P52 (D468): the same rejection twice: one agent's edit, checked again here
        if fixed:
            rep, last, names = self.repeat_rejected, self.last_rejected, {w.get("name") for w in fixed}
            gone = {f"{n} ({r})" for n, r, *_ in rep if n in names}
            more, again, filled = self._register(fixed, counter)
            registered, refused, defaults = registered + more, [x for x in refused if x not in gone] + again, defaults + filled
            for w in more:      # it is registered now: its items and sections are no longer "rejected by the validator"
                for t in w.get("covers_text") or []:
                    self.v_refused.pop(t, None)
                for x in self._own_sections(w):
                    self.v_refused_secs.pop(x, None)
            self.repeat_rejected = [x for x in rep if x[0] not in names] + self.last_rejected
            self.last_rejected = [x for x in last if x[0] not in names] + self.last_rejected
        self.cycle_registered = self.cycle_registered or bool(registered)
'''),
    Edit('P24', "j2.py", r'''
    def _register(self, agreed):
        """J2.e, plain code: every proposal is checked before it is registered, including one from an Identity ruling.
''', r'''
    def _register(self, agreed, counter=False):
        """J2.e, plain code: every proposal is checked before it is registered, including one from an Identity ruling.
'''),
    Edit('P24', "j2.py", r'''        Checks: required fields present, priced from the rate card, nothing Priority refused, cost fits what's left.
        With realization on, a proposal the plan has not judged (a fix, a replacement, a relay revision) is judged first
''', r'''        Checks: required fields present, priced from the rate card, nothing Priority refused, cost fits what's left.
        P24 (D250): the money limit is charged; a COUNTER (`counter`) without one is rejected, and with the rate card on
        a limit below the rate-card price is rejected with the reason, never raised to it.
        With realization on, a proposal the plan has not judged (a fix, a replacement, a relay revision) is judged first
'''),
    Edit('P24', "j2.py", r'''                      else f"{self.p_refused[name]}, so it can't be registered" if name in self.p_refused
                      else "no rate-card parts, so it has no price" if RATES and rc is None
''', r'''                      else f"{self.p_refused[name]}, so it can't be registered" if name in self.p_refused
                      else "a counter must state its money limit"      # P24 (D250)
                      if counter and as_int((w.get("envelope") or {}).get("money_limit")) <= 0
                      else "no rate-card parts, so it has no price" if RATES and rc is None
'''),
    Edit('P24', "j2.py", r'''                      else f"unknown rate-card parts {unknown}; allowed: {', '.join(RATES)}" if unknown
                      else (f"the judge scored it {w['judge']['score']:.2f}, below the {j2_realization.THRESHOLD:.2f} gate"
''', r'''                      else f"unknown rate-card parts {unknown}; allowed: {', '.join(RATES)}" if unknown
                      else (f"its money limit {c} is below its rate-card price {rc} ({' + '.join(map(str, w['parts']))}), "
                            "the floor") if rc is not None and c < rc      # P24 (D250)
                      else (f"the judge scored it {w['judge']['score']:.2f}, below the {j2_realization.THRESHOLD:.2f} gate"
'''),
    # ---- P25 (D251): the budget cap only when J2_BUDGET_CAP is set; Decide for me never approves a raise; a raise question shows
    # the credits approved so far (prompt-changing, D249: the raise question's text)
    Edit('P25', "j2.py", r'''BUDGET = int(os.getenv("J2_BUDGET", "100"))           # starting budget
BUDGET_CAP = int(os.getenv("J2_BUDGET_CAP", str(2 * BUDGET)))   # most the Requester's approvals can raise it to
MAX_ATTEMPTS = 4           # attempts two disagreeing agents get before Identity rules (priority.md: four exchanges)
''', r'''BUDGET = int(os.getenv("J2_BUDGET", "100"))           # starting budget
# P25 (D251): the most the Requester's approvals can raise the budget to, only when J2_BUDGET_CAP is set; unset: no cap
BUDGET_CAP = int(os.environ["J2_BUDGET_CAP"]) if os.getenv("J2_BUDGET_CAP") else None


def budget_room(budget):
    """P25 (D251): how much more the Requester may approve: up to the cap when there is one, else without end."""
    return BUDGET_CAP - budget if BUDGET_CAP is not None else float("inf")


def own_number(room):
    """P25 (D251): the "type your own number" words of a raise option; "up to N" only when there is a cap."""
    return "Or type your own number" + (f", up to {room}" if BUDGET_CAP is not None else "")
MAX_ATTEMPTS = 4           # attempts two disagreeing agents get before Identity rules (priority.md: four exchanges)
'''),
    Edit('P25', "j2.py", r'''    def _raise_budget(self, add, why):
        """Only after the Requester approved more budget in answer to Identity's question; capped at BUDGET_CAP."""
        if add <= 0:
''', r'''    def _raise_budget(self, add, why):
        """Only after the Requester approved more budget in answer to Identity's question; capped at BUDGET_CAP (P25: when
        J2_BUDGET_CAP is set)."""
        if add <= 0:
'''),
    Edit('P25', "j2.py", r'''            return
        new = min(self.budget + add, BUDGET_CAP)
        if new <= self.budget:
''', r'''            return
        new = min(self.budget + add, BUDGET_CAP) if BUDGET_CAP is not None else self.budget + add
        if new <= self.budget:
'''),
    Edit('P25', "j2.py", r'''        self.raises.append({"cycle": self.cycle, "asked": add, "from": old, "to": new, "why": why})
        self._event("identity", "budget_raise", f"{old} -> {new} (asked +{add}, cap {BUDGET_CAP}; {why})")
        self.post("system", f"Budget raised on the Requester's approval: {old} -> {new}"
''', r'''        self.raises.append({"cycle": self.cycle, "asked": add, "from": old, "to": new, "why": why})
        self._event("identity", "budget_raise", f"{old} -> {new} (asked +{add}, cap {BUDGET_CAP or 'none'}; {why})")
        self.post("system", f"Budget raised on the Requester's approval: {old} -> {new}"
'''),
    Edit('P25', "j2.py", r'''                  + f". Remaining: {self.budget - self.spent}.")

''', r'''                  + f". Remaining: {self.budget - self.spent}.")

    def _so_far(self):
        """P25 (D251): the work credits the Requester has approved so far, as a sum, for a question that asks for more:
        "So far: 100 + 30 = 130 work credits approved." (the start alone when nothing was added yet)."""
        if USD_BUDGET:
            return self._usd_so_far()      # P26 (D422): in dollar mode the approved total is in dollars
        start =self.raises[0]["from"] if self.raises else self.budget
        adds = [r["to"] - r["from"] for r in self.raises]
        return "So far: " + " + ".join(str(x) for x in [start, *adds]) + (f" = {self.budget}" if adds else "") + \
            " work credits approved."

'''),
    Edit('P25', "j2.py", r'''        questions = [{**q, "options": q.get("options") or []} for q in questions]
        if kind != "limit":
''', r'''        questions = [{**q, "options": q.get("options") or []} for q in questions]
        if kind in ("approval", "ruling_budget") or any(as_int(b) > 0 for q in questions for b in q.get("budget") or []):
            questions = [{**q, "question": f"{q['question']} {self._so_far()}"} for q in questions]      # P25 (D251)
        if kind != "limit":
'''),
    Edit('P25', "j2.py", r'''            return None      # J2.g: only a decision is Decide for me's; a fact waits for the Requester
        return self._auto_choice(p)

''', r'''            return None      # J2.g: only a decision is Decide for me's; a fact waits for the Requester
        pick = self._auto_choice(p)
        # P25 (D251): every raise needs the Requester's own approval; Decide for me waits instead of approving one
        if p["kind"] in ("approval", "ruling_budget"):
            return None
        qs = p.get("questions") or []
        if pick[2] and len(qs) == 1 and as_int((qs[0].get("budget") or [0] * pick[2])[pick[2] - 1]) > 0:
            return None
        return pick

'''),
    Edit('P25', "j2.py", r'''        need = sum(c for _, c, _ in rows) - left
        room = BUDGET_CAP - self.budget
        add = min(max(need, 1), room) if room > 0 else 0
''', r'''        need = sum(c for _, c, _ in rows) - left
        room = budget_room(self.budget)
        add = min(max(need, 1), room) if room > 0 else 0
'''),
    Edit('P25', "j2.py", r'''            opts.append(f"Add {add} work credits{' (the most allowed)' if add < need else ''} and keep going: you get more "
                        f"of what you asked for built. Or type your own number, up to {room}")
            budget.append(add)
''', r'''            opts.append(f"Add {add} work credits{' (the most allowed)' if add < need else ''} and keep going: you get more "
                        f"of what you asked for built. {own_number(room)}")
            budget.append(add)
'''),
    Edit('P25', "j2.py", r'''        cheapest = min(RATES.values()) if RATES else 1
        room = BUDGET_CAP - self.budget
        short = self.budget - self.spent < cheapest       # whatever the limit was, nothing new can be funded
''', r'''        cheapest = min(RATES.values()) if RATES else 1
        room = budget_room(self.budget)
        short = self.budget - self.spent < cheapest       # whatever the limit was, nothing new can be funded
'''),
    Edit('P25', "j2.py", r'''            opts.append((f"Add {add} work credits{' (the most allowed)' if add < want else ''} and keep going: {more}. "
                         f"Or type your own number, up to {room}" if add else
                         f"Keep going: {more}")
''', r'''            opts.append((f"Add {fmt_usd(add)} and keep going: {more}. Or type your own amount" if add and USD_BUDGET else      # P26 (D422)
                         f"Add {add} work credits{' (the most allowed)' if add < want else ''} and keep going: {more}. "
                         f"{own_number(room)}" if add else
                         f"Keep going: {more}")
'''),
    # ---- P26 (D421, D422): dollar mode, on only when J2_USD_BUDGET is set. Part 1: each logged AI call adds its API price (the usd
    # it reported, or an estimate from its tokens) to the run's cost; no behaviour changes
    Edit('P26', "j2.py", r'''LIMIT_ADD = int(os.getenv("J2_LIMIT_ADD", "30"))    # budget the "keep working" option adds when the budget ran out
''', r'''LIMIT_ADD = int(os.getenv("J2_LIMIT_ADD", "30"))    # budget the "keep working" option adds when the budget ran out
# P26 (D421, D422): dollar mode, on only when J2_USD_BUDGET is set: a run's limit is dollars (API price), credits stay internal
USD_BUDGET = float(os.environ["J2_USD_BUDGET"]) if os.getenv("J2_USD_BUDGET") else None
USD_CAP = float(os.environ["J2_USD_CAP"]) if os.getenv("J2_USD_CAP") else None      # the most a run may be raised to; unset: no cap
USD_PER_CREDIT = 0.0187          # D421: measured on the beta's runs (median dollars per work credit)
USD_RAISE_SHARE = 0.5            # the suggested raise without a stated need: half the run's limit
BIG_RAISE = 5                    # a typed raise above this many times the limit is asked back
APPROVE_TEXT = "Yes, approve it."      # P51 (D467): what an approval card's OK sends (and Decide for me's own answer)
PLAIN_NO = re.compile(r"\s*no(?:, not now)?[.!]?\s*", re.I)      # P51 (D467): an answer that is a no and nothing else (an approval card's "Not now" sends "No, not now.")
USD_RAISE_TEXT = re.compile(r"\s*add \$[\d,]+(?:\.\d{1,2})?(?: and keep going)?\.?\s*", re.I)      # what a card's raise input sends
USD_RATE_MIN_CALLS = 8           # D422: a run's own dollars per credit counts from its 8th call (the opening, 7 calls, spends none)
if USD_BUDGET:
    BUDGET = math.ceil(USD_BUDGET / USD_PER_CREDIT)      # P26 (D422): the starting credits follow the dollar limit; J2_BUDGET is ignored


def fmt_usd(x):
    """P26: "$20", "$20.40", "$1.25"; a positive amount below a cent shows as "$0.01"."""
    c = max(round(x, 2), 0.01) if x > 0 else 0.0
    return f"${c:,.0f}" if c == int(c) else f"${c:,.2f}"


_USD = re.compile(r"\$\s*(\d[\d,]*(?:\.\d{1,2})?)|\b(\d[\d,]*(?:\.\d{1,2})?)\s*(?:dollars?|usd)\b", re.I)


def parse_usd(text):
    """P26: the dollar amount in an answer ("Add $10 and keep going", "$12.50", "add 10 dollars"), else None ("add 30")."""
    m = _USD.search(text or "")
    return float((m[1] or m[2]).replace(",", "")) if m else None


def stated_usd(text):
    """P51 (D467): the dollars of an answer that says nothing but an amount ("$12.50", "10 dollars", a card's "Add $10 and keep going"),
    else None: an amount inside a longer answer ("no, don't add $3") is for the Requester to say again, never for a model to read."""
    return parse_usd(text) if USD_RAISE_TEXT.fullmatch(text or "") or _USD.fullmatch((text or "").strip()) else None
'''),
    Edit('P26', "j2.py", r'''        self.budget, self.raises = BUDGET, []
''', r'''        self.budget, self.raises = BUDGET, []
        # P26 (D422): the run's cost in dollar mode: used, its limit, the Requester's raises, calls estimated (by provider)
        # P51 (D467): the used and the limit live in the RunBudget that every model call passes (llm.ask), helper calls included
        self.usd, self.usd_raises = RunBudget(USD_BUDGET or STEP_USD or 0.0), []      # P70 (D489): or a project step's own dollars;      # in force from _run_safe on: a J2Run made to be read calls no model
'''),
    Edit('P26', "j2.py", r'''    def _log_call(self, fn, task, system, user, raw, reply, secs, tools=None):
''', r'''    # P51 (D467): what P26 reads and the Requester's raise sets; the RunBudget holds it
    usd_used = property(lambda self: self.usd.used, lambda self, x: setattr(self.usd, "used", float(x)))
    usd_limit = property(lambda self: self.usd.limit, lambda self, x: setattr(self.usd, "limit", float(x)))
    usd_estimated_calls = property(lambda self: self.usd.estimated_calls, lambda self, x: setattr(self.usd, "estimated_calls", x))
    usd_estimated_by = property(lambda self: self.usd.estimated_by, lambda self, x: setattr(self.usd, "estimated_by", x))

    def _count_usd(self, rec):
        """P26 (D421): in dollar mode the row keeps what was counted for its call: what it reported, or an estimate at this run's
        own rate. P51 (D467): llm.ask counted it already, with every call that has no row; a row of no counted call counts here."""
        if not USD_BUDGET:
            return
        m = llm.LAST_META
        usd, estimated = (m["usd_counted"], m["usd_estimated"]) if "usd_counted" in m else self.usd.count(rec)
        if estimated:
            rec["usd_estimated"] = True
        rec["usd_counted"] = round(usd, 6)

    # ---- P51 (D467): the dollar limit stops the run, by code. No model is asked: none could be paid for
    def _plan_or_stop(self):
        try:
            return self._plan_stages()
        except llm.BudgetReached as e:
            self._budget_stop(e)
            return False

    def _budget_stop(self, e):
        """P51 (D467): what is left does not cover the next call (or the provider stopped one at that cap). The run stops where
        it stands: a receipt, an event, one plain line, and a question only the Requester answers (more dollars, or stop). The
        turn that was stopped is taken again after a raise."""
        turn, h = self.turn, {k: v for k, v in self.handoff.items() if k != "new_cycle"}
        w = self._wf(turn) if is_wf_agent(turn) else None
        if w and not e.started:
            w["calls_used"] = max(0, as_int(w.get("calls_used")) - 1)      # its call never started
        self.thinking = self.write_lock = self.atom = None
        said = self._budget_receipt(e, turn)
        self._budget_ask({"turn": turn, "handoff": h, "need": e.need, "said": f"Stopped: {said}."})

    def _call_or_none(self, *a, **k):
        """P51 (D467): a call with a fallback by code, made after the turn's own work is paid for: refused by the budget it is
        left out, so a paid build is not built again for one sentence. The next call stops the run."""
        try:
            return self.call(*a, **k)
        except llm.BudgetReached:
            return None

    def _budget_receipt(self, e, turn):
        """P51 (D467): the stop's event and its receipts.jsonl row, by code. "budget reached, $X of $Y"."""
        said = f"budget reached, {fmt_usd(e.used)} of {fmt_usd(e.limit)}"
        self._event("system", "budget_stop", f"{said}; " + ("a running call was stopped" if e.stopped else
                                                            f"the next call needs about {fmt_usd(e.need)}"))
        os.makedirs(self.dir, exist_ok=True)
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"atom": "budget", "check": "the run stays within its dollar budget", "type": "budget_stop",
                                "used": round(e.used, 6), "limit": e.limit, "next_call": round(e.need, 6), "turn": turn,
                                "stopped_a_running_call": e.stopped, "evidence": f"Stopped: {said}", "cycle": self.cycle,
                                "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
        return said

    def _budget_ask(self, h, say="", add=None):
        room = max(0.0, USD_CAP - self.usd_limit) if USD_CAP is not None else math.inf
        short = math.ceil(max(0.0, self.usd_used + h["need"] - self.usd_limit) * 100) / 100
        add = add or round(min(max(self._usd_raise(), short), room), 2)
        go = add > 0 and add >= min(short, room)
        q = {"question": f"Raise budget by {fmt_usd(add)} and keep going, or stop here?" if go else "The budget can't be raised any further.",
             "options": [f"Raise budget by {fmt_usd(add)} and keep going. Or type your own amount", "Stop here"] if go else ["Stop here"],
             "budget": [add, 0] if go else [0]}
        self._ask_user(say or h["said"], [q], "limit", auto=True,
                       handoff={**h, "budget_stop": True, "usd": True, "choices": ["continue", "stop"] if go else ["stop"]})
        self.outcome = h["said"]

    def _budget_answer(self, h, q, answer):
        """P51 (D467): the Requester's answer to _budget_ask, read by code: an option's number, an amount and nothing else (the
        card's own "Add $N and keep going" too), or a plain no, which is "stop here". Anything else is asked again."""
        picked = option_picked(q, answer) if ONLY_PICK.fullmatch(answer) else None
        typed = stated_usd(answer)
        choice = h["choices"][picked] if picked is not None else "stop" if PLAIN_NO.fullmatch(answer) else \
            "continue" if typed and "continue" in h["choices"] else None
        self.decisions[-1].update(decision=choice)
        if choice == "stop":
            self.outcome = h["said"]
            return
        ask = {k: v for k, v in h.items() if k not in ("budget_stop", "usd", "choices", "confirm_usd")}
        if choice is None:
            return self._budget_ask(ask, f"{h['said']} I couldn't tell which option you chose.")
        add = typed or q["budget"][picked]
        if typed and typed > BIG_RAISE * self.usd_limit and typed != h.get("confirm_usd"):
            return self._budget_ask({**ask, "confirm_usd": typed}, f"You typed {fmt_usd(typed)}, more than {BIG_RAISE} times this run's "
                                    f"limit of {fmt_usd(self.usd_limit)}. Pick it to confirm, or choose another option.", typed)
        self._usd_add(add, answer)
        self.decisions[-1].update(budget_added=add)
        self.turn, self.handoff = h["turn"], dict(h["handoff"])
        if self._plan_or_stop() is False:
            self.turn = None
        elif not self.turn and not self.goal:      # stopped while the stages were planned
            self._handoff("identity", kind="intake")

    def _usd_metrics(self):
        """P26: the summary's `budget.usd` in dollar mode: used, limit, approved (the start, then each raise) and calls estimated."""
        if not (USD_BUDGET or STEP_USD):      # P70 (D489)
            return {}
        start = self.usd_raises[0]["from"] if self.usd_raises else self.usd_limit
        return {"usd": {"used": round(self.usd_used, 4), "limit": self.usd_limit,
                        "approved": [start, *(r["to"] - r["from"] for r in self.usd_raises)],
                        "estimated_calls": self.usd_estimated_calls}}

    def _usd_rate(self):
        """P26 (D422): the run's one rate between dollars and work credits, used both ways: to price a raise (`_usd_raise`) and to
        turn dollars into credits (`_usd_credits`). Its own dollars per credit (dollars used / credits spent) once it has spent
        credits and made USD_RATE_MIN_CALLS calls, else USD_PER_CREDIT."""
        if self.spent > 0 and self.usd_used > 0 and len(self.call_log) >= USD_RATE_MIN_CALLS:
            return self.usd_used / self.spent
        return USD_PER_CREDIT

    def _usd_credits(self, usd, rate=None):
        """P26 (D422): the whole work credits `usd` dollars buy at `rate` (the rate a question was priced at), else the run's."""
        return math.floor(max(0.0, usd) / (rate or self._usd_rate()) + 1e-9)

    def _top_up(self, need=0):
        """P26 (D422): in dollar mode the credits follow the dollars left: code raises the budget to what they buy at the run's
        rate (`_usd_rate`; no question, no cap) and says so. True when `need` credits are free now; always False when off."""
        if not USD_BUDGET:
            return False
        want = self.spent + self._usd_credits(self.usd_limit - self.usd_used)
        if want > self.budget:
            old, self.budget = self.budget, want
            self.raises.append({"cycle": self.cycle, "asked": want - old, "from": old, "to": want,
                                "why": "code top-up from dollars left", "code": True})
            self._event("system", "budget_raise", f"{old} -> {want} (code top-up from dollars left)")
            self.post("system", f"Code added {want - old} work credits from the dollars left.")
        return self.budget - self.spent >= need

    def _usd_raise(self, budget_needed=None, rate=None):
        """P26 (D422): the dollars the raise question suggests: the credits needed at `rate` (the run's, `_usd_rate`), else
        USD_RAISE_SHARE of the limit; to the cent (to $1 above $10), at least $1, at most the cap's room. 0: no raise."""
        if budget_needed:
            x = as_int(budget_needed) * (rate or self._usd_rate())
        else:
            x = self.usd_limit * USD_RAISE_SHARE
        x = max(1.0, math.ceil(x) if x > 10 else math.ceil(x * 100) / 100)
        if USD_CAP is not None:
            x = min(x, max(0.0, USD_CAP - self.usd_limit))
        return round(x, 2)

    def _usd_so_far(self):
        """P26 (D422): "So far: $20 + $10 = $30 approved." and, when some calls had no price, " 3 calls estimated: Codex
        reports no price." (the dollar question's closing words; P25's `_so_far` returns this in dollar mode)."""
        start = self.usd_raises[0]["from"] if self.usd_raises else self.usd_limit
        adds = [r["to"] - r["from"] for r in self.usd_raises]
        out = ("So far: " + " + ".join(fmt_usd(x) for x in [start, *adds])
               + (f" = {fmt_usd(self.usd_limit)}" if adds else "") + " approved.")
        n = self.usd_estimated_calls
        if n:
            who = and_list(k.capitalize() for k in sorted(self.usd_estimated_by))
            out += f" {n} call{'s' if n != 1 else ''} estimated: {who} {'reports no price' if set(self.usd_estimated_by) == {'codex'} else 'gave no price for ' + ('them' if n != 1 else 'it')}."
        return out

    def _usd_add(self, add, answer, rate=None):
        """P26 (D422): the Requester's dollar raise: the limit goes up (to the cap when one is set), and the dollars it adds buy
        credits at `rate`, the rate the question was priced at (`usd_rate` in its handoff), so an approved raise funds exactly what
        it was priced for; then the dollars left top credits up as usual."""
        old = self.usd_limit
        new = round(min(old + add, USD_CAP) if USD_CAP is not None else old + add, 2)
        if new <= old:
            self.post("system", f"The budget is at its cap ({fmt_usd(old)}, API price): nothing was added.")
            return
        self.usd_limit = new
        self.usd_raises.append({"cycle": self.cycle, "asked": add, "from": old, "to": new, "why": f"the Requester's answer: {answer}"})
        self._event("identity", "usd_raise", f"{fmt_usd(old)} -> {fmt_usd(new)} (asked +{fmt_usd(add)})")
        self.post("system", f"Budget raised on the Requester's approval: {fmt_usd(old)} -> {fmt_usd(new)} (API price).")
        rate = rate or self._usd_rate()
        got = self._usd_credits(new - max(old, self.usd_used), rate)      # dollars already spent past the limit buy nothing
        if got:
            was, self.budget = self.budget, self.budget + got
            self.raises.append({"cycle": self.cycle, "asked": got, "from": was, "to": self.budget,
                                "why": f"the Requester's dollar raise at ${rate:.4f} per credit", "code": True})
            self._event("system", "budget_raise", f"{was} -> {self.budget} (the Requester's dollar raise at ${rate:.4f} per credit)")
        self._top_up()

    def _usd_confirm(self, q, h, typed):
        """P26 (D422): a typed raise above BIG_RAISE times the limit is asked back: the same question, its continue option
        now the typed amount; a click on it, or the same amount sent again (`confirm_usd`, the card's button), confirms."""
        i = (h.get("choices") or []).index("continue")
        opts, budget = list(q.get("options") or []), list(q.get("budget") or [0] * len(q.get("options") or []))
        opts[i], budget[i] = re.sub(r"^Add \$[\d,.]+", f"Add {fmt_usd(typed)}", opts[i]), typed
        question = re.sub(r"Add \$[\d,.]+\?", f"Add {fmt_usd(typed)}?", q.get("question", "").split(" So far: ")[0])
        self._event("identity", "usd_big_raise", f"typed {fmt_usd(typed)}, limit {fmt_usd(self.usd_limit)}")
        self._ask_user(f"You typed {fmt_usd(typed)}, more than {BIG_RAISE} times this run's limit of {fmt_usd(self.usd_limit)}. "
                       "Pick it to confirm, or choose another option.",
                       [{**q, "question": question, "options": opts, "budget": budget}], "limit",
                       handoff={**{k: v for k, v in h.items() if k not in ("answer", "asked")}, "confirm_usd": typed})

    @staticmethod
    def _usd_no(choices):
        """P51 (D467): the option a plain no means: "finish as it is" or "stop", when the card offers one of the two. With both it does
        not say which, and with neither it names none: None, asked again."""
        found = [x for x in ("ship", "stop") if x in choices]
        return found[0] if len(found) == 1 else None

    def _usd_answer(self, q, choices, answer):
        """P51 (D467): the Requester's answer to a dollar question, read by code with no model call: an option's number, an amount
        and nothing else (continue), or a plain no (_usd_no). decision None: anything else, asked again. What to
        leave out is only ever the card's own option."""
        add = stated_usd(answer)
        decision = self._picked(answer, q, choices)["decision"] if ONLY_PICK.fullmatch(answer) else \
            self._usd_no(choices) if PLAIN_NO.fullmatch(answer) else \
            "continue" if add and "continue" in choices else None
        said = {"continue": "Got it. We'll keep going.", "ship": "Got it. We'll finish with what is there now.",
                "stop": "Got it. We're stopping here."}.get(decision, "Got it.")
        return {"decision": decision, "add": add or None, "drop_items": [], "to_requester": said, "say": said,
                "to_agents": f"The Requester decided: {decision}.", "instruction_to_adaptation": None, "next": "Adaptation"}

    @staticmethod
    def _usd_ruling_said(choice):
        """P51 (D467): the dollar ruling's answer is read by code, so code says it."""
        return {"say": "The Requester added the budget; the ruling is registered in full." if choice == 1 else
                "The Requester kept Priority's final answer.", "choice": choice}

    def _usd_ruling_reask(self, c, h, typed, short=False):
        """P26 (D422, R2-2): the ruling's dollar question asked again. "Add $0" adds nothing and an amount that funds less than the
        ruling (`short`) is asked again with the amount offered; a typed raise above BIG_RAISE times the limit comes back with that
        amount as its first option, and Approve (or the same amount sent again) confirms it. The stored question stays the first one."""
        q = c["user_question"]
        keep = {k: v for k, v in h.items() if k not in ("answer", "asked", "confirm_usd")}
        if typed and not short:
            q = {**q, "question": re.sub(r"Add \$[\d,.]+ so", f"Add {fmt_usd(typed)} so", q["question"], count=1),
                 "options": [re.sub(r"^Add \$[\d,.]+", f"Add {fmt_usd(typed)}", q["options"][0]), *q["options"][1:]],
                 "budget": [typed, 0]}
            keep.update(usd=typed, confirm_usd=typed)
            self._event("identity", "usd_big_raise", f"typed {fmt_usd(typed)}, limit {fmt_usd(self.usd_limit)}")
            say = (f"You typed {fmt_usd(typed)}, more than {BIG_RAISE} times this run's limit of {fmt_usd(self.usd_limit)}. Approve it "
                   "to confirm, or choose another option.")
        else:
            keep["usd"] = (q.get("budget") or [h.get("usd")])[0]      # the amount first offered
            say = (f"{fmt_usd(typed)} does not fund the ruling in full: it needs {fmt_usd(keep['usd'])}. Approve that amount, type "
                   "another, or go with Priority's final answer." if short else
                   ("Add $0 adds nothing." if typed == 0 else "I couldn't tell whether to add the amount.") + " Approve the amount offered, "
                   "type another, or go with Priority's final answer.")
        self._ask_user(say, [q], "ruling_budget", conflict=c["id"], auto=True, handoff=keep)

    def _log_call(self, fn, task, system, user, raw, reply, secs, tools=None):
'''),
    Edit('P26', "j2.py", r'''        self.call_log.append(rec)
''', r'''        self._count_usd(rec)      # P26 (D421): before the row is written, so calls.jsonl says what was counted
        self.call_log.append(rec)
'''),
    Edit('P26', "j2.py", r'''"spent": self.spent, "rate_card": bool(RATES)},
''', r'''"spent": self.spent, "rate_card": bool(RATES), **self._usd_metrics()},      # P26
'''),
    Edit('P26', "j2.py", r'''"budget": {"start": BUDGET, "granted": self.budget, "used": self.spent, "raises": self.raises},''',
         r'''"budget": {"start": BUDGET, "granted": self.budget, "used": self.spent, "raises": self.raises, **self._usd_metrics()},      # P26'''),
    # ---- P26 part 2 (D422): the dollar limit. Credits follow the dollars left wherever J2 asked for credits (code top-ups);
    # only the dollar limit asks the Requester, in dollars; Decide for me never answers it (prompt-changing in dollar mode, D249)
    Edit('P26', "j2.py", r'''                elif self.goal and self.budget - self.spent < cheapest:
''', r'''                elif self.goal and not self._top_up(cheapest) and self.budget - self.spent < cheapest:      # P26: dollars left first
'''),
    Edit('P26', "j2.py", r'''            if self.cycle_turns >= self._turn_cap() and self.handoff.get("kind") != "limit" and not j2h:
''', r'''            if self.cycle_turns >= self._turn_cap() and self.handoff.get("kind") != "limit" and not j2h:
'''),
    Edit('P26', "j2.py", r'''        env, remaining = w.get("envelope") or {}, self.budget - self.spent
''', r'''        if USD_BUDGET and not w.get("charged"):      # P26 (D422): the dollars left fund it before Priority can hold it (R2-1)
            self._top_up(w["cost"])
        env, remaining = w.get("envelope") or {}, self.budget - self.spent
'''),
    Edit('P26', "j2.py", r'''        need = max(0, w["cost"] - (self.budget - self.spent))
        if answer:
''', r'''        need = max(0, w["cost"] - (self.budget - self.spent))
        if not answer and need > 0 and USD_BUDGET:      # P26 (D422): the dollars left fund it, else the dollar question
            if self._top_up(w["cost"]):
                return self._handoff("priority", kind="envelope", wid=w["id"])
            return self._handoff("identity", kind="limit", usd=True, budget_needed=w["cost"] - (self.budget - self.spent),
                                 reason=f"Dollar limit: running {w['name']} needs more than the dollars left fund "
                                        f"({fmt_usd(self.usd_used)} of {fmt_usd(self.usd_limit)} used, API price).",
                                 resume={"to": "priority", "handoff": {"kind": "envelope", "wid": w["id"]}})
        if answer:
'''),
    Edit('P26', "j2.py", r'''        cost = granted_total(table)
        if cost > remaining:
''', r'''        cost = granted_total(table)
        if cost > remaining and self._top_up(cost):      # P26 (D422): the dollars left fund the ruling, as choice 1 of the question does
            self.p_refused = {}
            self._settle(c, c["pending_winner"], "Code funded Identity's ruling from the dollars left: it goes to the validator.")
            return self._agree(c["ruled_wfs"])
        usd_rate = self._usd_rate() if USD_BUDGET else None      # P26 (D422): the rate this question is priced at, carried to its answer
        usd = self._usd_raise(cost - (self.budget - self.spent), usd_rate) if USD_BUDGET and cost > remaining else 0
        if cost > remaining and (usd or not USD_BUDGET):      # P26: at the dollar cap nothing can be added; Priority's answer stands
'''),
    Edit('P26', "j2.py", r'''        need, have = self._change_cost(rows), self.budget - self.spent
        if need > have:
''', r'''        need, have = self._change_cost(rows), self.budget - self.spent
        if need > have and not self._top_up(need):      # P26 (D422): the dollars left fund the change first
'''),
    Edit('P26', "j2.py", r'''        twice = [c for c in left if len(self.deferred[c]) >= 2]
        need = sum(item_min(c, self.goal) for c in left) - (self.budget - self.spent)
''', r'''        twice = [c for c in left if len(self.deferred[c]) >= 2]
        self._top_up(sum(item_min(c, self.goal) for c in left))      # P26 (D422): the dollars left fund what a ruling left out first
        need = sum(item_min(c, self.goal) for c in left) - (self.budget - self.spent)
'''),
    Edit('P26', "j2.py", r'''        want = max(as_int(h.get("budget_needed")) or LIMIT_ADD, cheapest)
        add = min(want, room) if short or h.get("budget_needed") else 0
''', r'''        want = max(as_int(h.get("budget_needed")) or LIMIT_ADD, cheapest)
        add = min(want, room) if short or h.get("budget_needed") else 0
        usd, need = False, h.get("budget_needed")
        if USD_BUDGET:      # P26 (D422): credits follow the dollars left; a raise is the dollar question, in dollars
            if need and not h.get("usd") and self._top_up(as_int(need)):
                need = None      # the dollars left fund what was asked for: no raise to ask
            short = bool(h.get("usd")) or not self._top_up(cheapest)
            usd = short or bool(need)
            usd_rate = self._usd_rate()      # the rate this question is priced at, carried to its answer (usd_rate)
            add = want = self._usd_raise(need, usd_rate) if usd else 0
'''),
    Edit('P26', "j2.py", r'''        if (not short or self.budget + add - self.spent >= cheapest) and not stale and (add or not h.get("budget_needed")):
''', r'''        if (not short or (add > 0 if USD_BUDGET else self.budget + add - self.spent >= cheapest)) and not stale \
                and (add or not (need if USD_BUDGET else h.get("budget_needed"))):      # P26: a dollar raise funds keep going
'''),
    Edit('P26', "j2.py", r'''        q["question"] = str(r.get("question") or "").strip() or q["question"]
''', r'''        q["question"] = str(r.get("question") or "").strip() or q["question"]
        if h.get("repeat"):      # P52 (D468): the one question about a repeat carries a recommended answer, in place: choices keep their order
            k = as_int(r.get("recommended"))
            k = k if 1 <= k <= len(opts) else 1
            opts[k - 1] += " (recommended)"
        if usd:      # P26 (D422): the dollar question is code's own words; P25 adds what was approved so far
            q["question"] = (f"This run has used {fmt_usd(self.usd_used)} of {fmt_usd(self.usd_limit)} (API price)."
                             + (f" Add {fmt_usd(add)}?" if "continue" in choices and add else f" {ask[0].upper() + ask[1:]}?"))
'''),
    Edit('P26', "j2.py", r'''        handoff = {"kind": "requester_answered", "limit": reason, "choices": choices, "resume": resume,
''', r'''        handoff = {"kind": "requester_answered", "limit": reason, "choices": choices, "resume": resume, **({"usd": True, "usd_rate": usd_rate} if usd else {}),
'''),
    Edit('P26', "j2.py", r'''            add = max(0, as_int(r.get("add"))) or None
''', r'''            add = max(0, as_int(r.get("add"))) or None
            if coded:      # P26 (D422), P51 (D467): never the model's credits; a click takes the option's
                add = coded["add"]
'''),
    Edit('P26', "j2.py", r'''                add = q["budget"][choices.index("continue")] or None       # the option's own amount
''', r'''                add = q["budget"][choices.index("continue")] or None       # the option's own amount
            if h.get("usd") and add and decision == "continue" and not ONLY_PICK.fullmatch(answer) and add > BIG_RAISE * self.usd_limit \
                    and add != h.get("confirm_usd"):
                return self._usd_confirm(q, h, add)      # P26 (D422): a typed raise over 5x the limit is asked back, once
'''),
    Edit('P26', "j2.py", r'''        if add and decision != "ship":
            self._raise_budget(add, f"the Requester's answer: {answer}")
''', r'''        if add and decision != "ship":
            if h.get("usd"):
                self._usd_add(add, answer, h.get("usd_rate"))      # P26 (D422)
            else:
                self._raise_budget(add, f"the Requester's answer: {answer}")
'''),
    Edit('P26', "j2.py", r'''(f" and add {add} work credits" if add and
''', r'''(f" and add {fmt_usd(add) if h.get('usd') else str(add) + ' work credits'}" if add and
'''),
    Edit('P26', "j2.py", r'''"choices", "failing_items", "resume", "drop_texts",
                                          "drop_named"))''', r'''"choices", "failing_items", "resume", "drop_texts",
                                          "drop_named", "usd", "confirm_usd", "usd_rate"))'''),
    Edit('P26', "j2.py", r'''        p = self.paused
        if not (self.auto and p) or p["kind"] in AUTO_ASK or len(self.auto_log) >= AUTO_CAP:
            return None
''', r'''        p = self.paused
        if not (self.auto and p) or p["kind"] in AUTO_ASK or len(self.auto_log) >= AUTO_CAP:
            return None
        if set(p.get("about") or []) - {"detail"}:
            return None      # P52 (D468): access, risk, money, scope, an outward action, someone's data, or unsaid: the Requester's
        if (p.get("handoff") or {}).get("usd"):
            return None      # P26 (D422): only the Requester answers the dollar question
'''),
    Edit('P26', "j2.py", r'''"auto_waits": self.paused["kind"] in AUTO_ASK,''',
         r'''"auto_waits": self.paused["kind"] in AUTO_ASK or bool(self.paused["handoff"].get("usd")) or bool(set(self.paused.get("about") or []) - {"detail"}),'''),
    Edit('P26', "j2.py", r'''                             f"Go with Priority's final answer ({dec.upper()}): {brief_list(wfs)}"]}
            c.update(user_question=q, escalated_to_user=True)
''', r'''                             f"Go with Priority's final answer ({dec.upper()}): {brief_list(wfs)}"]}
            if USD_BUDGET:      # P26 (D422): the dollar question; choice 1 raises the dollar limit, never credits
                names = lambda ws: and_list(x.get("name") for x in ws) or "nothing"
                q = {"question": f"This run has used {fmt_usd(self.usd_used)} of {fmt_usd(self.usd_limit)} (API price). Add "
                                 f"{fmt_usd(usd)} so Identity's ruling is funded in full?",
                     "options": [f"Add {fmt_usd(usd)} so the ruling is funded in full: {names(table)}",
                                 f"Go with Priority's final answer ({dec.upper()}): {names(wfs)}"], "budget": [usd, 0]}
            c.update(user_question=q, escalated_to_user=True)
'''),
    # P26 (D422, R2-2): the ruling's dollar question keeps its amount ("[adds $Z]"), so its card takes a typed amount too
    Edit('P26', "j2.py", r'''            questions = [{k: v for k, v in q.items() if k != "budget"} for q in questions]
''', r'''            questions = [{k: v for k, v in q.items() if k != "budget" or (kind == "ruling_budget" and USD_BUDGET)}
                         for q in questions]
'''),
    Edit('P26', "j2.py", r'''        c, answer, need = self._conflict(h.get("conflict")), h.get("answer"), as_int(h.get("need"))
        c["user_answer"] = answer
''', r'''        c, answer, need = self._conflict(h.get("conflict")), h.get("answer"), as_int(h.get("need"))
        # P26 (D422, R2-2): a typed dollar amount: "Add $0" and an amount that funds less than the ruling are asked again, one over
        # BIG_RAISE times the limit is asked back once; it is the raise only when the Requester chose to add (below)
        typed = stated_usd(answer) if h.get("usd") else None
        if typed is not None:
            buys = self._usd_credits(typed - max(0.0, self.usd_used - self.usd_limit), h.get("usd_rate"))
            if typed == 0 or buys < need:
                return self._usd_ruling_reask(c, h, typed, short=bool(typed))
            if typed > BIG_RAISE * self.usd_limit and typed != h.get("confirm_usd"):
                return self._usd_ruling_reask(c, h, typed)
        pick = option_picked(c["user_question"], answer) if h.get("usd") and ONLY_PICK.fullmatch(answer or "") else None
        choice = 1 if typed or (answer or "").strip() == APPROVE_TEXT else 2 if PLAIN_NO.fullmatch(answer or "") else None if pick is None else pick + 1
        if h.get("usd") and choice is None:      # P51 (D467): neither an amount nor a no: asked again, never read as either
            return self._usd_ruling_reask(c, h, None)
        c["user_answer"] = answer
'''),
    Edit('P26', "j2.py", r'''        if as_int(r.get("choice")) == 1:
''', r'''        if typed:
            h = {**h, "usd": typed}
        if as_int(r.get("choice")) == 1:
'''),
    Edit('P26', "j2.py", r'''"need": need},''', r'''"need": need, **({"usd": usd, "usd_rate": usd_rate} if USD_BUDGET else {})},'''),
    Edit('P26', "j2.py", r'''            self._raise_budget(need, f"{c['id']} ruling")
''', r'''            if h.get("usd"):
                self._usd_add(h["usd"], answer, h.get("usd_rate"))      # P26 (D422)
            else:
                self._raise_budget(need, f"{c['id']} ruling")
'''),
    # P26 (D422): a document chain's shortfall: the dollars left fund it first, then the dollar question (R1-4)
    Edit('P26', "j2.py", r'''        left, todo = self.budget - self.spent, self.stages[i:]
''', r'''        self._top_up()      # P26 (D422): the dollars left fund the chain first
        left, todo = self.budget - self.spent, self.stages[i:]
'''),
    Edit('P26', "j2.py", r'''        opts, budget, choices = [], [], []
        if add:
''', r'''        usd_rate = self._usd_rate() if USD_BUDGET else None      # P26 (D422): the rate this question is priced at, carried to its answer
        if USD_BUDGET:
            add = self._usd_raise(need, usd_rate)      # P26 (D422): the raise is dollars
        opts, budget, choices = [], [], []
        if add and USD_BUDGET:
            opts.append(f"Add {fmt_usd(add)} and keep going: you get more of what you asked for built. Or type your own amount")
            budget.append(add)
            choices.append("continue")
        elif add:
'''),
    Edit('P26', "j2.py", r'''        shown = [f"{self._sw(k)} (needs at least {c} work credits{'' if ok else '; not covered'})" for k, c, ok in rows]
''', r'''        shown = [f"{self._sw(k)} (needs at least {c} work credits{'' if ok else '; not covered'})" for k, c, ok in rows]
        if USD_BUDGET:      # P26 (D422): the Requester reads dollars, never credits
            q["question"] = (f"This run has used {fmt_usd(self.usd_used)} of {fmt_usd(self.usd_limit)} (API price)."
                             + (f" Add {fmt_usd(add)}?" if add else f" {ask[0].upper() + ask[1:]}?"))
            shown = [f"{self._sw(k)}{'' if ok else ' (not covered)'}" for k, c, ok in rows]
'''),
    Edit('P26', "j2.py", r'''self.post("system", f"The work credits left ({left}) can't cover {names}.''',
         r'''self.post("system", f"The {'dollars' if USD_BUDGET else f'work credits ({left})'} left can't cover {names}.'''),
    Edit('P26', "j2.py", r'''        self._ask_user(f"You asked for {and_list(self._sw(k) for k in todo)}, which needs at least "
                       f"{sum(c for _, c, _ in rows)} work credits; {left} are left.", [q], "limit", gaps=shown,
''', r'''        self._ask_user(f"You asked for {and_list(self._sw(k) for k in todo)}, which needs more than the dollars left fund."
                       if USD_BUDGET else f"You asked for {and_list(self._sw(k) for k in todo)}, which needs at least "
                       f"{sum(c for _, c, _ in rows)} work credits; {left} are left.", [q], "limit", gaps=shown,
'''),
    Edit('P26', "j2.py", r'''"unfunded": short, "limit": "stages"}''', r'''"unfunded": short, "limit": "stages", **({"usd": True, "usd_rate": usd_rate} if USD_BUDGET else {})}'''),
    Edit('P26', "j2.py", r'''"choices", "unfunded", "limit"))''', r'''"choices", "unfunded", "limit", "usd", "confirm_usd", "usd_rate"))'''),
    Edit('P26', "j2.py", r'''        add = d.get("add") or (q.get("budget")[choices.index("continue")] if decision == "continue" and q.get("budget") else None)
''', r'''        add = d.get("add") or (q.get("budget")[choices.index("continue")] if decision == "continue" and q.get("budget") else None)
        if h.get("usd"):      # P26 (D422): a typed dollar amount, else the option's own; never the model's credits
            typed = d["add"]
            add = typed or (q["budget"][choices.index("continue")] if decision == "continue" and q.get("budget") else None)
            if typed and decision == "continue" and typed > BIG_RAISE * self.usd_limit and typed != h.get("confirm_usd"):
                return self._usd_confirm(q, h, typed)      # over 5x the limit: asked back once
'''),
    Edit('P26', "j2.py", r'''+ (f" and add {add} work credits" if add else "")''',
         r'''+ (f" and add {fmt_usd(add) if h.get('usd') else str(add) + ' work credits'}" if add else "")'''),
    Edit('P26', "j2.py", r'''        if add:
            self._raise_budget(add, f"the Requester's answer: {answer}")
        if decision == "continue":
            self.post("identity", "Got it. We'll keep going." + (f" {add} work credits added." if add else ""), to_user=True,
''', r'''        if add and h.get("usd"):
            self._usd_add(add, answer, h.get("usd_rate"))      # P26 (D422)
        elif add:
            self._raise_budget(add, f"the Requester's answer: {answer}")
        if decision == "continue":
            self.post("identity", "Got it. We'll keep going." + ((f" {fmt_usd(add)} added (API price)." if h.get("usd") else
                                                                  f" {add} work credits added.") if add else ""), to_user=True,
'''),
    # P26 (D422): Identity is told the dollar limit, never a credit one, so its words to the Requester carry no credits (R1-10)
    Edit('P26', "j2.py", r'''        reason, last = h.get("reason") or "", self.audits[-1] if self.audits else None
''', r'''        reason, last = h.get("reason") or "", self.audits[-1] if self.audits else None
        if USD_BUDGET and reason.startswith("Out of budget"):
            reason = (f"Out of budget: this run has used {fmt_usd(self.usd_used)} of {fmt_usd(self.usd_limit)} approved (API price), "
                      "and what is left does not fund the next step.")
'''),
    Edit('P26', "j2.py", r'''(f" [adds {add} work credits]" if add else "")''',
         r'''((f" [adds {fmt_usd(add)}]" if USD_BUDGET else f" [adds {add} work credits]") if add else "")'''),
    # ---- P22 amended (D431, review R1-2): every rejection carries a code-set key (its rule and code-made ids), compared by P22
    Edit("P22", "j2.py", r'''    def _reject(self, name, reason):
        """A validator rejection: counted, saved for summary.json, and posted as a system note with the exact reason."""
        self.rejections.append({"cycle": self.cycle, "workflow": name, "reason": reason})
''', r'''    def _reject(self, name, reason, key):
        """A validator rejection: counted, saved for summary.json, and posted as a system note with the exact reason.
        P22 amended (D431): key is set by code at the rejection, the rule and code-made ids only (item numbers, workflow
        ids), never a name, an agent's or the judge's words; the same rejection twice in a row is the same key."""
        self.rejections.append({"cycle": self.cycle, "workflow": name, "reason": reason, "key": json.loads(json.dumps(key))})      # as summary.json keeps it
'''),
    Edit("P22", "j2.py", r'''                refused.append(self._reject(name, f"it is not in the change plan of {self.change['id']} (change.json); "
                                                  "propose only the workflows the change plan names"))
''', r'''                refused.append(self._reject(name, f"it is not in the change plan of {self.change['id']} (change.json); "
                                                  "propose only the workflows the change plan names", ("change_plan",)))
'''),
    Edit("P22", "j2.py", r'''            why = [self._reject(n, "; ".join(m)) for n, m in bad.items()]
''', r'''            why = [self._reject(n, "; ".join(m), ("atoms_checked",)) for n, m in bad.items()]      # key: P22 (D431)
'''),
    Edit("P22", "j2.py", r'''                self._reject(f"{a['id']} corrected check", "; ".join(probs))
''', r'''                self._reject(f"{a['id']} corrected check", "; ".join(probs), ("corrected_check", a["id"]))      # key: P22 (D431)
'''),
    Edit("P22", "j2.py", r'''                bad = real_run_problems(w["real_run"], self._fact_source(), self.out.get("test_runner"), self.dir)
                if bad:
                    refused.append(self._reject(name, "; ".join(bad)))
''', r'''                at_fields = []      # P52 (D468): which of its folder fields, part of the key
                bad = real_run_problems(w["real_run"], self._fact_source(pieces=True),      # P43 (D448, review R1-1)
                                        self.out.get("test_runner"), self.dir, at_fields)
                if isinstance(w["real_run"], dict) and (no := self._denied(w["real_run"])):
                    bad = [f"real_run {what} {f}: the Requester did not allow {p}, so the run does without it" for what, f, p in no] + bad
                    at_fields = [(what, f, True) for what, f, _ in no] + [x for x in at_fields if x[:2] not in [y[:2] for y in no]]
                if bad:
                    self.unnamed[name] = [f for _, f, unnamed in at_fields if unnamed]
                    refused.append(self._reject(name, "; ".join(bad), ("real_run", *sorted({x[0] for x in at_fields}))))      # key: P22 (D431)
'''),
    Edit("P22", "j2.py", r'''            if reason:
                refused.append(self._reject(name, reason))
                self._refused_for(w, reason)
''', r'''            if reason:
                # P22 amended (D431): the rule that fired, in the order of the reason above, with code-made ids only (the
                # done-when items of a real-run clash, the required fields); names, sections, dependencies, LLD ids, parts
                # and the judge's words stay out of the key
                # P22 amended (D431): the rule that fired, one entry per test of the reason chain above, with the same test in
                # the same order (tests/engine/test_engine_patches.py checks it from the code), and code-made ids only (the
                # done-when items of a real-run clash, the required fields); names, sections, dependencies, LLD ids, parts and
                # the judge's words stay out of the key. A reason no entry names gets its own ("unkeyed",) bucket.
                key_rules = (
                    (("audit_job",), w.get("kind") == "audit"),
                    (("real_run_covers", tuple(self._no_at(i) for i in clash.get(id(w), ()))), id(w) in clash),
                    (("missing", tuple(missing)), missing),
                    (("atom_problems",), no_atom),
                    (("dependencies",), (odd := self._unknown_deps(w, batch)) and (names := self._dep_names(batch))),
                    (("lld",), unknown_lld),
                    (("sections",), bad_secs),
                    (("no_section",), no_sec),
                    (("priority_refused",), name in self.p_refused),
                    (("counter_limit",), counter and as_int((w.get("envelope") or {}).get("money_limit")) <= 0),
                    (("no_price",), RATES and rc is None),
                    (("parts",), unknown),
                    (("floor",), rc is not None and c < rc),
                    (("judge", (w.get("judge") or {}).get("weakest"), self._plan_name(name)),      # P64 (D482): by workflow and weakest check
                     (w.get("judge") or {}).get("ready") is False),
                    (("inputs_first",), self._inputs_first(w)),      # P63 (D481)
                    (("sections_cost",), c < sec_min),
                    (("cost_zero",), c <= 0),
                    (("over_budget",), reason == f"it costs {c}, over the {remaining} left in the budget"),
                    (("underpriced",), RATES))
                key = next((k for k, on in key_rules if on), ("unkeyed",))
                if key[0] in ("judge", "inputs_first"):      # P63 (D481), P64 (D482); P64 amended (D483): a resend with no new dependency counts too
                    self._gate_rejected(w, name, key)
                refused.append(self._reject(name, reason, key))
                self._refused_for(w, reason)
'''),
    # ---- P28 (D431): every build failure records a code-made signature; the same one twice in a row, across workflows, stops the cycle
    Edit("P28", "j2.py", r'''    def __init__(self, kind, detail):
        super().__init__(detail)
        self.kind = kind
''', r'''    def __init__(self, kind, detail, files=()):
        super().__init__(detail)
        self.kind = kind
        self.files = sorted(files)      # P28 (D431): every file outside the folder (the message names five), for build_failure
'''),
    Edit("P28", "j2.py", r'''            raise BuilderToolFault("outside", f"changed outside its folder: {where}")
''', r'''            raise BuilderToolFault("outside", f"changed outside its folder: {where}", files=rec["outside"])      # P28 (D431)
'''),
    Edit("P28", "j2.py", r'''def failure_signature(audit):
    return sorted(f"{r['criterion']}|{r['verdict']}" for r in audit["results"] + audit.get("rubric", []) if not r["pass"]) \
        + sorted(j2_check.problems(audit.get("mechanical") or {})) \
        + sorted(f"{c['id']}|{c['evidence']}" for c in audit.get("conditions") or [] if blocks(c))
''', r'''def failure_signature(audit):
    """Amended in P59 (D477): a row or condition whose check the machine stopped (unchecked) is no failure and has no entry;
    one the build stopped is named by its cause code, so the same cause twice is the same failure."""
    cause = lambda x, was: (not_run(audit, x) or {}).get("cause") or was
    return sorted(f"{r['criterion']}|{cause(r, r['verdict'])}" for r in audit["results"] + audit.get("rubric", [])
                  if not r["pass"] and not unchecked(audit, r)) \
        + sorted(j2_check.problems(audit.get("mechanical") or {})) \
        + sorted(f"{c['id']}|{cause(c, c['evidence'])}" for c in audit.get("conditions") or [] if blocks(c) and not unchecked(audit, c))


def build_failure(w):
    """P28 (D431): what a finished build failed on, judged on the failure, never on the workflow's name or words: a failed
    workflow gives (kind, detail) as code set them at the failure site (w["failure"]; an older record without one gives
    ("failed", "")); a built one whose atoms' latest receipts failed gives ("checks", sorted (check type, evidence) pairs),
    without the check's own wording or id; anything else (a pass) gives None."""
    w = w or {}
    if w.get("status") == "failed":
        kind, detail = (list(w.get("failure") or []) + ["failed", ""])[:2] if w.get("failure") else ("failed", "")
        return str(kind), tuple(sorted(map(str, detail))) if isinstance(detail, (list, tuple)) else str(detail)
    bad = {(str(r.get("type")), str(r.get("evidence"))) for a in w.get("atoms") or [] for r in a.get("results") or []
           if isinstance(r, dict) and r.get("pass") is False}
    return ("checks", tuple(sorted(bad))) if bad else None
'''),
    Edit("P28", "j2.py", r'''        self.fail_floor = 0          # audits before this index don't count for "same failure twice in a row"
''', r'''        self.fail_floor = 0          # audits before this index don't count for "same failure twice in a row"
        self.last_failure, self.repeat_steps = None, []      # P28 (D431): the last finished build's failure; the two that repeated it
'''),
    Edit("P28", "j2.py", r'''        self.write_lock = self.atom = None
        self.site_tag = kind + "-"
''', r'''        self.write_lock = self.atom = None
        self.last_failure, self.repeat_steps = None, []      # P28 (D431): a new stage's builds start fresh
        self.hold_log, self.rejects_asked, self.repeat_rows, self.plain = {}, set(), {}, {}      # P52 (D468): and so does what repeated
        self.prop_sig, self.wf_sig, self.refused_sig, self.unnamed, self.last_rejected = {}, {}, {}, {}, []
        self.lacks_inputs, self.gate_count = {}, {}      # P63 (D481), P64 (D482): and so do the judge's rejections
        self.site_tag = kind + "-"
'''),
    Edit("P28", "j2.py", r'''            if got is None:      # code writes the failure report, so the unusable reply isn't route-checked
                self.write_lock = self.atom = None
                w["status"] = "failed"
''', r'''            if got is None:      # code writes the failure report, so the unusable reply isn't route-checked
                self.write_lock = self.atom = None
                w["status"] = "failed"
                w["failure"] = ["unusable_reply", w.get("last_check") or ""]      # P28 (D431): code's own last parse error
'''),
    Edit("P28", "j2.py", r'''        if text is None:
            w["status"] = "failed"
''', r'''        if text is None:
            w["status"] = "failed"
            w["failure"] = ["no_artifact", evidence]      # P28 (D431): code's last evidence
'''),
    Edit("P28", "j2.py", r'''        attempt, evidence, r, failed, stop, leak = 0, "", {}, [], None, ""
''', r'''        attempt, evidence, r, failed, stop = 0, "", {}, [], None      # D452: no real-path leak check
        fault = None      # P28 (D431): the outside-write fault, for the failure's signature
'''),
    Edit("P28", "j2.py", r'''                        stop = f"it changed files outside its folder ({e})"
''', r'''                        stop, fault = f"it changed files outside its folder ({e})", e      # P28 (D431)
'''),
    Edit("P28", "j2.py", r'''            why = stop or f"no usable build after {attempt} attempt(s)"
''', r'''            why = stop or f"no usable build after {attempt} attempt(s)"
            # P28 (D431): code's own failure: every outside file, else the last evidence (a failed check always published a
            # build first, so it never ends here)
            w["failure"] = ["outside_write", fault.files] if fault else ["no_build", evidence]
'''),
    Edit("P28", "j2.py", r'''            remaining -= c
            env = {k: (w.get("envelope") or {}).get(k) for k in ("money_limit", "model_call_limit", "time_limit_minutes",
''', r'''            if (ids := self._redoes_repeat(w)) and not str(w.get("cause_change") or "").strip():      # P28 (D431)
                refused.append(self._reject(name, f"it redoes {and_list(ids)}, which failed the same way twice, and its "
                                                  "cause_change is empty: say what is different about the cause this time",
                                            ("cause_change", tuple(ids))))
                self._refused_for(w, "its cause_change is empty")
                continue
            remaining -= c
            self.__dict__.setdefault("lacks_inputs", {}).pop(self._plan_name(name), None)      # P63 (D481): registered, so its inputs are settled
            env = {k: (w.get("envelope") or {}).get(k) for k in ("money_limit", "model_call_limit", "time_limit_minutes",
'''),
    Edit("P28", "j2.py", r'''            wf["atoms"] = [{**a, "id": f"{wf['id']}.a{n}"} for n, a in enumerate(atoms, 1)]
''', r'''            wf["atoms"] = [{**a, "id": f"{wf['id']}.a{n}"} for n, a in enumerate(atoms, 1)]
            if str(w.get("cause_change") or "").strip():      # P28 (D431): what is different about the cause this time
                wf["cause_change"] = str(w["cause_change"]).strip()
'''),
    Edit("P28", "j2.py", r'''        real, replan = None, self.real_replan
''', r'''        task += self._repeat_note()      # P28 (D431): only while a repeated step exists
        task += self._parked_note()      # P52 (D468): only while a part is left unbuilt
        real, replan = None, self.real_replan
'''),
    Edit("P28", "j2.py", r'''                      + self._priority_file_note(table))
        p = self.call("priority", fmt, task, mock)
''', r'''                      + self._priority_file_note(table) + self._repeat_price_note(table))      # P28 (D431)
        p = self.call("priority", fmt, task, mock)
'''),
    Edit("P28", "j2.py", r'''    def _turn_workflow_agent(self, h):
''', r'''    def _turn_workflow_agent(self, h):
        """P28 (D431): one workflow's build (_build_workflow), then the same build failure twice in a row stops the cycle."""
        wid = h.get("wid") or self.turn
        self._build_workflow(h)
        self._repeat_build_stop(wid)

    def _repeat_build_stop(self, wid):
        """P28 (D431): the build that just finished failed exactly as the previous finished build did (build_failure: the
        failure's kind and code-made detail, never a workflow's name or words), also when it is another workflow (a
        replacement, a reworded copy): another attempt would likely repeat it, so the cycle stops and Identity asks the
        Requester (a safety limit, as P22's _repeat_stop), resuming at Adaptation's hand-off when the build had one, else
        at Coordination's queue when work waits (review R1-5). The two
        workflows become repeat_steps. A passing build clears the memory; the Requester's answer does not, so after "keep
        going" the next identical failure asks again (run 17e1 went on to W-12 and W-13). True when it stopped."""
        w = self._wf(wid)
        if not w or w.get("status") not in ("failed", "done") or self.paused:
            return False
        sig, prev = build_failure(w), self.last_failure
        if sig is None:
            self.last_failure, self.repeat_steps = None, []
            return False
        self.last_failure = {"sig": sig, "wid": wid}
        if not prev or prev["sig"] != sig or prev["wid"] == wid:
            return False
        self.repeat_steps = [prev["wid"], wid]
        words = self._failure_words(sig)
        self._event("system", "repeat", f"{prev['wid']} and {wid}: {words}")
        self.post("system", f"{prev['wid']} and {wid} failed the same way ({words}). Code stops the cycle: Identity asks the "
                            "Requester before another attempt.")
        self._handoff("identity", kind="limit", reason=f"The same failure came back twice in a row: {prev['wid']} and {wid} "
                                                       f"both failed ({words}), so another attempt would likely repeat it.",
                      **({"resume": {"to": "adaptation", "handoff": dict(self.handoff)}} if self.turn == "adaptation" else
                         {"resume": {"to": "coordination", "handoff": {"kind": "schedule"}}} if self._waiting_work() else {}))
        return True

    @staticmethod
    def _failure_words(sig):
        """P28 (D431): a build failure's signature in words, by code: every outside file, or each failed check's type and
        evidence, or the code-made detail."""
        kind, detail = sig
        return ("changed files outside its folder: " + ", ".join(detail) if kind == "outside_write" else
                "the same checks failed: " + "; ".join(f"{t}: {e}" for t, e in detail) if kind == "checks" else
                str(detail) or kind)

    def _redoes_repeat(self, p):
        """P28 (D431): the repeat_steps workflows proposal p redoes: it names one in revises or replaces, or covers one of
        its done-when items. Ids and item numbers are compared; no word of a name, and not a shared output file (nearly
        every page workflow writes index.html)."""
        rep = p.get("replaces") if isinstance(p.get("replaces"), list) else [p.get("replaces")]
        named = {str(x).upper() for x in rep + [p.get("revises")] if x}
        items = set(self._covers(p))
        return [wid for wid in self.repeat_steps if (s := self._wf(wid) or {}) and (wid in named or items & set(self._wf_items(s)))]

    def _repeat_note(self):
        """P28 (D431): Adaptation's line while a repeated step exists ("" otherwise, so its prompt is unchanged)."""
        if not self.repeat_steps:
            return ""
        a, b = self.repeat_steps
        return (f"\nA STEP FAILED THE SAME WAY TWICE: {a} and {b} failed the same way twice "
                f"({self._failure_words(build_failure(self._wf(b)) or ('failed', ''))}). A workflow that redoes this step "
                f"(names {a} or {b} in revises or replaces, or covers one of their done-when items) must carry "
                "\"cause_change\": what is different about the cause this time; without one the validator rejects it.")

    def _repeat_price_note(self, table):
        """P28 (D431): Priority's line when a proposal on the table redoes a repeated step ("" otherwise). Whether its
        cause_change names something new is Priority's judgement; code only shows it."""
        redo = {str(w.get("id") or w.get("name")): str(w.get("cause_change") or "").strip() for w in table
                if isinstance(w, dict) and self._redoes_repeat(w)}
        return (f" REDOES A STEP THAT FAILED THE SAME WAY TWICE: {json.dumps(redo, ensure_ascii=False)}. If a cause_change "
                "names nothing new about the cause, the money buys the same failure: REFUSE it with that reason." if redo else "")

    def _build_workflow(self, h):
'''),
    # ---- P29 (D431): with nothing built, no option that leaves nothing to build, and never Done without a deliverable
    # (and, follow-up: the same necessary condition unmet for the same code-made reason in two audits in a row asks the Requester)
    Edit("P29", "j2.py", r'''        same = len(recent) == 2 and failure_signature(recent[0]) == failure_signature(recent[1]) and fails
''', r'''        same = len(recent) == 2 and failure_signature(recent[0]) == failure_signature(recent[1]) and fails \
            and failure_signature(recent[1])      # P59 (D477): nothing in the signature is no failure, so never the same one twice
        # P29 (D431): a necessary condition unmet for the same code-made reason (its id and evidence, never its wording) in two
        # audits in a row, whatever else moved, can't be met by building (runs/j2-20261123-103238-3429: C1 "the charter lists
        # no files" and C2 "the test '' is not a file in the folder" in every audit while the run kept building)
        # only a condition the charter decides (from_charter, set by code where the condition is checked: _folder_condition);
        # one the build can meet goes back to Adaptation as before (review R1-1)
        before = {(x["id"], x.get("evidence")) for x in (recent[0].get("conditions") or [] if len(recent) == 2 else [])
                  if blocks(x) and x.get("from_charter")}
        stuck = [c for c in (last or {}).get("conditions") or []
                 if blocks(c) and c.get("from_charter") and (c["id"], c.get("evidence")) in before]
'''),
    Edit("P29", "j2.py", r'''        if len(choices) < 2:
            # Never a one-option question. The only lone option is "finish as it is" (with no site, "stop here" is
            # always added, and money is never added without asking): code applies it and says so.
''', r'''        if len(choices) < 2 and self.sites:
            # With a site, the only lone option is "finish as it is" (money is never added without asking): code applies it
            # and says so. P29 (D431): with nothing built the lone option is "Stop here", and the Requester is asked, like
            # every limit question (review R1-3): a run that built nothing never ends without their word.
'''),
    Edit("P29", "j2.py", r'''            want = charter_list(g, cond.get("charter_field"))
''', r'''            want = charter_list(g, cond.get("charter_field"))
            if not want:      # P29 (D431): unmet because the charter lists none: building can't change it
                c["from_charter"] = True
'''),
    Edit("P29", "j2.py", r'''            t = (charter_list(g, cond.get("charter_field")) or [""])[0]
''', r'''            t = (charter_list(g, cond.get("charter_field")) or [""])[0]
            if not t:      # P29 (D431): the charter names no test: building can't change it
                c["from_charter"] = True
'''),
    Edit("P29", "j2.py", r'''        if fails and not facts and (same or only_tbc):
            return self._identity_limit({"reason": "Only you can close what's left: these done-when items are to be "
                                                   "confirmed." if only_tbc else
''', r'''        if fails and not facts and (same or only_tbc or stuck):
            return self._identity_limit({"reason": "Only you can close what's left: these done-when items are to be "
                                                   "confirmed." if only_tbc else
                                         "This condition comes from the charter, and building can't change it. The charter "
                                         "needs fixing." if stuck else      # P29 (D431)
'''),
    Edit("P29", "j2.py", r'''AUTO_ASK = {"send_confirm", "real_run"}
''', r'''AUTO_ASK = {"send_confirm", "limit", "send_approval"}      # P29 (D431; D452: a real run is never asked; P69, D488: a real run that sends is): a limit question (the same failure twice among them) is the Requester's own
'''),
    Edit("P29", "j2.py", r'''        return ["no site has been audited yet"]
''', r'''        return ["no site has been audited yet"]
    if audit.get("version") == 0:      # P29 (D431): taken before anything was built, so nothing can be workable or done
        return ["nothing has been built yet"]
'''),
    Edit("P29", "j2.py", r'''            named = named if len(kept) > 1 else []
''', r'''            named = named if len(kept) > 1 else []
        if not self.sites:      # P29 (D431): with nothing built, never a "Leave out" that leaves nothing to build (the gate item isn't)
            cut = {t for r in named for t in r.get("texts", [r["text"]])}
            named = named if [c for c in crit if c not in cut and c != GATE_TEXT] else []
'''),
    Edit("P29", "j2.py", r'''        if self.decisions and limit:
''', r'''        if limit and gone and not self.sites and not [c for c in crit if c not in gone and c != GATE_TEXT]:
            # P29 (D431): a typed answer that leaves out everything still to build, with nothing built, is a stop, never a
            # finished run with no deliverable: the stop branch below says "Stopped ...: nothing was built"
            decision, gone = "stop", []
            r["to_requester"] = "Got it. Nothing is built yet and nothing would be left to build, so we're stopping here."
            if self.last_limit:
                self.last_limit["decision"] = "stop"
            if self.decisions:
                self.decisions[-1]["decision"] = "stop"
        if self.decisions and limit:
'''),
    # ---- P30 (D433): every done-when item has a runnable check (goal["item_checks"]) and a status its builder sets
    # (w["item_status"]), both by item text; code runs the checks at every audit, and "Done:" needs every item built and passing
    Edit("P30", "j2.py", r'''AUTO_ASSUME = ("Decide for me: go with sensible, typical choices for anything I haven't told you, "
               "and list them as assumptions I can check later.")
''', r'''AUTO_ASSUME = ("Decide for me: go with sensible, typical choices for anything I haven't told you, "
               "and list them as assumptions I can check later.")

# P30 (D433): every done-when item has a runnable check (goal["item_checks"], by item text) and a status its builder sets in
# a field (w["item_status"]); "Done:" only when every item is built and its check passes. Code never reads a word for either.
ITEM_STATUSES = ("built", "blocked", "not_built")
BEHAVIOUR_RULE = ("\nEvery behaviour the brief requires (each thing it must do, when it must do it, and where its result goes) is "
                  "its own done-when item, besides any item the form asks for; one the charter can't hold goes in dropped_from_brief.")
ITEM_STATUS_FMT = (', "item_status": [{"item": int (one of your items), "status": "built"|"blocked"|"not_built", '
                   '"reason": str (blocked: the fact or access it needs that you don\'t have; not_built: what stops it)}] (one per item '
                   'in your items; an item whose action you prepared but did not perform (e.g. a message written but never sent, '
                   'for lack of access or credentials) is blocked with that reason, never built)')      # beta fix (c), D249
ITEM_STATUS_SCHEMA = {"type": "array", "items": {"type": "object", "additionalProperties": False,
                                                 "properties": {"item": {"type": "integer"},
                                                                "status": {"type": "string", "enum": list(ITEM_STATUSES)},
                                                                "reason": {"type": "string"}},
                                                 "required": ["item", "status", "reason"]}}


def mock_item_check(out):
    """P30 (D433), mock only: a check the mock build passes, from the form's fields (never a type name)."""
    if out.get("output") == "folder":      # main.py: the file the mock folder builder always writes (mock_form_folder_files)
        return {"type": "file-exists", "target": "main.py", "expect": True}
    if out.get("sections"):
        return {"type": "heading-present", "target": out["sections"][0]}
    return {"type": "file-exists", "target": PAGE_FILE, "expect": True}
'''),
    Edit("P30", "j2.py", r'''        self.real_runs_done = {}     # step 7: workflow id -> True when its real run was approved and exited 0 (its receipt)
''', r'''        self.real_runs_done = {}     # step 7: workflow id -> True when its real run exited 0 and matched its expect (D452)
        self.finding_items = set()   # P54 (D470): the texts of the items made from an audit finding in this run (_item_from_finding)
        self.target_warned = set()   # P54 (D470): (stage, item text) of each pass-with-warning already said in the chat
'''),
    Edit("P30", "j2.py", r'''            "rules": ["No invented facts"], "done_when": items, "core": [True] * len(items), "item_kinds": kinds,
''', r'''            "rules": ["No invented facts"], "done_when": items, "core": [True] * len(items), "item_kinds": kinds,
            "item_checks": {t: {"type": "section-not-empty", "target": s, "expect": 1}      # P30 (D433): one item per section
                            for t, s in zip(items, output_def(kind)["sections"])},
'''),
    Edit("P30", "j2.py", r'''                      'depends on a date, such as a deadline or an early-bird price), ')
''', r'''                      'depends on a date, such as a deadline or an early-bird price), ')
        kinds_fmt += ('"item_checks": [{"type": one of ' + json.dumps(self._item_check_types())
                      + ', "target": str|[str]|null, "expect": any|null}] (one per done-when item, same order: the check code '
                      'runs to show the item is built; "real-run" for an item only running it on the Requester\'s own files '
                      'can show' + self._target_rules() + '), ')      # P30 (D433), P54 (D470): what each type's target must be
'''),
    Edit("P30", "j2.py", r'''"Don't plan costs or resources.") + (SITE_LATER.format(''',
         r'''"Don't plan costs or resources.") + BEHAVIOUR_RULE + (SITE_LATER.format('''),
    Edit("P30", "j2.py", r'''        tags = r.get("item_kinds") if isinstance(r.get("item_kinds"), list) else []
''', r'''        tags = r.get("item_kinds") if isinstance(r.get("item_kinds"), list) else []
        checks = r.get("item_checks") if isinstance(r.get("item_checks"), list) else []      # P30 (D433)
'''),
    Edit("P30", "j2.py", r'''                tags = []          # code's items replace Identity's: their kinds are the sections' parts
''', r'''                tags = []          # code's items replace Identity's: their kinds are the sections' parts
                checks = [goal["item_checks"][c] for c in goal["done_when"]]      # P30 (D433): and their checks are code's
'''),
    Edit("P30", "j2.py", r'''        if given or kept or goal.get("item_kinds"):
            goal["item_kinds"] = {**kept, **(goal.get("item_kinds") or {}), **given}
''', r'''        if given or kept or goal.get("item_kinds"):
            goal["item_kinds"] = {**kept, **(goal.get("item_kinds") or {}), **given}
        # P30 (D433): each item's runnable check, stored by text like its kind; a change request keeps the checks of items that
        # stay; the no-errors gate is code's own render check. An item left without one is refused at the stamp.
        kept = {c: k for c, k in ((self.goal or {}).get("item_checks") or {}).items() if c in crit}
        mocked = [mock_item_check(self.out)] * len(crit) if llm.MOCK and not checks else []      # mock only: any mock reply
        goal["item_checks"] = {**kept, **self._item_checks_from(checks or mocked, crit),
                               **({GATE_TEXT: {"type": "render-check"}} if GATE_TEXT in crit else {})}
'''),
    # T5 gate fix (D433): a scripted port serving a run outside mock mode (the host's connector test) answers as a live
    # Identity must, one check per item; in mock mode normalise fills them as before. A live model never sees this reply.
    Edit("P30", "j2.py", r'''                               **({"item_kinds": [mock_item_kind(c) for c in dw]} if dw and len(kinds) > 1 else {})})
''', r'''                               **({"item_kinds": [mock_item_kind(c) for c in dw]} if dw and len(kinds) > 1 else {}),
                               **({"item_checks": [mock_item_check(self.out)] * len(dw)} if dw and not llm.MOCK else {})})
'''),
    # T5 gate fix (D433): a charter refused a second time because items have no runnable check never starts work (no item
    # without a check can pass, so the cycle would repeat until a limit): the run stops and Identity asks the Requester
    Edit("P30", "j2.py", r'''        self.stamped = True
        self.post("system", "Charter accepted after two attempts; the validator's concern is on record.")
''', r'''        have = self.goal.get("item_checks")      # P30 (D433): None for a charter without item_checks (FR-9)
        miss = [c for c in self.goal.get("done_when") or [] if have is not None and c not in have]
        if miss:
            self._event("validator", "refused", f"charter, second time: {why}")
            self.post("system", f"Charter rejected twice: {why}. Code stops: no work starts, Identity asks the Requester.")
            return self._ask_user("I could not give a runnable check for these done-when items: "
                                  + "; ".join(f"{self._no(c)}. {c}" for c in miss) + ". Work starts after your answer.",
                                  [{"question": "How can each of these be checked, or should it be reworded or dropped?",
                                    "options": []}], "info", handoff={"kind": "intake", "change": change, "mark": mark})
        self.stamped = True
        self.post("system", "Charter accepted after two attempts; the validator's concern is on record.")
'''),
    Edit("P30", "j2.py", r'''                           f"needs at least {need})")
        return True, "passes code checks"
''', r'''                           f"needs at least {need})")
        if "item_checks" in g:      # P30 (D433): structural only, by set membership at normalise
            miss = [n for n, c in enumerate(g.get("done_when") or [], 1) if c not in g["item_checks"]]
            why = [f"done-when item(s) {miss} have no runnable check (item_checks: one of {self._item_check_types()})"] if miss else []
            for n, c in enumerate(g.get("done_when") or [], 1):      # P54 (D470): and one no build could pass, as it is written
                k = g["item_checks"].get(c)
                if k and not target_ok(k):
                    why.append(f"done-when item {n}'s check can't be run: {k['type']} with target {k.get('target')!r} and expect "
                               f"{k.get('expect')!r}; {TARGET_NEEDS[k['type']]}")
            if why:
                return False, "; ".join(why)
        return True, "passes code checks"
'''),
    Edit("P30", "j2.py", r'''        brief["covers_items"] = [((self.goal or {}).get("done_when") or [])[i - 1] for i in self._wf_items(w)]
''', r'''        brief["covers_items"] = [((self.goal or {}).get("done_when") or [])[i - 1] for i in self._wf_items(w)]
        if "item_checks" in (self.goal or {}):      # P30 (D433): the items it owns, each with its check and its status so far
            states, checks = self._item_states(), self.goal["item_checks"]
            brief["items"] = [{"item": self._no(t), "text": t, "check": checks.get(t),
                               "status": (states.get(t) or {}).get("status", "not_built")} for t in self._owned_items(w)]
'''),
    Edit("P30", "j2.py", r'''                "atom_human_output": "This part was taken from an earlier finished run and checked again here.",
''', r'''                "atom_human_output": "This part was taken from an earlier finished run and checked again here.",
                "item_status": self._served_status(w, src),      # P30 (D433): the earlier run's builder set it (review R1-6)
'''),
    Edit("P30", "j2.py", r'''                board_extra = self._mock_board_extra(w, attempt) if j2_board.enabled() else {}
''', r'''                board_extra = {**(self._mock_board_extra(w, attempt) if j2_board.enabled() else {}),
                               "item_status": self._built_status(w)}      # P30 (D433)
'''),
    Edit("P30", "j2.py", r'''                schema = j2_artifact_models.reply_schema(art_model, extra)
''', r'''                extra["item_status"] = ITEM_STATUS_SCHEMA      # P30 (D433): the closed reply schema takes the builder's status
                schema = j2_artifact_models.reply_schema(art_model, extra)
'''),
    Edit("P30", "j2.py", r'''[] otherwise), "next": "Coordination", ' + (self.SPEC_FMT''',
         r'''[] otherwise)' + ITEM_STATUS_FMT + ', "next": "Coordination", ' + (self.SPEC_FMT'''),
    Edit("P30", "j2.py", r'''[] otherwise), "next": "Coordination", '
                + (self.BOARD_FMT''', r'''[] otherwise)' + ITEM_STATUS_FMT + ', "next": "Coordination", '
                + (self.BOARD_FMT'''),
    Edit("P30", "j2.py", r'''                  'everyday words)',
                  '"next": "Coordination"',
''', r'''                  'everyday words)',
                  ITEM_STATUS_FMT[2:],      # P30 (D433)
                  '"next": "Coordination"',
'''),
    Edit("P30", "j2.py", r'''               'selectors), "next": "Coordination"}. Then the whole file between a line <<<FILE and a line FILE>>>.')
''', r'''               'selectors)' + ITEM_STATUS_FMT + ', "next": "Coordination"}. Then the whole file between a line <<<FILE and a '
               'line FILE>>>.')      # P30 (D433)
'''),
    Edit("P30", "j2.py", r'''                                "page follow.", "next": "Coordination"})
''', r'''                                "page follow.", "item_status": self._built_status(w), "next": "Coordination"})      # P30
'''),
    Edit("P30", "j2.py", r'''                 '"atom_human_output": str (1 or 2 plain sentences in everyday words: no ids, no selectors), '
                 '"next": "Coordination"}')
''', r'''                 '"atom_human_output": str (1 or 2 plain sentences in everyday words: no ids, no selectors)'
                 + ITEM_STATUS_FMT + ', "next": "Coordination"}')      # P30 (D433)
'''),
    Edit("P30", "j2.py", r'''                           "atom_human_output": "This adds a working part of the result.", "next": "Coordination"})
''', r'''                           "atom_human_output": "This adds a working part of the result.",
                           "item_status": self._built_status(w), "next": "Coordination"})      # P30 (D433)
'''),
    Edit("P30", "j2.py", r'''    def _atom_outputs(self, w, meta, attempt):
        """Every atom's human_output (the builder's words, checked by atom_human_problem, asked once more if bad, else
        written by code from the atom's expected output), then, for an atom whose checks passed, its agent_output."""
''', r'''    def _item_check_types(self):
        """P30 (D433): the check types an item may have: the form's, without inside-folder (a guard on the whole build that
        holds for every build, never evidence for one item; review R1-5), and "real-run"."""
        return sorted(set(self.out["check_types"]) - {"inside-folder"} | {"real-run"})

    def _item_checks_from(self, raw, crit):
        """P30 (D433): Identity's item_checks (one per item, same order) as {item text: {type, target, expect}}: only a type
        of _item_check_types is kept, and a list of the wrong length gives none (the stamp then refuses)."""
        allowed = set(self._item_check_types())
        if len(raw) != len(crit):
            return {}
        out = {c: {k: x[k] for k in ("type", "target", "expect") if k in x} for c, x in zip(crit, raw)
               if isinstance(x, dict) and x.get("type") in allowed}
        for t, c in out.items():      # P54 (D470): a target with one certain reading is recorded as it was meant
            fix = repaired_checks(c, self.output)
            if len(fix) == 1:
                self._event("validator", "check_target", f"item {t}: {c['type']} target {c.get('target')!r} recorded as {fix[0]['target']!r}")
                out[t] = fix[0]
        return out

    def _target_rules(self):
        """P54 (D470): what target and expect mean for each check type this output offers, and its sections' id prefixes."""
        types = self._item_check_types()
        ids = {t["section"]: r["prefix"] for t in j2_types.template(self.output) for r in t.get("rules") or [] if r.get("rule") == "ids_sequential"}
        return "".join(f"; {t}: {TARGET_NEEDS[t]}" for t in types if t in TARGET_NEEDS) + (
            f"; the sections' id prefixes: {json.dumps(ids)}" if ids and "ids-unique" in types else "")

    def _owned_items(self, w):
        """P30 (D433): the texts of the done-when items a workflow owns: those it covers, and the items of the findings
        (F-n is item n) it fixes."""
        crit, at = (self.goal or {}).get("done_when") or [], self._item_at()
        fixed = [crit[at[int(f[2:])] - 1] for f in map(str, w.get("fixes") or []) if FINDING_ID.fullmatch(f) and int(f[2:]) in at]
        # P54 (D470): an item made from a finding has a number an older finding's id may have had; no builder owns it
        fixed = [t for t in fixed if t not in self.finding_items]
        return list(dict.fromkeys([crit[i - 1] for i in self._wf_items(w)] + fixed))

    def _built_status(self, w):
        """P30 (D433), mock builders only: every item the workflow owns, set built (the scripted builder's reply)."""
        return [{"item": self._no(t), "status": "built", "reason": ""} for t in self._owned_items(w)]

    def _served_status(self, w, src):
        """P30 (D433): a section the content door served unchanged carries the status the earlier run's builders set for the
        items this workflow owns (its stored workflows.json, the latest done workflow wins, by item text); an item it holds
        none for is not_built. Code copies a status an agent set, never decides one (review R1-6)."""
        try:
            with open(os.path.join((src or {}).get("dir") or "", "workflows.json"), encoding="utf-8") as f:
                old = json.load(f)
        except (OSError, ValueError):
            old = []
        st = {}
        for x in old if isinstance(old, list) else []:
            if isinstance(x, dict) and x.get("status") == "done" and isinstance(x.get("item_status"), dict):
                st.update(x["item_status"])
        return [{"item": self._no(t), "status": (st.get(t) or {}).get("status", "not_built"),
                 "reason": (st.get(t) or {}).get("reason") or ("" if t in st else "the earlier run stored no status for it")}
                for t in self._owned_items(w)]

    def _store_item_status(self, w, meta):
        """P30 (D433): the builder's item_status field, kept on its workflow by item text. A missing entry or an unknown
        status is not_built, and blocked without a reason is not_built: a field, never the reply's words."""
        if "item_checks" not in (self.goal or {}):
            return
        mine = {self._no(t): t for t in self._owned_items(w)}
        raw = meta.get("item_status") if isinstance(meta, dict) else None
        got = {}
        for x in raw if isinstance(raw, list) else []:
            if isinstance(x, dict) and as_int(x.get("item")) in mine:
                got.setdefault(mine[as_int(x.get("item"))], x)
        w["item_status"] = {}
        for t in mine.values():
            s, why = got.get(t, {}).get("status"), str(got.get(t, {}).get("reason") or "").strip()
            if s not in ITEM_STATUSES:
                s, why = "not_built", "the builder set no status"
            elif s == "blocked" and not why:
                s, why = "not_built", "blocked without a reason"
            w["item_status"][t] = {"status": s, "reason": why}

    def _item_states(self):
        """P30 (D433): {item text: {status, reason, wid}}, the latest done workflow that owns the item wins. Amended in D449
        and D452: a workflow sent back only because its real run could not start (failure[0] "real_run_setup", P46) counts
        too: its builder's statuses stand."""
        out = {}
        for w in self.workflows:
            if w.get("status") == "done" or (w.get("status") == "failed" and (w.get("failure") or [None])[0] == "real_run_setup"):
                out.update({t: {**s, "wid": w["id"]} for t, s in (w.get("item_status") or {}).items()})
        return out

    def _open_items(self, skip=()):
        """P30 (D433): every done-when item whose builder did not set it built, with why ([] for a charter without item_checks).
        The no-errors gate is code's own (render-check): no builder owns it, and the audit gate and workable() decide it.
        Neither does a builder own an item a planned real run decides (_register refuses a builder that covers one): its
        receipt, Audit's reading of the output (P33), _real_run_pending and workable() decide it (review R1-1)."""
        if "item_checks" not in (self.goal or {}):
            return []
        states, out, by_run, tbc = self._item_states(), [], set(self._real_run_items()), self._tbc_blocked()
        states = {**states, **{t: {"status": "not_built", "reason": why} for t, why in self._parked_items().items()}}      # P52 (D468)
        for t in (self.goal or {}).get("done_when") or []:
            if t in skip:
                continue
            s = {"status": "blocked", "reason": tbc[t]} if t in tbc else \
                states.get(t) or {"status": "not_built", "reason": "no workflow built it"}      # beta fix b: the charter's fact
            if t not in tbc and (t in by_run or (self.goal["item_checks"].get(t) or {}).get("type") == "render-check"):
                continue
            if s["status"] == "blocked":      # beta fix d: the missing fact (an agent's field) and how to give it (code's text)
                out.append(f"done-when item {self._no(t)}: {t.rstrip('.')} blocked: needs {s['reason'].rstrip('.')}. "
                           "Send it as a follow-up to finish.")
            elif s["status"] != "built":
                out.append(f"done-when item {self._no(t)}: {t} ({s['status'].replace('_', ' ')}: {s['reason'] or 'no reason given'})")
        return out

    def _blocked_items(self):
        """P30 (D433, beta fix): the done-when items whose latest done owner set them blocked (always with a reason:
        _store_item_status keeps blocked only with one). They never hold back the planned real run; the run then ends
        "Done with open items", naming each with its reason (_open_items). The builder's field, never a word of a reply."""
        left = self._parked_items()      # P52 (D468): an item whose work is left unbuilt holds back nothing either
        if "item_checks" not in (self.goal or {}):
            return list(left)
        states, by_run = self._item_states(), set(self._real_run_items())     # review R3-1: a real-run item is decided
        tbc = self._tbc_blocked()                                             # by its receipt and Audit, never a builder
        return [t for t in self.goal.get("done_when") or []
                if t in tbc or t in left or (t not in by_run and (states.get(t) or {}).get("status") == "blocked")]

    def _tbc_blocked(self):
        """P30 (D433, beta fix b): {item text: fact} for each done-when item the latest audit marks TO_BE_CONFIRMED because
        the charter's to_be_confirmed (Identity's field) names it: it counts as blocked, its reason the entry's own fact
        field, never a word of a note. Never an item a planned real run decides (review R3-1)."""
        if "item_checks" not in (self.goal or {}) or not self.audits:
            return {}
        facts, by_run = {t["criterion"]: t["fact"] for t in self.goal.get("to_be_confirmed") or []}, set(self._real_run_items())
        return {r["criterion"]: facts[r["criterion"]] for r in self.audits[-1].get("results") or []
                if r.get("verdict") == "TO_BE_CONFIRMED" and r["criterion"] in facts and r["criterion"] not in by_run}

    def _stage_blocked(self):
        """P30 (D433, review R4-1): the blocked lines of each earlier stage of a design-document chain, kept when it was left
        (_next_stage), named by stage: _begin_stage resets the goal, audits and workflows, so the outcome reads them here.
        A follow-up continues the last stage only, so an earlier stage's line ends with "Start a new run with it to finish."
        in place of _open_items' own hint (review R5-3: code's fixed text, swapped as a suffix)."""
        hint = " Send it as a follow-up to finish."
        return [f"{a['stage'].upper()} {line[:-len(hint)] + ' Start a new run with it to finish.' if line.endswith(hint) else line}"
                for a in self.stage_archive if a.get("stage") != self.stage_kind for line in a.get("blocked") or []]

    def _chain_blocked(self):
        """P30 (D433, review R5-1): every blocked line a run's ending names when it writes the outcome itself: the earlier
        stages' (_stage_blocked) and the current stage's, archived when the chain left it; in a run of one output, the
        current goal's blocked items. Amended in D452 (P46, FR-40): first, each required real run that has not passed."""
        rr = self._real_run_open()
        if not self.stages:
            blocked = set(self._blocked_items())
            return rr + (self._open_items(skip=[t for t in (self.goal or {}).get("done_when") or [] if t not in blocked])
                         if blocked else [])
        return rr + self._stage_blocked() + [f"{a['stage'].upper()} {line}" for a in self.stage_archive
                                             if a.get("stage") == self.stage_kind for line in a.get("blocked") or [] if line not in rr]      # P55 (D471): named once

    def _chain_done(self, done, head="not every done-when item is built."):
        """P30 (D433, review R5-1): a chain ending's outcome: done as given while no blocked line is left, else "Done with
        open items: <head> Still not workable: <every blocked line>." (_deeds_finished, _stages_finished, _run_tpl_stage_end)."""
        lines = self._chain_blocked()
        return f"Done with open items: {head} Still not workable: {'; '.join(lines).rstrip('.')}." if lines else done

    def _run_item_check(self, text, chk, built, mech):
        """P30 (D433): {"pass": True|False|None (did not run), "evidence"} of one item's check on the latest build, with the
        runners the work atoms' checks use. Amended in P59 (D477): a result that did not run names its cause, "not_run":
        {"cause"[, "exit"]} (the codes of NOT_RUN)."""
        t, folder = chk.get("type"), self._out_dir() if self.folder else None
        try:
            if t == "real-run":      # decided by its real run's receipt (ran, exit 0, expect matched) and Audit's reading of
                ok = bool(self._real_run_receipt(text)[1])      # its output for this item (P33; review R1-4), never by a builder: the latest row (P54, D470)
                return {"pass": ok, "evidence": "its real run exited 0 and Audit passed its output" if ok else
                        "its real run did not pass"}
            if t == "render-check":
                if not mech.get("available"):
                    return {"pass": None, "evidence": f"the render check didn't run: {mech.get('note')}",
                            "not_run": {"cause": "no_browser"}}      # P59 (D477)
                probs = j2_check.problems(mech)
                return {"pass": not probs, "evidence": "; ".join(probs) or "the render check found no problem"}
            if folder and t == "test-passed":
                if not self.out.get("test_runner"):
                    return {"pass": None, "evidence": "this output's form names no test runner",
                            "not_run": {"cause": "no_test_runner"}}      # P59 (D477)
                tg = chk.get("target")
                rr = sandbox_rerun(folder, self.out["test_runner"], tg[0] if isinstance(tg, list) else tg, builder_timeout())
                return {"pass": rr["pass"], "evidence": rr["evidence"],
                        **({"not_run": self._rerun_cause(rr, folder)} if rr["pass"] is None else {})}      # P59 (D477)
            res = run_check(chk, folder or os.path.join(self.dir, "site"), built, self.doc)
            if res.get("pass") is None and t in ("tap-targets", "behavior-steps"):      # P59 (D477): a browser check that did not run
                return {**res, "not_run": {"cause": "no_browser"}}
            return res
        except Exception as e:  # noqa: BLE001  P54 (D470): whatever a check's target makes the runner raise, the check did not run
            return {"pass": None, "evidence": f"the check could not run: {e}"}

    def _item_check_gate(self, results, built, mech):
        """P30 (D433): an item Audit passed stays passed only when code ran its check and it passed; otherwise the row is
        BLOCKED_BY_EVIDENCE with code's evidence. Nothing for a charter without item_checks. Amended in P54 (D470): a check that
        did not pass is first read as its target was meant (repaired_checks), and then the repaired check decides; one whose
        target no build could pass (target_ok) cannot block: Audit's pass stands as PASS_WITH_WARNING. Amended in P59 (D477): a
        check that did not run (pass None) is told apart from one that failed: its note says "Code could not run", and its
        cause goes into mech["not_run"] under the row's id (mech is the object the audit keeps as "mechanical")."""
        checks = (self.goal or {}).get("item_checks")
        if checks is None:
            return
        pend = set(self._real_run_items(pending=True, own=True))      # P54 (D470): an older receipt waits for the run still to come
        for i, row in enumerate(results):
            chk = checks.get(row["criterion"])
            if not row["pass"]:
                continue
            res = self._run_item_check(row["criterion"], chk, built, mech) if chk else \
                {"pass": False, "evidence": "this item has no runnable check"}
            if chk and res.get("pass") is not True:      # P54 (D470)
                try:
                    fix, malformed = repaired_checks(chk, self.output), not target_ok(chk)
                except Exception:  # noqa: BLE001  it stays blocked
                    fix, malformed = [], False
                for c in fix:
                    self._event("validator", "item_check", f"{row['id']} item {row['item']}: target {chk.get('target')!r} read as {c['target']!r}")
                    res = self._run_item_check(row["criterion"], c, built, mech)
                    if res.get("pass") is not True:
                        break
                malformed = malformed and not fix
            else:
                malformed = False
            rec, good = self._real_run_receipt(row["criterion"]) if (malformed or res.get("pass") is True) and self._own_check(row["criterion"]) else (None, None)
            if rec and not good and row["criterion"] not in pend:      # P54 (D470, Q-4): one more condition, also when its own check passes
                said = (rec.get("audit") or {}).get(str(self._no(row["criterion"])), {}).get("evidence") or rec.get("evidence")
                res = {"pass": False, "evidence": f"{'code could not run its own check, and' if malformed else 'its own check passed, but'} the latest "
                                                  f"real run that checks it ({rec.get('workflow')}) did not pass: {said}"}
            elif malformed:
                results[i] = self._target_warning(row, chk)
                continue
            if res.get("pass") is True:
                continue
            ran = res.get("pass") is not None      # P59 (D477): None is a check that did not run, with its cause (check_error without one)
            if not ran:
                mech.setdefault("not_run", {})[row["id"]] = res.get("not_run") or {"cause": "check_error"}
            results[i] = {**row, "verdict": "BLOCKED_BY_EVIDENCE", "pass": False,
                          "note": f"Code {'ran' if ran else 'could not run'} this item's check ({(chk or {}).get('type', 'none')}): {res['evidence']}. "
                                  f"(Audit's own note: {row.get('note') or 'none'})"}
            self._event("validator", "item_check", f"{row['id']} item {row['item']}: {res['evidence']}")

    def _target_warning(self, row, chk):
        """P54 (D470): the row of an item Audit passed whose check code cannot run because of how it is written: a pass with a
        warning, said once per item and stage in the chat."""
        t = chk.get("type")
        expect = f", expect {chk.get('expect')!r}" if t in ("grep-count", "element-count") else ""
        said = (f"item {row['item']} ({row['criterion'].rstrip('.')}): code could not run this check because of how it is written: "
                f"{t}, target {chk.get('target')!r}{expect}; {TARGET_NEEDS[t]}. The pass rests on Audit's reading alone.")
        self._event("validator", "check_target", f"{row['id']} {said}")
        if (self.stage_kind, row["criterion"]) not in self.target_warned:
            self.target_warned.add((self.stage_kind, row["criterion"]))
            self.post("system", f"Passed with a warning: done-when {said}", warning=True)
        return {**row, "verdict": "PASS_WITH_WARNING", "note": f"Done-when {said} (Audit's own note: {row.get('note') or 'none'})"}

    def _atom_outputs(self, w, meta, attempt):
        """Every atom's human_output (the builder's words, checked by atom_human_problem, asked once more if bad, else
        written by code from the atom's expected output), then, for an atom whose checks passed, its agent_output."""
        self._store_item_status(w, meta)      # P30 (D433): the builder's status of each item it owns, a field
'''),
    Edit("P30", "j2.py", r'''        results, extras = self._audit_findings(r.get("findings") or r.get("results") or [], crit)
        forced = self._force_fail(results)
''', r'''        results, extras = self._audit_findings(r.get("findings") or r.get("results") or [], crit)
        self._item_check_gate(results, site, mech)      # P30 (D433): a PASS needs its item's check to pass, run by code
        forced = self._force_fail(results)
'''),
    Edit("P30", "j2.py", r'''        if self.audits and (fails := workable(self.audits[-1]) + self._real_run_pending()) and \
                (self.real_runs_done or self._real_run_pending()):    # step 7: workable only after an approved run passed
            self.outcome = (f"Done with open items: the real run {'did not pass' if self.real_runs_done else 'has not run'}."
                            f" Still not workable: {'; '.join(fails)}.")
''', r'''        rest = workable({**self.audits[-1], "accepted": list(self.audits[-1].get("accepted") or []) + self._blocked_items()}) \
            + self._real_run_pending() if self.audits else []      # beta fix: a blocked item is no real-run failure
        open_rr = self._real_run_open()      # P46 (D452, FR-40): never "Done:" while a required real run has not passed
        opened = self._stage_blocked() + (self._open_items() if self.audits else []) + self._parked_lines()      # P30 (D433), R4-1: earlier stages too; P52 (D468)
        if open_rr or opened or (rest and (self.real_runs_done or self._unchecked())):      # P59 (D477): never "Done:" while a check could not be run
            self.outcome = ("Done with open items: " + ("; ".join(open_rr) + "." if open_rr else "not every done-when item is built."
                                                        if opened else "not every done-when item passes.")
                            + (f" Still not workable: {'; '.join(rest + opened).rstrip('.')}." if rest + opened else ""))
'''),
    Edit("P30", "j2.py", r'''        fails = workable(self.audits[-1]) if self.audits else ["nothing has been checked"]
        fails = self.open_docs + fails + self._real_run_pending()
        if not fails:
            return self.out["done"]
        return f"Done with open items: shipped as is {why}. Still not workable: {'; '.join(fails)}."
''', r'''        fails = workable({**self.audits[-1], "accepted": list(self.audits[-1].get("accepted") or []) + self._blocked_items()}) \
            if self.audits else ["nothing has been checked"]      # beta fix (b): a blocked item is listed once, by _open_items
        fails = self.open_docs + fails + self._real_run_open() + self._stage_blocked() + self._open_items() + self._parked_lines()      # P30 (D433; D452); P52 (D468)
        if not fails:
            return self.out["done"]
        return f"Done with open items: shipped as is {why}. Still not workable: {'; '.join(fails).rstrip('.')}."      # beta fix d
'''),
    Edit("P30", "j2.py", r'''        if not fails and self._ask_real_run({}):     # step 7: the rest is workable, so the planned run is asked for now,
            return                                    # without waiting on Identity's done (runs/j2-20261114-123619)
''', r'''        held = workable({**last, "accepted": list(last.get("accepted") or []) + self._blocked_items()}) if last else fails
        if not held and self._real_run_next({}):     # step 7: the rest is workable, so the planned run runs now (D452:
            return                                    # unasked), without waiting on Identity's done (runs/j2-20261114-123619)
        if fails and not held and (blocked := self._blocked_items()) and not self._open_items(skip=blocked) \
                and not self._real_run_pending():
            # beta fix d (D433): everything else is built and passes, and what is left is blocked on what only the Requester
            # has: the run ends now, "Done with open items" naming each with its missing fact, with no retry, no Adaptation
            # and no second audit (it looped to Adaptation and then the same-failure limit question: run 8b10)
            self.post("system", "Everything else is built and passes. What is left is blocked, so no fix round is started.")
            return self._goal_done({"to_requester": "Everything else is built and passes. Still open: "
                                                    + "; ".join(self._open_items() or self._parked_lines())})
'''),      # beta fix (D433): an item its builder set blocked, with a reason, does not hold back the real run
    # beta fix (D433): a follow-up to a charter with to-be-confirmed facts takes J2_FIXES' change-request intake, so Identity can
    # take the fact and drop the entry (by default it went straight to Adaptation and the entry stayed). The trigger is the entry.
    # review R4-1 (D433): a stage left with blocked items (fix d ends it at once, then the chain moves on) keeps their lines, so the
    # run's outcome still names them (_stage_blocked); _begin_stage resets the goal, audits and workflows
    Edit("P30", "j2.py", '''        self.stage_archive.append({"stage": self.stage_kind, "goal": base, "audits": self.audits, "sections": self.sections})
''', '''        blocked = set(self._blocked_items())
        left = self._open_items(skip=[t for t in base.get("done_when") or [] if t not in blocked]) if blocked else []
        self.stage_archive.append({"stage": self.stage_kind, "goal": base, "audits": self.audits, "sections": self.sections,
                                   "workflows": [w["id"] for w in self.workflows],      # P54 (D470): a follow-up puts an earlier stage's aside
                                   **({"blocked": left} if left else {})})      # review R4-1 (D433)
'''),
    # ---- P55 (D471): a real run that did not pass in a stage that is not the last is named in the run's outcome
    Edit("P55", "j2.py", '''        self.save(f"stage-{self.stage_kind}.json", self.stage_archive[-1])
''', '''        if rr := self._real_run_open() + self._unchecked():      # P55 (D471): a required real run that has not passed leaves with the stage's blocked lines; P59 (D477): and what could not be checked
            self.stage_archive[-1]["blocked"] = rr + (self.stage_archive[-1].get("blocked") or [])
        self.save(f"stage-{self.stage_kind}.json", self.stage_archive[-1])
'''),
    Edit("P55", "j2.py", '''            self.post("system", f"The {self.out['noun']} is workable: every check passes.")
''', '''            rr = "; ".join(self._real_run_open() + self._unchecked()).rstrip(".")      # P55 (D471): workable is said only when every required real run passed; P59 (D477): and every check ran
            self.post("system", f"The {self.out['noun']} " + (f"has open items: {rr}." if rr else "is workable: every check passes."))
'''),
    Edit("P30", "j2.py", '''            elif self.fixes or self._change_applies():   # fix (b): a change request is checked at J2.a first
''', '''            elif self.fixes or self._change_applies() or self.goal.get("to_be_confirmed"):   # fix (b): a change request is
                # checked at J2.a first; beta fix (D433): always, while the charter waits on a fact only the Requester has
'''),
    Edit("P30", "j2.py", '''                         f"CURRENT CHARTER: {json.dumps(self.goal, ensure_ascii=False)}")
''', '''                         f"CURRENT CHARTER: {json.dumps(self.goal, ensure_ascii=False)}")
            if self.goal.get("to_be_confirmed"):      # beta fix (D433): the follow-up may give a fact the charter waits on
                feedback += ("\\nThe charter's to_be_confirmed lists facts only the Requester can give. If the change gives "
                             "one, put it in the charter and leave its entry out of to_be_confirmed; giving a fact is not a "
                             "new done-when item.")
'''),
    # review R5-2 (D433): a change intake whose charter leaves out only brief items the charter before it already left out (the
    # Requester answered then; drop_answer is not restored with a follow-up) does not ask the drop question again
    Edit("P30", "j2.py", '''        if ok and dropped and not self.drop_answer:
''', '''        if ok and dropped and not self.drop_answer and not (      # review R5-2: a follow-up keeps the Requester's answer
                change and set(dropped) <= {str(d) for d in old.get("dropped_from_brief") or []}):
'''),
    # review R5-5 (D433): a change intake whose charter has no to_be_confirmed key keeps the old entries of items still in the
    # charter, so a follow-up that does not give the fact never loses its entry; the key present (even []) is Identity's answer
    Edit("P30", "j2.py", '''        goal["to_be_confirmed"] = self._tbc(goal.get("to_be_confirmed"), goal.get("done_when") or [])
''', '''        goal["to_be_confirmed"] = self._tbc(goal.get("to_be_confirmed"), goal.get("done_when") or [], keep=[
            t for t in (self.goal or {}).get("to_be_confirmed") or [] if t["criterion"] in goal["done_when"]]
            if change and "to_be_confirmed" not in goal else ())      # review R5-5: an absent key is no answer
'''),
    # review R5-1 (D433): the chain endings that write their own outcome (a send deed last, the stage gate's "leave out", a run
    # template's partial stage) name every stage's blocked lines too (_chain_done), never "Done:" with one left
    Edit("P30", "j2.py", '''        self.outcome = f"Done with open items: {words}" if any(x["pass"] is False or x.get("status") != "done" for x in self.deed_log) \\
            else f"{base} {words}"
''', '''        failed = any(x["pass"] is False or x.get("status") != "done" for x in self.deed_log)
        self.outcome = self._chain_done(f"Done with open items: {words}" if failed else f"{base} {words}",
                                        words if failed else f"not every done-when item is built. {words}")      # review R5-1
'''),
    Edit("P30", "j2.py", '''        self.outcome = ("Done: the design documents are workable. Every done-when item, rubric item and necessary condition "
                        "passes in each." if len(self.docset) > 1 else self.out["done"])
        self.turn = None
''', '''        self.outcome = self._chain_done("Done: the design documents are workable. Every done-when item, rubric item and "
                                        "necessary condition passes in each." if len(self.docset) > 1 else self.out["done"])
        self.turn = None      # review R5-1: a stage's blocked item is named
'''),
    Edit("P30", "j2.py", '''        self.outcome = (f"Done: the selected workflows of run template {t['name']} are built ({len(t['selected'])} of "
                        f"{t['total']}); what was not selected is not built.")
''', '''        done = (f"the selected workflows of run template {t['name']} are built ({len(t['selected'])} of {t['total']}); "
                "what was not selected is not built.")
        self.outcome = self._chain_done(f"Done: {done}", done)      # review R5-1: a stage's blocked item is named
'''),
    # review R6-1 (D433): the stage gate's "finish as it is" names the earlier stages' blocked lines too (the stage not yet
    # started is not archived, so only theirs show)
    Edit("P30", "j2.py", '''            self.outcome = f"Done with open items: finished as it is on the Requester's decision. Not made: {left}."
''', '''            lines = self._chain_blocked()      # review R6-1
            self.outcome = (f"Done with open items: finished as it is on the Requester's decision. Not made: {left}."
                            + (f" Still not workable: {'; '.join(lines).rstrip('.')}." if lines else ""))
'''),
    # ---- P31 (D434): a failed dry run goes back to the build; only RUN <code> or Don't run answers the real-run question
    Edit("P31", "j2.py", r'''        at, crit = self._item_at(), (self.goal or {}).get("done_when") or []
        return [crit[at[n] - 1] for w in self.workflows if w.get("real_run")
                and not (pending and w["id"] in self.real_runs_done)
                for n in w["real_run"].get("checks") or [] if n in at and at[n] <= len(crit)]
''', r'''        # P54 (D470), from P31 (D434): pending, a real run is still to come for the item: a workflow that checks it can still run
        # and has no receipt (an older receipt does not end it, or the replacement's run would never start), or the item has none
        # at all. An item with a check of its own is left out unless own: it stays workable, open and blocked like any item, so
        # the real run starts only once that check passes.
        at, crit = self._item_at(), (self.goal or {}).get("done_when") or []
        left = self._parked_items()      # P52 (D468): a real run left unbuilt is not waited for
        rows = self._real_rows() if pending else []
        ran, got = {x.get("workflow") for x in rows}, {as_int(c) for x in rows for c in x.get("checks") or []}
        to_come = lambda w, n: not self._is_parked(w) and (
            n not in got or (w["id"] not in ran and w.get("status") in ("registered", "held", "running", "done")))      # P52 (D468): nor one whose item stands on its own check
        out = [crit[at[n] - 1] for w in self.workflows if w.get("real_run")
               for n in w["real_run"].get("checks") or [] if n in at and at[n] <= len(crit) and crit[at[n] - 1] not in left and (not pending or to_come(w, n))]
        return [x for x in out if own or not self._own_check(x)]
'''),
    # beta fix (D434): a real-run folder written ~/x is the folder it names: absolute, named in the brief as ~/x or written out
    Edit("P31", "j2.py", r'''def _repo_root():
''', r'''def home_expanded(rr):
    """P31 (D434, beta fix): rr with "~" and "~/..." in its folder, reads and command arguments (the value after "=" too)
    written out as the home folder (os.path.expanduser): a brief says ~/x, and no shell expands it when code runs the
    command. Anything else, and anything not a string, is left for real_run_problems to judge."""
    if not isinstance(rr, dict):
        return rr
    ex = lambda v: os.path.expanduser(v) if isinstance(v, str) and (v == "~" or v.startswith("~/")) else v

    def arg(x):
        k, eq, v = x.partition("=") if isinstance(x, str) and "=" in x else ("", "", x)
        return k + eq + ex(v)
    return {**rr, "folder": ex(rr.get("folder")),
            **({"reads": [ex(x) for x in rr["reads"]]} if isinstance(rr.get("reads"), list) else {}),
            **({"command": [arg(x) for x in rr["command"]]} if isinstance(rr.get("command"), list) else {})}


def home_tilde(f):
    """P31 (D434, beta fix): f under the home folder written ~/..., as a brief writes it (f itself otherwise)."""
    h = os.path.expanduser("~").rstrip("/")
    return "~" + f[len(h):] if h and (f == h or f.startswith(h + "/")) else f


def named_whole(g, source):
    """P31 (D434), amended in D448: source (squashed) names the path g whole: no path character just before it, and after
    it (a "/" allowed) the end, a space whose next word does not go on with a "/", a closing mark, or a sentence's end.
    source may be a list of texts (_fact_source(pieces=True)): then g is named whole in one of them (review R1-1)."""
    pat = (r"(?<![\w.~/\\-])" + re.escape(squash(g).rstrip("/"))
           + r"/?(?=$|\s(?![^\s/~]\S*/)|[,;:)'\"`]|[.?!]+(?:\s|$))")
    return any(re.search(pat, s) for s in ([source] if isinstance(source, str) else source))


def _repo_root():
'''),
    Edit("P31", "j2.py", r'''    out, cmd, folder, reads = [], rr.get("command"), rr.get("folder"), rr.get("reads") or []
''', r'''    rr = home_expanded(rr)      # P31 (D434, beta fix): ~/x is the folder it names (absolute; named in the brief either way)
    at_fields = [] if at_fields is None else at_fields      # P52 (D468): a problem names its own field, folder or reads
    out, cmd, folder, reads = [], rr.get("command"), rr.get("folder"), rr.get("reads") or []
'''),
    Edit("P31", "j2.py", r'''        if not re.search(re.escape(squash(f).rstrip("/")) + r"/?(?=$|[\s,;:)'\"]|\.(?:\s|$))", source):
''', r'''        if not real_run_named(f, source):      # P31 (D434, beta fix; D448: named whole): ~/x too; P65 (D484): or the folder holding a named path
'''),
    Edit("P31", "j2.py", r'''            if w.get("real_run") is not None:      # step 7: checked here, asked for when the deliverable is workable
''', r'''            if w.get("real_run") is not None:      # step 7: checked here, asked for when the deliverable is workable
                w["real_run"] = home_expanded(w["real_run"])      # P31 (D434, beta fix): stored and run written out
'''),
    # ---- P33 (D436): Audit reads an approved real run's output against the brief; exit 0 alone never passes an item
    Edit("P33", "j2.py", r'''    def _send_args(self, atom):
''', r'''    def _judge_real_run(self, w, res, diff, items, extra=None):
        """P33 (D436): one Audit call reads a real run's output (exit 0) and what it did to its folder (diff, D452) against
        the Requester's brief, for the items the run decides. {item text: (passed, evidence)}: PASS with evidence passes;
        anything else, or no finding, does not. Code reads only the verdict field, never the words. A plain call: budget
        and dollar accounting count it like any."""
        rr = w["real_run"]      # P49 (D464, the owner's yes of 2026-11-27): Audit is also shown the result file and writes the summary
        r = self.call("audit", '{"say": str, "findings": [{"item": int, "verdict": "PASS"|"NEEDS_REVISION", "evidence": str '
                               '(one line: what in the output, the folder changes or the result file shows it)}] (exactly one per item), '
                               '"summary": str (3 to 5 short plain lines for the Requester on what the result says)}',
                      f"REQUESTER'S BRIEF: {self.request}\n"
                      f"ITEMS THIS REAL RUN DECIDES: {json.dumps([{'item': self._no(t), 'criterion': t} for t in items], ensure_ascii=False)}\n"
                      f"COMMAND: {shlex.join(rr['command'])}\n"
                      f"WHAT THE RUN DID TO THE FOLDER: {json.dumps({k: diff.get(k) or [] for k in ('created', 'changed', 'deleted')}, ensure_ascii=False)}\n"
                      f"ITS RESULT FILE (by code): {j2_runout.audit_result_line(self.dir, extra)}\n"      # P49 (D464)
                      f"ITS OUTPUT (the end, by code): {res.get('output') or '(no output)'}\n"
                      "Judge each item only from this output, what the run did to the folder and the result file, against the "
                      "brief: PASS only when they show the item done; say what shows it.\n"
                      + (f"Item(s) {', '.join(str(self._no(t)) for t in items if self._own_check(t))} also have a check of their own, and code "
                         "runs that check separately: for them, judge only whether the output shows the run did what it is for "
                         f"({rr.get('why')}).\n" if any(map(self._own_check, items)) else "") +      # P54 (D470)
                      "Then write the summary: 3 to 5 short plain lines for the Requester on what the result says (what is in "
                      "it, the numbers that matter, what needs attention), from the result file and the output only. If the "
                      'result is partial, cut short or not what the brief asked for, the summary says "partial" or "failed" in '
                      "plain words. Do not copy long passages of the result.",
                      lambda: json.dumps({"say": "Read the real run's output.", "findings": [
                          {"item": self._no(t), "verdict": "PASS", "evidence": "mock: the output was read"} for t in items],
                          "summary": "mock: the result was read"}))
        self._real_run_said = r.get("summary") if isinstance(r, dict) else None      # P49 (D464): Audit's summary, for the record
        got = {as_int(f.get("item")): f for f in (r.get("findings") if isinstance(r, dict) else None) or [] if isinstance(f, dict)}
        out = {}
        for t in items:
            f = got.get(self._no(t))
            ev = str((f or {}).get("evidence") or "").strip()
            out[t] = (f is not None and f.get("verdict") == "PASS" and bool(ev),
                      ev or ("Audit filed no finding" if f is None else "Audit gave no evidence"))
        return out

    def _send_args(self, atom):
'''),
    # ---- P34 (D437): a build's output holds only what was built; the CLI's .claude folder is removed and never copied
    Edit("P34", "j2.py", '''        after = file_states(self.dir)
''', '''        shutil.rmtree(os.path.join(tools["cwd"], ".claude"), ignore_errors=True)      # P34 (D437): the Claude CLI's own folder (its cwd is the output folder), whatever it holds
        after = file_states(self.dir)
'''),
    Edit("P34", "j2.py", '''            shutil.copytree(d, os.path.join(self.dir, "site"), dirs_exist_ok=True)
''', '''            shutil.copytree(d, os.path.join(self.dir, "site"), dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns(".claude"))      # P34 (D437)
'''),
    # ---- P35 (D438): a real run states what it creates, changes and deletes; the dry run must match it and leave read-only folders alone
    Edit("P35", "j2.py", r'''def real_run_problems(rr, source, runner, run_dir):
''', r'''EXPECT_KEYS = ("created", "changed", "deleted")      # P35 (D438): a real run's expected result, by kind
REAL_RUN_EXPECT_RULE = ('\nREAL RUN EXPECT: the real_run also carries "expect": {"created": [file paths or globs], "changed": [...], '
                        '"deleted": [...]}, each relative to folder, naming files, never a folder (pdf/a.pdf or pdf/*, not pdf/ '
                        'or ./a.pdf): exactly what running it on the folder creates, changes and deletes (an empty list: nothing '
                        'of that kind). An output the command names: by exact path, never by glob; a glob only for names not known beforehand. '      # D466
                        'Code compares the result after the run, and a difference fails the items it checks.')      # D452


def real_run_expect_problems(rr):
    """P35 (D438): why a planned real run's "expect" is not usable ([] when it is): exactly the three lists of EXPECT_KEYS,
    each of non-empty relative file paths or globs (no absolute path, no .., no leading ./, no trailing / that names a
    folder: the run's diff lists file paths, so such a glob never matches; review R1-8), not all empty. Structure only."""
    ex = rr.get("expect")
    if ex is None:
        return ['real_run expect is missing: say what running it does to folder, {"created": [...], "changed": [...], '
                '"deleted": [...]}, each a list of file paths or globs relative to folder']
    if not isinstance(ex, dict) or set(ex) != set(EXPECT_KEYS):
        return ['real_run expect must be exactly {"created": [...], "changed": [...], "deleted": [...]}']
    out = [f"real_run expect {k} must be a list of non-empty file paths or globs relative to folder (no absolute path, "
           "no .., no leading ./, no trailing / naming a folder)"
           for k in EXPECT_KEYS if not (isinstance(ex[k], list) and all(
               isinstance(g, str) and g.strip() and not os.path.isabs(g) and ".." not in re.split(r"[/\\]", g)
               and not g.startswith(("./", ".\\")) and not g.endswith(("/", "\\")) for g in ex[k]))]
    if not out and not any(ex.values()):
        out.append("real_run expect lists nothing: a real run that creates, changes and deletes nothing has nothing to run")
    return out


def expect_mismatch(expect, diff):
    """P35 (D438): "" when a run's created/changed/deleted paths (diff) match expect, else what differs, sorted: per kind, a
    glob no path matched ("expected <glob>, got none") and a path no glob matched ("unexpected <path>"). An empty list
    means nothing of that kind. fnmatchcase: "*" also matches across "/"."""
    from fnmatch import fnmatchcase
    out = []
    for k in EXPECT_KEYS:
        globs, got = sorted(expect.get(k) or []), sorted(diff.get(k) or [])
        out += [f"{k}: expected {g}, got none" for g in globs if not any(fnmatchcase(p, g) for p in got)]
        out += [f"{k}: unexpected {p}" for p in got if not any(fnmatchcase(p, g) for g in globs)]
    return "; ".join(out)


def real_run_problems(rr, source, runner, run_dir, at_fields=None):
'''),
    Edit("P35", "j2.py", r'''                checks = w["real_run"].get("checks") or []
''', r'''                if bad := real_run_expect_problems(w["real_run"]):      # P35 (D438): what it will create, change and delete
                    refused.append(self._reject(name, "; ".join(bad), ("real_run_expect",)))
                    continue
                checks = w["real_run"].get("checks") or []
'''),
    Edit("P35", "j2.py", '''for k in ("command", "folder", "reads", "why")}
''', '''for k in ("command", "folder", "reads", "why", "expect")}      # P35 (D438)
'''),
    Edit("P35", "j2.py", r'''                self.ATOM_RULES += "\n" + (j2_types.builder_tools().get("real_run") or "")
''', r'''                self.ATOM_RULES += "\n" + (j2_types.builder_tools().get("real_run") or "") + REAL_RUN_EXPECT_RULE      # P35 (D438)
'''),
    # ---- P41 (D446): a script gets only PATH, HOME, USER, LOGNAME, SHELL, TZ, TERM, locale and temp folder, plus what its plan states; secrets go by file path
    Edit("P41", "j2.py", r'''def real_run(out_dir, rr, timeout):
''', r'''ENV_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\Z")      # P41 (D446): a variable name a plan may give a script
SCRIPT_ENV_RULE = (" Scripts run with only PATH, HOME, USER, LOGNAME, SHELL, TZ, TERM, locale and temp-folder variables (the "
                   "test's rerun too); any other variable a script needs must be named in the real run's settings (secrets as "
                   "secret_files).")      # P41 (D446): the tools builder, beside its test runner
REAL_RUN_ENV_RULE = ('\nREAL RUN ENVIRONMENT: the script gets only PATH, HOME, USER, LOGNAME, SHELL, TZ, TERM, the language and '
                     'the temp folder. When it needs '
                     'more, the real_run also carries "settings": {"NAME": "value"} (plain values the receipt keeps; never a '
                     'password, key or token; never a name that changes how a '
                     'program starts, such as LD_*, DYLD_*, NODE_OPTIONS, PYTHONSTARTUP, PYTHONPATH, PERL5OPT, RUBYOPT) and '
                     '"secret_files": {"NAME": "/absolute/path"} (a file holding a secret that the Requester named in the brief '
                     'or an answer; the script gets NAME=<path> and reads the file itself; never a sign-in folder of Claude, '
                     'Codex or gh, nor the app\'s data). If the brief needs a secret and names no file, ask the Requester for '
                     'one. Leave both out when the script needs nothing.')      # D452: no placeholder sentence


def real_run_env_fields(rr):
    """P41 (D446): what _register stores of a checked real run: its settings and secret_files (~ written out and links
    resolved, so the env and srt's allowRead name the real file), each only when stated."""
    out = {"settings": dict(rr.get("settings") or {}),
           "secret_files": {n: os.path.realpath(os.path.expanduser(p)) for n, p in (rr.get("secret_files") or {}).items()}}
    return {k: v for k, v in out.items() if v}


def _self_and_parents(p):
    """P41 (D446): p, then each folder above it, up to the root."""
    while True:
        yield p
        if os.path.dirname(p) == p:
            return
        p = os.path.dirname(p)


def real_run_env_problems(rr, source, run_dir):
    """P41 (D446): why a planned real run's settings and secret_files are not usable ([] when usable or absent). Structure
    only: each a {name: string} object; names match ENV_NAME, are no llm.RUN_PASS_NAMES name (upper-case compare), not a
    llm.RUN_LOADER_NAMES guardrail name (llm.is_loader_name: a fixed list, not a secret detector) and not in both; no NUL,
    CR or LF in a value (a format check: values are never scanned); a secret file, ~ written out, is absolute, named in the brief or the Requester's
    answers (real_run_problems' rule), an existing file once resolved, and not in the repo, the run folder or a
    llm.login_homes() location."""
    out, maps, base = [], {}, {n.upper() for n in llm.RUN_PASS_NAMES}
    for key in ("settings", "secret_files"):
        m = rr.get(key)
        if m is None:
            continue
        if not (isinstance(m, dict) and all(isinstance(k, str) and isinstance(v, str) for k, v in m.items())):
            out.append(f'real_run {key} must be an object of strings, {{"NAME": "..."}}')
            continue
        maps[key] = m
        for n, v in m.items():
            if not ENV_NAME.match(n):
                out.append(f"real_run {key} name {n!r} is not a variable name (letters, digits and _, not starting with a digit)")
            elif n.upper() in base:
                out.append(f"real_run may not set {n}: the script already gets it")
            elif llm.is_loader_name(n):
                out.append(f"real_run may not set {n}: it changes how a program starts or where it connects (a fixed guardrail list)")
            if "\0" in v:
                out.append(f"real_run {key} {n} holds a NUL character")
            if "\r" in v or "\n" in v:      # a value is one line (the receipt and the env keep it whole)
                out.append(f"real_run {key} {n} holds a line break")
    out += [f"real_run names {n} in both settings and secret_files" for n in sorted(
        {n.upper() for n in maps.get("settings", {})} & {n.upper() for n in maps.get("secret_files", {})})]
    # by file identity, not by name: a case variant names the same file on a case-insensitive disk (macOS, Windows)
    locked = [os.stat(x) for x in llm.login_homes() + [_repo_root(), run_dir] if os.path.exists(x)]
    for n, f in maps.get("secret_files", {}).items():
        p = os.path.expanduser(f) if f == "~" or f.startswith("~/") else f
        if "\0" in p:
            continue
        if not os.path.isabs(p):
            out.append(f"real_run secret file {f!r} must be an absolute path")
            continue
        # named whole, as real_run_problems names a folder (named_whole, D448)
        if not any(named_whole(g, source) for g in {p, home_tilde(p)}):
            out.append(f"real_run secret file {f} is not named in the brief or the Requester's answers: ask for it")
        r = os.path.realpath(p)
        if not os.path.isfile(r):
            out.append(f"real_run secret file {f} is not an existing file")
        elif any(os.path.samestat(os.stat(q), s) for q in _self_and_parents(r) for s in locked):
            out.append(f"real_run secret file {f} may not be in a sign-in folder of Claude, Codex or gh, the app's data, "
                       "the repo or the run folder")
    return out


def real_run(out_dir, rr, timeout, capture=None):      # P49 (D464): capture, a dict, is given all it printed (stdout, stderr)
'''),
    Edit("P41", "j2.py", r'''        argv = shlex.split(cmd) + ["-s", conf, "-c", shlex.join(rr["command"])] if cmd else list(rr["command"])
        p = subprocess.run(argv, cwd=out_dir, capture_output=True, text=True, timeout=timeout)
''', r'''        extra = {**(rr.get("settings") or {}), **(rr.get("secret_files") or {})}      # P41 (D446): only what the plan states
        if cmd:      # P96 (D571): llm's launch: under srt the names reach the script, never srt (`env NAME=value` in the -c string, on Windows a sidecar)
            launch = llm.sandbox_launch(cmd, conf, argv0, extra, cwd=folder, scratch=os.path.dirname(out_dir))
            sidecars += launch.cleanup
            if launch.refused:
                return {"ran": False, "exit": None, "sha256": shas, "evidence": f"not run: {launch.refused}"}
            argv, penv = launch.argv, launch.env
        else:
            argv, penv = argv0, llm.run_env(extra)      # P41 (D446): a clean environment
        p = subprocess.run(argv, cwd=folder, capture_output=True, text=True, timeout=timeout,      # P48 (D463): the plan's folder
                           env=penv)
        if cmd and (why := llm.launch_failure(p.returncode, p.stderr or "")):      # P96 (D571): the sandbox could not start: the program never ran, nothing failed
            return {"ran": False, "exit": None, "sha256": shas, "evidence": f"not run: the sandbox could not start: {why}"}
'''),
    Edit("P41", "j2.py", r'''                       "filesystem": {"denyRead": ["~"], "allowRead": [out_dir, folder] + reads, "allowWrite": [folder],
''', r'''                       "filesystem": {"denyRead": ["~"], "allowRead": [out_dir, folder] + reads
                                      + list((rr.get("secret_files") or {}).values()),      # P41 (D446): the secret files' paths
                                      "allowWrite": [folder],
'''),
    Edit("P41", "j2.py", r'''        run_argv = shlex.split(cmd) + ["-s", conf, "-c", shlex.join(argv)] if cmd else argv
        p = subprocess.run(run_argv, cwd=copy, capture_output=True, text=True, timeout=timeout)
''', r'''        if cmd:      # P96 (D571): llm's launch, and a sandbox that could not start is a test that could not be started, not a test that failed
            launch = llm.sandbox_launch(cmd, conf, as_run, None, cwd=copy, scratch=parent)
            sidecars += launch.cleanup
            if launch.refused:
                return {"pass": None, "exit": None, "sha256": sha, "not_run": "could_not_start", "evidence": f"the sandbox could not start: {launch.refused}"}
            run_argv, penv = launch.argv, launch.env
        else:
            run_argv, penv = as_run, llm.run_env()
        p = subprocess.run(run_argv, cwd=copy, capture_output=True, text=True, timeout=timeout,
                           env=penv)      # P41 (D446): the test rerun gets the base only
        if cmd and (why := llm.launch_failure(p.returncode, p.stderr or "")):      # P96 (D571)
            return {"pass": None, "exit": None, "sha256": sha, "not_run": "could_not_start", "evidence": f"the sandbox could not start: {why}"}
'''),
    Edit("P41", "j2.py", r'''                wf["real_run"]["checks"] = [as_int(i) for i in checks]
''', r'''                wf["real_run"]["checks"] = [as_int(i) for i in checks]
                if bad := real_run_env_problems(w["real_run"], self._fact_source(pieces=True), self.dir):      # P41 (D446; D448)
                    refused.append(self._reject(name, "; ".join(bad), ("real_run_env",)))
                    continue
                wf["real_run"].update(real_run_env_fields(w["real_run"]))      # P41 (D446): stored only when stated
'''),
    Edit("P41", "j2.py", r'''                self.ATOM_RULES += "\n" + (j2_types.builder_tools().get("real_run") or "") + REAL_RUN_EXPECT_RULE      # P35 (D438)
''', r'''                self.ATOM_RULES += "\n" + (j2_types.builder_tools().get("real_run") or "") + REAL_RUN_EXPECT_RULE      # P35 (D438)
                self.ATOM_RULES += REAL_RUN_ENV_RULE      # P41 (D446)
'''),
    # ---- P42 (D447): a build with a requirements.txt gets an environment of its own (Sutra's engine/runenv.py), installed only
    # after RUN <code> (with P41's clean environment, D446); the test rerun, the dry run and the real run use its python, never another; a real-run receipt keeps the
    # end of stdout and of stderr. Every edit sits beside P30 to P35's text and splits none of it: the functions that run a
    # command (real_run, sandbox_rerun) look the environment up themselves from the built folder, so no call line changes.
    Edit("P42", "j2.py", r'''from . import j2_rules
''', r'''from . import j2_rules
from . import runenv as j2_runenv      # P42 (D447): Sutra's copy of J2's j2_runenv.py, the environment a built script runs in
'''),
    Edit("P42", "j2.py", r'''def sandbox_settings(folder):
    """The sandbox runtime's settings for one test rerun: no network, nothing in the home folder readable but the
    folder, writes only in the folder."""
    return {"network": {"allowedDomains": [], "deniedDomains": []},
            "filesystem": {"denyRead": ["~"], "allowRead": [folder], "allowWrite": [folder],
                           "denyWrite": list(SANDBOX_DENY_WRITE)}}
''', r'''def sandbox_settings(folder, reads=()):
    """The sandbox runtime's settings for one test rerun: no network, nothing in the home folder readable but the
    folder (and reads, P42: the environment its python comes from), writes only in the folder."""
    return {"network": {"allowedDomains": [], "deniedDomains": []},
            "filesystem": {"denyRead": ["~"], "allowRead": [folder] + list(reads), "allowWrite": [folder],
                           "denyWrite": list(SANDBOX_DENY_WRITE)}}


def run_command(command, env):
    """P42 (D447): a command as code runs it: with an environment (j2_runenv.plan, ready), its python in place of the
    form's python; without one, as written."""
    return [env["python"]] + list(command[1:]) if env and j2_runenv.is_python(command[0]) else list(command)


def env_missing(env):
    """P42 (D447): why a built folder's commands can't run yet ("" when they can): it has a requirements.txt whose
    environment is not installed. Code never runs them with another python."""
    if not env or env["ready"]:
        return ""
    return "its packages are not installed" + (f" ({env['problem']})" if env["problem"] else " yet")
'''),
    Edit("P42", "j2.py", r'''    fd, conf = tempfile.mkstemp(prefix=".realrun-", suffix=".json", dir=os.path.dirname(out_dir))
''', r'''    env = j2_runenv.plan(out_dir)      # P42 (D447): the built folder's environment (its requirements.txt), when it has one
    if env_missing(env):      # never with another python
        return {"ran": False, "exit": None, "sha256": shas, "evidence": "not run: " + env_missing(env)}
    if not os.path.isdir(folder):      # P48 (D463): it runs there, so a folder gone since the plan is not run, never an error
        return {"ran": False, "exit": None, "sha256": shas, "evidence": f"not run: its folder {folder} is not a folder"}
    if env:      # its python runs the command, and the sandbox may read it (P41's lines below take both from here)
        rr, reads = {**rr, "command": run_command(rr["command"], env)}, reads + list(env.get("reads") or [])
    # P48 (D463, D466): what runs: each built file (shas' names) by its absolute path, but never an output the plan's expect
    # names; sha256, evidence and the receipt keep rr["command"] as planned
    # ponytail: expect's literal paths only; a glob ("*.json") would also leave a built input or the script unresolved
    ex = rr.get("expect") or {}
    outputs = {os.path.normpath(x) for k in EXPECT_KEYS for x in ex.get(k) or []}
    built = [x for x in shas if os.path.normpath(x) not in outputs]
    for x in built:      # D466: the same name on another file in the plan's folder: code does not guess which one is meant
        p = os.path.join(folder, x)
        if not os.path.isfile(p):
            continue
        try:
            with open(p, "rb") as f:
                same = hashlib.sha256(f.read()).hexdigest() == shas[x]
        except OSError as e:
            return {"ran": False, "exit": None, "sha256": shas, "evidence": f"not run: {e.strerror or e} for {p}"}
        if not same:
            return {"ran": False, "exit": None, "sha256": shas, "evidence": f"not run: {x} exists in both the build folder and "
                    "the plan folder with different contents; the plan must name which one"}
    argv0 = rr["command"][:1] + [os.path.join(out_dir, x) if x in built else x for x in rr["command"][1:]]
    fd, conf = tempfile.mkstemp(prefix=".realrun-", suffix=".json", dir=os.path.dirname(out_dir))
'''),
    Edit("P42", "j2.py", r'''        return {"ran": True, "exit": p.returncode, "output": out, "seconds": round(time.time() - t0, 2), "sha256": shas,
                "evidence": f"{shlex.join(rr['command'])} exited {p.returncode} {where} ({last[:160]})"}
''', r'''        return {"ran": True, "exit": p.returncode, "output": out, "stdout": j2_runenv.tail(p.stdout),      # P42 (D447): the end
                "stderr": j2_runenv.tail(p.stderr), **({"env": j2_runenv.facts(env)} if env else {}),      # of each, and its python
                "seconds": round(time.time() - t0, 2), "sha256": shas,
                "evidence": f"{shlex.join(rr['command'])} exited {p.returncode} {where} ({last[:160]})"}
    except OSError as e:      # P48 (D463): a folder it cannot start in (no permission) is not run, as a missing one
        return {"ran": False, "exit": None, "sha256": shas, "evidence": f"not run: {e.strerror or e} for {folder}"}
'''),
    Edit("P42", "j2.py", r'''    argv = [str(x).replace("{target}", os.path.relpath(path, os.path.realpath(folder))) for x in runner]
''', r'''    argv = [str(x).replace("{target}", os.path.relpath(path, os.path.realpath(folder))) for x in runner]
    env = j2_runenv.plan(folder)      # P42 (D447): the folder's environment (its requirements.txt), when it has one
    if env_missing(env):      # never with another python
        return {"pass": None, "exit": None, "sha256": sha, "not_run": "env_not_installed",      # P59 (D477): a result that did not run names its cause
                "evidence": "the test was not rerun: " + env_missing(env)}
    as_run = run_command(argv, env)
'''),
    Edit("P42", "j2.py", r'''            json.dump(sandbox_settings(copy), f)
''', r'''            json.dump(sandbox_settings(copy, (env or {}).get("reads") or ()), f)
'''),
    Edit("P42", "j2.py", r'''        self.real_runs_done = {}     # step 7: workflow id -> True when its real run exited 0 and matched its expect (D452)
''', r'''        self.env_why = {}            # P42 (D447): requirements.txt hash -> why its environment was not made (declined, the install failed)
        self.real_runs_done = {}     # step 7: workflow id -> True when its real run exited 0 and matched its expect (D452)
'''),
    Edit("P42", "j2.py", r'''
    def _real_run_note(self):
''', r'''
    def _run_env(self):
        """P42 (D447): the environment the built folder's commands run in. (None, "") without a requirements.txt: the
        form's own python runs them. (the environment, "") once it is installed. (None, why) while it is not: nothing of
        the build is run."""
        p = j2_runenv.plan(self._out_dir())
        if not p or p["ready"]:
            return p, ""
        why = self.env_why.get(p["hash"]) or p["problem"]
        return None, "its packages are not installed" + (": " + why if why else " yet")

    def _env_stops_real_run(self, w, rr):
        """P42 (D447): before the real run. A real run whose packages are not installed, or whose script imports a module
        that does not resolve in the python that runs it (only looked up, nothing is run), is a build failure (P46's
        _real_run_back: never a question): True. Else False; with an environment, one info line names its packages."""
        env, why = self._run_env()
        if why:
            return self._real_run_back(w, why)
        script = j2_runenv.script_of(rr["command"], self._out_dir()) if j2_runenv.is_python(rr["command"][0]) else None
        missing = (j2_runenv.missing_imports(run_command(rr["command"], env)[0], script) if script else None) or []
        if missing:
            return self._real_run_back(
                w, f"{os.path.basename(script)} imports {and_list(missing)}, not installed in the Python that runs it: "
                   "name each one's PyPI package in requirements.txt with its exact version (name==1.2.3, one per "
                   "line), or take the import out")
        if env:
            self.post("system", f"{w['id']}'s real run uses packages installed in an environment of its own (Python "
                                f"{env.get('python_version')}): {', '.join(env['packages']) or 'none'}.", real_run=w["id"])
        return False

    def _env_install(self, w, cwd):
        """P42 (D447; D452: with no question): a build whose requirements.txt has no installed environment yet gets one here,
        before its checks: runenv.install, PyPI only (with the sandbox on, the network is open to PyPI for this step alone),
        with D446's clean environment. One info line names the packages and where they go; an env_install receipt (the
        interpreter, the requirements hash, the installed versions, the exit code and the end of the output) goes to
        receipts.jsonl. "" when there is nothing to install (no requirements.txt, one that names no package (P57: one row
        says so), installed, failed before in this run, or it can't be made) or it installed; else the evidence for the
        builder (pip's error), and that requirements hash is not installed again in this run (env_why)."""
        p = j2_runenv.plan(cwd)
        if not p:
            self._env_skip(w, cwd)      # P57 (D474)
            return ""
        if p["ready"] or p["problem"] or p["hash"] in self.env_why:
            return ""
        res = j2_runenv.install(p, max(builder_timeout(), 600), llm.sandbox_cmd() if sandbox_on() else None,
                                env=llm.run_env())      # D446: pip and a package's own build code get the clean base only
        # P59 (D477): pip exits 1 for a pin that does not exist and for a network fault alike, so its output is read here, once,
        # for fixed markers, and the receipt keeps the answer as a field: every later reader uses the field. A bad pin only with
        # a marker of PIP_NO_SUCH_PIN and no sign of a network problem (PIP_NETWORK): without a network pip prints both
        said = str(res.get("stdout")) + " " + str(res.get("stderr"))
        bad_pin = not res["ok"] and any(m in said for m in PIP_NO_SUCH_PIN) and not any(m in said for m in PIP_NETWORK)
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "env_install", "workflow": w["id"], "requirements_sha256": p["hash"],
                                "packages": p["packages"], **res, **({"bad_pin": True} if bad_pin else {}),
                                "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
        self._event("code", "env_install", f"{w['id']}: {res['evidence']}")
        if res["ok"]:
            self.post("system", f"Installed {', '.join(p['packages'])} in {p['dir']} for {w['id']}.")
            return ""
        self.env_why[p["hash"]] = res["evidence"]
        self.post("system", res["evidence"] + ".", warning=True)
        if res.get("could_not_start"):      # P96 (D571): the sandbox could not start: no fault of requirements.txt, so the builder is not sent to fix it
            return ""
        return ("- installing the packages in requirements.txt failed: "
                f"{res['evidence']}. The end of pip's error output:\n"
                f"{(res.get('stderr') or res.get('stdout') or '').strip() or 'nothing'}\n"
                "Fix requirements.txt (every package on PyPI, with an exact version that exists).")

    def _real_run_note(self):
'''),
    Edit("P42", "j2.py", r'''        reused = self._reuse_folder(w, cwd)
''', r'''        unmet = ""      # P42 (D447): a requirements.txt code will not install as written (j2_runenv.bad_lines)
        reused = self._reuse_folder(w, cwd)
'''),
    Edit("P42", "j2.py", r'''        if reused:      # step 6: the run template's files are already here: code checks them before any builder call
''', r'''        if reused and (bad := self._env_install(w, cwd)):      # P42 (D447): the reused files' packages, before their checks
            reused, evidence = None, bad      # a failed install: the builder fixes requirements.txt
        if reused:      # step 6: the run template's files are already here: code checks them before any builder call
'''),
    Edit("P42", "j2.py", r'''                    continue
                text = self._out_text()
''', r'''                    continue
                unmet = j2_runenv.bad_lines(j2_runenv.plan(cwd))      # P42 (D447)
                if unmet:      # refused before its checks
                    evidence = unmet
                    continue
                if bad := self._env_install(w, cwd):      # its packages, installed with no question; a failure goes back
                    evidence = bad
                    continue
                text = self._out_text()
'''),
    Edit("P42", "j2.py", r'''        self.write_lock = self.atom = None
        meta = r if isinstance(r, dict) else {}
''', r'''        if unmet and not stop:      # P42 (D447)
            stop = "its requirements.txt still can't be installed as written: " + unmet.removeprefix("- ")
        self.write_lock = self.atom = None
        meta = r if isinstance(r, dict) else {}
'''),
    Edit("P41", "j2.py", r'''                 + (f" Run a test with: {runner} ({{target}} = the test file)." if runner else "")
''', r'''                 + (f" Run a test with: {runner} ({{target}} = the test file)." + SCRIPT_ENV_RULE if runner else "")      # P41 (D446)
'''),
    # P43 (D448): the Requester's own pick of an option is their answer with the option's full text; Decide for me's never is
    Edit("P43", "j2.py", r'''            d = {"kind": p["kind"], "asked": [q["question"] for q in p["questions"]], "answer": last_user}
''', r'''            d = {"kind": p["kind"], "asked": [q["question"] for q in p["questions"]], "answer": last_user}
            q1 = p["questions"][0] if len(p["questions"]) == 1 else {}
            if q1.get("options") and ONLY_PICK.fullmatch(last_user) and (i := option_picked(q1, last_user)) is not None \
                    and not next(m for m in reversed(self.chat) if m["who"] == "user").get("auto"):
                d["picked"] = str(q1["options"][i])      # P43 (D448): the Requester's own pick, in full; never Decide for me's
'''),
    Edit("P43", "j2.py", r'''    def _fact_source(self, goal=None):
        """What a facts-present string must come from: the charter and the Requester's own words, squashed. goal: an
        earlier stage's charter, for a re-check of a document that is already filed."""
        return squash(" ".join(strings(goal or self.goal or {}) + [self.request] + [m["text"] for m in self.chat
                                                                                    if m["who"] == "user"]))
''', r'''    def _fact_source(self, goal=None, pieces=False):
        """What a facts-present string must come from: the charter and the Requester's own words, squashed. goal: an
        earlier stage's charter, for a re-check of a document that is already filed. pieces (P43, D448 review R1-1): a list
        of each text squashed on its own, for named_whole, so a path that ends one text never reads on into the next."""
        texts = (strings(goal or self.goal or {}) + [self.request]
                 + [d["picked"] for d in self.decisions if d.get("picked")]      # P43 (D448)
                 + [m["text"] for m in self.chat if m["who"] == "user"])
        return [squash(t) for t in texts] if pieces else squash(" ".join(texts))
'''),
    Edit("P43", "j2.py", r'''                              + [m["text"] for m in self.chat if m["who"] == "user"]))
        return [f for f in goal.get("facts")''', r'''                              + [m["text"] for m in self.chat if m["who"] == "user"]
                              + [d["picked"] for d in self.decisions if d.get("picked")]))      # P43 (D448)
        return [f for f in goal.get("facts")'''),
    # ---- P46 (D452): the planner lists the hosts a real run reaches (syntax only, nobody is asked) and srt allows exactly them
    Edit("P46", "j2.py", r'''def _tree(root):
    """{relative path: sha256} of every file under root."""
    out = {}
    for r, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(r, f)
            with open(p, "rb") as fh:
                out[os.path.relpath(p, root).replace(os.sep, "/")] = hashlib.sha256(fh.read()).hexdigest()
    return out
''', r'''# P46 (D452): the internet hosts a real run reaches, as the planner lists them. HOST and real_hosts are Kaivan's (J2 prototype, 780f1eb9).
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?")
HOST_ENTRY = re.compile(r"(?:\*\.)?" + HOST.pattern + r"(?::[1-9][0-9]{0,4})?")      # srt's allowedDomains form, narrowed
REAL_RUN_NET_RULE = ('\nREAL RUN AND THE INTERNET: when the script reaches a service over the internet, the real_run also carries '
                     '"hosts": [every host it reaches, a bare name like api.example.com, or *.example.com for its subdomains, '
                     'with an optional :port; no scheme, path or address]. The real run reaches only those hosts. Never set '
                     'HTTP_PROXY, HTTPS_PROXY, ALL_PROXY or NO_PROXY.')      # P46 (D452): Adaptation, after P41's rule
SCRIPT_NET_RULE = (" A script that reaches the internet has tests that cover the network part with a fake local server, never "
                   "the internet.")      # P46 (D452): the tools builder, after P41's line


def real_hosts(rr):
    """The hosts a planned real run names, as code uses them: lower case, each once, in the order written."""
    return list(dict.fromkeys(x.strip().lower() for x in (rr or {}).get("hosts") or [] if isinstance(x, str) and x.strip()))


def host_entry_ok(h):
    """P46 (D452): h (stripped, lower case) is one srt allowedDomains entry of HOST_ENTRY's narrow form, its port <= 65535."""
    return bool(HOST_ENTRY.fullmatch(h)) and not (":" in h and int(h.rpartition(":")[2]) > 65535)


def real_run_hosts_problems(rr):
    """P46 (D452): why a planned real run's hosts are not usable ([] when usable or none): a list of strings, each an srt
    allowedDomains entry of HOST_ENTRY's narrow form (no scheme, path, address, localhost, * or *.com). Syntax only."""
    hosts = rr.get("hosts")
    if hosts is None or hosts == []:
        return []
    if not (isinstance(hosts, list) and all(isinstance(x, str) for x in hosts)):
        return ['real_run hosts must be a list of host names, like ["api.example.com"]']
    return [f"real_run host {x!r} must be a host name like api.example.com, or *.example.com for its subdomains, with an "
            "optional :port; no scheme, path, address, localhost, * or *.com" for x in hosts if not host_entry_ok(x.strip().lower())]


def _tree(root):
    """{relative path: sha256} of every file under root. P46 (D452, review R1-3): a file that cannot be read (a broken
    symlink, no permission) is recorded as "unreadable", never raised, so a real run's row is written after it."""
    out = {}
    for r, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(r, f)
            try:
                with open(p, "rb") as fh:
                    h = hashlib.sha256(fh.read()).hexdigest()
            except OSError:
                h = "unreadable"
            out[os.path.relpath(p, root).replace(os.sep, "/")] = h
    return out
'''),
    Edit("P46", "j2.py", r'''                wf["real_run"].update(real_run_env_fields(w["real_run"]))      # P41 (D446): stored only when stated
''', r'''                wf["real_run"].update(real_run_env_fields(w["real_run"]))      # P41 (D446): stored only when stated
                if bad := real_run_hosts_problems(w["real_run"]):      # P46 (D452): the hosts' syntax, nothing else
                    refused.append(self._reject(name, "; ".join(bad), ("real_run_hosts",)))
                    continue
                if real_hosts(w["real_run"]):
                    wf["real_run"]["hosts"] = real_hosts(w["real_run"])      # P46 (D452): stored only when listed
                if bad := real_run_send_problems(w["real_run"], [self._out_dir()]):      # P69 (D488): a program that posts says so
                    refused.append(self._reject(name, "; ".join(bad), ("real_run_sends",)))
                    continue
                if w["real_run"].get("sends") is True:
                    wf["real_run"]["sends"] = True      # P69 (D488): stored only when true
                if finding:      # P54 (D470): every other test passed, so the finding becomes its item now
                    wf["real_run"]["checks"] = [self._item_from_finding(finding, wf)]
'''),
    Edit("P46", "j2.py", r'''            json.dump({"network": {"allowedDomains": [], "deniedDomains": []},
''', r'''            json.dump({"network": {"allowedDomains": real_hosts(rr), "deniedDomains": []},      # P46 (D452): the plan's hosts
'''),
    Edit("P46", "j2.py", r'''                self.ATOM_RULES += REAL_RUN_ENV_RULE      # P41 (D446)
''', r'''                self.ATOM_RULES += REAL_RUN_ENV_RULE      # P41 (D446)
                self.ATOM_RULES += REAL_RUN_NET_RULE      # P46 (D452)
                self.ATOM_RULES += REAL_RUN_SEND_RULE      # P69 (D488)
'''),
    Edit("P46", "j2.py", r'''                 + (f" Run a test with: {runner} ({{target}} = the test file)." + SCRIPT_ENV_RULE if runner else "")      # P41 (D446)
''', r'''                 + (f" Run a test with: {runner} ({{target}} = the test file)." + SCRIPT_ENV_RULE if runner else "")      # P41 (D446)
                 + (SCRIPT_NET_RULE if runner else "")      # P46 (D452)
                 + (SCRIPT_SEND_RULE if runner else "")      # P69 (D488)
'''),
    # ---- P46 (D452): the two rules that existed only for the dry run on copies go: a command need not pass its folders as
    # arguments, and a built file may hold a real folder path
    Edit("P46", "j2.py", r'''    absolute path outside its folders. A guardrail: code never runs anything the Requester has not approved."""
''', r'''    absolute path outside its folders."""
'''),
    Edit("P46", "j2.py", r'''            out.append(f"real_run argument {x!r} names a path outside its folders")
    # every folder passed as an argument, exactly as stated: the dry run swaps these for the copies' paths, so a
    # script that holds the folder itself would run on the real one (runs/j2-20261117-114654)
    args = {x.split("=", 1)[-1].rstrip("/") for x in cmd[1:]}
    for f in [folder] + reads:
        if isinstance(f, str) and os.path.isabs(f) and f.rstrip("/") not in args:
            out.append(f"real_run command must pass the folder {f} as an argument, exactly as written here: the dry run "
                       "points that argument at a copy, so what you build must take the folder from its arguments")
    return out


def real_folders(workflows):
    """Every real folder the run's planned real runs state (their folder and reads), as stated."""
    return list(dict.fromkeys(f.rstrip("/") for w in workflows or [] for rr in [w.get("real_run") or {}]
                              for f in [rr.get("folder")] + list(rr.get("reads") or []) if isinstance(f, str) and f.strip("/")))


def real_paths_in(root, folders):
    """[(file, path)]: each text file under root that holds a real folder path, as stated or resolved, not followed by
    another name character (so /a/test-A is not found in /a/test-AB). A built file must take its folders as arguments."""
    pats = [(f, re.compile(re.escape(p) + r"(?![\w.-])")) for f in folders
            for p in dict.fromkeys([f, os.path.realpath(f)])]
    out = []
    for r, ds, fs in os.walk(root):
        ds.sort()
        for n in sorted(fs):
            p = os.path.join(r, n)
            try:
                with open(p, encoding="utf-8") as fh:
                    text = fh.read()
            except (OSError, UnicodeDecodeError):
                continue
            rel = os.path.relpath(p, root).replace(os.sep, "/")
            out += [(rel, f) for f in dict.fromkeys(f for f, rx in pats if rx.search(text))]
    return out
''', r'''            out.append(f"real_run argument {x!r} names a path outside its folders")
    return out
'''),
    Edit("P46", "j2.py", r'''        reused = self._reuse_folder(w, cwd)
        if reused and (leak := self._real_path_leak(cwd)):      # reused files that hold a real folder are rebuilt
            reused, evidence = None, leak
''', r'''        reused = self._reuse_folder(w, cwd)
'''),
    Edit("P46", "j2.py", r'''                    evidence = f"- your last call was stopped before it finished: {e}"
                    continue
                leak = self._real_path_leak(cwd)
                if leak:      # refused before its checks: the reason goes back to the builder
                    evidence = leak
                    continue
''', r'''                    evidence = f"- your last call was stopped before it finished: {e}"
                    continue
'''),
    Edit("P46", "j2.py", r'''        finally:
            self.tools_builder = None
        if leak and not stop:
            stop = "its files still hold the Requester's real folder paths: " + leak.removeprefix("- ")
''', r'''        finally:
            self.tools_builder = None
'''),
    Edit("P46", "j2.py", r'''    def _real_path_leak(self, cwd):
        """Evidence for the builder when a file in its folder holds a real folder the run's real runs state ("" when
        none): code refuses that build, since a dry run on copies cannot redirect a path written into a file."""
        hits = real_paths_in(cwd, real_folders(self.workflows))
        if not hits:
            return ""
        self._event("code", "real_path_in_build", "; ".join(f"{f}: {p}" for f, p in hits))
        return ("- refused: " + "; ".join(f"{f} holds the Requester's real folder {p}" for f, p in hits)
                + ". Never write a real folder path into a file, not even as a default: take each folder as a "
                "command-line argument. Code runs it on copies first by passing the copies' paths.")

    def _human_output(self, w, meta, sid):
''', r'''    def _human_output(self, w, meta, sid):
'''),
    # ---- P46 (D452): no dry run on copies: the command runs once, on the folder itself, and what it did to the folder is
    # checked against its expect after the run (P35), then Audit reads it (P33)
    Edit("P46", "j2.py", r'''def real_run_dry(out_dir, rr, timeout):
    """The real run, first on copies: the stated folder and its read-only folders copied beside the run's output
    folder, the command's paths pointed at the copies, run once in the sandbox (real_run) writing only the copy of
    the folder. What it would do to the folder: {"ran", "exit", "created", "changed", "deleted" (paths in the folder),
    "evidence"}. The copies are removed after. The real folders are read before and after: anything changed there is
    "real_changed" ({folder: {created, deleted, changed}}; {} when none), and the evidence says so instead of the
    copy's counts. "command": the command as run, on the copies' paths."""
    tmp = tempfile.mkdtemp(prefix=".dryrun-", dir=os.path.dirname(os.path.realpath(out_dir)))
    try:
        roots = [rr["folder"]] + list(rr.get("reads") or [])
        real_before = {r: _tree(r) for r in roots}
        copies = [os.path.join(tmp, f"f{i}") for i in range(len(roots))]
        for r, c in zip(roots, copies):
            shutil.copytree(r, c, symlinks=True)
        swap = sorted(((p, c) for r, c in zip(roots, copies) for p in {r.rstrip("/"), os.path.realpath(r)}),
                      key=lambda x: -len(x[0]))      # the longest prefix first

        def moved(x):
            k, eq, v = x.partition("=") if "=" in x and not os.path.isabs(x) else ("", "", x)
            for p, c in swap:
                if v == p or v.startswith(p + "/"):
                    v = c + v[len(p):]
                    break
            return k + eq + v
        before = _tree(copies[0])
        cmd = [moved(x) for x in rr["command"]]
        res = real_run(out_dir, {**rr, "folder": copies[0], "reads": copies[1:], "command": cmd}, timeout)
        d = _tree_diff(before, _tree(copies[0]))
        real = {r: x for r in roots if any((x := _tree_diff(real_before[r], _tree(r))).values())}
        counts = ", ".join(f"{len(v)} {k}" for k, v in d.items())
        if real:
            return {"ran": res.get("ran"), "exit": res.get("exit"), "command": cmd, **d, "real_changed": real,
                    "evidence": "the dry run changed the real folders, not only the copies: " + "; ".join(
                        f"{r}: " + ", ".join(f"{len(v)} {k}" for k, v in x.items()) for r, x in real.items())}
        return {"ran": res.get("ran"), "exit": res.get("exit"), "command": cmd, **d, "real_changed": {},
                "evidence": (f"dry run on a copy: exit {res.get('exit')}; {counts}" if res.get("ran") else res["evidence"])}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def sandbox_rerun(folder, runner, target, timeout):
''', r'''def sandbox_rerun(folder, runner, target, timeout):
'''),
    # ---- P46 (D452): the real run runs unasked, once per workflow id (a real_run row in receipts.jsonl); no card, code or pause;
    # the rows and the page lose the approval
    Edit("P46", "j2.py", r'''        self.send_confirm = None     # J2_SEND_MODE=live: the Requester's answer (True/False) to "send real emails?", asked once a run
        self.real_runs_asked = {}    # step 7: workflow id -> the one-time code its real run was asked for with
        self.real_runs_dry = {}      # step 7: workflow id -> its dry run on copies (real_run_dry), shown before the code
''', r'''        self.send_confirm = None     # J2_SEND_MODE=live: the Requester's answer (True/False) to "send real emails?", asked once a run
        self.real_run_unjudged = {}  # P51 (D467): workflow id -> (result, diff, record) of a real run whose Audit call the budget refused
        self.real_run_why = {}       # P46 (D452): workflow id -> why its real run did not pass (FR-40)
'''),
    Edit("P46", "j2.py", r'''          "send_confirm": "J2_SEND_MODE=live: may real emails go to the test address in this run",
          "real_run": "may a built script run for real on the Requester's folder (exact reply only)"}
''', r'''          "send_confirm": "J2_SEND_MODE=live: may real emails go to the test address in this run"}
'''),
    Edit("P46", "j2.py", r'''DECISION_PAUSES = ("limit", "conflict", "ruling_budget", "send_confirm", "real_run")''', r'''DECISION_PAUSES = ("limit", "conflict", "ruling_budget", "send_confirm")'''),
    Edit("P46", "j2.py", r'''                "send_confirm": self._identity_send_confirm,
                "real_run": self._identity_real_run}.get(h.get("kind"), self._identity_question)(h)
''', r'''                "settle": self._identity_settle,      # P52 (D468)
                "send_confirm": self._identity_send_confirm}.get(h.get("kind"), self._identity_question)(h)
'''),
    Edit("P46", "j2.py", r'''        if self._ask_real_run(r):              # step 7: a planned real run waits for the Requester's exact approval
''', r'''        if self._real_run_next(r):             # step 7: a planned real run runs now, unasked (P46, D452)
'''),
    Edit("P46", "j2.py", r'''        return {"item": n, "receipt": f"{rec.get('workflow')}: {'approved' if rec.get('approved') else 'not approved'}, "
                                      f"{rec.get('evidence')}" if rec else
                "none yet: not run. Code asks the Requester for approval once the rest is workable, then runs it"}
''', r'''        return {"item": n, "receipt": f"{rec.get('workflow')}: {'ran' if rec.get('ran') else 'did not start'}, "
                                      f"{rec.get('evidence')}" if rec else "none yet: code runs it once the rest is workable"}      # P46 (D452)
'''),
    Edit("P46", "j2.py", r'''    def _ask_real_run(self, r):
        """Step 7: the next done workflow with a planned real run not yet asked about. Code posts its exact command and
        folders and a one-time code; the run pauses (real_run: Decide for me never answers it). True when it paused."""
        w = next((x for x in self.workflows if x.get("real_run") and x["status"] == "done"
                  and x["id"] not in self.real_runs_asked), None)
        if w is None:
            return False
        rr, code = w["real_run"], secrets.token_hex(3)
        self.real_runs_asked[w["id"]] = code
        dry = self.real_runs_dry[w["id"]] = real_run_dry(self._out_dir(), rr, builder_timeout())
        show = lambda k, d=dry: (f"\n{k.capitalize()} ({len(d.get(k) or [])}): " + ", ".join((d.get(k) or [])[:10])
                                 + (" ..." if len(d.get(k) or []) > 10 else "")) if d.get(k) else ""
        if dry.get("real_changed"):      # the dry run reached the Requester's own folders: stop, never ask, never "0 changed"
            self.post("system", f"{w['id']}'s dry run changed your real folders, not only the copies, before any "
                                f"approval.\nCommand: {shlex.join(rr['command'])}" + "".join(
                                    f"\nIn {f}:" + show("created", x) + show("changed", x) + show("deleted", x)
                                    for f, x in dry["real_changed"].items())
                      + "\nThe run stops here: nothing else is run. Check these files.", warning=True, real_run=w["id"])
            self.real_runs_done[w["id"]] = False
            with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
                f.write(json.dumps({"type": "real_run", "workflow": w["id"], **rr, "code": code, "approved": False,
                                    "ran": False, "exit": None, "evidence": dry["evidence"],
                                    "dry_run": {k: v for k, v in dry.items() if k != "evidence"},
                                    "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
            self._event("code", "real_run", f"{w['id']}: {dry['evidence']}")
            self.outcome = f"Stopped: {w['id']}'s dry run changed the Requester's real folders ({dry['evidence']})."
            self.turn, self.handoff = None, {}
            return True
        self.post("system", f"{w['id']} wants to run what it built on your own files.\nCommand: {shlex.join(rr['command'])}\n"
                            f"Writes only: {rr['folder']}" + (f"\nReads only: {', '.join(rr['reads'])}" if rr.get("reads") else "")
                            + f"\nWhy: {rr.get('why') or 'not given'}\nWhat it would do, from a {dry['evidence']}"
                            + show("created") + show("changed") + show("deleted")
                            + f"\nTo run it, reply exactly: RUN {code}\n"
                            "Any other reply: it is not run.", real_run=w["id"])
        self._ask_user("One of the workflows wants to run what it built on your files. The exact command is above.",
                       [{"question": "Run it for real?"}], "real_run", handoff={"kind": "real_run", "r": r, "wid": w["id"]})
        return True

    def _identity_real_run(self, h):
        """Step 7: code, not an agent, compares the Requester's reply with RUN <code> exactly. Only then the command runs,
        once, in the sandbox (real_run). Either way a receipt goes to receipts.jsonl and the run goes on to its end."""
        w, code = self._wf(h.get("wid")), self.real_runs_asked.get(h.get("wid"))
        last = next((m for m in reversed(self.chat) if m["who"] == "user"), {})
        ok = bool(w and code) and not last.get("auto") and str(h.get("answer") or "").strip() == f"RUN {code}"
        res = real_run(self._out_dir(), w["real_run"], builder_timeout()) if ok else \
            {"ran": False, "exit": None, "evidence": "not run: the reply was not exactly RUN " + str(code)}
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "real_run", "workflow": h.get("wid"), **(w or {}).get("real_run", {}), "code": code,
                                "approved": ok, "answer_msg": last.get("id"), **res,
                                "dry_run": {k: v for k, v in self.real_runs_dry.get(h.get("wid"), {}).items() if k != "evidence"},
                                "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
        self._event("code", "real_run", f"{h.get('wid')}: {res['evidence']}")
        self.post("system", ("Ran for real: " if res.get("ran") else "") + res["evidence"] + ".",
                  warning=bool(res.get("ran") and res.get("exit") != 0))
        passed = self.real_runs_done[h.get("wid")] = bool(ok and res.get("ran") and res.get("exit") == 0)
        items = set(self._real_run_items()) - set(self._real_run_items(pending=True))
        if self.audits and items:      # the items this run checks: decided by its receipt, never by a builder or Audit
            last = self.audits[-1]
            for x in last["results"]:
                if x["criterion"] in items:
                    x.update({"pass": passed, "verdict": "PASS" if passed else "FAIL",
                              "note": f"real run receipt ({h.get('wid')}): {res['evidence']}"})
            last["after_real_run"] = [t for t in last.get("after_real_run") or [] if t not in items]
            self._save_audits()
        self._goal_done(h.get("r") or {})
''', r'''    def _real_run_row(self, wid):
        """P46 (D452): the last real_run row for wid in this run folder's receipts.jsonl (a follow-up copies the file, so a
        parent's row counts), or None."""
        return next((x for x in reversed(self._real_rows()) if x.get("workflow") == wid), None)      # P54 (D470)

    def _ran_real_run(self, wid):
        """P46 (D452): wid's real run has a row, so it never runs again (each workflow id at most once)."""
        return self._real_run_row(wid) is not None

    def _real_run_open(self):
        """P46 (D452, FR-40): one line per planned real run still required that has not passed: a done-when item on the
        checklist is in its checks, and the latest real run that checks that item (P54, D470: across workflows, from the rows
        of receipts.jsonl, a follow-up's copied ones too) did not pass it. "<id>'s real run has not run" or "<id>'s real run
        did not pass: <why>" (the one whose row is that latest). [] when every required real run passed."""
        texts = {self._no(t): t for t in (self.goal or {}).get("done_when") or []}
        planned = [(w, [texts[n] for n in dict.fromkeys(as_int(c) for c in w["real_run"].get("checks") or []) if n in texts])
                   for w in self.workflows if w.get("real_run")]
        rows, got = {w["id"]: self._real_run_row(w["id"]) for w, _ in planned}, {t: self._real_run_receipt(t) for _, ts in planned for t in ts}
        out = []
        for w, mine in planned:
            bad = [got[t][0] for t in mine if not got[t][1]]
            if not bad:
                continue
            row = rows[w["id"]]
            if row is None:
                out.append(f"{w['id']}'s real run has not run")
            elif any(x and x.get("workflow") == w["id"] for x in bad):
                out.append(f"{w['id']}'s real run did not pass: "
                           + (self.real_run_why.get(w["id"]) or row.get("not_judged") or row.get("evidence") or "no receipt"))
        return out

    def _real_run_next(self, r):
        """Step 7 (P46, D452: J2's step 7 without its question): the next done workflow with a planned real run that
        has not run (_ran_real_run) runs it once, now: no card, no code, no pause (_real_run_once); then _goal_done goes on
        (the next real run, or the run's end). True when it ran one or sent it back to the build. Amended in P59 (D477): no
        real run starts while a check could not be run on this computer (_unchecked): the run ends with it named as not run."""
        if self._unchecked():
            return False
        w = next((x for x in self.workflows if x.get("real_run") and x["status"] == "done"
                  and (x["id"] in self.real_run_unjudged or not self._ran_real_run(x["id"]))), None)
        if w is None:
            return False
        if w["id"] not in self.real_run_unjudged and self._env_stops_real_run(w, w["real_run"]):      # P42 (D447): its packages or an import are missing: back to the build
            return True
        if self._send_held(w, r):      # P69 (D488): a real run that sends runs only after the Requester's yes
            return True
        self._real_run_once(w)
        self._goal_done(r)
        return True

    def _real_run_once(self, w):
        """P46 (D452): w's real run, once, on the folder itself (no copies). Code records every file under its folder (path
        and sha256; reads are not recorded) before and after the command; when it exited 0 and what it created, changed and
        deleted differs from its expect (P35's expect_mismatch), every item it checks is NEEDS_REVISION with that mismatch
        and no Audit call is made; else Audit reads its output and that diff (P33's _judge_real_run). One real_run row goes
        to receipts.jsonl (the mismatch, or Audit's verdicts, in its audit key), then the items get their verdicts."""
        rr, wid, mm, judged, unjudged = w["real_run"], w["id"], "", {}, ""
        folder = os.path.realpath(rr["folder"])
        nums = {as_int(c) for c in rr.get("checks") or []}
        mine = [t for t in (self.goal or {}).get("done_when") or [] if self._no(t) in nums]
        kept = self.real_run_unjudged.pop(wid, None)      # P51 (D467): it ran, the budget refused its Audit call: judged now, never run again
        snap, capture, extra = (None, {}, kept[2]) if kept else (j2_runout.snapshot(folder), {}, {"result": ""})      # P49 (D464): the folder read once, with sizes;
        before, started = None if kept else j2_runout.tree(snap), time.strftime("%Y-%m-%dT%H:%M:%S")      # before is what _tree(folder) gives
        res = kept[0] if kept else real_run(self._out_dir(), rr, builder_timeout(), capture)      # P49 (D464)
        try:      # review R1-3: once the command ran its row is always written, so a follow-up never runs it again
            after = None if kept else j2_runout.snapshot(folder)      # P49 (D464)
            diff = kept[1] if kept else _tree_diff(before, j2_runout.tree(after))
            ran_ok = bool(res.get("ran") and res.get("exit") == 0)
            if res.get("ran") and not kept:      # P49 (D464): a run that started, passed or failed, leaves its record; one that did not, none
                extra = self._run_output(wid, rr, res, capture, snap, after, started)
                if USD_BUDGET and ran_ok and mine:      # P51 (D467): never "passed" before Audit has read it, also while its call runs
                    self._run_output_unjudged(extra, "Audit has not read the result")
            if ran_ok:
                # P49 (D464): a file expect.created names that was there and was written again counts as created (a repeated run)
                mm = expect_mismatch(rr["expect"], j2_runout.as_planned(rr["expect"], diff)) if rr.get("expect") else ""      # a real run registered before P35 has none
                judged = ({t: (False, "not what it said it would do: " + mm) for t in mine} if mm
                          else self._judge_real_run(w, res, diff, mine, extra) if mine else {})
            self._run_output_summary(extra, mm, judged)      # P49 (D464)
        except BaseException as e:      # the items stay open: not judged
            if isinstance(e, llm.BudgetReached):
                self.real_run_unjudged[wid] = (res, diff, extra)      # P51 (D467)
                unjudged = f"budget reached, {fmt_usd(e.used)} of {fmt_usd(e.limit)}, before Audit could read the result"
                self._run_output_unjudged(extra, unjudged)
            judged = {t: (False, "not judged: " + (unjudged or f"{type(e).__name__}: {str(e)[:200]}")) for t in mine}
            raise
        finally:
            with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
                f.write(json.dumps({"type": "real_run", "workflow": wid, **rr, **res,
                                    **({"audit": {self._no(t): {"verdict": "PASS" if v[0] else "NEEDS_REVISION", "evidence": v[1]}
                                                  for t, v in judged.items()}} if judged else {}),
                                    **({"not_judged": unjudged} if unjudged else {}),      # P51 (D467)
                                    **extra,      # P49 (D464): id, run_output, result, created, changed, deleted, files_truncated
                                    "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
        self._event("code", "real_run", f"{wid}: {res['evidence']}" + (f"; not what it said it would do: {mm}" if mm else ""))
        self.post("system", ("Ran for real: " if res.get("ran") else "") + res["evidence"] + "."
                  + (f" Not what it said it would do: {mm}." if mm else ""), warning=bool(res.get("ran") and res.get("exit") != 0 or mm))
        ran_ok = self.real_runs_done[wid] = ran_ok and not mm      # the receipt
        if not (ran_ok and all(v[0] for v in judged.values())):      # FR-40: why, for the run's outcome (_real_run_open)
            self.real_run_why[wid] = ("not what it said it would do: " + mm if mm else res["evidence"] if not ran_ok
                                      else next(v[1] for v in judged.values() if not v[0]))
        passed = ran_ok and all(v[0] for v in judged.values())      # P33 (D436): an item it did not judge needs every one passed
        if self.audits and mine:      # the items this run checks (P54, D470: these rows only): decided by its receipt, never by a builder or Audit
            last = self.audits[-1]
            for x in last["results"]:
                if x["criterion"] in mine:
                    j = judged.get(x["criterion"])      # the mismatch, or Audit's verdict on the output, decides each item it judged
                    p = j[0] if j else passed
                    if p and self._own_check(x["criterion"]):
                        continue      # P54 (D470): its own check decided the row; a receipt that passed never changes it
                    x.update({"pass": p, "verdict": "PASS" if p else "NEEDS_REVISION",      # P54 (D470): the one word for both; the note and the receipt say which
                              "note": f"real run receipt ({wid}): {res['evidence']}"
                                      + (f"; {j[1]}" if j and mm else f"; Audit read its output: {j[1]}" if j else "")})
            last["after_real_run"] = [t for t in last.get("after_real_run") or [] if t not in mine]
            rows = last["results"] + last.get("rubric", [])      # P54 (D470): all_pass follows its rows, by the audit's and a dispute's own rules
            last["all_pass"] = all(x.get("pass") for x in rows) and (
                any(x.get("verdict") == "WITHDRAWN" for x in rows + last.get("extra_issues", []))
                or bool(last["results"]) and not any(blocks(c) for c in last.get("conditions") or []))
            self._save_audits()

    def _run_output(self, wid, rr, res, capture, before, after, started):
        """P49 (D464): the record of a real run that started (runout.record: run_output/<receipt id>.json, and the whole
        copy of its main result when it has one), and what its row gains: id, run_output, result, created, changed,
        deleted, files_truncated. A record that cannot be written never stops the row: the row then says result ""."""
        try:
            return j2_runout.record(self.dir, wid, rr, res, capture, before, after, started, time.strftime("%Y-%m-%dT%H:%M:%S"))
        except Exception as e:
            self._event("code", "run_output", f"{wid}: its record was not written ({type(e).__name__}: {str(e)[:200]})")
            return {"result": ""}

    def _run_output_unjudged(self, extra, why):
        """P51 (D467): the record of a real run Audit has not judged says so, with the reason, until _run_output_summary writes over it."""
        if not extra.get("run_output"):
            return
        try:
            j2_runout.finish(self.dir, extra["run_output"], "not_judged", f"Not judged: {why}.", "code")
        except Exception as e:
            self._event("code", "run_output", f"{extra.get('id')}: its summary was not written ({type(e).__name__}: {str(e)[:200]})")

    def _run_output_summary(self, extra, mm, judged):
        """P49 (D464): the record's status (passed, partial or failed: code's, from the exit code, the expect mismatch and
        the items' verdicts) and its summary: Audit's, when Audit was called for this run and wrote one (_judge_real_run),
        else code's, from the record alone. A summary of a run that is partial or failed says so (runout.summary_of)."""
        said, self._real_run_said = getattr(self, "_real_run_said", None), None
        if not extra.get("run_output"):
            return
        try:
            status, text, by = j2_runout.summary_of(j2_runout.load(self.dir, extra["id"]), said, mm,
                                                    [v[1] for v in judged.values() if not v[0]])
            j2_runout.finish(self.dir, extra["run_output"], status, text, by, mm)
        except Exception as e:
            self._event("code", "run_output", f"{extra.get('id')}: its summary was not written ({type(e).__name__}: {str(e)[:200]})")

    def _real_run_back(self, w, detail):
        """P46 (D452), from P31's _dry_run_failed (D434): a real run that cannot start (its packages or an import are missing,
        P42) is a build failure, never a question: w fails with code's detail (P28's signature) and Adaptation proposes the
        fix, unless the same failure twice in a row stops the cycle. No row: nothing ran. True (handled)."""
        w["status"], w["failure"] = "failed", ["real_run_setup", detail]
        self._event("code", "real_run", f"{w['id']}: sent back to the builder ({detail})")
        self.post("system", f"Sent back to the builder: {detail}")      # a plain info line, never a question or card
        self.save("workflows.json", self.workflows)
        if self.last_failure is None:      # a passing build in between cleared P28's memory; it says nothing of this after it
            self.last_failure = getattr(self, "setup_failure", None)
        stop = self._repeat_build_stop(w["id"])
        self.setup_failure = self.last_failure
        if not stop:
            self._handoff("adaptation", kind="propose", new_cycle=True,
                          why=f"{w['id']}'s real run could not start ({detail}). Propose a workflow that revises {w['id']} "
                              "and keeps its real_run.")
        return True
'''),
    Edit("P46", "j2_artifacts.py", r'''                runs.append({k: r.get(k) for k in ("workflow", "command", "folder", "reads", "approved", "ran", "exit",
                                                   "evidence", "t")})
''', r'''                runs = [x for x in runs if not x.get("id") or x["id"] != r.get("id")]      # P51 (D467): one run, judged after a raise, has two rows: its last
                runs.append({k: r.get(k) for k in ("workflow", "command", "folder", "reads", "ran", "exit",      # P46 (D452)
                                                   "evidence", "t")} | ({"approved": r["approved"]} if "approved" in r else {})
                            | {k: r[k] for k in (*RUN_OUTPUT_KEYS, "not_judged") if k in r})      # P49 (D464): only on a row that has them
'''),
    # ---- P46 (D452, FR-40): no ending says "Done:" while a required real run has not passed
    Edit("P46", "j2.py", r'''        self.turn, self.done = None, True
        self._board_tally()      # board/1 part C: what each document change reached, now that nothing is left to build
''', r'''        self.turn, self.done = None, True
        if (self.outcome or "").startswith("Done:") and (x := self._real_run_open() + self._stage_blocked()):      # P46 (D452, FR-40; P55: earlier stages'): the net for
            self.outcome = "Done with open items: " + "; ".join(x).rstrip(".") + "."      # every ending, before snapshot, export or chat
        if not self.paused and (self.outcome or "").startswith(("Done", "Stopped")) and \
                (x := [line for line in self._parked_lines() if line not in self.outcome]):      # P52 (D468): nothing left unbuilt goes unreported
            self.outcome = ("Done with open items: " if self.outcome.startswith("Done:") else self.outcome.rstrip(".") + ". ") + "; ".join(x) + "."
        self._board_tally()      # board/1 part C: what each document change reached, now that nothing is left to build
'''),
    # ---- P46 (D452): what the prompts and J2's own words say of a real run: code runs it once, unasked, with no dry run
    # (prompt-changing per D249: _real_run_note and the two data files)
    Edit("P46", "j2.py", r'''# No sandbox by default (J2_SANDBOX=1 turns it on): builders, the test rerun and a real run then run as plain processes.
# The before/after check of the run folder (BuilderToolFault), the RUN <code> approval and receipts, the budget and time
# limits and the builders' instruction stay either way.
''', r'''# No sandbox by default (J2_SANDBOX=1 turns it on): builders, the test rerun and a real run then run as plain processes.
# The before/after check of the run folder (BuilderToolFault), the receipts, the budget and time limits and the builders'
# instruction stay either way. P46 (D452): a real run runs unasked either way.
'''),
    Edit("P46", "j2.py", r'''    """Run an approved real run once, from the built folder, within the builder's time limit. With J2_SANDBOX=1 inside the
    sandbox runtime (J2_SANDBOX_CMD): no network; reads the built folder, the stated folder and its read-only folders;
    writes only the stated folder. Without it (the default) as a plain process; the approval (RUN <code>), the dry run
    and the receipt are the same either way.''', r'''    """Run a planned real run once, in the plan's folder (its working directory; P48, D463, D466: every argument
    that names a built file, but for the outputs its expect names, is that file's absolute path), within the builder's time limit. With J2_SANDBOX=1 inside the
    sandbox runtime (J2_SANDBOX_CMD): only the plan's hosts (P46); reads the built folder, the stated folder and its
    read-only folders; writes only the stated folder. Without it (the default) as a plain process; the receipt is the same
    either way (P46, D452: no approval, no dry run).'''),
    Edit("P46", "j2.py", r'''    ok |= set(audit.get("after_real_run") or [])    # step 7: items only the approved real run meets; its receipt decides them
''', r'''    ok |= set(audit.get("after_real_run") or [])    # step 7: items only the real run meets; its receipt decides them (D452)
'''),
    Edit("P46", "j2.py", r'''        """Step 7: what stops "Done:" while a planned real run has no receipt (workable() leaves those items out, so
        the run can be asked for once the rest is workable; finishing without it is never workable)."""''', r'''        """Step 7: what stops "Done:" while a planned real run has no receipt (workable() leaves those items out, so
        it runs once the rest is workable, P46; finishing without it is never workable)."""'''),
    Edit("P46", "j2.py", r'''        return ("PLANNED REAL RUN: done-when items " + ", ".join(map(str, nums)) + " are decided only by the real "
                "run's receipt. Code runs it after the build, once, only on the Requester's exact approval; no workflow "
                "and no agent runs it or writes its receipt. Until the receipt exists these items are pending: a missing "
                "run is not a failure, needs no workflow (none to record a receipt), and is no question for the "
                "Requester. Declare done when everything else is workable; code then asks for the run. Receipts "''', r'''        texts = {self._no(t): t for t in (self.goal or {}).get("done_when") or []}
        own = [n for n in nums if n in texts and self._own_check(texts[n])]      # P54 (D470)
        only = [n for n in nums if n not in own]
        return ("PLANNED REAL RUN: done-when items " + (", ".join(map(str, only)) + " are decided only by the real "
                "run's receipt. " if only else "") + (("Done-when items " if only else "") + ", ".join(map(str, own)) + " have a check of their own: "
                "code's run of that check and the latest real run's receipt must both pass. " if own else "") +
                "Code runs it once, when everything else is workable; no workflow and no agent runs it or "
                "writes its receipt. Until the receipt exists these items are pending: a missing run is not a failure, "
                "needs no workflow (none to record a receipt), and is no question for the Requester. Declare done when "
                "everything else is workable; code then runs it. Receipts "      # P46 (D452)'''),
    Edit("P46", "agents/j2/identity.md", r'''- Approval to run anything on the Requester's files is code's RUN <code> step: code shows the exact command and a one-time code, and only the Requester's exact reply runs it. Never ask the Requester for that approval, and never ask whether it ran: code answers from its receipts.
''', r'''- A planned real run is code's: code runs it once, when the rest is workable, and keeps a receipt. Code asks the Requester what is asked about it, never you: before its program first reads the Requester's real data, sending nothing, and again before a run that sends anything sends it, showing what would go out and to whom. Never ask the Requester whether to run it, whether it may read or send, or whether it ran: code answers from its receipts.
'''),      # D506 (P69 follow-up) amends P46's text: P69 (D488) and P80 (D502) ask
    Edit("P46", "artifacts/real_run.md", r''' [the form's runner, then the script and its arguments, which pass the folder and every folder in reads, each exactly as written below]''', r''' [the form's runner, then the script and its arguments]'''),
    Edit("P46", "artifacts/real_run.md", r''' The script takes its folders only from those arguments, never written into a file: code first runs it on copies by passing the copies' paths. Code checks it, shows the exact command to the Requester and runs it only after the Requester's exact approval, once, and keeps a receipt.''', r''' Code checks it, runs it once when the rest is workable, and keeps a receipt.'''),
    Edit("P46", "templates/builder.md", r'''  test it on files you make in your folder. Code runs it on the Requester's folder only after the Requester approves
  the exact command.
- Never write the Requester's real folder paths into any file, not even as a default. What you build takes each
  folder as a command-line argument: code first runs it on copies by passing the copies' paths, then on the real
  folders by passing theirs. Code refuses a build whose files hold one of those paths.
''', r'''  test it on files you make in your folder. Code runs it on the Requester's folder once, when the rest is workable.
'''),
    Edit("P46", "templates/atom_rules.md", r'''It is checked from the real run's receipt after the Requester approves the run, so list''', r'''It is checked from the real run's receipt, so list'''),
    Edit("P46", "j2.py", r'''        receipt yet. A builder never meets them; the real run's receipt does, after the Requester's approval."""
''', r'''        receipt yet. A builder never meets them; the real run's receipt does (P46, D452: unasked)."""
'''),
    # ---- P46 (D452, moved from P44): the deliverables planner's replies that were not JSON are kept in deliverables.json
    # (`unparsed`, each clipped to 20000 characters) with one system line; the plan and the stop are J2's
    Edit("P46", "j2.py", r'''                                     mocks=j2_realization.deliverable_mocks(goal, offline))
        self.save("deliverables.json", r)      # its calls stay there: self.calls numbers calls.jsonl (documents.json ranges)
''', '                                     mocks=j2_realization.deliverable_mocks(goal, offline, sends=lambda: (      # P54 (D470): offline only\n                                         j2_send.detect_deeds(*said) if self.mock_sends is None else self.mock_sends),\n                                         documents=offline_docs), trail=True)      # P46 (D452); documents: P56 (D472)\n        bad = [{"who": t["who"], "seconds": t["seconds"], "chars": len(t["raw"]), "raw": t["raw"][:20000]}\n               for t in r.pop("trail", []) if not t["parsed"]]      # P46 (D452): a reply that was not JSON is kept, the rest of the trail is not\n        if bad:\n            r["unparsed"] = bad\n            self.post("system", f"The planner\'s reply could not be read as JSON ({len(bad)} times); kept in deliverables.json "\n                                "under unparsed.")\n        self.save("deliverables.json", r)      # its calls stay there: self.calls numbers calls.jsonl (documents.json ranges)\n'),
    # ---- P47 (D462): the real run and the test rerun launch the bundled srt (or the J2_SANDBOX_CMD override, with a warning)
    Edit("P47", "j2.py", '''cmd = agent_setting("J2_SANDBOX_CMD") if sandbox_on() else None''',
         '''cmd = llm.sandbox_cmd() if sandbox_on() else None''', count=2),
    # ---- P51 (D467, SUT-20): the dollar limit is held by code before every model call (its other lines amend P8, P16 and P26 in place)
    Edit("P51", "j2.py", r'''        if p:
            h = dict(p["handoff"])
            if h.get("why"):''', r'''        if p and p["handoff"].get("deliverable"):      # P81 (D503)
            if self._deliverable_answer(p["handoff"], p["questions"][0], last_user) and self._plan_or_stop() is not False:
                self._handoff("identity", kind="intake")
        elif p and p["handoff"].get("budget_stop"):      # P51 (D467)
            self._budget_answer(p["handoff"], p["questions"][0], last_user)
        elif p and p["handoff"].get("send_approval"):      # P69 (D488)
            self._send_answer(p["handoff"], p["questions"][0], last_user)
        elif p:
            h = dict(p["handoff"])
            if h.get("why"):'''),
    Edit("P51", "j2.py", r'''            if self._plan_stages() is False:      # the plan chose no buildable type
''', r'''            if self._plan_or_stop() is False:      # the plan chose no buildable type
'''),
    Edit("P51", "j2.py", r'''                if self._plan_stages() is not False:
''', r'''                if self._plan_or_stop() is not False:
'''),
    Edit("P51", "j2.py", r'''        with self.lock:
            if self.auto:      # a saved run reads''', r'''        with self.lock:
            llm.set_budget(self.usd if USD_BUDGET or STEP_USD else None)      # P51 (D467): the limit of the run that works now; P70 (D489): a step's too
            if self.auto:      # a saved run reads'''),
    Edit("P51", "j2.py", r'''            except Exception as e:  # noqa: BLE001
                self.error = f"{type(e).__name__}: {str(e)[:300]}"
''', r'''            except (Exception, llm.BudgetReached) as e:  # noqa: BLE001  P51: a budget stop outside a turn still ends the run in words
                self.error = f"{type(e).__name__}: {str(e)[:300]}"
'''),
    Edit("P51", "j2.py", r'''        except Exception as e:  # noqa: BLE001  the metrics are still worth saving
            review = {"verdict": f"Reviewer call failed''', r'''        except llm.BudgetReached:      # P51 (D467): the reviewer is not worth passing the limit
            review = {"verdict": "Not reviewed: the dollars left don't cover the reviewer's call."}
        except Exception as e:  # noqa: BLE001  the metrics are still worth saving
            review = {"verdict": f"Reviewer call failed'''),
    Edit("P51", "j2.py", r'''"workflows": self._all_wfs(), "budget": self.budget, "spent": self.spent,
                "conflicts": self.conflicts, "audits"''', r'''"workflows": self._all_wfs(), "budget": self.budget, "spent": self.spent,
                **self._usd_metrics(),      # P51 (D467): dollars used and the limit, for the live view
                "conflicts": self.conflicts, "audits"'''),
    Edit("P51", "j2.py", r'''"budget": b.get("granted") or BUDGET, "spent": b.get("used") or 0, ''', r'''"budget": b.get("granted") or BUDGET, "spent": b.get("used") or 0, **({"usd": b["usd"]} if b.get("usd") else {}), '''),
    Edit("P51", "j2.py", r'''        except Exception:
            if tools:      # a stopped or failed call can still have written outside its folder: that is said first
''', r'''        except (Exception, llm.BudgetReached):      # P51 (D467): a builder the budget stopped too
            if tools:      # a stopped or failed call can still have written outside its folder: that is said first
'''),
    Edit("P51", "j2.py", r'''                              "workflow": self.paused["handoff"].get("wid")}) if self.paused else None,
''', r'''                              **({"budget_stop": True} if self.paused["handoff"].get("budget_stop") else {}),      # P51 (D467)
                              **({"usd": True} if self.paused["handoff"].get("usd") else {}),      # P51 (D467): a dollar question
                              "workflow": self.paused["handoff"].get("wid")}) if self.paused else None,
'''),
    Edit("P51", "j2.py", r'''        r = self.call("identity", '{' + REPLY_FMT + ', "choice": 1|2}',
''', r'''        r = self._usd_ruling_said(choice) if h.get("usd") else self.call("identity", '{' + REPLY_FMT + ', "choice": 1|2}',
'''),
    Edit("P51", "j2.py", r'''                    r = self.call(w["id"], '{"atom_human_output": str (1 or 2 plain sentences)}',
''', r'''                    r = self._call_or_none(w["id"], '{"atom_human_output": str (1 or 2 plain sentences)}',
'''),
    Edit("P51", "j2.py", r'''        if gen == self.report_gen:
            self._save_report(metrics, review)
''', r'''        if gen == self.report_gen:
            if USD_BUDGET:      # P51 (D467): the reviewer's own cost, in the report and in the summary written before it
                metrics["budget"].update(self._usd_metrics())
                with self.summary_lock:      # a status written meanwhile is read, never written over
                    s = _read(self.dir, "summary.json")
                    if isinstance(s, dict) and isinstance(s.get("budget"), dict):
                        s["budget"].update(self._usd_metrics())
                        self.save("summary.json", s)
            self._save_report(metrics, review)
'''),
    Edit("P51", "j2.py", r'''        d = self._read_decision(answer, q, choices, dict(enumerate(labels, 1)), "THE STAGES STILL TO MAKE (by number)")
''', r'''        d = self._usd_answer(q, choices, answer) if h.get("usd") else \
            self._read_decision(answer, q, choices, dict(enumerate(labels, 1)), "THE STAGES STILL TO MAKE (by number)")      # P51 (D467): the dollar question is read by code
'''),
    Edit("P51", "j2.py", r'''        self.post("system", (self.outcome or "Stopped.") + where
''', r'''        waits = self.paused and self.paused["handoff"].get("budget_stop")      # P51 (D467): stopped but not over: the question says why
        self.post("system", ("The run waits for your answer." if waits else self.outcome or "Stopped.") + where
'''),
    Edit("P51", "j2.py", r'''        r = self.call("identity", '{' + REPLY_FMT + ', "clause": str, ' + DECISION_FMT + ', "confirmed": '
''', r'''        coded = self._usd_answer(q, choices, answer) if limit and h.get("usd") else None      # P51 (D467): code reads it, no model call
        drop_fmt, drop_task = self._stage_fmt(h)      # P54 (D470)
        r = coded or self.call("identity", '{' + REPLY_FMT + ', ' + drop_fmt + '"clause": str, ' + DECISION_FMT + ', "confirmed": '
'''),
    Edit("P51", "j2.py", r'''        r = self.call("identity", '{"say": str (to the Requester: what has been done so far; don\'t list what is '
''', r'''        r = {} if usd else self.call("identity", '{"say": str (to the Requester: what has been done so far; don\'t list what is '
'''),
    Edit("P51", "j2.py", r'''(" (send the missing details with your answer)" if h.get("tbc") else ""))''', r'''(" (send the missing details with your answer)" if h.get("tbc") and not usd else ""))      # P51 (D467): code reads a dollar answer: an amount or a pick, never details'''),
    Edit("P51", "j2.py", r'''        self._ask_user(f"I couldn't tell which option you chose. Reply {nums}, or type what to add or leave out.", [q],
''', r'''        ways = [f"Reply {nums}"]
        if h.get("usd"):      # P51 (D467): what _usd_answer takes, and nothing else
            ways += (["type an amount such as $5"] if "continue" in (h.get("choices") or []) else []) + (["no"] if self._usd_no(h.get("choices") or []) else [])
        else:
            ways.append("type what to add or leave out")
        self._ask_user(("None of that can be left out, for the reason above. " if clear else "I couldn't tell which option you chose. ") + (", ".join(ways[:-1]) + ", or " + ways[-1] if len(ways) > 1 else ways[0]) + ".", [q],
'''),
    # ---- P48 (D463, D466): a real run works in its plan's folder (its j2.py lines amend P41, P42 and P46 in place); the planner is told
    Edit("P48", "artifacts/real_run.md", r''' Code checks it, runs it once when the rest is workable, and keeps a receipt.''',
         r''' The command runs with "folder" as its working directory. Name the Requester's own input files by absolute path. Code checks it, runs it once when the rest is workable, and keeps a receipt.'''),
    # ---- P49 (D464): every real run that started leaves a record of what it printed and did to its folder, and its row says where
    # (Sutra's own engine/runout.py does the work; the edits only call it). real_run hands all it printed to the caller's
    # `capture`; _real_run_once reads the folder once before and once after (runout.snapshot: sizes too, the same {path: sha256}
    # for the diff), writes the record for a run that started, passed or failed, and adds its keys to the row. A run that could
    # not start has a row with an empty result and no record. The views' real_runs rows carry the keys. An edit must not split
    # an earlier one, so the lines inside P41's real_run and P46's _real_run_once and real_runs row are written in those
    # edits' own text above, each marked "P49 (D464)" (as D452 amended P31 to P43); the edits below are the rest.
    Edit("P49", "j2.py", r'''from . import runenv as j2_runenv      # P42 (D447): Sutra's copy of J2's j2_runenv.py, the environment a built script runs in
''', r'''from . import runenv as j2_runenv      # P42 (D447): Sutra's copy of J2's j2_runenv.py, the environment a built script runs in
from . import runout as j2_runout      # P49 (D464): Sutra's own module, the record code keeps of a real run
'''),
    Edit("P49", "j2.py", r'''        last = next((x.strip() for x in reversed(out.splitlines()) if x.strip()), "no output")
        where = f"in the sandbox, writing only {folder}" if cmd else "without a sandbox"
''', r'''        if capture is not None:      # P49 (D464): all of it for the caller's record; the receipt keeps the ends, as before
            capture.update(stdout=p.stdout or "", stderr=p.stderr or "")
        last = next((x.strip() for x in reversed(out.splitlines()) if x.strip()), "no output")
        where = f"in the sandbox, writing only {folder}" if cmd else "without a sandbox"
'''),
    Edit("P49", "j2.py", r'''    except subprocess.TimeoutExpired:
        return {"ran": True, "exit": None, "sha256": shas, "seconds": round(time.time() - t0, 2),
                "evidence": f"{shlex.join(rr['command'])} ran past''', r'''    except subprocess.TimeoutExpired as e:
        if capture is not None:      # P49 (D464): what it had printed when it was stopped
            capture.update(stdout=j2_runout.text_of(e.stdout), stderr=j2_runout.text_of(e.stderr))
        return {"ran": True, "exit": None, "sha256": shas, "seconds": round(time.time() - t0, 2),
                "evidence": f"{shlex.join(rr['command'])} ran past'''),
    Edit("P49", "j2_artifacts.py", r'''def _deliverable_extras(d):
''', r'''RUN_OUTPUT_KEYS = ("id", "run_output", "result", "created", "changed", "deleted", "files_truncated")      # P49 (D464): what a real
# run's receipt row gains (runout.record); the views read these, never "output"


def _deliverable_extras(d):
'''),
    # ---- P50 (D465): the tools builder is told a script reaches the internet through its environment's proxy settings
    Edit("P50", "j2.py", "def _tree_diff(before, after):\n", '''# P50 (D465): the tools builder, after P46's sentence in the same rule (here, after P46's lines: no edit splits an earlier one)
SCRIPT_NET_RULE += (" It reaches the internet through the proxy settings in its environment and never turns proxies off: the "
                    "real run reaches its hosts only through them.")


def _tree_diff(before, after):
'''),
    # ---- P52 (D468): a repeated hold or rejection changes something: an exact field edit, one agent's decision, or one question
    Edit("P52", "j2.py", r'''def granted_total(wfs):
''', r'''# P52 (D468): a field edit names its field by path ("completion_check", "atoms.0.constraints.1"); code only resolves the path
FIELD_FIXED = {"id", "status", "results", "agent_output", "met"}      # the run's own record inside a work atom: never edited
HOLD_FIELDS = ("purpose", "completion_check", "envelope", "atoms")      # what a held workflow may have edited (its stop_loss only, of the envelope)
REJECT_FIELDS = ("goal_gap", "purpose", "outputs", "completion_check", "dependencies", "covers", "fixes", "sections", "revises",
                 "replaces", "atoms", "real_run", "cause_change")      # never its price: that is Priority's
NOT_EDITABLE = {"change_plan", "audit_job", "priority_refused", "counter_limit", "no_price", "parts", "floor", "sections_cost",
                "cost_zero", "over_budget", "underpriced", "parked"}      # a rejection by these rules is about money or scope: no edit decides it
BATCH_RULES = {"real_run_covers", "real_run_checks", "dependencies", "atom_problems"}      # rules that also read the other rows of a proposal
WORK_KEYS = ("kind", "goal_gap", "purpose", "outputs", "completion_check", "dependencies", "covers", "fixes", "sections", "lld_sections",
             "atoms", "real_run", "revises", "replaces", "parts", "estimated_resources", "cause_change")
HELD_PLAIN = "two parts of its instructions disagree and the team could not settle it"      # code's own words, when Identity gave none
REFUSED_PLAIN = "its plan did not pass the checks and the team could not settle it"
HOLD_MAX, HOLD_EDITS = 4, 2      # a line of work held more often is a repeat whatever its labels; edited more often, it is asked about


def work_sig(w):
    """P52 (D468): what a proposal would build, as one comparable string: its fields, never its name, its id or its words about itself."""
    return json.dumps({k: w[k] for k in WORK_KEYS if w.get(k) not in (None, "", [], {})}, sort_keys=True, default=str)


def field_parts(path):
    """P52 (D468): a field path as its keys and list positions ("atoms.0.how.steps" or "atoms[0].how.steps")."""
    return [int(x) if x.isdigit() else x for x in re.split(r"[.\[\]]+", str(path or "").strip()) if x]


def field_key(path):
    """P52 (D468): a field path without its list positions, so the same field of a rewritten list compares equal."""
    return ".".join(x for x in field_parts(path) if isinstance(x, str))


def same_or_inside(path, folder):
    """P52 (D468): whether path is the folder or inside it, by file identity (links followed, a case variant is the same folder);
    by its resolved name when the folder is not there."""
    p, f = os.path.realpath(path), os.path.realpath(folder)
    try:
        s = os.stat(f)
    except OSError:
        return p == f or llm.inside(p, f)
    return any(os.path.exists(q) and os.path.samestat(os.stat(q), s) for q in _self_and_parents(p))


def has_field(row, path):
    """P52 (D468): whether the row has the field at this path (it may be empty)."""
    try:
        for x in field_parts(path):
            row = row[x]
    except (KeyError, IndexError, TypeError):
        return False
    return bool(field_parts(path))


def editable(parts, roots):
    """P52 (D468): whether an edit may name this path: under one of roots; of the envelope only stop_loss; inside a work atom only its
    wording, inputs and checks, never the whole atom or the list of atoms, and never the run's own record."""
    if not parts or parts[0] not in roots or FIELD_FIXED & set(parts):
        return False
    if parts[0] == "envelope":
        return parts == ["envelope", "stop_loss"]
    return parts[0] != "atoms" or parts[2:] == ["how", "steps"] or \
        len(parts) > 2 and parts[2] in ("goal", "context", "constraints", "expected_output", "verification")


def kept_checks(old, new, types=None):
    """P52 (D468): whether edited work atoms keep every check they had: the same atoms with the run's own record as it was, and each
    earlier check still there as it was but for its wording. Two exceptions: the words of a facts-present list may be renamed, never
    fewer (the names two fields disagree about), and a check of a type that is not one of `types` (when given) may be corrected.
    Checks may be added after them."""
    if not isinstance(old, list) or not isinstance(new, list) or len(old) != len(new):
        return old == new
    for a, b in zip(old, new):
        if not (isinstance(a, dict) and isinstance(b, dict)) or any(a.get(k) != b.get(k) for k in FIELD_FIXED):
            return False
        for field in ("expected_output", "verification"):
            xs, ys = a.get(field) or [], b.get(field) or []
            if not isinstance(ys, list) or len(ys) < len(xs):
                return False
            for x, y in zip(xs, ys):
                if not (isinstance(x, dict) and isinstance(y, dict)):
                    if x != y:
                        return False
                    continue
                if field == "verification" and types is not None and x.get("type") not in types and y.get("type") in types:
                    continue      # the validator can't run it as it is: corrected, not loosened
                words = x.get("type", x.get("kind")) == "facts-present" and isinstance(x.get("target"), list) and \
                    isinstance(y.get("target"), list) and len(y["target"]) >= len(x["target"]) and all(
                        isinstance(v, str) and v.strip() for v in y["target"])
                free = {"text"} | ({"target"} if words else set())
                if any(x.get(k) != y.get(k) for k in (set(x) | FIELD_FIXED | {"expect", "count"}) - free):
                    return False
    return True


def edit_fields(row, edits, roots, add=False, types=None):
    """P52 (D468): (a copy of row with the edits made, what was edited). An edit names an `editable` field and its whole new value;
    one that names another field, another type of value, or the value already there, is not made, nor one of a field the row lacks
    (unless add). None is made when the work atoms would lose a check (kept_checks)."""
    new, done = copy.deepcopy(row), []
    for e in edits if isinstance(edits, list) else []:
        parts = field_parts(e.get("field")) if isinstance(e, dict) else []
        if not editable(parts, roots):
            continue
        at, value = new, e.get("value")
        try:
            for x in parts[:-1]:
                at = at[x]
            old = at[parts[-1]] if isinstance(at, list) else at.get(parts[-1])
            if value in (None, "") or value == old or (type(old) is not type(value) if old is not None else
                                                       not add and not (parts[-1] in at and isinstance(value, str))):
                continue
            at[parts[-1]] = value
        except (KeyError, IndexError, TypeError, AttributeError):
            continue
        done.append({"field": str(e["field"]), "old": old, "new": value})
    if not kept_checks(row.get("atoms") or [], new.get("atoms") or [], types):
        return copy.deepcopy(row), []
    return new, done


def granted_total(wfs):
'''),
    Edit("P52", "j2.py", r'''    for f in [folder] + reads:
        if not (isinstance(f, str) and os.path.isabs(f)):
''', r'''    for what, f in [("folder", folder)] + [("reads", x) for x in reads]:
        n0 = len(out)
        if not (isinstance(f, str) and os.path.isabs(f)):
'''),
    Edit("P52", "j2.py", r'''            out.append(f"real_run folder {f!r} must be an absolute path")
            continue
''', r'''            out.append(f"real_run {what} {f!r} must be an absolute path")
            at_fields.append((what, f, False))
            continue
'''),
    Edit("P52", "j2.py", r'''            out.append(f"real_run folder {f} is not named in the brief or the Requester's answers: ask for it")
        if not os.path.isdir(p):
''', r'''            out.append(f"real_run {what} {f} is not named in the brief or the Requester's answers: ask for it")
        if not os.path.isdir(p):
'''),
    Edit("P52", "j2.py", r'''            out.append(f"real_run folder {f} is not an existing folder")
        elif p in ("/", home) or within(p, repo) or within(p, rd) or any(within(x, p) for x in (home, repo, rd)):
''', r'''            out.append(f"real_run {what} {f} is not an existing folder")
        elif p in ("/", home) or within(p, repo) or within(p, rd) or any(within(x, p) for x in (home, repo, rd)):
'''),
    Edit("P52", "j2.py", r'''            out.append(f"real_run folder {f} may not be /, the home folder, the repo, the run folder or a folder holding one")
        roots.append(p)
''', r'''            out.append(f"real_run {what} {f} may not be /, the home folder, the repo, the run folder or a folder holding one")
        if len(out) > n0:      # the last part: the only thing wrong is that nobody named it (the Requester's call)
            at_fields.append((what, f, len(out) == n0 + 1 and os.path.isdir(p) and not real_run_named(f, source)))      # P65 (D484)
        roots.append(p)
'''),
    Edit("P52", "j2.py", r'''        self.last_limit = None       # the last limit question: state then and the Requester's decision
''', r'''        # P52 (D468): what repeated, compared by structure: each held line of work (by its first workflow) with the fields and
        # checks held last time; the rejections (by key and line of work) already asked about; what each proposal would build
        # (work_sig, and its whole batch); a real run's folders nobody named, by workflow; the problem of each in plain words;
        # the ids of the work left unbuilt (_park) that the Requester has taken up again (_reopen)
        self.hold_log, self.rejects_asked, self.repeat_rows = {}, set(), {}
        self.prop_sig, self.wf_sig, self.refused_sig, self.prop_batch = {}, {}, {}, []
        self.denied_open = False
        self.unnamed, self.plain, self.reopened, self.refused_rows = {}, {}, set(), {}      # refused_rows: a rejected one's line and work, by its id
        self.last_limit = None       # the last limit question: state then and the Requester's decision
'''),
    Edit("P52", "j2.py", r'''                      'numbers your words describe as built or on the site; [] when none)}',
                      f"PASSED BY AUDIT (the only things you may describe as built or on the site): "
''', r'''                      'numbers your words describe as built or on the site; [] when none)'
                      + (', "recommended": int (the number of the option you recommend)' if h.get("repeat") else "") + '}',      # P52 (D468)
                      f"PASSED BY AUDIT (the only things you may describe as built or on the site): "
'''),
    Edit("P52", "j2.py", r'''        st = self._adapt_state()
''', r'''        same, ask = [], None
        if act != "POLICY_QUESTION":      # P52 (D468)
            wfs, same, ask = self._drop_identical(wfs)
        st = self._adapt_state()
'''),
    Edit("P52", "j2.py", r'''        if not wfs and (left := self._left_by_ruling()):
''', r'''        if not wfs and ask:      # P52 (D468): only the Requester can settle what was resubmitted
            return self._ask_settle(*ask)
        if not wfs and (same or any(w["status"] == "held" and self._first_of(w["id"]) in self.hold_log for w in self.workflows)) \
                and self._waiting_work():      # a hold nobody answered goes back to Coordination, where unchanged it is a repeat
            return self._handoff("coordination", kind="schedule")
        if not wfs and (left := self._left_by_ruling()):
'''),
    Edit("P52", "j2.py", r'''            key = json.dumps([name, rv, w.get("goal_gap") or w.get("purpose"), w.get("completion_check"), w.get("dependencies"), w.get("covers")], sort_keys=True, default=str)
            if key in seen:
''', r'''            seen_with = self._late_context(w)      # P52 (D468): what a rewritten done_test must agree with
            row_key = lambda: json.dumps([name, rv, w.get("goal_gap") or w.get("purpose"), w.get("completion_check"), w.get("dependencies"), w.get("covers"), seen_with], sort_keys=True, default=str)
            key = row_key()
            if key in seen:
'''),
    Edit("P52", "j2.py", r'''            jplan = {**plan, "workflows": [x for x in j2_change._wfs(plan) if x.get("name") != name] + [spec]}
            s = j2_realization.Session(log=lambda m: None)
''', r'''            spec = {**spec, **seen_with}      # P52 (D468)
            spec["inputs_from"] = self._stage_inputs(spec, names)      # P62 (D480)
            made = self._made_rows(w, batch, names, spec)      # P63 (D481): what it depends on that the plan never had
            spec["inputs_from"] += [x["name"] for x in made if x["name"] not in spec["inputs_from"]]
            jplan = self._plan_now({**plan, "workflows": j2_change._wfs(plan) + made}, spec, {as_int(i) for i in w.get("covers") or []},
                                   {x.get("name") for x in batch})
            s = j2_realization.Session(log=lambda m: None)
'''),
    Edit("P52", "j2.py", r'''            w["judge"] = seen[key] = j
            self.calls += s.calls
''', r'''            w["judge"] = seen[key] = seen[row_key()] = j      # P52 (D468): the improved row, checked again after an edit elsewhere, too
            self.calls += s.calls
'''),
    Edit("P52", "j2.py", r'''
    def _plan_row(self, name):
''', r'''
    def _late_context(self, w):
        """P52 (D468): the fixed parts of a proposal the improvement cannot change, so its done_test agrees with them, and why the
        work it replaces was held. runs/inbox-agent/j2-20261127-164638-ecbf: the improvement saw neither, and each time rewrote a
        corrected completion_check back to the names of the plan's older workflows (W-15, W-16, W-18)."""
        named = {str(x) for x in (w.get("replaces") if isinstance(w.get("replaces"), list) else [w.get("replaces")]) if x}
        old = [x["id"] for x in self.workflows if x["status"] in ("registered", "held") and (x["id"] in named or x["name"] == w.get("name"))]
        logs = [v for v in (self.hold_log.get(self._first_of(i)) for i in old) if v]
        why, said = [v["why"] for v in logs if v.get("why")], [v["answer"] for v in logs if v.get("answer")]
        atoms = [{k: a[k] for k in ("goal", "constraints", "how", "verification") if a.get(k)} for a in w.get("atoms") or [] if isinstance(a, dict)]
        return {**({"work_atoms": atoms, "agree_rule": "done_test must agree with work_atoms: the same names, commands and values"} if atoms else {}),
                **({"held_because": why} if why else {}), **({"requester_answers": said} if said else {})}

    def _plan_now(self, plan, spec, covers=(), batch=()):
        """P52 (D468): the plan as it stands, for judging and improving spec: a planned workflow that is registered reads as it was
        registered, and one never registered (nor proposed in this batch) whose items the proposal covers (charter numbers, as the
        plan writes them) is spec's work now: spec reads what it read and its readers read spec, unless spec itself reads them (the
        plan never gets a cycle it did not have). The stored plan is the first plan's record and stays as it was made."""
        live = {self._plan_name(x["name"]): x for x in self.workflows if x["status"] in ("registered", "held", "running", "done")}
        lst, gone, out = j2_realization.lst, {}, []
        for x in j2_change._wfs(plan):
            n, d = x.get("name"), {as_int(i) for i in lst(x.get("delivers"))}
            if n == spec["name"]:
                continue
            if n in live:
                out.append({**x, "done_test": live[n].get("completion_check") or x.get("done_test")})
            elif d and d <= set(covers) and n not in batch:
                gone[n] = x
            else:
                out.append(x)
        rows = {x.get("name"): x for x in out}
        to = lambda i: spec["name"] if i in gone else i

        def reads(n):      # every row n reads, directly or through others
            seen, todo = set(), [n]
            while todo:
                for i in map(to, lst((rows.get(todo.pop()) or {}).get("inputs_from"))):
                    if i not in seen:
                        seen.add(i)
                        todo.append(i)
            return seen
        mine = [i for i in spec["inputs_from"] if i not in gone]
        mine += [i for x in gone.values() for i in lst(x.get("inputs_from")) if to(i) != spec["name"] and spec["name"] not in reads(i)]
        up = set(mine).union(*map(reads, mine))
        out = [{**x, "inputs_from": [i for i in dict.fromkeys(map(to, lst(x.get("inputs_from"))))
                                     if not (i == spec["name"] and x.get("name") in up and i not in lst(x.get("inputs_from")))]} for x in out]
        return {**plan, "workflows": out + [{**spec, "inputs_from": list(dict.fromkeys(mine))}]}

    def _plan_row(self, name):
'''),
    Edit("P52", "j2.py", r'''        # J2_REALIZATION: register in the plan's run order, each under the id of its place in the plan (W-1 is the first
''', r'''        self.repeat_rows.update({x.get("name") or "?": x for x in batch})      # P52 (D468): the rows a repeated rejection names
        # J2_REALIZATION: register in the plan's run order, each under the id of its place in the plan (W-1 is the first
'''),
    Edit("P52", "j2.py", r'''            registered.append(wf)
''', r'''            registered.append(wf)
            sig = json.loads(self.prop_sig.get(name) or "{}")      # P52 (D468): as proposed, without what it replaces
            self.wf_sig[wf["id"]] = work_sig({**sig, "replaces": None}) if sig else None
'''),
    Edit("P52", "j2.py", r'''        c = self.change
        mine = {x["name"] for x in self.workflows if c and x.get("change") == c["id"]}
''', r'''        for x in self.rejections[n0:]:      # P52 (D468): the same work in the same state would be refused for the same reason
            if x["key"] and x["key"][0] not in NOT_EDITABLE and (sig := self.prop_sig.get(x["workflow"])):
                self.refused_sig[sig] = {"reason": x["reason"], "state": self._work_state(), "key": x["key"], "batch": self.prop_batch,
                                         "finding": x["key"][0] == "real_run_checks" and self._sig_finding(sig)}      # P54 (D470)
        c = self.change
        mine = {x["name"] for x in self.workflows if c and x.get("change") == c["id"]}
'''),
    Edit("P52", "j2.py", r'''        self.hold_bounces += 1
''', r'''        problems = self._hold_problems(held, waits)      # P52 (D468)
        kept = copy.deepcopy(self.hold_log)
        try:
            if self._settle_holds(held, waits, problems):
                return
        except BaseException:      # a budget stop (P51 takes the turn again) or a failed call: a question never shown was not asked;
            # an edit that was made stays made, and counted, and what was parked is in the file too
            made = {k: v for k, v in self.hold_log.items() if v["edits"] > kept.get(k, {}).get("edits", 0)}
            self.hold_log = {**kept, **made}
            self.save("workflows.json", self.workflows)
            raise
        self.hold_bounces += 1
'''),
    Edit("P52", "j2.py", r'''                      + ". Address the missing conditions, or DISPUTE a HOLD you think is wrong.")
''', r'''                      + (f". The fields to change, as Coordination named them: {json.dumps(problems, ensure_ascii=False)}" if problems else "")
                      + ". Address the missing conditions, or DISPUTE a HOLD you think is wrong.")
'''),
    Edit("P52", "j2.py", r'''            missing = [f for f in self.REQUIRED if not (w.get(f) or (f == "goal_gap" and w.get("purpose")))]
''', r'''            if got := self._parked_by(w):      # P52 (D468): left unbuilt, and the Requester has said nothing since
                refused.append(self._reject(name, f"it redoes {got['name']}, which is not built because nothing settled its problem; it "
                                                  "waits for the Requester", ("parked",)))
                continue
            missing = [f for f in self.REQUIRED if not (w.get(f) or (f == "goal_gap" and w.get("purpose")))]
'''),
    Edit("P52", "j2.py", r'''            if old["status"] not in ("registered", "held"):
                continue
            if old["id"] in named''', r'''            left = self._is_parked(old) and old["id"] in self.reopened | set(self.refused_rows)      # P52 (D468): left unbuilt, taken up again
            if (fix or old["status"] not in ("registered", "held")) and not left:
                continue
            if left and (mine := set(self._left_items(old))) and mine <= set(self._left_items(wf)) or old["id"] in named'''),
    Edit("P52", "j2.py", r'''                                                                         self._page_ready())), done=True,
''', r'''                                                                         self._page_ready()))
                  + "".join(f" {x}." for x in self._parked_lines() if x not in str(r.get("to_requester"))), done=True,      # P52 (D468)
'''),
    Edit("P52", "j2.py", r'''        if wf.get("revises"):
            return
        named = {str(x) for x in replaces''', r'''        fix = bool(wf.get("revises"))
        named = {str(x) for x in replaces'''),
    Edit("P52", "j2.py", r'''        if missed:
            self._event("validator", "replaces"''', r'''        if missed and not fix:
            self._event("validator", "replaces"'''),
    Edit("P52", "j2.py", r'''            if not self.goal:
                self.request = last_user
''', r'''            self._reopen()      # P52 (D468)
            if not self.goal:
                self.request = last_user
'''),
    Edit("P52", "j2.py", r'''        if limit and self.last_limit:
            self.last_limit["decision"] = decision
''', r'''        if limit and decision == "continue":
            self._reopen()      # P52 (D468)
        if limit and self.last_limit:
            self.last_limit["decision"] = decision
'''),
    Edit("P52", "j2.py", r'''        if self._milestone(r):                 # a goal''', r'''        if not self._parked_lines() and self._milestone(r):      # P52 (D468)      # a goal'''),
    Edit("P52", "j2.py", r'''            return f"Stopped {why}: nothing was built."
''', r'''            return f"Stopped {why}: nothing was built." + "".join(f" {x}." for x in self._parked_lines())      # P52 (D468)
'''),
    Edit("P52", "j2.py", r'''        self.post("identity", "Your design documents are ready." if len(self.docset) > 1 else
                  "Your document is ready." if self.docset else self._page_ready(), done=True, to_user=True, next="user")
''', r'''        self.post("identity", ("Your design documents are ready." if len(self.docset) > 1 else
                  "Your document is ready." if self.docset else self._page_ready()) + "".join(f" {x}." for x in self._parked_lines()),
                  done=True, to_user=True, next="user")      # P52 (D468)
'''),
    Edit("P52", "j2.py", r'''                for i in self._wf_items(w):
                    out.setdefault(("item", i), f"{crit[i - 1]} (not built yet)")
''', r'''                for i in self._wf_items(w):
                    out.setdefault(("item", i), f"{crit[i - 1]} (not built yet)")
                if self._is_parked(w) and not self._left_items(w):      # P52 (D468): left unbuilt, and no item names it
                    out.setdefault(("parked", w["id"]), f"{self._called(w['name'])} (not built yet)")
'''),
    # Decide for me answers only a detail: what a question is about is a field
    Edit("P52", "j2.py", r'''AUTO_CAP = int(os.getenv("J2_AUTO_CAP") or 6)
''', r'''# P52 (D468): what a question is about, a field of the agent that asks (never read from its words); Decide for me answers only a detail
ABOUT = ("detail", "access", "risk", "money", "scope", "outward", "data")
ABOUT_FMT = ('"about": "detail"|"access"|"risk"|"money"|"scope"|"outward"|"data" (what the question is about: "detail" only when the answer '
             'changes none of these: what may be opened, read or used; a risk; money; what gets built or left out; anything sent or done '
             'outside this run; someone\'s data)')
AUTO_CAP = int(os.getenv("J2_AUTO_CAP") or 6)
'''),
    Edit("P52", "j2.py", r'''                        **({"kind": x["kind"]} if isinstance(x, dict) and x.get("kind") in ("decision", "fact") else {}),
''', r'''                        **({"about": x["about"]} if isinstance(x, dict) and x.get("about") in ABOUT else {}),      # P52 (D468)
                        **({"kind": x["kind"]} if isinstance(x, dict) and x.get("kind") in ("decision", "fact") else {}),
'''),
    Edit("P52", "j2.py", r'''        say = to_requester(say, question=not questions, keep=src)
''', r'''        say = to_requester(say, question=not questions, keep=src)
        about = [q.get("about") or ("detail" if llm.MOCK else "unsaid") for q in questions]      # P52 (D468): the mock's questions say nothing
        questions = [{k: v for k, v in q.items() if k != "about"} for q in questions]
'''),
    Edit("P52", "j2.py", r'''                      '(0-4)}] (when enough is false), "email_updates"''', r'''                      '(0-4)' + (", " + ABOUT_FMT if self.auto else "") + '}] (when enough is false), "email_updates"'''),
    Edit("P52", "j2.py", r'''                                    "options": ["Keep them in scope", "Drop them"]}],
''', r'''                                    "options": ["Keep them in scope", "Drop them"], "about": "scope"}],      # P52 (D468)
'''),
    Edit("P52", "j2.py", r'''                  'if one does)}|null') + "}")
''', r'''                  'if one does)' + (", " + ABOUT_FMT if self.auto else "") + '}|null') + "}")
'''),
    Edit("P52", "j2.py", r'''                      '"user_question": {"question": str, "options": [str] (0-4)}|null, '
''', r'''                      '"user_question": {"question": str, "options": [str] (0-4)' + (", " + ABOUT_FMT if self.auto else "") + '}|null, '
'''),
    Edit("P52", "j2.py", r'''                      '"requester_questions": [{"question": str, "kind": "decision"|"fact", "item": int|null}], '
''', r'''                      '"requester_questions": [{"question": str, "kind": "decision"|"fact", "item": int|null'
                      + (", " + ABOUT_FMT if self.auto else "") + '}], '
'''),
    # ---- P54 (D470): run blockers: a check's target, a removed stage, a send the planner lists, a real run over finished work.
    # Lines inside an earlier patch's text are changed in that Edit, each marked "P54 (D470)" (no edit splits an earlier one).
    Edit("P54", "j2.py", r'''def check_problems(a, source, types=CHECK_TYPES, upstream="", ranges=False, tag=False, rules=None):
''',
         r'''# P54 (D470): what the target of an item's check must be, in one plain sentence per type: the intake prompt, the charter's refusal
# and the gate's warning all say these words. A type that is not here reads no target (real-run, render-check).
TARGET_NEEDS = {
    "ids-unique": 'target is an id prefix of 1 to 3 capital letters, such as "R" for R1, R2, ..., never a section\'s name',
    "heading-present": "target is the heading's own text",
    "section-not-empty": "target is the heading's own text; expect is the minimum number of words (null: 1)",
    "facts-present": "target is the fact, or a list of facts, each copied exactly as the result must show it",
    "file-exists": "target is one file's path inside the output folder, such as \"index.html\"",
    "test-passed": "target is one test file's path inside the output folder",
    "grep-count": "target is the text to look for, such as a section id; expect is the exact count, a number of 0 or more",
    "element-count": "target is one id or class; expect is the exact count, a number of 0 or more",
    "named-test": "target is one of " + ", ".join(NAMED_TESTS),
    "tap-targets": "target is one id or class; expect is the minimum size in px",
    "behavior-steps": f"target is a list of 1 to {j2_check.MAX_STEPS} steps, each starting with one of {', '.join(j2_check.STEP_ARGS)}"}


def target_ok(c):
    """P54 (D470): False when no build could ever pass this check, because of how its target (or a counting type's expect) is
    written. Reads the check alone: never the built text, the item or the brief. A target that could pass but does not is
    True: it still blocks. real-run and render-check read no target: True."""
    t, x = c.get("type"), c.get("target")
    if t == "ids-unique":
        return isinstance(x, str) and bool(re.fullmatch(r"[A-Z]{1,3}", x))
    if t in HEADING_CHECKS:
        many = x if isinstance(x, list) else [x]
        return bool(many) and all(heading_target(h) for h in many)
    if t == "facts-present":
        many = x if isinstance(x, list) else [x]
        return bool(many) and all(bool(f.strip()) if isinstance(f, str) else type(f) in (int, float) for f in many)
    if t in ("file-exists", "test-passed"):
        if t == "test-passed" and isinstance(x, list):
            x = x[0] if x else None      # sandbox_rerun's own reading
        return isinstance(x, str) and bool(x.strip()) and not os.path.isabs(x) and \
            os.path.normpath(x).replace(os.sep, "/").split("/")[0] != ".."
    if t in ("grep-count", "element-count"):
        try:
            return isinstance(x, str) and bool(x.lstrip("#.")) and as_int(c.get("expect"), -1) >= 0      # run_check's own reader
        except OverflowError:      # an infinite number
            return False
    if t == "named-test":
        return x in NAMED_TESTS
    if t == "tap-targets":
        return isinstance(x, str) and bool(x.strip())
    if t == "behavior-steps":
        try:
            return isinstance(x, list) and 0 < len(x) <= j2_check.MAX_STEPS and all(j2_check.parse_step(s) for s in x)
        except ValueError:
            return False
    return True


# P54 (D470): the types whose target is one string, so a list of exactly one string is read as that string
ONE_TARGET = ("ids-unique", "heading-present", "section-not-empty", "file-exists", "grep-count", "element-count", "named-test", "tap-targets")


def repaired_checks(c, kind):
    """P54 (D470): the checks that replace this one when only the way its target is written is wrong ([] = nothing to repair):
    a list of one string is that string; an ids-unique target that names a section is the id prefix the type's own template
    declares for it; a heading read loosely (loose_heading) is the section it then names exactly; a list of headings is one
    check each. Only declared data decides (the template's section names and prefixes), never a document, and never a fact."""
    t, x = c.get("type"), c.get("target")
    if t in ONE_TARGET and isinstance(x, list) and len(x) == 1 and isinstance(x[0], str):
        x = x[0]
    secs = {squash(s["section"]): s for s in j2_types.template(kind)}
    if t in HEADING_CHECKS:
        many = x if isinstance(x, list) else [x]
        fixed = [loose_heading(h) if squash(loose_heading(h)) in secs else h for h in many]
        new = fixed if isinstance(x, list) else fixed[:1]
    elif t == "ids-unique" and isinstance(x, str) and not target_ok({**c, "target": x}):
        hit = secs.get(squash(x)) or secs.get(squash(loose_heading(x))) or {}
        ids = [r["prefix"] for r in hit.get("rules") or [] if r.get("rule") == "ids_sequential"]
        new = ids if len(ids) == 1 else [x]
    else:
        new = [x]
    out = [{**c, "target": h} for h in new]
    return out if new != [c.get("target")] and all(map(target_ok, out)) else []


def check_problems(a, source, types=CHECK_TYPES, upstream="", ranges=False, tag=False, rules=None):
'''),
    Edit("P54", "j2.py", r'''def corrected_check(c, doc):
''',
         r'''def loose_heading(t):
    """A heading target read loosely: no leading #, emphasis, trailing colon or period, or trailing word section or heading."""
    return re.sub(r"\s*\b(?:section|heading)\s*$", "", re.sub(r"[*_`]+|[:.]+$", "", heading_target(t)), flags=re.I).strip()


def corrected_check(c, doc):
'''),
    Edit("P54", "j2.py", r'''        loose = re.sub(r"\s*\b(?:section|heading)\s*$", "", re.sub(r"[*_`]+|[:.]+$", "", heading_target(target)),
                       flags=re.I).strip()
''',
         r'''        loose = loose_heading(target)
'''),
    Edit("P54", "j2.py", r'''    def _stages_finished(self):
        """The last stage left in the chain is done''',
         r'''    # ---- P54 (D470): a later stage the Requester asks to leave out is taken out of the plan here, and nowhere else
    def _removable(self, h):
        """The stages an Identity reply to h may leave out: the later ones, when the Requester typed an answer or a change
        request. A click, an option's own text, Decide for me and a dollar answer leave none out."""
        said = str(h.get("answer") or h.get("change") or "").strip()
        offered = [str(o).strip() for q in h.get("asked") or [] for o in (q.get("options") or [] if isinstance(q, dict) else [])]
        last = next((m for m in reversed(self.chat) if m["who"] == "user"), {})
        if not said or h.get("usd") or ONLY_PICK.fullmatch(said) or said in offered or last.get("auto"):
            return []
        return self.stages[self.stage_i + 1:]

    def _stage_fmt(self, h):
        """The reply field and the task line for leaving stages out ("" and "" when none can be: the prompt stays as it was)."""
        later = self._removable(h)
        if not later:
            return "", ""
        return ('"drop_stages": [str] (keys of STAGES STILL TO MAKE that the Requester asked to remove from this run; [] '
                'otherwise), ',
                f"\nSTAGES STILL TO MAKE (key: what it is): {json.dumps({k: self._sw(k) for k in later}, ensure_ascii=False)}. "
                "drop_stages lists only a stage the Requester's words ask to remove from this run. Code removes it and tells "
                "the Requester what was left out and what was not; never say yourself that a stage was removed.")

    def _stage_needs(self, k):
        """The documents stage k is made from: what its type declares (depends_on), and what the run's own plan says (a
        workflow that serves k takes input from one that serves the document). A send needs no particular one. When it
        can't be worked out, every document."""
        if k in j2_send.DEEDS:
            return set()
        try:
            needs = set(next((t.get("depends_on") or [] for t in j2_types.entries() if t.get("name") == k), []))
            if os.path.exists(os.path.join(self.dir, "deliverables.json")):
                with open(os.path.join(self.dir, "deliverables.json"), encoding="utf-8") as f:
                    wfs = (json.load(f).get("plan") or {}).get("workflows") or []
                by = {w["name"]: w.get("serves") for w in wfs}
                needs |= {by.get(x) for w in wfs if w.get("serves") == k for x in w.get("inputs_from") or []}
            return (needs - {k}) & set(self.docset)
        except Exception:  # noqa: BLE001  fail closed: no document is left out
            return set(self.docset)

    def _drop_stages(self, keys):
        """Takes these later stages out of the plan and says so; a document a later stage that stays is made from is not left
        out, and the line says which stage needs it. Settled as one set. Returns the keys left out."""
        later = self.stages[self.stage_i + 1:]
        if bad := [k for k in keys if k not in later]:
            self._event("system", "drop_stages", f"not a stage still to be made: {bad}")
        gone, kept, needs = [k for k in dict.fromkeys(keys) if k in later], {}, {k: self._stage_needs(k) for k in later}
        while hit := next(((k, b) for k in gone for b in later if b not in gone and k in needs[b]), None):
            gone.remove(hit[0])
            kept[hit[0]] = hit[1]
        if gone:
            self.stages = [k for k in self.stages if k not in gone]
            self.docset = [k for k in self.docset if k not in gone]
            self._event("system", "drop_stages", f"left out: {gone}")
            self.post("system", f"Left out on the Requester's decision: {and_list(self._sw(k) for k in gone)}.")
        for k, b in kept.items():
            self._event("system", "drop_stages", f"{k} not left out: {b} needs it")
            self.post("system", f"{self._sw(k)[0].upper() + self._sw(k)[1:]} is not left out: {self._sw(b)} is still to be made and is written from it.",
                      warning=True)
        return gone

    def _hear_stages(self, r, h):
        """Applies a reply's drop_stages, before anything else the reply decides. Code's words replace Identity's about it.
        True when the reply asked to leave a stage out (done or refused)."""
        if not self._removable(h):
            return False
        asked = r.get("drop_stages")
        asked = asked if isinstance(asked, list) and all(isinstance(k, str) for k in asked) else []
        gone = self._drop_stages(asked)
        left = [self._sw(k) for k in self.stages[self.stage_i + 1:]]
        todo = f"Still to be made: {and_list(left)}." if left else "Nothing else is left to make after this."
        if not asked:
            if not h.get("attempt") and not h.get("facts_reasked"):      # said once for one answer
                self.post("system", todo)
            return False
        if gone and h.get("answer") and self.decisions:
            self.decisions[-1]["left_out"] = gone
        out = f"Got it. We'll leave out {and_list(self._sw(k) for k in gone)}." if gone else "Nothing was left out."
        self.post("identity", f"{out} {todo}", to_user=True, next="user")
        r.update(to_requester="", say="", to_agents=f"{'The Requester left out ' + and_list(self._sw(k) for k in gone) + '. ' if gone else ''}{todo}")
        return True

    def _stage_opts(self, q, h):
        """The question and handoff of a limit question asked again after a stage was left out: without the option that stops
        the whole run and without stage words, the choices and amounts still matching the options (FR-32 as cut)."""
        keep = [i for i, c in enumerate(h.get("choices") or []) if c != "stop"]
        pick = lambda xs: [xs[i] for i in keep if i < len(xs)]
        mark = " (recommended)"      # P52 (D468): the mark at an option's end is no stage word, so it stays
        cut = lambda o: o.split(THEN_ON)[0] + (mark if THEN_ON in o and o.endswith(mark) else "")
        q = {**q, "question": "What should the team do now?", "options": [cut(o) for o in pick(q.get("options") or [])],
             **({"budget": pick(q["budget"])} if q.get("budget") else {})}
        return q, {**h, "choices": pick(h.get("choices") or [])}

    def _stages_finished(self):
        """The last stage left in the chain is done'''),
    Edit("P54", "j2.py", r'''ONLY_PICK = re.compile(r"\s*(option\s*)?[1-9]\s*[.:)]?\s*", re.I)
''',
         r'''ONLY_PICK = re.compile(r"\s*(option\s*)?[1-9]\s*[.:)]?\s*", re.I)
THEN_ON = ". Then the team goes on with "      # P54 (D470): how the limit question's "finish as it is" names the stages after it
'''),
    Edit("P54", "j2.py", r'''                        if gaps else "") + (f". Then the team goes on with {and_list(self._sw(k) for k in later)}"
                                            if later else ""))''',
         r'''                        if gaps else "") + (THEN_ON + and_list(self._sw(k) for k in later) if later else ""))'''),
    Edit("P54", "j2.py", r'''        self.decisions[-1].update(decision=decision, **({"budget_added": add} if add else {}),
                                  **({"left_out": named} if decision == "drop" else {}))
        if decision == "ship":
            left =''',
         r'''        gone = self._drop_stages(named) if decision == "drop" else []      # P54 (D470)
        if decision == "drop" and not gone:      # every one of them is still needed: the reason is said, the question asked again
            return self._reask(q, h, [k for k in h if k not in ("answer", "asked", "why")], clear=True)
        self.decisions[-1].update(decision=decision, **({"budget_added": add} if add else {}))
        if decision == "ship":
            left ='''),
    Edit("P54", "j2.py", r'''        if decision == "drop":
            gone = [k for k in dict.fromkeys(named) if k in self.stages[i + (1 if h.get("started") else 0):]]
            self.stages = [k for k in self.stages if k not in gone]
            self.docset = [k for k in self.docset if k not in gone]
''',
         r'''        if decision == "drop":      # P54 (D470): what _drop_stages left out
'''),
    Edit("P54", "j2.py", r'''            self.post("system", f"Left out on the Requester's decision: {and_list(self._sw(k) for k in gone)}.")
            self.decisions[-1]["left_out"] = gone
''',
         r'''            self.decisions[-1]["left_out"] = gone      # said by _drop_stages (P54, D470)
'''),
    Edit("P54", "j2.py", r'''            tag = f"{kind}-" if len(self.stages) > 1 else ""
''',
         r'''            tag = f"{kind}-" if self.site_tag else ""      # P54 (D470): one prefix for the run, whatever number of stages is left
'''),
    Edit("P54", "j2.py", r'''        stages = [k for k in t["stages"] if k in j2_types.names()]
        extra = [''',
         '        out = {k for d in self.decisions for k in d.get("left_out") or []}      # P54 (D470): what the Requester left out stays out\n        stages = [k for k in t["stages"] if k in j2_types.names() and k not in out and not self._doc_type(k)]      # P56 (D472)\n        if gone := [k for k in t["stages"] if k in j2_types.names() and self._doc_type(k)]:\n            self.post("system", f"Left out of the run template: {\', \'.join(gone)} (document stages are planned as files now).")\n        extra = ['),
    Edit("P54", "j2.py", '        r = self.call("identity", \'{"say": str (when you ask: to the Requester), \' + REPLY_FMT + \' (when enough is \'',
         '        drop_fmt, drop_task = self._stage_fmt(h)      # P54 (D470)\n        r = self.call("identity", \'{"say": str (when you ask: to the Requester), \' + REPLY_FMT + \' (when enough is \''),
    Edit("P54", "j2.py", r''''progress updates by email), ' + kinds_fmt + '"goal": ''',
         r''''progress updates by email), ' + drop_fmt + kinds_fmt + '"goal": '''),
    Edit("P54", "j2.py", r'''                      + ("\nRecord the charter now (enough=true) from what you have." if last else ""), mock,
''',
         r'''                      + ("\nRecord the charter now (enough=true) from what you have." if last else "") + drop_task, mock,
'''),
    Edit("P54", "j2.py", r'''        qs = clean_questions(r.get("questions"))
        if not r.get("enough") and not last and qs:
            return self._ask_user(r.get("say", "")''',
         r'''        self._hear_stages(r, h)      # P54 (D470): before its questions, its charter or a refusal
        qs = clean_questions(r.get("questions"))
        if not r.get("enough") and not last and qs:
            return self._ask_user(r.get("say", "")'''),
    Edit("P54", "j2.py", r'''                         "leaving out can come together. Code applies it. The Requester's decision is final: you may "
                         "say what won't fit in the budget, never refuse it." if limit else ""), mock)
''',
         r'''                         "leaving out can come together. Code applies it. The Requester's decision is final: you may "
                         "say what won't fit in the budget, never refuse it." if limit else "") + drop_task, mock)
        heard = not coded and self._hear_stages(r, h)      # P54 (D470): before the decision is acted on
'''),
    Edit("P54", "j2.py", r'''            if decision == "drop" and not drops:
                # the option itself''',
         r'''            if heard and decision == "drop" and not drops:
                decision = None      # P54 (D470): leaving a stage out is never by itself "leave out the failing items"
            if decision == "drop" and not drops:
                # the option itself'''),
    Edit("P54", "j2.py", r'''                return self._reask(q, h, ("kind", "limit", "choices", "failing_items", "resume", "drop_texts",
''',
         r'''                return self._reask(*(self._stage_opts(q, h) if heard else (q, h)), ("kind", "limit", "choices", "failing_items", "resume", "drop_texts",
'''),
    Edit("P54", "j2.py", r'''    def _reask(self, q, h, keys):
        """An answer that names no option: asked again, every time, never defaulted. It can't loop: each re-ask is a
        pause only a new Requester message resumes, and Decide for me answers with a bare option number."""
        if self.decisions:
            self.decisions[-1]["unclear"] = True
        self._event("identity", "unclear_answer", f"answer to '{q.get('question')}' names no option")
''', r'''    def _reask(self, q, h, keys, clear=False):
        """An answer that names no option: asked again, every time, never defaulted. It can't loop: each re-ask is a
        pause only a new Requester message resumes, and Decide for me answers with a bare option number. clear (P54, D470): the
        answer was clear and can't be done (the reason is said): asked again without calling it unclear."""
        if self.decisions and not clear:
            self.decisions[-1]["unclear"] = True
        if not clear:
            self._event("identity", "unclear_answer", f"answer to '{q.get('question')}' names no option")
'''),
    Edit("P54", "j2.py", r'''    mock_deliverables = None      #''',
         r'''    mock_sends = None             # offline: the planner's sends, set per test (default: the mock's reading of the brief, P54)
    mock_deliverables = None      #'''),
    Edit("P54", "j2.py", r'''            self.outcome = "Stopped: the plan chose nothing J2 can build."
            return None
''',
         r'''            self.outcome = "Stopped: the plan chose nothing J2 can build."
            return None
        sends = r["plan"].get("sends")      # P54 (D470): the planner read the brief and lists the sends; code reads no word of it
        sends = sends if isinstance(sends, list) else []
        can = ("send_email", "send_slack_message")
        if other := [s for s in sends if s not in can]:
            self._event("adaptation", "sends", f"not a send this run can make: {other}")
        self.plan_sends = [k for k in can if k in sends]
'''),
    Edit("P54", "j2.py", r'''        said = [self.request] + [x["answer"] for x in self.intake]
        with llm.tagged(function="adaptation", step=2, cycle=self.cycle''',
         '        said = [self.request] + [x["answer"] for x in self.intake]\n        self.plan_sends = []      # P54 (D470): set by _deliverables from the plan; a run template used in part has none\n        if self.output and self._doc_type(self.output):      # P56 (D472): a start-page choice of a document type is not used\n            self.post("system", f"The start page chose {j2_types.info(self.output)[\'label\']}, a document type; the plan "\n                                "decides what is built, so that choice is not used.")\n            self.output, self.out, self.doc, self.folder = None, None, False, False\n        with llm.tagged(function="adaptation", step=2, cycle=self.cycle'),
    Edit("P54", "j2.py", r'''        deeds = j2_send.detect_deeds(*said)
        for k in deeds:''',
         r'''        deeds = self.plan_sends
        for k in deeds:'''),
    Edit("P54", "j2.py", r'''    def _real_run_items(self, pending=False):
''',
         r'''    def _real_rows(self):
        """P54 (D470): every real_run row of this stage's workflows in this run folder's receipts.jsonl, in order (a follow-up
        copies the file, so a parent's rows count): the one record of what a real run did. An earlier stage's rows are not
        read: its item numbers are another charter's."""
        mine = {w["id"] for w in self.workflows}
        try:
            with open(os.path.join(self.dir, "receipts.jsonl"), encoding="utf-8") as f:
                return [x for x in (json.loads(line) for line in f if '"real_run"' in line)
                        if x.get("type") == "real_run" and x.get("workflow") in mine]
        except OSError:
            return []

    def _real_run_receipt(self, t):
        """P54 (D470): (row, passed) of the latest real run that checks item t, across workflows; (None, None) when there is
        none. passed: it ran, exited 0 and Audit passed this item (a mismatch, no finding and a run not judged are no PASS in
        the row); a row without Audit's verdicts is from before P33."""
        n = self._no(t)
        row = next((x for x in reversed(self._real_rows()) if n in {as_int(c) for c in x.get("checks") or []}), None)
        if row is None:
            return None, None
        ok = row.get("ran") is True and row.get("exit") == 0
        return row, ok and ("audit" not in row or (row["audit"].get(str(n)) or {}).get("verdict") == "PASS")

    def _own_check(self, t):
        """P54 (D470): item t has a recorded check of its own (a test, a file, facts), so a real run's receipt is one more condition, never a substitute."""
        return (((self.goal or {}).get("item_checks") or {}).get(t) or {}).get("type") not in (None, "real-run")

    def _real_run_items(self, pending=False, own=False):
'''),
    Edit("P54", "j2.py", r'''        try:
            with open(os.path.join(self.dir, "receipts.jsonl"), encoding="utf-8") as f:
                recs = [json.loads(x) for x in f if '"real_run"' in x]
        except OSError:
            recs = []
        rec = next((x for x in reversed(recs) if x.get("type") == "real_run"
                    and n in {as_int(c) for c in x.get("checks") or []}), None)
''',
         r'''        rec = next((x for x in reversed(self._real_rows()) if n in {as_int(c) for c in x.get("checks") or []}), None)      # P54 (D470)
'''),
    Edit("P54", "j2.py", r'''                for t in dict.fromkeys(self._real_run_items(pending=True))]
''',
         r'''                for t in dict.fromkeys(self._real_run_items(pending=True, own=True))]      # P54 (D470): whatever check it has
'''),
    Edit("P54", "j2.py", r'''                checks = w["real_run"].get("checks") or []
                at = self._item_at()
''',
         r'''                checks = w["real_run"].get("checks") or []
                at = self._item_at()
                finding, two = self._real_run_finding(w, checks, planned)      # P54 (D470): an open finding with no item becomes the item
'''),
    Edit("P54", "j2.py", r'''                       else ["real_run checks is empty: a real run decides the done-when item(s) only running it on the "
''',
         r'''                       else [two] if two else [] if finding      # P54 (D470)
                       else ["real_run checks is empty: a real run decides the done-when item(s) only running it on the "
'''),
    Edit("P54", "j2.py", r'''        for row in results:
            if row["pass"] and row["item"] not in paid:
                kind = item_kind''',
         r'''        for row in results:
            if (((self.goal or {}).get("item_checks") or {}).get(row["criterion"]) or {}).get("type") == "real-run":
                continue      # P54 (D470): no workflow covers an item only a real run decides
            if row["pass"] and row["item"] not in paid:
                kind = item_kind'''),
)

OTHER_EDITS = (
    # ---- P51 (D467): a budget stop's receipt is no failed check
    Edit("P51", "j2_artifacts.py", r'''        ok = sum(1 for r in rs if isinstance(r, dict) and (r.get("pass") is True or r.get("met") is True))
''', r'''        rs = [r for r in rs if not (isinstance(r, dict) and r.get("type") == "budget_stop")]      # P51 (D467): a stop is no check
        ok = sum(1 for r in rs if isinstance(r, dict) and (r.get("pass") is True or r.get("met") is True))
'''),
    # ---- P1 in the other modules: the rule (apply_p1) did the imports; the sys.path insert of j2_agent_views is an anchor edit
    Edit("P1", "j2_agent_views.py", "if HERE not in sys.path:\n    sys.path.insert(0, HERE)\n",
         "# P1: the siblings are package-relative, nothing is put on the import path\n"),
    # ---- P2: j2_realization
    Edit("P2", "j2_realization.py", 'AGENTS = os.path.join(HERE, "agents", "j2")\n',
         'AGENTS = os.getenv("J2_AGENTS_DIR") or os.path.join(HERE, "agents", "j2")     # P2: J2_AGENTS_DIR replaces the folder\n'),
    # ---- P7: the planner and judge calls
    Edit("P7", "j2_realization.py", r'''        t0 = time.time()
        raw = llm.ask(system, user, mock, max_tokens=16000, effort="high", json_mode=True)
''', r'''        t0 = time.time()
        purpose = "change" if llm.current_tag().purpose == "change" else ("plan" if who == "adaptation" else "judge")
        with llm.tagged(role="planner" if who == "adaptation" else "judge", purpose=purpose):      # P7
            raw = llm.ask(system, user, mock, max_tokens=16000, effort="high", json_mode=True)
'''),
    # ---- P46 (D452, moved from P44): plan_goal returns its calls (the trail) only when asked, for J2's deliverables planner
    Edit("P46", "j2_realization.py", '''def plan_goal(goal, web=True, out_dir=None, log=print, mocks=None, extra="", types=None):
''', 'def plan_goal(goal, web=True, out_dir=None, log=print, mocks=None, extra="", types=None, trail=False,      # P46 (D452): trail\n              documents=None):      # P56 (D472): the documents the brief asks for, each written by one workflow\n'),
    Edit("P46", "j2_realization.py", '''        **({"deliverables": deliverables(plan)} if types is not None else {}),
''', '''        **({"deliverables": deliverables(plan)} if types is not None else {}),
        **({"trail": s.trail} if trail else {}),      # P46 (D452): every call, only when asked
'''),
    # ---- P10: the template library lock
    Edit("P10", "j2_template_lib.py", "import copy\nimport hashlib\n", "import contextlib\nimport copy\nimport hashlib\n"),
    Edit("P10", "j2_template_lib.py", r'''def store(t, fingerprint=None):
    """Write a specialised template, checked again here: (template, version, created). The same sha is the same
    version (nothing written); any change is v<N+1>. Versions are immutable."""
''', r'''LOCK_WAIT_S = 30.0      # P10: the most a run waits for the library lock


class LibraryBusy(RuntimeError):
    """P10: another run held the library lock for LOCK_WAIT_S seconds. J2's router treats any error as 'use the generic
    template' (j2.py _route_template)."""


@contextlib.contextmanager
def _library_lock():
    """P10: one writer at a time, across processes: an exclusive lock on <library>/.lock around a whole read-modify-write of the index.
    J2 read the index, changed it and wrote it back with no lock, so two runs storing different templates could lose one
    entry. Waits at most LOCK_WAIT_S seconds, then raises LibraryBusy."""
    os.makedirs(lib_dir(), exist_ok=True)
    fd = os.open(os.path.join(lib_dir(), ".lock"), os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
    try:
        deadline = time.monotonic() + LOCK_WAIT_S
        while not oslayer.try_lock(fd):
            if time.monotonic() >= deadline:
                raise LibraryBusy(f"the template library is locked by another run (waited {LOCK_WAIT_S:g} s)") from None
            time.sleep(0.05)
        try:
            yield
        finally:
            oslayer.unlock(fd)
    finally:
        os.close(fd)


def store(t, fingerprint=None):
    with _library_lock():       # P10
        return _store(t, fingerprint)


def _store(t, fingerprint=None):
    """Write a specialised template, checked again here: (template, version, created). The same sha is the same
    version (nothing written); any change is v<N+1>. Versions are immutable."""
'''),
    Edit("P10", "j2_template_lib.py", r'''def mark_used(t, use, fingerprint=None):
    """Append a use (run, workflow, atom, action) to the version's meta.json and the index; and the need's
    fingerprint, so the same need reuses it next time."""
''', r'''def mark_used(t, use, fingerprint=None):
    with _library_lock():       # P10
        return _mark_used(t, use, fingerprint)


def _mark_used(t, use, fingerprint=None):
    """Append a use (run, workflow, atom, action) to the version's meta.json and the index; and the need's
    fingerprint, so the same need reuses it next time."""
'''),
    # ---- P10 (sync 6, D181): the two more runtime writers of the index
    Edit("P10", "j2_template_lib.py", r'''def note_version(t, **notes):
    """Provenance notes (adapted_from, renamed_from) on a stored version: meta.json and its index row."""
''', r'''def note_version(t, **notes):
    with _library_lock():       # P10
        return _note_version(t, **notes)


def _note_version(t, **notes):
    """Provenance notes (adapted_from, renamed_from) on a stored version: meta.json and its index row."""
'''),
    Edit("P10", "j2_template_lib.py", r'''def mark_run_template_used(tid, use):
    """A run that started from a run template, added to its used_by (template.json and the index row), once."""
''', r'''def mark_run_template_used(tid, use):
    with _library_lock():       # P10
        return _mark_run_template_used(tid, use)


def _mark_run_template_used(tid, use):
    """A run that started from a run template, added to its used_by (template.json and the index row), once."""
'''),
    # ---- P12: Windows (D101), nothing else
    Edit("P12", "j2_template_lib.py", "import os\nimport re\nimport shutil\n", "import os\nfrom sutra_app import oslayer\nimport re\nimport shutil\n"),
    Edit("P12", "j2_template_lib.py", "        f.write(text)\n    os.replace(tmp, path)\n", "        f.write(text)\n    oslayer.replace(tmp, path)\n"),
    Edit("P12", "j2_template_lib.py", '''    return os.path.join("templates", rec["artifact"], slug(rec["section"]), f"{slug(rec['template'])}@v{rec['version']}")\n''',
         '''    return "/".join(("templates", rec["artifact"], slug(rec["section"]), f"{slug(rec['template'])}@v{rec['version']}"))     # P12: a path in a record is POSIX on every system\n'''),
    Edit("P12", "j2_template_lib.py", ''' or ".." in rel.split(os.sep):\n''', ''' or ".." in re.split(r"[\\\\/]", rel):          # P12: either separator, on every system\n'''),
    Edit("P12", "j2_check.py", '''    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=text, start_new_session=True)\n''',
         '''    # start_new_session is ignored on Windows. The output is decoded as UTF-8 whatever the console code page is.
    decoding = {"encoding": "utf-8", "errors": "replace"} if text else {}
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=text, start_new_session=True, **decoding)\n'''),
    Edit("P12", "j2_check.py", '''    for p in (os.getenv("J2_CHROME"), os.getenv("CHROME_PATH"), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",\n''',
         '''    windows = [os.path.join(root, "Google", "Chrome", "Application", "chrome.exe")
               for root in (os.getenv(name) for name in ("PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432", "LOCALAPPDATA")) if root]
    for p in (os.getenv("J2_CHROME"), os.getenv("CHROME_PATH"), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", *windows,\n'''),
    # ---- P2 (third edit), P17 and P18: j2_types.py
    Edit("P17", "j2_types.py", "import shutil\nimport sys\n\nHERE = os.path.dirname(os.path.abspath(__file__))\n",
         "import shutil\nimport sys\nimport time\nfrom sutra_app import oslayer      # P17: the lock and the atomic replace\n\nHERE = os.path.dirname(os.path.abspath(__file__))\n"),
    Edit("P2", "j2_types.py", 'AGENTS_DIR = os.path.join(HERE, "agents", "j2")\n',
         'AGENTS_DIR = os.getenv("J2_AGENTS_DIR") or os.path.join(HERE, "agents", "j2")     # P2: a page type\'s builder is a role file\n'),
    Edit("P17", "j2_types.py", '''LOCAL_TYPES_PATH = os.path.join(HERE, "artifacts", "types.local.json")
LOCAL_LIBRARY_DIR = os.path.join(HERE, "library", "types")
''', '''_STORE = os.getenv("J2_TYPES_DIR")      # P17: the host's per-user folder for the types runs make; unset: J2's own places
LOCAL_TYPES_PATH = os.path.join(_STORE, "types.local.json") if _STORE else os.path.join(HERE, "artifacts", "types.local.json")
LOCAL_LIBRARY_DIR = os.path.join(_STORE, "templates") if _STORE else os.path.join(HERE, "library", "types")
TYPES_LOCK_WAIT_S = 30.0      # P17: the most `create` waits for the store lock
'''),
    Edit("P18", "j2_types.py", '''NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,40}$")
''', '''NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,40}$")

# P18: output types the host registers in its own process (the project output): name -> {"entry": json-safe entry,
# "extras": what data cannot carry (callables, flags), handed to output_def unchanged}. Never written to a file.
HOST = {}


def register(entry, extras=None):
    """P18: add a host type. `entry` is a JSON-safe `kind: "type"` entry whose name NAME_RE accepts and that names its owner
    in entry["host"]. A name types.json or the local store already has is refused (ValueError); the same owner registering
    the same name again replaces its entry; another owner is refused. `extras` (callables, flags) ride beside the entry."""
    try:
        entry = json.loads(json.dumps(entry))      # a copy, and the proof that it is JSON-safe
    except (TypeError, ValueError) as e:
        raise ValueError(f"host type: the entry is not JSON-safe ({e})") from None
    if not isinstance(entry, dict) or entry.get("kind") != "type":
        raise ValueError("host type: the entry must be an object with kind: type")
    name, owner = entry.get("name"), entry.get("host")
    if not NAME_RE.match(str(name or "")):
        raise ValueError(f"host type {name!r}: the name must match {NAME_RE.pattern}")
    if not isinstance(owner, str) or not owner:
        raise ValueError(f"host type {name}: the entry must name its owner in \\"host\\"")
    with open(TYPES_PATH, encoding="utf-8") as f:
        taken = {t.get("name") for t in json.load(f)["types"]} | {t.get("name") for t in _read_local()}
    if name in taken:
        raise ValueError(f"host type {name}: the name is already a type of {os.path.basename(TYPES_PATH)} or of the local store")
    if name in HOST and HOST[name]["entry"].get("host") != owner:
        raise ValueError(f"host type {name}: already registered by {HOST[name]['entry'].get('host')}")
    HOST[name] = {"entry": entry, "extras": dict(extras or {})}
    _CACHE.clear()
'''),
    Edit("P18", "j2_types.py", '''        d["types"][at:at] = local
''', '''        d["types"][at:at] = local + [e["entry"] for e in HOST.values()]      # P18
'''),
    Edit("P18", "j2_types.py", '''    rel = e.get("template") or f"templates/{name}/generic.json"
    if rel.startswith(LOCAL_LIBRARY_REL + "/"):
''', '''    rel = e.get("template") or f"templates/{name}/generic.json"
    if os.path.isabs(rel):      # P18: a host type's template is a file of the host
        return rel
    if rel.startswith(LOCAL_LIBRARY_REL + "/"):
'''),
    Edit("P18", "j2_types.py", '''        out["mock"] = dict(entry["mock"])
    return out
''', '''        out["mock"] = dict(entry["mock"])
    out.update(HOST.get(name, {}).get("extras") or {})      # P18: the keys J2 cannot read from data (single, workspace, mocks)
    return out
'''),
    Edit("P18", "j2_types.py", '''        if t.get("kind") != "type":
            continue
        guide = ((d.get("forms")''', '''        if t.get("kind") != "type" or t.get("name") in HOST:      # P18: a host type is not a template-library artifact
            continue
        guide = ((d.get("forms")'''),
    Edit("P17", "j2_types.py", '''def _write_local(types):
    os.makedirs(os.path.dirname(LOCAL_TYPES_PATH), exist_ok=True)
    with open(LOCAL_TYPES_PATH, "w", encoding="utf-8") as f:
        f.write('{\\n  "types": [\\n' + ",\\n".join("    " + json.dumps(t, ensure_ascii=False) for t in types) + "\\n  ]\\n}\\n")
''', '''def _write_local(types):
    os.makedirs(os.path.dirname(LOCAL_TYPES_PATH), exist_ok=True)
    tmp = LOCAL_TYPES_PATH + ".tmp"      # P17: a temp file and a replace, so a reader never sees half a file
    with open(tmp, "w", encoding="utf-8") as f:
        f.write('{\\n  "types": [\\n' + ",\\n".join("    " + json.dumps(t, ensure_ascii=False) for t in types) + "\\n  ]\\n}\\n")
    oslayer.replace(tmp, LOCAL_TYPES_PATH)
'''),
    Edit("P17", "j2_types.py", '''def create(name, label, secs, file=None, path=None, practice=None, form=None):
    """Save a new document type, locally:''', '''def create(name, label, secs, file=None, path=None, practice=None, form=None):
    """P17: `_create` inside an exclusive lock on <store>/.lock (oslayer.try_lock, as P10): the whole read-modify-write is one
    step across runs and processes. Waits TYPES_LOCK_WAIT_S; a busy lock is a ValueError, which J2 already turns into the
    event new_type_refused."""
    store = os.path.dirname(LOCAL_TYPES_PATH)
    os.makedirs(store, exist_ok=True)
    fd = os.open(os.path.join(store, ".lock"), os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
    try:
        deadline = time.monotonic() + TYPES_LOCK_WAIT_S
        while not oslayer.try_lock(fd):
            if time.monotonic() >= deadline:
                raise ValueError(f"new type {name}: the local type store is locked by another run "
                                 f"(waited {TYPES_LOCK_WAIT_S:g} s)") from None
            time.sleep(0.05)
        try:
            return _create(name, label, secs, file, path, practice, form)
        finally:
            oslayer.unlock(fd)
    finally:
        os.close(fd)


def _create(name, label, secs, file=None, path=None, practice=None, form=None):
    """Save a new document type, locally:'''),
    # ---- P27 (main c9d4e662): a type's file pattern lists files only; Windows refuses to open (hash) a folder it matches
    Edit("P27", "j2_artifacts.py", 'sorted(glob.glob(os.path.join(d, t["file"])), key=_num)] \\\n',
         'sorted(glob.glob(os.path.join(d, t["file"])), key=_num) if os.path.isfile(p)] \\\n'),
    Edit("P54", "j2_realization.py", r'''                    'people follow, where labelled good-practice lines help)}|null (only for a new type)}] (build order: a '
                    'type after every type it needs)\n}')
''',
         '                    \'people follow, where labelled good-practice lines help)}|null (only for a new type)}] (build order: a \'\n                    \'type after every type it reads),\\n "documents": [{"file": str (a .md path inside the product\\\'s folder), \'\n                    \'"why": str (one clause)}] (each written document the brief asks for; [] when none),\\n \'\n                    \'"sends": ["send_email"|"send_slack_message"] ([] when none),\\n "named": bool (false when the brief does not say clearly what is delivered and the first deliverable is your best reading),\\n "alternatives": [str] (when named is false: the other types from TYPES it could be, likeliest first; [] otherwise)\\n}\')      # sends: P54 (D470); documents: P56 (D472); named, alternatives: P81 (D503)\n'),
    Edit("P54", "j2_realization.py", r'''            "true when the type is guidance people follow (it may give labelled good practice), else false; J2 makes it in that "
            "form and keeps it for later runs.\nFORMS (how a type is built):\n"
''',
         '            "FORMS and recommended_practice: true when the type is guidance people follow (it may give labelled good "\n            "practice), else false; J2 makes it in that form and keeps it for later runs.\\ndocuments: each written document "\n            "the brief asks for (requirements, a design, a report, rules), as a .md file inside the product\'s folder with a "\n            "one-clause why; a workflow that serves the product writes it and names it in writes. A document is never a "\n            "type.\\nsends: list a send only when the Requester asks that a finished file of this "\n            "run be sent to them by email or Slack. What the built product will do is not a send of this run, and a sentence "\n            "that forbids sending is not one.\\nFORMS (how a type is built):\\n"\n'),
    Edit("P54", "j2_realization.py", r'''def deliverable_mocks(goal, names):
''',
         'def deliverable_mocks(goal, names, sends=list, documents=list):      # P54 (D470): sends is called only when the offline plan is asked for\n    """Choosing the deliverables offline: names as the choice, one build workflow per type and one per named document\n    (P56: none reads another), and a judge that passes every workflow. names may be a callable taking the call number\n    (0, 1, ...), so a test can give a first answer that fails the check and a revised one."""\n'),
    Edit("P54", "j2_realization.py", r'''        p["deliverables"] = [d if isinstance(d, dict) else {"type": d, "why": ""} for d in ent]
        return json.dumps(p)
''',
         '        p["deliverables"] = [d if isinstance(d, dict) else {"type": d, "why": ""} for d in ent]\n        p["documents"] = docs\n        p["sends"] = sends()\n        return json.dumps(p)\n'),
    # ---- P56 (D472): documents come from the judged plan (no document chain for a new run), every passed output is an artifact
    Edit("P56", 'j2.py', '    if t["export"] == "docx":\n', '    if t["export"] == "docx" and str(t.get("file") or "").endswith(".md"):\n'),
    Edit("P56", 'j2.py', '    for k, v in (t.pop("mock", None) or {}).items():      # a function name, or the ids doc_atom_for checks for unique\n', '    elif t["export"] == "docx":      # P56 (D472): a folder of written files is exported file by file (host/export.py), not here\n        t["export"] = None\n    for k, v in (t.pop("mock", None) or {}).items():      # a function name, or the ids doc_atom_for checks for unique\n'),
    Edit("P56", 'j2.py', '        self.deed_log, self.deed_seen = [], set()      # send deeds done (note, result) and the notices already given\n', '        self.run_documents = []      # P56 (D472): the written documents the plan names, files inside the product ({file, why})\n        self.deed_log, self.deed_seen = [], set()      # send deeds done (note, result) and the notices already given\n'),
    Edit("P56", 'j2.py', '        if not stages:\n', '        if gone := [k for k in stages if self._doc_type(k)]:      # P56 (D472)\n            self.post("system", f"Left out of the run template: {\', \'.join(gone)} (document stages are planned as files now).")\n            stages = [k for k in stages if k not in gone]\n        if not stages:\n'),
    Edit("P56", 'j2.py', '        noun = (self.out["noun"] if self.doc else self.out["noun"][:1].upper() + self.out["noun"][1:]) if self.out else None\n', '        if self.run_documents and not self.paused:      # P56 (D472): each named document gets its .docx beside it\n            self._export_documents()\n        noun = (self.out["noun"] if self.doc else self.out["noun"][:1].upper() + self.out["noun"][1:]) if self.out else None\n'),
    Edit("P56", 'j2.py', '        docs = [k for k in chosen if j2_types.info(k)["form"] == "document"]\n        site = [k for k in chosen if k not in docs]\n', '        # P56 (D472): the plan\'s product is the run output; the documents it names are files the plan\'s workflows write\n        # inside it. No document is a stage, and nothing is written "from the one before".\n        prods = [k for k in chosen if not self._doc_type(k) and k not in j2_send.DEEDS]\n        main = next((k for k in prods if j2_types.info(k)["form"] != "notes"), None) or (prods[0] if prods else None)\n        for k in prods:\n            if k != main:\n                self.post("system", f"Only one product is built per run: {k} is left out.")\n'),
    Edit("P56", 'j2.py', '        if deeds and not docs and "none" not in self.deed_seen:\n', '        if deeds and not self.run_documents and "none" not in self.deed_seen:\n'),
    Edit("P56", 'j2.py', '            self.post("system", "A send needs a document to send. Ask for a PRD, HLD or LLD as well; nothing will be sent.",\n                      warning=True)\n        if not docs:\n            if site and site[0] != self.output:\n                self._apply_output(site[0])\n', '            self.post("system", "A send needs a written file to send; nothing will be sent.", warning=True)\n        if main is None:\n'),
    Edit("P56", 'j2.py', '        self.docset = docs\n        # ponytail: documents first, then sends, then pages, whatever order the plan gave (the stage flow knows no other)\n        self.stages = docs + deeds + site\n        self.stage_i = 0\n        self._apply_output(self.stages[0])\n        self.site_tag = self.stages[0] + "-" if len(self.stages) > 1 else ""      # one document keeps its plain file names\n        self.stage_checked = False       # the funding of the whole chain is checked once, when the first stage\'s plan starts\n        names = and_list(f"the {output_def(k)[\'noun\']}" for k in docs)      # each type by its own noun\n        then = "".join(f", then {self._sw(k)}" for k in self.stages if k not in docs and k not in j2_send.DEEDS)\n        self.post("system", f"Documents asked for: {names}" + then\n                  + (f", then {and_list(j2_send.DEEDS[k][\'words\'] for k in deeds)} of the last document" if deeds else "")\n                  + ". They are written in that order, each from the one before.")\n', '        if main != self.output:\n            self._apply_output(main)\n        if deeds and self.run_documents:      # a send is a short stage after the product, of its newest named document\n            self.stages, self.stage_i, self.site_tag, self.stage_checked = [main] + deeds, 0, "", False\n'),
    Edit("P56", 'j2.py', '            if self.output:      # chosen on the start page (J2_OUTPUT): the documents the brief names, else that type\n                return j2_types.named(text) or [self.output]\n', '            if self.output:      # chosen on the start page (J2_OUTPUT): the products the brief names, else that type\n                return [k for k in j2_types.named(text) if not self._doc_type(k)] or [self.output]\n'),
    Edit("P56", 'j2.py', '            return j2_types.named(text, alone=True) or [j2_types.page_type()]\n', '            named = [k for k in j2_types.named(text, alone=True) if not self._doc_type(k)]\n            if not named and offline_docs():      # P56 (D472): only writing is asked: the documents product, with tools\n                return ["documents"] if llm.tools_on() else []\n            return named or [j2_types.page_type()]\n\n        def offline_docs():      # P56 (D472): offline, a document type the brief names is a file the plan writes\n            if self.mock_deliverables is not None:\n                return []\n            return [{"file": f"{k}.md", "why": "the brief names it"}\n                    for k in j2_types.named(" ".join(str(t or "") for t in said)) if self._doc_type(k)]\n'),
    Edit("P56", 'j2.py', '        known = j2_types.names()\n', '        if self._deliverable_ask(r):      # P81 (D503): the brief names no deliverable clearly: Identity asks, before the charter\n            return None\n        known = [k for k in j2_types.names() if not self._doc_type(k)]      # P56 (D472): a document is never a type to build\n        if left := [k for k in dict.fromkeys(r["deliverables"]) if k in j2_types.names() and k not in known]:\n            self._event("adaptation", "deliverables", f"not offered (a document is a file the plan writes): {\', \'.join(left)}")\n'),
    Edit("P56", 'j2.py', '        if r["plan_faults"]:\n', '        self.run_documents, bad = j2_realization.documents(r["plan"], chosen[0] if chosen else None)\n        if bad:\n            self._event("adaptation", "documents", "; ".join(bad))\n        have = {d["file"] for d in self.run_documents}      # a document type named anyway is the file the plan writes\n        self.run_documents += [{"file": f"{k}.md", "why": f"the plan named the {j2_types.info(k)[\'label\']}"}\n                               for k in left if f"{k}.md" not in have]\n        if not chosen and self.run_documents and llm.tools_on() and "documents" in known:\n            chosen = ["documents"]      # only writing is asked: the stock product of a writing-only brief\n        if r["plan_faults"]:\n'),
    Edit("P56", 'j2.py', '        if not chosen:\n', '        if not chosen and self.run_documents and not llm.tools_on():\n            self.post("system", "Writing documents needs builder tools; none are available for this run.", warning=True)\n            self.outcome = "Stopped: writing documents needs builder tools."\n            return None\n        if not chosen:\n'),
    Edit("P56", 'j2.py', '        return chosen\n', '        return chosen\n\n    @staticmethod\n    def _doc_type(k):\n        """P56 (D472): a type of a form built from a section template (a document), not a host\'s own output. Never chosen\n        for a new run: a written document is a file the plan\'s workflows write inside the product."""\n        try:\n            e = j2_types.info(k)\n        except (KeyError, ValueError):\n            return False\n        return j2_types.templated_form(e.get("form")) and not e.get("host")\n'),
    Edit("P56", 'j2.py', '        src = next(reversed(self.docs)) if self.docs else None\n        art = self.docs[src] if src else None\n', "        art = self._send_source()      # P56 (D472): the newest named document; an old chain's last document\n"),
    Edit("P56", 'j2.py', '        self._deeds_finished()\n', '        self._deeds_finished()\n\n    def _output_passed(self, w):\n        """P56 (D472): a workflow whose checks passed: each file of its outputs that exists is an artifact of the run (one\n        line in workflow_artifacts.jsonl: workflow, stage, zone, file, sha256) and goes to the shared library\n        (_store_artifact). Returns the lines. Never stops the run."""\n        folder = (self.out or {}).get("folder") if self.folder else None\n        named = {d["file"] for d in self.run_documents}\n        home = os.path.realpath(self.dir)\n        lines = []\n        for f in w.get("outputs") or []:\n            f = str(f).replace("\\\\", "/")\n            if os.path.isabs(f) or f.startswith("/") or ":" in f or ".." in f.split("/"):\n                continue      # never a file outside the run folder (a model\'s reply names the outputs)\n            rel = next((p for p in ([f] + ([f"{folder}/{f}"] if folder else []) + [f"site/{f}", f"out/{f}", f"artifacts/{f}"])\n                        if os.path.isfile(os.path.join(self.dir, p))\n                        and os.path.realpath(os.path.join(self.dir, p)).startswith(home + os.sep)), None)\n            if rel is None:\n                continue\n            path = os.path.join(self.dir, rel)\n            with open(path, "rb") as fh:\n                data = fh.read()\n            inner = next((rel[len(x) + 1:] for x in ([folder] if folder else []) + ["site", "out", "artifacts"]\n                          if rel.startswith(x + "/")), rel)      # the path inside the product\n            line = {"workflow": w.get("id"), "workflow_name": w.get("name"), "stage": w.get("stage"), "zone": w.get("certainty"),\n                    "file": rel, "sha256": hashlib.sha256(data).hexdigest(), "size": len(data),\n                    "time": time.strftime("%Y-%m-%dT%H:%M:%S"), "product": self.output, "document": inner in named}\n            lines.append(line)\n            try:\n                with open(os.path.join(self.dir, "workflow_artifacts.jsonl"), "a", encoding="utf-8") as fh:\n                    fh.write(json.dumps(line, ensure_ascii=False) + "\\n")\n                self.wrote.add("workflow_artifacts.jsonl")\n                self._store_artifact(line, path, w)\n            except Exception as e:  # noqa: BLE001  the record never stops a run\n                self._event("system", "artifact_record", f"{rel}: {type(e).__name__}: {e}")\n        return lines\n\n    def _store_artifact(self, line, path, w):\n        """P56 (D472): the shared library\'s copy of a passed output (Sutra\'s artifact_store, beside the template library;\n        every team sees it). Only with a library folder set (J2_LIBRARY_DIR). A skipped one is an event, never a stop."""\n        lib = os.getenv("J2_LIBRARY_DIR")\n        if not lib:\n            return None\n        from . import artifact_store      # Sutra\'s own module: imported here, so J2\'s own code paths never need it\n        parts = os.path.normpath(self.dir).split(os.sep)\n        team = parts[parts.index("departments") + 1] if "departments" in parts[:-2] else None\n        meta = {"team": team, "run": os.path.basename(self.dir), "mock": bool(llm.MOCK), "workflow": line["workflow"],\n                "workflow_name": line["workflow_name"], "stage": line["stage"], "zone": line["zone"],\n                "done_test": w.get("completion_check"), "time": line["time"], "brief": str(self.request or "").splitlines()[0][:300] if self.request else "",\n                "checks": [{"check": c.get("text"), "type": c.get("type"), "pass": (a.get("results") or [{}])[0].get("pass")\n                            if a.get("results") else None} for a in w.get("atoms") or [] for c in a.get("verification") or []]}\n        r = artifact_store.store(lib, path, self.output, line["file"], meta)\n        if "skipped" in r:\n            self._event("system", "library_skipped", f"{line[\'file\']}: {r[\'skipped\']}")\n        return r\n\n    def _send_source(self):\n        """P56 (D472): what a send sends, {"file" (from the run folder), "atoms"}: an old chain\'s last document; else the\n        newest document the brief named that the run wrote (in the product\'s folder, the run folder or artifacts/); else\n        the newest .md file of the run\'s artifacts/; None when there is none."""\n        if self.docs:\n            return self.docs[next(reversed(self.docs))]\n        base = os.path.relpath(self._out_dir(), self.dir).replace(os.sep, "/") if self.folder else None\n        cands = [p for d in self.run_documents\n                 for p in ([f"{base}/{d[\'file\']}"] if base else []) + [d["file"], f"site/{d[\'file\']}", f"artifacts/{d[\'file\']}"]\n                 if os.path.isfile(os.path.join(self.dir, p))]\n        if not cands and os.path.isdir(os.path.join(self.dir, "artifacts")):\n            cands = [f"artifacts/{f}" for f in os.listdir(os.path.join(self.dir, "artifacts")) if f.endswith(".md")]\n        if not cands:\n            return None\n        f = max(cands, key=lambda p: os.path.getmtime(os.path.join(self.dir, p)))\n        name = f.rsplit("/", 1)[-1]\n        atoms = [a["id"] for w in self._all_wfs() if any(str(o).replace("\\\\", "/").endswith(name) for o in w.get("outputs") or [])\n                 for a in w.get("atoms") or [] if a.get("id")]\n        return {"file": f, "atoms": atoms}\n'),
    Edit("P56", 'j2.py', '                      f"{feedback}\\n" + self._run_tpl_intake() + (self.out["intake"] + (SITE_FIRST.format(page=self._page_word()) if self._page_word() and not change else "") if self.doc else\n', '                      f"{feedback}\\n" + self._run_tpl_intake() + self._intake_documents() + (self.out["intake"] + (SITE_FIRST.format(page=self._page_word()) if self._page_word() and not change else "") if self.doc else\n'),
    Edit("P56", 'j2.py', '                if not x["covers"]:\n', '                if x.get("writes"):      # P56 (D472): a workflow that writes a named document outputs that file\n                    w_.update(outputs=list(x["writes"]), atoms=[{\n                        "goal": f"{x[\'writes\'][0]} is written", "constraints": [f"Write only {\', \'.join(x[\'writes\'])}"],\n                        "context": ["charter goal"], "how": {"kind": "AI", "agent": "Builder", "steps": f"Write {x[\'writes\'][0]}"},\n                        "expected_output": [{"text": f"{f} is written", "kind": "file", "target": f} for f in x["writes"]],\n                        "verification": [{"text": f"{f} exists.", "type": "file-exists", "target": f, "expect": True, "item": n}\n                                         for n, f in enumerate(x["writes"], 1)]}])\n                elif not x["covers"]:\n'),
    Edit("P56", 'j2.py', '                + ("\\n" + (j2_types.builder_tools().get("atom_rules") or "") if llm.tools_on() and self.out.get("tools")\n', '                + self._docs_note()      # P56 (D472): "" when the brief names no document\n                + ("\\n" + (j2_types.builder_tools().get("atom_rules") or "") if llm.tools_on() and self.out.get("tools")\n'),
    Edit("P56", 'j2.py', '\n    def _realization_applies(self):\n', '\n    def _docs_note(self):\n        """P56 (D472): the documents the brief asks for, for the realization planner ("" when none, so other runs\' prompts\n        are unchanged): files inside the product, each written by exactly one workflow that lists it in writes."""\n        if not self.run_documents:\n            return ""\n        return ("\\nTHE BRIEF ASKS FOR THESE DOCUMENTS, each a file inside the " + (self.out or {}).get("noun", "product")\n                + "\'s folder, each written by exactly one workflow that lists it in writes and names it in its outputs:\\n"\n                + "\\n".join(f"- {d[\'file\']} ({d[\'why\']})" for d in self.run_documents))\n\n    def _intake_documents(self):\n        """P56 (D472): Identity\'s line about the documents the brief asks for ("" when none)."""\n        if not self.run_documents:\n            return ""\n        return ("THE BRIEF ASKS FOR THESE DOCUMENTS, files inside the " + (self.out or {}).get("noun", "product") + ": "\n                + ", ".join(d["file"] for d in self.run_documents) + ". Record one done-when item for each, naming the "\n                "file and what it must state.\\n")\n\n    def _realization_applies(self):\n'),
    Edit("P56", 'j2.py', '            r = j2_realization.plan_goal(self.goal, web=llm.tools_on(), log=lambda m: None, extra=self._real_note())\n', '            r = j2_realization.plan_goal(self.goal, web=llm.tools_on(), log=lambda m: None, extra=self._real_note(),\n                                         documents=self.run_documents or None)      # P56 (D472)\n'),
    Edit("P56", 'j2.py', '                "name, the same covers, and dependencies naming the workflows in after. Give each one output in "\n', '                "name, the same covers, and dependencies naming the workflows in after. "\n                + ("A row\'s writes are among its outputs, by that file name. " if self.run_documents else "")\n                + "Give each one output in "\n'),
    Edit("P56", 'j2.py', '                "is not the plan.")\n', '                "is not the plan." + (" A workflow that writes a document the brief asks for covers that document\'s item."\n                                      if self.run_documents else ""))      # P56 (D472)\n'),
    Edit("P56", 'j2.py', '            self._serve_done(w, served)\n', '            self._serve_done(w, served)\n        self._output_passed(w)      # P56 (D472): its outputs are artifacts of the run and of the library\n'),
    Edit("P56", 'j2.py', '                                "to Adaptation, which decides whether the check or the artifact is wrong.")\n            return self._handoff("adaptation", kind="atom_failed", wid=fn, atoms=bad, attempt=attempt, owner_note="")\n', '                                "to Adaptation, which decides whether the check or the artifact is wrong.")\n            return self._handoff("adaptation", kind="atom_failed", wid=fn, atoms=bad, attempt=attempt, owner_note="")\n        self._output_passed(w)      # P56 (D472)\n'),
    Edit("P56", 'j2.py', '        for name, text in files.items():\n', '        named = {d["file"] for d in self.run_documents}      # P56 (D472): a named document the workflow writes\n        pre = (self.out.get("folder") or "") + "/"\n        for f in w.get("outputs") or []:\n            f = f[len(pre):] if pre != "/" and f.startswith(pre) else f      # outputs are written from the run folder\n            if f in named and f not in files:\n                files[f] = f"# {os.path.splitext(os.path.basename(f))[0]}\\n\\n" + "".join(f"- {c}\\n" for c in crit if f in str(c))\n        for name, text in files.items():\n'),
    Edit("P56", 'j2.py', '                                "to Adaptation, which decides whether the check or the build is wrong.")\n            return self._handoff("adaptation", kind="atom_failed", wid=fn, atoms=bad, attempt=attempt, owner_note="")\n', '                                "to Adaptation, which decides whether the check or the build is wrong.")\n            return self._handoff("adaptation", kind="atom_failed", wid=fn, atoms=bad, attempt=attempt, owner_note="")\n        self._output_passed(w)      # P56 (D472)\n'),
    Edit("P56", 'j2.py', '    def _write_summary(self):\n', '    def _export_documents(self):\n        """P56 (D472): a .docx beside each document the brief named that the run wrote. Returns the run-relative paths\n        written; a document that can\'t be exported is said once, and its markdown file is kept."""\n        done = []\n        base = os.path.relpath(self._out_dir(), self.dir).replace(os.sep, "/") if self.folder else None\n        for d in self.run_documents:\n            rel = next((p for p in ([f"{base}/{d[\'file\']}"] if base else []) + [d["file"], f"site/{d[\'file\']}", f"artifacts/{d[\'file\']}"]\n                        if os.path.isfile(os.path.join(self.dir, p))), None)\n            if rel is None:\n                continue\n            with open(os.path.join(self.dir, rel), encoding="utf-8") as f:\n                text = f.read()\n            out = rel[:-3] + ".docx"\n            why = export_docx(text, os.path.join(self.dir, out))\n            if why:\n                self.post("system", f"Export failed: {why}. {rel} is kept.", warning=True)\n            else:\n                done.append(out)\n        if done:\n            self.post("system", f"Exported {\', \'.join(done)}.")\n        return done\n\n    def _write_summary(self):\n'),
    Edit("P56", 'j2_realization.py', 'def plan_faults(p, goal, items=None, types=None):\n', 'def plan_faults(p, goal, items=None, types=None, documents=None):\n'),
    Edit("P56", 'j2_realization.py', '    return out + certainty_faults(p) + (deliverable_faults(p, types) if types is not None else [])\n', '    return (out + certainty_faults(p) + (deliverable_faults(p, types) if types is not None else [])\n            + document_faults(p, documents or []))      # P56 (D472)\n'),
    Edit("P56", 'j2_realization.py', '          and not (tools_off and ((d.get("forms") or {}).get(t.get("form")) or {}).get("output") == "folder")]\n    return [{"name": t["name"], "label": t["label"], "form": t["form"], "file": t.get("file"),\n             "needs": list(t.get("depends_on") or []) if t["form"] == "document" else [],\n             "after": list(t.get("depends_on") or [])} for t in ts]\n', '          and not j2_types.templated_form(t.get("form"), path)      # P56 (D472): a document is a file, never a type to choose\n          and not (tools_off and ((d.get("forms") or {}).get(t.get("form")) or {}).get("output") == "folder")]\n    listed = {t["name"] for t in ts}      # P56 (D472): a type that is not offered (a document) is never needed first\n    return [{"name": t["name"], "label": t["label"], "form": t["form"], "file": t.get("file"),\n             "needs": [d for d in t.get("depends_on") or [] if d in listed],\n             "after": [d for d in t.get("depends_on") or [] if d in listed]} for t in ts]\n'),
    Edit("P56", 'j2_realization.py', '            if isinstance(d, dict) and isinstance(d.get("new"), dict)}\n', '            if isinstance(d, dict) and isinstance(d.get("new"), dict)}\n\n\nDOC_FILE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_./-]*\\.md")\n\n\ndef documents(p, product=None):\n    """P56 (D472): the written documents the plan names ({"file", "why"}, in its order) and what is wrong with the list.\n    A file is a relative .md path inside the product\'s folder: a leading "<product>/" is dropped; an absolute path, a\n    "..", another suffix or a second entry for the same file is refused."""\n    raw = (p or {}).get("documents")\n    if raw is None:\n        return [], []\n    if not isinstance(raw, list):\n        return [], ["documents must be a list of {file, why}"]\n    out, bad = [], []\n    for d in raw:\n        f = str(d.get("file") or "").strip().replace("\\\\", "/") if isinstance(d, dict) else ""\n        if product and f.startswith(f"{product}/"):\n            f = f[len(product) + 1:]\n        if not f:\n            bad.append(f"document {d!r} names no file")\n        elif not DOC_FILE.fullmatch(f) or ".." in f.split("/"):\n            bad.append(f"document {f!r} must be a relative .md path inside the product\'s folder")\n        elif f in [x["file"] for x in out]:\n            bad.append(f"document {f} appears twice")\n        else:\n            out.append({"file": f, "why": str(d.get("why") or "")})\n    return out, bad\n\n\ndef document_faults(p, documents):\n    """P56 (D472): every document the brief asks for is written by exactly one workflow of the plan (its writes, or a\n    file path that ends in it). A workflow that writes no named document is never a fault."""\n    out = []\n    for d in documents or []:\n        f = d["file"] if isinstance(d, dict) else str(d)\n        by = [w.get("name") for w in lst((p or {}).get("workflows")) if isinstance(w, dict)\n              and any(str(x).replace("\\\\", "/") == f or str(x).replace("\\\\", "/").endswith("/" + f) for x in lst(w.get("writes")))]\n        if not by:\n            out.append(f"document {f} is written by no workflow")\n        elif len(by) > 1:\n            out.append(f"document {f} is written by {len(by)} workflows ({\', \'.join(map(str, by))})")\n    return out\n'),
    Edit("P56", 'j2_realization.py', '                              "document heading."),\n', '                              "the output\'s heading."),\n'),
    Edit("P56", 'j2_realization.py', '                                 "whose sections fit what the brief asks for."),\n', '                                 "whose form fits what the brief asks for."),\n'),
    Edit("P56", 'j2_realization.py', '                    \'"new": {"label": str, "form": str (one of FORMS), "sections": [str] (a form with sections only), \'\n                    \'"file": str (a form with sections only), "recommended_practice": bool (true when the type is guidance \'\n', '                    \'"new": {"label": str, "form": str (one of FORMS), "recommended_practice": bool (true when the type is guidance \'\n'),
    Edit("P56", 'j2_realization.py', 'def plan_fmt(types=None, revise=False):\n    """PLAN_FMT (REVISE_FMT), with types: plus deliverables, and the type each workflow serves."""\n    f = PLAN_FMT\n', 'def plan_fmt(types=None, revise=False, writes=False):\n    """PLAN_FMT (REVISE_FMT), with types: plus deliverables, and the type each workflow serves. writes (P56, D472): the\n    brief names documents, so each workflow lists the ones it writes (with types, always)."""\n    f = PLAN_FMT\n    w = \' "writes": [str] (the documents it writes, by their file; [] when none),\'\n'),
    Edit("P56", 'j2_realization.py', "                      'deliverable type it builds),')[:-2] + DELIVERABLES_FMT\n", '                      \'deliverable type it builds),\' + w)[:-2] + DELIVERABLES_FMT\n    elif writes:\n        f = f.replace(\'"inputs_from": [workflow name],\', \'"inputs_from": [workflow name],\' + w)\n'),
    Edit("P56", 'j2_realization.py', '            "FORMS, for a form with sections its sections in order and its file (<name>.md), and recommended_practice: "\n            "FORMS and recommended_practice: true when the type is guidance people follow (it may give labelled good "\n', '            "FORMS and recommended_practice: true when the type is guidance people follow (it may give labelled good "\n'),
    Edit("P56", 'j2_realization.py', '            + "\\n".join(f"{k}: {v.get(\'about\')}" for k, v in j2_types.forms().items()))\n', '            + "\\n".join(f"{k}: {v.get(\'about\')}" for k, v in j2_types.forms().items()\n                        if not j2_types.templated_form(k)))      # P56 (D472): a document is a file, never a form to choose\n'),
    Edit("P56", 'j2_realization.py', 'def plan_task(goal, web, extra="", types=None):\n', 'def plan_task(goal, web, extra="", types=None, writes=False):\n'),
    Edit("P56", 'j2_realization.py', '            f"judge will score each workflow afterwards; you don\'t score.\\n\\nReply format:\\n{plan_fmt(types)}")\n', '            f"judge will score each workflow afterwards; you don\'t score.\\n\\nReply format:\\n{plan_fmt(types, writes=writes)}")\n'),
    Edit("P56", 'j2_realization.py', 'def revise_task(goal, web, plan, low, extra="", only=None, types=None):\n', 'def revise_task(goal, web, plan, low, extra="", only=None, types=None, writes=False):\n'),
    Edit("P56", 'j2_realization.py', '            f"format:\\n{plan_fmt(types, revise=True)}")\n', '            f"format:\\n{plan_fmt(types, revise=True, writes=writes)}")\n'),
    Edit("P56", 'j2_realization.py', '    def plan(self, goal, task, mock, types=None):\n', '    def plan(self, goal, task, mock, types=None, documents=None):\n'),
    Edit("P56", 'j2_realization.py', '        faults = plan_faults(p, goal, types=types)\n', '        faults = plan_faults(p, goal, types=types, documents=documents)\n'),
    Edit("P56", 'j2_realization.py', '            f2 = plan_faults(p2, goal, types=types)\n', '            f2 = plan_faults(p2, goal, types=types, documents=documents)\n'),
    Edit("P56", 'j2_realization.py', '    mocks = mocks or default_mocks(goal)\n', '    mocks = mocks or default_mocks(goal, documents)      # documents: P56 (D472)\n'),
    Edit("P56", 'j2_realization.py', '    plan, faults = s.plan(goal, plan_task(goal, web, extra, types), lambda: mocks["plan"](0), types)\n', '    writes = bool(documents)\n    plan, faults = s.plan(goal, plan_task(goal, web, extra, types, writes), lambda: mocks["plan"](0), types, documents)\n'),
    Edit("P56", 'j2_realization.py', '        new, faults = s.plan(goal, revise_task(goal, web, plan, low, extra, types=types), lambda: mocks["revise"](rnd), types)\n', '        new, faults = s.plan(goal, revise_task(goal, web, plan, low, extra, types=types, writes=writes),\n                             lambda: mocks["revise"](rnd), types, documents)\n'),
    Edit("P56", 'j2_realization.py', '             **({"experiment": w["experiment"]} if isinstance(w.get("experiment"), dict) else {})} for w in go]\n', '             **({"experiment": w["experiment"]} if isinstance(w.get("experiment"), dict) else {}),\n             **({"writes": lst(w.get("writes"))} if lst(w.get("writes")) else {})} for w in go]      # writes: P56 (D472)\n'),
    Edit("P56", 'j2_realization.py', '    """Choosing the deliverables offline: names as the choice, one build workflow per type (each reading the one before),\n    and a judge that passes every workflow. names may be a callable taking the call number (0, 1, ...), so a test can\n    give a first answer that fails the check and a revised one."""\n    n = {"i": 0}\n', '    n = {"i": 0}\n'),
    Edit("P56", 'j2_realization.py', '                           "delivers": [], "serves": t, "inputs_from": [f"Build {got[i - 1]}"] if i else []}\n                          for i, t in enumerate(got)]\n', '                           "delivers": [], "serves": t, "inputs_from": [], "writes": []}\n                          for t in got]\n        docs = documents()\n        p["workflows"] += [{**{k: v for k, v in mock_plan({"done_when": ["x"]})["workflows"][1].items()},\n                            "name": f"Write {d[\'file\']}", "goal": f"{d[\'file\']} is written", "done_test": f"{d[\'file\']} exists",\n                            "delivers": [], "serves": got[0] if got else None, "inputs_from": [], "writes": [d["file"]]}\n                           for d in docs]\n'),
    Edit("P56", 'j2_realization.py', 'def default_mocks(goal):\n    """The first build workflow fails D1 (critical: 0.70) on the first look and passes (0.95) after one revision."""\n', 'def default_mocks(goal, documents=None):\n    """The first build workflow fails D1 (critical: 0.70) on the first look and passes (0.95) after one revision.\n    documents (P56, D472): each named document is written by the workflow that delivers the item naming it, else by a\n    workflow of its own."""\n'),
    Edit("P56", 'j2_realization.py', '        if rnd:\n', '        for d in documents or []:\n            f = d["file"] if isinstance(d, dict) else str(d)\n            w = next((w for w in p["workflows"] if any(f in str((goal.get("done_when") or [""])[i - 1])\n                                                       for i in lst(w.get("delivers")) if 0 < i <= len(goal.get("done_when") or []))), None)\n            if w is None:\n                w = {**p["workflows"][-1], "name": f"Write {f}", "delivers": [], "informs": [], "inputs_from": [], "writes": []}\n                p["workflows"].append(w)\n            w["writes"] = lst(w.get("writes")) + [f]\n        if rnd:\n'),
    Edit("P56", 'j2_types.py', 'OUTPUTS = {"file": (), "folder": ("folder", "builder", "atom_rules", "tools", "allow", "test_runner")}\n', 'OUTPUTS = {"file": (), "folder": ("folder", "builder", "atom_rules", "tools", "allow")}      # P56: test_runner when "tests" (load)\n'),
    Edit("P56", 'j2_types.py', 'def builder_tools(path=None):\n', 'def templated_form(form, path=None):\n    """P56 (D472): True for a form built from a section template (the document form). Such a form is never offered to\n    the planner, the start page or a new type: a written document is a file a workflow writes inside the product."""\n    return bool((forms(path).get(form) or {}).get("template"))\n\n\ndef builder_tools(path=None):\n'),
    Edit("P56", 'j2_types.py', '    bad = [k for k in NEEDED + (DOC_NEEDED if doc else ()) + OUTPUTS.get(kind, ()) if entry.get(k) in (None, "", [])]\n', '    tests = kind == "folder" and bool(entry.get("tests"))      # P56 (D472): only a form whose builds run a test needs a runner\n    bad = [k for k in NEEDED + (DOC_NEEDED if doc else ()) + OUTPUTS.get(kind, ()) + (("test_runner",) if tests else ())\n           if entry.get(k) in (None, "", [])]\n'),
    Edit("P56", 'j2_types.py', '    if folder and not any("{target}" in str(x) for x in entry["test_runner"]):\n', '    if tests and not any("{target}" in str(x) for x in entry["test_runner"]):\n'),
    Edit("P56", 'j2_types.py', '        out.update(folder=fill(entry["folder"]), test_runner=tuple(entry["test_runner"]))\n', '        out.update(folder=fill(entry["folder"]), test_runner=tuple(entry.get("test_runner") or ()))      # P56: none for notes\n'),
    Edit("P56", 'j2_types.py', '        return [f"form {form!r} is not one of {\', \'.join(fs)}"]\n', '        return [f"form {form!r} is not one of {\', \'.join(fs)}"]\n    if fs[form].get("template"):      # P56 (D472)\n        return [f"form {form!r} is not offered: a written document is a file a workflow writes inside the product"]\n'),
    Edit("P56", 'j2_artifacts.py', '    built = {r["type"] for r in out}\n', '    out = _with_workflows(d, out)      # P56 (D472): each passed workflow output names its workflow\n    built = {r["type"] for r in out}\n'),
    Edit("P56", 'j2_artifacts.py', '            r["reused_from"] = hits\n    return out\n', '            r["reused_from"] = hits\n    return out\n\n\ndef _with_workflows(d, out):\n    """P56 (D472): the rows joined with workflow_artifacts.jsonl (one line per passed workflow output). A file stays one\n    row (the map and the views key on it): workflow, workflow_name, stage and zone of its latest writer, workflows = every\n    writer in order, writes = each write {workflow, sha256, time, version}; a written file no type row lists gets a row."""\n    p = os.path.join(d, "workflow_artifacts.jsonl")\n    if not os.path.isfile(p):\n        return out\n    by = {}\n    with open(p, encoding="utf-8") as fh:\n        for raw in fh:\n            try:\n                x = json.loads(raw)\n            except ValueError:\n                continue\n            if isinstance(x, dict) and x.get("file"):\n                by.setdefault(x["file"], []).append(x)\n    res, seen = [], set()\n    for r in out + [None]:\n        files = [r["file"]] if r else [f for f in by if f not in seen]\n        for f in files:\n            seen.add(f)\n            ls = by.get(f)\n            if not ls:\n                res.append(r)\n                continue\n            base = r or {"name": os.path.basename(f), "type": ls[0].get("product") or "file", "kind": "type", "form": "file", "file": f,\n                         "deliverable": False, "depends_on": [], "version": None, "sha256": ls[-1].get("sha256"),\n                         "time": ls[-1].get("time")}\n            last = ls[-1]\n            res.append({**base, "workflow": last.get("workflow"), "workflow_name": last.get("workflow_name"),\n                        "stage": last.get("stage"), "zone": last.get("zone"), "document": any(x.get("document") for x in ls),\n                        "workflows": list(dict.fromkeys([*(base.get("workflows") or []), *(x.get("workflow") for x in ls)])),\n                        "writes": [{"workflow": x.get("workflow"), "sha256": x.get("sha256"), "time": x.get("time"),\n                                    "version": i} for i, x in enumerate(ls, 1)]})\n    return res\n'),
    Edit("P56", 'j2_send.py', '        return {"actual": None, "pass": False, "evidence": "the receipt does not name a document that exists"}\n', '        return {"actual": None, "pass": False, "evidence": "the receipt does not name a file that exists"}      # P56 (D472)\n'),
    Edit("P56", 'agents/j2/adaptation.md', "  sections: [section names]   # a document: the sections it writes, exactly as the type's template names them\n  expected_outcome: reality or artifact the workflow will create\n", '  expected_outcome: reality or artifact the workflow will create\n'),
    Edit("P56", 'agents/j2/adaptation.md', '**Deliverables.** When the task lists TYPES, choose the deliverables first: the types this brief needs, from that list, in build order (a type after every type it needs, e.g. the HLD before the LLD), each with a one-clause why. Then plan the workflows, each serving one deliverable. When no type fits what the brief asks for, propose a new type instead of the closest one: a new name with its label, its sections in order, its file and recommended_practice (true for a policy, guide, plan or SOP); J2 makes it as a document and keeps it for later runs.\n', "**Deliverables.** When the task lists TYPES, choose the deliverables first: the product this brief needs, from that list, in build order (a type after every type it reads), each with a one-clause why. Then plan the workflows, each serving one deliverable. When no type fits what the brief asks for, propose a new type instead of the closest one: a new name with its label, its form and recommended_practice (true for a policy, guide, plan or SOP); J2 makes it in that form and keeps it for later runs. A written document the brief asks for (a requirements document, a design, a report) is never a type: list it in documents as a file inside the product's folder, with a one-clause why; a workflow of the plan writes it. When the brief asks only for writing, the product is a type of the notes form.\n"),
    Edit("P56", 'agents/j2/adaptation.md', '- Product decides what a booking form asks for; Design decides how it looks; a Build workflow delivers it.\n- For a document output (PRD, HLD, LLD), the workflow that writes the section delivers it.\n', '- Product decides what a booking form asks for; Design decides how it looks; a Build workflow delivers it.\n'),
    Edit("P56", 'agents/j2/stages.json', '    {"id": "engineering", "group": "Shaping", "thinking": "Structure: components, interfaces, data model, scale (high-level and low-level design)", "tiers": ["architecture", "contract"], "output": "Architecture (HLD + LLD)", "role": "Solution Architect", "verb": "architecting", "approach": "High-level design (components, how they connect), then low-level design (interfaces, data, rules); non-functional needs", "use_when": "The output is software with more than one part, or has data, scale or integration needs"},\n', '    {"id": "engineering", "group": "Shaping", "thinking": "Structure: components, interfaces, data model, scale", "tiers": ["architecture", "contract"], "output": "Architecture: components, interfaces, data model", "role": "Solution Architect", "verb": "architecting", "approach": "Components and how they connect, then interfaces, data and rules; non-functional needs", "use_when": "The output is software with more than one part, or has data, scale or integration needs"},\n'),
    Edit("P56", 'agents/j2/stages.json', '    {"id": "build", "group": "Making", "thinking": "Making the thing: the code, page, app or document itself", "tiers": ["implementation"], "output": "The product", "role": "Web Developer", "verb": "building", "approach": "Build to the earlier stages\' outputs; one section per workflow, checked by code", "use_when": "Always, when something is made"},\n', '    {"id": "build", "group": "Making", "thinking": "Making the thing: the code, page, app or document itself", "tiers": ["implementation"], "output": "The product", "role": "Web Developer", "verb": "building", "approach": "Build to the earlier stages\' outputs; one output per workflow, checked by code", "use_when": "Always, when something is made"},\n'),
    Edit("P56", 'artifacts/types.json', '      "test_runner": ["python3", "{target}"],\n', '      "test_runner": ["python3", "{target}"], "tests": true,\n'),
    Edit("P56", 'artifacts/types.json', '      "workflow": {"template": "folder-files", "refs": "^{name}/"},\n', '      "workflow": {"template": "folder-files", "refs": "^{name}/"},\n      "mock": {"charter": "mock_form_folder_charter", "files": "mock_form_folder_files"}\n    },\n    "notes": {\n      "about": "a folder of written files (markdown): the documents, rules and designs a brief asks for when nothing is to be built (P56, D472)",\n      "output": "folder", "min_done_when": 1, "folder": "{name}", "file": "{name}/*", "builder": "templates/notes/builder.md", "preview": "markdown", "export": "docx",\n      "check_types": ["file-exists", "inside-folder", "facts-present"],\n      "intake": "templates/notes/intake.md", "charter_format": "templates/notes/charter.txt", "atom_rules": "templates/notes/atom_rules.md", "conditions": "notes.json",\n      "practice_rule": "; a line labelled \\"Recommended practice:\\" may give general good practice the brief does not state and is not an invented fact, but every number, name, price, date, law and claim about the business in it must still come from the charter or the Requester\'s answers",\n      "rubric": [\n        {"id": "D-1", "text": "Every file does the job its name says, for the charter\'s audience"},\n        {"id": "D-2", "text": "Specific and checkable: names, numbers and rules are stated, not implied"},\n        {"id": "D-3", "text": "No invented facts: every fact comes from the brief or the Requester\'s answers, or is labelled \\"Assumption:\\"{practice}"}\n      ],\n      "done": "Done: the {label} is workable. Every done-when item, rubric item and necessary condition passes.",\n      "ready": "Your {lower} is ready.",\n      "cost": {"card": "rates_agent", "item_parts": [{"part": "agent_file", "about": "a file of the folder", "default": true}], "parts": {"agent_file": 2}},\n      "workflow": {"template": "folder-files", "refs": "^{name}/"},\n'),
    Edit("P56", 'artifacts/types.json', '    {"name": "business_report", "kind": "type", "label": "Report", "tag": "Report", "color": "--other", "form": "document", "template": "templates/business_report/generic.json", "file": "business_report.md", "noun": "report", "deliverable": true, "triggers": ["\\\\b(?:sales|monthly|weekly|quarterly|annual|business|status|progress)\\\\s+report\\\\b|\\\\breport\\\\s+on\\\\b"], "groups": [], "depends_on": []},\n', '    {"name": "business_report", "kind": "type", "label": "Report", "tag": "Report", "color": "--other", "form": "document", "template": "templates/business_report/generic.json", "file": "business_report.md", "noun": "report", "deliverable": true, "triggers": ["\\\\b(?:sales|monthly|weekly|quarterly|annual|business|status|progress)\\\\s+report\\\\b|\\\\breport\\\\s+on\\\\b"], "groups": [], "depends_on": []},\n    {"name": "documents", "kind": "type", "label": "Documents", "tag": "Documents", "color": "--other", "form": "notes", "noun": "documents", "deliverable": true, "triggers": [], "groups": [], "depends_on": [], "_note": "P56 (D472): the product of a brief that asks only for writing; its files are the documents the plan names"},\n'),
    # P57 (D474): a requirements.txt that names no package starts no install; _env_install (P42's text, amended in place) calls this
    Edit("P57", "j2.py", '''    def _real_run_pending(self):
''',
         r'''    def _env_skip(self, w, cwd):
        """P57 (D474): a requirements.txt that names no package (blank lines and comments only, or nothing) is not
        installed and gets no environment: runenv.plan gives None for it. One env_install receipt and one event say so,
        once per content of the file in this run (env_why); nothing is posted in the chat. Nothing is recorded for a
        folder without a requirements.txt."""
        try:
            with open(os.path.join(cwd, j2_runenv.REQUIREMENTS), "rb") as f:
                raw = f.read()
        except OSError:
            return
        digest = hashlib.sha256(raw).hexdigest()
        if digest in self.env_why or any(j2_runenv.packages(raw.decode("utf-8", "replace"))):
            return
        self.env_why[digest] = evidence = "requirements.txt names no package: nothing was installed"
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "env_install", "workflow": w["id"], "requirements_sha256": digest,
                                "packages": [], "ok": True, "exit": None, "evidence": evidence,
                                "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
        self._event("code", "env_install", f"{w['id']}: {evidence}")

    def _real_run_pending(self):
'''),
    # P58 (D476): a cut of Audit's input is never silent. _out_text joins the new _out_files (one walk of the folder);
    # _audit_doc ends its prompt with _audit_text(doc, crit), which packs whole files (pack_files) when the text is over SITE_LIMIT
    Edit("P58", "j2.py", r'''        out = []
        for root, dirs, files in os.walk(d):
            dirs[:] = sorted(x for x in dirs if not x.startswith("."))
            for name in sorted(files):
                p = os.path.join(root, name)
                try:
                    with open(p, encoding="utf-8") as f:
                        out.append(f"--- {os.path.relpath(p, d)} ---\n{f.read()}")
                except (OSError, UnicodeDecodeError):
                    out.append(f"--- {os.path.relpath(p, d)} --- (not text)")
        return "\n".join(out)

    def _publish_out(self, text):
''',
         r'''        return "\n".join(b for _, b, _ in self._out_files())      # P58 (D476)

    def _out_files(self):
        """P58 (D476): [(path, block, is_text)] for every file of the output folder, in the order and by the rules
        _out_text had: folders that start with a dot are skipped, folders and files are walked in sorted order. A block
        is the file's "--- path ---" line and its text, or one line ending "(not text)" for a file that is not UTF-8."""
        d, out = self._out_dir(), []
        for root, dirs, files in os.walk(d):
            dirs[:] = sorted(x for x in dirs if not x.startswith("."))
            for name in sorted(files):
                p = os.path.join(root, name)
                try:
                    with open(p, encoding="utf-8") as f:
                        out.append((os.path.relpath(p, d), f"--- {os.path.relpath(p, d)} ---\n{f.read()}", True))
                except (OSError, UnicodeDecodeError):
                    out.append((os.path.relpath(p, d), f"--- {os.path.relpath(p, d)} --- (not text)", False))
        return out

    @staticmethod
    def pack_files(files, limit, first=()):
        """P58 (D476): what Audit is sent of a folder that is over the limit -> (text, cut, missing). files is
        _out_files' list. The files named in first go first, then the others, each group in the order given. A block
        that still fits (with the newline that joins it) is sent whole; one that does not is left out and the next is
        tried. The room then left goes to the first text file left out, when it holds that file's path line and one
        character more: cut is [{file, kept, chars}] for it, else []. missing is [{file, chars}] for every other file
        left out. A name has forward slashes; chars is the block's length. The text is never longer than limit."""
        named = [(p.replace(os.sep, "/"), b, t) for p, b, t in files]
        sent, size, left = [], 0, []
        for x in [x for x in named if x[0] in first] + [x for x in named if x[0] not in first]:
            need = len(x[1]) + bool(sent)
            if size + need <= limit:
                sent.append(x[1])
                size += need
            else:
                left.append(x)
        c, room, cut = next((x for x in left if x[2]), None), limit - size - bool(sent), []
        if c and room > len(c[0]) + 9:      # "--- <path> ---" and its newline are len(path) + 9 characters
            left.remove(c)
            sent.append(c[1][:room])
            cut = [{"file": c[0], "kept": len(sent[-1]), "chars": len(c[1])}]
        return "\n".join(sent), cut, [{"file": n, "chars": len(b)} for n, b, _ in left]

    def _audit_text(self, doc, crit):
        """P58 (D476): the end of Audit's prompt. A text within SITE_LIMIT is returned as it is and nothing else
        happens. A longer one is never cut silently. A folder whose files (_out_files) still rebuild the stored text is
        packed (pack_files), first the files that the items' file-exists and test-passed checks name (the target as
        target_ok accepts it; nothing else of a check, an item or the brief is read) and, P105 (D583), the test file the
        charter names for the folder's own test condition (charter_test). A document, or a folder that
        changed since this version was published, gets its first SITE_LIMIT characters. Either way code says so: a note
        before the text, one row of input_cuts.json (mode "packed" or "fallback"; the rows already in the file stay),
        one input_cut event and one chat warning. No verdict is changed here."""
        if len(doc) <= SITE_LIMIT:
            return doc
        n, files = len(self.sites), self._out_files() if self.folder else []
        packed = bool(files) and "\n".join(b for _, b, _ in files) == doc
        if packed:
            first, checks = set(), (self.goal or {}).get("item_checks")
            if test := charter_test(self.goal, load_conditions(self.out["conditions"], self.out.get("practice", ""))):      # P105 (D583)
                first.add(os.path.normpath(test).replace(os.sep, "/"))
            for c in crit:
                k = checks.get(c) if isinstance(checks, dict) else None      # item_checks of another shape names no file
                if isinstance(k, dict) and k.get("type") in ("file-exists", "test-passed") and target_ok(k):
                    t = k["target"][0] if isinstance(k["target"], list) else k["target"]
                    first.add(os.path.normpath(t).replace(os.sep, "/"))
            text, cut, missing = self.pack_files(files, SITE_LIMIT, first)
        else:
            text, cut, missing = doc[:SITE_LIMIT], [], []
        if "input_cuts" not in self.__dict__:      # _capped keeps its rows only in memory: the file's rows first
            rows = _read(self.dir, "input_cuts.json")
            self.input_cuts = rows if isinstance(rows, list) else []      # a file that is not a list holds no earlier rows
        self.input_cuts.append({"call": self.calls + 1, "function": "audit", "version": n,
                                "mode": "packed" if packed else "fallback",
                                "input": self._out_rel() if self.folder else self._main_file() or self._out_rel(),
                                "kept": len(text), "chars": len(doc),
                                "files": len(files) - len(cut) - len(missing) if packed else 0,
                                "cut": cut, "not_received": missing})
        self.save("input_cuts.json", self.input_cuts)
        self._event("code", "input_cut", f"audit of v{n}: {len(text):,} of {len(doc):,} characters sent (limit "
                                         f"{SITE_LIMIT:,}); {len(cut)} file(s) cut, {len(missing)} not received")

        def listed(names, most, sep):      # at most `most` names and 8,000 characters of them, then how many are not named
            keep, size = [], 0
            for x in names[:most]:
                size += len(x) + (len(sep) if keep else 0)
                if size > 8000:
                    break
                keep.append(x)
            return sep.join(keep + ([f"+{len(names) - len(keep)} more files"] if len(keep) < len(names) else []))
        size = f"v{n} is {len(doc):,} characters"
        rule = ("Judge only what you received. For an item you cannot judge without {}, file BLOCKED_BY_EVIDENCE. File "
                "no NEEDS_REVISION about text you did not receive. Say in read what you did not receive.\n\n")
        if not packed:
            self.post("system", f"Warning: {self.out['label']} {size}. Audit gets only the first {SITE_LIMIT:,} and is "
                                "told so; items that need the rest stay not judged.", warning=True)
            return (f"NOT ALL OF IT IS BELOW (said by code): {size} and you get only the first {SITE_LIMIT:,}.\n"
                    + rule.format("the rest") + text)
        self.post("system", f"Warning: {self.out['label']} {size} and Audit gets at most {SITE_LIMIT:,}. {len(cut)} file(s) "
                            f"cut, {len(missing)} not received: {listed([x['file'] for x in cut + missing], 10, ', ')}. "
                            "Audit is told so; items that need them stay not judged.", warning=True)
        gone = [f"{m['file']} ({m['chars']:,} characters)" for m in missing]
        return (f"NOT ALL OF IT IS BELOW (said by code): {size} and you get at most {SITE_LIMIT:,}. "
                f"{len(files) - len(cut) - len(missing)} file(s) are below whole.\n"
                + "".join(f"Cut, only its first part is below: {c['file']} ({c['kept']:,} of {c['chars']:,} characters)\n"
                          for c in cut)
                + (f"Not received: {listed(gone, 200 - len(cut), '; ')}\n" if gone else "")
                + rule.format("a file listed here") + text)

    def _publish_out(self, text):
'''),
    Edit("P58", "j2.py", '''                      + doc[:SITE_LIMIT], mock, max_tokens=1600)
''', '''                      + self._audit_text(doc, crit), mock, max_tokens=1600)      # P58 (D476)
'''),
    # ---- P59 (D477): a check that did not run is not a failed build. Its cause is kept in the audit's mechanical["not_run"] (the
    # row's or condition's id -> {"cause"[, "exit"]}) and read through not_run(); the lines it needs inside P28, P29, P30, P42, P46
    # and P55 are amended in place in those patches' own texts above (no edit may split an earlier one)
    Edit("P59", "j2.py", r'''def workable(audit):
''', r'''# P59 (D477): a check that did not run is not a failed build. Code writes its cause where the result is made, into the audit's
# mechanical["not_run"][<the row's or condition's id>] = {"cause": <a code of NOT_RUN>[, "exit": n]}; not_run() is the one reader.
# NOT_RUN: cause code -> (class, the reason the Requester reads). "build": a file the build wrote stopped the check, so it stays a
# finding for Adaptation ("check could not run because ..."). "machine": everything else; it is reported ("could not be checked:
# ..."), never sent to Adaptation, never a repeat failure, never a lesson. A code this table does not hold reads as check_error.
NOT_RUN = {"env_bad_lines": ("build", "its requirements.txt has lines that cannot be installed"),
           "env_bad_pin": ("build", "its requirements.txt names a package or version that does not exist or cannot be installed with the others"),
           "env_no_python": ("machine", "no Python was found on this computer to install its packages"),
           "env_install_failed": ("machine", "install failed (exit {exit})"),
           "env_install_stopped": ("machine", "the install of its packages did not finish"),
           "env_not_installed": ("machine", "its packages are not installed"),
           "no_sandbox_command": ("machine", "no sandbox command is set on this computer"),
           "could_not_start": ("machine", "the test could not be started on this computer"),
           "no_test_runner": ("machine", "this kind of output has no test runner"),
           "no_browser": ("machine", "the browser check did not run on this computer"),
           "check_error": ("machine", "code could not run the check")}
NOT_RUN_BUILD, NOT_RUN_MACHINE = "check could not run because ", "could not be checked: "      # how a status starts, by class
# The one place code reads an installer's output (_env_install, once per install): pip exits 1 for a pin that does not exist and
# for a network fault alike. A marker of PIP_NO_SUCH_PIN means the first, but only when no sign of a network problem (PIP_NETWORK)
# is there too: without a network pip prints "No matching distribution" as well. Never a word of the brief, a model or a built file.
PIP_NO_SUCH_PIN = ("No matching distribution", "ResolutionImpossible")
PIP_NETWORK = ("connection broken by", "Could not fetch URL", "ProxyError", "SSLError")


def not_run(audit, x):
    """P59 (D477): for a row or condition x of audit whose check did not run: {"cause", "class" ("build" or "machine"), "status"
    (what the Requester reads)}; None when the audit has no entry for it, or it passes or is met (an entry then counts for
    nothing). An audit saved before P59 has no entries. Never raises on an odd mechanical."""
    entries = ((audit or {}).get("mechanical") or {}).get("not_run")
    e = entries.get(x.get("id")) if isinstance(entries, dict) else None
    if not isinstance(e, dict) or x.get("pass") or x.get("met"):
        return None
    cause = e.get("cause") if isinstance(e.get("cause"), str) and e["cause"] in NOT_RUN else "check_error"
    kind, reason = NOT_RUN[cause]
    return {"cause": cause, "class": kind,
            "status": (NOT_RUN_BUILD if kind == "build" else NOT_RUN_MACHINE) + reason.replace("{exit}", str(e.get("exit")))}


def unchecked(audit, x):
    """P59 (D477): the machine, not the build, stopped the check of this row or condition."""
    return (not_run(audit, x) or {}).get("class") == "machine"


def workable(audit, machine=True):      # P59 (D477): machine=False leaves out what only the machine stopped (unchecked, and no render check)
'''),
    Edit("P59", "j2.py", r'''    out = [f"done-when item {num(r)} ({r['id']} {r['verdict']}): {r['criterion']}" for r in audit["results"]
           if not r["pass"] and r["criterion"] not in ok]
''', r'''    keep = lambda x: machine or not unchecked(audit, x)      # P59 (D477)
    cond = lambda c: (f"necessary condition {c['id']} not met: {c['text']} "      # a condition whose rerun did not run: its status in the bracket
                      f"({(not_run(audit, c) or {}).get('status') or c['evidence']})")
    out = [f"done-when item {num(r)}: {r['criterion']} ({n['status']})" if (n := not_run(audit, r)) else      # P59 (D477): the status, no verdict
           f"done-when item {num(r)} ({r['id']} {r['verdict']}): {r['criterion']}" for r in audit["results"]
           if not r["pass"] and r["criterion"] not in ok and keep(r)]
'''),
    Edit("P59", "j2.py", r'''                + [f"necessary condition {c['id']} not met: {c['text']} ({c['evidence']})"
                   for c in audit.get("conditions") or [] if blocks(c)])
''', r'''                + [cond(c) for c in audit.get("conditions") or [] if blocks(c) and keep(c)])      # P59 (D477)
'''),
    Edit("P59", "j2.py", r'''    out += [f"necessary condition {c['id']} not met: {c['text']} ({c['evidence']})"
            for c in audit.get("conditions") or [] if blocks(c) and c["id"] not in ok]
    mech = audit.get("mechanical") or {}
    if not mech.get("available"):
        return out + [f"render check didn't run, so JS errors, overflow and forms are unverified: {mech.get('note')}"]
''', r'''    out += [cond(c) for c in audit.get("conditions") or [] if blocks(c) and c["id"] not in ok and keep(c)]      # P59 (D477)
    mech = audit.get("mechanical") or {}
    if not mech.get("available"):      # P59 (D477): the machine's own line, left out with machine=False
        return out + ([f"render check didn't run, so JS errors, overflow and forms are unverified: {mech.get('note')}"] if machine else [])
'''),
    Edit("P59", "j2.py", r'''    unmet = [r["criterion"] for r in res + rub if not r["pass"]]
    if unmet:
        txt += " Still failing: " + "; ".join(unmet) + "."
''', r'''    unmet = [r["criterion"] for r in res + rub if not r["pass"] and not not_run(audit, r)]      # P59 (D477): a check that did not run is no failure
    if unmet:
        txt += " Still failing: " + "; ".join(unmet) + "."
    if skipped := [r["criterion"] for r in res + rub if not r["pass"] and not_run(audit, r)]:      # P59 (D477)
        txt += " Could not be checked: " + "; ".join(skipped) + "."
'''),
    Edit("P59", "j2.py", r'''    return STILL.get(status) or f"still {status}"
''', r'''    for start, words in ((NOT_RUN_BUILD, "its check still could not run"), (NOT_RUN_MACHINE, "still not checked")):      # P59 (D477)
        if str(status).startswith(start):
            return words
    return STILL.get(status) or f"still {status}"
'''),
    Edit("P59", "j2.py", r'''    if f"({REJECTED}: " in g:      # its reason is the validator's own words, which may hold brackets
        return REJECTED
''', r'''    if f"({REJECTED}: " in g:      # its reason is the validator's own words, which may hold brackets
        return REJECTED
    for start, kind in ((NOT_RUN_BUILD, "check could not run"), (NOT_RUN_MACHINE, "could not be checked")):      # P59 (D477): by its
        if f"({start}" in g:                                                                                   # code-written start, as REJECTED
            return kind
'''),
    Edit("P59", "j2.py", r'''    if "built but not checked yet" in kinds:
        out += "\nSome parts were built after the last check, so they're not checked yet."
''', r'''    if "built but not checked yet" in kinds:
        out += "\nSome parts were built after the last check, so they're not checked yet."
    if "could not be checked" in kinds:      # P59 (D477): it starts with "Some parts", which the page skips when it looks for the question
        out += "\nSome parts could not be checked on this computer, so they are not confirmed."
'''),
    Edit("P59", "j2.py", r'''        waiting = bool(st & {"registered", "held", "running", "failed"})     # funded work not built (yet)
''', r'''        waiting = bool(st & {"registered", "held", "running", "failed"})     # funded work not built (yet)
        if not waiting and (n := self._not_run(text)):      # P59 (D477): its check did not run: said by its cause, never "built but failing"
            return n["status"]
'''),
    Edit("P59", "j2.py", r'''                             "drop": st != "built, not checked yet" and not (left and must_keep(t, self.goal))})
''', r'''                             "drop": st != "built, not checked yet" and not st.startswith(NOT_RUN_MACHINE)      # P59 (D477): nothing of
                             and not (left and must_keep(t, self.goal))})                                       # the build's to leave out
'''),
    Edit("P59", "j2.py", r'''                rows.append({"name": short(t) if t in rubric else t, "text": t, "status": "failing",
                             "drop": False})
''', r'''                rows.append({"name": short(t) if t in rubric else t, "text": t,
                             "status": (self._not_run(t) or {}).get("status") or "failing", "drop": False})      # P59 (D477): a condition whose rerun did not run
'''),
    Edit("P59", "j2.py", r'''        return {"pass": None, "exit": None, "evidence": "J2_SANDBOX_CMD is not set, so the test was not rerun"}
''', r'''        return {"pass": None, "exit": None, "not_run": "no_sandbox_command",      # P59 (D477): a result that did not run names its cause
                "evidence": "J2_SANDBOX_CMD is not set, so the test was not rerun"}
'''),
    Edit("P59", "j2.py", r'''        return {"pass": None, "exit": None, "sha256": sha,
                "evidence": f"the sandbox could not start: {e}" if cmd else f"the test could not start: {e}"}
''', r'''        return {"pass": None, "exit": None, "sha256": sha, "not_run": "could_not_start",      # P59 (D477)
                "evidence": f"the sandbox could not start: {e}" if cmd else f"the test could not start: {e}"}
'''),
    Edit("P59", "j2.py", r'''    def _folder_condition(self, c):
''', r'''    def _rerun_cause(self, rr, folder):
        """P59 (D477): the audit's entry, {"cause"[, "exit"]}, for a test rerun that did not run (rr: sandbox_rerun's result with
        pass None). Its own code, or check_error without one. "env_not_installed" is refined from fields only: the plan's bad
        lines (env_bad_lines) or problem (env_no_python), else the latest env_install row of this run's receipts.jsonl for the
        plan's hash: a failed one with bad_pin (env_bad_pin: _env_install set it), with an exit code (env_install_failed, the
        code kept for the label) or without one (env_install_stopped). The file, not env_why: memory is gone after a restart."""
        code = rr.get("not_run") or "check_error"
        if code != "env_not_installed":
            return {"cause": code}
        p, row = j2_runenv.plan(folder) or {}, None
        if p.get("bad") or p.get("problem"):
            return {"cause": "env_bad_lines" if p.get("bad") else "env_no_python"}
        try:
            with open(os.path.join(self.dir, "receipts.jsonl"), encoding="utf-8") as f:
                for line in f:
                    try:
                        x = json.loads(line) if '"env_install"' in line else None
                    except ValueError:
                        continue
                    if isinstance(x, dict) and x.get("type") == "env_install" and x.get("requirements_sha256") == p.get("hash"):
                        row = x
        except OSError:
            pass
        if row is None or row.get("ok") is not False:
            return {"cause": "env_not_installed"}
        if row.get("bad_pin") is True:
            return {"cause": "env_bad_pin"}
        return {"cause": "env_install_failed", "exit": row["exit"]} if isinstance(row.get("exit"), int) else {"cause": "env_install_stopped"}

    def _not_run(self, text):
        """P59 (D477): not_run() for the latest audit's row with this criterion, else its condition with this text; None
        without one."""
        last = self.audits[-1] if self.audits else {}
        x = next((r for r in last.get("results") or [] if r.get("criterion") == text), None) \
            or next((c for c in last.get("conditions") or [] if c.get("text") == text), None)
        return not_run(last, x) if x else None

    def _unchecked(self):
        """P59 (D477): the lines of workable() on the latest audit that only the machine stopped: its unchecked rows and
        conditions and, for a page, the render check that did not run. [] without an audit. While it is not empty no real run
        starts, no outcome reads "Done:", no playbook is saved, and the milestone email says so. Blocked items are set aside,
        as the endings do (D433: a blocked item never holds a real run back; _open_items names it)."""
        if not self.audits:
            return []
        last = {**self.audits[-1], "accepted": list(self.audits[-1].get("accepted") or []) + self._blocked_items()}
        real = workable(last, machine=False)
        return [x for x in workable(last) if x not in real]

    def _folder_condition(self, c):
'''),
    Edit("P59", "j2.py", r'''            rr = sandbox_rerun(folder, self.out.get("test_runner") or (), t, builder_timeout())
''', r'''            rr = sandbox_rerun(folder, self.out.get("test_runner") or (), t, builder_timeout())
            waiting = self.__dict__.setdefault("cond_not_run", {})      # P59 (D477): a rerun that did not run leaves its cause here, by the
            waiting.pop(c["id"], None)                                  # condition's id, until this Audit turn builds the audit (_turn_audit);
            if rr["pass"] is None:                                      # nothing is added to the condition, conditions.json or a prompt
                waiting[c["id"]] = self._rerun_cause(rr, folder)
'''),
    Edit("P59", "j2.py", r'''        self._flag_unpaid(results)
''', r'''        if waiting := self.__dict__.pop("cond_not_run", None):      # P59 (D477): the folder conditions whose rerun did not run
            mech.setdefault("not_run", {}).update(waiting)
        self._flag_unpaid(results)
'''),
    # P59 (D477), the flow: what only the machine stopped is not sent to Adaptation, is no repeat failure (P28's and P29's amended
    # lines) and no lesson, and a run with nothing else open ends with it named (P30's, P46's and P55's amended lines)
    Edit("P59", "j2.py", r'''        rr = self._real_run_nums()
        facts = [x for x in findings if x.get("needs_requester_fact")''', r'''        real = workable({**last, "accepted": list(last.get("accepted") or []) + self._blocked_items()}, machine=False) if last else fails
        if held and not real and not self._open_items(skip=self._blocked_items()):
            # P59 (D477): everything else is built and passes, and what is left could not be checked on this computer (no sandbox,
            # interpreter, install or browser): the build has nothing to fix, so the run ends now, "Done with open items" naming
            # each, with no Identity, Adaptation or Audit call, no question and no real run (_real_run_next, _goal_done)
            self.post("system", "Everything else is built and passes. What is left could not be checked on this computer, so no fix round is started.")
            return self._goal_done({"to_requester": "Everything else is built and passes. Not checked on this computer: "
                                                    + "; ".join(self._unchecked() + self._open_items())})      # and a blocked item beside it
        rr = self._real_run_nums()
        facts = [x for x in findings if x.get("needs_requester_fact")'''),
    Edit("P59", "j2.py", r'''                          "Not workable yet: "
                          f"{json.dumps(fails, ensure_ascii=False)}")
''', r'''                          "Not workable yet: "
                          f"{json.dumps(workable(last, machine=False), ensure_ascii=False)}")      # P59 (D477): not what the machine stopped
'''),
    Edit("P59", "j2.py", r'''                 if not r.get("pass") and not self._is_accepted(r)]       # what the Requester accepted isn't reworked
        fails += [{"id": c["id"], "criterion": c["text"], "verdict": "NOT_MET", "note": c["evidence"]}
                  for c in (last or {}).get("conditions") or [] if blocks(c) and c["id"] not in self.accepted]
''', r'''                 if not r.get("pass") and not self._is_accepted(r)       # what the Requester accepted isn't reworked
                 and not unchecked(last, r)]      # P59 (D477): nor what the machine, not the build, stopped
        fails += [{"id": c["id"], "criterion": c["text"], "verdict": "NOT_MET", "note": c["evidence"]}
                  for c in (last or {}).get("conditions") or [] if blocks(c) and c["id"] not in self.accepted
                  and not unchecked(last, c)]      # P59 (D477)
'''),
    Edit("P59", "j2.py", r'''                 for r in prev["results"] + prev.get("rubric", []) if not r["pass"] and r["criterion"] in now_ok]
''', r'''                 for r in prev["results"] + prev.get("rubric", []) if not r["pass"] and r["criterion"] in now_ok
                 and not not_run(prev, r)]      # P59 (D477): a check that did not run and runs now was never fixed
'''),
    Edit("P59", "j2.py", r'''        if self.memory and not self.docset:
            self._save_playbook()
''', r'''        if self.memory and not self.docset and not self._unchecked():      # P59 (D477): no playbook from work nobody could check
            self._save_playbook()
'''),
    Edit("P59", "j2.py", r'''        built = j2_send.milestone(project, tag, len(self.sites) or None, checks, summary)
''', r'''        built = j2_send.milestone(project, tag, len(self.sites) or None, checks, summary)
        if left := self._unchecked():      # P59 (D477): the email of a goal whose checks could not all be run says so (a count: no item text in an email)
            built = {"subject": built["subject"] + " with open items",
                     "body": built["body"] + f"\nDone with open items: {len(left)} could not be checked on this computer."}
'''),
    # ---- P60 (D478): the charter's facts reach the planner and the judge word for word
    Edit("P60", "j2_realization.py", r'''    for k in ("open_inputs", "to_be_confirmed"):
        if goal.get(k):
            # to_be_confirmed holds {"criterion", "fact"} entries (j2.py's _tbc); older records and open_inputs are plain strings
            lines.append(f"{k.upper()}: " + "; ".join(x if isinstance(x, str) else str(x.get("fact") or x.get("criterion") or x)
                                                       for x in goal[k]))
    return "\n".join(lines)
''', r'''    def fact(x):      # P60 (D478): an entry as Identity wrote it: a plain string, or {"fact", "item"} / {"criterion", "fact"} (j2.py's _tbc)
        return x if isinstance(x, str) else str(x.get("fact") or x.get("criterion") or x)
    for k, head in (("facts", "FACTS (from the brief and the Requester, word for word)"),
                    ("exact_facts", "EXACT FACTS (must appear exactly as written)"),
                    ("confirmed_facts", "CONFIRMED BY THE REQUESTER (word for word)")):
        if goal.get(k):      # P60 (D478): the planner and the judge read every fact of the charter, one per line
            lines.append(head + ":")
            lines += [f"  - {fact(x)}" + (f" (item {x['item']})" if isinstance(x, dict) and x.get("item") else "") for x in goal[k]]
    if goal.get("open_inputs"):
        lines.append("OPEN_INPUTS: " + "; ".join(fact(x) for x in goal["open_inputs"]))
    if goal.get("to_be_confirmed"):      # P60 (D478): word for word, one per line, and named as not confirmed
        lines.append("TO BE CONFIRMED (not confirmed by the Requester; do not treat as fact):")
        lines += [f"  - {fact(x)}" for x in goal["to_be_confirmed"]]
    return "\n".join(lines)
'''),
    # ---- P61 (D479): the plan's assumptions reach Audit; what is built differently is kept in the audit and said
    Edit("P61", "j2.py", r'''    def _audit_doc(self, doc, crit):
''', r'''    def _plan_assumptions(self):
        """P61 (D479): what the plan assumed for a fact it had not got, as (fact, handling) in the planner's words: the
        open_facts of realization.json that have a handling. Audit reads them; nothing here reads their meaning."""
        plan = (self.__dict__.get("real") or {}).get("plan")
        return [(str(o["fact"]), str(o["handling"])) for o in (plan.get("open_facts") if isinstance(plan, dict) else None) or []
                if isinstance(o, dict) and str(o.get("fact") or "").strip() and str(o.get("handling") or "").strip()]

    def _assumption_differences(self, r, assumed):
        """P61 (D479): Audit's assumption_differences, kept only for a fact the plan listed and with what was built said;
        `assumed` is the plan's own text, never Audit's copy. Each one is said in the chat."""
        by, out = dict(assumed), []
        for d in r.get("assumption_differences") if isinstance(r.get("assumption_differences"), list) else []:
            if isinstance(d, dict) and d.get("fact") in by and str(d.get("built") or "").strip():
                out.append({"fact": d["fact"], "assumed": by[d["fact"]], "built": str(d["built"]).strip()})
        for d in out:
            self.post("system", f"Warning: the plan assumed one thing and Audit found another built. {d['fact']}: the plan "
                                f"said \"{d['assumed']}\"; built: \"{d['built']}\".", warning=True)
        return out

    def _audit_doc(self, doc, crit):
'''),
    Edit("P61", "j2.py", r'''        extra fields)."""
        conds = self._conditions(doc)
        read = "; ".join(f"{h} ({md_words(b)} words)"''', r'''        extra fields)."""
        conds = self._conditions(doc)
        assumed = self._plan_assumptions()      # P61 (D479)
        read = "; ".join(f"{h} ({md_words(b)} words)"'''),
    Edit("P61", "j2.py", r'''"Identity: you file every finding to Identity") + "}",''', r'''"Identity: you file every finding to Identity")
                      + (', "assumption_differences": [{"fact": str (a fact of PLAN ASSUMPTIONS, copied exactly), "built": str '
                         '(one line: what the text does instead)}] (one per plan assumption the text does not follow; [] when '
                         'it follows them all or does not show)' if assumed else "") + "}",      # P61 (D479)'''),
    Edit("P61", "j2.py", r'''                      + self._real_run_note()
                      + f"NECESSARY CONDITIONS (checked by code on the text; evidence;''', r'''                      + self._real_run_note()
                      + ("PLAN ASSUMPTIONS (the plan had not got these facts and built on what it says here; not confirmed "
                         "by the Requester. Where the text does something else, say so in assumption_differences; that "
                         "alone fails no item):\n" + "".join(f"  - {f}: {h}\n" for f, h in assumed) if assumed else "")      # P61 (D479)
                      + f"NECESSARY CONDITIONS (checked by code on the text; evidence;'''),
    Edit("P61", "j2.py", r'''        return r, {"output": self.output, "conditions": conds, "read": str(r.get("read") or "").strip() or None}
''', r'''        return r, {"output": self.output, "conditions": conds, "read": str(r.get("read") or "").strip() or None,
                   **({"assumption_differences": self._assumption_differences(r, assumed)} if assumed else {})}      # P61 (D479)
'''),
    # ---- P62 (D480): a gap the plan's judge named in a workflow it passed is said and reaches Audit (B6); a proposal judged
    # late reads the done workflows of its stage (B7)
    Edit("P62", "j2.py", r'''    def _plan_assumptions(self):
''', r'''    def _known_gaps(self):
        """P62 (D480): what the plan's judge found missing in a workflow it still passed (at or above the gate), in the judge's
        own words: [(workflow, [missing])]. Before it nothing read them again (bug B6: "Build slack_sender.py" scored 0.85 with
        K30 failed, and K30 was in no event, audit or workflow of the run)."""
        scores = (self.__dict__.get("real") or {}).get("scores")
        return [(str(n), [str(m) for m in sc["missing"]]) for n, sc in (scores.items() if isinstance(scores, dict) else ())
                if isinstance(sc, dict) and isinstance(sc.get("score"), (int, float)) and sc["score"] >= j2_realization.THRESHOLD
                and isinstance(sc.get("missing"), list) and sc["missing"]]

    def _stage_inputs(self, spec, names):
        """P62 (D480): what a proposal judged late reads: what it lists, and every done workflow of its stage by the plan's name,
        so a done-test that runs their files is judged with their makers among its inputs (bug B7: "The done-test needs python3
        test_pulse.py to exit 0. That test runs config.json, safe_http.py, ..."). Nothing is guessed from a file's imports. A
        done workflow that reads the proposal in the plan is left out, so the plan gets no cycle."""
        mine, own, lst = j2_realization.lst(spec.get("inputs_from")), self._plan_name(spec.get("name")), j2_realization.lst
        done = [self._plan_name(x["name"]) for x in self.workflows
                if x["status"] == "done" and spec.get("stage") and x.get("stage") == spec["stage"]]
        return list(dict.fromkeys(mine + [n for n in done if n in names and n != own and own not in lst(names[n].get("inputs_from"))]))

    def _plan_assumptions(self):
'''),
    Edit("P62", "j2.py", r'''                      realization=True)
        r = self.real
''', r'''                      realization=True)
            for n, gaps in self._known_gaps():      # P62 (D480): passed, and still lacking what the judge named
                self.post("system", f"Warning: the judge passed {n} but named what it still lacks: {'; '.join(gaps)}.",
                          warning=True, judge=n)
        r = self.real
'''),
    Edit("P62", "j2.py", r'''        if row.get("judge"):
            wf["judge"] = row["judge"]
''', r'''        if row.get("judge"):
            wf["judge"] = row["judge"]
        if gaps := dict(self._known_gaps()).get(self._plan_name(wf["name"])):      # P62 (D480)
            wf["known_gaps"] = gaps
'''),
    Edit("P62", "j2.py", r'''if (self.goal or {}).get("dropped_by_requester") else "")
                      + self._real_run_note()
                      + ("PLAN ASSUMPTIONS''', r'''if (self.goal or {}).get("dropped_by_requester") else "")
                      + ("KNOWN GAPS (the plan's judge passed these workflows but named what each still lacked; where the "
                         "text still lacks it, file an extra issue):\n" + "".join(f"  - {n}: {g}\n" for n, gs in self._known_gaps()
                                                                                    for g in gs) if self._known_gaps() else "")      # P62 (D480)
                      + self._real_run_note()
                      + ("PLAN ASSUMPTIONS'''),
    # ---- P63 (D481): a proposal the judge holds back for its inputs comes back after the workflows that make them, never
    # patched in place
    Edit("P63", "j2.py", r'''    REQUIRED = ("name", "goal_gap", "outputs", "completion_check")
''', r'''    REQUIRED = ("name", "goal_gap", "outputs", "completion_check")
    INPUTS_FIRST = ("; propose first a workflow that makes each input it lacks (a file, a key, a flag or a config entry), then "
                    "propose this one again with dependencies naming them; do not send it back with only its own fields changed")      # P63 (D481)

    def _inputs_first(self, w):
        """P63 (D481): what the judge found missing when it held this line of work back for its inputs, while it comes back with
        no dependency it lacked then; else "". Its makers go first (run j2-20261202-155710-7341: real-run 0.70, then
        real-run-prep and real-run 0.62, every time weakest on inputs). A dependency's existence is _unknown_deps' to check."""
        got = (self.__dict__.get("lacks_inputs") or {}).get(self._plan_name(w.get("name")))
        return got["missing"] if got and not {str(d) for d in w.get("dependencies") or []} - set(got["deps"]) else ""

    def _made_rows(self, w, batch, names, spec):
        """P63 (D481): the workflows w depends on that the plan never had (a producing workflow proposed after an inputs rejection,
        in this batch or registered), as plan rows in w's stage, so the judge sees what makes w's inputs. Before it a late
        proposal's inputs_from kept the plan's names only, and the judge never saw its maker."""
        rows = []
        for d in w.get("dependencies") or []:
            x = next((b for b in batch if b is not w and d in (b.get("id"), b.get("name"))), None) \
                or next((b for b in self._all_wfs() if d in (b.get("id"), b.get("name"))), None)
            n = self._plan_name((x or {}).get("name"))
            if n and n not in names and n not in {r["name"] for r in rows}:
                rows.append({"name": n, "stage": spec.get("stage"), "certainty": spec.get("certainty"), "approach": "",
                             "goal": str(x.get("goal_gap") or x.get("purpose") or ""), "done_test": str(x.get("completion_check") or ""),
                             "delivers": [], "informs": [], "inputs_from": []})
        return rows
'''),
    Edit("P63", "j2.py", r'''            if name in names and not rv:
                continue
''', r'''            if name in names and not rv:
                continue
            if self._inputs_first(w):      # P63 (D481): the validator refuses it unjudged; its makers come first
                continue
'''),
    Edit("P63", "j2.py", r'''                if sc and sc["score"] < gate:
''', r'''                if sc and sc["score"] < gate and sc.get("weakest") != "inputs":      # P63 (D481): another workflow makes a missing input
'''),
    Edit("P63", "j2.py", r''' + (f": {w['judge']['missing'][0]}" if w['judge'].get('missing') else "") + ")")
                      if (w.get("judge") or {}).get("ready") is False
''', r''' + (f": {w['judge']['missing'][0]}" if w['judge'].get('missing') else "") + ")"
                            + (self.INPUTS_FIRST if w['judge'].get('weakest') == "inputs" else ""))      # P63 (D481)
                      if (w.get("judge") or {}).get("ready") is False
                      else (f"the judge held it back for its inputs ({self._inputs_first(w)}) and it came back with no new "
                            "dependency" + self.INPUTS_FIRST) if self._inputs_first(w)      # P63 (D481)
'''),
    # ---- P64 (D482): the judge's rejections count toward the same failure twice, by workflow and weakest check
    Edit("P64", "j2.py", r'''    def _late_context(self, w):
''', r'''    def _gate_rejected(self, w, name, key):
        """A rejection by the judge (key: "judge", the weakest check, the plan's name of the workflow). P63 (D481): one on inputs
        is kept with the dependencies it had, so it comes back only with a new one (_inputs_first). P64 (D482): the second with
        the same key, in a row or not, is the same failure twice: no third proposal, the Requester is asked through Identity
        with the judge's own words (gate_twice, added to repeat_rejected by _register)."""
        if key[0] == "inputs_first":      # P64 amended (D483): sent back with no new dependency, it is the judge's inputs rejection again
            j, key = {"weakest": "inputs", "missing": [self._inputs_first(w)]}, ("judge", "inputs", self._plan_name(name))
        else:
            j = w.get("judge") or {}
        said = str((j.get("missing") or [f"its {j.get('weakest')} check falls short"])[0])
        if j.get("weakest") == "inputs" and w.get("judge"):
            self.__dict__.setdefault("lacks_inputs", {})[key[2]] = {"deps": [str(d) for d in w.get("dependencies") or []], "missing": said}
        counts, sig = self.__dict__.setdefault("gate_count", {}), json.dumps([list(key), "gate"])
        counts[sig] = counts.get(sig, 0) + 1
        now, last = getattr(self, "register_no", 0), self.__dict__.setdefault("gate_last", {})      # P64 amended (D483): the validator call
        if counts[sig] >= 2:
            self.__dict__.setdefault("gate_twice", []).append(
                (name, f"the judge held it back twice for the same reason, its {j.get('weakest')}: {said}", sig))
            if last.get(sig) != now - 1:
                self.__dict__.setdefault("gate_apart", set()).add(sig)
        last[sig] = now
        # P64 amended (D483): a backstop for renames: the third rejection in the stage with the same weakest check, whatever the names
        any_sig = json.dumps([["judge", j.get("weakest")], "gate_any"])
        counts[any_sig] = counts.get(any_sig, 0) + 1
        if counts[any_sig] >= 3:
            self.__dict__.setdefault("gate_twice", []).append(
                (name, f"the judge held back {counts[any_sig]} proposals of this stage for the same reason, their "
                       f"{j.get('weakest')}; the latest: {said}", any_sig))
            self.__dict__.setdefault("gate_apart", set()).add(any_sig)      # three of them: never all in a row

    def _late_context(self, w):
'''),
    # ---- P65 (D484): a real run's folder may be the folder that directly holds a path the brief or the charter names
    Edit("P65", "j2.py", r'''
def strings(x):
''', r'''
PATH_IN_TEXT = re.compile(r"(?<![\w.~/\\:-])~?/[^\s,;:)'\"`<>]+")      # P65 (D484): an absolute or ~ path, as a text writes it


def named_paths(text):
    """P65 (D484): every absolute or ~ path text names whole (named_whole), word for word, in order, once each. Syntax only:
    no word is read. P68 (D487): a quoted path, or a path with spaces that runs to a known file extension or the end of its
    line, is found too (spaced_paths)."""
    text = str(text or "")
    found = [(m.start(), m.group(0).rstrip(".!?")) for m in PATH_IN_TEXT.finditer(text)] + spaced_paths(text)      # P68 (D487)
    flat = squash(text)
    return list(dict.fromkeys(p for _, p in sorted(found) if p not in ("/", "~") and named_whole(p, flat)))


def real_run_named(f, source):
    """P65 (D484): a real run's folder (or a folder it reads) is named when source names it whole (D448), or names a path whose
    folder it is: the folder directly holding it, never one further up (run j2-20261202-155710-7341: /Users/disha/pulse-inputs
    was refused, though the brief named /Users/disha/pulse-inputs/all_departments_members.csv). The home folder, / and the
    rest stay refused by real_run_problems' next rule."""
    if any(named_whole(g, source) for g in {f, home_tilde(f)}) or work_folder_holds(f):      # P68 (D487): or the team's working folder
        return True
    me = squash(os.path.expanduser(f).rstrip("/") or "/")
    return any(squash(os.path.dirname(os.path.expanduser(p).rstrip("/"))) == me
               for s in ([source] if isinstance(source, str) else source) for p in named_paths(s))


def strings(x):
'''),
    # ---- P66 (D485): every absolute or ~ path of the brief is a charter fact, word for word
    Edit("P68", "j2.py", r'''def squash(t):
''', r'''# P68 (D487): a path with spaces, as a brief writes it ("/Users/disha/Documents/Sutra Pro/Pulse_slack_3"), and the team's
# working folder (run j2-20261202-155710-7341: the project folder was asked for, though it is pulse-slack-3's working folder)
QUOTED_PATH = re.compile(r"""(["'`])(~?/[^"'`\n]+?)\1""")
PATH_EXT = r"(?:csv|tsv|jsonl?|txt|md|py|sh|js|ts|html?|css|ya?ml|toml|ini|cfg|conf|env|log|sqlite3?|db|pdf|xlsx?|docx?|pptx?|png|jpe?g|gif|zip|pem)"
SPACED_PATH = re.compile(r"(?<![\w.~/\\:-])(?=(~?/[^\n\"'`<>]*?\." + PATH_EXT + r")(?!\w)|(~?/[^\n\"'`<>]*?)[ \t.!?]*$)",
                         re.M | re.I)


def spaced_paths(text):
    """P68 (D487): (position, path) of each path a text writes in quotes, or with a space in it that runs to a known file
    extension (PATH_EXT) or to the end of its line. Unquoted, a sentence that goes on (". ", ", ") is no path, and a last part
    with a space counts only when that path exists on this computer."""
    out = [(m.start(2), m.group(2).strip()) for m in QUOTED_PATH.finditer(text)]
    for m in SPACED_PATH.finditer(text):
        p = (m.group(1) or m.group(2) or "").rstrip(".!?")
        if " " not in p or re.search(r"[.,;:!?]\s", p):
            continue
        if " " in p.rstrip("/").rsplit("/", 1)[-1] and not os.path.exists(os.path.expanduser(p)):
            continue
        out.append((m.start(), p))
    return out


def work_folder_holds(f):
    """P68 (D487): f is the team's configured working folder (J2_WORK_FOLDER, set by the host: the team's folder, else the
    app's) or a folder inside it, so a real run may use it without the brief naming it. /, the home folder, the repo and
    the run folder stay refused by real_run_problems' next rule."""
    w = os.getenv("J2_WORK_FOLDER")
    if not (w and os.path.isabs(w) and isinstance(f, str) and f):
        return False
    p, w = os.path.realpath(os.path.expanduser(f)), os.path.realpath(w)
    return p == w or llm.inside(p, w)


def squash(t):
'''),
    Edit("P66", "j2.py", r'''        goal.pop("open_inputs", None)
''', r'''        self._path_facts(goal)      # P66 (D485)
        self._code_facts(goal)      # P81 (D503), P82 (D504): the Requester's choice of deliverable, this computer
        goal.pop("open_inputs", None)
'''),
    Edit("P66", "j2.py", r'''    def _item_rules(self, w):
''', r'''    def _path_facts(self, goal):
        """P66 (D485): every absolute or ~ path the brief names (named_paths), copied word for word into the charter's facts as
        {"fact": path, "kind": "path"}, once each, after Identity's own facts. Run j2-20261202-155710-7341: goal.json's facts
        held only the six email addresses, so the planner put the keys in credentials/ and .env."""
        have = {squash(f.get("fact") if isinstance(f, dict) else f) for f in goal.get("facts") or []}
        goal["facts"] = list(goal.get("facts") or []) + [{"fact": p, "kind": "path"} for p in named_paths(self.request)
                                                          if squash(p) not in have]

    def _item_rules(self, w):
'''),
    Edit("P66", "j2.py", r'''        return [f for f in goal.get("facts") or [] if not str(f or "").strip() or squash(f) not in src]
''', r'''        return [f for f in goal.get("facts") or [] if not str((f.get("fact") if isinstance(f, dict) else f) or "").strip()
                or squash(f.get("fact") if isinstance(f, dict) else f) not in src and not (isinstance(f, dict) and f.get("kind") in CODE_FACT_KINDS)]      # P66 (D485): a path fact is {"fact", "kind"}; P81, P82: code's own facts
'''),
    Edit("P66", "j2.py", r'''        charter = [str(f) for f in g.get("facts") or [] if str(f or "").strip()]
''', r'''        charter = [str(f.get("fact") if isinstance(f, dict) else f) for f in g.get("facts") or []
                   if str((f.get("fact") if isinstance(f, dict) else f) or "").strip()]      # P66 (D485)
'''),
    # ---- P67 (D486): a facts-present name the build itself has (a test, a file) is no invented fact
    Edit("P67", "j2.py", r'''                "date": bool(mine & set(g.get("date_rules") or []))}
''', r'''                "date": bool(mine & set(g.get("date_rules") or [])), "built": self._built_names()}      # P67 (D486)

    def _built_names(self):
        """P67 (D486): what is built, squashed: every file under the output folder by its path and its text (a test's name is
        in its file), and every done workflow's outputs. Run j2-20261202-155710-7341: W-20's corrected check named three tests
        of the build and was refused as "not found in the charter". Hidden folders, __pycache__ and node_modules are skipped."""
        root, out = self._out_dir(), []
        for d, dirs, fs in os.walk(root):
            dirs[:] = [x for x in dirs if not x.startswith(".") and x not in ("__pycache__", "node_modules")]
            for f in fs:
                p = os.path.join(d, f)
                out.append(os.path.relpath(p, root))
                try:
                    if os.path.getsize(p) <= 262144:      # ponytail: one read per check; cache by mtime if a big folder makes it slow
                        with open(p, encoding="utf-8", errors="ignore") as fh:
                            out.append(fh.read())
                except OSError:
                    pass
        out += [str(o) for x in self.workflows if x["status"] == "done" for o in x.get("outputs") or []]
        return squash(" ".join(out))
'''),
    Edit("P67", "j2.py", r'''            bad = [f for f in facts if not str(f or "").strip() or (squash(f) not in source and not own(f))]
''', r'''            # P67 (D486): a test or file name the build has (rules["built"], _built_names) is the build's, not a fact
            made = lambda f: bool(CODE_NAME.fullmatch(str(f).strip()) or re.fullmatch(r"[\w.-]+(?:/[\w.-]+)+", str(f).strip())) \
                and bool(re.search(r"(?<![\w.])" + re.escape(squash(f)) + r"(?!\w)", (rules or {}).get("built") or ""))
            bad = [f for f in facts if not str(f or "").strip() or (squash(f) not in source and not own(f) and not made(f))]
'''),
    # ---- P69 (D488): a real run that sends never sends without the Requester's yes at run time (reverses D452 for it only)
    Edit("P69", "j2.py", r'''def is_page(kind):
''', r'''# P69 (D488): a real run that can send outward. Pulse_slack_2's W-5 ran Pulse for real with send_digest: true; only the sandbox
# blocking the keys stopped a message (F-8, found by Audit after the build). A read-only real run keeps D452: no dry run, no question.
SEND_MARKS = ("chat.postMessage", "chat_postMessage", "smtplib", ".sendmail(", "send_message(", "messages().send(",
              "messages.send(", "hooks.slack.com", "webhook")      # ponytail: a fixed list; a program that posts another way is not seen by it
SEND_HOSTS = ("slack.com", "gmail.googleapis.com", "smtp.", "discord.com", "webhook")
DRY_RUN_FLAG, SEND_PREVIEW = "--dry-run", "send_preview.json"
CODE_SUFFIXES = (".py", ".js", ".mjs", ".ts", ".sh", ".rb")
CONFIG_SUFFIXES = (".json", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".env")
SEND_ON = re.compile(r'["\']?\b(\w*send\w*)["\']?\s*[:=]\s*["\']?(?:true|yes|on)\b', re.I)
REAL_RUN_SEND_RULE = ('\nREAL RUN THAT SENDS: the real_run also carries "sends": true when the script can post anything outward '
                      '(a Slack message, an email through Gmail or SMTP, a webhook), else "sends": false. Code first runs it with '
                      '--dry-run, shows the Requester what would go out and to whom, and runs the command as planned once, only '
                      'after the Requester says yes. A script that only reads says "sends": false and runs once, unasked.')
SCRIPT_SEND_RULE = (' A script that can post outward (Slack, Gmail, SMTP, a webhook) takes --dry-run: it then sends nothing and '
                    'writes send_preview.json in the folder it runs in, {"messages": [{"via": "slack"|"email"|"webhook", "to": '
                    '"<channel, address or host>"}]}, one entry per message it would send, never a message\'s text; --dry-run '
                    'wins over every other option. A config file it writes keeps sending off by default; the real run turns '
                    'sending on through its command or settings.')
PAUSES["send_approval"] = "the Requester's yes before a real run sends anything"      # P69 (D488)
DECISION_PAUSES += ("send_approval",)      # P69 (D488): the Requester decides
PAUSES["deliverable"] = "what this run should deliver"      # P81 (D503)
DECISION_PAUSES += ("deliverable",)      # P81 (D503): the Requester decides; Decide for me may pick the likely choice
CODE_FACT_KINDS = ("deliverable", "host")      # P81, P82: charter facts code writes, not copied from the brief


def _texts_under(dirs, suffixes):
    """P69 (D488): (relative path, text) of each file ending in one of `suffixes` under `dirs`: hidden folders, __pycache__,
    node_modules and virtual environments skipped, files over 256 KiB not read."""
    for root in dirs:
        if not (root and os.path.isdir(root)):
            continue
        for d, sub, fs in os.walk(root):
            sub[:] = [x for x in sub if not x.startswith(".") and x not in ("__pycache__", "node_modules", "venv", "env")]
            for f in fs:
                p = os.path.join(d, f)
                try:
                    if f.endswith(suffixes) and os.path.getsize(p) <= 262144:
                        with open(p, encoding="utf-8", errors="ignore") as fh:
                            yield os.path.relpath(p, root).replace(os.sep, "/"), fh.read()      # D559: one path form on every OS
                except OSError:
                    pass


def dry_flag(cmd):
    """P69 (D488): the command already runs as a dry run."""
    return any(re.fullmatch(r"--dry[-_]?run", str(x), re.I) for x in cmd or [])


def send_marks(rr, dirs):
    """P69 (D488): why a real run's program can post outward: the hosts it lists that send (SEND_HOSTS) and the SEND_MARKS in
    the code under `dirs`; D559: and each built schedule that sends (scheduled_sends). [] when none is seen."""
    hosts = [h for h in real_hosts(rr) if any(m in h.lower() for m in SEND_HOSTS)]
    return (hosts + sorted({m for _, t in _texts_under(dirs, CODE_SUFFIXES) for m in SEND_MARKS if m in t})
            + [f"{f} sends on a schedule" for f in scheduled_sends(dirs)])      # D559 (amends P69's text)


SCHEDULE_FILES = (".plist", ".timer", ".service", ".cron", "crontab", ".xml")      # D559: launchd, systemd, cron, Task Scheduler
SEND_ARG = re.compile(r"(?<![\w-])--send(?![\w-])")


def scheduled_sends(dirs):
    """D559 (amends P69's text): the built schedules under `dirs` (a launchd plist, a systemd unit, a crontab, a Task Scheduler
    file) whose command passes --send and no --dry-run: each time one fires it sends again, and nobody is asked then."""
    # ponytail: only a --send argument is seen; a scheduled program that sends with no such argument is caught by send_marks alone
    return sorted(f for f, t in _texts_under(dirs, SCHEDULE_FILES) if SEND_ARG.search(t) and not re.search(r"--dry[-_]?run", t, re.I))


def real_run_send_problems(rr, dirs):
    """P69 (D488): a real run says sends: true or false (absent is false). sends: false is refused when its program can post
    (send_marks: its hosts, or the code built so far) and its command has no --dry-run."""
    s = rr.get("sends")
    if s is not None and not isinstance(s, bool):
        return ["real_run sends must be true or false"]
    why = [] if s is True or dry_flag(rr.get("command")) else send_marks(rr, dirs)
    return [f"real_run runs a program that can post outward ({', '.join(why)}) but says sends: false: say sends: true (code then "
            "runs it with --dry-run first and asks the Requester before the live run)"] if why else []


def sends_on_in_configs(dirs):
    """P69 (D488): [(file, key)] of the built config files that turn sending on. A built config keeps sending off by default."""
    return [(f, m.group(1)) for f, t in _texts_under(dirs, CONFIG_SUFFIXES) for m in [SEND_ON.search(t)] if m]


def send_preview(folder):
    """P69 (D488): what a dry run says would go out, {(via, to): count}, from send_preview.json in its folder; None when the file
    is missing or not that shape. Only `via` and `to` are read, never a message's text."""
    try:
        with open(os.path.join(folder, SEND_PREVIEW), encoding="utf-8") as f:
            rows = json.load(f).get("messages")
    except (OSError, ValueError, AttributeError):
        return None
    if not isinstance(rows, list) or not all(isinstance(x, dict) and isinstance(x.get("to"), str) for x in rows):
        return None
    out = {}
    for x in rows:
        k = (str(x.get("via") or "message")[:40], x["to"][:200])
        out[k] = out.get(k, 0) + 1
    return out


def is_page(kind):
'''),
    Edit("P69", "j2.py", r'''    def _goal_done(self, r):
''', r'''    def _send_held(self, w, r):
        """P69 (D488; reverses D452 only for a real run that sends): a real run with sends: true, or one whose program can post
        (send_marks) and whose command has no --dry-run, never sends without the Requester's yes at run time. Its first
        execution is the dry run (the command with --dry-run); Identity then shows what would go out and to whom (counts and
        recipients from send_preview.json, never a message's text) and asks. After a yes the command runs as planned, once
        (_real_run_once); after a no it never runs and its items stay open. A built config that turns sending on, a program
        with no --dry-run, or a dry run that fails or says nothing goes back to the build. True when it paused, went back or
        was declined; False when the real run may run now. A read-only real run keeps D452: False, with no dry run."""
        rr, wid, out = w["real_run"], w["id"], self._out_dir()
        if not (rr.get("sends") is True or (not dry_flag(rr["command"]) and send_marks(rr, [out]))):
            return False
        said = self.__dict__.setdefault("send_answers", {}).get(wid)
        if said == "yes":
            return False
        if said == "no":
            self._send_declined(w)
            self._goal_done(r)
            return True
        if bad := sends_on_in_configs([out]):
            return self._real_run_back(w, f"{bad[0][0]} turns sending on ({bad[0][1]}): a built config keeps sending off by "
                                          "default, and the real run turns it on through its command or settings")
        if not any(DRY_RUN_FLAG in t for _, t in _texts_under([out], CODE_SUFFIXES)):
            return self._real_run_back(w, f"{wid}'s real run sends, so its program must take {DRY_RUN_FLAG}: it then sends "
                                          f"nothing and writes {SEND_PREVIEW} (who would get what, never the text)")
        folder = os.path.realpath(rr["folder"])
        try:
            os.remove(os.path.join(folder, SEND_PREVIEW))      # what this dry run says, not an older one
        except OSError:
            pass
        dry = list(rr["command"]) + [DRY_RUN_FLAG]
        res = real_run(out, {**rr, "command": dry}, builder_timeout())
        preview = send_preview(folder) if res.get("exit") == 0 else None
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "send_dry_run", "workflow": wid, "command": dry, "ran": res.get("ran"),
                                "exit": res.get("exit"), "evidence": res.get("evidence"),
                                "preview": [{"via": v, "to": t, "count": n} for (v, t), n in (preview or {}).items()],
                                "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
        self._event("code", "send_dry_run", f"{wid}: {res.get('evidence')}")
        if preview is None:
            return self._real_run_back(w, f"its dry run ({shlex.join(dry)}) " + (
                f"wrote no {SEND_PREVIEW} in the shape asked" if res.get("exit") == 0 else f"did not pass: {res.get('evidence')}"))
        total = sum(preview.values())
        lines = "; ".join(f"{n} to {t} ({v})" for (v, t), n in preview.items()) or "nothing"
        sched = scheduled_sends([out])      # D559 (amends P69's text): a built schedule that sends is asked as a recurring send
        once = (f"It also sets up {and_list(sched)}, which sends again each time it runs, without asking you again." if sched
                else "It runs for real once, only after your yes.")      # a schedule's sends are not once (at most 3 sentences)
        self._ask_user(f"{wid}'s real run sends outside Sutra. Its dry run sent nothing and says it would send {total} "
                       f"message{'s' if total != 1 else ''}: {lines}. {once}",
                       [{"question": f"Send {'them' if total != 1 else 'it'} for real now" + (", and on that schedule from now on?"
                                                                                               if sched else "?"),
                         "options": ["Yes, send now and on that schedule" if sched else "Yes, send them", "No, don't send"]}],
                       "send_approval", handoff={"send_approval": wid, "r": r})
        return True

    def _send_answer(self, h, q, answer):
        """P69 (D488): the Requester's answer to the send question: the first option, or an answer that starts with yes, is a
        yes; anything else is a no (nothing is sent on a doubt). Then the run goes on from _goal_done."""
        i = option_picked(q, answer) if ONLY_PICK.fullmatch(answer) else None
        yes = i == 0 if i is not None else bool(re.match(r"\s*yes\b", answer, re.I))
        self.__dict__.setdefault("send_answers", {})[h["send_approval"]] = "yes" if yes else "no"
        self._event("requester", "send_approval", f"{h['send_approval']}: {'yes' if yes else 'no'}")
        self._goal_done(h.get("r") or {})

    def _send_declined(self, w):
        """P69 (D488): the Requester said no: a real_run row that says it did not run, so it never runs; its items stay open."""
        why = "the Requester did not approve sending"
        self.real_run_why[w["id"]] = why
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "real_run", "workflow": w["id"], **w["real_run"], "ran": False, "exit": None,
                                "evidence": f"not run: {why}", "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"},
                               ensure_ascii=False) + "\n")
        self.post("system", f"{w['id']}'s real run was not run: you did not approve sending.")

    def _goal_done(self, r):
'''),
    # ---- P70 (D489, amends D424): a project step's own dollars are checked before every call, its credits stay its slice
    Edit("P81", "j2.py", r'''        r = j2_realization.plan_goal(goal, web=llm.tools_on(), log=lambda m: None, extra=note, types=types,''',
         r'''        r = self._deliverable_kept() or j2_realization.plan_goal(goal, web=llm.tools_on(), log=lambda m: None, extra=note, types=types,'''),
    Edit("P81", "j2.py", r'''    def _deliverables(self, said):
''', r'''    # ---- P81 (D503): when the brief does not say clearly what is delivered, Identity asks the Requester once, before the charter
    def _deliverable_kept(self):
        """P81 (D503): after the Requester's pick, the deliverables plan the question was about (no second planner call); else None."""
        if not self.__dict__.get("deliverable_pick"):
            return None
        kept = self.__dict__.get("deliverable_r")
        if kept is None:      # a resumed run: the plan is in deliverables.json
            try:
                with open(os.path.join(self.dir, "deliverables.json"), encoding="utf-8") as f:
                    kept = json.load(f)
            except (OSError, ValueError):
                return None
        return copy.deepcopy(kept)

    def _deliverable_ask(self, r):
        """P81 (D503): the planner said the brief does not clearly name what is delivered ("named": false) and named other types it
        could be: Identity asks the Requester, one question with the likely choice first. True when it asked. After the answer the
        pick is the plan's one deliverable. A start-page choice, a plan that named it, or no other type it could be asks nothing."""
        pick = self.__dict__.get("deliverable_pick")
        if pick:
            r["deliverables"] = [pick]
            return False
        plan = r.get("plan") if isinstance(r.get("plan"), dict) else {}
        if self.output or plan.get("named") is not False:
            return False
        known = [k for k in j2_types.names() if not self._doc_type(k)]
        likely = next((k for k in r.get("deliverables") or [] if k in known), None)
        alts = [k for k in dict.fromkeys(str(a) for a in j2_realization.lst(plan.get("alternatives"))) if k in known and k != likely][:3]
        if likely is None or not alts:
            return False
        self.deliverable_r = copy.deepcopy(r)
        choices = [likely] + alts
        why = next((str(d.get("why") or "").strip() for d in j2_realization.lst(plan.get("deliverables"))
                    if isinstance(d, dict) and d.get("type") == likely), "")
        self._ask_user(f"The brief doesn't say clearly what this run should deliver. My best reading is the "
                       f"{j2_types.info(likely)['label']}" + (f": {why}" if why else "") + ".",
                       [{"question": "What should this run deliver?",
                         "options": [f"{j2_types.info(k)['label']} ({k})" for k in choices]}],
                       "deliverable", handoff={"deliverable": choices})
        return True

    def _deliverable_answer(self, h, q, answer):
        """P81 (D503): the Requester's pick: an option's number, or a choice's label or type named in the answer. True when it is
        known; otherwise the question is asked again and False."""
        choices = [str(k) for k in h.get("deliverable") or []]
        i = option_picked(q, answer) if ONLY_PICK.fullmatch(answer) else None
        if i is None:
            low = answer.lower()
            i = next((n for n, k in enumerate(choices) if k.lower() in low or j2_types.info(k)["label"].lower() in low), None)
        if i is None or not 0 <= i < len(choices):
            self._ask_user("I couldn't tell which you chose.", [q], "deliverable", handoff=h)
            return False
        self.deliverable_pick = choices[i]
        self._event("identity", "deliverable", f"the Requester chose {choices[i]}")
        return True

    def _code_facts(self, goal):
        """P81 (D503), P82 (D504): the charter facts code writes, once each, after Identity's own: the deliverable the Requester
        chose, and this computer (host_facts; live runs only, so an offline run's prompts do not depend on the machine)."""
        have = {squash(f.get("fact") if isinstance(f, dict) else f) for f in goal.get("facts") or []}
        add = []
        if pick := self.__dict__.get("deliverable_pick"):
            add.append({"fact": f"The run delivers the {j2_types.info(pick)['label']} ({pick}): the Requester chose it",
                        "kind": "deliverable"})
        if not llm.MOCK:
            add += host_facts()
        goal["facts"] = list(goal.get("facts") or []) + [f for f in add if squash(f["fact"]) not in have]

    def _host_judge(self, batch):
        """P82 (D504): a workflow that uses a scheduler or tool this computer does not have (j2_realization.host_faults against the
        charter's host facts) is held back as the judge holds one below its gate, weakest "host": the validator refuses it with
        the reason, and the second time the Requester is asked (P64). With no host facts (an offline run) nothing is checked."""
        for w in batch:
            bad = j2_realization.host_faults({"workflows": [{**w, "name": w.get("name") or "?"}]}, self.goal or {})
            if bad:
                w["judge"] = {"score": 0.0, "weakest": "host", "missing": bad[:1], "rounds": [], "ready": False, "note": "host"}
        return batch

    def _deliverables(self, said):
'''),
    Edit("P82", "j2.py", r'''        batch = self._late_judge(norm(agreed))''',
         r'''        batch = self._host_judge(self._late_judge(norm(agreed)))      # P82 (D504)'''),
    Edit("P82", "j2.py", r'''PAUSES = {''', r'''def host_facts():
    """P82 (D504): this computer, as charter facts {"fact", "kind": "host"}: its system, the Python built programs run with (the
    interpreter environments are made with, runenv.interpreter) and the schedulers it has. Read by code at intake, never asked."""
    import platform
    system = platform.system()
    name = {"Darwin": "macOS", "Windows": "Windows", "Linux": "Linux"}.get(system, system or "an unknown system")
    release = (platform.mac_ver()[0] if system == "Darwin" else platform.release()) or ""
    py, _ = j2_runenv.interpreter()
    have = host_schedulers(system)
    return [{"fact": " ".join(x for x in ("This computer runs", name, release) if x) + f" ({platform.machine() or 'unknown'})",
             "kind": "host", "system": name},
            {"fact": f"Built programs run with Python {py['python_version']}" if py else
             "No Python 3.10 or later was found for built programs", "kind": "host"},
            {"fact": "Schedulers on this computer: " + (", ".join(have) or "none"), "kind": "host", "system": name, "schedulers": have}]


def host_schedulers(system):
    """P82 (D504): the schedulers a computer has: launchd on macOS, Task Scheduler on Windows, systemd where it is running, cron
    where crontab is on the PATH."""
    out = list({"Darwin": ["launchd"], "Windows": ["Task Scheduler"]}.get(system, []))
    if system == "Linux" and os.path.isdir("/run/systemd/system"):
        out.append("systemd")
    if system != "Windows" and shutil.which("crontab"):
        out.append("cron")
    return out


PAUSES = {'''),
    Edit("P82", "j2_realization.py", r'''def plan_faults(''', r'''# P82 (D504): a scheduler, or a tool of one system, and the words a plan uses for it. A tool is had when the charter's host
# facts list it (schedulers) or name its system. ponytail: words, not meaning; a plan that says "not systemd" is refused too.
HOST_TOOLS = {"launchd": ("launchd", "launchctl", "launchagents", "launchdaemons"),
              "cron": ("crontab", "cron job", "cron entry", "cron schedule"),
              "systemd": ("systemd", "systemctl"),
              "Task Scheduler": ("task scheduler", "schtasks", "taskschd"),
              "PowerShell": ("powershell", ".ps1")}
HOST_TOOL_SYSTEM = {"PowerShell": "Windows"}


def host_faults(p, goal):
    """P82 (D504): each workflow that uses a scheduler or tool the computer does not have, by the charter's host facts. [] when
    the charter has none (an offline run, a run from before P82)."""
    f = next((x for x in lst((goal or {}).get("facts")) if isinstance(x, dict) and x.get("kind") == "host"
              and isinstance(x.get("schedulers"), list)), None)
    if f is None:
        return []
    have = set(f["schedulers"]) | {t for t, s in HOST_TOOL_SYSTEM.items() if s == f.get("system")}
    out = []
    for w in lst((p or {}).get("workflows")):
        if not isinstance(w, dict):
            continue
        text = json.dumps({k: v for k, v in w.items() if k != "judge"}, ensure_ascii=False, default=str).lower()
        for tool, words in HOST_TOOLS.items():
            if tool not in have and any(x in text for x in words):
                out.append(f"workflow {w.get('name')}: it uses {tool}, which this computer does not have ({f.get('system')}; "
                           f"schedulers: {', '.join(f['schedulers']) or 'none'}): use one it has")
    return out


def plan_faults('''),
    Edit("P82", "j2_realization.py", r'''    out = []
    for k in ("factors", "unplaced", "stages", "workflows", "open_facts"):''', r'''    out = host_faults(p, goal)      # P82 (D504): a scheduler or tool the computer does not have
    for k in ("factors", "unplaced", "stages", "workflows", "open_facts"):'''),
    Edit("P83", "j2.py", r'''        last_user = next(m["text"] for m in reversed(self.chat) if m["who"] == "user")''',
         r'''        last_user = self.__dict__.pop("woke", None) or next(m["text"] for m in reversed(self.chat) if m["who"] == "user")      # P83, P84: a timer's words'''),
    Edit("P83", "j2.py", r'''DECISION_PAUSES = ("limit", "conflict", "ruling_budget", "send_confirm")    # the Requester decides; info/fact/question only inform
''', r'''DECISION_PAUSES = ("limit", "conflict", "ruling_budget", "send_confirm")    # the Requester decides; info/fact/question only inform
PAUSES["wait"] = "they said something they are doing is still going"      # P83 (D507)
AUTO_ASK.add("wait")      # P83 (D507): a wait asks nothing, so Decide for me never answers it
WAIT_MINUTES = float(os.getenv("J2_WAIT_MINUTES") or (0 if llm.MOCK else 60))      # P83 (D507): a wait's length; 0: until they write
REMIND_MINUTES = float(os.getenv("J2_REMIND_MINUTES") or (0 if llm.MOCK else 60))      # P84 (D508): an open question's reminder; 0: none
WAIT_FMT = ('"wait": bool (true only when the Requester says something they are doing themselves is still going, such as a run '
            'still running, and there is nothing new to check until they report: code then waits for their next message and '
            'nobody checks meanwhile; false otherwise), ')      # P83 (D507)
'''),
    Edit("P83", "j2.py", r'''                      + next_field(("audit", "adaptation"), "Audit to re-check the current site when the site needs no "''',
         r'''                      + WAIT_FMT + next_field(("audit", "adaptation"), "Audit to re-check the current site when the site needs no "'''),
    Edit("P83", "j2.py", r'''            nxt, note = self._pick("identity", r.get("next"), ("audit", "adaptation"), "adaptation")
        self._reply(r, nxt, note)
''', r'''            nxt, note = self._pick("identity", r.get("next"), ("audit", "adaptation"), "adaptation")
            if r.get("wait") is True:      # P83 (D507): what the Requester does is still going: wait for them, nobody checks
                return self._wait_for_requester(r, confirmed)
        self._reply(r, nxt, note)
'''),
    Edit("P83", "j2.py", r'''                  + ("Answer Identity's question above to continue." if self.paused else''',
         r'''                  + (("Write to us when it is done." if self.paused["kind"] == "wait" else      # P83 (D507)
                      "Answer Identity's question above to continue.") if self.paused else'''),
    Edit("P83", "j2.py", r'''    def set_auto(self, on):
''', r'''    # ---- P83 (D507), P84 (D508): a pause with a time ("until"), which the host's tick hands to wake
    def wake(self, now=None):
        """P83 (D507), P84 (D508): called by the host on each tick while the run waits; does nothing until the pause's time
        ("until") is up. A wait (P83) then goes back to Identity as if the Requester had written that nothing came. A question
        (P84) is reminded once; a fact question (J2.g) also lets the run go on with what does not need the answer, once per
        question (Identity hears "not yet": the facts stay to be confirmed and their items open); any other question keeps
        waiting. True when it did something."""
        p, now = self.paused, time.time() if now is None else now
        if not p or not p.get("until") or now < p["until"] or self.status == "running":
            return False
        if not self.lock.acquire(blocking=False):
            return False
        try:
            if self.paused is not p or self.status == "running":
                return False
            p["until"] = None
            if p["kind"] == "wait":
                self.post("system", f"No message from you in {WAIT_MINUTES:g} minutes, so the team looks again now.")
                self.woke = (f"(Code: no message from the Requester in {WAIT_MINUTES:g} minutes since they said it was "
                             "still going.)")
            else:
                key = json.dumps(p["questions"], sort_keys=True, ensure_ascii=False)
                went = self.__dict__.setdefault("went_on", set())
                go = p["kind"] == "fact" and key not in went
                self.post("identity", f"@Requester A reminder: the question above is still open after {REMIND_MINUTES:g} "
                          "minutes. " + ("Meanwhile the team goes on with the work that doesn't need your answer; what "
                                         "needs it stays open until you answer." if go else "The run waits for your answer."),
                          to_user=True, next="user")
                self._event("identity", "reminder", f"{p['kind']}: " + ("the run goes on" if go else "the run waits"))
                if not go:
                    return True
                went.add(key)
                self.woke = (f"Not yet (code: no answer after {REMIND_MINUTES:g} minutes). Go on with the work that does "
                             "not need it; what was asked stays to be confirmed.")
            self.status = "running"
            self._run_status()
            threading.Thread(target=self._run_safe, daemon=True).start()
            return True
        finally:
            self.lock.release()

    def _wait_for_requester(self, r, confirmed):
        """P83 (D507): the Requester said something they do is still going (a run still running): Identity's words go to them,
        and no agent takes a turn, so nobody checks meanwhile. The run waits for their next message, or WAIT_MINUTES (wake),
        and Identity then hears them again."""
        if r.get("to_requester"):
            self.post("identity", r["to_requester"], to_user=True, requester_only=True, audience="user")
        if confirmed:
            self.post("system", "Confirmed by the Requester: " + "; ".join(f"{t['criterion']} = {t['fact']}" for t in confirmed))
        self.paused = {"kind": "wait", "questions": [], "to": "identity", "handoff": {"kind": "requester_answered"},
                       "msg": self.chat[-1]["id"] if self.chat else None, "about": [],
                       **({"until": time.time() + WAIT_MINUTES * 60} if WAIT_MINUTES else {})}
        self._event("identity", "pause", "wait: until the Requester's next message", pause="wait")
        self.outcome = f"Paused: Identity is waiting on the Requester ({PAUSES['wait']})."
        self.turn = None

    def set_auto(self, on):
'''),
    Edit("P84", "j2.py", r'''        self._hook("message_posted", m, questions=self.paused["questions"])      # P8: post() left this message to us
''', r'''        self._hook("message_posted", m, questions=self.paused["questions"])      # P8: post() left this message to us
        if REMIND_MINUTES:      # P84 (D508): still open after REMIND_MINUTES, it is reminded (wake)
            self.paused["until"] = time.time() + REMIND_MINUTES * 60
'''),
    Edit("P85", "j2.py", r'''        elif dec == "grant" and granted_total(wfs) > remaining:
            dec, wfs, note = ("refuse", [], f"GRANT of {granted_total(wfs)} exceeds the remaining budget ({remaining}). "
                                            "Treated as REFUSE.")
''', r'''        elif dec == "grant" and granted_total(wfs) > remaining and not self._top_up(granted_total(wfs)):
            return self._over_budget(h, granted_total(wfs), remaining)      # P85 (D509): the Requester's call, not a refusal
'''),
    Edit("P85", "j2.py", r'''    def _per_item(self, table):
''', r'''    def _over_budget(self, h, need, have):
        """P85 (D509): Priority granted work that costs more than the budget left (and, in dollar mode, the dollars left do not
        fund it). Code says so with the numbers and Identity asks the Requester at once whether to raise the budget or stop
        (a limit that names the credits it needs); after a raise Priority is asked again with the same proposal. It was
        refused before (Treated as REFUSE), and Adaptation's cut-down retries came back as "the same problem came back twice"."""
        self._event("priority", "over_budget", f"needs {need} work credits, {have} left")
        self.post("system", f"Over budget: the granted work needs {need} work credits and the budget has {have} left. "
                            "You decide: raise the budget or stop.")
        return self._handoff("identity", kind="limit", out_of_budget=True, budget_needed=need - have,
                             reason=f"Out of budget: the granted work needs {need} work credits and the budget has {have} left.",
                             resume={"to": "priority", "handoff": {k: v for k, v in h.items() if k not in ("why", "answer", "asked")}})

    def _per_item(self, table):
'''),
    Edit("P86", "j2.py", r'''            items = [re.sub(r"[?.]$", "", q["question"].strip()) for q in questions]
            questions = [{"question": "Please send these: " + "; ".join(items) + "."}]
''', r'''            # P86 (D510): each question whole, on its own numbered line, keeping its question mark (each was cut and joined with ";")
            questions = [{"question": "Please send these:\n" + "\n".join(f"{i}. {q['question'].strip()}" for i, q in enumerate(questions, 1))}]
'''),
    Edit("P91", "j2.py", r'''        if pend := self._real_run_items(pending=True):
            audit["after_real_run"] = pend
''', r'''        if pend := self._real_run_items(pending=True) + self._real_data_waits(results, r.get("findings") or r.get("results") or []):      # P91 (D560)
            audit["after_real_run"] = pend
'''),
    Edit("P91", "j2.py", r'''        if self._real_run_next(r):             # step 7: a planned real run runs now, unasked (P46, D452)
            return
''', r'''        if self._real_run_next(r):             # step 7: a planned real run runs now, unasked (P46, D452)
            return
        if self._real_data_recheck():      # P91 (D560): what waited for the real runs is audited again on their output
            return
'''),
    Edit("P91", "j2.py", r'''    def _real_run_nums(self):
''', r'''    def _real_data_waits(self, results, findings):
        """P91 (D560): the done-when items (texts) Audit could not judge (BLOCKED_BY_EVIDENCE) because they can only be shown
        on the Requester's real data (its finding says needs_real_data), while a planned real run is still to come. They wait
        for it, as the items it checks do (after_real_run, which workable leaves out), so it can start: it waited for them,
        and they for its output, so neither came (Pulse_slack_4: HANDOFF's real example, the taxonomy from the real data).
        A failing item that is not BLOCKED, or with no real run to come, blocks as before. Code reads only the fields."""
        if not self._real_run_items(pending=True, own=True):
            return []
        said = {as_int(f.get("item")) for f in findings if isinstance(f, dict) and f.get("needs_real_data") is True}
        return [x["criterion"] for x in results
                if not x.get("pass") and x.get("verdict") == "BLOCKED_BY_EVIDENCE" and as_int(x.get("item")) in said]

    def _real_data_recheck(self):
        """P91 (D560): once no planned real run is to come, the items that waited for them (_real_data_waits: in the last
        audit's after_real_run, checked by no real run) stop waiting and Audit judges the work again, now with the real
        runs' output. True when it handed the run to Audit."""
        last = self.audits[-1] if self.audits else {}
        checked = set(self._real_run_items(own=True))
        waits = [t for t in last.get("after_real_run") or [] if t not in checked]
        if not waits or self._real_run_items(pending=True, own=True):
            return False
        last["after_real_run"] = [t for t in last["after_real_run"] if t not in waits]
        self._save_audits()
        self.post("system", f"The real runs have run. {len(waits)} done-when item{'s' if len(waits) != 1 else ''} that needed "
                            "their real data " + ("is" if len(waits) == 1 else "are") + " audited again, on their output.")
        self._handoff("audit", kind="audit")
        return True

    def _real_run_nums(self):
'''),
    Edit("P93", "j2.py", r'''def and_list(xs):
''', r'''PRODUCT_FILES_MAX = 300      # P93 (D562): a folder with a browser download in it lists this many, then says how many more
PRODUCT_FILES_SKIP = ("node_modules", "__pycache__", "venv", "env")      # and every hidden folder (.venv, .cache)


def product_files(folder, limit=PRODUCT_FILES_MAX):
    """P93 (D562): (["path (size)", ...], how many more) of the files under the product folder, sorted, paths from inside it:
    never a file's text. Hidden files and folders, node_modules, __pycache__ and virtual environments are skipped."""
    rows = []
    for d, sub, fs in os.walk(folder or ""):
        sub[:] = sorted(x for x in sub if not x.startswith(".") and x not in PRODUCT_FILES_SKIP)
        for f in sorted(x for x in fs if not x.startswith(".")):
            try:
                n = os.path.getsize(os.path.join(d, f))
            except OSError:
                continue
            size = f"{n} B" if n < 1024 else f"{n / 1024:.1f} KB" if n < 1024 ** 2 else f"{n / 1024 ** 2:.1f} MB"
            rows.append(f"{os.path.relpath(os.path.join(d, f), folder)} ({size})")
    return rows[:limit], max(0, len(rows) - limit)


def product_files_text(folder, limit=PRODUCT_FILES_MAX, judge=False):
    """P93 (D562): the product folder's files as Adaptation, Coordination and the plan judge read them ("" when none). Code
    lists them, so an agent never says it checked the folder when it did not, and the judge counts what is already built."""
    rows, more = product_files(folder, limit)
    if not rows:
        return ""
    return ("\n\nALREADY IN THE PRODUCT FOLDER (listed by code: paths from inside the folder and sizes; already there, not made "
            "by a listed workflow; the folder you run in is not this folder, so a search there finds none of them):\n" + "\n".join(f"- {x}" for x in rows) + (f"\n{more} more not shown." if more else "")
            + ("\nFor I1, a file listed here is available to every workflow. Answer I1 no for it only when the plan changes "
               "that file and no workflow in inputs_from makes the new version." if judge else ""))


def and_list(xs):
'''),
    Edit("P93", "j2.py", r'''        return f"STATE:\n{self.state(fn)}\n\nCHAT:\n{self.chat_view()}"
''', r'''        return f"STATE:\n{self.state(fn)}\n\nCHAT:\n{self.chat_view()}" + (
            product_files_text(self._out_dir()) if fn in ("adaptation", "coordination") else "")      # P93 (D562)
'''),
    Edit("P93", "j2.py", r'''                sc = j2_change.judged(s, self.goal, jplan, checklist, mock, [name]).get(name)
''', r'''                jgoal = {**self.goal, "product_files": product_files_text(self._out_dir(), judge=True)}      # P93 (D562)
                sc = j2_change.judged(s, jgoal, jplan, checklist, mock, [name]).get(name)
'''),
    Edit("P93", "j2.py", r'''                        again = j2_change.judged(s, self.goal, better, checklist, mock, [name],
''', r'''                        again = j2_change.judged(s, jgoal, better, checklist, mock, [name],      # P93 (D562)
'''),
    Edit("P93", "j2_realization.py", r'''            f"QUESTIONS, per workflow (answer every id):\n{json.dumps(qs, ensure_ascii=False)}{rev}\n\n"
''', r'''            f"QUESTIONS, per workflow (answer every id):\n{json.dumps(qs, ensure_ascii=False)}{rev}"
            f"{goal.get('product_files') or ''}\n\n"      # P93 (D562): the product folder's files, from j2.py
'''),
    Edit("P94", "j2.py", r'''        done = set().union(*(keys(x) for x in every if x["status"] == "done"))
        deps = lambda w: [str(d) for d in w.get("dependencies") or []]
        return [{"id": w["id"], "name": w.get("name"), "status": w["status"], "dependencies": deps(w),
                 "waits_for": [d for d in deps(w) if d in known and d not in done],
                 "unknown_dependencies": [d for d in deps(w) if d not in known],
                 "writes": {k: w[k] for k in ("outputs", "section", "sections") if w.get(k)}} for w in todo]
''', r'''        done = set().union(*(keys(x) for x in every if x["status"] == "done"))
        # P94 (D563): a name only failed or superseded workflows carry never becomes done: waiting for it held its fix forever.
        # A parked one (P52, D468: left unbuilt on purpose) still counts, so what needs it is left with it (_park)
        live = set().union(*(keys(x) for x in every if x["status"] not in ("failed", "superseded") or self._is_parked(x))) if every else set()
        deps = lambda w: [str(d) for d in w.get("dependencies") or []]
        failed = lambda w: [d for d in deps(w) if d in known and d not in done and d not in live]
        return [{"id": w["id"], "name": w.get("name"), "status": w["status"], "dependencies": deps(w),
                 "waits_for": [d for d in deps(w) if d in known and d not in done and d not in failed(w)],
                 "unknown_dependencies": [d for d in deps(w) if d not in known],
                 **({"failed_dependencies": failed(w)} if failed(w) else {}),      # P94 (D563): only on a row that has one
                 "writes": {k: w[k] for k in ("outputs", "section", "sections") if w.get(k)}} for w in todo]
'''),
    Edit("P94", "j2.py", r'''                          f"REGISTERED AND WAITING (waits_for: its dependencies not done yet; unknown_dependencies: "
                          f"names no workflow of this run, never blocks; writes: what it writes): {json.dumps(rows, ensure_ascii=False)}\nDONE OR FAILED: "
''', r'''                          f"REGISTERED AND WAITING (waits_for: its dependencies not done yet; unknown_dependencies: "
                          f"names no workflow of this run, never blocks; " + ("failed_dependencies: failed workflows it named, "
                          "which never finish, so they never block: what they built is in the product folder or not there; "
                          if any(r.get("failed_dependencies") for r in rows) else "") +      # P94 (D563)
                          f"writes: what it writes): {json.dumps(rows, ensure_ascii=False)}\nDONE OR FAILED: "
'''),
    Edit("P70", "j2.py", r'''BARGAIN_MINUTES = ''', r'''STEP_USD = float(os.environ["J2_STEP_USD"]) if os.getenv("J2_STEP_USD") else None      # P70 (D489): a project step's dollars (D381), held by P51's gate before every call; its credits stay its slice (D320), not dollar mode
BARGAIN_MINUTES = '''),
    # ---- P92 (D561): the folder a program was built in is read-only when it runs for real or dry (the sandbox writes only the
    # plan's folder); the planner is told, and a write refused there is named in the evidence, whose program line was cut
    Edit("P92", "j2.py", r'''SANDBOX_DENY_WRITE = ("/tmp/claude", "/private/tmp/claude")
''', r'''SANDBOX_DENY_WRITE = ("/tmp/claude", "/private/tmp/claude")
DENIED_WRITE = re.compile(r"(?:not permitted|permission denied|read-only file system)[:,]?\s*(?:open\s+)?'([^']+)'", re.I)


def built_folder_write(output, out_dir):
    """P92 (D561): the first file inside the built folder `out_dir` (a real path) that a run was refused, relative ("" when
    none). A real run and a dry run write only their plan's folder, so a program that writes beside itself fails there."""
    for m in DENIED_WRITE.finditer(output or ""):
        p = os.path.realpath(m.group(1))
        if p.startswith(out_dir + os.sep):
            return os.path.relpath(p, out_dir).replace(os.sep, "/")
    return ""
'''),
    Edit("P92", "j2.py", r'''        where = f"in the sandbox, writing only {folder}" if cmd else "without a sandbox"
        return {"ran": True, "exit": p.returncode,''', r'''        where = f"in the sandbox, writing only {folder}" if cmd else "without a sandbox"
        if p.returncode and (w := built_folder_write(out, out_dir)):      # P92 (D561): said, never cut off
            last = f"could not write {w}: the folder it was built in is read-only when it runs; write under its working directory"
        return {"ran": True, "exit": p.returncode,'''),
    # ---- P96 (D571): a sandboxed program is launched by llm.sandbox_launch; the files a Windows launch makes are removed with the settings file
    Edit("P96", "j2.py", r'''    fd, conf = tempfile.mkstemp(prefix=".realrun-", suffix=".json", dir=os.path.dirname(out_dir))
    t0 = time.time()
''', r'''    fd, conf = tempfile.mkstemp(prefix=".realrun-", suffix=".json", dir=os.path.dirname(out_dir))
    t0, sidecars = time.time(), []      # P96 (D571): the files a Windows launch makes beside the settings file
'''),
    Edit("P96", "j2.py", r'''    finally:
        os.unlink(conf)
''', r'''    finally:
        os.unlink(conf)
        for x in sidecars:      # P96 (D571)
            if os.path.exists(x):
                os.unlink(x)
'''),
    Edit("P96", "j2.py", r'''    fd, conf = tempfile.mkstemp(prefix=".rerun-", suffix=".json", dir=parent)
    t0 = time.time()
''', r'''    fd, conf = tempfile.mkstemp(prefix=".rerun-", suffix=".json", dir=parent)
    t0, sidecars = time.time(), []      # P96 (D571)
'''),
    Edit("P96", "j2.py", r'''    finally:
        shutil.rmtree(copy, ignore_errors=True)
        try:
            os.remove(conf)
        except OSError:
            pass
''', r'''    finally:
        shutil.rmtree(copy, ignore_errors=True)
        for x in [conf, *sidecars]:      # P96 (D571)
            try:
                os.remove(x)
            except OSError:
                pass
'''),
    Edit("P92", "artifacts/real_run.md", r''' Never plan a real run the brief does not ask for.''',
         r''' When it runs, the folder it was built in is read-only: the script writes only under "folder", taking each output path from there or from its arguments, never from its own file's location. Never plan a real run the brief does not ask for.'''),
    # ---- P95 (D565): a one-shot that kept its Claude session (the engine setting `keep_sessions`) names it in its row, as a builder's row does
    Edit("P95", "j2.py", r'''               **({"tools": tools} if tools else {}),
''', r'''               **({"tools": tools} if tools else {"tools": kept} if (kept := llm.kept_session(meta)) else {}),      # P95 (D565): a one-shot that kept its Claude session names it (`session`, `cwd`), as a builder's row does
'''),
    Edit("P98", "j2_types.py", r'''TEXTS = {"intake": "intake", "charter_format": "charter_fmt", "atom_rules": "atom_rules"}      # field -> OUTPUTS key
''', r'''TEXTS = {"intake": "intake", "charter_format": "charter_fmt", "atom_rules": "atom_rules"}      # field -> OUTPUTS key
# P98 (D572): the parts a type must carry to load. A form may give them (document, agent, notes) or leave them to the type (page:
# only website carries them). A new type of a form that leaves them is given a copy of each from a complete type of that form in
# types.json, and a saved one that lacks them is mended the same way, once (`_mend`). None, "", [] and {} are a missing part.
BORROW = ("workflow", "cost", "conditions", "rubric", "done", "intake", "charter_format")
EMPTY = (None, "", [], {})
REPAIR_LOCK_WAIT_S = 2.0      # P98: the most a read that mends the store waits for its lock; busy, it serves the mended types unsaved
'''),
    Edit("P98", "j2_types.py", r'''        taken, local, refused = {t.get("name") for t in d["types"]}, [], []
        for t in _read_local():
''', r'''        mended, refused = _mend(d)      # P98 (D572): a local type that lacks parts is filled in (the store saved once); one that cannot be is refused
        key = _stamp(p) + _stamp(LOCAL_TYPES_PATH)      # the mend may have saved the store
        taken, local = {t.get("name") for t in d["types"]}, []
        for t in mended:
'''),
    Edit("P98", "j2_types.py", r'''def refused(path=None):
    """Why each refused local type was left out ([] when none)."""
''', r'''import threading      # P98: here, beside what uses it (P17's imports are one edit)

REPAIRED = []      # P98: what `_mend` filled in that no run has said yet ({"text", "event"}); `take_repairs` hands each out once
_SAID = set()      # P98: the types already said in this process
_NOTES = threading.Lock()


class _Lock:
    """P98 (D572): the exclusive lock on <store>/.lock that P17's `create` takes (oslayer.try_lock), as a `with`, for the mend that
    saves the store. Not got in `wait` seconds: ValueError (the mend then serves the types unsaved and tries again at the next read)."""

    def __init__(self, wait):
        self.wait, self.fd = wait, None

    def __enter__(self):
        os.makedirs(os.path.dirname(LOCAL_TYPES_PATH), exist_ok=True)
        fd = os.open(os.path.join(os.path.dirname(LOCAL_TYPES_PATH), ".lock"), os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
        deadline = time.monotonic() + self.wait
        while not oslayer.try_lock(fd):
            if time.monotonic() >= deadline:
                os.close(fd)
                raise ValueError(f"the local type store is locked by another run (waited {self.wait:g} s)") from None
            time.sleep(0.05)
        self.fd = fd
        return self

    def __exit__(self, *exc):
        try:
            oslayer.unlock(self.fd)
        finally:
            os.close(self.fd)


def _copy(v):
    return json.loads(json.dumps(v))


def _combine(entry, form, d):
    """P98 (D572): `entry` with its form's data under it, as `_merged` makes it before any placeholder is filled. No file is read
    and `_read_types` is not asked, so a mend can use it while the types are still being read."""
    bt = {k: v for k, v in (d.get("builder_tools") or {}).items() if k in ("tools", "allow")}
    out = {**bt, **{k: v for k, v in form.items() if k not in ("workflow", "cost")}, **entry}
    for k in ("workflow", "cost"):
        own = entry.get(k)
        out[k] = {**(form.get(k) or {}), **(own if isinstance(own, dict) else {})}
    return out


def _gaps(m):
    """P98 (D572): what the combined entry `m` lacks of the parts a type must carry, by name: each of BORROW that is empty, and the
    keys inside cost and workflow that the engine reads without a default ("cost.card"; "cost.parts", whole numbers, unless the
    form is a document's; "cost.item_parts", each with a part; "workflow.template"; "workflow.refs", a valid pattern)."""
    out = [k for k in BORROW if m.get(k) in EMPTY]
    cost, wf = m.get("cost"), m.get("workflow")
    if cost not in EMPTY:
        text = lambda v: isinstance(v, str) and bool(v)
        if not (isinstance(cost, dict) and text(cost.get("card"))):
            out.append("cost.card")
        parts = cost.get("parts") if isinstance(cost, dict) else None
        if m.get("form") != "document" and not (isinstance(parts, dict) and all(
                isinstance(n, int) and not isinstance(n, bool) and n >= 0 for n in parts.values())):
            out.append("cost.parts")
        items = cost.get("item_parts") if isinstance(cost, dict) else None
        if items not in EMPTY and not (isinstance(items, list) and all(isinstance(x, dict) and text(x.get("part")) for x in items)):
            out.append("cost.item_parts")
    if wf not in EMPTY:
        out += [f"workflow.{k}" for k in ("template", "refs") if not (isinstance(wf, dict) and isinstance(wf.get(k), str) and wf[k])]
        if "workflow.refs" not in out:
            try:
                re.compile(wf["refs"])
            except re.error:
                out.append("workflow.refs")
    return out


def _donor(d, form):
    """P98 (D572): (name, combined entry) of the first type of types.json itself (not a local or a host type) of this form that
    lacks none of the parts (website, for the page form); (None, None) when there is none."""
    fs = d.get("forms") or {}
    for t in d["types"]:
        if t.get("kind") == "type" and t.get("form") == form and not t.get("local") and not t.get("host") and isinstance(fs.get(form), dict):
            m = _combine(t, fs[form], d)
            if not _gaps(m):
                return t["name"], m
    return None, None


def _fill(entry, m, d):
    """P98 (D572): (entry with each part `m` lacks copied in from the donor of its form, those parts, the donor's name). A part that
    is only partly there keeps the keys that are sound and takes the rest. ValueError, the plain reason, when no type of the form
    is complete to copy from."""
    gaps = _gaps(m)
    parts = [k for k in BORROW if k in {g.split(".")[0] for g in gaps}]
    if not parts:
        return entry, [], None
    src, donor = _donor(d, m.get("form"))
    if donor is None:
        raise ValueError(f"it lacks {', '.join(gaps)}, and no type of the {m.get('form')} form in {os.path.basename(TYPES_PATH)} has them all, "
                         "so there is nothing to fill them in from")
    out = dict(entry)
    for k in parts:
        if k in ("workflow", "cost"):
            kept = {a: b for a, b in m[k].items() if f"{k}.{a}" not in gaps} if isinstance(m.get(k), dict) else {}
            out[k] = {**_copy(donor[k]), **_copy(kept)}
        else:
            out[k] = _copy(donor[k])
    return out, parts, src


def _plain(name, label, form, practice):
    """P98: the entry of a new type of a form without a section template (its form gives the rest): what `_create` saves."""
    return {"name": name, "kind": "type", "label": str(label).strip(), "tag": str(label).strip(), "color": "--other",
            "form": form, "deliverable": True, "triggers": [], "groups": [], "depends_on": [], "made_by": "adaptation",
            **({"recommended_practice": True} if practice else {})}


def _complete(entry, path=None):
    """P98 (D572): (a new type's entry with every part it and its form lack copied in from a complete type of its form, those
    parts, the type they came from), proved by a throwaway `load` of the finished entry before anything is written. ValueError,
    with the plain reason, when it cannot be made complete."""
    d = _read_types(path)
    name = entry["name"]
    entry, parts, src = _fill(entry, _combine(entry, d["forms"][entry["form"]], d), d)
    try:
        _check(name, _merged(name, path, entry))
    except ValueError as e:
        why, head = str(e), f"{name}: "
        raise ValueError(why[len(head):] if why.startswith(head) else why) from None
    return entry, parts, src


def _mending(raw, d):
    """P98 (D572): the saved local types `raw` against types.json `d`: ([the types to use], [why some are refused], {index: (the
    entry filled in, its parts, the donor)}). Nothing is written and no file is read. A type whose form types.json does not have,
    or that has no complete type of its form to copy from, is refused; a complete one is used as it is."""
    fs = d.get("forms") or {}
    use, refused, mended = [], [], {}
    for i, t in enumerate(raw):
        if not isinstance(t, dict):
            refused.append(f"local type {i + 1} refused: it is not an object (in {os.path.basename(LOCAL_TYPES_PATH)})")
            continue
        form = fs.get(t.get("form")) if isinstance(t.get("form"), str) and not t["form"].startswith("_") else None
        if not isinstance(form, dict):
            refused.append(f"local type {t.get('name')} refused: its form {t.get('form')!r} is not one of the forms of "
                           f"{os.path.basename(TYPES_PATH)} ({', '.join(k for k, v in fs.items() if isinstance(v, dict) and not k.startswith('_'))}), "
                           "so nothing can be filled in for it")
            continue
        try:
            fixed, parts, src = _fill(t, _combine(t, form, d), d)
        except ValueError as e:
            refused.append(f"local type {t.get('name')} refused: {e}")
            continue
        if parts:
            mended[i] = (fixed, parts, src)
        use.append(fixed)
    return use, refused, mended


def _mend(d):
    """P98 (D572): (the local types to use, why some were refused). A local type that lacks parts is filled in from website's (a
    complete type of its form) and the store is rewritten once, under its lock, as `create` writes it (a temp file, a replace), so
    the next read, here or in another process, finds nothing to do; each is a note for the run that meets it (`take_repairs`). The
    store is not touched when every type is whole, and types.json never. A store that cannot be locked or written is used as it
    is, the mended types unsaved."""
    use, refused, mended = _mending(_read_local(), d)
    if mended:
        try:
            with _Lock(REPAIR_LOCK_WAIT_S):
                raw = _read_local()      # what another run left meanwhile
                use, refused, mended = _mending(raw, d)
                if mended:
                    _write_local([mended[i][0] if i in mended else t for i, t in enumerate(raw)])
        except (OSError, ValueError) as e:
            print(f"j2_types: the mended local types could not be saved ({type(e).__name__}: {e})", file=sys.stderr)
        with _NOTES:
            for fixed, parts, src in mended.values():
                if fixed.get("name") not in _SAID:
                    _SAID.add(fixed.get("name"))
                    REPAIRED.append({"text": f"The type {fixed.get('name')} was missing parts; they were filled in from {src}.",
                                     "event": f"{fixed.get('name')}: {', '.join(parts)} filled in from {src}"})
    return use, refused


def take_repairs():
    """P98 (D572): the notes of what `_mend` filled in that no run has said yet, [{"text", "event"}], each handed out once: the run
    that meets one says it in the chat and records the event."""
    with _NOTES:
        out, REPAIRED[:] = list(REPAIRED), []
    return out


def _recorded_workflow(form, path=None):
    """P98 (D572): the workflow of a type a run recorded whose form gives none (a page): that of the first complete type of its
    form (website's), else one that lists no workflow of the run, so its artifact views open instead of failing on a missing key."""
    _, donor = _donor(_read_types(path), form)
    return _copy(donor["workflow"]) if donor else {"template": form, "refs": "(?!)"}


def refused(path=None):
    """Why each refused local type was left out ([] when none)."""
'''),
    Edit("P98", "j2_types.py", r'''def _merged(name, path=None):
    """A type's entry with its form's defaults filled in ({name}, {label}, {noun} and {sections} from the type)."""
    d = _read_types(path)
    entry = next((t for t in d["types"] if t.get("name") == name and t.get("kind") == "type"), None)
''', r'''def _merged(name, path=None, entry=None):
    """A type's entry with its form's defaults filled in ({name}, {label}, {noun} and {sections} from the type). P98: `entry` is a
    candidate that is not saved yet (what `_complete` proves)."""
    d = _read_types(path)
    entry = entry or next((t for t in d["types"] if t.get("name") == name and t.get("kind") == "type"), None)
'''),
    Edit("P98", "j2_types.py", r'''        out[k] = {"name": k, "kind": "type", "label": label, "tag": label, "color": "--other", "form": a["form"],
                  "file": str(fs[a["form"]].get("file") or "").replace("{name}", k), "deliverable": True, "triggers": [],
                  "groups": [], "depends_on": [], "recorded": True}
''', r'''        out[k] = {"name": k, "kind": "type", "label": label, "tag": label, "color": "--other", "form": a["form"],
                  "file": str(fs[a["form"]].get("file") or "").replace("{name}", k), "deliverable": True, "triggers": [],
                  "groups": [], "depends_on": [], "recorded": True,
                  **({} if fs[a["form"]].get("workflow") else {"workflow": _recorded_workflow(a["form"], path)})}      # P98 (D572)
'''),
    Edit("P98", "j2_types.py", r'''def load(name, path=None):
    entry = _merged(name, path)
    fill = entry.pop("_fill")
''', r'''def load(name, path=None):
    return _check(name, _merged(name, path))      # P98 (D572): the checks are `_check`, so a candidate that is not saved yet can be proved


def _check(name, entry):
    fill = entry.pop("_fill")
'''),
    Edit("P98", "j2_types.py", r'''    if bad:
        raise ValueError(f"{name}: missing {', '.join(bad)}")
''', r'''    bad += [k for k in NEEDED + (() if doc else ("file",)) if k not in bad and entry.get(k) in EMPTY]      # P98 (D572): an empty object is a
    bad += [g for g in _gaps(entry) if "." in g]      # missing part too, and so is a key inside cost or workflow that is read later without a default
    if bad:
        raise ValueError(f"{name}: missing {', '.join(bad)}")
'''),
    Edit("P98", "j2_types.py", r'''    if not fs[form].get("template"):      # a form without sections: its file and folder come from the form
        return out + ([f"recommended_practice {practice!r} must be true or false"]
                      if practice is not None and not isinstance(practice, bool) else [])
''', r'''    if not fs[form].get("template"):      # a form without sections: its file and folder come from the form
        out += ([f"recommended_practice {practice!r} must be true or false"]
                if practice is not None and not isinstance(practice, bool) else [])
        if not out:      # P98 (D572): the parts the form leaves out are copied in and the finished type loaded, or it is not made
            try:
                _complete(_plain(name, label, form, practice), path)
            except ValueError as e:
                out.append(str(e))
        return out
'''),
    Edit("P98", "j2_types.py", r'''        entry = {"name": name, "kind": "type", "label": str(label).strip(), "tag": str(label).strip(), "color": "--other",
                 "form": form, "deliverable": True, "triggers": [], "groups": [], "depends_on": [], "made_by": "adaptation",
                 **({"recommended_practice": True} if practice else {})}
        _write_local(_read_local() + [entry])
''', r'''        entry = _complete(_plain(name, label, form, practice), path)[0]      # P98 (D572): the parts the form leaves out, copied in and proved
        _write_local(_read_local() + [entry])
'''),
    Edit("P98", "j2.py", r'''        types = j2_realization.type_list()
        goal = {"statement": " ".join(str(t or "") for t in said if t), "brief": True}
''', r'''        types = j2_realization.type_list()
        for note in j2_types.take_repairs():      # P98 (D572): a saved type that lacked parts was filled in; the run that meets it says so once
            self._event("adaptation", "type_repaired", note["event"])
            self.post("system", note["text"])
        goal = {"statement": " ".join(str(t or "") for t in said if t), "brief": True}
'''),
    # ---- P104 (D583, bug B-0008): the no-errors gate is a page's. It rewrote any item that names JavaScript errors into GATE_TEXT and
    # gave it the render check, whatever the output; a folder or a document has no render check (_turn_audit gives it an empty one), so
    # the item could never pass and Identity's own check for it (a test file, say) was thrown away.
    Edit("P104", "j2.py", r'''        goal["done_when"] = [GATE_TEXT if NO_ERRORS_GATE.search(str(c)) else
''', r'''        goal["done_when"] = [GATE_TEXT if not (self.doc or self.folder) and NO_ERRORS_GATE.search(str(c)) else      # P104 (D583): a page's gate
'''),
    # ---- P105 (D583, bug B-0008): the test file the charter names is among the files Audit gets first when its input is over the limit.
    # The helper sits beside charter_list; its one call is inside P58's _audit_text (amended in place: no edit splits an earlier one)
    Edit("P105", "j2.py", r'''def folder_text(folder, limit=2_000_000):
''', r'''def charter_test(goal, conditions):
    """P105 (D583): the test file the charter names for the folder's own test condition (the condition whose check is "test-passed"),
    read as _folder_condition reads it: the first entry of the charter field that condition names; "" when it names none."""
    for c in conditions:
        if c.get("check") == "test-passed":
            return (charter_list(goal, c.get("charter_field")) or [""])[0]
    return ""


def folder_text(folder, limit=2_000_000):
'''),
    # ---- P106 (D593, SUT-58): a real run may name any python when the form's runner is a python (the run swaps it for the environment's
    # python, run_command and runenv.is_python), but the python it names must be on this computer
    Over("P106", "j2.py", r'''def real_run_problems(rr, source, runner, run_dir, at_fields=None):
''', r'''def program_here(word):
    """P106 (D593; review fix): `word` is a python this computer has: a bare name found on PATH, or an absolute path to an executable file, and
    what it resolves to (a link followed) is still named like a python (is_python, P80's one test). A relative path with a folder in it is
    neither: it would mean the engine's folder now and the run's folder later."""
    if os.path.isabs(word):
        found = word if os.path.isfile(word) and os.access(word, os.X_OK) else None
    else:
        found = shutil.which(word) if os.path.basename(word) == word else None
    return bool(found) and is_python([os.path.realpath(found)])


def real_run_problems(rr, source, runner, run_dir, at_fields=None):
'''),
    Edit("P106", "j2.py", r'''    elif cmd[0] != runner[0]:
        out.append(f"real_run command must start with {runner[0]} (the form's runner), not {cmd[0]!r}")
''', r'''    elif cmd[0] != runner[0] and not (is_python([runner[0]]) and is_python(cmd)):      # P106 (D593): any python (P80's own test)
        out.append(f"real_run command must start with {runner[0]} (the form's runner), not {cmd[0]!r}")
    elif cmd[0] != runner[0] and not program_here(cmd[0]):      # P106 (D593)
        out.append(f"real_run command starts with {cmd[0]}, which is not on this computer: start it with {runner[0]}")
'''),
    # ---- P107 (D594, SUT-57): a tools builder says whether it is blocked ("blocked" in its reply); a blocked one is never done: it stops
    # its retries and is left unbuilt with the builder's reason (_park, which now takes a running workflow and keeps its charge), and what
    # waits for it is left unbuilt with a named reason, never held
    Over("P107", "j2.py", r'''                 'they pass), "human_output": str (1 to 3 plain sentences telling a person what you built), '
                 '"atom_human_output": str (1 or 2 plain sentences in everyday words: no ids, no selectors)'
                 + ITEM_STATUS_FMT + ', "next": "Coordination"}')      # P30 (D433)
''', r'''                 'they pass), "human_output": str (1 to 3 plain sentences telling a person what you built), '
                 '"atom_human_output": str (1 or 2 plain sentences in everyday words: no ids, no selectors), '
                 '"blocked": bool (false when your workflow\'s goal is met; true only when something stops you from meeting it, such as a '
                 'tool or an access you lack: code then does not count your workflow done, so never write a placeholder in place of the '
                 'real thing), "blocked_reason": str|null (exactly what stops you; required when blocked is true, else null)'      # P107 (D594)
                 + ITEM_STATUS_FMT + ', "next": "Coordination"}')      # P30 (D433)
'''),
    Over("P107", "j2.py", r'''                    continue
                unmet = j2_runenv.bad_lines(j2_runenv.plan(cwd))      # P42 (D447)
''', r'''                    continue
                if isinstance(r, dict) and r.get("blocked") is True:      # P107 (D594): the builder says a retry can't help; only the boolean counts
                    break
                unmet = j2_runenv.bad_lines(j2_runenv.plan(cwd))      # P42 (D447)
'''),
    Over("P107", "j2.py", r'''        meta = r if isinstance(r, dict) else {}
        if stop or not self.sites:
            w["status"] = "failed"
''', r'''        meta = r if isinstance(r, dict) else {}
        blocked = (str(meta.get("blocked_reason") or "").strip()[:600] or "its builder gave no reason") if meta.get("blocked") is True else ""      # P107 (D594, SUT-57)
        if stop or (not self.sites and not blocked):
            w["status"] = "failed"
'''),
    Over("P107", "j2.py", r'''            self._event(fn, "limit_fail", f"{fn}: {why}")
            self.save("workflows.json", self.workflows)
''', r'''            self._event(fn, "limit_fail", f"{fn}: {why}")
            self.save("workflows.json", self.workflows)
            return self._handoff("coordination", kind="schedule")
        if blocked:      # P107 (D594, SUT-57): never done; it and what waits for it are left unbuilt with the reason (no hold)
            self._say(fn, f"@Coordination {fn} is blocked: {blocked}", "coordination", None, workflow=fn)
            self._park(w, f"its builder could not do it: {blocked}")
            self.save("workflows.json", self.workflows)
'''),
    # ---- P107 (D594): _park takes a running workflow (a blocked builder) and keeps its charge; inside P22's text, so an overlay
    Over("P107", "j2.py", r'''        told now, and every ending lists it (_parked_lines)."""
        if w.get("status") not in ("registered", "held"):
            return
        w["status"], w["failure"], w["last_check"], w["charged"] = "failed", ["parked", why], why[:2000], False
        self._recalc_spent()
''', r'''        told now, and every ending lists it (_parked_lines)."""
        if w.get("status") not in ("registered", "held", "running"):      # P107 (D594): running, a builder that says it is blocked
            return
        spent = w["status"] == "running" and bool(w.get("charged"))      # P107 (D594): its calls were spent
        w["status"], w["failure"], w["last_check"], w["charged"] = "failed", ["parked", why], why[:2000], spent
        self._recalc_spent()
'''),
    # ---- P108 (D595, SUT-58): an agreed proposal the validator rejected for a fault a resend can fix, whose done-when items no live
    # workflow covers, goes back to Adaptation at registration (once per cycle), not after Audit
    Over("P108", "j2.py", r'''                        f"{'it' if len(missing) == 1 else 'them'} now.")
            self._say("validator", msg + f" Budget: {self.spent}/{self.budget} used.",
                      "adaptation" if missing else "coordination", register=True,
                      charged=sum(w["cost"] for w in registered))
''', r'''                        f"{'it' if len(missing) == 1 else 'them'} now.")
            gap = [] if missing or planning else self._uncovered_refused(wfs, registered)      # P108 (D595, SUT-58)
            items = f"item{'s' if len(gap) > 1 else ''} {and_list(str(self._no(t)) for t in gap)}"
            if gap:
                msg += f" No registered workflow covers charter {items}, whose proposal was rejected: Adaptation proposes it again now."
            self._say("validator", msg + f" Budget: {self.spent}/{self.budget} used.",
                      "adaptation" if missing or gap else "coordination", register=True,
                      charged=sum(w["cost"] for w in registered))
'''),
    Over("P108", "j2.py", r'''                + ". Propose the workflow(s) that write them, naming each in \"sections\"; the other sections are "
                "registered.")}} if missing else {"to": "coordination", "handoff": {"kind": "schedule"}})
            if ask and not missing:      # P52 (D468); a plan gap goes first: the rejection is asked about when it comes back
                self.repeat_rejected = []
''', r'''                + ". Propose the workflow(s) that write them, naming each in \"sections\"; the other sections are "
                "registered.")}} if missing else
                {"to": "adaptation", "handoff": {"kind": "propose", "why": (      # P108 (D595, SUT-58)
                    f"Plan gap: no registered workflow covers charter {items} (the validator rejected: {'; '.join(refused)}). "
                    "Propose the workflow(s) that cover it again, fixed for that reason; the rest of the plan is registered.")}} if gap else
                {"to": "coordination", "handoff": {"kind": "schedule"}})
            if ask and not missing and not gap:      # P52 (D468); a plan gap goes first: the rejection is asked about when it comes back
                self.repeat_rejected = []
'''),
    Over("P108", "j2.py", r'''            return self._handoff(nxt["to"], **nxt["handoff"])
        self._say("validator", f"Rejected: {'; '.join(refused) or 'the agreed set was empty'}. Adaptation reshapes or "
''', r'''            return self._handoff(nxt["to"], **nxt["handoff"])
        self._uncovered_refused(wfs, [])      # P108 (D595): these items go back to Adaptation now, so not again in this cycle
        self._say("validator", f"Rejected: {'; '.join(refused) or 'the agreed set was empty'}. Adaptation reshapes or "
'''),
    Over("P108", "j2.py", r'''        self._parked("the validator registered nothing")

''', r'''        self._parked("the validator registered nothing")

    def _uncovered_refused(self, agreed, registered):
        """P108 (D595, SUT-58): the done-when items an agreed proposal that was not registered covers or has its real run check, and
        that no live workflow covers, each once per cycle: Adaptation proposes them again at registration, not after Audit. An item
        already sent back in this cycle is not sent again (a second identical rejection is P22's to stop)."""
        asked = self.__dict__.setdefault("refused_gap_asked", set())
        at, crit, names = self._item_at(), (self.goal or {}).get("done_when") or [], {x.get("name") for x in registered}
        # the rule each was last rejected by in this cycle: a rejection by a rule of NOT_EDITABLE (money or scope: Priority's refusal, the
        # budget, a COUNTER's limit, a parked dependency, Audit's own job, the price rules) is a decision, not a fault a resend fixes
        rule = {r["workflow"]: rule_root(r.get("key")) for r in self.rejections if r.get("cycle") == self.cycle}      # D601: rule_root, so a `dependency_refused` row is read by the rule that refused what it depends on
        mine = set()
        for w in (x for x in agreed if isinstance(x, dict) and x.get("name") not in names and x.get("name") in rule
                  and rule[x.get("name")] not in NOT_EDITABLE):      # review fix on D595: the engine's own table, not a copy
            rr = w.get("real_run") if isinstance(w.get("real_run"), dict) else {}
            nums = (w.get("covers") if isinstance(w.get("covers"), list) else []) + (rr.get("checks") if isinstance(rr.get("checks"), list) else [])
            mine |= {crit[at[as_int(n)] - 1] for n in nums if as_int(n) in at}
        live = {t for x in self.workflows if x["status"] in ("registered", "held", "running", "done") for t in self._left_items(x)}
        out = [t for t in crit if t in mine and t not in live and (self.cycle, t) not in asked]
        asked.update((self.cycle, t) for t in out)
        return out

'''),
    # ---- P113 (D596, SUT-59): a real-run item is code's. The plan needs no workflow for it (like a deferred item) and the plan judge is told it
    # is code's: it counts toward no workflow's size (S1, S2) or delivery. The late judge drops it from a row's `delivers` the same way.
    Edit("P113", "j2_realization.py", r'''def fallback_checklist(goal, items=None):
''', r'''def real_run_items(goal):
    """P113 (D596): {charter number: text} of the active done-when items only a real run decides (item_checks type "real-run": code runs
    the built script once on the Requester's own files or accounts and keeps a receipt). {} for a charter without item_checks (FR-9),
    without done_when, or whose item_checks is not a dict."""
    checks = (goal or {}).get("item_checks")
    if not isinstance(checks, dict):
        return {}
    return {n: t for n, t in numbered(goal or {}) if isinstance(checks.get(t), dict) and checks[t].get("type") == "real-run"}


def real_run_text(goal):
    """P113 (D596): the judge's note on those items; "" when there is none, so the task is then exactly what it was."""
    rows = real_run_items(goal)
    if not rows:
        return ""
    return ("REAL-RUN ITEMS (decided by a real run: code runs the built script once on the Requester's own files or accounts and keeps a "
            "receipt; no workflow delivers them):\n" + "\n".join(f"  {n}. {t}" for n, t in rows.items())
            + "\nDo not count them toward S1 or S2, toward what any workflow delivers or informs, or in any answer. Judge every workflow as "
            "if its goal and done-test did not mention running what it builds on the Requester's real data.\n\n")


def fallback_checklist(goal, items=None):
'''),
    Edit("P113", "j2_realization.py", r'''    deferred = {as_int(d.get("item")) for d in lst(p.get("deferred")) if isinstance(d, dict)}
''', r'''    deferred = {as_int(d.get("item")) for d in lst(p.get("deferred")) if isinstance(d, dict)} | (set(real_run_items(goal)) & items)      # P113 (D596): a real-run item is code's: no R1, no R2
'''),
    Edit("P113", "j2_realization.py", r'''def question_spec(p, checklist, names=None):
''', r'''def question_spec(p, checklist, names=None, skip=()):      # P113 (D596): skip: charter numbers that get no K question
'''),
    Edit("P113", "j2_realization.py", r'''            if k["item"] in lst(w.get("delivers")):
''', r'''            if k["item"] in lst(w.get("delivers")) and k["item"] not in skip:
'''),
    Edit("P113", "j2_realization.py", r'''def judge_spec(p, checklist, names=None, change=None, types=None):
''', r'''def judge_spec(p, checklist, names=None, change=None, types=None, skip=()):      # P113 (D596)
'''),
    Edit("P113", "j2_realization.py", r'''    spec = question_spec(p, checklist, names)
''', r'''    spec = question_spec(p, checklist, names, skip)
'''),
    Edit("P113", "j2_realization.py", r'''for k in checklist if k["item"] in its})
''', r'''for k in checklist if k["item"] in its and k["item"] not in skip})
'''),
    Edit("P113", "j2_realization.py", r'''        spec = judge_spec(plan, checklist, names, change, types)
''', r'''        spec = judge_spec(plan, checklist, names, change, types, skip=set(real_run_items(goal)))      # P113 (D596)
'''),
    Edit("P113", "j2_realization.py", r'''            f"THE PLAN:\n{json.dumps(plan, ensure_ascii=False)}\n\n"
            f"QUESTIONS, per workflow''', r'''            f"THE PLAN:\n{json.dumps(plan, ensure_ascii=False)}\n\n"
            f"{real_run_text(goal)}"      # P113 (D596)
            f"QUESTIONS, per workflow'''),
    Edit("P113", "j2.py", r'''    def _real_run_answer(self, n):
''', r'''    def _real_run_positions(self):
        """P113 (D596): the current done-when positions of the items only a real run decides: those the charter marks "real-run" in
        item_checks, and those a registered workflow's real_run checks. The plan judge counts none of them toward a workflow's job."""
        at = self._item_at()
        return {at[n] for n in [*j2_realization.real_run_items(self.goal or {}), *self._real_run_nums()] if n in at}

    def _real_run_answer(self, n):
'''),
    Edit("P113", "j2.py", r'''        gate = j2_realization.THRESHOLD
        mock = lambda sp: j2_realization.mock_judge(sp, compare="better")
''', r'''        gate = j2_realization.THRESHOLD
        drop = self._real_run_positions()      # P113 (D596): a real-run item is code's, so it is no part of what a row delivers
        mock = lambda sp: j2_realization.mock_judge(sp, compare="better")
'''),
    Edit("P113", "j2.py", r'''                    "delivers": list(self._covers(w)) or j2_realization.lst(base.get("delivers")),
''', r'''                    "delivers": [i for i in (list(self._covers(w)) or j2_realization.lst(base.get("delivers"))) if i not in drop],      # P113 (D596)
'''),
    # ---- P114 (D596, SUT-59): the judge's and Adaptation's prompts say the same
    Edit("P114", "agents/j2/confidence-judge.md", r'''- **Judge the plan as written.** Don't credit work it doesn't contain, and don't penalise work a J2 condition requires.
''', r'''- **Judge the plan as written.** Don't credit work it doesn't contain, and don't penalise work a J2 condition requires.
- **Real-run items are code's.** When the task lists REAL-RUN ITEMS, code runs the built script once on the Requester's own files or accounts and keeps a receipt. Such an item belongs to no workflow: don't count it toward S1 or S2, toward what a workflow delivers or informs, or in any K question, and don't mark a workflow down because its goal or done-test mentions running what it builds on real data. Judge the workflow as if that part were not in it.
'''),
    Edit("P114", "agents/j2/adaptation.md", r'''| `size`: too big or mixed thinking | Split down one tier, or split the stage along the line between the two kinds | `realization:split` |
''', r'''| `size`: too big or mixed thinking | Split down one tier, or split the stage along the line between the two kinds. Never split a real-run item off from the builder: code runs it, no workflow does. | `realization:split` |
'''),
    # ---- P130 (D611, SUT-64): a failed try of a workflow that waits for its next one is still open. `atom_status` called a failed atom `verify_failed` whenever its workflow was not
    # running, so a workflow that failed an attempt and went back to `registered` (queued) or `held` had a `verify_failed` atom, and the map (`j2_map._status`) drew it as Fault.
    # While the run is live such a workflow will try again, so its atom stays open; once the run ended nothing will, and three used attempts are still final.
    Edit("P130", "j2_schema.py", r'''    s, ws = atom.get("status"), (wf or {}).get("status")
    if s == "passed":
        return "closed"
    if s == "escalated" or (s == "failed" and (ws != "running" or (atom.get("attempts") or 0) >= MAX_ATTEMPTS)):
        return "verify_failed"
''', r'''    s, ws = atom.get("status"), (wf or {}).get("status")
    if s == "passed":
        return "closed"
    queued = ws in ("registered", "held") and not ended      # P130 (D611): a failed try of a workflow that waits for its next one is still open
    if s == "escalated" or (s == "failed" and ((ws != "running" and not queued) or (atom.get("attempts") or 0) >= MAX_ATTEMPTS)):
        return "verify_failed"
'''),
    # ---- P119 (D599, bug SUT-63): a done-when item is at most 600 characters, once, where it enters the run. The library holds every copy of an
    # item to 600 (goal.MAX_ITEM_CHARS, RegisteredWorkflow.covers_text), the engine copies the text verbatim and nothing limited it, so an item
    # over 600 made a record_warning at every save of workflows.json and goal.json. Cutting only the copies would break the exact-text matching.
    Edit("P119", "j2.py", r'''def as_int(x, default=0):
''', r'''from sutra_app.library.goal import MAX_ITEM_CHARS as ITEM_MAX      # P119 (D599): the library's one limit for a done-when item and every copy of it, read here, not repeated


def cap_item(text, limit=ITEM_MAX):
    """P119 (D599): a done-when item of at most `limit` characters. A text that is not a str, or that is within the limit, comes back
    unchanged; a longer one is cut at a word (when a space lies in the last 40%) and ends in an ellipsis. Idempotent."""
    if not isinstance(text, str) or len(text) <= limit:
        return text
    t = text.strip()
    if len(t) <= limit:
        return t
    cut = t[:limit - 1]
    at = cut.rfind(" ")
    if at >= 0.6 * limit:
        cut = cut[:at]
    return cut.rstrip(" ,;:-") + "…"


def cap_items(items, limit=ITEM_MAX):
    """P119 (D599): `cap_item` over a list. Returns (the new list, the positions that were cut). Two items that differ only after the
    limit would be one text once cut, so the later one ends in " (2)", " (3)" ...; an item that was not cut is never renamed."""
    new = list(items)
    cut = [i for i, t in enumerate(new) if isinstance(t, str) and len(t) > limit and cap_item(t, limit) != t]
    seen = {t for i, t in enumerate(new) if isinstance(t, str) and i not in cut}
    for i in cut:
        t = cap_item(new[i], limit)
        k = 1
        while t in seen:
            k += 1
            suffix = f" ({k})"
            t = cap_item(new[i], limit - len(suffix)) + suffix
        new[i] = t
        seen.add(t)
    return new, cut


def as_int(x, default=0):
'''),
    Edit("P119", "j2.py", r'''        goal["done_when"] = [c for c in goal["done_when"] if c != ""]
''', r'''        goal["done_when"] = [c for c in goal["done_when"] if c != ""]
        goal["done_when"], cut = cap_items(goal["done_when"])      # P119 (D599): one text per item, whatever copies it later
        if cut:
            self._event("identity", "item_capped", f"done-when item(s) {', '.join(str(i + 1) for i in cut)} cut to {ITEM_MAX} characters")
'''),
    # ---- P115 (D597, SUT-57): a workflow with a planned real run stays `done` in the engine, but a derived flag says it is built and waits for its real run
    # (no passing real run yet) and the summary counts it apart (the word-marker gate of the first version is withdrawn: D597, owner rule of 9 Dec 2026)
    Edit("P115", "j2.py", r'''    def _real_run_positions(self):
''', r'''    def _real_run_passed(self, wid):
        """P115 (D597): wid's real run passed: its last receipt row says it ran, exited 0, was judged, every Audit verdict in it is PASS and
        no reason is held against it (real_run_why). _ran_real_run is only "a row exists", which a refused or failed run writes too."""
        row = self._real_run_row(wid)
        return bool(row) and row.get("ran") is True and row.get("exit") == 0 and not row.get("not_judged") and wid not in self.real_run_why \
            and all(isinstance(v, dict) and v.get("verdict") == "PASS" for v in (row.get("audit") or {}).values())

    def _awaiting_real_run(self, w):
        """P115 (D597): a workflow with a planned real run that was built (status stays "done") and has no passing real run yet."""
        return bool(w.get("real_run")) and w.get("status") == "done" and not self._real_run_passed(w["id"])

    def _stamp_real_run_waiting(self):
        """P115 (D597): `awaiting_real_run` on every row of this stage that has a real_run, from the receipts. True when a value changed."""
        changed = False
        for w in getattr(self, "workflows", None) or []:
            if isinstance(w, dict) and w.get("real_run") and w.get("awaiting_real_run") is not (now := self._awaiting_real_run(w)):
                w["awaiting_real_run"], changed = now, True
        return changed

    def _real_run_positions(self):
'''),
    Edit("P115", "j2.py", r'''    def save(self, name, data):
''', r'''    def save(self, name, data):
        if name == "workflows.json":      # P115 (D597): the built-and-waiting flag of a row with a real run is stamped on every write
            self._stamp_real_run_waiting()
'''),
    Edit("P115", "j2.py", r'''        self.turn, self.done = None, True
''', r'''        if self._stamp_real_run_waiting():      # P115 (D597): no Audit turn rebuilds workflows.json after the real run: a cleared flag is saved here
            self.save("workflows.json", self.workflows)
        self.turn, self.done = None, True
'''),
    Edit("P115", "j2.py", r'''        """Facts counted by code: no model judgment in here."""
''', r'''        """Facts counted by code: no model judgment in here."""
        self._stamp_real_run_waiting()      # P115 (D597)
'''),
    Edit("P115", "j2.py", r'''                              "done": sum(w["status"] == "done" for w in self._all_wfs()),
''', r'''                              "done": sum(w["status"] == "done" and not w.get("awaiting_real_run") for w in self._all_wfs()),      # P115 (D597): built, waiting for its real run, is counted apart
                              "built_waiting_real_run": sum(bool(w.get("awaiting_real_run")) for w in self._all_wfs()),
'''),
    Edit("P115", "j2.py", r'''FOLDER_CHECKS = ("charter-files-present", "test-passed", "inside-folder", "charter-fields-present")
''', r'''FOLDER_CHECKS = ("charter-files-present", "test-passed", "inside-folder", "charter-fields-present")
CODE_FLAGS = ("awaiting_real_run",)      # P115 (D597): keys code stamps on a workflow row; no agent's state of the workflows shows them
'''),
    Edit("P115", "j2.py", r'''                           "workflows": self._wfs_state(blind), "conflicts": conflicts, "audits": audits,
''', r'''                           "workflows": [{k: v for k, v in w.items() if k not in CODE_FLAGS} for w in self._wfs_state(blind)], "conflicts": conflicts, "audits": audits,
'''),
    Edit("P115", "j2_studio.py", r'''                    "fixes": sum(1 for w in ws if w.get("revises")), "workflows": [w.get("id") for w in ws]})
''', r'''                    "fixes": sum(1 for w in ws if w.get("revises")), "workflows": [w.get("id") for w in ws],
                    "awaiting_real_run": bool(last.get("awaiting_real_run")) and last.get("status") == "done"})      # P115 (D597): built, waits for its real run
'''),
    # ---- P117 (D598, SUT-56): a build whose last checks failed stays `done` in the engine (about 40 readers) but says so: `checks_failed` on the row,
    # a chat line that is no clean finish, cleared when a CHECK_WRONG later makes the atom pass
    Edit("P117", "j2.py", r'''    def _human_output(self, w, meta, sid):
''', r'''    def _built_line(self, w, failed, human):
        """P117 (D598): `checks_failed` on the row, from the receipts of the LAST checked build (`failed`, the list of the last _run_checks):
        the atoms whose checks did not pass, sorted; cleared when that build's checks passed. The line the agents read is the builder's own
        words, and when checks failed a tag in the form of "[read W-1]": `[checks_failed: <atom ids>]`, the same list as the row: data, not
        a sentence in one language (review fix, generic audit of PR #406 finding 9). The sentence for the Requester is its own line, which no
        agent reads (humans_only): a failed check is no clean finish in either."""
        bad = sorted({x["atom"] for x in failed})
        if bad:
            w["checks_failed"] = bad
            self.post("system", f"{w['id']} was built, but its checks failed: {', '.join(bad)}.", humans_only=True)
        elif "checks_failed" in w:
            w["checks_failed"] = []
        return f"{human} [checks_failed: {', '.join(bad)}]" if bad else human

    def _human_output(self, w, meta, sid):
'''),
    Edit("P117", "j2.py", r'''        w["status"], w["version"] = "done", len(self.sites)
        self.save("workflows.json", self.workflows)
        self._board_forward(w)      # built after a board change to a document it depends on: marked re-checked
        self._say(fn, f"@Coordination {human}" + (f" [read {', '.join(board_read)}]" if board_read else ""), nxt, note,
''', r'''        says = self._built_line(w, failed, human)      # P117 (D598)
        w["status"], w["version"] = "done", len(self.sites)
        self.save("workflows.json", self.workflows)
        self._board_forward(w)      # built after a board change to a document it depends on: marked re-checked
        self._say(fn, f"@Coordination {says}" + (f" [read {', '.join(board_read)}]" if board_read else ""), nxt, note,
'''),
    Edit("P117", "j2.py", r'''        w["status"], w["version"], w["artifact"] = "done", len(self.sites), f
        self.save("workflows.json", self.workflows)
        self._say(fn, f"@Coordination {human}", "coordination", None, workflow=fn, human_output=human,
''', r'''        says = self._built_line(w, failed, human)      # P117 (D598)
        w["status"], w["version"], w["artifact"] = "done", len(self.sites), f
        self.save("workflows.json", self.workflows)
        self._say(fn, f"@Coordination {says}", "coordination", None, workflow=fn, human_output=human,
'''),
    Edit("P117", "j2.py", r'''        w["status"], w["version"] = "done", len(self.sites)
        self.save("workflows.json", self.workflows)
        self._say(fn, f"@Coordination {human}", "coordination", None, workflow=fn, human_output=human,
                  version=len(self.sites), section=w.get("section"), workflow_cost=w["cost"])
''', r'''        says = self._built_line(w, failed, human)      # P117 (D598)
        w["status"], w["version"] = "done", len(self.sites)
        self.save("workflows.json", self.workflows)
        self._say(fn, f"@Coordination {says}", "coordination", None, workflow=fn, human_output=human,
                  version=len(self.sites), section=w.get("section"), workflow_cost=w["cost"])
'''),
    Edit("P117", "j2.py", r'''                    if a.get("status") == "passed":
                        return self._handoff("coordination", kind="schedule")
''', r'''                    if a.get("status") == "passed":
                        if a["id"] in (w.get("checks_failed") or []):      # P117 (D598): its check was wrong and now passes: no longer listed
                            w["checks_failed"] = [x for x in w["checks_failed"] if x != a["id"]]
                            self.save("workflows.json", self.workflows)
                        return self._handoff("coordination", kind="schedule")
'''),
    # ---- P118 (D598, SUT-56): the map's existing "done · checks did not pass" (done_unchecked) also follows `checks_failed`: no new state, no new label
    Edit("P118", "j2_map.py", r'''def _unchecked(atoms, done):
''', r'''def _unchecked(atoms, done, failed=()):      # P118 (D598): failed: the workflows whose row says checks_failed
'''),
    Edit("P118", "j2_map.py", r'''a.get("status") in ("verify_failed", "open") and not send(a)}''', r'''(a.get("status") in ("verify_failed", "open") or a.get("workflow") in failed) and not send(a)}'''),
    Edit("P118", "j2_map.py", r'''def _status(atoms, ended, has_files=True, done=()):
''', r'''def _status(atoms, ended, has_files=True, done=(), failed=()):      # P118 (D598)
'''),
    Edit("P118", "j2_map.py", r'''    bad = set(_unchecked(atoms, done))
''', r'''    bad = set(_unchecked(atoms, done, failed))
'''),
    Edit("P118", "j2_map.py", r'''    done = {w["id"] for w in wfs if w.get("status") == "done"}
''', r'''    done = {w["id"] for w in wfs if w.get("status") == "done"}
    failed = {w["id"] for w in wfs if w.get("status") == "done" and w.get("checks_failed")}      # P118 (D598)
'''),
    Edit("P118", "j2_map.py", r'''os.path.isfile(os.path.join(d, n["file"] or "")), done=done)
''', r'''os.path.isfile(os.path.join(d, n["file"] or "")), done=done, failed=failed)
'''),
    Edit("P118", "j2_map.py", r'''        bad = _unchecked(ats, done)
''', r'''        bad = _unchecked(ats, done, failed)
'''),
)

# D588: the edits that were made to the vendored files by hand, outside this table (decisions D457, D458, D461, D502, D549, D558, D571 and the Pulse
# run audit fixes of 27 Nov 2026), written down. Each is an overlay (`Over`): laid over the finished text of the plain edits above, because it
# changes what an earlier patch wrote or inserts between its lines. They are what `--check` found different in the tree on 8 Dec 2026, one edit per
# differing region, each patch's own (P21, P80, P87, P89, P97); the plain edits above are unchanged. From here on a change is made here too (or in
# the plain edits), never to the vendored file alone: that is what `--check` and the `sutra-pro-vendor-check` workflow keep true. The plain edits
# are applied first and cannot see the text an overlay wrote: a patch that changes that text is an `Over` appended AFTER these (in order), and one
# that deletes a whole piece an overlay added is the removal of that overlay.
RECONCILED_EDITS = (
    # ---- P21 (D549): the Claude session id of a builder's call joins the record `_tool_record` returns (the patch's own text, written by hand in the tree): 1 overlay edit(s)
    Over("P21", "j2.py", r'''        return {"allowed": list(tools["allow"]), "cwd": pre.rstrip(os.sep), "calls": m.get("tool_calls") or [],
                "usd": m.get("usd"), "stop": m.get("stop"), "denied": m.get("denied"), "files_written": written,
                "removed": sorted(k[len(pre):] for k in before if mine(k) and k not in after), "outside": outside,
''', r'''        return {"allowed": list(tools["allow"]), "cwd": pre.rstrip(os.sep), "calls": m.get("tool_calls") or [],
                "usd": m.get("usd"), "stop": m.get("stop"), "denied": m.get("denied"), "session": m.get("session"), "files_written": written,
                "removed": sorted(k[len(pre):] for k in before if mine(k) and k not in after), "outside": outside,
'''),
    # ---- P80 (D502): the real-data dry run before a real run (j2.py, j2_artifacts.py): 19 overlay edit(s)
    Over("P80", "j2.py", r'''
def real_run(out_dir, rr, timeout, capture=None):      # P49 (D464): capture, a dict, is given all it printed (stdout, stderr)
    """Run a planned real run once, in the plan's folder (its working directory; P48, D463, D466: every argument
''', r'''
def real_run(out_dir, rr, timeout, capture=None, guard=None):      # P49 (D464): capture, a dict, is given all it printed (stdout, stderr); P80 (D502): guard, a dry run's
    """Run a planned real run once, in the plan's folder (its working directory; P48, D463, D466: every argument
'''),
    Over("P80", "j2.py", r'''    either way (P46, D452: no approval, no dry run). {"ran", "exit", "output" (its end), "seconds", "sha256" of the built files it names,
    "evidence"}."""
    cmd = llm.sandbox_cmd() if sandbox_on() else None
''', r'''    either way (P46, D452: no approval, no dry run). {"ran", "exit", "output" (its end), "seconds", "sha256" of the built files it names,
    "evidence"}. P80 (D502): guard {"dir", "writes", "log"} runs it as a real-data dry run: the in-process guard (dry_run_guard/) is
    first on its PYTHONPATH with the list of write calls, the sandbox may read both and write the guard's log beside the folder."""
    cmd = llm.sandbox_cmd() if sandbox_on() else None
'''),
    Over("P80", "j2.py", r'''                       "filesystem": {"denyRead": ["~"], "allowRead": [out_dir, folder] + reads
                                      + list((rr.get("secret_files") or {}).values()),      # P41 (D446): the secret files' paths
                                      "allowWrite": [folder],
                                      "denyWrite": list(SANDBOX_DENY_WRITE)}}, f)
''', r'''                       "filesystem": {"denyRead": ["~"], "allowRead": [out_dir, folder] + reads
                                      + list((rr.get("secret_files") or {}).values())      # P41 (D446): the secret files' paths
                                      + ([guard["dir"], guard["writes"]] if guard else []),      # P80 (D502): the guard and its list
                                      "allowWrite": [folder] + ([os.path.dirname(guard["log"])] if guard else []),
                                      "denyWrite": list(SANDBOX_DENY_WRITE)}}, f)
'''),
    Over("P80", "j2.py", r'''        extra = {**(rr.get("settings") or {}), **(rr.get("secret_files") or {})}      # P41 (D446): only what the plan states
        if cmd:      # P96 (D571): llm's launch: under srt the names reach the script, never srt (`env NAME=value` in the -c string, on Windows a sidecar)
''', r'''        extra = {**(rr.get("settings") or {}), **(rr.get("secret_files") or {})}      # P41 (D446): only what the plan states
        if guard:      # P80 (D502): the guard loads before the program and refuses every write call of the list
            extra = {**extra, "PYTHONPATH": guard["dir"], "SUTRA_DRY_RUN_WRITES": guard["writes"], "SUTRA_DRY_RUN_BLOCKED": guard["log"]}
        if cmd:      # P96 (D571): llm's launch: under srt the names reach the script, never srt (`env NAME=value` in the -c string, on Windows a sidecar)
'''),
    Over("P80", "j2.py", r'''        out[k] = out.get(k, 0) + 1
    return out


''', r'''        out[k] = out.get(k, 0) + 1
    return out


# P80 (D502): the real-data dry run. Every Pulse run stalled at its real run: building and testing on made-up data worked, and the
# only way to the real data was the real run itself, so a test could pass while the real data path was missing (#26). Before a
# real run, its program now runs once more with --dry-run on the real data: the same keys and settings, its folder copied into the
# run folder, the sandbox's host list less the hosts that only send, and an in-process guard that refuses every write call of
# dry_run_writes.json. The Requester approves it once a run; Audit reads what it did; its record is the P49 record, marked.
# It is also the dry run P69's send question reads its preview from (P69 ran one of its own before).
DRY_RUN_TYPE, READ_APPROVAL = "real_data_dry_run", "read_approval"
DRY_RUN_WRITES = os.path.join(HERE, "dry_run_writes.json")
DRY_RUN_GUARD = os.path.join(HERE, "dry_run_guard")
DRY_RUN_COPY_MAX = 50 * 1024 * 1024      # the most of a real run's folder a dry run copies; a larger folder is not dry-run
DRY_RUN_SKIP = (".git", "__pycache__", "node_modules", "venv", ".venv", "env")
PAUSES[READ_APPROVAL] = "the Requester's yes before a run reads real data in its dry run"
DECISION_PAUSES += (READ_APPROVAL,)      # P80 (D502): the Requester decides; Decide for me never does (AUTO_ASK)
AUTO_ASK.add(READ_APPROVAL)


def dry_run_writes():
    """P80 (D502): the list of write calls (dry_run_writes.json), or {} when it cannot be read (a dry run then does not run)."""
    try:
        with open(DRY_RUN_WRITES, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) and data.get("schema") == "dry-run-writes/1" else {}


def dry_run_hosts(rr, writes):
    """P80 (D502): the hosts a dry run may reach: the plan's, less every host of the list that only sends (and its subdomains)."""
    only = [str(h).lower() for h in writes.get("hosts") or []]
    bare = lambda h: h.split(":")[0].lstrip("*.")
    return [h for h in real_hosts(rr) if not any(bare(h) == o or bare(h).endswith("." + o) for o in only)]


def is_python(cmd):
    """P80 (D502): the command runs Python (its first word is a python), the only kind of program the in-process guard covers."""
    return bool(cmd) and re.fullmatch(r"python(?:\d+(?:\.\d+)?)?(?:\.exe)?", os.path.basename(str(cmd[0])), re.I) is not None


def shown_args(cmd):
    """P80 (D502): a command as the Requester's question shows it: an absolute path by its last part, never a value of the home folder."""
    return shlex.join(os.path.basename(str(x)) if os.path.isabs(str(x)) else str(x) for x in cmd or [])


def build_digest(out):
    """P80 (D502): one sha256 over every built file (path and content): a dry run belongs to the build it ran on."""
    return hashlib.sha256(json.dumps(sorted(_tree(out).items())).encode()).hexdigest() if out and os.path.isdir(out) else ""


def copy_for_dry_run(src, dst, cap=DRY_RUN_COPY_MAX):
    """P80 (D502): the real run's folder copied for its dry run (a link is copied as a link, never followed; hidden files kept; virtual
    environments, caches and .git left out). Raises ValueError when it holds more than cap bytes; dst is then left empty."""
    total = 0
    for d, sub, fs in os.walk(src):
        sub[:] = [x for x in sub if x not in DRY_RUN_SKIP]
        for f in fs:
            p = os.path.join(d, f)
            if not os.path.islink(p):
                total += os.path.getsize(p)
            if total > cap:
                raise ValueError(f"its folder holds more than {cap // (1024 * 1024)} MB")
    shutil.copytree(src, dst, symlinks=True, ignore=shutil.ignore_patterns(*DRY_RUN_SKIP))


# P80 (D502): the prompt text. REAL_DATA_RULE: Audit's findings of a program (a form with a test runner) say which items depend on data a
# service gives and were shown only by a test on made-up data (#26); code keeps such an item open unless a planned run on the real data
# decides it. DRY_RUN_JUDGE_LINE: Audit's reading of a dry run. SCRIPT_DRY_RUN_RULE: the tools builder, after P69's line.
REAL_DATA_RULE = ("REAL DATA: in each finding, also give \"needs_real_data\": true when the item depends on data read from a service the "
                  "brief names (messages, mail, files, an API) and the only evidence for it is a test that ran on made-up data; else false. "
                  "Code then keeps the item open until the program has read the real data in a dry run that sends nothing. Never set it "
                  "for an item that the output, the folder or a check already shows done with real data.\n")
DRY_RUN_JUDGE_LINE = ("THIS WAS A REAL-DATA DRY RUN: the program read the real data and sent nothing (its sending was switched off and "
                      "blocked). Judge whether it read and processed the real data as the brief asks. Do not count anything as missing "
                      "because it was not sent.\n")
SCRIPT_DRY_RUN_RULE = (" A script that has a real run takes --dry-run even when it only reads: it then reads the real data as usual, sends, "
                       "posts and changes nothing in any service, and writes only in the folder it runs in.")


def blocked_calls(log):
    """P80 (D502): the write calls the guard refused in a dry run ({host, method, path}), from its log."""
    try:
        with open(log, encoding="utf-8") as f:
            rows = [json.loads(x) for x in f if x.strip()]
    except (OSError, ValueError):
        return []
    return [{k: str(r.get(k) or "")[:300] for k in ("host", "method", "path")} for r in rows if isinstance(r, dict)]


'''),
    Over("P80", "j2.py", r'''            self._send_answer(p["handoff"], p["questions"][0], last_user)
        elif p:
''', r'''            self._send_answer(p["handoff"], p["questions"][0], last_user)
        elif p and p["handoff"].get(READ_APPROVAL) is not None:      # P80 (D502)
            self._read_answer(p["handoff"], p["questions"][0], last_user)
        elif p:
'''),
    Over("P80", "j2.py", r'''        if w["id"] not in self.real_run_unjudged and self._env_stops_real_run(w, w["real_run"]):      # P42 (D447): its packages or an import are missing: back to the build
            return True
''', r'''        if w["id"] not in self.real_run_unjudged and self._env_stops_real_run(w, w["real_run"]):      # P42 (D447): its packages or an import are missing: back to the build
            return True
        if w["id"] not in self.real_run_unjudged and self._real_data_held(w, r):      # P80 (D502): its dry run on the real data first
            return True
'''),
    Over("P80", "j2.py", r'''
    def _judge_real_run(self, w, res, diff, items, extra=None):
        """P33 (D436): one Audit call reads a real run's output (exit 0) and what it did to its folder (diff, D452) against
''', r'''
    def _send_unchecked(self, w, r, why):
        """P80 (D502): a real run that sends, with no dry run that passed on this build to say what it would send (the sandbox is off,
        its folder is too large to copy, or the dry run did not pass): it is not run, its items stay open, the run goes on."""
        why = f"it sends, and {why}, so nothing was sent"
        self.real_run_why[w["id"]] = why
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "real_run", "workflow": w["id"], **w["real_run"], "ran": False, "exit": None,
                                "evidence": f"not run: {why}", "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"},
                               ensure_ascii=False) + "\n")
        self._event("code", "real_run", f"{w['id']}: not run: {why}")
        self._goal_done(r)
        return True

    # ---- P80 (D502): the real-data dry run --------------------------------------------------------------------------------------
    def _build(self):
        return build_digest(self._out_dir())

    def _receipt_rows(self, kind):
        try:
            with open(os.path.join(self.dir, "receipts.jsonl"), encoding="utf-8") as f:
                return [x for x in (json.loads(line) for line in f if f'"{kind}"' in line) if isinstance(x, dict) and x.get("type") == kind]
        except (OSError, ValueError):
            return []

    def _dry_run_row(self, wid, build):
        """The last dry-run row of wid on this build, or None."""
        return next((x for x in reversed(self._receipt_rows(DRY_RUN_TYPE)) if x.get("workflow") == wid and x.get("build") == build), None)

    def _read_said(self, need):
        """The Requester's answer to the read question that covers need ({hosts, secret_files}): "yes", "no", or None when it was not
        asked, or a yes did not name a host or a key file this dry run needs. From receipts.jsonl: a resumed run reads the same answer."""
        rows = self._receipt_rows(READ_APPROVAL)
        if not rows:
            return None
        last = rows[-1]
        if last.get("answer") != "yes":
            return "no"
        yes = [x for x in rows if x.get("answer") == "yes"]
        hosts = {h for x in yes for h in x.get("hosts") or []}
        keys = {k for x in yes for k in x.get("secret_files") or []}
        return "yes" if set(need["hosts"]) <= hosts and set(need["secret_files"]) <= keys else None

    def _read_need(self, rr):
        return {"hosts": dry_run_hosts(rr, dry_run_writes()), "secret_files": sorted((rr.get("secret_files") or {}).keys())}

    def _real_data_held(self, w, r):
        """P80 (D502): before w's real run, its program runs once with --dry-run on the real data (_dry_run_once), after the
        Requester's one yes for the run (the read question, never Decide for me's; a yes to it is never a yes to send). True when it
        paused, went back to the build or will not run; False when the real run may go on (its dry run passed on this build, or no dry
        run can run here: the sandbox is off or its folder is too large, and the real run is then as before P80; one that sends is not
        run, _send_held). A non-Python program that can send is never dry-run in phase 1: it is not run at all."""
        rr, wid, out = w["real_run"], w["id"], self._out_dir()
        build = self._build()
        row = self._dry_run_row(wid, build)
        if row is not None and row.get("passed"):
            return False
        skipped = self.__dict__.setdefault("dry_run_skipped", {})
        sends = rr.get("sends") is True or (not dry_flag(rr["command"]) and bool(send_marks(rr, [out])))
        if not sandbox_on():
            skipped[wid] = "no dry run can run here: the sandbox is off"
            self._event("code", "dry_run", f"{wid}: {skipped[wid]}")
            return False
        if not dry_run_writes():
            skipped[wid] = "no dry run can run here: its list of write calls could not be read"
            self._event("code", "dry_run", f"{wid}: {skipped[wid]}")
            return False
        if sends and not is_python(rr["command"]):
            return self._dry_run_refused(w, r, "its program can send and is not Python; a dry run guards only a Python program, so it is not run")
        if not any(DRY_RUN_FLAG in t for _, t in _texts_under([out], CODE_SUFFIXES)):
            return self._real_run_back(w, f"{wid}'s real run reads real data, so its program must take {DRY_RUN_FLAG}: it then reads the "
                                          "real data as usual, sends and posts nothing, and writes only in the folder it runs in")
        need = self._read_need(rr)
        said = self._read_said(need)
        if said == "no":
            return self._dry_run_refused(w, r, "the Requester did not approve reading real data")
        if said is None:
            return self._ask_read(r)
        return self._dry_run_once(w, r, build, sends)

    def _ask_read(self, r):
        """P80 (D502): one question for the run: every planned real run still to come, with its command (names only), the hosts its
        dry run reaches and the names of the key files it reads. Never a value, never a path of the home folder."""
        todo = [x for x in self.workflows if x.get("real_run") and x["status"] == "done" and not self._ran_real_run(x["id"])
                and not self._checks_open(x)]      # P135 (D613): the Requester is not asked to approve reading real data for a run that will not start
        needs = [(x["id"], self._read_need(x["real_run"]), x["real_run"]) for x in todo]
        hosts = sorted({h for _, n, _ in needs for h in n["hosts"]})
        keys = sorted({k for _, n, _ in needs for k in n["secret_files"]})
        lines = "; ".join(f"{wid}: {shown_args(rr['command'] + [DRY_RUN_FLAG])}" for wid, _, rr in needs)
        self._ask_user(f"Before the program runs for real, it does a dry run on your real data: it reads "
                       f"{', '.join(hosts) or 'no internet host'} with {', '.join(keys) or 'no key file'}, and it sends, posts and changes "
                       f"nothing outside its own copy of the folder. {lines}. Sending, if the program sends, is asked separately.",
                       [{"question": "Run it on your real data now, with nothing sent?", "options": ["Yes, read the real data", "No, not now"]}],
                       READ_APPROVAL, handoff={READ_APPROVAL: [wid for wid, _, _ in needs], "hosts": hosts, "secret_files": keys, "r": r})
        return True

    def _read_answer(self, h, q, answer):
        """P80 (D502): the Requester's answer to the read question, kept as a receipt row (the one record: a resumed run reads it). The
        first option, or an answer that starts with yes, is a yes; anything else is a no. A yes here is never a yes to send (P69)."""
        i = option_picked(q, answer) if ONLY_PICK.fullmatch(answer) else None
        yes = i == 0 if i is not None else bool(re.match(r"\s*yes\b", answer, re.I))
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": READ_APPROVAL, "answer": "yes" if yes else "no", "workflows": h.get(READ_APPROVAL) or [],
                                "hosts": h.get("hosts") or [], "secret_files": h.get("secret_files") or [],
                                "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "requester"}, ensure_ascii=False) + "\n")
        self._event("requester", READ_APPROVAL, "yes" if yes else "no")
        self._goal_done(h.get("r") or {})

    def _dry_run_refused(self, w, r, why):
        """P80 (D502): no dry run, and so no real run either (the real run reads the same data): a real_run row that says it did not
        run, so it never runs; its items stay open, named in the outcome; the run goes on."""
        self.real_run_why[w["id"]] = why
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "real_run", "workflow": w["id"], **w["real_run"], "ran": False, "exit": None,
                                "evidence": f"not run: {why}", "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"},
                               ensure_ascii=False) + "\n")
        self._event("code", "dry_run", f"{w['id']}: not run: {why}")
        self._goal_done(r)
        return True

    def _dry_run_once(self, w, r, build, sends):
        """P80 (D502): w's dry run, once on this build: the folder copied into dry_run/<wid>/work, the command with --dry-run, the hosts
        less those that only send, the guard on (real_run's guard). Code records it (the P49 record, marked dry_run) and a receipt row
        (real_data_dry_run). A write call the guard refused, a run that did not pass, Audit's NEEDS_REVISION on an item it decides, or a
        program that sends and wrote no send_preview.json: back to the build. Else it passed: False, and the real run may go on."""
        rr, wid, out = w["real_run"], w["id"], self._out_dir()
        base = os.path.join(self.dir, "dry_run", wid)
        work, guard_dir = os.path.join(base, "work"), os.path.join(base, "guard")
        shutil.rmtree(base, ignore_errors=True)
        os.makedirs(guard_dir)
        try:
            copy_for_dry_run(os.path.realpath(rr["folder"]), work)
        except (OSError, ValueError) as e:
            shutil.rmtree(base, ignore_errors=True)
            self.__dict__.setdefault("dry_run_skipped", {})[wid] = f"no dry run can run here: {e}"
            self._event("code", "dry_run", f"{wid}: no dry run: {e}")
            return False
        try:
            os.remove(os.path.join(work, SEND_PREVIEW))      # what this dry run says, not what a run before it wrote
        except OSError:
            pass
        cmd = list(rr["command"]) + ([] if dry_flag(rr["command"]) else [DRY_RUN_FLAG])
        dry = {**rr, "command": cmd, "folder": work, "hosts": dry_run_hosts(rr, dry_run_writes())}
        guard = {"dir": DRY_RUN_GUARD, "writes": DRY_RUN_WRITES, "log": os.path.join(guard_dir, "blocked.jsonl")}
        snap, capture, started = j2_runout.snapshot(work), {}, time.strftime("%Y-%m-%dT%H:%M:%S")
        res = real_run(out, dry, builder_timeout(), capture, guard=guard)
        after = j2_runout.snapshot(work)
        diff = _tree_diff(j2_runout.tree(snap), j2_runout.tree(after))
        blocked = blocked_calls(guard["log"])
        extra = {"result": ""}
        if res.get("ran"):
            try:
                extra = j2_runout.record(self.dir, wid, dry, res, capture, snap, after, started, time.strftime("%Y-%m-%dT%H:%M:%S"), dry_run=True)
            except Exception as e:
                self._event("code", "run_output", f"{wid}: its dry run's record was not written ({type(e).__name__}: {str(e)[:200]})")
        nums = {as_int(c) for c in rr.get("checks") or []}
        mine = [t for t in (self.goal or {}).get("done_when") or [] if self._no(t) in nums]
        ok = bool(res.get("ran") and res.get("exit") == 0) and not blocked
        preview = send_preview(work) if ok and sends else None
        judged, back = {}, ""
        if blocked:
            b = blocked[0]
            back = (f"its dry run tried to send or change something outside Sutra: {b['method']} {b['host']}{b['path']} (refused; with "
                    f"{DRY_RUN_FLAG} a program sends and posts nothing)")
        elif not res.get("ran"):
            back = f"its dry run on the real data did not run: {res.get('evidence')}"
        elif res.get("exit") != 0:
            back = f"its dry run on the real data did not pass: {res.get('evidence')}"
        elif sends and preview is None:
            back = f"its dry run ({shown_args(cmd)}) wrote no {SEND_PREVIEW} in the shape asked"
        elif mine:
            judged = self._judge_real_run(w, res, diff, mine, extra, dry=True)
            failed = [v[1] for v in judged.values() if not v[0]]
            if failed:
                back = f"its dry run on the real data did not do what the items ask: {failed[0]}"
        self._run_output_summary(extra, "", judged)
        passed = not back
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": DRY_RUN_TYPE, "workflow": wid, **dry, **res, "build": build, "passed": passed, "blocked": blocked,
                                **({"preview": [{"via": v, "to": t, "count": n} for (v, t), n in preview.items()]} if preview is not None else {}),
                                **({"audit": {self._no(t): {"verdict": "PASS" if v[0] else "NEEDS_REVISION", "evidence": v[1]}
                                              for t, v in judged.items()}} if judged else {}),
                                **extra, "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
        self._event("code", "dry_run", f"{wid}: {res.get('evidence')}" + (f"; {back}" if back else ""))
        self.post("system", "Dry run on the real data, nothing sent: " + str(res.get("evidence")) + "." + (f" {back[0].upper()}{back[1:]}." if back else ""),
                  warning=not passed)
        if back:
            return self._real_run_back(w, back)
        return False

    def _judge_real_run(self, w, res, diff, items, extra=None, dry=False):
        """P33 (D436): one Audit call reads a real run's output (exit 0) and what it did to its folder (diff, D452) against
'''),
    Over("P80", "j2.py", r'''                      f"ITS OUTPUT (the end, by code): {res.get('output') or '(no output)'}\n"
                      "Judge each item only from this output, what the run did to the folder and the result file, against the "
''', r'''                      f"ITS OUTPUT (the end, by code): {res.get('output') or '(no output)'}\n"
                      + (DRY_RUN_JUDGE_LINE if dry else "") +      # P80 (D502)
                      "Judge each item only from this output, what the run did to the folder and the result file, against the "
'''),
    Over("P80", "j2.py", r'''        (send_marks) and whose command has no --dry-run, never sends without the Requester's yes at run time. Its first
        execution is the dry run (the command with --dry-run); Identity then shows what would go out and to whom (counts and
        recipients from send_preview.json, never a message's text) and asks. After a yes the command runs as planned, once
''', r'''        (send_marks) and whose command has no --dry-run, never sends without the Requester's yes at run time. Its first
        execution is the dry run (the command with --dry-run; P80, D502: the real-data dry run, _real_data_held, which ran just
        before on the same build: P69 runs none of its own); Identity then shows what would go out and to whom (counts and
        recipients from send_preview.json, never a message's text) and asks. After a yes the command runs as planned, once
'''),
    Over("P80", "j2.py", r'''                                          "default, and the real run turns it on through its command or settings")
        if not any(DRY_RUN_FLAG in t for _, t in _texts_under([out], CODE_SUFFIXES)):
            return self._real_run_back(w, f"{wid}'s real run sends, so its program must take {DRY_RUN_FLAG}: it then sends "
                                          f"nothing and writes {SEND_PREVIEW} (who would get what, never the text)")
        folder = os.path.realpath(rr["folder"])
        try:
            os.remove(os.path.join(folder, SEND_PREVIEW))      # what this dry run says, not an older one
        except OSError:
            pass
        dry = list(rr["command"]) + [DRY_RUN_FLAG]
        res = real_run(out, {**rr, "command": dry}, builder_timeout())
        preview = send_preview(folder) if res.get("exit") == 0 else None
        with open(os.path.join(self.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"type": "send_dry_run", "workflow": wid, "command": dry, "ran": res.get("ran"),
                                "exit": res.get("exit"), "evidence": res.get("evidence"),
                                "preview": [{"via": v, "to": t, "count": n} for (v, t), n in (preview or {}).items()],
                                "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "code"}, ensure_ascii=False) + "\n")
        self._event("code", "send_dry_run", f"{wid}: {res.get('evidence')}")
        if preview is None:
            return self._real_run_back(w, f"its dry run ({shlex.join(dry)}) " + (
                f"wrote no {SEND_PREVIEW} in the shape asked" if res.get("exit") == 0 else f"did not pass: {res.get('evidence')}"))
        total = sum(preview.values())
''', r'''                                          "default, and the real run turns it on through its command or settings")
        # P80 (D502): the one dry run is the real-data dry run (_real_data_held), which ran before this on the same build and kept
        # what it says would go out; P69 no longer runs one of its own, so the real data is read once before the question
        row = self._dry_run_row(wid, self._build())
        if row is None or not row.get("passed") or not isinstance(row.get("preview"), list):
            return self._send_unchecked(w, r, (self.__dict__.get("dry_run_skipped") or {}).get(wid) or "no dry run passed on this build")
        preview = {(x["via"], x["to"]): x["count"] for x in row["preview"]}
        total = sum(preview.values())
'''),
    Over("P80", "j2.py", r'''                 + (SCRIPT_SEND_RULE if runner else "")      # P69 (D488)
                 + f"\nCHARTER: {json.dumps(self.goal or {}, ensure_ascii=False)}"
''', r'''                 + (SCRIPT_SEND_RULE if runner else "")      # P69 (D488)
                 + (SCRIPT_DRY_RUN_RULE if runner else "")      # P80 (D502)
                 + f"\nCHARTER: {json.dumps(self.goal or {}, ensure_ascii=False)}"
'''),
    Over("P80", "j2.py", r'''        results, extras = self._audit_findings(r.get("findings") or r.get("results") or [], crit)
        self._item_check_gate(results, site, mech)      # P30 (D433): a PASS needs its item's check to pass, run by code
''', r'''        results, extras = self._audit_findings(r.get("findings") or r.get("results") or [], crit)
        self._real_data_gate(results, r.get("findings") or r.get("results") or [])      # P80 (D502)
        self._item_check_gate(results, site, mech)      # P30 (D433): a PASS needs its item's check to pass, run by code
'''),
    Over("P80", "j2.py", r'''        assumed = self._plan_assumptions()      # P61 (D479)
        read = "; ".join(f"{h} ({md_words(b)} words)" for lv, h, b in md_sections(doc) if lv == 2) or "no sections"
''', r'''        assumed = self._plan_assumptions()      # P61 (D479)
        real_data = bool(self.out.get("test_runner"))      # P80 (D502): a program: its items may depend on a service's real data (#26)
        read = "; ".join(f"{h} ({md_words(b)} words)" for lv, h, b in md_sections(doc) if lv == 2) or "no sections"
'''),
    Over("P80", "j2.py", r'''                      '"POLICY_CONCERN", "severity": "low"|"medium"|"high"|"critical", "confidence": "low"|"medium"|"high", '
                      '"evidence": str (one line: what the text says), "needs_requester_fact": str|null}] (exactly one '
                      'finding per done-when item, plus one per extra issue; a PASS needs evidence), "rubric": [{"id": '
''', r'''                      '"POLICY_CONCERN", "severity": "low"|"medium"|"high"|"critical", "confidence": "low"|"medium"|"high", '
                      '"evidence": str (one line: what the text says), "needs_requester_fact": str|null'
                      + (', "needs_real_data": bool' if real_data else "") + '}] (exactly one '      # P80 (D502)
                      'finding per done-when item, plus one per extra issue; a PASS needs evidence), "rubric": [{"id": '
'''),
    Over("P80", "j2.py", r'''                      + self._real_run_note()
                      + ("PLAN ASSUMPTIONS (the plan had not got these facts and built on what it says here; not confirmed "
''', r'''                      + self._real_run_note()
                      + (REAL_DATA_RULE if real_data else "")      # P80 (D502)
                      + ("PLAN ASSUMPTIONS (the plan had not got these facts and built on what it says here; not confirmed "
'''),
    Over("P80", "j2.py", r'''                   **({"assumption_differences": self._assumption_differences(r, assumed)} if assumed else {})}      # P61 (D479)

''', r'''                   **({"assumption_differences": self._assumption_differences(r, assumed)} if assumed else {})}      # P61 (D479)

    def _real_data_gate(self, results, findings):
        """P80 (D502, #26): an item Audit passed only on a test with made-up data while it depends on a service's real data
        (its finding says needs_real_data) is not done unless a planned real run decides it (its checks): then its dry run on the real
        data and its real run decide it, as any item a real run checks. One no planned run decides is NEEDS_REVISION, a normal finding:
        the plan adds a real run that checks it. Code reads only the field, never the words."""
        said = {as_int(f.get("item")) for f in findings if isinstance(f, dict) and f.get("needs_real_data") is True}
        decided = self._real_run_nums()
        for row in results:
            if row.get("pass") and row.get("item") in said and row["item"] not in decided:
                row.update(verdict="NEEDS_REVISION", **{"pass": False},
                           note=f"Shown only by a test on made-up data, and it depends on real data no planned run reads: add a real run "
                                f"that checks item {row['item']}, so its dry run on the real data decides it. (Audit's own note: "
                                f"{row.get('note') or 'none'})")
                self._event("validator", "needs_real_data", f"item {row['item']} passed on made-up data only")

'''),
    Over("P80", "j2_artifacts.py", r'''                recs.append(r)
            elif isinstance(r, dict) and r.get("type") == "real_run":      # step 7: a build run for real, or refused
                runs = [x for x in runs if not x.get("id") or x["id"] != r.get("id")]      # P51 (D467): one run, judged after a raise, has two rows: its last
''', r'''                recs.append(r)
            elif isinstance(r, dict) and r.get("type") in ("real_run", "real_data_dry_run"):      # step 7: a build run for real, or refused; P80 (D502): or its dry run
                runs = [x for x in runs if not x.get("id") or x["id"] != r.get("id")]      # P51 (D467): one run, judged after a raise, has two rows: its last
'''),
    Over("P80", "j2_artifacts.py", r'''                                                   "evidence", "t")} | ({"approved": r["approved"]} if "approved" in r else {})
                            | {k: r[k] for k in (*RUN_OUTPUT_KEYS, "not_judged") if k in r})      # P49 (D464): only on a row that has them
    last = {}
''', r'''                                                   "evidence", "t")} | ({"approved": r["approved"]} if "approved" in r else {})
                            | {k: r[k] for k in (*RUN_OUTPUT_KEYS, "not_judged") if k in r}      # P49 (D464): only on a row that has them
                            | ({"dry_run": True} if r.get("type") == "real_data_dry_run" else {}))      # P80 (D502): read the real data, sent nothing
    last = {}
'''),
    # ---- P87 (D457, D458, D461 and the Pulse run audit fixes of 27 Nov 2026): the edits made to J2's code and data by hand, outside this table: 43 overlay edit(s)
    Over("P87", "j2.py", r'''
def first_sentences(t, n):
    """The first n sentences of t, split as human_problem counts them."""
    return " ".join([x for x in re.split(r"(?<=[.!?])\s+", str(t or "").strip()) if x][:n])

''', r'''
# A sentence that says what was not done: not run, not tested, blocked, refused, still needed. A builder puts it last,
# so a cut to the first sentences lost it and the Requester read a build as finished.
NOT_DONE = re.compile(r"\b(?:blocked|denied|refused|failed|unable|unverified|untested|not yet|yet to|none of|still needs?|"
                      r"(?:was|were|am|is|are|has|have|had|did|does|do|could|can|would)(?: not|n't|not) (?:\w+ ){0,2}"
                      r"(?:run|ran|tested|verified|checked|built|done|finished|allowed|able|read|scanned|sent|completed?))\b",
                      re.I)


def kept_sentences(t, n):
    """t cut to n sentences, split as human_problem counts them: the first one, then every sentence that says what was
    not done (NOT_DONE), then the earliest of the rest, in their own order. Text of n sentences or fewer is unchanged."""
    s = [x for x in re.split(r"(?<=[.!?])\s+", str(t or "").strip()) if x]
    if len(s) <= n:
        return " ".join(s)
    rest = range(1, len(s))
    order = [0] + [i for i in rest if NOT_DONE.search(s[i])] + [i for i in rest if not NOT_DONE.search(s[i])]
    return " ".join(s[i] for i in sorted(order[:n]))

'''),
    Over("P87", "j2.py", r'''    return [str(x).strip() for x in (v if isinstance(v, list) else [v]) if str(x or "").strip()]

''', r'''    return [str(x).strip() for x in (v if isinstance(v, list) else [v]) if str(x or "").strip()]


def raises_words(raises):
    """The report's count of budget raises, by who made each: code's own top-ups (`code`) apart from the Requester's
    approvals and overrides. "6 raise(s) approved by the Requester" was written for 6 that code made."""
    code = sum(1 for r in raises or () if r.get("code") and "Requester" not in str(r.get("why")))      # not the credits of a dollar raise the Requester approved
    asked = len(raises or ()) - code
    parts = ([f"{asked} raise(s) approved by the Requester"] if asked else []) + ([f"{code} raise(s) made by code"] if code else [])
    return " and ".join(parts) or "0 raises"


def charter_folder_has_file(path):
    """Whether a folder the charter lists (an entry ending in a slash) is there with at least one file in it."""
    return os.path.isdir(path) and any(files for _, _, files in os.walk(path))

'''),
    Over("P87", "j2.py", r'''            'the section list), ')
        self.WF_FMT = doc_fmt(J2Run.WF_FMT) if self.doc else J2Run.WF_FMT
        self.GRANT_FMT = doc_fmt(J2Run.GRANT_FMT) if self.doc else J2Run.GRANT_FMT
        self.ATOM_RULES = self.out.get("atom_rules") or J2Run.ATOM_RULES
''', r'''            'the section list), ')
        # A folder's agents (code, scripts, configs) get the folder form's check types, and files where the page format
        # says sections, class names and selectors: nothing of a web page is asked of a folder build.
        folder_fmt = lambda f: f.replace(WF_TYPES, types).replace(WF_KINDS, kinds).replace(
            ' (section/element only, default 1)', ' (leave out)').replace(', "steps": [str] (behavior only)', '').replace(
            '"R-6"', f'"{self.out["rubric"][0][0]}"').replace(
            'whose site section this one rewrites; null adds a new section)', 'whose files this one rewrites; null adds new files)').replace(
            'naming every section id and class name it creates)', 'naming every file it writes, each a path inside the folder)').replace(
            '"date_control": str|null (when it covers a done-when item whose rule depends on a date and its output is a '
            'page: the selector of the control that sets the date, which its behavior steps set), "date_case": str|null '
            '(the same with no page: the test case that covers the date), ',
            '"date_case": str|null (when it covers a done-when item whose rule depends on a date: the test case that covers '
            'the date), ')
        fmt = doc_fmt if self.doc else folder_fmt if self.folder else (lambda f: f)
        self.WF_FMT = fmt(J2Run.WF_FMT)
        self.GRANT_FMT = fmt(J2Run.GRANT_FMT)
        self.ATOM_RULES = self.out.get("atom_rules") or J2Run.ATOM_RULES
'''),
    Over("P87", "j2.py", r'''        self.ATOM_RULES = self.out.get("atom_rules") or J2Run.ATOM_RULES
        if llm.tools_on() and self.out.get("tools"):      # the general path: builders with tools (builder_tools.atom_rules)
''', r'''        self.ATOM_RULES = self.out.get("atom_rules") or J2Run.ATOM_RULES
        if self.folder:      # one way to write a path, in the plan and in its checks: from inside the builder's folder
            self.ATOM_RULES += ("\nPATHS: every path in outputs, steps, expected_output and verification is written from inside "
                                f"the builder's folder, never with the folder's own name in front: \"run.py\", never "
                                f"\"{self.out.get('folder') or 'folder'}/run.py\". Use the same path for a file everywhere.")
        if llm.tools_on() and self.out.get("tools"):      # the general path: builders with tools (builder_tools.atom_rules)
'''),
    Over("P87", "j2.py", r'''        s, w = json.loads(self.state(fn)), self._wf(fn) or {}
        keep = ("requester_brief", "requester_feedback", "requester_decisions", "site_sections", "style_guide") \
            + (() if self.doc else ("charter",))
        fixes, found = {str(f) for f in w.get("fixes") or []}, {}
''', r'''        s, w = json.loads(self.state(fn)), self._wf(fn) or {}
        keep = ("requester_brief", "requester_feedback", "requester_decisions") \
            + (() if self.folder else ("site_sections", "style_guide")) \
            + (() if self.doc else ("charter",))      # a folder build has no page sections and no style guide
        fixes, found = {str(f) for f in w.get("fixes") or []}, {}
'''),
    Over("P87", "j2.py", r'''              "purpose": f"The Requester asked for a {d['words']}", "cost": cost, "estimate": cost,
              "envelope": {"money_limit": cost, "model_call_limit": 0, "retry_limit": 0}, "charged": True,
              "calls_used": 0, "retries_used": 0, "outputs": None, "completion_check": "", "dependencies": [],
              "status": "running", "cycle": self.cycle, "agent": "Code", "section": None, "revises": None, "atoms": [atom]}
        self.workflows = [wf]
''', r'''              "purpose": f"The Requester asked for a {d['words']}", "cost": cost, "estimate": cost,
              "envelope": {"money_limit": cost, "model_call_limit": 0, "retry_limit": 0}, "charged": True,
              "calls_used": 0, "retries_used": 0, "outputs": [f"the {d['words']}"],
              "completion_check": atom["verification"][0]["text"], "dependencies": [],
              "status": "running", "cycle": self.cycle, "agent": "Code", "section": None, "revises": None, "atoms": [atom]}
        self.workflows = [wf]
'''),
    Over("P87", "j2.py", r'''              "envelope": {"money_limit": cost, "model_call_limit": 0, "retry_limit": 0}, "charged": True,
              "calls_used": 0, "retries_used": 0, "outputs": None, "completion_check": "", "dependencies": [],
              "status": "running", "cycle": self.cycle, "agent": "Code", "section": None, "revises": None, "atoms": [atom]}
''', r'''              "envelope": {"money_limit": cost, "model_call_limit": 0, "retry_limit": 0}, "charged": True,
              "calls_used": 0, "retries_used": 0, "outputs": ["the milestone email"],
              "completion_check": atom["verification"][0]["text"], "dependencies": [],
              "status": "running", "cycle": self.cycle, "agent": "Code", "section": None, "revises": None, "atoms": [atom]}
'''),
    Over("P87", "j2.py", r'''        for p in (j2_check.problems(mech) if mech.get("available") else ["the browser check didn't run"]) \
                if last and not self.doc else []:
            out.setdefault(("check", p), p)
''', r'''        for p in (j2_check.problems(mech) if mech.get("available") else ["the browser check didn't run"]) \
                if last and not self.doc and not self.folder else []:      # a folder has no page: no browser check to miss
            out.setdefault(("check", p), p)
'''),
    Over("P87", "j2.py", r'''        """1 to 3 plain sentences saying what the builder built. Code fixes an unusable one itself, with no re-ask
        (logged, _autofix): a longer one is cut to its first 3 sentences; "done." alone becomes a plain sentence from
        the workflow's name."""
''', r'''        """1 to 3 plain sentences saying what the builder built. Code fixes an unusable one itself, with no re-ask
        (logged, _autofix): a longer one is cut to 3 sentences, keeping those that say what was not done (kept_sentences);
        "done." alone becomes a plain sentence from
        the workflow's name."""
'''),
    Over("P87", "j2.py", r'''        if p := human_problem(last):
            new = first_sentences(last, 3) if "longer" in p else f"I built {w['name']} for the {self.out['noun']}."
            if human_problem(new):
''', r'''        if p := human_problem(last):
            new = kept_sentences(last, 3) if "longer" in p else f"I built {w['name']} for the {self.out['noun']}."
            if human_problem(new):
'''),
    Over("P87", "j2.py", r'''            p = atom_human_problem(text) if n == 0 else None
            if p and ("longer" in p and not atom_human_problem(first_sentences(text, 2)) or "too short" in p):
                # fixed by code, no re-ask: cut to 2 sentences, or the atom's expected output in plain words
''', r'''            p = atom_human_problem(text) if n == 0 else None
            if p and ("longer" in p and not atom_human_problem(kept_sentences(text, 2)) or "too short" in p):
                # fixed by code, no re-ask: cut to 2 sentences, or the atom's expected output in plain words
'''),
    Over("P87", "j2.py", r'''                # fixed by code, no re-ask: cut to 2 sentences, or the atom's expected output in plain words
                new = first_sentences(text, 2) if "longer" in p else fallback_human(a, self.out["noun"])
                self._autofix(w["id"], "atom_human_output", f"atom human_output: {p}: {text!r} is now {new!r}")
''', r'''                # fixed by code, no re-ask: cut to 2 sentences, or the atom's expected output in plain words
                new = kept_sentences(text, 2) if "longer" in p else fallback_human(a, self.out["noun"])
                self._autofix(w["id"], "atom_human_output", f"atom human_output: {p}: {text!r} is now {new!r}")
'''),
    Over("P87", "j2.py", r'''                c["from_charter"] = True
            miss = [f for f in want if not (llm.inside(os.path.join(folder, f), folder)
''', r'''                c["from_charter"] = True
            # an entry that ends in a slash names a folder: present when the folder holds at least one file
            miss = [f for f in want if not (llm.inside(os.path.join(folder, f), folder)
'''),
    Over("P87", "j2.py", r'''            miss = [f for f in want if not (llm.inside(os.path.join(folder, f), folder)
                                            and os.path.isfile(os.path.join(folder, f)))]
            return (bool(want) and not miss, (f"missing: {', '.join(miss)}" if miss else
''', r'''            miss = [f for f in want if not (llm.inside(os.path.join(folder, f), folder)
                                            and (charter_folder_has_file(os.path.join(folder, f)) if f.endswith(("/", "\\"))
                                                 else os.path.isfile(os.path.join(folder, f))))]
            return (bool(want) and not miss, (f"missing: {', '.join(miss)}" if miss else
'''),
    Over("P87", "j2.py", r'''               f"- Budget {m['budget']['spent']}/{m['budget']['total']} (started {m['budget']['start']}, "
               f"{len(m['budget']['raises'])} raise(s) approved by the Requester, cap {m['budget']['cap']}; rate card "
               f"{'on' if m['budget']['rate_card'] else 'off'}), {m['site_versions']} site versions, final site "
''', r'''               f"- Budget {m['budget']['spent']}/{m['budget']['total']} (started {m['budget']['start']}, "
               f"{raises_words(m['budget']['raises'])}, cap {m['budget']['cap']}; rate card "
               f"{'on' if m['budget']['rate_card'] else 'off'}), {m['site_versions']} site versions, final site "
'''),
    Over("P87", "j2_artifacts.py", r'''def listing(d):
    """What the Artifacts tab shows: the saved artifacts.json when the run has one, else the same rows built by
    scanning the folder. Each row gets its type's label, tag, colour and how to open it."""
    types = load_types(d)
''', r'''def listing(d):
    """What the Artifacts tab shows: the saved artifacts.json when the run has one, plus any deliverable built after it
    (a resumed run), else the same rows built by scanning the folder. Each row gets its type's label, tag, colour, how
    to open it and whether it came from the saved file."""
    types = load_types(d)
'''),
    Over("P87", "j2_artifacts.py", r'''    saved = _read(d, "artifacts.json") if d else None
    base = saved["rows"] if saved else rows(d, types)
    full = [{**r, "label": by[r["type"]]["label"], "tag": by[r["type"]]["tag"], "color": by[r["type"]]["color"],
''', r'''    saved = _read(d, "artifacts.json") if d else None
    base = [{**r, "saved": True} for r in saved["rows"]] if saved else [{**r, "saved": False} for r in rows(d, types)]
    if saved:      # D461: a run that stopped (artifacts.json written) and was then resumed builds its deliverables after that file:
        have = {r["file"] for r in base}      # the scan adds each deliverable the saved list does not have yet, unsaved
        base += [{**r, "saved": False} for r in rows(d, types) if r["deliverable"] and r["file"] not in have]
    full = [{**r, "label": by[r["type"]]["label"], "tag": by[r["type"]]["tag"], "color": by[r["type"]]["color"],
'''),
    Over("P87", "j2_artifacts.py", r'''    full = [{**r, "label": by[r["type"]]["label"], "tag": by[r["type"]]["tag"], "color": by[r["type"]]["color"],
             "open": OPEN.get(r["form"], "text"), "depends_on_labels": [by[x]["label"] for x in r["depends_on"] if x in by],
             "saved": bool(saved)} for r in base if r["type"] in by]
    return {"deliverables": [r for r in full if r["deliverable"]], "records": [r for r in full if not r["deliverable"]]}
''', r'''    full = [{**r, "label": by[r["type"]]["label"], "tag": by[r["type"]]["tag"], "color": by[r["type"]]["color"],
             "open": OPEN.get(r["form"], "text"), "depends_on_labels": [by[x]["label"] for x in r["depends_on"] if x in by]}
            for r in base if r["type"] in by]
    return {"deliverables": [r for r in full if r["deliverable"]], "records": [r for r in full if not r["deliverable"]]}
'''),
    Over("P89", "j2.py", r'''from . import llm
from . import hooks as _hooks                    # P3, P8: NullHooks, TurnInfo, CallInfo, TurnOutcome
''', r'''from . import llm
from . import model_choice      # P89 (D558): Sutra's own module, the table that picks a workflow's model and effort
from . import hooks as _hooks                    # P3, P8: NullHooks, TurnInfo, CallInfo, TurnOutcome
'''),
    Over("P89", "j2.py", r'''
    def _wfs_state(self, blind):
''', r'''
    HOW_KEYS = ("how", "check_fails")      # P89 (D558): how a workflow runs is code's, never an agent's state

    def _wfs_state(self, blind):
'''),
    Over("P89", "j2.py", r'''    def _wfs_state(self, blind):
        wfs = [{k: v for k, v in w.items() if k not in self.COST_KEYS} for w in self.workflows] if blind else self.workflows
        return [{**w, "atoms": [slim_atom(a) for a in w.get("atoms") or []]} if w.get("atoms") else w
''', r'''    def _wfs_state(self, blind):
        drop = self.COST_KEYS + self.HOW_KEYS if blind else self.HOW_KEYS
        wfs = [{k: v for k, v in w.items() if k not in drop} for w in self.workflows]
        return [{**w, "atoms": [slim_atom(a) for a in w.get("atoms") or []]} if w.get("atoms") else w
'''),
    Over("P89", "j2.py", r'''        before = self._tool_start() if tools else None
        try:
''', r'''        before = self._tool_start() if tools else None
        pick = self._how_pick(fn)      # P89 (D558): a builder runs on its workflow's how; every other call as before
        try:
'''),
    Over("P89", "j2.py", r'''                    raw = _ask(self._ask_tag(fn, "agent_turn", self.calls, self.atom or None), system, user, mock,
                               max_tokens=max_tokens, effort="low" if json_reply else "high", json_mode=json_reply,
                               images=images, schema=schema, timeout=timeout, tools=tools)
                    break
''', r'''                    raw = _ask(self._ask_tag(fn, "agent_turn", self.calls, self.atom or None), system, user, mock,
                               max_tokens=max_tokens, effort=(pick or {}).get("effort") or ("low" if json_reply else "high"),
                               json_mode=json_reply, images=images, schema=schema, timeout=timeout, tools=tools,
                               **({"provider": pick["provider"], "model": pick["model"]} if pick else {}))
                    break
'''),
    Over("P89", "j2.py", r'''        return next((w for w in self.workflows if w["id"] == wid), None)

''', r'''        return next((w for w in self.workflows if w["id"] == wid), None)

    def _how_pick(self, fn):
        """P89 (D558): the provider, model and effort a builder call of `fn` runs on, from its workflow's how (the backup after two
        failed check runs); None for any other call and for a workflow without a how."""
        w = self._wf(fn) if is_wf_agent(fn) else None
        if not w or not w.get("how"):
            return None
        return model_choice.pick(w["how"], as_int(w.get("check_fails")))

'''),
    Over("P89", "j2.py", r'''    WF_FMT = ('[{"id": str, "name": str, "kind": "build"|"audit", "goal_gap": str, "expected_outcome": str, "outputs": [str], '
              '"completion_check": str, "dependencies": [str], "parts": [rate-card item, repeated for quantity], '
              '"covers": [int] (the done-when item numbers this workflow builds), "fixes": [str] (the Audit finding ids '
''', r'''    WF_FMT = ('[{"id": str, "name": str, "kind": "build"|"audit", "goal_gap": str, "expected_outcome": str, "outputs": [str], '
              '"completion_check": str, '
              '"check": "code"|"judge" (code: a test that code runs decides pass or fail, so one of its atoms has a verification '
              'of type test-passed, named-test or behavior-steps, or an expected_output of kind test or behavior; judge: only '
              'Audit\'s judgment decides, or a wrong result is expensive to undo), "check_reason": str (one sentence), '      # P89 (D558)
              '"dependencies": [str], "parts": [rate-card item, repeated for quantity], '
              '"covers": [int] (the done-when item numbers this workflow builds), "fixes": [str] (the Audit finding ids '
'''),
    Over("P89", "j2.py", r'''                src = next((x for x in fails if x["id"] == sid), None) if topic == "finding" else self._wf(sid)
                c = self._open_conflict(topic, ["adaptation", other], sid,
''', r'''                src = next((x for x in fails if x["id"] == sid), None) if topic == "finding" else self._wf(sid)
                if topic == "hold" and isinstance(src, dict):          # P89 (D558): the held workflow goes into the dispute's prompts
                    src = {k: v for k, v in src.items() if k not in self.HOW_KEYS}
                c = self._open_conflict(topic, ["adaptation", other], sid,
'''),
    Over("P89", "j2.py", r'''            pool = norm(r.get("workflows"))
            bad = {w.get("name") or "?": m for w in pool if (m := self._kind_problem(w) + self._atom_problems(w, pool))}
            if not bad:
''', r'''            pool = norm(r.get("workflows"))
            badrows = [(w, m) for w in pool
                       if (m := self._kind_problem(w) + self._check_problem(w) + self._atom_problems(w, pool))]      # P89 (D558)
            bad = {w.get("name") or "?": m for w, m in badrows}      # P123 (D601): the rows too, for what they state of themselves
            if not bad:
'''),
    Over("P89", "j2.py", r'''            [f"kind {k!r} is not \"build\" or \"audit\""]

''', r'''            [f"kind {k!r} is not \"build\" or \"audit\""]

    def _check_signals(self, w):
        """P89 (D558): every verification type and expected-output kind of the workflow's atoms."""
        return [x.get(k) for a in w.get("atoms") or [] if isinstance(a, dict)
                for f, k in (("verification", "type"), ("expected_output", "kind")) for x in a.get(f) or [] if isinstance(x, dict)]

    def _check_problem(self, w):
        """P89 (D558): a check Adaptation stated that cannot stand ("code" with no test check, or neither code nor judge)."""
        m = model_choice.check_problem(w.get("check"), self._check_signals(w))
        return [m] if m else []

'''),
    Over("P89", "j2.py", r'''                self._place_wf(wf, w, src)
            add_workflow_agent(wf["id"])
''', r'''                self._place_wf(wf, w, src)
                how = model_choice.how(wf.get("certainty"), w.get("check"), w.get("check_reason"), self._check_signals(wf),
                                       self._general())      # P89 (D558): its zone and its check pick its model and effort
                if how is not None:
                    wf["how"] = how
            add_workflow_agent(wf["id"])
'''),
    Over("P89", "j2.py", r'''                      + "}",
                      f"RUN ENVELOPE CHECK for {json.dumps(w)}: over limit ({'; '.join(over)}). Budget "
                      f"{self.spent}/{self.budget} used. HOLD it (it doesn't run; Coordination carries on with other "
''', r'''                      + "}",
                      f"RUN ENVELOPE CHECK for {json.dumps({k: v for k, v in w.items() if k not in self.HOW_KEYS})}: "      # P89 (D558)
                      f"over limit ({'; '.join(over)}). Budget "
                      f"{self.spent}/{self.budget} used. HOLD it (it doesn't run; Coordination carries on with other "
'''),
    Over("P89", "j2.py", r'''                                + ".", checks=w["id"])
        self.save("workflows.json", self.workflows)
''', r'''                                + ".", checks=w["id"])
        if failed and w.get("how"):      # P89 (D558): a workflow's failed check runs; its builder takes the backup model after two
            w["check_fails"] = as_int(w.get("check_fails")) + 1
        self.save("workflows.json", self.workflows)
'''),
    Over("P89", "agents/j2/adaptation.md", r'''  completion_check: observable pass/fail test
  capabilities: tools or access required
''', r'''  completion_check: observable pass/fail test
  check: code | judge   # code: a test that code runs decides pass or fail; judge: only Audit's judgment decides
  check_reason: one sentence
  capabilities: tools or access required
'''),
    Over("P89", "agents/j2/adaptation.md", r'''```

''', r'''```

## Check: a test or a judge

Every workflow says how its result is checked. This and its certainty zone decide which model builds it.

- `code`: a test that code runs decides pass or fail. One of its atoms must then carry a test check (`test-passed`, `named-test` or `behavior-steps`, or an expected output of kind `test` or `behavior`). The validator refuses `code` without one.
- `judge`: only Audit's judgment decides, or a wrong result is expensive to undo because later workflows build on it.

Say `judge` when in doubt: a false `code` sends hard work to a weaker model.

'''),
    # ---- P97 (D571): on Windows a planned real run starts only in a ready sandbox: 1 overlay edit(s)
    Over("P97", "j2.py", r'''            return False
        if w["id"] not in self.real_run_unjudged and self._env_stops_real_run(w, w["real_run"]):      # P42 (D447): its packages or an import are missing: back to the build
''', r'''            return False
        if w["id"] not in self.real_run_unjudged and (why := llm.real_run_refusal()):      # P97 (D571): Windows, no ready sandbox: not run, and the run says why
            return self._dry_run_refused(w, r, why)
        if w["id"] not in self.real_run_unjudged and self._env_stops_real_run(w, w["real_run"]):      # P42 (D447): its packages or an import are missing: back to the build
'''),
    # ---- P119 (D599, bug SUT-63): the audit finding's criterion is capped where it becomes a done-when item; both lines are P54's text, so these are overlays
    Over("P119", "j2.py", r'''        g, t = self.goal, str(f["criterion"]).strip()
''', r'''        g, t = self.goal, cap_item(str(f["criterion"]).strip())      # P119 (D599)
'''),
    Over("P119", "j2.py", r'''and str(x.get("criterion") or "").strip() and str(x["criterion"]).strip() not in have]
''', r'''and str(x.get("criterion") or "").strip() and cap_item(str(x["criterion"]).strip()) not in have]      # P119 (D599)
'''),
    # ---- P117 (D598): `checks_failed` is code's own flag too (laid over P115's CODE_FLAGS), and a part carries it (laid over P115's part key)
    Over("P117", "j2.py", r'''CODE_FLAGS = ("awaiting_real_run",)      # P115 (D597): keys code stamps on a workflow row; no agent's state of the workflows shows them
''', r'''CODE_FLAGS = j2_studio.UNSETTLED      # P115 (D597), P117 (D598), P136 (D614): keys code stamps on a workflow row (one tuple, j2_studio's); no agent's state of the workflows shows them
'''),
    Over("P117", "j2_studio.py", r'''                    "awaiting_real_run": bool(last.get("awaiting_real_run")) and last.get("status") == "done"})      # P115 (D597): built, waits for its real run
''', r'''                    **{k: bool(last.get(k)) and last.get("status") == "done" for k in UNSETTLED}})      # P115 (D597): awaiting_real_run, P117 (D598): checks_failed, P136 (D614): one tuple
'''),
    # ---- P123 (D601, SUT-60): a proposal that depends on one the same call refuses is refused with it (it never registers with a dead dependency)
    Over("P123", "j2.py", r'''def norm(wfs):
''', r'''def deps_first(batch):
    """P123 (D601): batch with each row after the rows of the same batch it depends on (by id or name), the batch's own order kept otherwise
    (a row listed first that a later row needs is moved after it; a dependency cycle is cut where it closes). _register checks a row after
    the rows it depends on, so it knows which of them were refused."""
    at, out, seen = {}, [], set()
    for i, x in enumerate(batch):
        for k in ("id", "name"):
            if x.get(k):
                at.setdefault(str(x[k]), i)

    def visit(i):
        if i not in seen:
            seen.add(i)
            for d in batch[i].get("dependencies") if isinstance(batch[i].get("dependencies"), list) else []:
                if str(d) in at:
                    visit(at[str(d)])
            out.append(batch[i])
    for i in range(len(batch)):
        visit(i)
    return out


def norm(wfs):
'''),
    Over("P123", "j2.py", r'''NOT_EDITABLE = {"change_plan", "audit_job", "priority_refused", "counter_limit", "no_price", "parts", "floor", "sections_cost",
                "cost_zero", "over_budget", "underpriced", "parked"}      # a rejection by these rules is about money or scope: no edit decides it
BATCH_RULES = {"real_run_covers", "real_run_checks", "dependencies", "atom_problems"}      # rules that also read the other rows of a proposal
''', r'''# P123 (D601): one row per rejection rule (the first element of a rejection's key) with what is true of it. "money_or_scope": the rejection is about
# money or scope, so no edit decides it (NOT_EDITABLE); "batch": it also reads the other rows of the proposal (BATCH_RULES). A rule with no flag is
# editable and reads its own row only. A rule of _register or of the validator that is not a row here fails tests/engine/test_engine_patches.py, so
# a new rule cannot be left out of either set.
REJECT_RULES = {
    "change_plan": {"money_or_scope"}, "parked": {"money_or_scope"}, "audit_job": {"money_or_scope"}, "priority_refused": {"money_or_scope"},
    "counter_limit": {"money_or_scope"}, "no_price": {"money_or_scope"}, "parts": {"money_or_scope"}, "floor": {"money_or_scope"},
    "sections_cost": {"money_or_scope"}, "cost_zero": {"money_or_scope"}, "over_budget": {"money_or_scope"}, "underpriced": {"money_or_scope"},
    "real_run_covers": {"batch"}, "real_run_checks": {"batch"}, "dependencies": {"batch"}, "atom_problems": {"batch"}, "dependency_refused": {"batch"},
    "missing": set(), "sections": set(), "no_section": set(), "judge": set(), "inputs_first": set(), "cause_change": set(),
    "real_run": set(), "real_run_expect": set(), "real_run_env": set(), "real_run_hosts": set(), "real_run_sends": set(),
    "atoms_checked": set(), "corrected_check": set(), "unkeyed": set(),
}
NOT_EDITABLE = {r for r, f in REJECT_RULES.items() if "money_or_scope" in f}
BATCH_RULES = {r for r, f in REJECT_RULES.items() if "batch" in f}


def rule_root(key):
    """P123 (D601): the rule behind a rejection's key: its first element, or for a refusal that follows another (`dependency_refused`) the rule of
    the row it depends on, which is the second. Read by what is true of the refusal's cause (a resend that cannot help); the P52 bookkeeping
    (`refused_sig`, `_repeat_stop`, `_fix_rejected`, `_drop_identical`) reads the first element on purpose: a `dependency_refused` row is itself editable
    (its `dependencies` can be changed) and reads the batch, whatever refused the row it names."""
    if not key:
        return ""
    return key[1] if key[0] == "dependency_refused" and len(key) > 1 else key[0]
'''),
    Over("P123", "j2.py", r'''        if plan_ix:
            batch.sort(key=lambda x: plan_ix.get(x.get("name"), 10 ** 6))
''', r'''        if plan_ix:
            batch.sort(key=lambda x: plan_ix.get(x.get("name"), 10 ** 6))
        batch = deps_first(batch)      # P123 (D601): a refusal is known before the rows that depend on it are checked
'''),
    Over("P123", "j2.py", r'''        for w in batch:
            c, name = granted(w), w.get("name") or "?"
''', r'''        refused_at, mark = {}, len(self.rejections)      # P123 (D601): the rejection each row of the batch got, by its position in it
        for nth, w in enumerate(batch):      # P123 (D601): nth, for the rows before w
            if nth:      # the row before this one is done: what it was refused with, if anything
                self._note_refusal(batch[nth - 1], nth - 1, mark, refused_at)
                mark = len(self.rejections)
            c, name = granted(w), w.get("name") or "?"
'''),
    Over("P123", "j2.py", r'''        for x in self.rejections[n0:]:      # P52 (D468): the same work in the same state would be refused for the same reason
''', r'''        if batch:      # P123 (D601): the last row's refusal too
            self._note_refusal(batch[-1], len(batch) - 1, mark, refused_at)
        for x in self.rejections[n0:]:      # P52 (D468): the same work in the same state would be refused for the same reason
'''),
    Over("P123", "j2.py", r'''            why = [self._reject(n, "; ".join(m), ("atoms_checked",)) for n, m in bad.items()]      # key: P22 (D431)
''', r'''            why = [self._reject(n, "; ".join(m), ("atoms_checked",)) for n, m in bad.items()]      # key: P22 (D431)
            self.__dict__.setdefault("refused_idents", set()).update(      # P123 (D601): refused rows are known by the ids and names they state
                str(w[k]) for w, _ in badrows for k in ("id", "name") if w.get(k))
'''),
    Over("P123", "j2.py", r'''        self._event("validator", "role_refusal" if "Audit's job" in reason else "refused", f"{name}: {reason}")
''', r'''        self._event("validator", "role_refusal" if key and key[0] == "audit_job" else "refused", f"{name}: {reason}")      # P123 (D601): by the rule, never by the words of a reason
'''),
    Over("P123", "j2.py", r'''                      else self._underpriced(w, rc, covered) if RATES
                      else None) or (f"it costs {c}, over the {remaining} left in the budget" if c > remaining else None)
''', r'''                      else (underpriced_why := self._underpriced(w, rc, covered)) if RATES      # P123 (D601): kept, for the key below
                      else None) or budget_why
'''),
    Over("P123", "j2.py", r'''            reason = (f"a check or report on the {self.out['label']} is Audit's job, not a workflow"
''', r'''            budget_why = f"it costs {c}, over the {remaining} left in the budget" if c > remaining else None      # P123 (D601): the last rule of the reason chain
            underpriced_why = None      # set by the chain's own last test, when it is reached
            reason = (f"a check or report on the {self.out['label']} is Audit's job, not a workflow"
'''),
    Over("P123", "j2.py", r'''                    (("over_budget",), reason == f"it costs {c}, over the {remaining} left in the budget"),
''', r'''                    (("over_budget",), budget_why and not underpriced_why),      # P123 (D601): the rules above are off, and the rate-card test gave no reason: the budget did
'''),
    Over("P123", "j2.py", r'''                        and "left in the budget" not in reason and name not in self.change.setdefault("resend", []):
''', r'''                        and rule_root(key) != "over_budget" and name not in self.change.setdefault("resend", []):      # P123 (D601): by the rule, also behind a dependency
'''),
    Over("P123", "j2.py", r'''            rc, unknown = price(w)
''', r'''            rc, unknown = price(w)
            dead, dead_why, dead_root = self._refused_in(w, batch[:nth], refused_at)      # P123 (D601)
'''),
    Over("P123", "j2.py", r'''                      else "its cost is 0" if c <= 0
''', r'''                      else "its cost is 0" if c <= 0
                      else dead_why if dead      # P123 (D601): after every rule about the row itself, money and scope included
'''),
    Over("P123", "j2.py", r'''                    (("cost_zero",), c <= 0),
''', r'''                    (("cost_zero",), c <= 0),
                    (("dependency_refused", dead_root), dead),      # P123 (D601): the rule that refused what it depends on is in the key
'''),
    Over("P123", "j2.py", r'''    def _dep_names(self, batch=()):
''', r'''    def _note_refusal(self, row, nth, mark, refused_at):
        """P123 (D601): `row`, the nth of the batch _register is checking, was refused when a rejection was made since `mark`: the last one is its
        (refused_at, by position, so a row is never found by its name) and the ids and name the row states itself are what _dead_deps knows it by
        (refused_idents). A row that states neither adds none: no sentinel name stands for it."""
        if len(self.rejections) > mark:
            refused_at[nth] = self.rejections[-1]
            self.__dict__.setdefault("refused_idents", set()).update(str(row[k]) for k in ("id", "name") if row.get(k))

    def _refused_in(self, w, rows, refused_at):
        """P123 (D601): ([dependencies of w that name one of the rows before it in this proposal (rows) and no workflow of this run: the row
        did not register, so the validator refused it], the reason, the rule at the root of it). The reason says why each was refused: the
        rejection that row got, found by the row's position in the batch (refused_at, `_note_refusal`); the root is the rule that refused the
        row (the rule behind it when that row was itself refused for a dependency), one an edit can settle if any dependency has one, so the key
        says whether a resend could fix it."""
        known = set(self._dep_names())
        ids = lambda r: {str(r[k]) for k in ("id", "name") if r.get(k)}
        deps = [str(d) for d in (w.get("dependencies") if isinstance(w.get("dependencies"), list) else [])]
        at = {d: next(i for i, r in enumerate(rows) if d in ids(r)) for d in dict.fromkeys(deps)
              if d not in known and any(d in ids(r) for r in rows)}
        said, roots = [], []
        for d, i in at.items():
            x = refused_at.get(i) or {}
            roots.append(rule_root(x.get("key") or ("unkeyed",)))
            said.append(str(x.get("reason", "")) if len(at) == 1 else f"{d!r}: {x.get('reason', '')}")
        root = next((r for r in roots if r not in NOT_EDITABLE), roots[0] if roots else "")
        dead = list(at)
        return dead, (f"it depends on {and_list(repr(d) for d in dead)}, which {'was' if len(dead) == 1 else 'were'} refused in this same proposal "
                      f"({'; '.join(said)}); a workflow cannot wait for work that will not exist: fix {'it' if len(dead) == 1 else 'them'} and send "
                      "both again, or take the dependency out") if dead else "", root

    def _dep_names(self, batch=()):
'''),
    # ---- P124 (D601, SUT-60): a workflow whose dependency is refused, unfunded or skipped is held by code, and its hold goes to the Requester's one question or the park
    Over("P124", "j2.py", r'''    def _unknown_deps(self, w, batch=()):
''', r'''    def _dead_deps(self, w):
        """P124 (D601): {a dependency of w, as w writes it: why it is never built} for each one that names work this run will not build:
        "refused" (a proposal the validator refused, known by the id or name it stated itself, and no workflow of the run),
        "unfunded" (Priority left the workflow of that name unfunded: the budget cannot pay for it) or "skipped" (a send that was skipped).
        A name that a workflow waiting, held, running or done also carries is not dead, nor one left unbuilt on purpose (_park parks what
        waits for it) or a failed one (P94, D563 reads it)."""
        keys = lambda x: {str(x[k]) for k in ("id", "name", "proposal_id") if x.get(k)}
        every = list(self.past_workflows) + list(self.workflows)
        of = lambda ok: set().union(set(), *(keys(x) for x in every if ok(x)))
        going = of(lambda x: x["status"] in ("registered", "held", "running", "done") or self._is_parked(x))
        unfunded, skipped = of(lambda x: x["status"] == "unfunded"), of(lambda x: x["status"] == "skipped")
        refused = set(self.__dict__.get("refused_idents", ()))      # the ids and names that refused proposals stated themselves (_note_refusal): never a display name or a sentinel
        known, out = set(self._dep_names()), {}
        for d in dict.fromkeys(str(d) for d in (w.get("dependencies") if isinstance(w.get("dependencies"), list) else [])):
            why = None if d in going else "unfunded" if d in unfunded else "skipped" if d in skipped else "refused" if d in refused and d not in known else None
            if why:
                out[d] = why
        return out

    def _dead_plain(self, w):
        """P124 (D601): code's own words for what a workflow needs that is never built ("it needs u, which was skipped"), for the hold, the
        question and the park. It names the workflow's own name, never an id."""
        called = {str(x[k]): x["name"] for x in list(self.past_workflows) + list(self.workflows) for k in ("id", "name", "proposal_id") if x.get(k) and x.get("name")}
        called.update({str(r["id"]): n for n, r in self.repeat_rows.items() if r.get("id")})
        return "; ".join(f"it needs {self._called(called.get(d, d))}, which {DEAD_WHY[why]}" for d, why in self._dead_deps(w).items())

    def _unknown_deps(self, w, batch=()):
'''),
    Over("P124", "j2.py", r'''        failed = lambda w: [d for d in deps(w) if d in known and d not in done and d not in live]
''', r'''        failed = lambda w: [d for d in deps(w) if d in known and d not in done and d not in live]
        dead = {w["id"]: self._dead_deps(w) for w in todo}      # P124 (D601): work this run will not build
'''),
    Over("P124", "j2.py", r'''                 "waits_for": [d for d in deps(w) if d in known and d not in done and d not in failed(w)],
                 "unknown_dependencies": [d for d in deps(w) if d not in known],
''', r'''                 "waits_for": [d for d in deps(w) if d in known and d not in done and d not in failed(w) and d not in dead[w["id"]]],
                 "unknown_dependencies": [d for d in deps(w) if d not in known and d not in dead[w["id"]]],
                 **({"dead_dependencies": dead[w["id"]]} if dead[w["id"]] else {}),      # P124 (D601): only on a row that has one
'''),
    Over("P124", "j2.py", r'''                          if any(r.get("failed_dependencies") for r in rows) else "") +      # P94 (D563)
''', r'''                          if any(r.get("failed_dependencies") for r in rows) else "") +      # P94 (D563)
                          ("dead_dependencies: name -> why it is never built (refused: the validator refused it; unfunded: the budget cannot pay for it; "
                           "skipped: it was skipped), so a workflow that needs one cannot be built and code holds it; "
                           if any(r.get("dead_dependencies") for r in rows) else "") +      # P124 (D601)
'''),
    Over("P124", "j2.py", r'''        held = {x.get("id"): x.get("missing") for x in sched.get("holds") or [] if x.get("id") in ids}
''', r'''        held = {x.get("id"): x.get("missing") for x in sched.get("holds") or [] if x.get("id") in ids}
        for r in rows:      # P124 (D601): a workflow that needs work this run will not build is held whatever Coordination says (a lifted hold, below, stays lifted)
            if r.get("dead_dependencies"):
                held.setdefault(r["id"], self._dead_plain(self._wf(r["id"])))
'''),
    Over("P124", "j2.py", r'''        ids = [i for i in held if not waits[i]]
''', r'''        ids = [i for i in held if not waits[i] and not self._dead_deps(self._wf(i))]      # P124 (D601): work never built is no missing field
'''),
    Over("P124", "j2.py", r'''            w, mine = self._wf(i), [x for x in problems if x["id"] == i]
''', r'''            w, mine = self._wf(i), [x for x in problems if x["id"] == i]
            dead = self._dead_deps(w)      # P124 (D601): what it needs is never built: no first bounce, and no edit (`dead` decides it below, not what HOLD_FIELDS lists)
            if dead:
                self.plain[i] = self._dead_plain(w)
'''),
    Over("P124", "j2.py", r'''            again = bool(pairs & log["pairs"]) or log["now"] == now or log["n"] > HOLD_MAX
''', r'''            again = bool(pairs & log["pairs"]) or log["now"] == now or log["n"] > HOLD_MAX or bool(dead)      # P124 (D601)
'''),
    Over("P124", "j2.py", r'''            if log["edits"] < HOLD_EDITS and not (pairs or {("", "")}) <= log["decided"]:
''', r'''            if not dead and log["edits"] < HOLD_EDITS and not (pairs or {("", "")}) <= log["decided"]:      # P124 (D601)
'''),
    Over("P124", "j2.py", r'''REFUSED_PLAIN = "its plan did not pass the checks and the team could not settle it"
''', r'''REFUSED_PLAIN = "its plan did not pass the checks and the team could not settle it"
DEAD_WHY = {"refused": "was refused by the validator", "unfunded": "could not be paid for under the budget", "skipped": "was skipped"}      # P124 (D601): code's own words, by why a dependency is never built
'''),
)

# ---- P125 (D602, SUT-62): Audit reads a folder or a document up to the room its model has, not a flat SITE_LIMIT. Overlays on P58's `_audit_text` (and
# the P105 text inside it): one method is added and the places that read SITE_LIMIT there change; SITE_LIMIT itself and every other reader of it (the
# page audit, the builders' whole-file views and warning) are untouched.
AUDIT_LIMIT_EDITS = (
    Over("P125", "j2.py", r"""        happens. A longer one is never cut silently. A folder whose files (_out_files) still rebuild the stored text is
""", r"""        happens; so, P125 (D602), does one within _audit_limit(), which is SITE_LIMIT or more for a model that has the room. A longer one
        is never cut silently. A folder whose files (_out_files) still rebuild the stored text is
"""),
    Over("P125", "j2.py", r"""        changed since this version was published, gets its first SITE_LIMIT characters. Either way code says so: a note
""", r"""        changed since this version was published, gets its first _audit_limit() characters. Either way code says so: a note
"""),
    Over("P125", "j2.py", r"""        if len(doc) <= SITE_LIMIT:
            return doc
        n, files = len(self.sites), self._out_files() if self.folder else []
""", r"""        if len(doc) <= SITE_LIMIT:      # P125 (D602): the old limit is the floor of the new one, so no router is asked about a text that fitted before
            return doc
        limit = self._audit_limit(rest)      # P125 (D602)
        if len(doc) <= limit:
            return doc
        n, files = len(self.sites), self._out_files() if self.folder else []
"""),
    Over("P125", "j2.py", r"""            text, cut, missing = self.pack_files(files, SITE_LIMIT, first)
""", r"""            text, cut, missing = self.pack_files(files, limit, first)
"""),
    Over("P125", "j2.py", r"""            text, cut, missing = doc[:SITE_LIMIT], [], []
""", r"""            text, cut, missing = doc[:limit], [], []
"""),
    Over("P125", "j2.py", r"""                                         f"{SITE_LIMIT:,}); {len(cut)} file(s) cut, {len(missing)} not received")
""", r"""                                         f"{limit:,}); {len(cut)} file(s) cut, {len(missing)} not received")
"""),
    Over("P125", "j2.py", r"""Audit gets only the first {SITE_LIMIT:,} and is "
""", r"""Audit gets only the first {limit:,} and is "
"""),
    Over("P125", "j2.py", r"""and you get only the first {SITE_LIMIT:,}.\n"
""", r"""and you get only the first {limit:,}.\n"
"""),
    Over("P125", "j2.py", r"""and Audit gets at most {SITE_LIMIT:,}. {len(cut)} file(s) "
""", r"""and Audit gets at most {limit:,}. {len(cut)} file(s) "
"""),
    Over("P125", "j2.py", r"""and you get at most {SITE_LIMIT:,}. "
""", r"""and you get at most {limit:,}. "
"""),
    Over("P125", "j2.py", r"""    def _audit_text(self, doc, crit):
""", r'''    def _audit_limit(self, rest):
        """P125 (D602): how much of a folder or a document Audit is sent: SITE_LIMIT at least, more when every model this Audit call may run on
        has the room (llm.audit_limit, engine/audit_window.py), whatever `rest` characters of the prompt are not that text. The characters per token
        are the declared ones (calls.jsonl holds only the provider's total input tokens, which are not a text's density). Read only by _audit_text:
        a page's audit and the builders' views keep SITE_LIMIT."""
        return llm.audit_limit(SITE_LIMIT, rest=rest, **self._ask_tag("audit", "agent_turn", self.calls + 1, self.atom or None))

    def _note_rest(self, fn, chars):
        """P125 (D602): what a call of `fn` sent besides its task (the role's prompt, the state, the chat). `rest_chars` keeps the last measure of each
        function, the last key being the latest call's: Audit's next prompt carries what its own last call did, else what the last call did."""
        rests = self.__dict__.setdefault("rest_chars", {})
        rests.pop(fn, None)
        rests[fn] = chars

    def _audit_call(self, doc, crit, fmt, prefix, mock):
        """P125 (D602): Audit's call on a folder or a document. `prefix` is its task up to the text; the text follows, within the room the model
        has once the rest of the prompt is counted: the prefix, and what `call` puts around a task (the role's prompt, the state, the chat), as
        Audit's own last call measured it (`rest_chars["audit"]`, set in `call`), else as the last call of another function that was not a builder's
        did. No call is made to measure it."""
        rests = self.__dict__.get("rest_chars") or {}
        rest = len(prefix) + (rests["audit"] if "audit" in rests else next(reversed(rests.values()), 0))
        return self.call("audit", fmt, prefix + self._audit_text(doc, crit, rest), mock, max_tokens=1600)      # P58 (D476)

    def _audit_text(self, doc, crit, rest=0):
'''),
    Over("P125", "j2.py", r"""        if self.calls and call_delay():
            time.sleep(call_delay())
        self.calls += 1
        self.thinking = fn
        t0 = time.time()
""", r"""        if not is_wf_agent(fn):      # P125 (D602): what a call sends besides its task, per function (_note_rest)
            self._note_rest(fn, len(system) + len(user) - len(task))
        if self.calls and call_delay():
            time.sleep(call_delay())
        self.calls += 1
        self.thinking = fn
        t0 = time.time()
"""),
    Over("P125", "j2.py", r"""        r = self.call("audit", '{"say": str, "read": str (what you read: each section and roughly how long it is), '
""", r"""        r = self._audit_call(doc, crit, '{"say": str, "read": str (what you read: each section and roughly how long it is), '
"""),
    Over("P125", "j2.py", r"""                      + ("(markdown):\n" if self.doc else "(every file in its folder, each after a --- path --- line):\n")
                      + self._audit_text(doc, crit), mock, max_tokens=1600)      # P58 (D476)
""", r"""                      + ("(markdown):\n" if self.doc else "(every file in its folder, each after a --- path --- line):\n"), mock)      # P58 (D476), P125 (D602): _audit_call adds the text
"""),
)

# ---- P135 (D613, SUT-57): a workflow whose own checks did not pass is not given its real run. Overlays on P46's selector, P80's question and P46's
# "has not run" line. The source of truth is the atoms' own status (failed or escalated), not D598's `checks_failed` list (a snapshot).
REAL_RUN_HOLD_EDITS = (
    Over("P135", "j2.py", r'''    def _ran_real_run(self, wid):
''', r'''    def _checks_open(self, w):
        """P135 (D613): the ids of w's atoms whose checks did not pass, read from the atoms' own status as the engine sets it (_run_checks,
        _adaptation_atom_failed): failed or escalated. An atom with no status or whose check could not run is not here: P59's _unchecked stops
        every real run for those. D598's `checks_failed` is a snapshot written at the end of a build; the atoms are live."""
        return [a["id"] for a in w.get("atoms") or [] if isinstance(a, dict) and a.get("status") in ("failed", "escalated")]

    def _ran_real_run(self, wid):
'''),
    Over("P135", "j2.py", r"""        w = next((x for x in self.workflows if x.get("real_run") and x["status"] == "done"
                  and (x["id"] in self.real_run_unjudged or not self._ran_real_run(x["id"]))), None)
""", r"""        w = next((x for x in self.workflows if x.get("real_run") and x["status"] == "done"
                  and (x["id"] in self.real_run_unjudged or (not self._ran_real_run(x["id"]) and not self._checks_open(x)))), None)      # P135 (D613)
"""),
    Over("P135", "j2.py", r"""            if row is None:
                out.append(f"{w['id']}'s real run has not run")
""", r"""            if row is None:
                out.append(f"{w['id']}'s real run has not run" + (f": its build's checks did not pass ({', '.join(open_)})" if (open_ := self._checks_open(w)) else ""))      # P135 (D613)
"""),
)

# ---- P136 (D614, SUT-57): one rule for "settled": done and no flag code stamped on it (UNSETTLED, in j2_studio). The summary, the studio's part
# counters and the web counters use it, so a part that waits for its real run or whose checks failed is counted the same way everywhere.
SETTLED_EDITS = (
    Edit("P136", "j2_studio.py", r'''DONE_NOT = ("done", "failed", "refused", "unfunded")
''', r'''DONE_NOT = ("done", "failed", "refused", "unfunded")
UNSETTLED = ("awaiting_real_run", "checks_failed")      # P136 (D614): the flags code stamps on a done workflow or part that is not a clean finish (D597, D598)


def flagged(x):
    """P136 (D614): a workflow row or a part that wears one of the UNSETTLED flags. "Settled" is done and not flagged: one rule for the run summary, the
    part counters and the page's counters."""
    return any(x.get(k) for k in UNSETTLED)


'''),
    Edit("P136", "j2_studio.py", r'''            "done": sum(1 for p in ps if p["st"] == "done"), "total": len(ps)}
''', r'''            "done": sum(1 for p in ps if p["st"] == "done" and not flagged(p)), "total": len(ps)}      # P136 (D614)
'''),
    Edit("P136", "j2_studio.py", r'''"check": {"parts_done": sum(1 for p in mine if p["st"] == "done"), "parts": len(mine),''', r'''"check": {"parts_done": sum(1 for p in mine if p["st"] == "done" and not flagged(p)), "parts": len(mine),      # P136 (D614)
                     '''),
    Over("P136", "j2.py", r'''                              "done": sum(w["status"] == "done" and not w.get("awaiting_real_run") for w in self._all_wfs()),      # P115 (D597): built, waiting for its real run, is counted apart
                              "built_waiting_real_run": sum(bool(w.get("awaiting_real_run")) for w in self._all_wfs()),
''', r'''                              "done": sum(w["status"] == "done" and not j2_studio.flagged(w) for w in self._all_wfs()),      # P115 (D597), P136 (D614): built, waiting for its real run, or with failed checks, is counted apart
                              "built_waiting_real_run": sum(bool(w.get("awaiting_real_run")) for w in self._all_wfs()),
                              "built_checks_failed": sum(bool(w.get("checks_failed")) for w in self._all_wfs()),      # P136 (D614)
'''),
)


# D591 (9 Dec 2026): the document chain is deleted. P137 is the code (j2.py and four more modules: the stages of a chain of documents, their
# charter, their agent outputs, the LLD as a blueprint, the board's changes to a document, the content door, the checks only a PRD, HLD or LLD
# used), P138 the data and the module that went with it (the seven document types of `artifacts/types.json`, `conditions/`, `templates/`,
# `j2_artifact_lib.py`: not taken from J2 any more, REMOVED_TYPE_FILES and CODE). Both are overlays, laid over the finished text of everything
# above: what they delete is text J2 or an earlier patch wrote, and what an overlay deletes whole takes its patch's lines with it (apply_edits).
# Each block is written by comparing the text this script derives without it with the file in the tree (the reviewer's check is `--check`), one
# hunk per change with the lines around it that make it unique.
CHAIN_EDITS = (
# BEGIN GENERATED P137 j2.py
    Over("P137", "j2.py", r'''import hashlib
from functools import lru_cache, partial, reduce
from typing import List''', r'''import hashlib
from functools import lru_cache, partial
from typing import List'''),
    Over("P137", "j2.py", r'''
from . import j2_artifact_lib
from . import j2_artifacts''', r'''
from . import j2_artifacts'''),
    Over("P137", "j2.py", r'''    return key[1] if key[0] == "dependency_refused" and len(key) > 1 else key[0]
WORK_KEYS = ("kind", "goal_gap", "purpose", "outputs", "completion_check", "dependencies", "covers", "fixes", "sections", "lld_sections",
             "atoms", "real_run", "revises", "replaces", "parts", "estimated_resources", "cause_change")''', r'''    return key[1] if key[0] == "dependency_refused" and len(key) > 1 else key[0]
WORK_KEYS = ("kind", "goal_gap", "purpose", "outputs", "completion_check", "dependencies", "covers", "fixes", "sections",
             "atoms", "real_run", "revises", "replaces", "parts", "estimated_resources", "cause_change")'''),
    Over("P137", "j2.py", r'''        t, target, label = c.get("type"), c.get("target"), str(c.get("text") or "")
        if t == "lld-slice":          # written by code at registration (the LLD slice is in "spec"), never by Adaptation
            continue
        if t in HEADING_CHECKS:''', r'''        t, target, label = c.get("type"), c.get("target"), str(c.get("text") or "")
        if t in HEADING_CHECKS:'''),
    Over("P137", "j2.py", r'''                                f"CSS/JS), expected {expect}"}
        if t == "lld-slice":
            ok, ev = lld_check(page, c.get("spec") or {})
            return {"actual": ok, "pass": ok, "evidence": ev}
        if t == "behavior-steps":''', r'''                                f"CSS/JS), expected {expect}"}
        if t == "behavior-steps":'''),
    Over("P137", "j2.py", r'''    return next((b for _, h, b in md_sections(doc) if want and squash(h).startswith(want)), None)


def md_replace_section(doc, heading, text):
    """The document with the body under `heading` replaced by `text` (the heading line is kept, the rest of the
    document is untouched). The document unchanged when it has no such heading."""
    lines, want = str(doc).splitlines(), squash(strip_md(heading))
    heads = [(i, len(m[1]), squash(strip_md(m[2]))) for i, ln in enumerate(lines) if (m := MD_HEADING.match(ln))]
    for k, (i, lv, h) in enumerate(heads):
        if want and h.startswith(want):
            end = next((j for j, l2, _ in heads[k + 1:] if l2 <= lv), len(lines))
            body = str(text).strip("\n")
            return "\n".join(lines[:i + 1] + ["", body, ""] + lines[end:])
    return str(doc)
''', r'''    return next((b for _, h, b in md_sections(doc) if want and squash(h).startswith(want)), None)
'''),
    Over("P137", "j2.py", r'''ASSUMPTIONS_HEADING = "Assumptions to confirm"
PRACTICE = re.compile(r"\bRecommended practice:\s*(.+)", re.I)      # a type with "recommended_practice" allows these
NO_ACTIONS = "have no actions in this version"
WINDOW = re.compile(r"\b(?:per|a|an|each|every|over|within|during|in|by|after|for)\s+(?:the\s+)?(?:first\s+|next\s+)?"
                    r"(?:\d+\s+)?(?:days?|weeks?|months?|terms?|semesters?|quarters?|years?|hours?|sessions?|launch)\b|"
                    r"\b(?:daily|weekly|monthly|quarterly|yearly|annually)\b|measurement window not set", re.I)


def doc_assumptions(doc):
    """The text of every "Assumption:" line a builder wrote (not the closing section code makes from them)."""
    body = re.split(rf"(?m)^##\s+{ASSUMPTIONS_HEADING}\s*$", str(doc))[0]
    return [m.group(1).strip() for ln in strip_md(body).splitlines() if (m := ASSUMPTION.search(ln))]


VERSION_NOTE = re.compile(r"(?m)^\s*(?:[-*+]\s*)?Version \d+: (?:Q-\d+, )?.*$")      # written by code, not by an agent


def without_assumptions(doc):
    """The document without its Assumption: lines, the closing assumptions section and the version notes code writes
    when a board answer changes a section: what must come from the brief."""
    body = re.split(rf"(?m)^##\s+{ASSUMPTIONS_HEADING}\s*$", str(doc))[0]
    body = VERSION_NOTE.sub("", body)
    return "\n".join(ln for ln in body.splitlines() if not ASSUMPTION.search(strip_md(ln)))


def doc_names(text):
    """Proper names a document states: capitalised words that don't start a sentence, line, list item or table cell.
    Ids (R1, G2), section headings and possessives are left out. ponytail: a capitalised common word mid-sentence
    ("the Requirements section") counts unless it is a section word; a real NER pass is the upgrade."""
    every = sum((doc_sections(k) for k in j2_types.names() if output_def(k)["sections"]), ())
    skip = {w.lower() for s in every + (ASSUMPTIONS_HEADING,) for w in s.split()} | {"i", "assumption"}
    out = set()
    for ln in strip_md(text).splitlines():
        if MD_HEADING.match(ln) or re.fullmatch(r"\s*\|?[\s|:-]*", ln):
            continue
        for seg in re.split(r"(?<=[.!?:;])\s+|\|", ln):
            words = re.findall(r"[A-Za-z][\w'-]*", re.sub(r"^\s*(?:[-*+]|\d+[.)])\s*", "", seg))
            cap = [w[0].isupper() and w.lower() not in skip and not re.fullmatch(r"[A-Z]{1,3}-?\d+", w) for w in words]
            # a sentence's first word is a name only when the next is capitalised too ("Northfield College")
            out |= {re.sub(r"'s$", "", w) for i, w in enumerate(words) if cap[i] and (i or len(cap) > 1 and cap[1])}
    return out


def user_groups(goal):
    """The user groups the charter names (user_groups: [str] or [{"name"}]). Never split from the "users" text."""
    raw = [x.get("name") if isinstance(x, dict) else x for x in (goal or {}).get("user_groups") or []]
    return [re.sub(r"^(?:the|its|our)\s+", "", str(x).strip().rstrip("."), flags=re.I) for x in raw if str(x or "").strip(" .")]
''', r'''ASSUMPTIONS_HEADING = "Assumptions to confirm"


def doc_assumptions(doc):
    """The text of every "Assumption:" line a builder wrote (not the closing section code makes from them)."""
    body = re.split(rf"(?m)^##\s+{ASSUMPTIONS_HEADING}\s*$", str(doc))[0]
    return [m.group(1).strip() for ln in strip_md(body).splitlines() if (m := ASSUMPTION.search(ln))]
'''),
    Over("P137", "j2.py", r'''        return not bad, f"missing or empty: {', '.join(bad)}" if bad else f"all {len(sections)} sections present, none empty"
    if k == "ids-sequential":
        body, p = md_section(doc, cond["section"]), cond["prefix"]
        ids = md_ids(body or "", p)
        ok = bool(ids) and ids == list(range(1, len(ids) + 1))
        return ok, (f"no {cond['section']} section" if body is None else f"no {p}1, {p}2, ... ids" if not ids else
                    f"{p}1 to {p}{len(ids)}, unique and in order" if ok else
                    f"ids {', '.join(f'{p}{i}' for i in ids)}: not unique and sequential from {p}1")
    if k == "facts-present-all":''', r'''        return not bad, f"missing or empty: {', '.join(bad)}" if bad else f"all {len(sections)} sections present, none empty"
    if k == "facts-present-all":'''),
    Over("P137", "j2.py", r'''        return not missing, f"missing: {missing}" if missing else f"all {len(facts)} exact fact(s) appear"
    if k == "groups-covered":
        groups, req = user_groups(g), squash(strip_md(md_section(doc, cond.get("section", sec_name("prd", "requirements"))) or ""))
        said = squash(strip_md(doc))
        stem = lambda x: squash(x)[:-1] if squash(x).endswith("s") else squash(x)     # "students" -> "student"
        miss = [x for x in groups if stem(x) not in req and not re.search(
            rf"{re.escape(squash(x))} ha(?:ve|s) no actions in this version", said)]
        return not miss, (f"no requirement and no \"{NO_ACTIONS}\" statement for: {', '.join(miss)}" if miss else
                          f"each of the {len(groups)} user group(s) has a requirement or a \"no actions\" statement"
                          if groups else "the charter names no user groups")
    if k == "metric-window":
        body = md_section(doc, cond.get("section", sec_name("prd", "success_metrics"))) or ""
        rows = [ln for ln in strip_md(body).splitlines() if re.match(r"\s*(?:[-*+]|\d+[.)]|\|)", ln)
                and not re.fullmatch(r"\s*\|?[\s|:-]*", ln)]
        num = [r for r in rows if re.search(r"\d", re.sub(r"\b[A-Z]{1,3}-?\d+\b", "", r))]
        bad = [" ".join(r.strip(" |-").split())[:60] for r in num if not WINDOW.search(r)]
        return not bad, (f"no measurement window: {'; '.join(bad)}" if bad else
                         f"each of the {len(num)} numeric metric(s) states a window" if num else "no numeric metrics")
    if k == "no-invented-facts":
        src, skipped = source_numbers(source)
        skip = f"; range(s) over {RANGE_CAP} numbers not expanded: {', '.join(skipped[:4])}" if skipped else ""
        if cond.get("names"):           # a document: Assumption: lines may go beyond the brief; proper names count too
            doc = without_assumptions(doc)
            names = sorted(x for x in doc_names(doc) if not re.search(rf"\b{re.escape(x.lower())}\b", source))
            extra = sorted(x for x in doc_numbers(doc) if x.lower() not in src)
            # "Recommended practice:" lines: general good practice, allowed only by a type whose data says so (the
            # condition carries "practice"); their numbers and names are checked above like any line's
            stray = [] if cond.get("practice") else [f"Recommended practice: {m.group(1).strip()[:60]} (this type allows none)"
                                                      for ln in strip_md(doc).splitlines() if (m := PRACTICE.search(ln))]
            bad = extra + names + stray
            return not bad, (f"not in the charter or the Requester's answers, and not marked Assumption: "
                             f"{', '.join(bad[:8])}" if bad else "every number, email and proper name comes from the "
                             "charter or the Requester's answers, or sits in an Assumption: line") + skip
        if page is not None:      # a website: also the numbers and emails in its tel:, mailto:, wa.me links and form actions''', r'''        return not missing, f"missing: {missing}" if missing else f"all {len(facts)} exact fact(s) appear"
    if k == "no-invented-facts":
        src, skipped = source_numbers(source)
        skip = f"; range(s) over {RANGE_CAP} numbers not expanded: {', '.join(skipped[:4])}" if skipped else ""
        if page is not None:      # a website: also the numbers and emails in its tel:, mailto:, wa.me links and form actions'''),
    Over("P137", "j2.py", r'''                                     f"{len(open_)} fact(s) still to be confirmed" if open_ else "nothing to be confirmed")
    if k == "ids-covered":
        p, src_body, in_body = cond["prefix"], md_section(doc, cond["from"]), md_section(doc, cond["in"]) or ""
        ids = md_ids(src_body or "", p)
        miss = [f"{p}{i}" for i in ids if not re.search(rf"\b{p}-?{i}\b", in_body)]
        return bool(ids) and not miss, (f"no {p}1, {p}2, ... ids in {cond['from']}" if not ids else
                                        f"no {cond['in']} entry for {', '.join(miss)}" if miss else
                                        f"each of {', '.join(f'{p}{i}' for i in ids)} has a {cond['in']} entry")
    if k == "headings-unique":
        heads = [squash(h) for lv, h, _ in md_sections(doc) if lv == 2]
        dup = sorted(set(h for h in heads if heads.count(h) > 1))
        return not dup, f"repeated heading(s): {', '.join(dup)}" if dup else f"{len(heads)} section headings, all unique"
    if k == "chain-ids":      # every id the earlier document defines appears in a section of this one
        ids = [str(x) for x in (g.get("chain") or {}).get(cond["key"]) or []]
        body = md_section(doc, cond["in"]) or ""
        miss = [i for i in ids if not re.search(rf"\b{re.escape(i)}\b", strip_md(body))]
        return not miss, (f"no {cond['in']} entry for {', '.join(miss)}" if miss else
                          f"each of {', '.join(ids)} appears in {cond['in']}" if ids else
                          f"no {cond['label']} to trace (that document wasn't requested)")
    if k == "components-have-responsibility":
        comps = parse_hld(doc)
        bad = [c["id"] for c in comps if md_words(c["responsibility"]) < 3]
        return bool(comps) and not bad, ("no C1, C2, ... components" if not comps else
                                         f"no responsibility for {', '.join(bad)}" if bad else
                                         f"each of the {len(comps)} component(s) states its responsibility")
    if k in ("lld-ids-unique", "lld-elements", "lld-fields"):
        return lld_condition(k, doc)
    return False, f"no code check named {k!r}"''', r'''                                     f"{len(open_)} fact(s) still to be confirmed" if open_ else "nothing to be confirmed")
    return False, f"no code check named {k!r}"'''),
    Over("P137", "j2.py", r'''             **dict(zip(("met", "evidence"), condition_met(c, doc, goal, source, sections, page, mech))),
             **({"severity": "warn"} if c.get("severity") == "warn" else {}),
             **({"assumptions": doc_assumptions(doc)} if c.get("names") else {})} for c in conds]
''', r'''             **dict(zip(("met", "evidence"), condition_met(c, doc, goal, source, sections, page, mech))),
             **({"severity": "warn"} if c.get("severity") == "warn" else {})} for c in conds]
'''),
    Over("P137", "j2.py", r'''                     + "".join(opt(q, j, o) for j, o in enumerate(q["options"], 1)) for i, q in enumerate(qs, 1))


''', r'''                     + "".join(opt(q, j, o) for j, o in enumerate(q["options"], 1)) for i, q in enumerate(qs, 1))
'''),
    Over("P137", "j2.py", r'''
# ---- documents as the blueprint: the LLD's sections, elements and form fields are the website builders' spec
def lld_slice(spec, ids):
    """The part of the LLD (parse_lld data) for the given section ids: those sections and their elements and fields."""
    ids = [str(i) for i in ids or []]
    return {"sections": [s for s in spec.get("sections") or [] if s["id"] in ids],
            "elements": [e for e in spec.get("elements") or [] if e["section"] in ids],
            "fields": [f for f in spec.get("fields") or [] if f["section"] in ids]}


def _has_selector(page, sel):
    sel = str(sel or "")
    if sel.startswith("#"):
        return element_by_id(page, sel[1:]) is not None
    if sel.startswith("."):
        return bool(re.search(rf"""\bclass=["'][^"']*\b{re.escape(sel[1:])}\b""", page or ""))
    return False


def lld_check(page, sl):
    """(ok, evidence) for a page against an LLD slice: every section id, element selector (and the selectors its
    behaviour names) exists, and every form field exists with its type and required flag. Code only, no browser.
    ponytail: structure, not what a click does; the behaviour steps (behavior-steps) are the upgrade."""
    bad = []
    for s in sl.get("sections") or []:
        if not s.get("anchor") or element_by_id(page, s["anchor"]) is None:
            bad.append(f"{s['id']} #{s.get('anchor')} isn't on the page")
    for e in sl.get("elements") or []:
        for sel in [e.get("selector")] + re.findall(r"`([#.][\w-]+)`", e.get("behaviour") or ""):
            if sel and not _has_selector(page, sel):
                bad.append(f"{e['id']} {sel} isn't on the page")
    for f in sl.get("fields") or []:
        scope = element_by_id(page, f["form"]) if f.get("form") else page
        tag = re.search(rf"""<(?:input|select|textarea)\b[^>]*\bname=["']{re.escape(str(f.get('name')))}["'][^>]*>""",
                        scope or "", re.I)
        if not tag:
            bad.append(f"{f['id']} field {f.get('name')} isn't in {'#' + f['form'] if f.get('form') else 'the page'}")
            continue
        ty = re.search(r"""\btype=["']([\w-]+)["']""", tag[0], re.I)
        req = bool(re.search(r"\brequired\b", tag[0], re.I))
        if (ty[1].lower() if ty else "text") != f.get("type"):
            bad.append(f"{f['id']} field {f['name']} is type {ty[1] if ty else 'text'}, the spec says {f.get('type')}")
        if req != bool(f.get("required")):
            bad.append(f"{f['id']} field {f['name']} is {'required' if req else 'optional'}, the spec says "
                       f"{'required' if f.get('required') else 'optional'}")
    n = len(sl.get("sections") or []) + len(sl.get("elements") or []) + len(sl.get("fields") or [])
    return not bad, "; ".join(bad) if bad else f"all {n} spec item(s) are on the page as written"


def lld_markup(sl, title=""):
    """Mock only: the HTML a scripted builder writes for an LLD slice (sections, elements that show their result,
    forms with their fields)."""
    out = ""
    for s in sl.get("sections") or []:
        inner = f"<h2>{html.escape(re.sub(r'[0-9]', '', title))}</h2>"
        for e in [x for x in sl.get("elements") or [] if x["section"] == s["id"]]:
            sel = e.get("selector") or ""
            attr = f'id="{sel[1:]}"' if sel.startswith("#") else f'class="{sel[1:]}"'
            inner += (f'<button {attr} type="button" style="min-height:44px;min-width:44px">Try it</button>')
            for r in re.findall(r"`#([\w-]+)`", e.get("behaviour") or ""):
                inner += f'<p id="{r}" hidden>Result shown here.</p>'
        forms = {}
        for f in [x for x in sl.get("fields") or [] if x["section"] == s["id"]]:
            forms.setdefault(f.get("form"), []).append(f)
        for form, fs in forms.items():
            rows = "".join(f'<label>{html.escape(f["type"])} field <input name="{f["name"]}" type="{f["type"]}"'
                           f'{" required" if f.get("required") else ""} style="display:block;min-height:44px"></label>'
                           for f in fs)
            fid = f'id="{form}" ' if form else ""
            inner += (f'<form {fid}action="/send">{rows}<button type="submit" '
                      'style="min-height:44px;min-width:44px">Send</button></form>')
        out += f'<section id="{s["anchor"]}">{inner}</section>'
    return out


def mock_section(w, goal, sections, lld=None, anchors=()):
    """mock_page's (head, body) plus the elements the workflow's behaviour steps use (a button for a click, a
    paragraph for anything read)."""
    head, body = mock_page(w, goal, sections, anchors)
    body += lld_markup(lld, w["name"]) if lld else ""
    made, extra = set(), ""''', r'''
def mock_section(w, goal, sections, anchors=()):
    """mock_page's (head, body) plus the elements the workflow's behaviour steps use (a button for a click, a
    paragraph for anything read)."""
    head, body = mock_page(w, goal, sections, anchors)
    made, extra = set(), ""'''),
    Over("P137", "j2.py", r'''


def mock_prd_charter(text):
    """Mock only: a PRD charter from a brief that labels its facts ("Users: ...", "Problem: ...")."""
    m = re.search(r"\b(?:for|called)\s+([A-Z][\w']*(?:\s+[A-Z][\w']*)*)", text)
    name = m.group(1) if m else "The product"

    def field(label, default=""):
        x = re.search(rf"(?:{label})\s*:\s*(.+?)(?:\.\s|\.$|$)", text, re.I | re.S)
        return " ".join(x.group(1).split()) if x else default
    features = [f.strip() for f in re.split(r",|;|\band\b", field(r"must-have features|features")) if f.strip()]
    success = [f.strip() for f in field(r"success").split(";") if f.strip()]
    users = field("users")
    if not features:
        # A brief that labels nothing: the mock reads the brief's own sentences about what the page and the form do,
        # and its "must" sentences as the measures. Every word is the brief's; nothing is invented.
        sents = [" ".join(s.split()).split(":")[0].strip(" .") for s in re.split(r"(?<=\.)\s+|\n+", text)]
        features = [s for s in sents if re.match(r"The (?:page|form|weekly|class)\b", s)]
        success = success or [s[:1].lower() + s[1:] for s in sents if " must " in f" {s} "][:2]
        users = users or ("visitors" if features else "")
    groups = [re.sub(r"^(?:the|its|our)\s+", "", x.strip().rstrip("."), flags=re.I)       # the mock Identity's groups
              for x in re.split(r",|;|\band\b", re.sub(r"\([^)]*\)", "", users)) if x.strip(" .")]  # (mock only)
    items = [f"The Problem section states the problem {name} solves", "The Users section says who the users are",
             "The Goals section lists the goals as G1, G2, ...",
             "The Requirements section lists every must-have feature as R1, R2, ...",
             "The Success metrics section gives a measurable metric for each goal",
             "The Out of scope section says what the product won't do"]
    return {"statement": f"A PRD for {name}", "product_name": name, "site_name": name,
            "users": users or "Its users", "audience": users or "Its users",
            "user_groups": [{"name": x, "actions": features if i == 0 else []} for i, x in enumerate(groups)],
            "problem": field("problem", "The problem the brief describes"), "features": features,
            "constraints": [c.strip() for c in field("constraints").split(";") if c.strip()], "success_measures": success,
            "facts": [name] + features, "standards": ["Every requirement testable"], "rules": ["No invented facts"],
            "done_when": items, "core": [True, False, False, True, True, False], "to_be_confirmed": [],
            "dropped_from_brief": [], "business_type": "prd", "visitor_needs": []}


def mock_form_charter(kind, text):
    """Mock only: the charter of a type made from the document form: one done-when item per section, naming it."""
    m = re.search(r"\b(?:for|called)\s+([A-Z][\w']*(?:\s+[A-Z][\w']*)*)", text)
    name, label = (m.group(1) if m else "the Requester"), j2_types.info(kind)["label"]
    items = [f"The {x} section is written for {name}" for x in doc_sections(kind)]
    return {"statement": f"A {label.lower()} for {name}", "product_name": name, "site_name": name, "audience": "its readers",
            "facts": [], "standards": ["Plain and specific"], "rules": ["No invented facts"], "done_when": items,
            "core": [True] * len(items), "to_be_confirmed": [], "dropped_from_brief": [], "business_type": kind,
            "visitor_needs": []}


def mock_form_section(kind, w, goal):
    """Mock only: the markdown a scripted builder writes for each section a document-form workflow names."""
    secs, name = doc_sections(kind), (goal or {}).get("product_name") or "the Requester"
    label = j2_types.info(kind)["label"].lower()
    return "\n".join(f"## {x}\n\nThis section sets out the {x.lower()} of the {label} for {name}, in plain words a reader "
                     "can act on.\n" for x in (wf_sections(w, secs) or secs[:1]))


def mock_form_folder_charter(kind, text):''', r'''
def mock_form_folder_charter(kind, text):'''),
    Over("P137", "j2.py", r'''    out["README.md"] = f"# {g.get('product_name') or 'Agent'}\n\n" + "".join(f"- {x}\n" for x in g.get("never_do") or [])
    return out


def mock_doc_section(w, goal):
    """Mock only: the markdown a scripted builder writes for the PRD section its workflow names."""
    many = wf_sections(w, doc_sections("prd"))
    if len(many) > 1:      # a workflow that writes several sections writes each, in order
        return "\n".join(mock_doc_section({**w, "sections": [x]}, goal) for x in many)
    g = goal or {}
    sec = (wf_sections(w, doc_sections("prd")) or doc_sections("prd"))[0]
    name, feats, succ = g.get("product_name") or "The product", g.get("features") or [], g.get("success_measures") or []
    groups = [x for x in g.get("user_groups") or [] if isinstance(x, dict)]
    who = groups[0]["name"] if groups and groups[0].get("actions") else "Users"
    idle = " ".join(f"{x['name'][:1].upper() + x['name'][1:]} {NO_ACTIONS}." for x in groups if not x.get("actions"))
    body = {"Problem": f"{g.get('problem') or ''}. {name} exists to solve this.",
            "Users": f"The users of {name} are {g.get('users') or 'its users'}." + (f"\n\n{idle}" if idle else ""),
            "Goals": "\n".join(f"- **G{i}**: {s}" for i, s in enumerate(succ, 1)) or f"- **G1**: {name} solves the problem",
            # A labelled brief's features are verb phrases ("see the menu"); a brief the mock read whole gives whole
            # sentences, which are written as they stand with the group named after them.
            "Requirements": "\n".join(f"{i}. **R{i}**: " + (f"{f} ({who})" if f[:1].isupper() else
                                                            f"{who[:1].upper() + who[1:]} can {f}")
                                      for i, f in enumerate(feats, 1)),
            "Success metrics": "| Goal | Metric |\n|---|---|\n" + "\n".join(f"| G{i} | {s} |" for i, s in enumerate(succ, 1)),
            "Out of scope": "\n".join(f"- Anything outside this constraint: {c}" for c in g.get("constraints") or [])
                            or f"- Features beyond the listed requirements of {name}"}[sec]
    return f"## {sec}\n\n{body}\n"


def mock_doc_atom(w):
    """The work atom the mock Adaptation writes for a PRD section workflow: the heading is there, the section isn't
    empty, and the Requirements ids are unique."""
    sec = (wf_sections(w, doc_sections("prd")) or doc_sections("prd"))[0]
    checks = [{"text": f"The document has the heading {sec}.", "type": "heading-present", "target": sec, "expect": True},
              {"text": f"The {sec} section isn't empty (at least 5 words).", "type": "section-not-empty", "target": sec,
               "expect": 5}]
    if sec == "Requirements":
        checks.append({"text": "Requirement ids R1, R2, ... are unique.", "type": "ids-unique", "target": "R", "expect": True})
    return {"goal": f"The PRD's {sec} section is written from the charter", "constraints": ["Markdown only, never HTML",
            "Other sections stay unchanged", "No invented facts"],
            "context": [f"charter item {i}" for i in w.get("covers") or []] + [f"finding {f}" for f in w.get("fixes") or []]
            or ["charter goal"],
            "how": {"kind": "AI", "agent": "Builder", "steps": f"Write the \"## {sec}\" section of the PRD in markdown"},
            "expected_output": [{"text": f"The {sec} heading", "kind": "heading", "target": sec}]
            + ([{"text": "Requirement ids R1, R2, ... with no repeats", "kind": "ids", "target": "R"}]
               if sec == "Requirements" else []),
            "verification": checks}


# ---- design documents (opt-in): PRD, then HLD, then LLD, built as a chain; the HLD and LLD reuse the PRD path
# (a document output type: markdown sections, checks by code, no browser, exported to .docx).










def _md_list(doc, section):
    return [ln for ln in strip_md(md_section(doc, section) or "").splitlines() if ln.strip()]


def parse_hld(doc):
    """The HLD's components: [{"id", "name", "responsibility", "covers": [R ids]}], read from the Components section."""
    out = []
    for ln in _md_list(doc, sec_name("hld", "components")):
        m = re.match(r"\s*(?:[-*+]\s+)?(C\d+)\b\s*[:.-]?\s*(.*)$", ln)
        if m:
            name, _, rest = m[2].partition(":")
            out.append({"id": m[1], "name": name.strip() if rest else "",
                        "responsibility": re.split(r"\bCovers\b", rest or name)[0].strip(" ."),
                        "covers": re.findall(r"\bR\d+\b", ln)})
    return out


def parse_lld(doc):
    """The LLD as data: {"sections": [{id, anchor, page, implements}], "elements": [{id, section, selector, trigger,
    behaviour}], "fields": [{id, section, form, name, type, required, validation}]}. A missing part stays None so the
    L-checks can name it."""
    raw = lambda s: [ln for ln in (md_section(doc, s) or "").splitlines() if ln.strip()]
    tick = lambda ln: re.findall(r"`([^`]+)`", ln)
    secs, els, flds = [], [], []
    for ln in raw(sec_name("lld", "sections")):
        if m := re.match(r"\s*(?:[-*+]\s+)?(?:\*\*)?(S\d+)(?:\*\*)?\b(.*)$", ln):
            t = tick(m[2])
            page = re.search(r"page\s+`?([\w./-]+)`?", m[2])
            secs.append({"id": m[1], "anchor": next((x[1:] for x in t if x.startswith("#")), None),
                         "page": page[1] if page else None, "implements": list(dict.fromkeys(re.findall(r"\bC\d+\b", m[2])))})
    for ln in raw(sec_name("lld", "elements")):
        if m := re.match(r"\s*(?:[-*+]\s+)?(?:\*\*)?(E\d+)(?:\*\*)?\s+in\s+(S\d+)\s*:?\s*(.*)$", ln):
            t = tick(m[3])
            tr, bh = re.search(r"trigger\b\s*:?\s*([^;]+)", m[3]), re.search(r"behaviou?r\b\s*:?\s*(.+)", m[3])
            els.append({"id": m[1], "section": m[2], "selector": t[0] if t else None,
                        "trigger": tr[1].strip() if tr else None, "behaviour": bh[1].strip(" .") if bh else None})
    for ln in raw(sec_name("lld", "form_fields")):
        if m := re.match(r"\s*(?:[-*+]\s+)?(?:\*\*)?(F\d+)(?:\*\*)?\s+in\s+(S\d+)\s*,?\s*(.*)$", ln):
            t = tick(m[3])
            fld = re.search(r"field\s+`([^`]+)`", m[3])
            ty, rq, va = (re.search(r"type\b\s*:?\s*(\w+)", m[3]), re.search(r"required\b\s*:?\s*(yes|no|true|false)\b", m[3], re.I),
                          re.search(r"validation\b\s*:?\s*(.+)", m[3]))
            flds.append({"id": m[1], "section": m[2], "form": next((x[1:] for x in t if x.startswith("#")), None),
                         "name": fld[1] if fld else None, "type": ty[1].lower() if ty else None,
                         "required": (rq[1].lower() in ("yes", "true")) if rq else None,
                         "validation": va[1].strip(" .") if va else None})
    return {"sections": secs, "elements": els, "fields": flds}


def doc_agent_output(kind, doc):
    """The document-level agent_output the next document reads instead of the whole text (built by code)."""
    if kind == "prd":
        body = md_section(doc, sec_name("prd", "requirements")) or ""
        return {"kind": "prd", "requirements": [{"id": f"R{m[1]}", "text": m[2].strip()} for m in
                                               re.finditer(r"(?m)^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*)?R(\d+)(?:\*\*)?\s*[:.-]?\s*(.+)$",
                                                           strip_md(body))]}
    if kind == "hld":
        return {"kind": "hld", "components": parse_hld(doc)}
    return {"kind": "lld", **parse_lld(doc)}


def _no_dups(items):
    return [x for i, x in enumerate(items) if x in items[:i]]


def lld_condition(k, doc):
    """(met, evidence) for the LLD's own checks (L2 ids, L3 elements, L4 fields)."""
    p = parse_lld(doc)
    if k == "lld-ids-unique":
        ids = [x["id"] for x in p["sections"] + p["elements"] + p["fields"]]
        sel = [x["anchor"] for x in p["sections"] if x["anchor"]] + [x["selector"] for x in p["elements"] if x["selector"]]
        dup = _no_dups(ids) + _no_dups(sel)
        bad = [x["id"] for x in p["sections"] if not x["anchor"]]
        return bool(p["sections"]) and not dup and not bad, (
            "no S1, S2, ... section entries" if not p["sections"] else
            f"repeated: {', '.join(dict.fromkeys(dup))}" if dup else f"section(s) without an id: {', '.join(bad)}" if bad else
            f"{len(ids)} entry ids and {len(sel)} selectors, all unique")
    if k == "lld-elements":
        bad = [f"{x['id']} (no {', '.join(f for f in ('selector', 'trigger', 'behaviour') if not x[f])})"
               for x in p["elements"] if not (x["selector"] and x["trigger"] and x["behaviour"])]
        return not bad, (f"incomplete: {'; '.join(bad)}" if bad else
                         f"each of the {len(p['elements'])} interactive element(s) has a selector, a trigger and a behaviour")
    bad = [f"{x['id']} (no {', '.join(f for f, v in (('name', x['name']), ('type', x['type']), ('required flag', x['required'])) if v is None)})"
           for x in p["fields"] if x["name"] is None or x["type"] is None or x["required"] is None]
    return not bad, (f"incomplete: {'; '.join(bad)}" if bad else
                     f"each of the {len(p['fields'])} form field(s) has a name, a type and a required flag")


def mock_hld_section(w, goal):
    """Mock only: the markdown a scripted builder writes for the HLD section its workflow names, from the charter."""
    many = wf_sections(w, doc_sections("hld"))
    if len(many) > 1:      # a workflow that writes several sections writes each, in order
        return "\n".join(mock_hld_section({**w, "sections": [x]}, goal) for x in many)
    g = goal or {}
    sec = (wf_sections(w, doc_sections("hld")) or doc_sections("hld"))[0]
    name, reqs = g.get("product_name") or "The product", ((g.get("chain") or {}).get("prd") or {}).get("requirements") or []
    reqs = reqs or [{"text": f} for f in g.get("features") or []]      # no PRD asked for: the charter's features
    feat = lambda r: (r["text"].split(" can ")[-1] if " can " in r["text"] else r["text"]).strip(" .").lower()
    body = {"Purpose and scope": f"{name} solves this: {g.get('problem') or 'the problem in the brief'}. This design covers "
                                 "every requirement in the PRD and nothing else.",
            "Pages": "- The product is one page, index.html, with one section for each component below.",
            "Components": "\n".join(f"- **C{i}** {feat(r)}: builds and shows {feat(r)}." + (f" Covers {r['id']}." if r.get("id") else "")
                                    for i, r in enumerate(reqs, 1)) or "- **C1** the page: shows the product.",
            "Data flow": "- Forms send what visitors type to the site owner by email; nothing is stored in the page.\n"
                         "- No outside service is called when the page loads.",
            "Hosting and deployment": "The page is a single static file. It is uploaded to any static host and replaced "
                                      "on every release.",
            "Risks": "- A form may send nothing if the email address is wrong; the owner checks the first message.\n"
                     "- A section may not fit a small phone screen; each section is checked at phone width."}[sec]
    return f"## {sec}\n\n{body}\n"


def mock_lld_section(w, goal):
    """Mock only: the markdown for the LLD section a workflow names, one page section per HLD component."""
    many = wf_sections(w, doc_sections("lld"))
    if len(many) > 1:      # a workflow that writes several sections writes each, in order
        return "\n".join(mock_lld_section({**w, "sections": [x]}, goal) for x in many)
    g = goal or {}
    sec = (wf_sections(w, doc_sections("lld")) or doc_sections("lld"))[0]
    comps = ((g.get("chain") or {}).get("hld") or {}).get("components") or [{"id": "C1"}]
    name = g.get("product_name") or "The product"
    n = len(comps)
    body = {"Pages and sections": "\n".join(f"- **S{i}** `#sec-{i}` (page index.html): shows {c['id']}. Implements {c['id']}."
                                            for i, c in enumerate(comps, 1)),
            "Interactive elements": "\n".join(f"- **E{i}** in S{i}: `#act-{i}` trigger click; behaviour shows the result in "
                                              f"`#res-{i}`." for i in range(1, n + 1)),
            "Form fields": "\n".join(f"- **F{i}** in S{i}, form `#form-{i}`: field `name-{i}`, type text, required yes, "
                                     "validation not empty." for i in range(1, n + 1, 2)),
            "File structure": f"- `index.html`: the single page of {name}, with every section in the order above.",
            "Responsive and accessibility rules": "- Every button and field is big enough to tap on a phone.\n"
                                                 "- Every field has a visible label."}[sec]
    return f"## {sec}\n\n{body}\n"

''', r'''    out["README.md"] = f"# {g.get('product_name') or 'Agent'}\n\n" + "".join(f"- {x}\n" for x in g.get("never_do") or [])
    return out

'''),
    Over("P137", "j2.py", r'''


def stage_goal(kind, base, chain):
    """Code's charter for the HLD or LLD: the earlier charter's facts, one checkable item per section of the new
    document, and the earlier documents' agent_output under "chain" (never their text)."""
    name = base.get("product_name") or base.get("site_name") or "The product"
    reqs = [r["id"] for r in (chain.get("prd") or {}).get("requirements") or []]
    comps = [c["id"] for c in (chain.get("hld") or {}).get("components") or []]
    items, kinds = [], {}
    cite, part = doc_cites(kind), j2_types.section_parts(kind)
    for s in output_def(kind)["sections"]:
        c = cite.get(s)
        got = [x["id"] for x in (chain.get(c[0]) or {}).get(c[1]) or []] if c else []
        extra = f", and names every {c[1][:-1]} ({', '.join(got)}) it {c[2]}" if got else ""
        items.append(f"The {s} section is written for {name}{extra}")
        if part.get(s):
            kinds[items[-1]] = part[s]      # code's item for a section: its kind is that section's rate-card part
    keep = {k: base[k] for k in ("product_name", "users", "audience", "problem", "features", "user_groups", "constraints",
                                 "success_measures") if k in base}
    return {**keep, "statement": f"An {kind.upper()} for {name}", "site_name": name, "product_name": name,
            "business_type": kind, "facts": [name], "standards": ["Every item traceable to the PRD"],
            "rules": ["No invented facts"], "done_when": items, "core": [True] * len(items), "item_kinds": kinds,
            "item_checks": {t: {"type": "section-not-empty", "target": s, "expect": 1}      # P30 (D433): one item per section
                            for t, s in zip(items, output_def(kind)["sections"])},
            "to_be_confirmed": [],
            "dropped_from_brief": [], "visitor_needs": [], "chain": {**chain, "prd_ids": reqs, "hld_ids": comps}}


# ---- what the department builds: one registry entry per output type. The flow, agents, budget, rulings, receipts
# and the 3-attempt rule are shared; an entry says what is built and how it is checked. A document type (sections
# set) is markdown assembled in section order, checked by code with no browser, and exported at the end.
# A documents run that ends with a page: its details are asked once, before the first document (the answers go into the
# charter every stage uses), and the page stage asks again only for what is genuinely missing. {page}: the page type's
# label, lower case ("website").
SITE_FIRST = ("\nA {page} will be built from these documents. In this same round, also ask the Requester (one question) "
              "for the content details only they know that the {page} and its forms need and the brief lacks: for example "
              "menu items and prices, opening hours, the address, the phone number and email, and the fields a form should "
              "ask for. Ask for them once, now: they go into the charter every document and the {page} use. Never invent "
              "them. If the brief already gives them, ask nothing about them.")
SITE_LATER = ("\nThe documents are written and the Requester was already asked for the {page}'s details before them (see "
              "EARLIER QUESTIONS AND ANSWERS). Ask again only for what is genuinely missing; never repeat a question.")
DOC_NOTE = ("\nOUTPUT TYPE: {label}. The department writes a markdown document, not a website: where a role file says "''', r'''
# ---- what the department builds: one registry entry per output type. The flow, agents, budget, rulings, receipts
# and the 3-attempt rule are shared; an entry says what is built and how it is checked. A document type (sections
# set) is markdown assembled in section order, checked by code with no browser, and exported at the end.
DOC_NOTE = ("\nOUTPUT TYPE: {label}. The department writes a markdown document, not a website: where a role file says "'''),
    Over("P137", "j2.py", r'''WF_KINDS = "|".join(f'"{k}"' for k in expect_kinds(CHECK_TYPES))


''', r'''WF_KINDS = "|".join(f'"{k}"' for k in expect_kinds(CHECK_TYPES))
'''),
    Over("P137", "j2.py", r'''    return t if t in j2_types.names() else j2_types.default()


''', r'''    return t if t in j2_types.names() else j2_types.default()
'''),
    Over("P137", "j2.py", r'''        t["export"] = None
    for k, v in (t.pop("mock", None) or {}).items():      # a function name, or the ids doc_atom_for checks for unique
        if not isinstance(v, dict) and not (str(v).startswith("mock_") and callable(globals().get(v))):
            raise ValueError(f"{kind}: mock {k} names no mock function: {v!r}")
        t[f"mock_{k}"] = (doc_atom_for(t["sections"], v) if isinstance(v, dict) else
                          partial(globals()[v], kind) if v.startswith("mock_form_") else globals()[v])
    return t


def doc_sections(kind):
    """A document type's section names, from its template (templates/<kind>/generic.json)."""
    return tuple(output_def(kind)["sections"])


def sec_name(kind, field):
    """The heading of the section that holds `field`, read from the type's template."""
    return j2_types.section_of(kind, field)
''', r'''        t["export"] = None
    for k, v in (t.pop("mock", None) or {}).items():      # a function name
        if not (str(v).startswith("mock_") and callable(globals().get(v))):
            raise ValueError(f"{kind}: mock {k} names no mock function: {v!r}")
        t[f"mock_{k}"] = partial(globals()[v], kind) if v.startswith("mock_form_") else globals()[v]
    return t
'''),
    Over("P137", "j2.py", r'''
def doc_cites(kind):
    """{section: (cited type, its list, the citing field)}: the template's cross-document ref_exists rules."""
    return j2_types.cites(kind)


def doc_plan_data(kind):
    """What Adaptation's document task carries (there is no fixed plan): the
    type's sections from its template, in document order, with their fields, as data; then the planning guidance
    plan.md gave, made from the same data (section parts, citations, id formats, in-document references)."""
    o, secs = output_def(kind), j2_types.sections(kind)''', r'''
def doc_plan_data(kind):
    """What Adaptation's document task carries (there is no fixed plan): the
    type's sections from its template, in document order, with their fields, as data; then the planning guidance
    plan.md gave, made from the same data (section parts, id formats, in-document references)."""
    o, secs = output_def(kind), j2_types.sections(kind)'''),
    Over("P137", "j2.py", r'''    words = lambda f: f.replace("_", " ")
    cite = [f"the workflow that writes {x} names every {d.upper()} {words(lst)[:-1]} id it {f} "
            f"({j2_types.id_prefixes(d).get(lst, '')}1, ...)" for x, (d, lst, f) in j2_types.cites(kind).items()]
    refs = [f"every {words(r['path'].split('[].')[0])[:-1]} names its {words(r['path'].split('[].')[1])} "''', r'''    words = lambda f: f.replace("_", " ")
    refs = [f"every {words(r['path'].split('[].')[0])[:-1]} names its {words(r['path'].split('[].')[1])} "'''),
    Over("P137", "j2.py", r'''            + "".join(f", or {parts[x]} for {x}" for x in big) + "; a workflow that writes several sections costs at least the sum; fixes with 'fix'. "
            + "".join(f"{x[0].upper() + x[1:]}. " for x in cite + refs)
            + "Ids: " + "; ".join(f"{words(k)} {v}1, {v}2, ..." for k, v in ids.items()) + ".")''', r'''            + "".join(f", or {parts[x]} for {x}" for x in big) + "; a workflow that writes several sections costs at least the sum; fixes with 'fix'. "
            + "".join(f"{x[0].upper() + x[1:]}. " for x in refs)
            + "Ids: " + "; ".join(f"{words(k)} {v}1, {v}2, ..." for k, v in ids.items()) + ".")'''),
    Over("P137", "j2.py", r'''    audit passes with nothing taken as passing: no item the Requester accepted as it is and no item still waiting for a
    real run (workable() counts both). So a run that ended with open items is never saved as a run template, reused as a
    folder, or served by the content door."""
    try:''', r'''    audit passes with nothing taken as passing: no item the Requester accepted as it is and no item still waiting for a
    real run (workable() counts both). So a run that ended with open items is never saved as a run template or reused as a
    folder."""
    try:'''),
    Over("P137", "j2.py", r'''                       or (None if "output" in head else LEGACY_OUTPUT))




def run_page(kinds):''', r'''                       or (None if "output" in head else LEGACY_OUTPUT))


def atom_section_body(d, wfs, atom_id):
    """The markdown (or HTML) section an atom's workflow wrote, from the run folder: sections.json for the current
    stage, stage-<document>.json for the earlier ones."""
    w = next((x for x in wfs if any(a["id"] == atom_id for a in x.get("atoms") or [])), None)
    if not w or not d:
        return None
    sources = [_read(d, "sections.json", {})] + [(_read(d, f, {}) or {}).get("sections") or {}
                                                  for f in sorted(os.listdir(d)) if re.fullmatch(r"stage-\w+\.json", f)]
    return next((x["body"] for src in sources for k, x in src.items() if k == w.get("section") and x.get("body")), None)


def run_page(kinds):'''),
    Over("P137", "j2.py", r'''
def atom_section_body(d, wfs, atom_id):
    """The markdown (or HTML) section an atom's workflow wrote, from the run folder: sections.json for the current
    stage, stage-<document>.json for the earlier ones."""
    w = next((x for x in wfs if any(a["id"] == atom_id for a in x.get("atoms") or [])), None)
    if not w or not d:
        return None
    sources = [_read(d, "sections.json", {})] + [(_read(d, f, {}) or {}).get("sections") or {}
                                                  for f in sorted(os.listdir(d)) if re.fullmatch(r"stage-\w+\.json", f)]
    return next((x["body"] for src in sources for k, x in src.items() if k == w.get("section") and x.get("body")), None)


def saved_timing(d):''', r'''
def saved_timing(d):'''),
    Over("P137", "j2.py", r'''        self.wrote = set()
        # design documents (opt-in, code-detected): the stages of a run (PRD, HLD, LLD, then the site), each document's
        # agent_output, and what earlier stages left behind. Empty for every other run.
        self.docset, self.stages, self.stage_i, self.chain, self.docs = [], [], 0, {}, {}
        self.run_documents = []      # P56 (D472): the written documents the plan names, files inside the product ({file, why})''', r'''        self.wrote = set()
        # the stages of a run: its product, then the sends that follow it (D472). Empty for a run that sends nothing.
        self.stages, self.stage_i = [], 0
        self.run_documents = []      # P56 (D472): the written documents the plan names, files inside the product ({file, why})'''),
    Over("P137", "j2.py", r'''        self.target_warned = set()   # P54 (D470): (stage, item text) of each pass-with-warning already said in the chat
        self.open_docs = []          # documents the Requester accepted as they were, with what was still not right
        self.given = {}              # workflow id -> {"edges": [{atom, why}], "whole": bool}: what its builder's prompt held (atom/1)
        self.board = j2_board.new_board()   # board/1 (j2_board.py): questions and answers, behind J2_BOARD=1
        self.board_read = {}         # function -> board ids it has just read: post() tags its next message "[read Q-n]"
        self.rechecks, self.doc_changes = [], []    # board/1 part C: recheck entries (audits.json) and doc changes made
        self.board_failed = []       # atoms a board change left failing: Adaptation takes them after this turn
        self.board_asks = []         # a PRD change a board answer asked for: Identity takes it after this turn
        self.past_workflows, self.stage_archive, self.site_tag, self.stage_checked = [], [], "", True
        self.blueprint, self.proposed_lld, self.lld_revisions, self.lld_conflicts = None, {}, [], {}   # the LLD as the spec
        self.stage_calls0 = 0         # AI calls before the current stage (a document's call range, for the cost estimate)
        self.goal, self.stamped, self.request = None, False, ""''', r'''        self.target_warned = set()   # P54 (D470): (stage, item text) of each pass-with-warning already said in the chat
        self.given = {}              # workflow id -> {"edges": [{atom, why}], "whole": bool}: what its builder's prompt held (atom/1)
        self.board = j2_board.new_board()   # board/1 (j2_board.py): questions and answers, behind J2_BOARD=1
        self.board_read = {}         # function -> board ids it has just read: post() tags its next message "[read Q-n]"
        self.board_asks = []         # a question for the Requester a board entry routed: Identity takes it after this turn
        self.past_workflows, self.stage_archive, self.stage_checked = [], [], True
        self.goal, self.stamped, self.request = None, False, ""'''),
    Over("P137", "j2.py", r'''        self.reused_from = None      # step 6: the run template whose folder files this run started from
        # J2_ARTIFACT_LIBRARY=1 (artifact-reuse/1): the content door, a document section served from its source run (_route_content)
        self.art_lib = j2_artifact_lib.enabled()
        self.content_decisions, self.content_routes, self.content_sources, self.content_draft = [], {}, {}, {}
        self.style = None                              # the style guide, written by the first workflow that runs''', r'''        self.reused_from = None      # step 6: the run template whose folder files this run started from
        self.style = None                              # the style guide, written by the first workflow that runs'''),
    Over("P137", "j2.py", r'''        stages = [k for k in t["stages"] if k in j2_types.names() and k not in out and not self._doc_type(k)]      # P56 (D472)
        if gone := [k for k in t["stages"] if k in j2_types.names() and self._doc_type(k)]:
            self.post("system", f"Left out of the run template: {', '.join(gone)} (document stages are planned as files now).")''', r'''        stages = [k for k in t["stages"] if k in j2_types.names() and k not in out and not self._doc_type(k)]      # P56 (D472)
        if gone := [k for k in t["stages"] if k not in j2_types.names() or self._doc_type(k)]:      # D591: a document type of an old template is gone, or hidden
            self.post("system", f"Left out of the run template: {', '.join(gone)} (document stages are planned as files now).")'''),
    Over("P137", "j2.py", r'''            self._event("system", "run_template", f"used_by not written: {type(e).__name__}: {e}")
        docs = [k for k in stages + extra if j2_types.info(k)["form"] == "document"]
        if docs and stages + extra != asked:      # the template has stages the brief did not name: they are built too
            deeds = [k for k in self.stages if k in j2_send.DEEDS]
            self.docset = docs
            self.stages = docs + deeds + [k for k in stages + extra if k not in docs]
            self.stage_i = 0
            self.site_tag = self.stages[0] + "-" if len(self.stages) > 1 else ""
            self.stage_checked = False
        self.post("system", "The run template sets what is built: " + ", then ".join(self._sw(k) for k in stages)''', r'''            self._event("system", "run_template", f"used_by not written: {type(e).__name__}: {e}")
        self.post("system", "The run template sets what is built: " + ", then ".join(self._sw(k) for k in stages)'''),
    Over("P137", "j2.py", r'''        sel = set(t["selected"])
        stages = [k for k in t["stages"] if k in j2_types.names() and any(r["stage"] == k and r["key"] in sel for r in t["rows"])]
        if gone := [k for k in stages if self._doc_type(k)]:      # P56 (D472)
            self.post("system", f"Left out of the run template: {', '.join(gone)} (document stages are planned as files now).")''', r'''        sel = set(t["selected"])
        stages = [k for k in t["stages"] if any(r["stage"] == k and r["key"] in sel for r in t["rows"])]
        if gone := [k for k in stages if k not in j2_types.names() or self._doc_type(k)]:      # P56 (D472); D591: a document type of an old template is gone, or hidden
            self.post("system", f"Left out of the run template: {', '.join(gone)} (document stages are planned as files now).")'''),
    Over("P137", "j2.py", r'''            if self.audits else ["nothing has been checked"]      # beta fix (b): a blocked item is listed once, by _open_items
        fails = self.open_docs + fails + self._real_run_open() + self._stage_blocked() + self._open_items() + self._parked_lines()      # P30 (D433; D452); P52 (D468)
        if not fails:''', r'''            if self.audits else ["nothing has been checked"]      # beta fix (b): a blocked item is listed once, by _open_items
        fails = fails + self._real_run_open() + self._stage_blocked() + self._open_items() + self._parked_lines()      # P30 (D433; D452); P52 (D468)
        if not fails:'''),
    Over("P137", "j2.py", r'''                "lessons_used": self.lessons_used, "lessons_saved": [x["id"] for x in self.lessons_saved],
                **output_info(self.output, self.dir, self.audits, [k for k in self.docset if k in self.docs],
                              run_page([self.output, *self.stages]))}

    def studio_view(self):
        """studio/1 (j2_studio.build) from the whole run, not the poll's slice of the chat."""
        p = self.paused and {"kind": self.paused["kind"], "workflow": self.paused["handoff"].get("wid")}
        return j2_studio.build({"workflows": self._all_wfs(), "chat": self.chat, "thinking": self.thinking, "status": self.status,
                                "paused": p, "audits": self.audits, "output": self.output, "doc": self.doc, "saved": None}, self.docs)
''', r'''                "lessons_used": self.lessons_used, "lessons_saved": [x["id"] for x in self.lessons_saved],
                **output_info(self.output, self.dir, self.audits, None, run_page([self.output, *self.stages]))}

    def studio_view(self):
        """studio/1 (j2_studio.build) from the whole run, not the poll's slice of the chat."""
        p = self.paused and {"kind": self.paused["kind"], "workflow": self.paused["handoff"].get("wid")}
        return j2_studio.build({"workflows": self._all_wfs(), "chat": self.chat, "thinking": self.thinking, "status": self.status,
                                "paused": p, "audits": self.audits, "output": self.output, "doc": self.doc, "saved": None}, {})
'''),
    Over("P137", "j2.py", r'''                continue
            if self.board_failed and self.turn != "adaptation":
                # A board change left a built atom failing its checks (board/1 part C): the existing atom_failed
                # path takes it, and its own ending hands the turn on.
                h = self.board_failed.pop(0)
                self.post("system", f"{', '.join(h['atoms'])} {h['owner_note']}. Adaptation reads the receipts and "
                                    "prices the fix.", warning=True)
                self._handoff("adaptation", kind="atom_failed", **h)
            if self.board_asks and self.turn != "identity":
                # A board answer asked for a PRD change (board/1 part C): Identity decides it as a change request,
                # on the same path as any question the charter can't answer, and the flow resumes after it.
                q = self.board_asks.pop(0)''', r'''                continue
            if self.board_asks and self.turn != "identity":
                # A board question for the Requester: Identity decides it, on the same path as any question the charter
                # can't answer, and the flow resumes after it.
                q = self.board_asks.pop(0)'''),
    Over("P137", "j2.py", r'''            self.outcome = ("Done with open items: " if self.outcome.startswith("Done:") else self.outcome.rstrip(".") + ". ") + "; ".join(x) + "."
        self._board_tally()      # board/1 part C: what each document change reached, now that nothing is left to build
        if not self.paused:''', r'''            self.outcome = ("Done with open items: " if self.outcome.startswith("Done:") else self.outcome.rstrip(".") + ". ") + "; ".join(x) + "."
        if not self.paused:'''),
    Over("P137", "j2.py", r'''
    # ---- design documents: stages. PRD, HLD and LLD run one after another through the same flow (each its own output
    # type, charter, plan, build and audit); the site follows when it was asked for. Plain runs never get here.
    mock_sends = None             # offline: the planner's sends, set per test (default: the mock's reading of the brief, P54)
    mock_deliverables = None      # offline: the planner's choice, set per test (default: the types the brief names, j2_types.named)
''', r'''
    # ---- stages: the product of a run, then the sends the plan lists (D472, D591). A written document is a file of the product, never a stage.
    mock_sends = None             # offline: the planner's sends, set per test (default: the mock's reading of the brief, P54)
    mock_deliverables = None      # offline: the planner's choice, set per test (default: the types the brief names, j2_types.named)
    mock_documents = None         # offline: the documents the planner names, [{file, why}], set per test (default: none; D591: no word of a brief names one)
'''),
    Over("P137", "j2.py", r'''        if deeds and self.run_documents:      # a send is a short stage after the product, of its newest named document
            self.stages, self.stage_i, self.site_tag, self.stage_checked = [main] + deeds, 0, "", False
''', r'''        if deeds and self.run_documents:      # a send is a short stage after the product, of its newest named document
            self.stages, self.stage_i, self.stage_checked = [main] + deeds, 0, False
'''),
    Over("P137", "j2.py", r'''
        def offline_docs():      # P56 (D472): offline, a document type the brief names is a file the plan writes
            if self.mock_deliverables is not None:
                return []
            return [{"file": f"{k}.md", "why": "the brief names it"}
                    for k in j2_types.named(" ".join(str(t or "") for t in said)) if self._doc_type(k)]
        note = (f"\nThe Requester chose the {output_def(self.output)['label']} on the start page: include it."''', r'''
        def offline_docs():      # P56 (D472): offline, the documents a test says the plan names (D591: the mock planner reads none from the brief)
            return [dict(d) for d in self.mock_documents or []]
        note = (f"\nThe Requester chose the {output_def(self.output)['label']} on the start page: include it."'''),
    Over("P137", "j2.py", r'''
    def _stage_artifacts(self):
        """The finished document stage: exported, its agent_output (what the next document reads), its record."""
        kind = self.stage_kind
        self._export()
        ao = doc_agent_output(kind, self.sites[-1])
        self.chain[kind] = ao
        self.docs[kind] = {"file": self.out["file"], "docx": self.out["file"][:-3] + ".docx", "agent_output": ao,
                           "calls": {"from": self.stage_calls0 + 1, "to": self.calls},
                           "workflows": [w["id"] for w in self.workflows], "atoms": [a["id"] for w in self.workflows
                                                                                      for a in w.get("atoms") or []]}
        self.save("documents.json", self.docs)

    def _next_stage(self):
        """A stage passed its audit. True when another starts (the caller returns), False after the last."""
        if not self.stages:
            return False
        if self.doc:
            self._stage_artifacts()
        base = self.goal or {}''', r'''
    def _next_stage(self):
        """A stage passed its audit. True when another starts (the caller returns), False after the last."""
        if not self.stages:
            return False
        base = self.goal or {}'''),
    Over("P137", "j2.py", r'''
    # ---- funding the chain. Documents the Requester asked for are not optional, and the LLD is the site's blueprint:
    # nothing is skipped by code. When the work credits left can't cover the stages still to do, the Requester gets the
    # decision question (add credits, leave out, finish as it is), with each document and the site as an item.
    def _stage_cost(self, kind):''', r'''
    # ---- funding the stages. What the Requester asked for is not optional: nothing is skipped by code. When the work credits
    # left can't cover the stages still to do, the Requester gets the decision question (add credits, or leave out), with each
    # stage as an item.
    def _stage_cost(self, kind):'''),
    Over("P137", "j2.py", r'''    def _advance(self, i):
        """Start stage i, unless the credits left can't cover it and the rest (then the Requester is asked). False when
        no stage is left."""
        if i >= len(self.stages):
            return False
        self.stage_i = i - 1 if i else 0
        if self._stage_gate(i):
            return True
        self.stage_i = i
        self._begin_stage(self.stages[i], self.stage_archive[0]["goal"])
        return True''', r'''    def _advance(self, i):
        """Start stage i (a send deed: the one stage with no agents, code does it all in _deed_stage), unless the credits left
        can't cover it and the rest (then the Requester is asked). False when no stage is left."""
        if i >= len(self.stages):
            return False
        self.stage_i = i - 1 if i else 0
        if self._stage_gate(i):
            return True
        self.stage_i = i
        self._deed_stage(self.stages[i])
        return True'''),
    Over("P137", "j2.py", r'''        choices.append("drop")
        if self.docs:
            opts.append("Finish as it is: you get what is already written, and the rest is not made")
            budget.append(0)
            choices.append("ship")
        ask = {"continue": "add more and keep going", "drop": "leave out what doesn't fit", "ship": "finish as it is"}
        ask = [ask[c] for c in choices]''', r'''        choices.append("drop")
        ask = {"continue": "add more and keep going", "drop": "leave out what doesn't fit"}
        ask = [ask[c] for c in choices]'''),
    Over("P137", "j2.py", r'''
    def _reask(self, q, h, keys, clear=False):
        """An answer that names no option: asked again, every time, never defaulted. It can't loop: each re-ask is a
        pause only a new Requester message resumes, and Decide for me answers with a bare option number. clear (P54, D470): the
        answer was clear and can't be done (the reason is said): asked again without calling it unclear."""
        if self.decisions and not clear:
            self.decisions[-1]["unclear"] = True
        if not clear:
            self._event("identity", "unclear_answer", f"answer to '{q.get('question')}' names no option")
        n = len(q.get("options") or [])''', r'''
    def _reask(self, q, h, keys):
        """An answer that names no option: asked again, every time, never defaulted. It can't loop: each re-ask is a
        pause only a new Requester message resumes, and Decide for me answers with a bare option number."""
        if self.decisions:
            self.decisions[-1]["unclear"] = True
        self._event("identity", "unclear_answer", f"answer to '{q.get('question')}' names no option")
        n = len(q.get("options") or [])'''),
    Over("P137", "j2.py", r'''            ways.append("type what to add or leave out")
        self._ask_user(("None of that can be left out, for the reason above. " if clear else "I couldn't tell which option you chose. ") + (", ".join(ways[:-1]) + ", or " + ways[-1] if len(ways) > 1 else ways[0]) + ".", [q],
                       "limit", auto=True, options_only=True,
                       handoff={**{k: h[k] for k in keys if k in h}, "reasked": True})

    def _stage_decision(self, h):
        """The Requester's answer to the stage question: add credits (then the chain goes on), leave out the named
        stages, or finish as it is. Code applies it, typed or clicked, and says so."""
        self.step = 8''', r'''            ways.append("type what to add or leave out")
        self._ask_user("I couldn't tell which option you chose. " + (", ".join(ways[:-1]) + ", or " + ways[-1] if len(ways) > 1 else ways[0]) + ".", [q],
                       "limit", auto=True, options_only=True,
                       handoff={**{k: h[k] for k in keys if k in h}, "reasked": True})

    def _stage_decision(self, h):
        """The Requester's answer to the stage question: add credits (then the stages go on) or leave out the named
        stages. Code applies it, typed or clicked, and says so."""
        self.step = 8'''),
    Over("P137", "j2.py", r'''        gone = self._drop_stages(named) if decision == "drop" else []      # P54 (D470)
        if decision == "drop" and not gone:      # every one of them is still needed: the reason is said, the question asked again
            return self._reask(q, h, [k for k in h if k not in ("answer", "asked", "why")], clear=True)
        self.decisions[-1].update(decision=decision, **({"budget_added": add} if add else {}))
        if decision == "ship":
            left = and_list(self._sw(k) for k in self.stages[i:])
            self.post("identity", f"Got it. We'll finish with what is already written. Not made: {left}.", to_user=True,
                      next="user", done=True)
            lines = self._chain_blocked()      # review R6-1
            self.outcome = (f"Done with open items: finished as it is on the Requester's decision. Not made: {left}."
                            + (f" Still not workable: {'; '.join(lines).rstrip('.')}." if lines else ""))
            self.turn = None
            return
        if decision == "drop":      # P54 (D470): what _drop_stages left out''', r'''        gone = self._drop_stages(named) if decision == "drop" else []      # P54 (D470)
        if decision == "drop" and not gone:      # none of what it named is a stage still to be made: asked again
            return self._reask(q, h, [k for k in h if k not in ("answer", "asked", "why")])
        self.decisions[-1].update(decision=decision, **({"budget_added": add} if add else {}))
        if decision == "drop":      # P54 (D470): what _drop_stages left out'''),
    Over("P137", "j2.py", r'''
    def _stage_needs(self, k):
        """The documents stage k is made from: what its type declares (depends_on), and what the run's own plan says (a
        workflow that serves k takes input from one that serves the document). A send needs no particular one. When it
        can't be worked out, every document."""
        if k in j2_send.DEEDS:
            return set()
        try:
            needs = set(next((t.get("depends_on") or [] for t in j2_types.entries() if t.get("name") == k), []))
            if os.path.exists(os.path.join(self.dir, "deliverables.json")):
                with open(os.path.join(self.dir, "deliverables.json"), encoding="utf-8") as f:
                    wfs = (json.load(f).get("plan") or {}).get("workflows") or []
                by = {w["name"]: w.get("serves") for w in wfs}
                needs |= {by.get(x) for w in wfs if w.get("serves") == k for x in w.get("inputs_from") or []}
            return (needs - {k}) & set(self.docset)
        except Exception:  # noqa: BLE001  fail closed: no document is left out
            return set(self.docset)

    def _drop_stages(self, keys):
        """Takes these later stages out of the plan and says so; a document a later stage that stays is made from is not left
        out, and the line says which stage needs it. Settled as one set. Returns the keys left out."""
        later = self.stages[self.stage_i + 1:]
        if bad := [k for k in keys if k not in later]:
            self._event("system", "drop_stages", f"not a stage still to be made: {bad}")
        gone, kept, needs = [k for k in dict.fromkeys(keys) if k in later], {}, {k: self._stage_needs(k) for k in later}
        while hit := next(((k, b) for k in gone for b in later if b not in gone and k in needs[b]), None):
            gone.remove(hit[0])
            kept[hit[0]] = hit[1]
        if gone:
            self.stages = [k for k in self.stages if k not in gone]
            self.docset = [k for k in self.docset if k not in gone]
            self._event("system", "drop_stages", f"left out: {gone}")
            self.post("system", f"Left out on the Requester's decision: {and_list(self._sw(k) for k in gone)}.")
        for k, b in kept.items():
            self._event("system", "drop_stages", f"{k} not left out: {b} needs it")
            self.post("system", f"{self._sw(k)[0].upper() + self._sw(k)[1:]} is not left out: {self._sw(b)} is still to be made and is written from it.",
                      warning=True)
        return gone''', r'''
    def _drop_stages(self, keys):
        """Takes these later stages out of the plan and says so. Settled as one set. Returns the keys left out."""
        later = self.stages[self.stage_i + 1:]
        if bad := [k for k in keys if k not in later]:
            self._event("system", "drop_stages", f"not a stage still to be made: {bad}")
        gone = [k for k in dict.fromkeys(keys) if k in later]
        if gone:
            self.stages = [k for k in self.stages if k not in gone]
            self._event("system", "drop_stages", f"left out: {gone}")
            self.post("system", f"Left out on the Requester's decision: {and_list(self._sw(k) for k in gone)}.")
        return gone'''),
    Over("P137", "j2.py", r'''    def _stages_finished(self):
        """The last stage left in the chain is done (the rest were left out): the same closing as a normal Done."""
        self.post("identity", ("Your design documents are ready." if len(self.docset) > 1 else
                  "Your document is ready." if self.docset else self._page_ready()) + "".join(f" {x}." for x in self._parked_lines()),
                  done=True, to_user=True, next="user")      # P52 (D468)
        self.outcome = self._chain_done("Done: the design documents are workable. Every done-when item, rubric item and "
                                        "necessary condition passes in each." if len(self.docset) > 1 else self.out["done"])
        self.turn = None      # review R5-1: a stage's blocked item is named

    def _begin_stage(self, kind, base):
        """Fresh working state for the next stage; the earlier stage's workflows and documents are kept for the record.
        A send deed (j2_send.DEEDS) is the one stage with no agents: code does it all in _deed_stage."""
        if kind in j2_send.DEEDS:
            return self._deed_stage(kind)
        self.past_workflows += self.workflows
        self.workflows, self.sites, self.sections, self.audits, self.style = [], [], {}, [], None
        self.goal, self.stamped, self.proposed_atoms, self.p_refused = None, False, {}, {}
        self.proposed_fields, self.v_refused, self.v_refused_secs, self.item_secs = {}, {}, {}, {}
        self.fail_floor, self.feedback, self.drop_answer, self.adapt_idle, self.last_limit = 0, None, None, None, None
        self.write_lock = self.atom = None
        self.last_failure, self.repeat_steps = None, []      # P28 (D431): a new stage's builds start fresh
        self.hold_log, self.rejects_asked, self.repeat_rows, self.plain = {}, set(), {}, {}      # P52 (D468): and so does what repeated
        self.prop_sig, self.wf_sig, self.refused_sig, self.unnamed, self.last_rejected = {}, {}, {}, {}, []
        self.lacks_inputs, self.gate_count = {}, {}      # P63 (D481), P64 (D482): and so do the judge's rejections
        self.site_tag = kind + "-"
        self.stage_calls0 = self.calls
        self._apply_output(kind)
        if is_page(kind):
            self.post("system", f"The documents are done. Now the {self._page_word()}, built from them.")
            self.proposed_lld = {}
            if (self.chain.get("lld") or {}).get("sections"):       # only an LLD is a blueprint; an HLD alone is a summary
                self.blueprint = copy.deepcopy(self.chain["lld"])
                self.WF_FMT = self.WF_FMT.replace('"covers": [int]', '"lld_sections": [str] (the LLD section ids this '
                                                  'workflow implements, e.g. "S1"), "covers": [int]')
                self.GRANT_FMT = self.GRANT_FMT.replace('"covers": [int]', '"lld_sections": [str], "covers": [int]')
            return self._handoff("identity", kind="intake")
        self.goal = stage_goal(kind, self.stage_archive[0]["goal"], dict(self.chain))
        if self.intake:      # what the Requester told Identity before the first document (details, form fields) is in every stage's charter
            self.goal["requester_answers"] = [x["answer"] for x in self.intake]
        self.goal["charter_items"] = list(self.goal["done_when"])
        self.goal["core_items"] = list(self.goal["done_when"])
        self.goal.pop("core", None)
        self.save("goal.json", self.goal)
        self.stamped = True
        self.post("system", f"Next: the {kind.upper()}, written from the {'PRD' if kind == 'hld' else 'HLD'}'s agent_output.")
        self._handoff("adaptation", kind="propose", new_cycle=True,
                      why=f"The {self.stages[self.stage_i - 1].upper()} is done. Propose the first workflows for the {kind.upper()}.")

    def _deed_stage(self, kind):
        """A send deed after the documents: one workflow, one atom, no charter, plan, builder or audit. Code builds the
        message from the last finished document, sends it (dry-run or mock; recipient only from the environment),
        writes the receipt, and runs the atom's one check, which only reads that receipt. Then the chain goes on."""
        if j2_send.DEEDS[kind]["channel"] == "email" and self._confirm_send({"deed": kind}):''', r'''    def _stages_finished(self):
        """The last stage left is done (the sends after it were left out): the same closing as a normal Done."""
        self.post("identity", self._page_ready() + "".join(f" {x}." for x in self._parked_lines()),
                  done=True, to_user=True, next="user")      # P52 (D468)
        self.outcome = self._chain_done(self.out["done"])
        self.turn = None      # review R5-1: a stage's blocked item is named

    def _deed_stage(self, kind):
        """A send deed after the product: one workflow, one atom, no charter, plan, builder or audit. Code builds the
        message from the newest document the brief named (_send_source), sends it (dry-run or mock; recipient only from the
        environment), writes the receipt, and runs the atom's one check, which only reads that receipt. Then the next stage goes on."""
        if j2_send.DEEDS[kind]["channel"] == "email" and self._confirm_send({"deed": kind}):'''),
    Over("P137", "j2.py", r'''    def _send_source(self):
        """P56 (D472): what a send sends, {"file" (from the run folder), "atoms"}: an old chain's last document; else the
        newest document the brief named that the run wrote (in the product's folder, the run folder or artifacts/); else
        the newest .md file of the run's artifacts/; None when there is none."""
        if self.docs:
            return self.docs[next(reversed(self.docs))]
        base = os.path.relpath(self._out_dir(), self.dir).replace(os.sep, "/") if self.folder else None''', r'''    def _send_source(self):
        """P56 (D472): what a send sends, {"file" (from the run folder), "atoms"}: the newest document the brief named that
        the run wrote (in the product's folder, the run folder or artifacts/); else the newest .md file of the run's
        artifacts/; None when there is none."""
        base = os.path.relpath(self._out_dir(), self.dir).replace(os.sep, "/") if self.folder else None'''),
    Over("P137", "j2.py", r'''        return {"file": f, "atoms": atoms}

    GOAL_TAGS = {"prd": "PRD", "hld": "HLD", "lld": "LLD"}      # and a page type by its label (_milestone)
''', r'''        return {"file": f, "atoms": atoms}
'''),
    Over("P137", "j2.py", r'''    def _milestone(self, r=None):
        """A goal reached (a document filed and checked, or the site workable): one email about it, built and sent by code,
        when milestone emails are on (J2_MILESTONE_EMAILS=1, or the brief asks for updates by email). Dry-run or mock only,''', r'''    def _milestone(self, r=None):
        """A goal reached (the site workable): one email about it, built and sent by code,
        when milestone emails are on (J2_MILESTONE_EMAILS=1, or the brief asks for updates by email). Dry-run or mock only,'''),
    Over("P137", "j2.py", r'''        kind = self.stage_kind or self.output
        tag = self.GOAL_TAGS.get(kind) or (j2_types.info(kind)["label"] if is_page(kind) else None)
        if not tag or any(x["goal"] == tag for x in self.milestone_log):''', r'''        kind = self.stage_kind or self.output
        tag = j2_types.info(kind)["label"] if is_page(kind) else None
        if not tag or any(x["goal"] == tag for x in self.milestone_log):'''),
    Over("P137", "j2.py", r'''        checks = (sum(1 for r in res if r.get("pass") is True), len(res))
        art = self.out["file"] if self.doc else "site/index.html"
        path = os.path.join(self.dir, art)
        text = open(path, encoding="utf-8").read() if os.path.isfile(path) else ""
        if self.doc:      # the document's first section: its first line of text
            sec = re.split(r"^##\s+.*$", text, flags=re.M)
            summary = next((ln.strip(" -*#") for ln in (sec[1] if len(sec) > 1 else text).splitlines() if ln.strip(" -*#")), "")
        else:
            summary = re.split(r"(?<=[.!?])\s", str(base.get("statement") or ""))[0]
        built = j2_send.milestone(project, tag, len(self.sites) or None, checks, summary)''', r'''        checks = (sum(1 for r in res if r.get("pass") is True), len(res))
        art = "site/index.html"
        path = os.path.join(self.dir, art)
        text = open(path, encoding="utf-8").read() if os.path.isfile(path) else ""
        summary = re.split(r"(?<=[.!?])\s", str(base.get("statement") or ""))[0]
        built = j2_send.milestone(project, tag, len(self.sites) or None, checks, summary)'''),
    Over("P137", "j2.py", r'''        words = " ".join(x["note"] for x in self.deed_log)
        self.post("identity", f"{'Your design documents are ready.' if len(self.docset) > 1 else 'Your document is ready.'} {words}",
                  done=True, to_user=True, next="user")
        base = ("Done: the design documents are workable. Every done-when item, rubric item and necessary condition "
                "passes in each." if len(self.docset) > 1 else self.out["done"])
        failed = any(x["pass"] is False or x.get("status") != "done" for x in self.deed_log)''', r'''        words = " ".join(x["note"] for x in self.deed_log)
        self.post("identity", f"Your document is ready. {words}", done=True, to_user=True, next="user")
        base = self.out["done"]
        failed = any(x["pass"] is False or x.get("status") != "done" for x in self.deed_log)'''),
    Over("P137", "j2.py", r'''                      f"REQUESTER'S BRIEF: {self.request}\nEARLIER QUESTIONS AND ANSWERS: {json.dumps(self.intake)}\n"
                      f"{feedback}\n" + self._run_tpl_intake() + self._intake_documents() + (self.out["intake"] + (SITE_FIRST.format(page=self._page_word()) if self._page_word() and not change else "") if self.doc else
                      self.out.get("intake") or "J2.a: is there enough information to work? You need enough to write the charter: "''', r'''                      f"REQUESTER'S BRIEF: {self.request}\nEARLIER QUESTIONS AND ANSWERS: {json.dumps(self.intake)}\n"
                      f"{feedback}\n" + self._run_tpl_intake() + self._intake_documents() + (self.out["intake"] if self.doc else
                      self.out.get("intake") or "J2.a: is there enough information to work? You need enough to write the charter: "'''),
    Over("P137", "j2.py", r'''                      "asks for; if the charter leaves any of it out, list it in dropped_from_brief with the reason. "
                      "Don't plan costs or resources.") + BEHAVIOUR_RULE + (SITE_LATER.format(page=self._page_word()) if self.docset and not self.doc and not change else "")
                      + ("\nRecord the charter now (enough=true) from what you have." if last else "") + drop_task, mock,''', r'''                      "asks for; if the charter leaves any of it out, list it in dropped_from_brief with the reason. "
                      "Don't plan costs or resources.") + BEHAVIOUR_RULE
                      + ("\nRecord the charter now (enough=true) from what you have." if last else "") + drop_task, mock,'''),
    Over("P137", "j2.py", r'''            goal["business_type"] = self.output
            if self.output in ("hld", "lld"):      # a design document asked for without a PRD: its own sections and checks
                goal = stage_goal(self.output, goal, self.chain)
                tags = []          # code's items replace Identity's: their kinds are the sections' parts
                checks = [goal["item_checks"][c] for c in goal["done_when"]]      # P30 (D433): and their checks are code's
                marks = {k: [] for k in marks}     # and Identity's item numbers no longer point at them
        # The no-errors gate has fixed wording: Identity can't extend it with features (runs/j2-20261009-133203''', r'''            goal["business_type"] = self.output
        # The no-errors gate has fixed wording: Identity can't extend it with features (runs/j2-20261009-133203'''),
    Over("P137", "j2.py", r'''                self._raise_budget(add, f"the Requester's answer: {answer}")
        if decision == "ship" and limit and self.doc and self.stages and self.stage_i + 1 < len(self.stages):
            # A document in a chain: accept it as it is (open items recorded) and go on with the next stage.
            fails = workable(self.audits[-1]) if self.audits else []
            self.open_docs.append(f"{self._sw(self.stage_kind)}: {'; '.join(fails)}" if fails else
                                  self._sw(self.stage_kind))
            self.post("identity", f"Got it. We'll keep {self._sw(self.stage_kind)} as it is and go on with "
                      f"{and_list(self._sw(k) for k in self.stages[self.stage_i + 1:])}.", to_user=True, next="user")
            self.post("system", f"Accepted as it is on the Requester's decision: {self._sw(self.stage_kind)}.")
            if self._next_stage():
                return
        if decision in ("ship", "stop"):''', r'''                self._raise_budget(add, f"the Requester's answer: {answer}")
        if decision in ("ship", "stop"):'''),
    Over("P137", "j2.py", r'''                return
        self.post("identity", ("We're finished. Kept as they were: " + "; ".join(self.open_docs) + "." if self.open_docs else
                               "Your design documents are ready." if self.docset and not is_page(self.stage_kind) and
                               len(self.docset) > 1 else
                               r.get("to_requester") or r.get("say") or ("Your document is ready." if self.doc else
                                                                         self._page_ready()))
                  + "".join(f" {x}." for x in self._parked_lines() if x not in str(r.get("to_requester"))), done=True,      # P52 (D468)
                  to_user=True, next="user")
        self.outcome = (self._ship_outcome("after the Requester accepted a document as it is") if self.open_docs else
                        "Done: the design documents are workable. Every done-when item, rubric item and necessary "
                        "condition passes in each." if self.docset and self.doc and len(self.docset) > 1
                        else self.out["done"])
        if self.accepted and not self.open_docs:
            self.outcome += f" Still open, accepted as it is by the Requester: {'; '.join(self.accepted)}."''', r'''                return
        self.post("identity", (r.get("to_requester") or r.get("say") or ("Your document is ready." if self.doc else
                                                                         self._page_ready()))
                  + "".join(f" {x}." for x in self._parked_lines() if x not in str(r.get("to_requester"))), done=True,      # P52 (D468)
                  to_user=True, next="user")
        self.outcome = self.out["done"]
        if self.accepted:
            self.outcome += f" Still open, accepted as it is by the Requester: {'; '.join(self.accepted)}."'''),
    Over("P137", "j2.py", r'''        self.turn = None
        if self.memory and not self.docset and not self._unchecked():      # P59 (D477): no playbook from work nobody could check
            self._save_playbook()''', r'''        self.turn = None
        if self.memory and not self._unchecked():      # P59 (D477): no playbook from work nobody could check
            self._save_playbook()'''),
    Over("P137", "j2.py", r'''                return json.dumps(self._mock_doc_plan(fails))
            if self.blueprint and not self.workflows and not self.feedback:
                return json.dumps(self._mock_blueprint_plan(crit))
            if self.feedback:''', r'''                return json.dumps(self._mock_doc_plan(fails))
            if self.feedback:'''),
    Over("P137", "j2.py", r'''                      + (doc_plan_data(self.output) if self.doc else "")
                      + self._blueprint_plan() + self.ATOM_RULES
                      + f"\nNECESSARY CONDITIONS (code checks every one on the built {self.out['noun']}; it is workable "''', r'''                      + (doc_plan_data(self.output) if self.doc else "")
                      + self.ATOM_RULES
                      + f"\nNECESSARY CONDITIONS (code checks every one on the built {self.out['noun']}; it is workable "'''),
    Over("P137", "j2.py", r'''        per-charter plan stays website-only, so a document stage's prompts are unchanged (doc_unchanged)."""
        return (self.realization and self.goal and not self.doc and not self.blueprint
                and (self.real_replan or (not self.feedback and not self._all_wfs())))''', r'''        per-charter plan stays website-only, so a document stage's prompts are unchanged (doc_unchanged)."""
        return (self.realization and self.goal and not self.doc
                and (self.real_replan or (not self.feedback and not self._all_wfs())))'''),
    Over("P137", "j2.py", r'''    def _change_applies(self, change=None):
        return (os.getenv("J2_CHANGE", "0") == "1" and bool(self.realization) and not self.doc and not self.blueprint
                and self.real is not None and bool(change or self.feedback))''', r'''    def _change_applies(self, change=None):
        return (os.getenv("J2_CHANGE", "0") == "1" and bool(self.realization) and not self.doc
                and self.real is not None and bool(change or self.feedback))'''),
    Over("P137", "j2.py", r'''        if not self.workflows:
            link = {x: f"{c[0]}_ids" for k in j2_types.names() for x, c in doc_cites(k).items()}      # the ids the plan must name (a chain link)
            ids = lambda x: ((self.goal or {}).get("chain") or {}).get(link.get(x)) or []
            wfs = [{"name": f"Write {x}", "kind": "build", "sections": [x],
                    "goal_gap": f"The {self.out['noun']} has no {x} section yet", "parts": [mock_item_kind(x)],
                    "covers": [self._no(c) for c in crit if sec_of(c) == x], "outputs": [self.out["file"]],
                    "completion_check": f"## {x} is present and not empty" + (f", and covers {', '.join(ids(x))}"
                                                                                if ids(x) else "")} for x in secs]
            return {"say": f"@Priority One workflow per PRD section: {', '.join(secs)}.", "act": "PROPOSE",''', r'''        if not self.workflows:
            wfs = [{"name": f"Write {x}", "kind": "build", "sections": [x],
                    "goal_gap": f"The {self.out['noun']} has no {x} section yet", "parts": [mock_item_kind(x)],
                    "covers": [self._no(c) for c in crit if sec_of(c) == x], "outputs": [self.out["file"]],
                    "completion_check": f"## {x} is present and not empty"} for x in secs]
            return {"say": f"@Priority One workflow per PRD section: {', '.join(secs)}.", "act": "PROPOSE",'''),
    Over("P137", "j2.py", r'''            self._item_texts(w)
            if self.blueprint:
                self.proposed_lld[w.get("name")] = w.get("lld_sections")
        return r''', r'''            self._item_texts(w)
        return r'''),
    Over("P137", "j2.py", r'''                if c.get("plan") and c.get("severity") != "warn" and c["id"] not in met
                and not re.search(c["plan"], text, re.I)
                and (not c.get("key") or (self.goal or {}).get("chain", {}).get(c["key"]))]   # a link needs the earlier document
        return gaps + self._lld_gaps(wfs) + self._file_gaps(wfs)
''', r'''                if c.get("plan") and c.get("severity") != "warn" and c["id"] not in met
                and not re.search(c["plan"], text, re.I)]
        return gaps + self._file_gaps(wfs)
'''),
    Over("P137", "j2.py", r'''                for c in conds for f in charter_list(self.goal, c.get("charter_field")) if f not in have]

    def _mock_blueprint_plan(self, crit):
        """Mock Adaptation for a site with an LLD: the scaffold, then one workflow per LLD section; the charter's items
        are spread over them so each pays its rate-card minimum, the last one takes what is left."""
        secs, items = self.blueprint["sections"], [c for c in crit if "phone" not in str(c).lower()]
        wfs = [{"name": "Scaffold and styling", "goal_gap": "No site exists", "parts": ["styling"], "covers": [],
                "lld_sections": [], "outputs": [PAGE_FILE], "completion_check": "index.html loads with a nav to every "
                                                                                 "section and a main action in the hero"}]
        for n, sec in enumerate(secs):
            mine = items[n:n + 1] if n < len(secs) - 1 else items[n:]
            wfs.append({"name": f"Build section {sec['id']}", "goal_gap": f"LLD section {sec['id']} is not on the page",
                        "parts": [mock_item_kind(c) for c in mine] or ["interactive_feature"],
                        "covers": [self._no(c) for c in mine], "lld_sections": [sec["id"]], "outputs": [PAGE_FILE],
                        "completion_check": f"The page matches LLD section {sec['id']}"})
        return {"say": "@Priority One workflow per LLD section, after the scaffold.", "act": "PROPOSE", "next": "Priority",
                "workflows": wfs}

    def _blueprint_plan(self):
        if not self.blueprint:
            return ""
        return ("\nTHE LLD IS THE BLUEPRINT: plan one workflow per LLD section and list the LLD section ids it implements "
                "in lld_sections (a styling or fix workflow may list none). Every LLD section needs a workflow. LLD "
                f"SECTIONS: {json.dumps([{'id': x['id'], 'anchor': x['anchor'], 'implements': x['implements']} for x in self.blueprint['sections']])}")

    def _lld_gaps(self, wfs):
        """Before building the site from the LLD: every LLD section has a workflow, and every workflow that builds
        something cites the LLD sections it implements. Pseudo-conditions, worded for the plan flag."""
        if not self.blueprint:
            return []
        ids = [x["id"] for x in self.blueprint["sections"]]
        live = [w for w in self.workflows if w["status"] in ("registered", "held", "running", "done")]
        cited = {str(i) for w in list(wfs) + live for i in w.get("lld_sections") or []}
        out = [{"id": i, "text": "an LLD section", "why": f"no workflow implements LLD section {i}"} for i in ids if i not in cited]
        out += [{"id": w.get("name"), "text": "no LLD citation", "why": f"workflow {w.get('name')!r} cites no LLD section "
                 "(lld_sections)"} for w in wfs if not w.get("lld_sections") and not w.get("revises")
                and not set(w.get("parts") or ["x"]) <= {"styling", "fix"}]
        out += [{"id": w.get("name"), "text": "unknown LLD section", "why": f"workflow {w.get('name')!r} cites "
                 f"{[i for i in w.get('lld_sections') or [] if str(i) not in ids]}, which are not LLD sections"}
                for w in wfs if any(str(i) not in ids for i in w.get("lld_sections") or [])]
        return out
''', r'''                for c in conds for f in charter_list(self.goal, c.get("charter_field")) if f not in have]
'''),
    Over("P137", "j2.py", r'''        return [squash(t) for t in texts] if pieces else squash(" ".join(texts))

    def _approved_docs_text(self):
        """The approved documents of this run (documents.json: a stage that passed its audit), squashed, for N6's
        source. The document being checked is left out, so it never sources itself."""
        out = []
        for d in self.docs.values():
            path = os.path.join(self.dir, d["file"])
            if (self.doc and d["file"] == self.out.get("file")) or not os.path.isfile(path):
                continue
            with open(path, encoding="utf-8") as f:
                out.append(without_ids(f.read()))      # before squash: lowercase "r1" would read as a number
        return squash(" ".join(out))
''', r'''        return [squash(t) for t in texts] if pieces else squash(" ".join(texts))
'''),
    Over("P137", "j2.py", r'''                                           "dependencies": w.get("dependencies"), "sections": w.get("sections")}, batch)
            lld = [str(i) for i in (w.get("lld_sections") or self.proposed_lld.get(name) or [])] if self.blueprint else []
            unknown_lld = [i for i in lld if i not in {x["id"] for x in self.blueprint["sections"]}] if self.blueprint else []
            rc, unknown = price(w)''', r'''                                           "dependencies": w.get("dependencies"), "sections": w.get("sections")}, batch)
            rc, unknown = price(w)'''),
    Over("P137", "j2.py", r'''                      if (odd := self._unknown_deps(w, batch)) and (names := self._dep_names(batch))
                      else f"it cites LLD section(s) that don't exist: {unknown_lld}" if unknown_lld
                      else (f"it names section(s) the {self.out['noun']} template doesn't have: {', '.join(bad_secs)} "''', r'''                      if (odd := self._unknown_deps(w, batch)) and (names := self._dep_names(batch))
                      else (f"it names section(s) the {self.out['noun']} template doesn't have: {', '.join(bad_secs)} "'''),
    Over("P137", "j2.py", r'''                    (("dependencies",), (odd := self._unknown_deps(w, batch)) and (names := self._dep_names(batch))),
                    (("lld",), unknown_lld),
                    (("sections",), bad_secs),''', r'''                    (("dependencies",), (odd := self._unknown_deps(w, batch)) and (names := self._dep_names(batch))),
                    (("sections",), bad_secs),'''),
    Over("P137", "j2.py", r'''                wf["sections"] = list(src_secs)      # a fix that names none rewrites the sections of what it revises
            if lld:       # the LLD slice is this workflow's spec: code adds the check that the page matches it
                wf["lld_sections"] = lld
                wf["atoms"][0]["verification"] = list(wf["atoms"][0].get("verification") or []) + [self._lld_check_for(lld)]
            # J2.e: the workflow gets its own agent, which owns one marked section of the site file. "revises" hands''', r'''                wf["sections"] = list(src_secs)      # a fix that names none rewrites the sections of what it revises
            # J2.e: the workflow gets its own agent, which owns one marked section of the site file. "revises" hands'''),
    Over("P137", "j2.py", r'''
    def _lld_check_for(self, ids):
        return {"text": f"The page matches LLD section(s) {', '.join(ids)}: ids, selectors and form fields as specified",
                "type": "lld-slice", "target": ", ".join(ids), "expect": True, "spec": lld_slice(self.blueprint, ids)}

    def _wf_items(self, w):''', r'''
    def _wf_items(self, w):'''),
    Over("P137", "j2.py", r'''                art_sec_schema = j2_template_lib.transport(art_tpl)
        served, served_state = None, {}      # J2_ARTIFACT_LIBRARY=1: the source run's section, decided before any model call
        if self.art_lib and self.doc and art_model is not None and art_tpl is not None and self.run_tpl:
            served = self._route_content(w, art_kind, art_sec)
        attempt, failed, evidence, prev_sig, early, spec_stop = 0, [], "", set(), None, None
        while True:''', r'''                art_sec_schema = j2_template_lib.transport(art_tpl)
        attempt, failed, evidence, prev_sig, early = 0, [], "", set(), None
        while True:'''),
    Over("P137", "j2.py", r'''                            + f"\n```markdown\n{self.out['mock_section'](w, self.goal)}```")
                head, body = mock_section(w, self.goal, self.sections, self._lld_slice_for(w),
                                          [x["anchor"] for x in self.blueprint["sections"]
                                           if x["id"] in {i for o in self.workflows for i in o.get("lld_sections") or []}]
                                          if self.blueprint else ())
                return (json.dumps({"say": f"@Coordination {fn} done: {w['name']}. Section {sid} written.",''', r'''                            + f"\n```markdown\n{self.out['mock_section'](w, self.goal)}```")
                head, body = mock_section(w, self.goal, self.sections)
                return (json.dumps({"say": f"@Coordination {fn} done: {w['name']}. Section {sid} written.",'''),
    Over("P137", "j2.py", r'''                                    'what you changed; code runs your checks and reports them, so don\'t claim they pass), '
                                    '"human_output": str (1 to 3 plain sentences telling a person what you built; \"done.\" alone is rejected), "atom_human_output": str (1 or 2 plain sentences telling the Requester what this part created, in everyday words: no ids, no selectors, no \"units\"), "blocked_by": [str] (only when a check fails because of another workflow\'s work: the ids of those workflows, e.g. [\"W-2\"]; [] otherwise)' + ITEM_STATUS_FMT + ', "next": "Coordination", ' + (self.SPEC_FMT if self.blueprint else '') + (self.BOARD_FMT if j2_board.enabled() else '') + self.REASON + '}. '
                                    + ('Then a ```style block with the style guide as JSON: ' + STYLE_FMT + '. ' if first''', r'''                                    'what you changed; code runs your checks and reports them, so don\'t claim they pass), '
                                    '"human_output": str (1 to 3 plain sentences telling a person what you built; \"done.\" alone is rejected), "atom_human_output": str (1 or 2 plain sentences telling the Requester what this part created, in everyday words: no ids, no selectors, no \"units\"), "blocked_by": [str] (only when a check fails because of another workflow\'s work: the ids of those workflows, e.g. [\"W-2\"]; [] otherwise)' + ITEM_STATUS_FMT + ', "next": "Coordination", ' + (self.BOARD_FMT if j2_board.enabled() else '') + self.REASON + '}. '
                                    + ('Then a ```style block with the style guide as JSON: ' + STYLE_FMT + '. ' if first'''),
    Over("P137", "j2.py", r'''
            if served and served.get("door") == "reuse" and not served_state.get("tried"):      # J2_ARTIFACT_LIBRARY=1: served, no model call
                served_state["tried"] = True
                got, raw, guide, meta, stop = self._serve_content(w, served, served_state, art_kind, art_sec, art_model, sid,
                                                                  first, attempt)
                if got is None:      # the data does not follow this run's template: the builder starts from it as a draft
                    got, raw, guide, meta, stop = one_call()
            else:
                got, raw, guide, meta, stop = one_call()
            if got is None:      # code writes the failure report, so the unusable reply isn't route-checked''', r'''
            got, raw, guide, meta, stop = one_call()
            if got is None:      # code writes the failure report, so the unusable reply isn't route-checked'''),
    Over("P137", "j2.py", r'''            os.makedirs(os.path.join(self.dir, "site"), exist_ok=True)
            for name in ((f"site/{self.site_tag}v{len(self.sites)}.md", self.out.get("file")) if self.doc else
                         (f"site/v{len(self.sites)}.html", "site/index.html")):''', r'''            os.makedirs(os.path.join(self.dir, "site"), exist_ok=True)
            for name in ((f"site/v{len(self.sites)}.md", self.out.get("file")) if self.doc else
                         (f"site/v{len(self.sites)}.html", "site/index.html")):'''),
    Over("P137", "j2.py", r'''                    self._save_artifact_data("design", len(self.sites))
            if self.blueprint and (verdict := self._spec_conflict(w, meta)):
                if verdict == "revised":
                    for a in w["atoms"]:      # the check now holds the revised slice
                        a["verification"] = [self._lld_check_for(w["lld_sections"]) if c.get("type") == "lld-slice" else c
                                             for c in a.get("verification") or []]
                else:
                    spec_stop = meta["spec_conflict"]
            failed = self._run_checks(w, attempt, html_out)
            if art_model is not None:      # J2_ARTIFACT_SCHEMA=1: shape, rules and render, each with its receipt
                failed = self._artifact_receipts(w, attempt, art_kind, art_sec, art_model) + failed
            if served_state.get("live") and failed:      # the served section failed a check: rolled back, a draft for the builder
                self._serve_rollback(w, served, served_state, sid, art_kind, art_sec, failed)
            if spec_stop:
                early = f"the builder reports a second conflict with LLD section {spec_stop.get('section')}"
                break
            if not failed or attempt >= MAX_CHECK_ATTEMPTS:''', r'''                    self._save_artifact_data("design", len(self.sites))
            failed = self._run_checks(w, attempt, html_out)
            if art_model is not None:      # J2_ARTIFACT_SCHEMA=1: shape, rules and render, each with its receipt
                failed = self._artifact_receipts(w, attempt, art_kind, art_sec, art_model) + failed
            if not failed or attempt >= MAX_CHECK_ATTEMPTS:'''),
    Over("P137", "j2.py", r'''        self.write_lock = self.atom = None
        if spec_stop:
            for a in w["atoms"]:
                a["status"] = "failed"
        nxt, note = "coordination", None      # a builder only reports to Coordination: code sets it, whatever "next" says
        human = self._human_output(w, meta, sid)
        self._atom_outputs(w, meta, attempt)
        says = self._built_line(w, failed, human)      # P117 (D598)
        w["status"], w["version"] = "done", len(self.sites)
        self.save("workflows.json", self.workflows)
        self._board_forward(w)      # built after a board change to a document it depends on: marked re-checked
        self._say(fn, f"@Coordination {says}" + (f" [read {', '.join(board_read)}]" if board_read else ""), nxt, note,''', r'''        self.write_lock = self.atom = None
        nxt, note = "coordination", None      # a builder only reports to Coordination: code sets it, whatever "next" says
        human = self._human_output(w, meta, sid)
        self._atom_outputs(w, meta, attempt)
        says = self._built_line(w, failed, human)      # P117 (D598)
        w["status"], w["version"] = "done", len(self.sites)
        self.save("workflows.json", self.workflows)
        self._say(fn, f"@Coordination {says}" + (f" [read {', '.join(board_read)}]" if board_read else ""), nxt, note,'''),
    Over("P137", "j2.py", r'''                                "single-page rule.", warning=True)
        if failed or spec_stop:
            bad = sorted({r["atom"] for r in failed}) or [a["id"] for a in w["atoms"]]
            for a in w["atoms"]:
                if a["id"] in bad:
                    a["status"] = "failed"
            blocked = self._blocked_by(meta, fn) if early and not spec_stop else []
            owner = ((self._lld_owner_note(spec_stop) if spec_stop else
                      f"The builder names {', '.join(blocked)} as the cause (blocked_by). " + self._owner_note(failed, sid)
                      if blocked else self._owner_note(failed, sid)) if early else "")
            self.post("system", f"{', '.join(bad)} failed its checks on " + (f"attempt {attempt}: {early}, so no more "
                                f"attempts. {owner}" if early else f"all {MAX_CHECK_ATTEMPTS} attempts.") + " Code sends "
                                "the receipts to Adaptation, which decides whether the check or the build is wrong.")
            return self._handoff("adaptation", kind="atom_failed", wid=fn, atoms=bad, attempt=attempt, owner_note=owner)
        if served_state.get("live"):      # J2_ARTIFACT_LIBRARY=1: the served section passed every check: it counts, and is refunded
            self._serve_done(w, served)
        self._output_passed(w)      # P56 (D472): its outputs are artifacts of the run and of the library''', r'''                                "single-page rule.", warning=True)
        if failed:
            bad = sorted({r["atom"] for r in failed}) or [a["id"] for a in w["atoms"]]
            for a in w["atoms"]:
                if a["id"] in bad:
                    a["status"] = "failed"
            blocked = self._blocked_by(meta, fn) if early else []
            owner = ((f"The builder names {', '.join(blocked)} as the cause (blocked_by). " + self._owner_note(failed, sid)
                      if blocked else self._owner_note(failed, sid)) if early else "")
            self.post("system", f"{', '.join(bad)} failed its checks on " + (f"attempt {attempt}: {early}, so no more "
                                f"attempts. {owner}" if early else f"all {MAX_CHECK_ATTEMPTS} attempts.") + " Code sends "
                                "the receipts to Adaptation, which decides whether the check or the build is wrong.")
            return self._handoff("adaptation", kind="atom_failed", wid=fn, atoms=bad, attempt=attempt, owner_note=owner)
        self._output_passed(w)      # P56 (D472): its outputs are artifacts of the run and of the library'''),
    Over("P137", "j2.py", r'''        if self.doc:
            names = (self.out["file"], f"site/{self.site_tag}v{n}.md")
        elif m and self.out.get("output") != "folder":''', r'''        if self.doc:
            names = (self.out["file"], f"site/v{n}.md")
        elif m and self.out.get("output") != "folder":'''),
    Over("P137", "j2.py", r'''
    def _served_status(self, w, src):
        """P30 (D433): a section the content door served unchanged carries the status the earlier run's builders set for the
        items this workflow owns (its stored workflows.json, the latest done workflow wins, by item text); an item it holds
        none for is not_built. Code copies a status an agent set, never decides one (review R1-6)."""
        try:
            with open(os.path.join((src or {}).get("dir") or "", "workflows.json"), encoding="utf-8") as f:
                old = json.load(f)
        except (OSError, ValueError):
            old = []
        st = {}
        for x in old if isinstance(old, list) else []:
            if isinstance(x, dict) and x.get("status") == "done" and isinstance(x.get("item_status"), dict):
                st.update(x["item_status"])
        return [{"item": self._no(t), "status": (st.get(t) or {}).get("status", "not_built"),
                 "reason": (st.get(t) or {}).get("reason") or ("" if t in st else "the earlier run stored no status for it")}
                for t in self._owned_items(w)]

    def _store_item_status(self, w, meta):''', r'''
    def _store_item_status(self, w, meta):'''),
    Over("P137", "j2.py", r'''    def _stage_blocked(self):
        """P30 (D433, review R4-1): the blocked lines of each earlier stage of a design-document chain, kept when it was left
        (_next_stage), named by stage: _begin_stage resets the goal, audits and workflows, so the outcome reads them here.''', r'''    def _stage_blocked(self):
        """P30 (D433, review R4-1): the blocked lines of each earlier stage of a run in stages (the product before a send), kept when it was left
        (_next_stage), named by stage: _begin_stage resets the goal, audits and workflows, so the outcome reads them here.'''),
    Over("P137", "j2.py", r'''                                    "agent_output": a["agent_output"]}, ensure_ascii=False) + "\n")
        self.save("workflows.json", self.workflows)

    SPEC_FMT = ('"spec_conflict": null|{"section": str (the LLD section id), "reason": str, "use": {"#spec-selector": '
                '"#selector-you-built"}, "fields": {"F4": null|"text"} (optional: null removes that spec field because the charter has no '
                'such field, a string gives its new type)} (only when your spec can\'t be built as written; never deviate '
                'silently), ')

    BOARD_FMT = ('"question": null|{"to": str (an atom id from OTHER SECTIONS or BOARD), "about": str, "text": str, '
                 '"same_as": str|null (the BOARD id that already answers it, if one does: then read that answer instead)} '
                 '(optional: the one atom that knows; at most one question per atom), "board_used": null|[str] (optional: the board ids, e.g. ["Q-1"], whose answer you used), ')''', r'''                                    "agent_output": a["agent_output"]}, ensure_ascii=False) + "\n")
        self.save("workflows.json", self.workflows)

    BOARD_FMT = ('"question": null|{"to": str (an atom id from OTHER SECTIONS or BOARD), "about": str, "text": str, '
                 '"same_as": str|null (the BOARD id that already answers it, if one does: then read that answer instead)} '
                 '(optional: the one atom that knows; at most one question per atom), "board_used": null|[str] (optional: the board ids, e.g. ["Q-1"], whose answer you used), ')'''),
    Over("P137", "j2.py", r'''                    '(optional: the board ids, e.g. ["Q-1"], whose answer you used)')

    def _hld_summary(self):
        comps = (self.chain.get("hld") or {}).get("components")
        return ("\nHLD SUMMARY (components): " + json.dumps([{k: c[k] for k in ("id", "name", "responsibility")} for c in comps],
                                                            ensure_ascii=False)) if comps else ""
''', r'''                    '(optional: the board ids, e.g. ["Q-1"], whose answer you used)')
'''),
    Over("P137", "j2.py", r'''        """What a builder sees of the rest of the site. Plain runs: the whole page (J2_SLIM=1: the sections it depends on
        and the manifest). With an LLD: its own slice of it (its spec), the sections it depends on and a short HLD
        summary instead of the page; J2_SLIM=1 adds the manifest."""
        manifest = ("\nOTHER SECTIONS (their atoms' agent_output; the rest of the page isn't shown): "
                    f"{json.dumps(self._manifest(w), ensure_ascii=False)}")
        lld = bool(self.blueprint and w.get("lld_sections"))
        deps, dep_edges = self._dep_sections(w) if lld or slim() else ("", [])
        self._record_given(w, (self._slice_edges(w) if lld else []) + self._hld_edges() + dep_edges
                           + (self._manifest_edges(w) if slim() else []) + self._board_edges(),
                           whole=not lld and not slim())
        board = self._board_context()
        if self.blueprint and w.get("lld_sections"):
            return ("\nYOUR SPEC (the LLD sections you implement: build exactly these ids, selectors and form fields with "
                    "their behaviour; if one can't be built as written, report it in spec_conflict, never deviate "
                    f"silently): {json.dumps(self._lld_slice_for(w), ensure_ascii=False)}" + self._hld_summary()
                    + deps + (manifest if slim() else "") + board)
        if slim():
            return deps + manifest + self._hld_summary() + board
        return f"\nTHE WHOLE SITE FILE NOW (v{len(self.sites)}, read only):\n{prev[:SITE_LIMIT]}" + self._hld_summary() + board
''', r'''        """What a builder sees of the rest of the site. Plain runs: the whole page (J2_SLIM=1: the sections it depends on
        and the manifest)."""
        manifest = ("\nOTHER SECTIONS (their atoms' agent_output; the rest of the page isn't shown): "
                    f"{json.dumps(self._manifest(w), ensure_ascii=False)}")
        deps, dep_edges = self._dep_sections(w) if slim() else ("", [])
        self._record_given(w, dep_edges + (self._manifest_edges(w) if slim() else []) + self._board_edges(), whole=not slim())
        board = self._board_context()
        if slim():
            return deps + manifest + board
        return f"\nTHE WHOLE SITE FILE NOW (v{len(self.sites)}, read only):\n{prev[:SITE_LIMIT]}" + board
'''),
    Over("P137", "j2.py", r'''        return [{"atom": x["id"], "why": self.MANIFEST_WHY}
                for o in self.workflows if o["id"] != w["id"] for x in o.get("atoms") or [] if x.get("agent_output")]

    def _doc_atoms(self, kind, heading):
        ids = (self.docs.get(kind) or {}).get("workflows") or []
        return [a["id"] for o in self._all_wfs() if o["id"] in ids and heading in wf_sections(o, doc_sections(kind))
                for a in o.get("atoms") or []]

    def _slice_edges(self, w):
        sl = self._lld_slice_for(w) or {}
        ids = ", ".join(w.get("lld_sections") or [])
        return [{"atom": a, "why": f"LLD slice {ids}: its {h.lower()} were in this builder's prompt"}
                for key, h in (("sections", sec_name("lld", "sections")),
                               ("elements", sec_name("lld", "elements")),
                               ("fields", sec_name("lld", "form_fields")))
                if sl.get(key) for a in self._doc_atoms("lld", h)]

    def _hld_edges(self):
        return [{"atom": a, "why": "the HLD component summary was in this builder's prompt"}
                for a in (self._doc_atoms("hld", sec_name("hld", "components")) if (self.chain.get("hld") or {}).get("components") else [])]

    def _chain_edges(self):
        """A document builder is given the charter, which carries the earlier documents' agent_output."""
        ch = (self.goal or {}).get("chain") or {}
        return [{"atom": a, "why": why} for kind, h, why in (("prd", sec_name("prd", "requirements"),
                                                              "the PRD's requirements were in this builder's prompt (charter)"),
                                                             ("hld", sec_name("hld", "components"),
                                                              "the HLD's components were in this builder's "
                                                              "prompt (charter)")) if ch.get(kind) for a in self._doc_atoms(kind, h)]

    def _lld_slice_for(self, w):
        return lld_slice(self.blueprint, w.get("lld_sections") or []) if self.blueprint else None

    def _manifest(self, w):''', r'''        return [{"atom": x["id"], "why": self.MANIFEST_WHY}
                for o in self.workflows if o["id"] != w["id"] for x in o.get("atoms") or [] if x.get("agent_output")]

    def _manifest(self, w):'''),
    Over("P137", "j2.py", r'''            if doc_up:
                # An answer that changes a document (item 1): only the owner of that section may, and a PRD change
                # is a change request for Identity, never applied here.
                why = self._board_doc_update(entry, target, update)
                if why:
                    entry["status"] = "refused"
                    j2_board.write(self.dir, self.board)
                    j2_board.log_event(self.dir, {"event": "refused", "id": entry["id"], "reason": why})
                    self.post("system", f"Board {entry['id']}: {answerer}'s change to the "
                                        f"{str(update.get('doc')).upper()} refused — {why}.")
                    return entry
            if updated:
                entry["artifact_update"] = update
                self._apply_board_update(target["id"], update, entry["id"])
            self.post(answerer, f"@{label} {entry['id']}: {answer}"
                      + (" (updated my section)" if updated else
                         f" (changed the {str(update.get('doc')).upper()})" if doc_up and entry["artifact_update"] else
                         " (sent to Identity)" if doc_up else ""))
        j2_board.write(self.dir, self.board)''', r'''            if doc_up:
                # An answer that changes a document: this run has none (a document is a file of the product, D472, never a stage)
                why = f"{str(update.get('doc') or '').lower() or 'that document'} is not a document of this run"
                entry["status"] = "refused"
                j2_board.write(self.dir, self.board)
                j2_board.log_event(self.dir, {"event": "refused", "id": entry["id"], "reason": why})
                self.post("system", f"Board {entry['id']}: {answerer}'s change to the "
                                    f"{str(update.get('doc')).upper()} refused — {why}.")
                return entry
            if updated:
                entry["artifact_update"] = update
                self._apply_board_update(target["id"], update, entry["id"])
            self.post(answerer, f"@{label} {entry['id']}: {answer}" + (" (updated my section)" if updated else ""))
        j2_board.write(self.dir, self.board)'''),
    Over("P137", "j2.py", r'''                               "human_output": a.get("human_output")} for a in target.get("atoms") or []]}
        # A document's section: its own text, read back from the run's record (the current stage's sections.json, or
        # the stage file of a document that is already filed).
        kind = self._doc_of_workflow(target["id"])
        body = atom_section_body(self.dir, self._all_wfs(), (target.get("atoms") or [{}])[0].get("id")) if kind else None
        return self.call(target["id"],
                         '{"answer": str (plain words; say "not mine" if this isn\'t your area), "artifact_update": '
                         + (f'null|{{"doc": "{kind}", "section": str (the heading you own), "text": str (the whole new '
                            'section in markdown, from the record only), "reason": str} (only if your own section of '
                            'the document needs correcting)}' if kind else
                            'null|{"body": str, "head": str} (only if your own section needs correcting)}'),
                         ask + f"YOUR RECORDED WORK: {json.dumps(recorded, ensure_ascii=False)}\n"
                         + (f"YOUR SECTION OF {kind.upper()} AS RECORDED:\n```markdown\n{body}\n```\n" if kind and body
                            else f"YOUR SECTION AS RECORDED ({target.get('section')}):\n```head\n{sec.get('head') or ''}"
                            f"\n```\n```section\n{sec.get('body') or ''}\n```\n" if sec and not kind else
                            "YOUR SECTION AS RECORDED: not recorded.\n") + rules,''', r'''                               "human_output": a.get("human_output")} for a in target.get("atoms") or []]}
        return self.call(target["id"],
                         '{"answer": str (plain words; say "not mine" if this isn\'t your area), "artifact_update": '
                         'null|{"body": str, "head": str} (only if your own section needs correcting)}',
                         ask + f"YOUR RECORDED WORK: {json.dumps(recorded, ensure_ascii=False)}\n"
                         + (f"YOUR SECTION AS RECORDED ({target.get('section')}):\n```head\n{sec.get('head') or ''}"
                            f"\n```\n```section\n{sec.get('body') or ''}\n```\n" if sec else
                            "YOUR SECTION AS RECORDED: not recorded.\n") + rules,'''),
    Over("P137", "j2.py", r'''
    # ---- a board answer that changes a document (board/1 part C): only the owner of that section may change it, a
    # PRD change is a change request for Identity, and the change is re-checked and propagated by recorded edges.
    def _doc_of_workflow(self, wid):
        """The document a workflow wrote (documents.json), or None for a website workflow."""
        return next((k for k, d in self.docs.items() if wid in (d.get("workflows") or [])), None)

    def _doc_of_atom(self, aid):
        """The document an atom wrote (documents.json), or None for a website atom."""
        return next((k for k, d in self.docs.items() if aid in (d.get("atoms") or [])), None)

    def _doc_version(self, kind):
        """A document's latest version number, from the version files the run wrote (site/hld-v3.md, or v3.md in a
        one-document run). 0 when the run recorded none."""
        site = os.path.join(self.dir, "site")
        ns = [int(m[1]) for f in (os.listdir(site) if os.path.isdir(site) else [])
              for p in (rf"{kind}-v(\d+)\.md", r"v(\d+)\.md") if (m := re.fullmatch(p, f))]
        return max(ns, default=0)

    def _board_doc_owner(self, aid, kind, section):
        """Whether the answering atom owns that section: the atom is one of that document's atoms and its workflow
        writes that heading (documents.json and workflows.json, never a guess)."""
        d, want = self.docs.get(kind) or {}, squash(strip_md(section))
        if not want or aid not in (d.get("atoms") or []):
            return False
        w = next((x for x in self._all_wfs() if any(a["id"] == aid for a in x.get("atoms") or [])), None)
        return bool(w) and w["id"] in (d.get("workflows") or []) and want in {squash(x) for x in w.get("sections") or []}

    def _board_doc_update(self, entry, target, update):
        """Item 1: the reason the change can't be applied, or None once it has been applied. A PRD change is never
        applied here: it becomes a change request for Identity (the existing relay path) and is recorded as such."""
        kind, section = str(update.get("doc") or "").lower(), str(update.get("section") or "")
        text, why = str(update.get("text") or ""), str(update.get("reason") or "").strip()
        aid = (target.get("atoms") or [{}])[0].get("id")
        if kind not in self.docs:
            return f"{kind or 'that document'} is not a document of this run"
        if section not in output_def(kind)["sections"]:
            return f"{section!r} is not a section of the {kind.upper()}"
        if not self._board_doc_owner(aid, kind, section):
            return f"{aid} doesn't own the {kind.upper()}'s {section} section"
        if not text.strip():
            return "the change has no new text"
        if kind == "prd":
            # The PRD is the Requester's own charter of requirements: Identity decides, the board never rewrites it.
            entry["artifact_update"] = None
            entry["sent_to_identity"] = {"doc": "prd", "section": section, "reason": why or "not recorded"}
            self.board_asks.append({"frm": target["id"],
                                    "question": f"{entry['id']}: the PRD's {section} section needs changing "
                                                f"({why or 'no reason recorded'}). The board doesn't change the PRD, so "
                                                "this is a change request for you."})
            self.post("system", f"Board {entry['id']}: a PRD change is never applied from the board. It goes to "
                                f"Identity as a change request ({section}).", warning=True)
            return None
        v0, v1 = self._revise_doc(kind, section, text, why or f"answered {entry['id']}", entry["id"])
        if v1 is None:
            return f"{kind}.md is not in the run folder"
        entry["artifact_update"] = {"doc": kind, "section": section, "from_version": v0, "to_version": v1}
        self._board_note(aid, entry["id"])
        now = sum(self._board_propagate(entry, aid, kind, v1))
        self.post("system", f"{kind.upper()} v{v0} -> v{v1} ({entry['id']}): the {section} section is replaced and "
                            f"the {kind.upper()}'s own checks ran again. {now} atom(s) that read it are re-checked "
                            "now, the rest as they are built.", checks=target["id"])
        return None

    def _revise_doc(self, kind, section, text, reason, qid):
        """Item 2: replace one section of a filed document, append its version note, export it again and refresh
        everything that reads it. Returns (from_version, to_version), or (None, None) when the file isn't there."""
        path = os.path.join(self.dir, f"{kind}.md")
        if not os.path.isfile(path):
            return None, None
        with open(path, encoding="utf-8") as f:
            old = f.read()
        v0 = self._doc_version(kind)
        v1 = v0 + 1
        body = re.sub(r"^\s*#{1,6}\s+[^\n]*\n?", "", str(text).strip("\n"), count=1)      # the heading line stays
        new = md_replace_section(old, section, body.strip("\n") + f"\n\nVersion {v1}: {qid}, {reason}.")
        if new == old:
            return None, None
        self._write_doc(kind, new, version=v1)
        self.doc_changes.append({"id": qid, "doc": kind, "section": section, "from": v0, "to": v1, "reason": reason})
        return v0, v1

    def _write_doc(self, kind, text, version=None):
        """Write a document the run has already filed: <kind>.md, its new version file, the export, and the records
        that read it (documents.json's agent_output, the chain, the charter's chain, the LLD blueprint)."""
        with open(os.path.join(self.dir, f"{kind}.md"), "w", encoding="utf-8") as f:
            f.write(text)
        if version:
            os.makedirs(os.path.join(self.dir, "site"), exist_ok=True)
            tag = f"{kind}-" if self.site_tag else ""      # P54 (D470): one prefix for the run, whatever number of stages is left
            with open(os.path.join(self.dir, "site", f"{tag}v{version}.md"), "w", encoding="utf-8") as f:
                f.write(text)
        if output_def(kind).get("export"):
            output_def(kind)["export"](text, self.dir)
        ao = doc_agent_output(kind, text)
        if kind in self.docs:
            self.docs[kind] = {**self.docs[kind], "agent_output": ao}
            self.save("documents.json", self.docs)
        if kind in self.chain:
            self.chain[kind] = ao
        ch = (self.goal or {}).get("chain")
        if isinstance(ch, dict) and kind in ch:      # the charter every later builder reads
            ch[kind] = ao
            ch[f"{kind}_ids"] = [x["id"] for x in (ao.get("requirements") or ao.get("components") or [])]
            self.save("goal.json", self.goal)
        if kind == "lld" and self.blueprint:
            self.blueprint = copy.deepcopy(ao)
        return ao

    def _board_note(self, aid, qid):
        """"Updated by Q-k" on the atom's own note (atoms.json reads it), once."""
        for w in self._all_wfs():
            for a in w.get("atoms") or []:
                if a["id"] == aid:
                    ho = a.get("human_output") or {}
                    if f"Updated by {qid}" not in str(ho.get("text") or ""):
                        a["human_output"] = {**ho, "text": f"{ho.get('text') or ''} Updated by {qid}.".strip()}
                    self.save("workflows.json", self.workflows)

    def _board_tally(self):
        """One line per document a board answer changed, posted when the run stops: the version bump and what the
        re-checks found. Its numbers are impact itself (passed + sent to Adaptation = len(impact)); a resumed run
        that built more posts the new numbers, and nothing is posted twice."""
        if not j2_board.enabled():
            return
        for e in self.board["entries"]:
            up = e.get("artifact_update") or {}
            if not up.get("doc"):
                continue
            impact = e.get("impact") or []
            ok = sum(1 for x in impact if x["result"] == "passed")
            line = (f"{str(up['doc']).upper()} v{up['from_version']} -> v{up['to_version']} ({e['id']}). "
                    f"Re-checked: {ok} passed, {len(impact) - ok} sent to Adaptation.")
            if not any(m["who"] == "system" and m["text"] == line for m in self.chat):
                self.post("system", line)

    def _board_changed_atom(self, e):
        """The atom whose own section a board answer changed: the atom the question named, or that workflow's."""
        to = str(e.get("to") or "")
        if "." in to:
            return to
        w = next((x for x in self._all_wfs() if x["id"] == to), None)
        return next((a["id"] for a in (w or {}).get("atoms") or [] if a.get("agent_output")), None)

    def _board_views(self):
        """The atom/1 views of this run with content edges only (j2_schema.CONTENT_EDGES): the PRD's requirements,
        the HLD's components or summary, an LLD slice and a declared dependency say what a section was built from.
        A manifest listing and a board answer say what a prompt held, so a change never travels along them."""
        views = {v["id"]: v for v in j2_schema.run_views(self._all_wfs(), self.given)[0]}
        for v in views.values():
            for key in ("depends_on", "used_by"):
                v[key] = [e for e in v[key] if j2_schema.content_edge(e.get("why"))]
        return views

    def _board_propagate(self, entry, aid, kind, version):
        """Items 3 and 4: re-run the changed document's conditions and the owner atom's checks, then follow the
        recorded used_by edges from the changed atom (nothing else, and never a manifest edge: a sibling section of
        the same document is not impacted without an edge of its own) and re-check every atom that is already
        closed. A failing atom goes to Adaptation on the existing atom_failed path. Returns
        (passed, sent to Adaptation), which is what impact holds."""
        qid = entry["id"]
        self._doc_conditions(kind, qid, version)
        views = self._board_views()
        seen, queue, impact = set(), [aid], []
        while queue:                       # transitively, by recorded edges only
            cur = queue.pop(0)
            if cur in seen:
                continue
            seen.add(cur)
            queue += [e["atom"] for e in (views.get(cur) or {}).get("used_by") or []]
        results, sent = [], []
        for x in [aid] + [i for i in seen if i != aid]:
            a, w = self._atom_of(x)
            if not a or a.get("status") != "passed":      # not built yet: its own build checks it (_board_forward)
                continue
            a["board_stale"] = qid
            page, doc = self._recheck_page(x)
            failed = self._run_checks(w, (a.get("attempts") or 1), page, atoms=[a], doc=doc, trigger=qid)
            ok = not failed
            if ok:
                a.pop("board_stale", None)
                a["board_rechecked"] = qid
            else:
                sent.append((w, a))
            if x != aid:      # impact is what the change reached; the owner's own re-check is item 3
                impact.append({"atom": x, "result": "passed" if ok else "failed"})
            results += (a.get("results") or [])
        entry["impact"] = impact
        self.audits_recheck(qid, kind, version, results)
        self.save("workflows.json", self.workflows)
        j2_board.write(self.dir, self.board)
        for w, a in sent:
            # The existing path, after this turn (_run): Adaptation reads the receipts and prices a revise as a fix.
            self._event(w["id"], "board_recheck_failed", f"{a['id']} failed its checks after {qid}")
            self.board_failed.append({"wid": w["id"], "atoms": [a["id"]], "attempt": a.get("attempts") or 1,
                                      "owner_note": f"its checks failed after the board change {qid}"})
        # The counts are impact itself: passed + sent to Adaptation = len(impact). The owner's own re-check is
        # reported by its checks and the conditions line above, not counted here.
        return sum(1 for x in impact if x["result"] == "passed"), sum(1 for x in impact if x["result"] != "passed")

    def _atom_of(self, aid):
        """(atom, workflow) for an atom id of this run, else (None, None)."""
        for w in self._all_wfs():
            for a in w.get("atoms") or []:
                if a["id"] == aid:
                    return a, w
        return None, None

    def _recheck_page(self, aid):
        """(page, doc) an atom's own checks run against: the document its stage wrote, or what is built now."""
        kind = self._doc_of_atom(aid)
        if kind:
            path = os.path.join(self.dir, f"{kind}.md")
            if os.path.isfile(path):
                with open(path, encoding="utf-8") as f:
                    return f.read(), True
        return (self.sites[-1] if self.sites else ""), self.doc

    def _doc_conditions(self, kind, qid, version):
        """Item 3: the changed document's own necessary conditions (P1-P8 / H1-H6 / L1-L6), re-run by code on the new
        text with that stage's charter. Saved as conditions-<kind>.json; the live run's conditions.json is the
        current stage's and is left alone."""
        path = os.path.join(self.dir, f"{kind}.md")
        if not os.path.isfile(path):
            return []
        with open(path, encoding="utf-8") as f:
            text = f.read()
        goal = next((s["goal"] for s in reversed(self.stage_archive) if s.get("stage") == kind), self.goal)
        conds = check_conditions(load_conditions(output_def(kind)["conditions"], output_def(kind).get("practice", "")), text, goal,
                                 self._fact_source(goal), output_def(kind)["sections"])
        self.save(f"conditions-{kind}.json", conds)
        self.post("system", f"{kind.upper()} v{version} conditions after {qid} (checked by code): " + "; ".join(
            f"{c['id']} " + ("met" if c["met"] else f"{'WARNING' if c.get('severity') == 'warn' else 'NOT MET'} "
                                                f"({c['evidence']})") for c in conds), mechanical=True)
        return conds

    def _save_audits(self):
        """audits.json: the audits, then the board's re-check entries (board/1 part C). Readers of the file skip
        "kind": "recheck"; with the board off the file is the audits alone, as before."""
        self.save("audits.json", self.audits + self.rechecks)

    def audits_recheck(self, qid, kind, version, results):
        """Item 3: the recheck's own entry in audits.json. Kept apart from the audits themselves (self.audits), so
        nothing that reads the latest audit sees it; readers of the file skip "kind": "recheck"."""
        self.rechecks.append({"kind": "recheck", "trigger": qid, "doc": kind, "version": version,
                              "t": time.strftime("%Y-%m-%dT%H:%M:%S"),
                              "results": [{k: r.get(k) for k in ("atom", "check", "pass", "evidence")} for r in results]})
        self._save_audits()

    def _board_forward(self, w):
        """Item 4 for an atom built after the change: when its recorded edges reach an atom a board answer changed,
        its own checks have just run against the changed document, so it is marked re-checked and listed in the
        entry's impact, the same list as the atoms that were re-checked at once. Content edges only."""
        if not (j2_board.enabled() and self.doc_changes):
            return
        views = self._board_views()

        def reaches(aid, want, seen=None):
            seen = seen if seen is not None else set()
            if aid in seen:
                return False
            seen.add(aid)
            deps = [e["atom"] for e in (views.get(aid) or {}).get("depends_on") or []]
            return want in deps or any(reaches(d, want, seen) for d in deps)
        for a in w.get("atoms") or []:
            if a.get("status") != "passed":
                continue
            for e in self.board["entries"]:
                qid, up, changed = e["id"], e.get("artifact_update") or {}, self._board_changed_atom(e)
                if not up.get("doc") or not changed or a.get("board_rechecked") == qid \
                        or any(x["atom"] == a["id"] for x in e.get("impact") or []):
                    continue
                if reaches(a["id"], changed):
                    a["board_rechecked"] = qid
                    e["impact"] = (e.get("impact") or []) + [{"atom": a["id"], "result": "passed"}]
                    self._receipt(a, {"text": f"built after {qid} and its checks passed", "type": "recheck",
                                      "target": changed}, a.get("attempts") or 1,
                                  {"actual": True, "pass": True,
                                   "evidence": f"{a['id']} depends on {changed}, which {qid} changed"}, trigger=qid)
                    j2_board.write(self.dir, self.board)
                    self.save("workflows.json", self.workflows)
''', r'''
    def _save_audits(self):
        """audits.json: the audits."""
        self.save("audits.json", self.audits)
'''),
    Over("P137", "j2.py", r'''
    # The document question each role word scripts (mock mode): the builder of this section asks the atom of the
    # earlier document its own prompt was built from (_chain_edges), about the subject that section must settle.
    DOC_ASKS = {"lld": (("elements",), "hld", ("components",), "how the booking is sent",
                        "How is the booking sent: mailto or a server endpoint?"),
                "hld": (("components",), "prd", ("requirements",), "which requirement the booking form covers",
                        "Which requirement covers the booking form?")}

    def _mock_board_extra(self, w, attempt):
        """Mock mode only, for a builder. Ask (item 2, via J2_FORCE_QUESTION): a question only on the matched
        workflow's first attempt, at most once per run. Reuse (item 4): the answered entries that share a topic with
        this workflow, so later builders reuse them without a real model."""
        ask = self.DOC_ASKS.get(self.output) if self.doc else None
        if ask and attempt == 1 and not self.question_forced and self.output in self.force_qs \
                and sec_name(self.output, *ask[0]) in wf_sections(w, self.out["sections"]):
            to = next(reversed(self._doc_atoms(ask[1], sec_name(ask[1], *ask[2]))), None)
            if to:
                self.question_forced = True
                self.post("system", f"TEST SWITCH J2_FORCE_QUESTION={self.force_question} (humans only, agents don't "
                                    f"see this): {w['id']} asks {to} about {ask[3]}.", warning=True, test=True)
                return {"question": {"to": to, "about": ask[3], "text": ask[4]}}
        words = [x for x in self.force_qs if x not in FUNCTIONS]''', r'''
    def _mock_board_extra(self, w, attempt):
        """Mock mode only, for a builder. Ask (item 2, via J2_FORCE_QUESTION): a question only on the matched
        workflow's first attempt, at most once per run. Reuse (item 4): the answered entries that share a topic with
        this workflow, so later builders reuse them without a real model."""
        words = [x for x in self.force_qs if x not in FUNCTIONS]'''),
    Over("P137", "j2.py", r'''        w = next((x for x in self._all_wfs() if x["id"] == wid), None)
        if self._doc_of_workflow(wid):
            return self._mock_board_answer_doc(wid, w, entry)
        sid = (w or {}).get("section")''', r'''        w = next((x for x in self._all_wfs() if x["id"] == wid), None)
        sid = (w or {}).get("section")'''),
    Over("P137", "j2.py", r'''
    def _mock_board_answer_doc(self, wid, w, entry):
        """Mock mode's Answer from a document section (board/1 part C): read out of the section the run recorded. A
        question about how something is sent is answered from the address the brief gives, with the correction to its
        own section; a question about which requirement covers something names the requirement. The words are the
        brief's and the document's; nothing is invented, and "not recorded" when the run holds neither."""
        kind = self._doc_of_workflow(wid)
        section = next((s for s in output_def(kind)["sections"] if squash(w.get("name") or "").endswith(squash(s))), None)
        aid = ((w or {}).get("atoms") or [{}])[0].get("id")
        body = (atom_section_body(self.dir, self._all_wfs(), aid) or "") if aid else ""
        body = re.sub(r"^\s*#{1,6}\s+[^\n]*\n?", "", body.strip("\n"), count=1).strip("\n")
        asked = " ".join([str((entry or {}).get("about") or ""), str((entry or {}).get("question") or "")]).lower()
        said = " ".join([self.request] + [m["text"] for m in self.chat if m["who"] == "user"])
        if not section or not body.strip():
            return {"answer": "not recorded", "artifact_update": None}
        if re.search(r"\bsent\b|\bsend\b|mailto|endpoint|server", asked):
            mail = next(iter(sorted(x.rstrip(".") for x in set(EMAIL.findall(said)))), None)
            if not mail:
                return {"answer": "not recorded", "artifact_update": None}
            add = f"The booking is sent by mailto to {mail}; there is no server endpoint."
            lines = body.splitlines()
            # into the responsibility of the component that holds the form (before its "Covers R..", so the ids and
            # the chain checks still read as they did)
            i = next((k for k, ln in enumerate(lines) if re.search(r"\bform\b|\bbook", ln, re.I)), len(lines) - 1)
            m = re.search(r"\s*\bCovers\b", lines[i])
            lines[i] = lines[i][:m.start()] + " " + add + lines[i][m.start():] if m else lines[i].rstrip() + " " + add
            return {"answer": f"mailto to {mail}, no server.",
                    "artifact_update": {"doc": kind, "section": section, "text": "\n".join(lines),
                                        "reason": f"the form sends the booking by mailto to {mail}, with no server"}
                    if add not in body else None}
        if re.search(r"requirement|covers", asked):
            m = next((ln for ln in body.splitlines() if re.search(r"\bform\b|\bbook", ln, re.I)), None)
            rid = re.search(r"\bR(\d+)\b", m) if m else None
            if not rid:
                return {"answer": "not recorded", "artifact_update": None}
            mail = next(iter(sorted(x.rstrip(".") for x in set(EMAIL.findall(said)))), None)
            lines = body.splitlines()                 # the same requirement, saying where the booking goes
            lines[lines.index(m)] = m.rstrip() + (f" The booking goes to {mail}." if mail else "")
            return {"answer": f"R{rid[1]} covers it: {squash(strip_md(m))[:110]}",
                    "artifact_update": {"doc": kind, "section": section, "text": "\n".join(lines),
                                        "reason": f"R{rid[1]} should say where the booking goes"} if mail else None}
        return {"answer": f"That is in the {kind.upper()}'s {section} section, as recorded.", "artifact_update": None}

    def _mock_board_answer_fn(self, fn, entry):''', r'''
    def _mock_board_answer_fn(self, fn, entry):'''),
    Over("P137", "j2.py", r'''        return {"answer": "not recorded"}

    def _spec_conflict(self, w, meta):
        """A builder says its LLD slice can't be built as written (spec_conflict). The first time for a section, that
        LLD section is revised once, with a version note and the reason (_revise_lld); the second time it is
        escalated. None when there is no usable conflict."""
        c = meta.get("spec_conflict")
        sec = str(c.get("section")) if isinstance(c, dict) else ""
        if sec not in {x["id"] for x in (self.blueprint or {}).get("sections") or []}:
            return None
        self.lld_conflicts[sec] = self.lld_conflicts.get(sec, 0) + 1
        self._event(w["id"], "spec_conflict", f"{sec}: {c.get('reason')}")
        if self.lld_conflicts[sec] > 1:
            return "escalate"
        self._revise_lld(w, sec, c)
        return "revised"

    def _revise_lld(self, w, sec, c):
        """Revise one LLD section once: apply the builder's selector changes to the spec and to lld.md, add a version
        note, and record the reason in the LLD's agent_output (document and owner atom)."""
        use = {str(k): str(v) for k, v in (c.get("use") or {}).items() if str(k).startswith(("#", ".")) and str(v)[:1] in "#."}
        spec, v = self.blueprint, 2
        fld = {str(k): x for k, x in (c.get("fields") or {}).items()} if isinstance(c.get("fields"), dict) else {}
        fix = lambda t: reduce(lambda a, kv: str(a).replace(kv[0], kv[1]), use.items(), t) if t else t
        for x in spec["sections"]:
            if x["id"] == sec:
                x["version"] = v
                x["anchor"] = (fix("#" + str(x["anchor"])) or "#")[1:]
        for x in spec["elements"]:
            if x["section"] == sec:
                x["selector"], x["behaviour"] = fix(x["selector"]), fix(x["behaviour"])
        for x in spec["fields"]:
            if x["section"] == sec and x.get("form"):
                x["form"] = (fix("#" + x["form"]))[1:]
        spec["fields"] = [f for f in spec["fields"] if not (f["section"] == sec and f["id"] in fld and fld[f["id"]] is None)]
        for f in spec["fields"]:      # a field the builder retyped (a string) is retyped in the spec
            if f["section"] == sec and isinstance(fld.get(f["id"]), str) and fld[f["id"]]:
                f["type"] = fld[f["id"]]
        note = {"section": sec, "version": v, "reason": str(c.get("reason") or "").strip(), "changes": use, "by": w["id"],
                **({"fields": fld} if fld else {})}
        self.lld_revisions.append(note)
        lld = self.docs.get("lld") or {}
        path = os.path.join(self.dir, "lld.md")
        if os.path.exists(path):
            text = fix(open(path, encoding="utf-8").read())
            for fid, new in fld.items():      # a removed field's line goes; a retyped field's line says its new type
                text = re.sub(rf"(?m)^\s*[-*+]\s*\*\*{re.escape(fid)}\*\*.*\n?", "" if new is None else
                              lambda m: re.sub(r"type [\w-]+", f"type {new}", m.group(0)), text)
            text = re.sub(rf"(?m)^(\s*[-*+]\s*\*\*{sec}\*\*.*?)$", lambda m: m.group(1) + f" Version {v}: {note['reason']}.", text, count=1)
            open(path, "w", encoding="utf-8").write(text)
            output_def("lld")["export"](text, self.dir)
        if lld:
            lld["agent_output"] = {**lld["agent_output"], **{k: spec[k] for k in ("sections", "elements", "fields")},
                                   "revisions": self.lld_revisions}
        for o in self.past_workflows:        # the LLD atom that wrote the sections carries the reason in its agent_output
            if sec_name("lld", "sections") in wf_sections(o, doc_sections("lld")):
                for a in o.get("atoms") or []:
                    if a.get("agent_output"):
                        a["agent_output"] = {**a["agent_output"], "revisions": self.lld_revisions}
        self.save("documents.json", self.docs)
        self.post("system", f"{w['id']} says LLD section {sec} can't be built as written ({note['reason']}). The section is "
                            f"revised once, to version {v}; the checks now use the revised section.", warning=True)

    def _lld_owner_note(self, c):
        o = next((x for x in reversed(self.past_workflows) if sec_name("lld", "sections")
                  in wf_sections(x, doc_sections("lld"))), None)
        a = ((o or {}).get("atoms") or [{}])[0].get("id")
        return (f"Owner atom: {a or 'the LLD'} (the LLD section {c.get('section')} was already revised once; "
                f"reason: {c.get('reason')}).")
''', r'''        return {"answer": "not recorded"}
'''),
    Over("P137", "j2.py", r'''        deps, dep_edges = self._dep_sections(w) if slim() else ("", [])
        self._record_given(w, self._chain_edges() + dep_edges + (self._manifest_edges(w) if slim() else [])
                           + self._board_edges(), whole=not slim())''', r'''        deps, dep_edges = self._dep_sections(w) if slim() else ("", [])
        self._record_given(w, dep_edges + (self._manifest_edges(w) if slim() else [])
                           + self._board_edges(), whole=not slim())'''),
    Over("P137", "j2.py", r'''                   f"\nTHE WHOLE DOCUMENT NOW (v{len(self.sites)}, read only):\n{prev[:SITE_LIMIT]}")
                + self._content_draft_text(w)
                + self._board_context())

    # ---- J2_ARTIFACT_LIBRARY=1 (artifact-reuse/1): the content door, j2_artifact_lib
    def _route_content(self, w, kind, section):
        """Once per document workflow, after the router and before any model call: the section the source run of this
        run's run template wrote for the same template workflow, and the door (reuse, adapt, build, unknown). Recorded
        in reuse.json and as one system line. A source that cannot be read is "unknown", never "nothing"."""
        wid = w["id"]
        if wid in self.content_routes:
            return self.content_routes[wid]
        _, rec, need = self.tpl_routes.get(wid) or (None, {}, {})
        rec, need = rec or {}, need or {}
        key, tid = rec.get("template_workflow"), (self.run_tpl or {}).get("id")
        src, err = None, None
        if key and tid:
            try:
                src = j2_artifact_lib.source_section(tid, key, kind, section)
            except j2_artifact_lib.SourceUnreadable as e:
                err = str(e)
            except Exception as e:      # the door never blocks a run
                err = f"{type(e).__name__}: {e}"
        # a workflow that revises a section or fixes findings is never served an old section (rule rework); a section
        # is served only when the documents written before it are what the source run had (rule inputs-changed)
        rework = " and ".join(x for x in (f"it revises {w['revises']}" if w.get("revises") else "",
                                          "it fixes " + ", ".join(str(f) for f in w["fixes"]) if w.get("fixes") else "") if x)
        # a source run that did not end workable is never served or drafted from (rule source-not-workable)
        d = j2_artifact_lib.door(need, rec, src, err, has_key=bool(key and tid), goal=self.goal or {}, rework=rework or None,
                                 inputs=self._content_inputs(kind),
                                 workable=ended_workable(saved_dir(src["run"])) if src else None)
        d = {"run": os.path.basename(self.dir), "t": time.strftime("%Y-%m-%dT%H:%M:%S"), "workflow": wid,
             "atom": (w.get("atoms") or [{}])[0].get("id") or "", "artifact": kind, "section": section,
             "run_template": tid, "key": key, "held": False, **d}
        self.content_routes[wid], self.content_sources[wid] = d, src
        self.content_decisions.append(d)
        now = (self.art_data.get(kind) or {}).get(section)
        if d.get("rule") == "rework":      # the section the findings were raised on: this run's own, or no draft at all
            if now is not None:            # (never the source run's section: a fix is not written from another run's text)
                self.content_draft[wid] = json.dumps(now, ensure_ascii=False, indent=1)
        elif d["door"] == "adapt" and src:
            try:
                self.content_draft[wid] = j2_artifact_lib.draft_text(src)
            except Exception as e:      # no draft is better than a draft with the source business's values in it
                self._event("system", "content_draft", f"{wid}: no draft: {type(e).__name__}: {e}")
        self._save_reuse()
        self.post("system", j2_artifact_lib.chat_line(d), content_door={k: d.get(k) for k in ("workflow", "door", "rule", "section")})
        return d

    def _save_reuse(self):
        self.save("reuse.json", j2_artifact_lib.record(self.content_decisions))

    def _content_inputs(self, kind):
        """{kind: {ids, sha}} of the documents this run wrote before this one (the PRD for the HLD; the PRD and the HLD
        for the LLD), as the run holds their data now: what a served section of this document must agree with."""
        order = [k for k in (self.docset or self.stages or []) if not is_page(k)]
        before = order[:order.index(kind)] if kind in order else []
        return {k: j2_artifact_lib.doc_state(self.art_data.get(k)) for k in before if self.art_data.get(k)}

    def _content_findings(self, w):
        """The Audit findings a workflow fixes, each as Audit last wrote it (what builder_state gives a real run)."""
        fixes, found = {str(f) for f in w.get("fixes") or []}, {}
        for a in reversed(self.audits):
            for r in a["results"]:
                if r.get("id") in fixes and r["id"] not in found:
                    found[r["id"]] = {k: r.get(k) for k in ("id", "criterion", "verdict", "severity", "note")}
        return list(found.values())

    def _serve_content(self, w, served, state, kind, section, model, sid, first, attempt):
        """Attempt 1 served from the source section instead of a model call, through the same validate, data and render
        path a reply takes (_read_artifact), so the schema, rules and render receipts follow as for a built section.
        (got, raw, guide, meta, stop); got is None when the data does not follow this run's template, and then the door
        is adapt and the builder is called with the slotted data as a draft."""
        fn = w["id"]
        src = self.content_sources.get(fn) or {}
        meta = {"say": f"@Coordination {fn} served: {w['name']}. Section {sid} restored from run {src.get('run')} "
                       f"{src.get('workflow')}; code runs the checks.",
                "human_output": f"I reused the {w['name']} section of an earlier finished run, unchanged; code checked it "
                                "against this charter.",
                "atom_human_output": "This part was taken from an earlier finished run and checked again here.",
                "item_status": self._served_status(w, src),      # P30 (D433): the earlier run's builder set it (review R1-6)
                "next": "Coordination"}
        raw = json.dumps({**meta, "section": src.get("data")}, ensure_ascii=False)
        state.update(prev_section=self.sections.get(sid), prev_data=(self.art_data.get(kind) or {}).get(section),
                     sites_before=len(self.sites))
        try:
            parts, guide = self._read_artifact(w, raw, kind, section, model, sid, first, attempt)
        except ValueError as e:
            self._serve_fallback(w, served, state, f"does not follow this run's template ({str(e)[:160]})")
            return None, "", None, {}, None
        st = self.art_state.get((w.get("atoms") or [{}])[0].get("id")) or {}
        st["subtype"] = "served"
        state["live"] = True
        w["last_check"] = "served section"
        return parts, raw, guide, meta, None

    def _serve_fallback(self, w, served, state, why):
        """A served section that failed: the door becomes adapt, and the builder starts from the slotted data as a draft."""
        wid = w["id"]
        state["live"] = False
        served["door"], served["reason"] = "adapt", f"served, then {why}; the builder starts from it as a draft"
        src = self.content_sources.get(wid)
        if src:
            try:
                self.content_draft[wid] = j2_artifact_lib.draft_text(src)
            except Exception:
                self.content_draft.pop(wid, None)
        self._save_reuse()
        self.post("system", f"{wid}: the served section {why}. The builder starts from it as a draft.")

    def _serve_rollback(self, w, served, state, sid, kind, section, failed):
        """The served section failed a check: the document goes back to what it was before it, so no value of the source
        business reaches the next prompt; the builder gets the slotted data as a draft, and the evidence as today."""
        if state.get("prev_section") is None:
            self.sections.pop(sid, None)
        else:
            self.sections[sid] = state["prev_section"]
        del self.sites[state.get("sites_before", len(self.sites)):]
        data = self.art_data.get(kind) or {}
        if state.get("prev_data") is None:
            data.pop(section, None)
        else:
            data[section] = state["prev_data"]
        self.save("sections.json", self.sections)
        names = sorted({str(r.get("check") or r.get("type")) for r in failed})
        self._serve_fallback(w, served, state, "failed " + ", ".join(names)[:200])

    def _serve_done(self, w, served):
        """The served section passed every check: it counts, and the workflow's charge goes back to the budget (founder,
        13 Nov: refund), the way held work is released."""
        served["held"] = True
        if w.get("charged"):
            w["charged"] = False
            self._recalc_spent()
            served["refunded"] = w["cost"]
        w["served_from"] = served.get("source")
        self.save("workflows.json", self.workflows)
        self._save_reuse()
        self.post("system", f"{w['id']}: the served section passed every check: 0 model calls, {w['cost']} credits refunded "
                            f"(budget used {self.spent}).")

    def _content_draft_text(self, w):
        """The draft a builder starts from (door adapt): the source section with the source business's values slotted."""
        text = self.content_draft.get(w["id"])
        if (self.content_routes.get(w["id"]) or {}).get("rule") == "rework":      # a fix was asked for: never the old text again
            return ("\nA FIX WAS ASKED FOR. Write this section again so that every finding below is fixed; a section "
                    "returned unchanged is not a fix. WHY: " + str(w.get("purpose") or w.get("name") or "")
                    + "\nFINDINGS TO FIX: " + json.dumps(self._content_findings(w), ensure_ascii=False)
                    + ("\nTHE SECTION AS IT IS NOW (keep what the findings do not touch, change what they name, and use "
                       "no fact that is not in FACTS YOU MAY USE):\n```json\n" + text + "\n```" if text else ""))
        if not text:
            return ""
        return ("\nDRAFT (the same section from an earlier finished run, its business's values replaced by <slots>; keep "
                "what fits these facts, replace the rest, and use no fact that is not in FACTS YOU MAY USE):\n```json\n"
                + text + "\n```")
''', r'''                   f"\nTHE WHOLE DOCUMENT NOW (v{len(self.sites)}, read only):\n{prev[:SITE_LIMIT]}")
                + self._board_context())
'''),
    Over("P137", "j2.py", r'''        atom = (w.get("atoms") or [{}])[0]
        extra = []
        if is_page(kind):      # the LLD slice this section builds (input document data): its elements and fields
            spec = next((c.get("spec") for c in atom.get("verification") or []
                         if isinstance(c, dict) and c.get("type") == "lld-slice" and isinstance(c.get("spec"), dict)),
                        None) or {}
            sels = [str(e.get("selector")) for e in spec.get("elements") or [] if e.get("selector")]
            names = [str(f.get("name")) for f in spec.get("fields") or [] if f.get("name")]
            if sels:
                extra.append((j2_template_lib.FieldSpec(
                    name="elements", type="list[string]", required=False, enum=list(dict.fromkeys(sels)),
                    description="the interactive elements of the LLD this section builds, by selector"), []))
            if names:
                extra.append((j2_template_lib.FieldSpec(
                    name="form_fields", type="list[string]", required=False, enum=list(dict.fromkeys(names)),
                    description="the form fields of the LLD this section builds, by name"), []))
        need = j2_template_lib.make_need(kind, section, g.get("business_type"), facts, site, extra, workflow=w["id"],
                                         atom=atom.get("id") or "")
        need["label"] = re.sub(r"^(?:Write|Build)\s+", "", str(w.get("name") or section))
        need["asks"] = {"goal": atom.get("goal"), "expected_output": [x.get("text") for x in atom.get("expected_output")
                                                                      or [] if isinstance(x, dict)],
                        "context": atom.get("context"), "constraints": atom.get("constraints")}
        need["inputs"] = {d: sorted(self._artifact_docs(kind).get(d, {}).keys()) for d in ("prd", "hld", "lld")
                          if d != kind and self._artifact_docs(kind).get(d)}
        return need''', r'''        atom = (w.get("atoms") or [{}])[0]
        need = j2_template_lib.make_need(kind, section, g.get("business_type"), facts, site, [], workflow=w["id"],
                                         atom=atom.get("id") or "")
        need["label"] = re.sub(r"^(?:Write|Build)\s+", "", str(w.get("name") or section))
        need["asks"] = {"goal": atom.get("goal"), "expected_output": [x.get("text") for x in atom.get("expected_output")
                                                                      or [] if isinstance(x, dict)],
                        "context": atom.get("context"), "constraints": atom.get("constraints")}
        need["inputs"] = {}      # no earlier document: a document is a file of the product (D472, D591)
        return need'''),
    Over("P137", "j2.py", r'''        """What the rules may check a reference against: this document's data as the run has recorded it so far, and
        the earlier documents (the chain). Recorded data only: a document the run has nothing for is left out, and
        the rule reports it as not recorded."""''', r'''        """What the rules may check a reference against: this document's data as the run has recorded it so far, and
        any other document's data it recorded. Recorded data only: a document the run has nothing for is left out, and
        the rule reports it as not recorded."""'''),
    Over("P137", "j2.py", r'''                mine = out["this"]
            if not mine:      # no structured data for it: the chain record the stages always kept
                mine = (self.chain or {}).get(other) or {}
            if other == "lld" and not mine and self.blueprint:
                mine = self.blueprint
            if mine:''', r'''                mine = out["this"]
            if mine:'''),
    Over("P137", "j2.py", r'''    def _mock_artifact(self, w, kind, section, model, sid, first, board_extra):
        """Mock only: the structured reply a scripted builder sends, built from the charter and the chain only - the
        same facts the scripted markdown carries, as data. No fact is invented here."""
        g = self.goal or {}
        name = g.get("product_name") or g.get("site_name") or "The product"
        chain = self.chain or {}
        reqs = ((chain.get("prd") or {}).get("requirements") or [])
        reqs = reqs or [{"id": f"R{i}", "text": f} for i, f in enumerate(g.get("features") or [], 1)]
        comps = ((chain.get("hld") or {}).get("components") or [])
        groups = [x for x in g.get("user_groups") or [] if isinstance(x, dict)]
        succ = g.get("success_measures") or []
        feat = lambda r: (str(r.get("text") or "").split(" can ")[-1] if " can " in str(r.get("text") or "")
                          else str(r.get("text") or "")).strip(" .").lower()
        who = (groups[0]["name"] if groups and groups[0].get("actions") else "Users")
        sec = {}
        if kind == "prd":
            sec = {"Problem": lambda: {"statement": f"{g.get('problem') or 'The problem in the brief'}. {name} exists "
                                       "to solve this."},
                   "Users": lambda: {"users": [{"group": x.get("name") or "Users", "needs": f"what {name} gives them",
                                                "actions": list(x.get("actions") or [])} for x in groups]
                                     or [{"group": g.get("users") or "Users", "needs": f"what {name} gives them",
                                          "actions": [feat(r) for r in reqs][:2]}]},
                   "Goals": lambda: {"goals": [{"id": f"G{i}", "statement": str(x)} for i, x in enumerate(succ, 1)]
                                     or [{"id": "G1", "statement": f"{name} solves the problem"}]},
                   "Requirements": lambda: {"requirements": [
                       {"id": f"R{i}", "statement": (f"{feat(r)} ({who})" if str(r.get('text') or '')[:1].isupper()
                                                     else f"{who[:1].upper() + who[1:]} can {feat(r)}"),
                        "priority": "must", "goals": ["G1"] if succ else []}
                       for i, r in enumerate(reqs, 1)]},
                   "Success metrics": lambda: {"success_metrics": [
                       {"goal": f"G{i}", "metric": str(x), "target": "as the brief states",
                        "window": "measurement window not set"} for i, x in enumerate(succ, 1)]},
                   "Out of scope": lambda: {"out_of_scope": [f"Anything outside this constraint: {c}"
                                                             for c in g.get("constraints") or []]
                                            or [f"Features beyond the listed requirements of {name}"]},
                   }[section]()
        elif kind == "hld":
            prob = g.get("problem") or "the problem in the brief"
            sec = {"Purpose and scope": lambda: {"purpose": f"{name} solves this: {prob}. This design covers every "
                                                            "requirement in the PRD and nothing else."},
                   "Pages": lambda: {"pages": [{"id": "P1", "name": "index.html", "purpose": f"the one page of {name}",
                                                "implements": [r.get("id") for r in reqs if r.get("id")]}]},
                   "Components": lambda: {"components": [
                       {"id": f"C{i}", "name": feat(r) or f"part {i}", "responsibility": f"builds and shows {feat(r)}",
                        "covers": [r["id"]] if r.get("id") else [], "page": "P1"} for i, r in enumerate(reqs, 1)]},
                   "Data flow": lambda: {"data_flows": [{"from": "the visitor's form", "to": "the site owner by email",
                                                         "data": "what visitors type", "trigger": "submitting the form"}]},
                   "Hosting and deployment": lambda: {"hosting": {"kind": "a single static file on any static host",
                                                                  "notes": "replaced on every release"}},
                   "Risks": lambda: {"risks": [{"risk": "a form may send nothing if the address is wrong",
                                                "mitigation": "the owner checks the first message"},
                                               {"risk": "a section may not fit a small phone screen",
                                                "mitigation": "every section is checked at phone width"}]},
                   }[section]()
        elif kind == "lld":
            cs = comps or [{"id": "C1"}]
            sec = {"Pages and sections": lambda: {"sections": [
                       {"id": f"S{i}", "anchor": f"#sec-{i}", "page": "P1", "implements": [c["id"]]}
                       for i, c in enumerate(cs, 1)]},
                   "Interactive elements": lambda: {"elements": [
                       {"id": f"E{i}", "section": f"S{i}", "selector": f"#act-{i}", "trigger": "click",
                        "behaviour": "shows the result in the same section"} for i in range(1, len(cs) + 1)]},
                   "Form fields": lambda: {"form_fields": [
                       {"id": f"F{(i + 1) // 2}", "section": f"S{i}", "form": f"#form-{i}", "name": f"name-{i}",
                        "type": "text", "required": True, "validation": "not empty"}
                       for i in range(1, len(cs) + 1, 2)]},
                   "File structure": lambda: {"files": [{"path": "index.html",
                                                         "purpose": f"the single page of {name}"}]},
                   "Responsive and accessibility rules": lambda: {
                       "responsive_rules": ["Every button and field is big enough to tap on a phone."],
                       "accessibility_rules": ["Every field has a visible label."]},
                   }[section]()
        elif self.doc:      # a document type made of data only: the scripted text of its section, as the template's fields
            md = self.out["mock_section"](w, self.goal)
            m = re.search(rf"^## {re.escape(section)}\n+(.*?)(?=^## |\Z)", md, re.S | re.M)
            text = (m.group(1) if m else re.sub(r"^## .*\n", "", md, flags=re.M)).strip()
            sec = {(f.alias or n): (text if f.annotation is str else [text]) for n, f in model.model_fields.items()
                   if f.is_required() and f.annotation in (str, List[str])}
        else:      # a page section: the scripted markup this mock already writes, as data
            head, body = mock_section(w, self.goal, self.sections, self._lld_slice_for(w),
                                      [x["anchor"] for x in self.blueprint["sections"]
                                       if x["id"] in {i for o in self.workflows for i in o.get("lld_sections") or []}]
                                      if self.blueprint else ())
            m_id = re.search(r'id="([\w-]+)"', body or "")
            sec = {"id": str(sid), "anchor": f"#{m_id[1]}" if m_id else "",
                   "implements": list(w.get("lld_sections") or []), "html": body or "", "head": head or "",
                   "selectors_used": [f"#{m_id[1]}"] if m_id else [], "facts_used": []}''', r'''    def _mock_artifact(self, w, kind, section, model, sid, first, board_extra):
        """Mock only: the structured reply a scripted builder sends, built from the charter only - the
        same facts the scripted markdown carries, as data. No fact is invented here."""
        sec = {}
        if self.doc:      # a document type made of data only: the scripted text of its section, as the template's fields
            md = self.out["mock_section"](w, self.goal)
            m = re.search(rf"^## {re.escape(section)}\n+(.*?)(?=^## |\Z)", md, re.S | re.M)
            text = (m.group(1) if m else re.sub(r"^## .*\n", "", md, flags=re.M)).strip()
            sec = {(f.alias or n): (text if f.annotation is str else [text]) for n, f in model.model_fields.items()
                   if f.is_required() and f.annotation in (str, List[str])}
        else:      # a page section: the scripted markup this mock already writes, as data
            head, body = mock_section(w, self.goal, self.sections)
            m_id = re.search(r'id="([\w-]+)"', body or "")
            sec = {"id": str(sid), "anchor": f"#{m_id[1]}" if m_id else "",
                   "implements": [], "html": body or "", "head": head or "",
                   "selectors_used": [f"#{m_id[1]}"] if m_id else [], "facts_used": []}'''),
    Over("P137", "j2.py", r'''        for a in atoms if self.doc and self.sites else []:
            page = self._recheck_page(a["id"])[0]      # its own document: a filed one when the atom wrote that
            fixed = [(c, corrected_check(c, page) if not doc_check(c, page)["pass"] else None)''', r'''        for a in atoms if self.doc and self.sites else []:
            page = self.sites[-1]
            fixed = [(c, corrected_check(c, page) if not doc_check(c, page)["pass"] else None)'''),
    Over("P137", "j2.py", r'''                a["verification"] = new["verification"]
                if not self._run_checks(w, MAX_CHECK_ATTEMPTS, *self._recheck_page(a["id"])[:1], atoms=[a],
                                        doc=self._recheck_page(a["id"])[1],
                                        recheck="check corrected by Adaptation"):''', r'''                a["verification"] = new["verification"]
                if not self._run_checks(w, MAX_CHECK_ATTEMPTS, self.sites[-1] if self.sites else "", atoms=[a],
                                        doc=self.doc,
                                        recheck="check corrected by Adaptation"):'''),
    Over("P137", "j2.py", r'''                 and not any(blocks(c) for c in extra.get("conditions") or []), **extra}
        if self.blueprint and not self.doc:
            audit["lld"] = self._lld_compare(site)
        if self.accepted:''', r'''                 and not any(blocks(c) for c in extra.get("conditions") or []), **extra}
        if self.accepted:'''),
    Over("P137", "j2.py", r'''        self._handoff("identity", kind="audit", why=f"Failed workflows this cycle: {failed}" if failed else "")

    def _lld_compare(self, page):
        """The finished page against the whole LLD, by code: which sections match, which are on the page but differ
        (a mismatch), and which no workflow built (dropped by Priority: a warning, not a failure)."""
        built = {i for w in self.workflows if w["status"] in ("registered", "held", "running", "done")
                 for i in w.get("lld_sections") or []}
        out = {"matches": [], "mismatches": [], "dropped": []}
        for x in self.blueprint["sections"]:
            ok, ev = lld_check(page, lld_slice(self.blueprint, [x["id"]]))
            (out["matches"] if ok else out["mismatches"] if x["id"] in built else out["dropped"]).append(
                x["id"] if ok else {"section": x["id"], "evidence": ev})
        return out

    def _lld_audit_text(self, page):
        if not self.blueprint:
            return ""
        c = self._lld_compare(page)
        return ("LLD COMPARISON (checked by code: the page against the LLD; report what matches and what does not; "
                "sections no workflow built were dropped by Priority and are a warning only): "
                f"{json.dumps(c, ensure_ascii=False)}\n")

    def _chain_record(self):
        """requirement -> HLD component -> LLD section -> built atom, from the documents' agent_output and the site's
        workflows (each cites the LLD sections it implements). Code only."""
        reqs = (self.chain.get("prd") or {}).get("requirements") or []
        comps = (self.chain.get("hld") or {}).get("components") or []
        secs = (self.chain.get("lld") or {}).get("sections") or []
        atoms_of = lambda sid: [a["id"] for w in self._all_wfs() if sid in (w.get("lld_sections") or [])
                                for a in w.get("atoms") or []]
        rows = []
        for r in reqs or [{"id": None}]:
            cs = [c for c in comps if r["id"] in c.get("covers", [])] or [{"id": None}]
            for c in cs:
                ss = [x for x in secs if c["id"] in x.get("implements", [])] or [{"id": None}]
                for x in ss:
                    rows.append({"requirement": r["id"], "component": c["id"], "lld_section": x["id"],
                                 "atoms": atoms_of(x["id"]) if x["id"] else []})
        return rows
''', r'''        self._handoff("identity", kind="audit", why=f"Failed workflows this cycle: {failed}" if failed else "")
'''),
    Over("P137", "j2.py", r'''                         "what you see.\n" if shot else "No screenshot this time: judge from the code and the measurements.\n")
                      + self._lld_audit_text(site) + f"SITE v{len(self.sites)}:\n{site[:SITE_LIMIT]}", mock,
                      max_tokens=1600, images=[shot] if shot else None)''', r'''                         "what you see.\n" if shot else "No screenshot this time: judge from the code and the measurements.\n")
                      + f"SITE v{len(self.sites)}:\n{site[:SITE_LIMIT]}", mock,
                      max_tokens=1600, images=[shot] if shot else None)'''),
    Over("P137", "j2.py", r'''        conds = check_conditions(load_conditions(self.out["conditions"], self.out.get("practice", "")), text, self.goal,
                                 self._fact_source() + " " + self._approved_docs_text(), self.out["sections"], page, mech)
        if self.folder:      # a folder's own conditions, checked on its files and its test rerun in the sandbox''', r'''        conds = check_conditions(load_conditions(self.out["conditions"], self.out.get("practice", "")), text, self.goal,
                                 self._fact_source(), self.out["sections"], page, mech)
        if self.folder:      # a folder's own conditions, checked on its files and its test rerun in the sandbox'''),
    Over("P137", "j2.py", r'''        conds = (last or {}).get("conditions")
        if self.docset:
            self.save("chain.json", self._chain_record())
        try:      # atom/1 views: a new file; a failure here never changes the run''', r'''        conds = (last or {}).get("conditions")
        try:      # atom/1 views: a new file; a failure here never changes the run'''),
    Over("P137", "j2.py", r'''            **({"realization": {"applied": self.real is not None, **(self.real_summary or {})}} if self.realization else {}),
            **({"design_documents": {"requested": self.docset, "stages": self.stages, "files": {k: v["file"] for k, v in self.docs.items()},
                                     "chain": self._chain_record(), "lld_revisions": self.lld_revisions,
                                     "lld_compare": (self.audits[-1].get("lld") if self.audits else None)}}
               if self.docset else {}),
            "provider": None if llm.MOCK else llm.PROVIDER,''', r'''            **({"realization": {"applied": self.real is not None, **(self.real_summary or {})}} if self.realization else {}),
            "provider": None if llm.MOCK else llm.PROVIDER,'''),
# END GENERATED P137 j2.py
# BEGIN GENERATED P137 j2_schema.py
    Over("P137", "j2_schema.py", r'''MAKE_CHECKS = {"file-exists": "exists", "element-count": "exists", "grep-count": "exists", "heading-present": "exists",
               "section-not-empty": "exists", "facts-present": "meets the defined output",
               "lld-slice": "meets the defined output"}      # anything else: "valid"
DO_CHECKS = ("behavior-steps", "deed-send")      # a do item has one check, "receipt": a receipt exists and shows success


# Which recorded edge means "this atom's own content was built from that one". A change to an atom travels along
# these and no others: a manifest edge only listed another section's summary in the prompt, and a board edge records
# that an answer was on the prompt, not that the section was built from it. One name per reason, so a run can be
# read (and tested) by name.
import re as _re

CONTENT_EDGES = (("prd_requirements", _re.compile(r"^the PRD's requirements were in this builder's prompt")),
                 ("hld_components", _re.compile(r"^the HLD's components were in this builder's prompt")),
                 ("hld_summary", _re.compile(r"^the HLD component summary was in this builder's prompt")),
                 ("lld_slice", _re.compile(r"^LLD slice\b")),
                 ("declared_dependency", _re.compile(r"^its workflow depends on\b")))


def content_edge(why):
    """The name of the content edge this reason records, or None when it isn't one (a manifest listing, a board
    answer, or anything else a run records about a prompt)."""
    for name, pat in CONTENT_EDGES:
        if pat.match(str(why or "")):
            return name
    return None
''', r'''MAKE_CHECKS = {"file-exists": "exists", "element-count": "exists", "grep-count": "exists", "heading-present": "exists",
               "section-not-empty": "exists", "facts-present": "meets the defined output"}      # anything else: "valid"
DO_CHECKS = ("behavior-steps", "deed-send")      # a do item has one check, "receipt": a receipt exists and shows success
'''),
# END GENERATED P137 j2_schema.py
# BEGIN GENERATED P137 j2_template_lib.py
    Over("P137", "j2_template_lib.py", r'''    """J2_AUTO_REUSE=1 (default off): a run started without a run template picks a similar one by itself
    (match_run_templates), and the router adapts the nearest existing section template before it creates one (nearest).
    J2_ARTIFACT_LIBRARY=1 (the content door, j2_artifact_lib) implies it: a served section needs a run template."""
    return os.environ.get("J2_AUTO_REUSE") == "1" or os.environ.get("J2_ARTIFACT_LIBRARY") == "1"
''', r'''    """J2_AUTO_REUSE=1 (default off): a run started without a run template picks a similar one by itself
    (match_run_templates), and the router adapts the nearest existing section template before it creates one (nearest)."""
    return os.environ.get("J2_AUTO_REUSE") == "1"
'''),
    Over("P137", "j2_template_lib.py", r'''    same_job_min (shared / all). A done-when item worded anew, or a fact left out, is then the same job: the template
    is reused as it is, and the content door may serve its section. Any changed price, time or address is not."""
    if not _named_for(t0.name, need.get("site")):''', r'''    same_job_min (shared / all). A done-when item worded anew, or a fact left out, is then the same job: the template
    is reused as it is. Any changed price, time or address is not."""
    if not _named_for(t0.name, need.get("site")):'''),
    Over("P137", "j2_template_lib.py", r'''    section template as it is although the fingerprint differs (rule "j", same_job in the decision). Like the
    similarity floor above it is reached only with closest (J2_AUTO_REUSE=1, which J2_ARTIFACT_LIBRARY=1 implies):
    with J2_RUN_TEMPLATES=1 or J2_TEMPLATE_LIBRARY=1 alone the routing, and what the generator is told''', r'''    section template as it is although the fingerprint differs (rule "j", same_job in the decision). Like the
    similarity floor above it is reached only with closest (J2_AUTO_REUSE=1):
    with J2_RUN_TEMPLATES=1 or J2_TEMPLATE_LIBRARY=1 alone the routing, and what the generator is told'''),
    Over("P137", "j2_template_lib.py", r'''                        **({} if key == "first_refused" else {"adapted_from": ref}))
        # the same job is an auto-reuse rule (J2_AUTO_REUSE=1, which J2_ARTIFACT_LIBRARY=1 implies): with run
        # templates alone a run template's section template with other facts is adapted to a new version, as before''', r'''                        **({} if key == "first_refused" else {"adapted_from": ref}))
        # the same job is an auto-reuse rule (J2_AUTO_REUSE=1): with run
        # templates alone a run template's section template with other facts is adapted to a new version, as before'''),
    Over("P137", "j2_template_lib.py", r'''        deps = [key_of.get(prop.get(x, x)) for x in r.pop("_deps")]
        cite = j2_types.cites(r["stage"]).get(r["section"]) if r["stage"] in j2_types.names() else None
        if cite:      # a section that cites an earlier document's ids needs the workflow that wrote that list
            sec = next((t["section"] for t in j2_types.template(cite[0]) if any(f["name"] == cite[1] for f in t["fields"])), None)
            deps += [x["key"] for x in rows if x["stage"] == cite[0] and x["section"] == sec]
        r["depends_on"] = [k for k in dict.fromkeys(deps) if k in earlier]''', r'''        deps = [key_of.get(prop.get(x, x)) for x in r.pop("_deps")]
        r["depends_on"] = [k for k in dict.fromkeys(deps) if k in earlier]'''),
# END GENERATED P137 j2_template_lib.py
# BEGIN GENERATED P137 j2_artifacts.py
    Over("P137", "j2_artifacts.py", r'''        r["depends_on"] = [x for x in r["depends_on"] if x in built]
    # J2_ARTIFACT_LIBRARY=1 (reuse.json): the sections this run served from an earlier run, by the workflow that owns them
    served = {x.get("workflow"): x for x in (_read(d, "reuse.json", {}) or {}).get("decisions") or []
              if isinstance(x, dict) and x.get("door") == "reuse" and x.get("held")}
    for r in out:
        hits = [{"workflow": wid, "section": served[wid].get("section"), "run": (served[wid].get("source") or {}).get("run"),
                 "source_workflow": (served[wid].get("source") or {}).get("workflow"), "key": served[wid].get("key")}
                for wid in r.get("workflows") or [] if wid in served]
        if hits:
            r["reused_from"] = hits
    return out''', r'''        r["depends_on"] = [x for x in r["depends_on"] if x in built]
    return out'''),
# END GENERATED P137 j2_artifacts.py
# BEGIN GENERATED P137 j2_types.py
    Over("P137", "j2_types.py", r'''    return tuple(t["section"] for t in template(name))


def section_of(name, field):
    """The section whose data is `field` (its template's first field: "components" -> "Components")."""
    return next(t["section"] for t in template(name) if t["fields"] and t["fields"][0]["name"] == field)


def cites(name):
    """Cross-document citations, from the template's ref_exists rules whose target is another document:
    {section: (that document's type, its list, the citing field)}, e.g. {"Components": ("prd", "requirements", "covers")}."""
    out = {}
    for t in template(name):
        for r in t.get("rules") or []:
            tgt = str(r.get("target") or "")
            if r.get("rule") == "ref_exists" and tgt and not tgt.startswith("this."):
                doc, rest = tgt.split(".", 1)
                out[t["section"]] = (doc, rest.split("[]")[0], str(r["path"]).split("[].")[-1])
    return out
''', r'''    return tuple(t["section"] for t in template(name))
'''),
# END GENERATED P137 j2_types.py
# BEGIN GENERATED P138 artifacts/types.json
    Over("P138", "artifacts/types.json", r'''{
  "_note": "Artifact types, step 1. j2.py's flow does not read this file; tests/test files compare it with the Python it mirrors (prd/hld/lld/website) and the Artifacts tab reads it. kind type = a deliverable the department builds; kind record = evidence the run keeps. A file with * lists every match. Regexes are case-insensitive.",
  "schema": "artifact-types/1",
  "builder_tools": {"_note": "Claude's built-in tools, given to every builder in its own folder (a form may set its own tools and allow). builder: the guidance every builder with tools gets; atom_rules: what Adaptation's atom rules add for every form when builders have tools (missing capabilities); real_run: what they add for a form with a test runner (running a build for real, step 7); folder: the run's output folder for a form that names none. tools: the CLI tool list; allow: its permission rules; WebFetch(domain:*) also opens the sandbox's network to any host when J2_SANDBOX=1, where reads stay fenced to the folder (llm.cli_settings); without the sandbox (the default) the rules are the only limit.",
    "tools": ["Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch"],
    "allow": ["Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)"],
    "builder": "templates/builder.md", "atom_rules": "templates/atom_rules.md", "real_run": "artifacts/real_run.md", "folder": "out"},
  "site_words": "\\b(?:web\\s?)?sites?\\b|\\bweb\\s?pages?\\b|\\blanding\\s+page\\b",
  "groups": {
    "design-docs": {
      "pattern": "\\bdesign\\s+(?:docs?|documents?|documentation)\\b|\\bfull\\s+documentation\\b",
      "members": [
        "prd",
        "hld",
        "lld"
      ]
    }
  },
  "expect_kinds": {"section": "element-count", "element": "element-count", "facts": "facts-present", "file": "file-exists", "test": "named-test", "tap": "tap-targets", "heading": "heading-present", "ids": "ids-unique", "behavior": "behavior-steps"},''', r'''{
  "_note": "Artifact types, step 1. j2.py's flow does not read this file; tests/test files compare it with the Python it mirrors (website) and the Artifacts tab reads it. kind type = a deliverable the department builds; kind record = evidence the run keeps. A file with * lists every match. Regexes are case-insensitive.",
  "schema": "artifact-types/1",
  "builder_tools": {"_note": "Claude's built-in tools, given to every builder in its own folder (a form may set its own tools and allow). builder: the guidance every builder with tools gets; atom_rules: what Adaptation's atom rules add for every form when builders have tools (missing capabilities); real_run: what they add for a form with a test runner (running a build for real, step 7); folder: the run's output folder for a form that names none. tools: the CLI tool list; allow: its permission rules; WebFetch(domain:*) also opens the sandbox's network to any host when J2_SANDBOX=1, where reads stay fenced to the folder (llm.cli_settings); without the sandbox (the default) the rules are the only limit.",
    "tools": ["Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch"],
    "allow": ["Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)"],
    "builder": "templates/builder.md", "atom_rules": "templates/atom_rules.md", "real_run": "artifacts/real_run.md", "folder": "out"},
  "site_words": "\\b(?:web\\s?)?sites?\\b|\\bweb\\s?pages?\\b|\\blanding\\s+page\\b",
  "expect_kinds": {"section": "element-count", "element": "element-count", "facts": "facts-present", "file": "file-exists", "test": "named-test", "tap": "tap-targets", "heading": "heading-present", "ids": "ids-unique", "behavior": "behavior-steps"},'''),
    Over("P138", "artifacts/types.json", r'''               "item_parts": [{"part": "requirements_section", "about": "an item about the requirements, the components, or the pages and sections", "mock_words": "requirement|components?\\b|pages and sections"}, {"part": "doc_section", "about": "any other section of the document", "default": true}]},
      "workflow": {"template": "doc-sections", "refs": "^{name}\\.md(#|$)"},
      "mock": {"charter": "mock_form_charter", "section": "mock_form_section", "atom": {}}
    },''', r'''               "item_parts": [{"part": "requirements_section", "about": "an item about the requirements, the components, or the pages and sections", "mock_words": "requirement|components?\\b|pages and sections"}, {"part": "doc_section", "about": "any other section of the document", "default": true}]},
      "workflow": {"template": "doc-sections", "refs": "^{name}\\.md(#|$)"}
    },'''),
    Over("P138", "artifacts/types.json", r'''    {
      "name": "prd",
      "kind": "type",
      "label": "Product requirements",
      "tag": "PRD",
      "color": "--prd",
      "form": "document",
      "template": "templates/prd/generic.json",
      "file": "prd.md",
      "export": "docx",
      "output_label": "PRD document",
      "noun": "PRD",
      "rubric": [
        {"id": "D-1", "text": "Every requirement is specific and testable"},
        {"id": "D-2", "text": "Goals and success metrics are measurable"},
        {"id": "D-3", "text": "Users and problem are consistent with the requirements"},
        {"id": "D-4", "text": "Out of scope is explicit"},
        {"id": "D-5", "text": "No invented facts: every fact comes from the brief or the Requester's answers, or is labelled \"Assumption:\"; the evidence quotes each unlabelled claim not in the brief{practice}"}
      ],
      "check_types": ["facts-present", "heading-present", "section-not-empty", "ids-unique"],
      "done": "Done: the PRD is workable. Every done-when item, rubric item and necessary condition passes.",
      "builder": "templates/prd/builder.md",
      "intake": "templates/prd/intake.md",
      "charter_format": "templates/prd/charter.txt",
      "atom_rules": "templates/prd/atom_rules.md",
      "mock": {"charter": "mock_prd_charter", "section": "mock_doc_section", "atom": "mock_doc_atom"},
      "deliverable": true,
      "triggers": [
        "\\bPRDs?\\b|\\bproduct\\s+requirements?\\b"
      ],
      "groups": [
        "design-docs"
      ],
      "depends_on": [],
      "conditions": "prd.json",
      "workflow": {
        "template": "doc-sections",
        "refs": "^prd\\.md(#|$)"
      },
      "cost": {
        "card": "rates_prd",
        "section_part": "doc_section",
        "section_parts": {
          "Requirements": "requirements_section"
        },
        "parts": {
          "doc_section": 5,
          "requirements_section": 1
        }
      }
    },
    {
      "name": "hld",
      "kind": "type",
      "label": "High-level design",
      "tag": "HLD",
      "color": "--hld",
      "form": "document",
      "template": "templates/hld/generic.json",
      "file": "hld.md",
      "export": "docx",
      "output_label": "HLD document",
      "noun": "HLD",
      "rubric": [
        {"id": "D-1", "text": "Every component has one clear responsibility"},
        {"id": "D-2", "text": "The data flow names every form and integration the pages need"},
        {"id": "D-3", "text": "Hosting, deployment and risks are explicit"},
        {"id": "D-4", "text": "Consistent with the PRD: every requirement has a component"},
        {"id": "D-5", "text": "No invented facts: every fact comes from the brief or the Requester's answers or the PRD, or is labelled \"Assumption:\"; the evidence quotes each unlabelled claim not in them"}
      ],
      "check_types": ["facts-present", "heading-present", "section-not-empty", "ids-unique"],
      "done": "Done: the HLD is workable. Every done-when item, rubric item and necessary condition passes.",
      "builder": "templates/hld/builder.md",
      "intake": "templates/hld/intake.md",
      "charter_format": "templates/hld/charter.txt",
      "atom_rules": "templates/hld/atom_rules.md",
      "mock": {"charter": "mock_prd_charter", "section": "mock_hld_section", "atom": {"Components": "C"}},
      "deliverable": true,
      "triggers": [
        "\\bHLDs?\\b|\\bhigh[- ]level\\s+design\\b|\\barchitecture\\s+overview\\b"
      ],
      "groups": [
        "design-docs"
      ],
      "depends_on": [
        "prd"
      ],
      "conditions": "hld.json",
      "workflow": {
        "template": "doc-sections",
        "refs": "^hld\\.md(#|$)"
      },
      "cost": {
        "card": "rates_prd",
        "section_part": "doc_section",
        "section_parts": {
          "Components": "requirements_section"
        },
        "parts": {
          "doc_section": 5,
          "requirements_section": 1
        }
      }
    },
    {
      "name": "lld",
      "kind": "type",
      "label": "Low-level design",
      "tag": "LLD",
      "color": "--lld",
      "form": "document",
      "template": "templates/lld/generic.json",
      "file": "lld.md",
      "export": "docx",
      "output_label": "LLD document",
      "noun": "LLD",
      "rubric": [
        {"id": "D-1", "text": "Every page section has an id and implements at least one component"},
        {"id": "D-2", "text": "Every interactive element has a selector, a trigger and a behaviour"},
        {"id": "D-3", "text": "Every form field has a type, a required flag and a validation rule"},
        {"id": "D-4", "text": "Consistent with the HLD: every component is built by a section"},
        {"id": "D-5", "text": "No invented facts: every fact comes from the brief or the Requester's answers or the earlier documents, or is labelled \"Assumption:\"; the evidence quotes each unlabelled claim"}
      ],
      "check_types": ["facts-present", "heading-present", "section-not-empty", "ids-unique"],
      "done": "Done: the LLD is workable. Every done-when item, rubric item and necessary condition passes.",
      "builder": "templates/lld/builder.md",
      "intake": "templates/lld/intake.md",
      "charter_format": "templates/lld/charter.txt",
      "atom_rules": "templates/lld/atom_rules.md",
      "mock": {"charter": "mock_prd_charter", "section": "mock_lld_section", "atom": {"Pages and sections": "S", "Interactive elements": "E", "Form fields": "F"}},
      "deliverable": true,
      "triggers": [
        "\\bLLDs?\\b|\\blow[- ]level\\s+design\\b|\\bdetailed\\s+design\\b"
      ],
      "groups": [
        "design-docs"
      ],
      "depends_on": [
        "prd",
        "hld"
      ],
      "conditions": "lld.json",
      "workflow": {
        "template": "doc-sections",
        "refs": "^lld\\.md(#|$)"
      },
      "cost": {
        "card": "rates_prd",
        "section_part": "doc_section",
        "section_parts": {
          "Pages and sections": "requirements_section"
        },
        "parts": {
          "doc_section": 4,
          "requirements_section": 1
        }
      }
    },
    {
      "name": "website",''', r'''    {
      "name": "website",'''),
    Over("P138", "artifacts/types.json", r'''      "groups": [],
      "depends_on": [
        "hld",
        "lld"
      ],
      "conditions": "website.json",''', r'''      "groups": [],
      "depends_on": [],
      "conditions": "website.json",'''),
    Over("P138", "artifacts/types.json", r'''    },
    {"name": "business_report", "kind": "type", "label": "Report", "tag": "Report", "color": "--other", "form": "document", "template": "templates/business_report/generic.json", "file": "business_report.md", "noun": "report", "deliverable": true, "triggers": ["\\b(?:sales|monthly|weekly|quarterly|annual|business|status|progress)\\s+report\\b|\\breport\\s+on\\b"], "groups": [], "depends_on": []},
    {"name": "documents", "kind": "type", "label": "Documents", "tag": "Documents", "color": "--other", "form": "notes", "noun": "documents", "deliverable": true, "triggers": [], "groups": [], "depends_on": [], "_note": "P56 (D472): the product of a brief that asks only for writing; its files are the documents the plan names"},''', r'''    },
    {"name": "documents", "kind": "type", "label": "Documents", "tag": "Documents", "color": "--other", "form": "notes", "noun": "documents", "deliverable": true, "triggers": [], "groups": [], "depends_on": [], "_note": "P56 (D472): the product of a brief that asks only for writing; its files are the documents the plan names"},'''),
# END GENERATED P138 artifacts/types.json
# BEGIN GENERATED P138 templates/website/generic.json
    Over("P138", "templates/website/generic.json", r'''          "from": "N4"
        },
        {
          "rule": "ref_exists",
          "path": "implements",
          "target": "lld.sections[].id",
          "fail_text": "{id} implements {bad}, which is not a section of the LLD",
          "name": "implements points at a section id of the LLD",
          "from": "N8"
        }''', r'''          "from": "N4"
        }'''),
# END GENERATED P138 templates/website/generic.json
)
EDITS = J2_EDITS + OTHER_EDITS + RECONCILED_EDITS + AUDIT_LIMIT_EDITS + REAL_RUN_HOLD_EDITS + SETTLED_EDITS + CHAIN_EDITS      # CHAIN_EDITS last: D591's overlays are written over the text of everything above

PATCH_NOTES = {
    "P1": P1_NOTE,
    "P2": "role files: `J2_DIR` (j2.py), `AGENTS` (j2_realization.py) and `AGENTS_DIR` (j2_types.py: a page type's builder is a role file) are `J2_AGENTS_DIR` or the package copy `agents/j2/`; conditions, `artifacts/types.json` and `templates/` stay package-relative; `J2_RUNS_DIR`, `J2_MEMORY_FILE`, `J2_PLAYBOOK_FILE` and `J2_LIBRARY_DIR` were already environment-driven",
    "P3": "`J2Run.__init__(*, run_dir=None, run_id=None, hooks=None)`: the host names the run folder and id (the first `reset` takes them; `run_id` without `run_dir` is an error; default id = folder name without `j2-`, as before); `self.hooks` defaults to `NullHooks()`",
    "P4": "`user_says` returns False at once when the run holds its lock (J2 took the lock before it looked at the status and then waited, 1.21 s measured, and started a new turn); new `apply_override(cmd)`: the same non-blocking lock around `_override`, for the host (the server checked the key)",
    "P5": "explicit-path variants, the old constants as defaults: `saved_dir(name, runs_dir=None)`, `list_runs(limit=60, runs_dir=None)`, `saved_snapshot_dir(d, name, since=0)` (called by `saved_snapshot`), `load/save/clear_lessons(path=None)`, `load/save/clear_playbooks(path=None)`",
    "P7": "every `llm.ask` is inside a tagged block: `J2Run.call` (function, step, cycle, stage, call_no, builder atom), the chat summary, the template generator and the reviewer through `_ask(...)` (`_ask` passes `timeout` on; since sync 5 `call` keeps J2's retry loop and `except llm.CallTimeout`); the planner call of `_plan_stages` (`_run_tpl_start` for a run template, which calls `_deliverables` itself, or `_deliverables`: one expression, so both paths), made before the turn of Adaptation, runs in `llm.tagged(function=\"adaptation\", step=2, ...)`; the planner and judge (`Session.ask`, j2_realization.py) name role and purpose and inherit the turn's function; each hook-observed turn runs inside `llm.tagged(function, step, cycle, stage)`",
    "P8": "hook calls (`NullHooks` by default, nothing is built for it): `post` (`message_posted`, not for ASK_REQUESTER), `_ask_user` (`message_posted(m, questions=)` once `paused` is set), `save` (`record_saved`), `_log_call` (`call_finished`; `calls.jsonl` also gains `provider` and `usd`), the turn dispatch (`turn_started`, `turn_finished` through `_dispatch_turn`), `user_says` and both run ends (`run_status`; since sync 6 the first fires after `_make_report` has started the reviewer thread, so the host joins that thread, D179), the crash path (`run_error`); a hook error goes to stderr unless it is fatal (`fatal = True` or a class named RecordRejected)",
    "P9": "`call` appends `system_addendum(fn)` to the system prompt: empty unless the hooks have a node-context file (anchored on the delay lines of `call` only, `if self.calls and call_delay():`; the two other `call_delay()` sites, in `_summarize` and the reviewer call, are not under a patch)",
    "P10": "`store`, `mark_used`, `note_version` and `mark_run_template_used` (sync 6, D181: four writers) of the template library run inside an exclusive lock on `<library>/.lock` (`oslayer.try_lock`: `flock`, or `msvcrt.locking` on Windows) (waits `LOCK_WAIT_S` = 30 s, then raises `LibraryBusy(RuntimeError)`, which `_route_template` already turns into the generic template); the originals are kept as `_store`, `_mark_used`, `_note_version` and `_mark_run_template_used` (a wrapper never calls another wrapper: the lock is not reentrant); `save_run_template`, `move_versions` and the module's `__main__` commands are developer tools and stay unpatched",
    "P21": "`_tool_record` (D245, builder tools live): a file outside the builder's folder that changed during a tools call is not the builder's write when it is one of the host's own run files (`rehydrate.HOST_FILES`: the live view, the snapshot, the event log) or the atomic-write temp file of one (`oslayer.temp_target` maps it back), unless the CLI's tool calls (`LAST_META[\"tool_calls\"]`) name it, so a builder that touches a host file is still stopped",
    "P22": "`_register` (D246): a done-when item a real run checks is decided by the run's receipt; a proposal without a real run that covers it is refused (\"the real run of 'X' checks\"), not the real-run workflow, and the real-run workflow's refusal for an item another workflow covers names that workflow and says the conflict is there (`_cover_conflict`): one registered or held is to be superseded (named in `replaces`) or replaced by one that doesn't cover the item, and a waiting workflow a proposal of the same batch supersedes no longer counts against the real run; one running or done can't be superseded, so the refusal says the item can't be met by that real run in this run; a rejection the validator's last call also made (amended in D431: the same code-set key, which `_reject` now takes from every caller: the rule and code-made ids only, never a name, an agent's or the judge's words; in `_register` the key comes from `key_rules`, one entry per test of the reason chain with the same test in the same order, each its own rule name, and a reason no entry names gets its own `(\"unkeyed\",)`, never another rule's; `test_p22_every_rejection_path_in_the_validator_sets_its_own_key` checks this from j2.py's code; the worded reason is kept for display) is a repeated failure: `_agree` stops the cycle with an Identity limit for the Requester (`_repeat_stop`, \"The same failure came back twice in a row\"), resuming where the validator was going when it registered something (runs/j2-20261118-110800-0c75: the script was refused four times for an item the run notes covered); amended in D448 (P43, review R1-1): its `real_run_problems` call gets `_fact_source(pieces=True)`",
    "P23": "`ended_workable(run_dir)` (D247) is true only for a clean end: `summary.json`'s outcome starts \"Done:\" and the last audit passes `workable()` with `accepted` and `after_real_run` emptied, so a run that ended \"Done with open items\" (an item accepted as it is, a real run that never ran or did not pass) is never saved as a run template (`_save_run_template`), reused as a folder (`_reuse_folder`) or served by the content door",
    "P24": "(D250, prompt-changing per D249) Priority's move is each workflow's id and its envelope: both pricing turns ask for `PRICE_FMT` (`[{id, envelope}]`) and `_carry` expands the reply to Adaptation's proposal (the table Priority was shown, then the proposals, by id then name) plus the envelope; a field the move sends with another value than Adaptation proposed is not taken, and the validator posts Adaptation a visible note naming the field and the value (no `carried` autofix); `granted` charges `envelope.money_limit`, also with the rate card on; `_register` rejects a COUNTER without a money limit (\"a counter must state its money limit\") and, with the rate card on, a limit below the rate-card price (the floor); J2's mock Priority sends `{id, name, envelope}`, its cycle-1 COUNTER sets the animations' limit to 10, and the mock Adaptation answers by revising their parts (runs/j2-20261118-090053-4a9c: a COUNTER's terms were logged as \"kept as Adaptation proposed it\")",
    "P25": "(D251, prompt-changing per D249: the raise question's text) `BUDGET_CAP` comes from `J2_BUDGET_CAP` only when it is set; unset means no cap (`budget_room` is unbounded, `_raise_budget` adds the whole approval, and a raise option says \"Or type your own number\" without \"up to N\", `own_number`); Decide for me (`_auto_pick`) waits for the Requester instead of answering an approval, a ruling_budget question or a limit option that adds credits; a question that asks for more credits ends with the credits approved so far (`_so_far`: \"So far: 100 + 30 = 130 work credits approved.\")",
    "P27": "(main `c9d4e662`) `rows()` in `j2_artifacts.py` lists only the files a type's `*` pattern matches, never a folder: Windows refuses to open a folder to hash it (PermissionError, Errno 13), which made every page that lists a run's files fail",
    "P28": "(D431) every build failure records a code-made `failure` on its workflow (`[kind, detail]`: `outside_write` with every outside file, `BuilderToolFault.files`; `unusable_reply`; `no_artifact`; `no_build`), and `build_failure(w)` gives a finished build's signature (that, or `checks` with the sorted (type, evidence) of its atoms' failed receipts, never a name or a check's words; None for a pass); amended in D477 (P59): `failure_signature` has no entry for a row or condition whose check the machine stopped, and names one the build stopped by its cause code",
    "P29": "(D431) with nothing built (`self.sites` empty): `workable()` gives \"nothing has been built yet\" for an audit at `version` 0 (an audit without `version` is unchanged), so Identity's done goes back to Adaptation; `_identity_limit` offers no \"Leave out\" that leaves no done-when item but the gate (`GATE_TEXT`) to build (a partial one stays, and \"Stop here\" is added when fewer than two options are left; a lone \"Stop here\" is asked, never applied without the Requester); `_identity_hears_requester` applies a typed answer that leaves out everything still to build as a stop (\"Stopped on the Requester's decision (...): nothing was built.\"); Decide for me never answers a limit question (`AUTO_ASK` holds `limit`, so `_auto_pick` waits and the snapshot's `auto_waits` says so, as for P26's dollar question): run 17e1's second limit question took its last option, which left out every item; `_identity_audit` asks the Requester (the limit question) when a necessary condition the charter decides (`from_charter`, set by `_folder_condition` when the charter lists no files or no test) is unmet for the same code-made reason (its id and evidence) in two audits in a row, whatever else moved: \"This condition comes from the charter, and building can't change it. The charter needs fixing.\" (any other condition goes back to Adaptation) (runs/j2-20261123-103238-3429: C1 \"the charter lists no files\", C2 \"the test '' is not a file in the folder\"); amended in D477 (P59): two audits are not the same failure when the later signature is empty",
    "P31": "(D434; amended by D448 and D452) a planned real run's item is no longer pending once any real run that checks it has a receipt (a replacement); a real-run folder written `~/x` is the folder it names (beta fix, run 8b10): `home_expanded` writes `~` out in its folder, reads and command arguments, `real_run_problems` judges that form and accepts the folder when the brief names it either way (`home_tilde`), and `_register` stores it written out; amended in D448: a path is named only whole (`named_whole`: no path character before it; after it the end, a space whose next word does not go on with a \"/\", a closing mark or a sentence's end, so `?`, `!` and a backtick end it), shared by the folder and the secret-file check, and read on each text of the source on its own (`_fact_source(pieces=True)`, review R1-1); amended in D452: no question (`REAL_RUN_DECLINE`, the exact `RUN <code>` reply, the snapshot's `paused.code` and the card are gone; P46 runs the real run unasked) and no dry run (`_dry_run_failed` and the `dry_run_failure` brief are gone; a real run that cannot start goes back through P46's `_real_run_back`)",
    "P33": "(D436, prompt-changing per D249: a new Audit prompt after a real run; no golden scenario reaches it) after a real run that ran, exited 0 and matched its `expect` (P35), one Audit call (`_judge_real_run`, a plain `self.call`, so calls.jsonl, budget and dollar accounting count it; its format has no `next`, and code reads no route from it) gets the Requester's brief, the items the run decides (its `real_run.checks`), the command, what the run did to its folder (`WHAT THE RUN DID TO THE FOLDER`: the created/changed/deleted paths code recorded before and after it, D452) and the run's output end; an item passes only when Audit filed PASS with evidence for it (no finding, or empty evidence, does not; no word of the output is read by code); the receipt's `audit` is `{item: {verdict, evidence}}`, the audit row's note gives the receipt evidence and Audit's, a judged failure is `NEEDS_REVISION`, and `real_runs_done` is true only when Audit passed every item the run decides (so P30's `real-run` item check requires it too); a run that did not start or did not exit 0 makes no Audit call and its items fail; without the real run the items stay pending (SUT-18: exit 0 alone passed the item). Called from P46's `_real_run_once`",
    "P35": "(D438; amended by D466: REAL_RUN_EXPECT_RULE asks for an output the command names by exact path, a glob only for names not known beforehand; prompt-changing per D249: the real-run rule asks for expect; it joins `ATOM_RULES` only with builder tools on and a form with a `test_runner`, which no golden scenario has) a planned real run carries `expect` `{\"created\": [glob], \"changed\": [glob], \"deleted\": [glob]}` relative to its folder, set by whoever proposes the real run (Adaptation, next to `command`; `REAL_RUN_EXPECT_RULE` follows `artifacts/real_run.md` in the proposal rules); `_register` refuses a missing or malformed one (`real_run_expect_problems`: exactly the three lists, non-empty relative paths or globs, not all empty) with the P22 key `(\"real_run_expect\",)` (no `key_rules` entry: that list follows the reason chain only) and stores it; `expect_mismatch(expect, diff)` compares a run's created/changed/deleted paths with it (`fnmatchcase`, sorted, a glob that matched nothing or a path no glob matched; no word read); amended in D452: the diff is the real run's own (P46 records the folder before and after it), and a mismatch fails the items the run checks (no Audit call) instead of sending a dry run back to the build; a real run registered before P35 (no `expect`) skips the comparison",
    "P42": "(D447; amended by D452; no model prompt changes: the info lines are code's own words) a build with a `requirements.txt` gets an environment of its own, made by Sutra's `engine/runenv.py` (a copy of J2's `j2_runenv.py` from the branch `fix-real-run-approval`). `_run_tools` refuses lines that are not `name==version` back to the builder (`runenv.bad_lines`), then, before the checks (reused files too), `_env_install` installs it with no question (D452): `runenv.install`, a virtual environment kept by the hash of `requirements.txt` under `J2_DATA_DIR`/envs, `pip install --isolated --index-url https://pypi.org/simple`; with the sandbox on, the network is open to pypi.org and files.pythonhosted.org for that step alone; pip gets D446's clean environment. One info line names the packages and where they go; an `env_install` receipt is `type`, `workflow`, `requirements_sha256`, `packages`, the install's result (the interpreter, the installed versions, the exit code, the end of the output), `t`, `by`; a failed install goes back to the builder with pip's error, and the same requirements hash is not installed again in the run (`env_why`). `real_run` and `sandbox_rerun` look the environment up from the built folder (`runenv.plan`): its python runs the command (`run_command`), the sandbox may read it, and without an installed one nothing is run (`env_missing`: \"its packages are not installed yet\"), so the test rerun and the real run never use another python. Before the real run `_env_stops_real_run` sends a real run whose packages are not installed, or whose script has a top-level import that does not resolve (`runenv.missing_imports`), back to the build through P46's `_real_run_back`. A real-run receipt gains `stdout` and `stderr` (the last 2,000 characters of each) and, with an environment, `env`. A build without a `requirements.txt` runs as before; amended by D462: the install step's sandbox command is `llm.sandbox_cmd()`; amended in D463 (P48): a folder missing at run time, or one the command cannot start in (an `OSError`, such as no permission), is not run, and the env-swapped command's {target} argument is made absolute before it runs; amended in D474 (P57): a requirements.txt that names no package has no plan, and _env_install calls _env_skip; amended in D477 (P59): a test rerun that did not run names its cause (`not_run`), and `_env_install` writes `bad_pin: true` into the receipt of a failed install whose output holds a marker of `PIP_NO_SUCH_PIN` and no sign of a network problem (`PIP_NETWORK`)",
    "P41": "(D446, prompt-changing per D249: `REAL_RUN_ENV_RULE` joins `ATOM_RULES` right after P35's rule, and `SCRIPT_ENV_RULE` follows the tools builder's `Run a test with` line, both only with builder tools on and a form with a `test_runner`, which no golden scenario has) a script the engine runs gets a clean environment from an allowlist, never the engine's own: `real_run` passes `env=llm.run_env(...)`, the `llm.RUN_PASS_NAMES` found (PATH, HOME, USER, LOGNAME, SHELL, TZ, TERM, LANG, LC_ALL, LC_CTYPE, TMPDIR and the Windows start-up names) plus what the stored real run states: `settings` (`{NAME: value}`) and `secret_files` (`{NAME: absolute path}`, the script reads the file itself; the app never opens it); with no such keys only the base; the builder's test rerun (`sandbox_rerun`) passes `env=llm.run_env()`, the base only, nothing from the plan; `_register` checks the two fields by structure after P35's checks (`real_run_env_problems`, refused with the key `(\"real_run_env\",)`: each an object of strings; names match `ENV_NAME`, are not a base name, not a `llm.RUN_LOADER_NAMES` guardrail name and not in both; no NUL; values are never scanned; a secret file, `~` written out, is absolute, named in the brief or the Requester's answers as `real_run_problems` names a folder, an existing file once resolved, and not in the repo, the run folder or a `llm.login_homes()` location) and stores them on the real run only when stated (`real_run_env_fields`), so the receipts keep settings values and secret files by name and path, and no chat message shows them (D452: no card, so `real_run_env_lines` is gone); Adaptation is told the rule (`REAL_RUN_ENV_RULE`) and the tools builder that a script gets only the base and any other variable is named in the real run's settings (`SCRIPT_ENV_RULE`); `allowRead` of the sandbox settings also lists every secret path the run gets, so `denyRead: [\"~\"]` does not hide it (amended in D452: no dry run, so no placeholder files); defense in depth, on top of the fixed loader guardrail list (`llm.RUN_LOADER_NAMES`, a fixed safety guardrail, not a secret detector): under the sandbox runtime on macOS and Linux srt itself is started with the base only and the plan's names reach the script inside its `-c` command as `env NAME=value ... <command>`, so a name the guardrail list does not know never acts on srt; without srt, and on Windows (no `env` program), they are passed with `env=` (SUT-22: `J2_SMTP_PASSWORD`, proxy URLs, CLI-login pointers, `SUTRA_*` and `PYTHONPATH` reached every real run and test rerun); amended in D448: a path is named only whole (`named_whole`: no path character before it; after it the end, a space whose next word does not go on with a \"/\", a closing mark or a sentence's end, so `?`, `!` and a backtick end it), shared by the folder and the secret-file check, and read on each text of the source on its own (`_fact_source(pieces=True)`, review R1-1); amended in D449: the guardrail list also holds HTTP_PROXY, HTTPS_PROXY, ALL_PROXY and NO_PROXY, and the refusal says '... or where it connects'; amended in D463 (P48): `real_run` takes the form's runner (default `(\"python3\", \"{target}\")`), runs in the plan's folder (`cwd=folder`) and executes the plan's command with only the runner's {target} argument made absolute (`argv0`); `run`, `argv` and evidence otherwise as here",
    "P34": "(D437) `_tool_record` first removes `<builder folder>/.claude` entirely (`shutil.rmtree`, errors ignored), whatever it holds: the Claude CLI makes it in its cwd (the output folder), with an empty `.cc-writes` staging folder inside; it runs after every tools call (a failed or stopped one too) and before `file_states`, so the files-written list, the P21/P28 outside-write check and the folder limits never see it; `_publish_out` copies the output folder into `site/` without `.claude` (`shutil.ignore_patterns`) (SUT-12: `.claude/.cc-writes` showed in output and `site/` folders)",
    "P30": "(D433, prompt-changing per D249: Identity's intake format and rule, every builder's reply format and brief) every done-when item has a runnable check and a status its builder sets, both by item text: Identity returns `item_checks` (one per item, the type one of the form's `check_types` or `real-run`; `_item_checks_from` keeps `type`, `target`, `expect`), code stores them in `goal[\"item_checks\"]` (a change request keeps those of kept items; `GATE_TEXT` gets code's `render-check`; `stage_goal`'s items `section-not-empty` on their section) and `_stamp_check` refuses an item without one; the intake prompt adds `BEHAVIOUR_RULE` (every required behaviour is its own item); a builder's brief lists its items (`_owned_items`: covered, and the items of the findings it fixes) with check and status, every builder reply format asks for `item_status` (`ITEM_STATUS_FMT`; the closed artifact reply schema takes `ITEM_STATUS_SCHEMA`), and `_store_item_status` keeps it on the workflow (missing or unknown: `not_built`; `blocked` without a reason: `not_built`; no word of the reply is read; the mock builders, and a section the content door serves unchanged, set every owned item built, `_built_status`; in mock mode a reply without `item_checks` gets `mock_item_check` per item; the scripted Identity reply carries one per item only when a scripted port serves a run outside mock mode; code fills none in a live run); a charter refused a second time while an item has no check never starts work: the run stops and Identity asks the Requester, naming the items; at every audit `_item_check_gate` runs each passed item's check (`_run_item_check`: the real run's receipt, the render check, the folder test rerun, or `run_check`) and makes a PASS whose check did not pass, did not run or does not exist BLOCKED_BY_EVIDENCE with code's evidence; `_goal_done` and `_ship_outcome` end \"Done with open items\" while an item's latest done owner did not set it built (`_open_items`; the no-errors gate, code's own `render-check`, needs no builder); an item its latest done owner set `blocked` (always with a reason, `_blocked_items`; never an item a planned real run decides, which only its receipt and Audit decide, review R3-1) does not hold back the planned real run: J2.h asks for it once everything else is workable, and `_goal_done` ends \"Done with open items\" naming the item once, with its reason, not \"the real run did not pass\" (beta fix, run 8b10); an item the latest audit marks TO_BE_CONFIRMED because the charter's `to_be_confirmed` (Identity's field) names it is blocked too, its reason that entry's `fact` (`_tbc_blocked`, never a real-run item; beta fix b), and `_ship_outcome` lists a blocked item once; `ITEM_STATUS_FMT` tells every builder that an item whose action was prepared but not performed (a message written but never sent, for lack of access or credentials) is `blocked` with that reason, never `built`, and that a blocked reason is the fact or access it needs (beta fix c, prompt-changing per D249; code reads no word of the reason); `not_built` still holds it back. With no real run left to ask, J2.h ends the run at once when every other item is built and passes and only blocked items are left: `_goal_done` with no Identity, Adaptation or Audit call (beta fix d); the outcome names each blocked item as \"<item> blocked: needs <reason or fact>. Send it as a follow-up to finish.\" (the reason an agent's field, the hint code's text); a follow-up to a charter with a `to_be_confirmed` entry goes through Identity's change-request intake (the J2_FIXES path) with the current charter, whose prompt then says a fact the follow-up gives leaves its entry, so Identity can drop it and the item is built again (the trigger is the entry, never the message's words; without one a follow-up goes to Adaptation as before); a design-document stage left with blocked items keeps their lines in its `stage_archive` entry (`blocked`, only when there are some), and the run's outcome names them by stage (`_stage_blocked`, in `_goal_done` and `_ship_outcome`; review R4-1); a reason's trailing \".\" is dropped before the hint, so no \"..\" (R4-3); the endings that write their own outcome (`_deeds_finished`, `_stages_finished`, `_run_tpl_stage_end`) name every stage's blocked lines too (`_chain_done`: \"Done with open items\", never \"Done:\", while one is left; review R5-1); a change intake whose charter leaves out only brief items the charter before it already left out does not ask the drop question again (review R5-2), and one whose charter has no `to_be_confirmed` key keeps the old entries of items still in it (an explicit list, even empty, replaces them; review R5-5); an earlier stage's blocked line ends \"Start a new run with it to finish.\" (a follow-up continues the last stage only), while the last stage's and a single output's keep \"Send it as a follow-up to finish.\" (review R5-3, owner's option i); the stage gate's \"finish as it is\" answer names the earlier stages' blocked lines after its \"Not made\" (review R6-1). A charter without `item_checks` behaves as before (SUT-18, run 01a2: scheduling had no item, and an item described as not yet built passed Audit); amended in D449 and D452: `_item_states` also reads a workflow sent back only because its real run could not start (`failure[0] == \"real_run_setup\"`, P46), so its builder's built items are never reported \"not built\"; a later done revision still wins, and the real run's own item stays open until its receipt (SUT-28, run 458e); amended in D452: `_chain_blocked` lists each required real run that has not passed first (P46's `_real_run_open`); amended in D477 (P59): a result of `_run_item_check` that did not run names its cause (`not_run`), and the gate writes it into `mechanical.not_run` with the note \"Code could not run this item's check\", and the outcome is never \"Done:\" while a check could not be run",
    "P26": "(D421, D422, prompt-changing in dollar mode per D249: the raise question's text) dollar mode is on only when `J2_USD_BUDGET` is set (`USD_BUDGET`, `USD_CAP`, `USD_PER_CREDIT`, `USD_PER_MTOK_FALLBACK`, `USD_RAISE_SHARE`, `BIG_RAISE`, `USD_RATE_MIN_CALLS`); off, nothing changes. `_log_call` adds each call's API price to `usd_used` (`_count_usd`, `call_usd`: the usd it reported, else its tokens, or characters / 4, at the run's own rate, else the fallback rate) and writes `usd_counted` and `usd_estimated` on its `calls.jsonl` row; the summary's `budget.usd` (`_usd_metrics`). The starting credits are `ceil(USD_BUDGET / USD_PER_CREDIT)` (`J2_BUDGET` ignored) and follow the dollars left at the run's one rate (`_usd_rate`: its dollars per credit from its 8th call, else `USD_PER_CREDIT`; `_usd_credits`) (`_top_up`, a `code: true` raise, no question, no cap) at the cycle start, the envelope check (before Priority can hold an uncharged workflow), an over-envelope approval, a ruling over budget and a change that costs more than is left; between turns, `usd_used >= usd_limit` hands Identity the dollar limit; the limit question is code's (\"This run has used $X of $Y (API price). Add $Z? So far: $Y approved.\", `_usd_raise`, P25's `_so_far` returns `_usd_so_far`), its continue option and `[adds $Z]` tail are in dollars, the answer's amount is read by code (`parse_usd`, never the model's credits), a typed raise over `BIG_RAISE` times the limit is asked back once (`_usd_confirm`; the same amount sent again, `confirm_usd`, confirms it; `Add $0` is asked again), the raise goes to `_usd_add` (capped by `USD_CAP`), which adds the credits the added dollars buy at the rate the question was priced at (`usd_rate` in its handoff, R2-1); where the dollars left cannot fund an over-envelope approval (the dollar limit, resuming at the envelope check), a ruling over budget (its own question, in dollars, keeping its `budget` so the option says `[adds $Z]`; a typed amount is the raise when the Requester chose to add (the model's choice 1, or the card's own `USD_RAISE_TEXT`), `Add $0` and an amount that funds less than the ruling are asked again and over `BIG_RAISE` times the limit is asked back once, `_usd_ruling_reask`) or a document chain (`_stage_gate`, after a top-up) the question is in dollars; a stated `budget_needed` the dollars left fund is topped up, not asked for; Identity is told an `Out of budget` limit in dollars; Decide for me (`_auto_pick`) never answers it (`auto_waits`)",
    "P19": "`_make_report` asks `self._hook(\"review_enabled\")` (sync 6, D179): only an explicit `False` switches the reviewer off (no thread, `ai_calls` without the reviewer's call) and the run report then says \"The reviewer is switched off in this team's settings.\"; under `NullHooks` `_hook` returns `None`, so a bare J2 and a host without the hook behave as before",
    "P11": "`J2Run.rehydrate(src_dir)` delegates to `rehydrate.py`",
    "P12": "Windows (D101), nothing else: `j2_check.find_chrome` also looks in the Windows install folders of Chrome, `j2_check._chrome` decodes Chrome's output as UTF-8 with replacement, `j2_template_lib` writes its index with `oslayer.replace` (a rename that waits out a reader) and takes its library lock through `oslayer` (P10), records a template's saved path with `/` on every system (`run_tpl_rel`) and splits it on either separator when it checks for `..` (`run_saved_dir`)",
    "P14": "`J2Run._plan_stages` returns early for an output that says `single` (`if self.stages or self.goal or (self.out or {}).get(\"single\"):`, guarded since sync 5 because `_plan_stages` runs while `out` is still `None`): named documents in a brief (\"update the PRD in the repo\") do not swap the project output for a PRD stage chain, and a host-pinned project run makes no planner call (D129). No other output has `single`. The output itself is registered by `sutra_app/engine/capabilities/` through P18 (Sutra's own files, not J2's)",
    "P16": "Decide for me's two writes of `settings.json` (`set_auto`, and the one at the start of `_run_safe`) add `decide_for_me` to what the file holds instead of replacing it: the engine host writes its resolved engine settings to the same file before J2 starts, and that dump now survives (`saved_snapshot` keeps reading `decide_for_me` from the same file)",
    "P17": "`j2_types.py`: the types a run makes (`create`) are kept where the host says (`J2_TYPES_DIR`: `types.local.json` and `templates/<name>/generic.json` below it; unset: J2's own places, so J2's flow test and developer use are unchanged); `_write_local` writes a temp file and `oslayer.replace`s it; `create` runs the original (now `_create`) inside an exclusive lock on `<store>/.lock` (`oslayer.try_lock`, waits `TYPES_LOCK_WAIT_S` = 30 s; a busy lock is a `ValueError`, which `J2Run._deliverables` already turns into the event `new_type_refused`). `promote` (a developer command) is not changed (D163)",
    "P18": "`j2_types.py`: host type registration (D164): `HOST` and `register(entry, extras=None)` (a JSON-safe `kind: \"type\"` entry that names its owner in `host`; a name of `types.json` or of the local store is refused; the same owner again replaces; another owner is refused), `_read_types` adds the host entries after the local types, `template_path` accepts an absolute path, `load` returns the registered `extras` (keys data cannot carry: `single`, `workspace`, `deliver`, the mocks), `templated` skips a host type",
    "P15": "seed data: the six `runs[].library` values of `library/index.json` that held a J2 developer's absolute home-folder path become `not recorded` (R5: no absolute home path in any file of this product); nothing reads the field; the two `/tmp/` values stay",
    "P43": "(D448; amended by D452; no model prompt changes) the Requester's own pick of an option is their answer with the option's full text: `_run` records `picked` on the decision only when the Requester (never Decide for me) answered a one-question pause with an option number, and `_fact_source` (and `_fact_problems`) count it, so a clicked option names a folder or a secret file (`named_whole`, P31) and a charter fact; `_fact_source(pieces=True)` reads each text on its own (review R1-1). Amended in D452: an answer can confirm a done-when item the charter marks `real-run`, as any other item (the hold, its \"Noted. This part is checked ...\" line and the sentence after J2's own note are gone); the item still passes only on its real run's receipt",
    "P46": "(D452, prompt-changing per D249: `REAL_RUN_NET_RULE` joins `ATOM_RULES` after P41's rule and `SCRIPT_NET_RULE` follows P41's builder line, both only with builder tools on and a form with a `test_runner`, which no golden scenario has; `_real_run_note` (Audit and Identity) and P33's Audit prompt line; the vendored data files `agents/j2/identity.md` (line 43: code runs a planned real run once, when the rest is workable, and keeps a receipt; never ask whether to run it or whether it ran), Identity's system prompt in every run, so the prompt goldens' Identity system digests were recorded again, and `artifacts/real_run.md` (no folder-argument rule, no copies, no approval), `templates/builder.md` (the tools builder's system prompt: code runs it on the Requester's folder once, when the rest is workable; no copies, no folder-argument rule, no refusal) and `templates/atom_rules.md` (no approval); P35's `REAL_RUN_EXPECT_RULE` and P41's `REAL_RUN_ENV_RULE` lose their dry-run and approval sentences) a planned real run's `hosts` stay optional and are checked for their syntax only (`host_entry_ok`, key `real_run_hosts`), with no rule on where they come from and no question; they are stored (`real_hosts`) when listed, and the real run's srt settings allow exactly them (`[]` without). The planner's rule asks to list every host the script reaches and never to set the four proxy settings; the tools builder's line asks for tests that reach a fake local server, never the internet. The deliverables planner's replies that were not JSON are kept in `deliverables.json` under `unparsed` with one system line (moved from P44; `j2_realization.plan_goal` returns its calls only when asked). Step 7 runs a planned real run unasked: `_real_run_next(r)` (from `_goal_done` and the audit path, once the rest is workable) runs the next done workflow's real run that has no `real_run` row in receipts.jsonl (`_ran_real_run`, so a follow-up, which copies the file, never runs a parent's again, and a failed run never runs again; a replacement, a new id, runs its own once), with no card, code or pause, then `_goal_done` goes on; `real_runs_asked`, `PAUSES[\"real_run\"]`, `real_run` in `AUTO_ASK` (P29's line) and `DECISION_PAUSES`, the `real_run` dispatch and J2's `_ask_real_run` and `_identity_real_run` are gone; the row is `type`, `workflow`, the stored plan, the result of `real_run`, `audit` when judged or mismatched, `t`, `by` (no `code`, `approved`, `answer_msg`, `dry_run`); `_real_run_answer` says `<id>: ran, <evidence>` or `did not start`, else \"none yet: code runs it once the rest is workable\"; P30's real-run item evidence no longer says approved; `j2_artifacts._deliverable_extras` projects `approved` only from a row written before D452 that has it (page edit E31: such a row says \"approved by you\" or \"not approved\", any other \"ran automatically\" or \"did not start\"; review R1-6). The two rules that existed only for the dry run on copies are gone: `real_run_problems` no longer requires the command to pass each folder as an argument, and `_real_path_leak`, `real_paths_in` and `real_folders` with their callers are deleted. No dry run on copies: J2's `real_run_dry`, `real_runs_dry` and the card's dry-run lines are deleted; `_real_run_once(w)` runs the command once on the folder itself, records every file under its folder (path and sha256; a file it cannot read, such as a broken symlink, as `unreadable`, never an error) before and after it, writes its row even when a later step fails (its items then not judged, review R1-3), and when it exited 0 compares what it created, changed and deleted with its `expect` (P35): a mismatch makes every item it checks `NEEDS_REVISION` (\"not what it said it would do: ...\", also in the row's `audit` key) with no Audit call, else P33's Audit call reads the output and that diff; the row has no `dry_run` key; `_real_run_back(w, detail)` (from P31's `_dry_run_failed`) sends a real run that cannot start back to the build with the failure `[\"real_run_setup\", detail]` and no row (P28's repeat stop applies). A run never ends \"Done:\" while a required real run has not passed (FR-40): `_real_run_open()` lists each planned real run whose checked items, still on the checklist, no real run passed (\"<id>'s real run has not run\", or \"did not pass: <why>\" from `real_run_why`: the mismatch, the evidence or Audit's evidence; in a follow-up the copied row's), and P30's `_goal_done` outcome, `_ship_outcome` and `_chain_blocked` use it (so every chain, deed and run-template ending and the stage gate's \"finish as it is\" name it), and the run's end turns any other \"Done:\" outcome into \"Done with open items: ...\" while it is not empty, straight after the run's loop, before the board tally, the export, the snapshot and the closing system line (the net for every other ending, review R1-2, R2-1), so neither chat, the run summary panel nor `summary.json` says done.; amended in D463 (P48): `_real_run_once` passes the form's runner (`test_runner`) to `real_run`, whose docstring says it runs in the plan's folder; amended in D477 (P59): `_real_run_next` starts no real run while a check could not be run on this computer (`_unchecked`)",
    "P47": "(D462) the real run and the test rerun take the sandbox command from `llm.sandbox_cmd()`: the bundled srt, or J2_SANDBOX_CMD with a warning",
    "P48": "(D463, amended by D466, prompt-changing per D249: two sentences in artifacts/real_run.md, which joins ATOM_RULES only with builder tools on and a form with a test_runner, which no golden scenario has) a real run starts its command in the plan's folder (cwd); every argument after the program that is relative and names a file in the built folder (the arguments sha256 records) becomes its absolute path there, wherever it stands, unless the plan's expect names it; a name that is another file in the plan's folder is not run (D466), and every other argument passes as written; sha256, evidence and the receipt keep the planned command; a folder missing at run time is not run. Its j2.py lines are amendments of P41, P42 and P46 (vendor_j2.py lets no edit split an earlier one); `artifacts/real_run.md` says the command runs with \"folder\" as its working directory and to name the Requester's own input files by absolute path (D466)",
    "P49": "(D464; prompt-changing per D249 in one place, which no golden scenario reaches: P33's Audit call after a real run is also shown the main result's copied, redacted text, all of it or its first 16,384 bytes, and its reply gains `summary`, 3 to 5 plain lines that are stored in the record with `by: audit`; code writes the summary when Audit was not called or wrote none; the record's `status` (passed, partial or failed) is always code's and is stored beside the summary, never inside it) every real run that started, passed or failed, leaves a record of its own, written by Sutra's `engine/runout.py`: `run_output/<receipt id>.json` (schema `run-output/1`: command, folder, times, exit, the last lines of stdout and stderr with their line counts, the files created, changed and deleted with sizes and sha256, `files_truncated`, the limits, the main result, a status and a summary) and the whole copy of the main result, redacted when it is text, up to 5 MB (`run_output/<receipt id>/result/<name>`). The main result is the one created file the plan's `expect.created` names; several are listed and none is picked; a failed run has none. `real_run` hands all it printed to the caller's `capture`; `_real_run_once` reads the folder once before and once after (`runout.snapshot`, the same `{path: sha256}` for P35's diff) and the row gains `id`, `run_output`, `result`, `created`, `changed`, `deleted`, `files_truncated` (`output` stays the last 1,500 characters); a file `expect.created` names that was already there and is written again is the result too, and counts as created for P35's `expect` check (`runout.as_planned`), so a repeated run passes; a run that could not start has an empty `result` and no record; the views' `real_runs` rows carry the keys (`j2_artifacts.RUN_OUTPUT_KEYS`). None of the keys D452 removed comes back",
    "P50": "(D465, prompt-changing per D249: one sentence added to `SCRIPT_NET_RULE`, which the tools builder gets only with builder tools on and a form with a test_runner, which no golden scenario has) a script that reaches the internet uses the proxy settings in its environment and never turns proxies off: under the sandbox a real run reaches its hosts only through them. Its j2.py lines add to the rule after P46's lines (vendor_j2.py lets no edit split an earlier one)",
    "P51": "(D467, SUT-20) the dollar limit is held by code: `J2Run.usd` is a `run_budget.RunBudget` that `llm.ask` asks before EVERY model call (helper calls included), so `usd_used` counts the planner, judge, reviewer, summary and template calls too. `llm.BudgetReached` (a BaseException: no failed-call path takes it) ends the turn: `_budget_stop` writes a `budget_stop` receipt and event and asks, with no model call, `_budget_ask`; `_budget_answer` raises the limit only on an option's number or a stated amount (`stated_usd`) and takes the stopped turn again, or stops. P26's check between turns is gone; its dollar questions are read by code with no model call (`_usd_answer`; the limit's is asked with none too): a pick, a stated amount, a plain no, the ruling card's own OK, anything else asked again; a stopped builder still goes through the outside write check; a real run whose Audit call was refused is judged after a raise; the snapshot gains `usd` and `paused.budget_stop`; a stop's receipt is no check in `j2_artifacts.py`",
    "P52": "(D468, prompt-changing per D249, only on a repeat, when every workflow is held, while a part is left unbuilt, for a proposal judged late, or while Decide for me is on, which no golden scenario has) a repeated hold or rejection changes something. Coordination names a hold's fields and the exact edit (`_hold_problems`, asked only when everything is held); the same line of work held twice for the same field and check goes to Identity, which takes that edit, makes its own or leads to one question to the Requester, and held again it is left unbuilt (`_settle_holds`, `_park`), named in every ending (`_parked_lines`); no hold is lifted. A repeated rejection of the same line of work that is not about money or scope is decided by Identity (`_fix_rejected`, `_decide_edit`) and checked again by the validator; the same work is not resubmitted (`_drop_identical`). An edit never loosens a check (`edit_fields`, `kept_checks`). Decide for me answers only a question its asker calls a detail (`ABOUT`). A real run's folder problem names its own field. The late judge's improvement is given the proposal's work atoms and why it was held (`_late_context`) and the plan as it stands (`_plan_now`). Some lines amend P22, P24, P26, P31, P35 and P46 in place.",
    "P54": "(D470, prompt-changing per D249: Identity's intake and answer formats, the planner's format and type text, and, only when a real run checks an item with a check of its own, Audit's reading of it and the planned-real-run note) run blockers. A check's target: `TARGET_NEEDS`, `target_ok` and `repaired_checks` beside `check_problems`; `_item_check_gate` runs the repaired check when the recorded one does not pass, and a check no build could pass as written leaves Audit's pass as PASS_WITH_WARNING (`_target_warning`); `_item_checks_from` repairs and `_stamp_check` refuses one at the charter; a check that raises did not run. A removed stage: `drop_stages` in Identity's two replies (`_removable`, `_stage_fmt`, `_hear_stages`), one `_drop_stages` (with `_stage_needs`) for them and for `_stage_decision`, `_stage_opts` for the question asked again, `site_tag` as the file prefix, the archived stage's `workflows` (an earlier stage's are put aside in a follow-up), and `_auto_reuse_pick` keeps what was left out. Sends: `sends` in the planner's plan, read in `_deliverables`; `detect_deeds` is the offline mock's. Real runs: `_register` and `_cover_conflict` do not count a done workflow; `_real_rows` and `_real_run_receipt` (the latest row decides) replace `real_run_item_ok`; `_own_check`; `_real_run_finding` and `_item_from_finding` (an open finding becomes the item). refused work goes to the validator again when an audit has the finding it lacked (`_sig_finding`). A receipt that failed with no verdict of Audit's writes its row NEEDS_REVISION, never FAIL, and `all_pass` follows the rows. Lines inside P22, P30, P31, P33, P46, P51 and P52 text are changed in those edits",
    "P55": "(D471) a real run that did not pass, was not judged or has not run in a stage that is not the last is named in the run's outcome: `_next_stage` keeps `_real_run_open()` with the archived stage's `blocked` lines, before `_begin_stage` empties the workflows; `_chain_blocked` names a line once and the net for every \"Done:\" ending reads `_stage_blocked` too and ends in one full stop (one line each inside P30's and P46's text); the chat line at a stage's end says \"is workable: every check passes\" only when `_real_run_open()` is empty, else \"has open items: \" with its lines; amended in D477 (P59): the stage's line and its archived blocked lines also name what could not be checked (`_unchecked`)",
    "P56": "(D472) documents come from the judged plan: a type of a templated form is not offered to the planner, the start page (a host's own output stays) or a new type; the deliverables planner names one product plus documents [{file, why}] and sends; `_plan_stages` builds no document chain (the product is the run output, a second product is named and left out, a document-only brief without builder tools stops, a send follows the product), the charter's realization plan writes each named document once (`writes`, `document_faults`), Identity records an item per named document, a send reads the newest named document; the notes folder form and the stock `documents` type; every passed workflow output is a line of workflow_artifacts.jsonl and, with J2_LIBRARY_DIR, a version in the shared library (Sutra's artifact_store); artifacts.json rows name their workflow, stage, zone and writes; prompts no longer name PRD, HLD or LLD (adaptation.md, stages.json, judge T1 and D1)",
    "P57": "(D474; no model prompt changes) a `requirements.txt` that names no package (blank lines and comments only, or an empty file) starts no install: `_env_install` calls the new `_env_skip`, which writes one `env_install` row to receipts.jsonl (`type`, `workflow`, `requirements_sha256`, `packages` `[]`, `ok` true, `exit` null, `evidence`, `t`, `by`) and one `env_install` event, once per content of the file in a run (`env_why`), and posts nothing in the chat. Its `_env_install` lines amend P42's text in place (vendor_j2.py lets no edit split an earlier one); the guard itself, `plan()` giving None for such a file, is in Sutra's own `engine/runenv.py`",
    "P58": "(D476, prompt-changing per D249, only when Audit's input is over the limit, which no golden scenario reaches) a cut of Audit's input is never silent. `_audit_doc` ends its prompt with `_audit_text(doc, crit)` in place of `doc[:SITE_LIMIT]`: a text within `SITE_LIMIT` is sent exactly as before, with nothing else done. Over it, a folder whose files still rebuild the stored text is packed by `pack_files`: whole files, first the ones the audited items' `file-exists` and `test-passed` checks name (the `target` as `target_ok` accepts it, nothing else is read), then the rest in path order, then the first part of the first text file left out; a document, or a folder that changed since the version was published, gets its first `SITE_LIMIT` characters. Either way code puts a note before the text (\"NOT ALL OF IT IS BELOW (said by code)\": the total, the limit, the file cut and each file not received with its size, at most 200 names and 8,000 characters of them, then \"+N more files\", and the rule to judge only what was received, to file BLOCKED_BY_EVIDENCE for an item that needs a missing file, no NEEDS_REVISION about text not received, and to say it in `read`), appends one row to `input_cuts.json` (`call`, `function` \"audit\", `version`, `mode` \"packed\" or \"fallback\", `input`, `kept`, `chars`, `files`, `cut` `[{file, kept, chars}]`, `not_received` `[{file, chars}]`; the rows already in the file are read back first and kept), writes one `input_cut` event and posts one system warning in the chat (at most 10 names, then \"+N more files\"). An `item_checks` that is not a dict names no file first, and an `input_cuts.json` that is not a list counts as no earlier rows; neither raises. `_out_text` now joins the new `_out_files` (the same walk, moved, so the stored text and the file list come from one place). The reply format, `SITE_LIMIT`, `_capped`, `_audit_site`, the builder prompts and every verdict are unchanged; no model call is added; amended in D583 (P105): the test file the charter names for the folder's own test condition is also one of the files sent first",
    "P59": "(D477; amends D433; prompt-changing per D249 only in a run where a check did not run or a page's render check is not available, which no golden scenario reaches) a check that did not run is not a failed build. Code writes its cause where the result is made (`sandbox_rerun`, `_run_item_check`, refined for an environment by the new `_rerun_cause` from the plan's fields and the latest `env_install` receipt) into the audit's open `mechanical` object: `not_run`, a map from the row's id (`F-n`) or the condition's id to `{cause[, exit]}`; a folder condition's entry waits on the run object (`cond_not_run`) until `_turn_audit` builds the audit. One table (`NOT_RUN`: cause code to class and reason) and one reader (`not_run(audit, x)`; `unchecked` is its machine class) give the labels: `_item_status` and `_gap_rows` say `could not be checked: <reason>` (machine) or `check could not run because <reason>` (build), `gap_kind` and `still` know both by their start, `gap_list` adds one closing line for the machine class, `check_summary` lists such rows after `Could not be checked:`, and `workable()` writes the status into the line (`workable(audit, machine=False)` leaves the machine class out; `fnodes/registry.py` mirrors the lines). \"Leave out\" is not offered for a machine-class item. The lines inside P30 and P42 are amended in place. The flow: a machine-class row or condition is left out of `failure_signature` (a build-class one is in it by its cause code), of Adaptation's OPEN AUDIT FINDINGS and of the hand-off's \"Not workable yet\" (with the line of a render check that did not run), and `_learn` takes no lesson from a row whose check did not run. When every open line is the machine's, `_identity_audit` ends the run at once through `_goal_done`: one system line, no Identity, Adaptation or Audit call, no real run (`_real_run_next`), the outcome \"Done with open items\" naming each item with its status, no playbook, and a milestone email whose subject and body say \"with open items\". The lines inside P28, P29, P46 and P55 are amended in place",
    "P60": "(D478, prompt-changing per D249 only for a charter that holds a fact field, which no golden scenario's charter does: the recorders give the same goldens) the charter's facts reach the planner and the judge word for word. `charter_text` lists `facts`, `exact_facts` (with the item number) and `confirmed_facts`, one fact per line under its own heading, and lists `to_be_confirmed` one per line under a heading that says the Requester has not confirmed them. `OPEN_INPUTS` is as before",
    "P61": "(D479, prompt-changing per D249 only when the plan holds an open fact with a handling, which no golden scenario's plan does) the plan's assumptions reach Audit. `_plan_assumptions` gives the `open_facts` of the plan in realization.json that have a handling; `_audit_doc` lists them word for word under PLAN ASSUMPTIONS and its reply format gains `assumption_differences` ([{fact, built}]). `_assumption_differences` keeps a row only for a fact the plan listed and with `built` said, takes `assumed` from the plan, saves the list in the audit (`assumption_differences`) and says each one in the chat as a warning. A difference alone fails no item. A run with no such open fact has the same prompt, format and audit as before",
    "P62": "(D480, prompt-changing per D249 only when the plan's judge passed a workflow with a gap named, or a proposal judged late has a done workflow in its stage) a gap the judge named in a passed workflow is said, and a late proposal reads its stage's done work (bugs B6 and B7). `_known_gaps` gives every workflow of realization.json's scores at or above the gate with `missing` rows, in the judge's words; `_realization_plan` says each one in the chat as a warning, `_place_wf` keeps them on the workflow (`known_gaps`) and `_audit_doc` lists them under KNOWN GAPS. `_late_judge` sets the spec's `inputs_from` by `_stage_inputs`: what the proposal lists plus every done workflow of its stage (by the plan's name), but for one that reads it in the plan. Nothing is guessed from a test file's imports",
    "P63": "(D481, prompt-changing per D249 only after the judge holds a proposal back on inputs, which no golden scenario reaches) producing workflows first. The judge's rejection on inputs adds `INPUTS_FIRST` to the validator's reason (propose a workflow that makes each missing input, then this one again with dependencies naming them); `_late_judge` does not improve such a proposal in place; `_gate_rejected` keeps its dependencies in `lacks_inputs`, and until it registers, the same line of work sent back with no new dependency is refused unjudged (`_inputs_first`, key `inputs_first`). `_made_rows` gives the judge a row for each workflow the proposal depends on that the plan never had (in the batch or registered), and adds it to the spec's `inputs_from`: before it the judge saw only the plan's names, so a producing workflow could never count. A new stage starts with none",
    "P64": "(D482; amends D431 and D468 for the judge's rejection only) the judge's rejections count toward the same failure twice. The key of a judge rejection is (`judge`, the weakest check, the plan's name of the workflow); `_gate_rejected` counts each key over the stage, in a row or not, and the second puts the rejection in `repeat_rejected` with the judge's own words, so `_repeat_stop` hands it to Identity as a limit and no third proposal is made; `_fix_rejected` never edits a judge rejection in place. Asked once, the same rejection again is left unbuilt (D468). A new stage starts with no count. Amended by D483: a resend refused as `inputs_first` counts toward the same key; a backstop for renames: the third judge rejection of the stage with the same weakest check, whatever the names (key `judge`, weakest, `gate_any`), is asked too; one question per workflow; Identity's reason drops \"in a row\" when the rejections were not consecutive (`repeat_apart`)",
    "P65": "(D484; no model prompt changes) a real run's folder (or a folder it reads) is named when the brief, the charter or the Requester's answers name it whole, or name a path whose folder it directly is (`real_run_named`, from `named_paths`: the absolute or ~ paths a text names whole). Never a folder further up; /, the home folder, the repo and the run folder stay refused by the next rule",
    "P66": "(D485, prompt-changing per D249 only for a brief that names an absolute or ~ path, which no golden scenario's brief does) every absolute or ~ path of the brief becomes a charter fact word for word, `{\"fact\": path, \"kind\": \"path\"}`, after Identity's own (`_path_facts`, at intake); `_fact_problems` and the doc builder's charter facts read a fact object by its `fact`",
    "P67": "(D486; no model prompt changes) a facts-present name the build has is no invented fact: `_item_rules` carries `built` (`_built_names`: every file under the output folder by its path and its text, and every done workflow's outputs, squashed), and `check_problems` accepts a code name or a relative path found there as a whole word",
    "P68": "(D487; no model prompt changes) paths with spaces and the team's working folder. `named_paths` (P65) also finds a quoted path and a path with spaces that runs to a known file extension or the end of its line (`spaced_paths`; unquoted, a path whose text goes on as a sentence is none, and a last part with a space counts only when that path exists), so P65's folder rule and P66's path facts take \"/Users/disha/Documents/Sutra Pro/Pulse_slack_3\". `real_run_named` (P65) also accepts the team's configured working folder and any folder inside it (`work_folder_holds`, from J2_WORK_FOLDER, which the host sets); /, the home folder, the repo and the run folder stay refused by the next rule",
    "P69": "(D488, prompt-changing per D249 only with builder tools on and a form with a `test_runner`, as P46: `REAL_RUN_SEND_RULE` joins `ATOM_RULES` after P46's rule and `SCRIPT_SEND_RULE` follows P46's builder line; reverses D452 for a real run that sends only) a real run that sends never sends without the Requester's yes at run time. A real_run says `sends` (true or false; absent is false); `real_run_send_problems` (key `real_run_sends`) refuses sends: false when its program can post (`send_marks`: a host of `SEND_HOSTS` it lists, or a mark of `SEND_MARKS` in the code built so far) and its command has no --dry-run; `sends` is stored only when true. Before such a real run runs (`_real_run_next`, `_send_held`): a built config that turns sending on (`sends_on_in_configs`) or a program with no --dry-run goes back to the build; else the command runs once with --dry-run, a `send_dry_run` row goes to receipts.jsonl, and Identity shows the counts and recipients of `send_preview.json` (never a message's text) and asks (pause `send_approval`, in `AUTO_ASK`: never Decide for me); a yes runs the command as planned once (`_real_run_once`), a no writes a `real_run` row that did not run, so it never runs and its items stay open (`_send_answer`, `_send_declined`). A real run that only reads keeps D452: no dry run, no question",
    "P70": "(D489, amends D424; no model prompt changes) a project step's own dollars are checked before every call: `STEP_USD` (J2_STEP_USD, which the host sets from the step's dollar cap, D381) is the limit of the run's `RunBudget`, so P51's gate holds every call of the step and pauses the run at it with the raise-or-stop question, while dollar mode (P26) stays off: the step's credits stay its slice (D320, J2_BUDGET and J2_BUDGET_CAP) and run out on their own question, whichever comes first; `_usd_metrics` reports the step's dollars",
    "P80": "(D502, amends D452 and D488; prompt-changing per D249 in three places, each only with a form that has a `test_runner`: `REAL_DATA_RULE` and the finding field `needs_real_data` in Audit's document check, `DRY_RUN_JUDGE_LINE` in P33's Audit call for a dry run only, `SCRIPT_DRY_RUN_RULE` after P69's builder line) a real-data dry run before a real run: `_real_run_next` runs `_real_data_held` before P69's send question. The program runs once per build with `--dry-run` on the real data: its keys and settings, its folder copied into `dry_run/<workflow>/work`, the plan's hosts less those that only send, and the in-process guard (`dry_run_guard/`, Sutra's own) with the write calls of `dry_run_writes.json` on its PYTHONPATH (`real_run(..., guard=)`). One question a run (`read_approval`, in `AUTO_ASK`), kept as a receipt row and reused while it covers the hosts and key files. The record is P49's with `dry_run: true`, the row `real_data_dry_run`, listed in the groups' `real_runs` (`j2_artifacts.py`). Back to the build: no `--dry-run`, a refused write call, a dry run that did not pass, Audit's NEEDS_REVISION, a sender with no send_preview.json. P69 runs no dry run of its own and reads the preview of this one; with none on the build nothing is sent. An item Audit marks `needs_real_data` is NEEDS_REVISION unless a planned real run checks it (`_real_data_gate`)",
    "P81": "(D503, prompt-changing per D249: the deliverables plan's format) the deliverables planner says `named` (false when the brief does not say clearly what is delivered) and `alternatives`; `_deliverable_ask` then has Identity ask the Requester once (pause `deliverable`, the likely choice first, Decide for me may pick it) before the charter, the answer reuses the plan (`_deliverable_kept`, deliverables.json) and the pick becomes the one deliverable and a charter fact (`_code_facts`, kind `deliverable`, which `_fact_problems` does not source). A start-page choice asks nothing.",
    "P82": "(D504; no model prompt changes offline) code records this computer at intake as charter facts of kind `host` (`host_facts`: the system, the Python built programs run with from `runenv.interpreter`, the schedulers from `host_schedulers`; live runs only), and a workflow that uses a scheduler or tool it does not have is a plan fault (`j2_realization.host_faults` in `plan_faults`) and is held back as the judge holds one (`_host_judge` after `_late_judge`, weakest `host`).",
    "P83": "(D507, prompt-changing per D249: Identity's reply to a Requester's answer) Identity's reply says `wait` when the Requester says something they do is still going (a run still running): code posts Identity's words to them, nobody takes a turn, and the run pauses (`wait`, no question) until their next message or `WAIT_MINUTES` (J2_WAIT_MINUTES, 60; off offline): the host's tick calls `wake`, which hands Identity a code line that nothing came (`woke`, read by `_run`).",
    "P84": "(D508; no model prompt changes) a question still open after `REMIND_MINUTES` (J2_REMIND_MINUTES, 60; off offline) is reminded once (`wake`); a fact question (J2.g) also lets the run go on with the work that does not need the answer, once per question (Identity hears \"not yet\", so the facts stay to be confirmed and their items open); any other question keeps waiting.",
    "P85": "(D509; no model prompt changes) Priority's GRANT over the budget left (that the dollars left do not fund) is no longer treated as REFUSE: code says what it needs and what is left and Identity asks the Requester at once to raise the budget or stop (`_over_budget`: a limit with `budget_needed`, resumed at Priority with the same proposal).",
    "P86": "(D510; no model prompt changes) several questions in one message keep each question whole, on its own numbered line, with its question mark; they were cut at the end and joined with \";\".",
    "P87": "(D457, D458, D461, D472 and the Pulse run audit fixes of 27 Nov 2026, written down in D588; prompt-changing per D249 for the PRD template only, the rest are new types or code that asks the model nothing new) the edits that were made to the vendored tree by hand, outside this table, now overlay edits and Sutra's own files: the PRD's eleven sections for any product (D457: `conditions/prd.json`, `templates/prd/{builder.md,generic.json,intake.md}`, and the offline builder's text for the other sections in `j2.py`), the agent PRD, HLD and LLD document types (D458: `conditions/agent_{prd,hld,lld}.json`, `templates/agent_{prd,hld,lld}/` and their entries in `artifacts/types.json`; in `j2.py` `template_agent_output` and `doc_files` (a document's agent output and files read from its own template), a folder built after documents takes its charter and stage goal from them, every earlier document's ids reach a chain condition as `<type>_ids`; the website documents' labels), the notes folder form (D472: `conditions/notes.json`, `templates/notes/`), the Artifacts tab's rows after a resumed run (D461: `j2_artifacts.py`) and the Pulse audit's fixes in `j2.py` (a cut to a few sentences keeps those that say what was not done: `kept_sentences`; the report says who made each budget raise: `raises_words`; a charter folder counts when it holds a file: `charter_folder_has_file`; the mock plan's output lines). A file that J2 does not have is in the second table, \"Sutra's own data files\", at the end, each held to its sha256 by `OWN_FILES` (D591 deleted what this patch made for the document chain again: the PRD's eleven sections, the agent PRD, HLD and LLD and the code that read them, `template_agent_output`, `doc_files`, the chain ids; see P137 and P138. The notes form, the resumed run's rows and the Pulse audit fixes stay)",
    "P89": "(D558, prompt-changing per D249: Adaptation's reply format gains check and check_reason, and adaptation.md says what they mean) every workflow with a certainty zone states how it runs (model, effort, backup, template, skills, reason) from its zone and its check; the validator refuses check \"code\" without a test check; a builder call takes its model and effort from it, the backup after two failed check runs; neither how nor check_fails is put into an agent's state. Code: `model_choice` (Sutra's own module) is imported; `WF_FMT` asks for `check` and `check_reason`; `_check_signals` and `_check_problem` join `_atoms_checked`'s problems (one retry, then dropped, as before); `_register` stores `how` after `_place_wf` (`model_choice.how`, tools from `_general()`); `_how_pick` gives `J2Run.call` the provider, model and effort of a `W-n` builder call, sent through P7's `_ask` (every other call keeps effort low or high and sends no provider or model); `_run_checks` counts `check_fails` on a workflow with a how whose check run failed; `HOW_KEYS` are dropped from `_wfs_state`, from Priority's envelope-check text and from the detail of a HOLD dispute, the three places a registered workflow is put whole into a prompt",
    "P91": "(D560; no model prompt changes) an item Audit files BLOCKED_BY_EVIDENCE with `needs_real_data` while a planned real run is still to come waits for it with the items it checks (`_real_data_waits`, in `after_real_run`), so the real run can start; once no real run is to come, those items stop waiting and Audit judges the work again on the real runs' output (`_real_data_recheck`).",
    "P92": "(D561, prompt-changing per D249: one sentence in `artifacts/real_run.md`, which joins ATOM_RULES only with builder tools on and a form with a test_runner, which no golden scenario has) the folder a program was built in is read-only when it runs for real or dry: the sandbox writes only the plan's folder. The planner is told to take each output path from that folder or the arguments, never from the script's own location; and a run that exited non-zero after a write was refused inside the built folder says so in its evidence (`built_folder_write`: \"could not write <path>: the folder it was built in is read-only when it runs; write under its working directory\") in place of the program's last line, which the evidence cut at 160 characters.",
    "P93": "(D562, prompt-changing per D249 only when the product folder holds files) Adaptation, Coordination and the plan judge of a late proposal read the product folder's files as code lists them (`product_files_text`: paths from inside the folder and sizes, never text; hidden folders, node_modules, __pycache__ and virtual environments skipped; at most 300, then how many more); for the judge (through the goal it is given, `product_files`) a file listed there counts for I1: already there, not made by a listed workflow, unless the plan changes it and no workflow in inputs_from makes the new version.",
    "P94": "(D563, prompt-changing per D249 only when a waiting workflow names a failed one) a dependency only failed or superseded workflows carry never becomes done, so it no longer blocks: `_schedule_rows` gives it as `failed_dependencies` (only on a row that has one) instead of in `waits_for`, and Coordination's header says what that key means only when some row has it.",
    "P95": "(D565; no model prompt changes) the row of a one-shot call that kept its Claude session (`llm.kept_session`: the five function agents' turns, the planner and the judge, with the engine setting `keep_sessions` on) carries `tools: {cwd, session}`, the two keys of a builder's row that the transcript route reads; a call that kept none has no `tools`, as before.",
    "P96": "(D571; no model prompt changes) a sandboxed program is launched by `llm.sandbox_launch`: the real run (`real_run`) and the test rerun (`sandbox_rerun`) no longer build the `-c` string and the environment themselves (amends P41, P42 and P47). macOS and Linux get exactly the string and environment they always had (`env NAME=value` inside the shlex-joined `-c`); on Windows srt gives the program no environment and cmd.exe reads the string, so argv and environment travel in a sidecar file that `winwrap.py` reads and the string holds only quoted paths (P41's old ponytail comment about Windows is gone). A launch refused for a path cmd.exe would read as a command, and a sandbox that could not start (`llm.launch_failure`: the stand-in's or the wrapper's own exit status with its own line, or srt-win's own refusal), are \"not run\": the real run says `not run: ...`, the test rerun is `not_run: could_not_start` (machine class, P59), and `_env_install` posts the evidence once and does not send the builder to fix requirements.txt (the ticket untested-not-failing/ticket-sandbox-cannot-start).",
    "P97": "(D571; no model prompt changes) on Windows a planned real run starts only in a ready sandbox: `_real_run_next` asks `llm.real_run_refusal()` before anything else and, when it answers (live, J2_SANDBOX not 0 on purpose, the sandbox not ready), files the run as not run through `_dry_run_refused` with the plain-words reason, which names the setup button and J2_SANDBOX=0. Reverses D452's assumption A-1 for Windows only; macOS and Linux are unchanged (`real_run_refusal` is \"\" there).",
    "P98": "(D572; no model prompt changes) a type is complete or it is not made, and a saved one that is not is mended: `BORROW` (workflow, cost, conditions, rubric, done, intake, charter_format) are the parts a type must carry and a form like the page form leaves to the type, so `create` (and `create_problems`, which the plan judge reads) copies each the form lacks from the first complete type of that form in types.json (website, for a page) and proves the finished entry with a throwaway `load` (`_check`, which `load` now is, on a candidate `_merged` takes) before anything is written, refusing with the plain reason when it cannot load; `load` counts an empty object as a missing part, and names a key inside cost and workflow that is read later without a default (`_gaps`: cost.card, cost.parts, cost.item_parts, workflow.template, workflow.refs) and the file; `_read_types` mends the saved local types first (`_mend`): one that lacks parts is filled in the same way and the store is rewritten once (the store lock, a temp file and a replace; `_Lock` is P17's lock as a `with`), one whose form types.json does not have, or with no complete type of its form to copy from, is refused with the reason and left as it is, types.json is never written; each mend is a note `take_repairs` hands to the run that meets it, which says it once (`_deliverables`: a system line and the event `type_repaired`); `recorded` gives a type of a form without a workflow the donor's, so `j2_artifacts.rows` (which reads `workflow.refs`) opens the run",
    "P104": "(D583, bug B-0008; prompt-changing per D249 only for a folder or document run whose charter holds an item that names JavaScript errors, which no golden scenario has) the no-errors gate is a page's: the charter intake rewrites an item that names JavaScript errors into `GATE_TEXT` and gives it the render check only when the output is a page. A folder or a document has no render check (`_turn_audit` gives it none), so such an item could never pass, its text spoke of a page, and Identity's own check for it (a test file, for a review page) was replaced by one that cannot run; now the item keeps Identity's words and its check. A charter made before this change keeps its gate item in a reopened folder run",
    "P105": "(D583, bug B-0008; prompt-changing per D249 only when Audit's input is over the limit, which no golden scenario reaches) the test file the charter names is among the files Audit gets first when its input is over the limit: `charter_test` reads it as `_folder_condition` reads it for the folder's test condition (the first entry of the charter field that condition names), and `_audit_text` adds it to the files the item checks name, so the test that code reruns, and that the form's rubric asks Audit about, is no longer sent last in path order behind every other file. Its one call amends P58's text in place; nothing else of P58 changes",
    "P106": "(D593, SUT-58; no model prompt changes) a planned real run whose form's runner is a python may start with any python (`python`, `python3`, `python3.11`, a path to one: P80's `is_python`), as `run_command` already swaps any of them for the built folder's environment python; before, only the runner's own word passed, so a brief that asked for `python3.11` was refused at the start. A python that is not the runner's word must be on this computer (`program_here`: `shutil.which` for a bare name, or an absolute path to an executable file, either one resolving to a name P80 calls a python; a relative path with a folder is refused), else the real run is refused naming it. Any other runner is compared word for word, as before",
    "P107": "(D594, SUT-57; prompt-changing per D249 for the tools builder only, which no golden scenario calls) a tools builder's reply carries `blocked` (a boolean: only `true` counts, never a word) and `blocked_reason` (what stops it, such as a tool or an access it lacks; a stand-in line when true without one). A blocked builder is never done, however its file checks went: it gets no retry (the builder says one cannot help), and the workflow is left unbuilt with the builder's reason (`_park`, which now also takes a running workflow and keeps its charge, its calls being spent): the Requester is told, what waits for it is left unbuilt with a named reason instead of held, and every ending lists both. Before, W-8 and W-18 of Pulse_slack_11 said their goal was not met, wrote a placeholder their checks passed, and were marked done",
    "P108": "(D595, SUT-58; no model prompt changes) after a registration that registered something, an agreed proposal the validator rejected for a fault a resend can fix (a rule outside the engine's `NOT_EDITABLE`: not Priority's refusal, the budget, a COUNTER's limit, a parked dependency or a price rule; a `dependency_refused` row is read by the rule that refused what it depends on, `rule_root` of D601, so a dependent of a refused-by-budget row is not sent back either) whose done-when items (its covers and its real run's checks) no live workflow covers goes back to Adaptation at once as a plan gap naming the items and the rejection (`_uncovered_refused`), once per item per cycle; a registration that registered nothing marks its items too, since it goes to Adaptation anyway. Before, only a document's unwritten sections went back, so Pulse_slack_11's 'Build daily digest' waited for Audit with 12 credits left",
    "P113": "(D596, SUT-59; prompt-changing per D249 only for a charter with a real-run item, which no golden scenario has) a real-run item is code's: `real_run_items(goal)` (j2_realization.py) names the active done-when items whose `item_checks` type is `real-run`, by charter number, and gives `{}` for a charter without item checks. `plan_faults` counts them like deferred items (no R1, no R2: the plan needs no workflow for them); `judge_spec` and `question_spec` take `skip` and ask no K question for them (`Session.judge` passes them); `judge_task` adds one paragraph, REAL-RUN ITEMS, that says code runs them and that they count toward no workflow's S1, S2 or delivery, and is byte-identical to before when the charter has none. `j2.py`: `_real_run_positions` (the charter's real-run items and those a registered workflow's real run checks, as current positions) and `_late_judge` drops them from the row's `delivers`",
    "P114": "(D596, SUT-59; prompt-changing per D249 for every run: Adaptation's system prompt is `adaptation.md`, so the seven prompt goldens hold its new digest) the prompts say the same as P113: `confidence-judge.md` gets one bullet, \"Real-run items are code's\" (REAL-RUN ITEMS count toward no S1, S2, K question or delivery), and the size row of `adaptation.md` ends its remedy with \"Never split a real-run item off from the builder: code runs it, no workflow does.\"",
    "P115": "(D597, SUT-57; prompt-changing per D249 only for the post-run reviewer, whose input is the run summary: one new key, `built_waiting_real_run`, 7 tokens, in the golden event file; the flag itself is hidden from every agent's state by `_wfs_state`) a workflow with a planned real run stays `done` in the engine (`_real_run_next` and `_ask_read` look for that), but code stamps `awaiting_real_run` on every row of this stage that has a `real_run`: true while the row is `done` and `_real_run_passed` is false (its last receipt row ran, exited 0, was judged, every Audit verdict in it is PASS, and `real_run_why` holds nothing for it; `_ran_real_run` is only \"a row exists\", which a refused or failed run writes too). `save(\"workflows.json\")` stamps it, the run-end net in `_run` saves a cleared flag, `_metrics` counts the workflow as `built_waiting_real_run` and no longer in `done`, `j2_studio.parts` carries `awaiting_real_run` (true only on a `done` last workflow).",
    "P117": "(D598, SUT-56; prompt-changing per D249 only after a build whose last checks failed, because the agents read the chat: the tag `[checks_failed: <atoms>]` follows the builder's words, and a build with failed checks also posts one more chat line (humans_only, which no agent reads), so every later prompt of that run changes (the tag, and the message ids shift by one) and the prompt goldens that have such a build were re-recorded; no system prompt changes, and `checks_failed` is hidden from every agent's state of the workflows) a build whose last checks failed is still `done` (about 40 readers) but says so. After the last `_run_checks` of a build, the three builder tails (the page `_build_workflow`, the file `_run_artifact`, the folder `_run_tools`) call `_built_line`: a non-empty failed list sets `checks_failed` on the row (the sorted atom ids), an empty one clears an earlier list, and the chat line the agents read is \"@Coordination <what it built> [checks_failed: <atoms>]\" (the builder's words and the row's own list, no sentence in one language), while a separate humans_only line \"<id> was built, but its checks failed: <atoms>.\" tells the Requester (the `human_output` kept in the message is still the builder's own). Only the final checked build counts: a build whose first attempt failed and a later one passed has no list. `_adaptation_atom_failed` removes an atom from the list when Adaptation's CHECK_WRONG makes it pass. `j2_studio.parts` carries `checks_failed` (true only on a part whose last workflow is `done` with a list)",
    "P118": "(D598, SUT-56; no model prompt changes) the map's existing `done_unchecked` (\"done · checks did not pass\") also follows `checks_failed`: `_unchecked` and `_status` take `failed` (the workflows set to done whose row lists failed checks) and count them like an atom that did not pass, and `build` computes it from the rows and passes it on. The map's own payload gets no new key (its shape is closed); `host/publisher.py` reads `checks_failed` from the snapshot's rows. No state and no label is added",
    "P119": "(D599, bug SUT-63; no model prompt changes: it only changes an item over 600 characters, which no golden scenario has) a done-when item is at most the library's limit (`goal.MAX_ITEM_CHARS`, 600 today), once, where it enters the run. `cap_item`/`cap_items` (module level, beside `as_int`) cut an item longer than `ITEM_MAX` (imported from `goal.MAX_ITEM_CHARS`, which `RegisteredWorkflow.covers_text` also uses: one constant) at a word, ending in an ellipsis, and keep a cut item distinct from every other item; the charter intake applies it to Identity's `done_when` right after the empty items are dropped (one `item_capped` event), `_item_from_finding` caps the finding's criterion before it becomes an item, and `_real_run_finding` compares the capped text with the charter's items so one finding is never added twice. Charter, goal.json, charter_items, item_checks, covers_text and purpose then hold the same text and the records gate stops warning \"covers_text.N: String should have at most 600 characters\". An item of 600 characters or less is untouched",
    "P123": "(D601, bug SUT-60; no model prompt changes) a proposal that depends on one the same call refuses is refused with it. `deps_first` puts each row of the batch after the rows of the batch it names in `dependencies` (id or name; the batch's own order otherwise, so registration order and the ids that follow it stay as they were); `_register` walks the batch by position, notes the rejection each row got by that position (`_note_refusal`, so a row is never found by its display name) and, before the reason chain, asks `_refused_in` for the dependencies that name an earlier row of this batch and no workflow of the run (a row that registered is a workflow of the run, so the one left is a row that was refused). The reason chain and `key_rules` gain one test at the same place, after every rule about the row itself and before `underpriced` (so a row with a defect of its own, money and scope included, keeps saying so): reason `it depends on 'X', which was refused in this same proposal (X's reason, whole); ...`, key `('dependency_refused', <the rule that refused X>)`. The key is in `BATCH_RULES` (the same row sent again unchanged is not left out while the proposal beside it has changed), and a repeated rejection lets Identity edit the row's `dependencies` (`REJECT_FIELDS`). Which rules are about money or scope (`NOT_EDITABLE`) and which read the rest of the proposal (`BATCH_RULES`) are flags of one table, `REJECT_RULES`, and a test checks that every rule of the validator is a row of it. Whether a row was refused for its own audit role, or for money, is read from the rejection's key (`rule_root`), never from the words of its reason",
    "P124": "(D601, bug SUT-60; prompt-changing per D249 only when a waiting workflow names work this run will not build, which no golden scenario has) a workflow whose dependency this run will not build is held by code and goes to the Requester's one question or the park, at its first hold. `_dead_deps(w)` names the dependencies that are a proposal the validator refused (known by the id or name it stated itself, recorded when the validator refused it (`refused_idents`), and in no workflow of the run: `refused`), a workflow Priority left `unfunded` (the budget cannot pay for it) or a send that was `skipped`, when no workflow of that name is registered, held, running, done or left unbuilt on purpose (`_park`); a failed one stays P94's (D563). `_schedule_rows` takes them out of `waits_for` and `unknown_dependencies` and reports them as `dead_dependencies` (name to why; the key is there only when a row has one), Coordination's prompt says what the key means only then, and `_turn_coordination` holds such a workflow itself (`_dead_plain`: `it needs u, which was skipped`) when Coordination did not, so it is never scheduled to build without its input and never waits on a name that cannot finish; a hold lifted in a settled conflict stays lifted. `_settle_holds` counts a hold on one as held again (no first Adaptation bounce), skips Identity's edit (because `_dead_deps` is not empty, whatever `HOLD_FIELDS` lists) and goes straight to the one Requester question, whose first option leaves the part unbuilt, or to the park; the plain words are `DEAD_WHY`, and `_hold_problems` does not ask Coordination for fields about it",
    "P125": "(D602, SUT-62; prompt-changing per D249 only when Audit's input is over 150,000 characters, which no golden scenario reaches) Audit of a folder or a document reads up to the room its model has: `_audit_text` takes its limit from the new `_audit_limit(rest)` (`llm.audit_limit`: `max(min(SITE_LIMIT, room), min(ceiling, room - rest))`, room the smallest window of the models the router's plan for the Audit call lists, less the reply's reserve, at the declared characters per token, the window from the provider's catalog first; `rest` is measured and `ceiling` derived, see D602; a window with no room for the reply gives `SITE_LIMIT`; mock mode or no port: `SITE_LIMIT`) instead of `SITE_LIMIT`. A text within `SITE_LIMIT` returns before the limit is asked for, so nothing that fitted changes. `_audit_doc` sends its call through the new `_audit_call`, which counts the prompt's own prefix and `rest_chars` (set in `call` per function, for every call that is not a builder's: what it sent besides its task; Audit's own last measure, else the last call's) as `rest`. The packing, the note, `input_cuts.json`, the event and the warning are P58's and P105's and only their number follows the limit. `SITE_LIMIT` itself and every other reader of it (`_audit_site`, the builders' whole-file views and warning) are unchanged. Amends P58's `_audit_text` by overlay",
    "P130": "(D611, SUT-64; no model prompt changes) `atom_status`: a failed atom is `verify_failed` only when its workflow is not running and is not a queued (`registered`) or `held` workflow of a live run, or when its attempts are used up, or the run has ended; a failed try of a workflow that waits for its next one stays `open` (it read `verify_failed` for any workflow that was not running, so the map drew Fault for a queued or held workflow). Mirrored in `library/atom.py` `_view_status`",
    "P135": "(D613, SUT-57; no model prompt changes) a done workflow whose own checks did not pass is not given its real run: `_checks_open(w)` is the ids of its atoms whose status is `failed` or `escalated` (the engine's own states, read live from the atoms, not from D598's `checks_failed` snapshot). `_real_run_next` skips it unless its run already ran and only its Audit call is owed (`real_run_unjudged`, P51), `_ask_read` does not list it (the Requester is never asked to approve reading real data for a run that will not start), and `_real_run_open` says why: \"<id>'s real run has not run: its build's checks did not pass (<atom ids>)\". An atom with no status or whose check could not run is not held here (P59's `_unchecked` stops every real run for those). The check that decides it is released when the atom passes (a CHECK_WRONG that passes, a later build), and a superseded workflow is not `done`, so it never blocks its fix",
    "P136": "(D614, SUT-57; prompt-changing per D249 only for the post-run reviewer, whose input is the run summary: one new key, `built_checks_failed`, in the golden event file) one rule for \"settled\": `j2_studio.UNSETTLED` (`awaiting_real_run`, `checks_failed`) and `flagged(x)`, which works on a workflow row and on a part. `CODE_FLAGS` is that tuple (so a new flag changes the strip from every agent's state, the summary and the counters together). `_metrics` counts `done` as done and not flagged, keeps `built_waiting_real_run` and adds `built_checks_failed`; `j2_studio.build` and `record` count a part as done only when it is not flagged. Before, the summary left out only the real-run flag and the part counters left out neither, so \"N of M parts built\" and the summary disagreed",
    "P137": '(D591; prompt-changing per D249 in one place only, the website template\'s rule N8, which is P138\'s: the goldens of a page run are otherwise unchanged) the document chain is deleted. Documents were stages (the PRD, then the HLD, then the LLD, each written from the one before) until P56 (D472) made a document a file the plan writes inside the product; D591 removes what the chain still held. j2.py loses the stage code of a document (`stage_goal`, `_begin_stage`, `_stage_needs`, `_stage_artifacts`, `_chain_record`, `_chain_edges`, `_hld_edges`, `_slice_edges`), the parsers of the three documents and their agent outputs (`parse_hld`, `parse_lld`, `doc_agent_output`, `template_agent_output`, `doc_cites`, `doc_files`, `doc_names`, `doc_sections`), the LLD as the page\'s blueprint and its `lld-slice` check (`lld_slice`, `lld_check`, `lld_condition`, `_lld_*`, `_blueprint_plan`, `_revise_lld`), a folder stage built from documents (`_folder_stage_goal`), the board\'s changes to a document and their re-checks (`_board_doc_update`, `_board_propagate`, `_board_tally`, `_recheck_page`, `audits_recheck`), the content door (`J2_ARTIFACT_LIBRARY`: `_route_content`, `_serve_content`, `_save_reuse`) and the mocks of the three documents (`mock_prd_charter`, `mock_hld_section`, `mock_lld_section`, `mock_doc_section`, `mock_form_charter`, `mock_form_section`). What a send needs stays: a send is a stage after the product (`stages = [product] + sends`: `_plan_stages`, `_advance`, `_deed_stage`, `_stage_gate`, `_stage_decision`, `_drop_stages`), and `_advance` starts only a send. The funding question has no "finish as it is" option (only a document chain was offered it), `_reask` has no `clear` and an answer that names no stage still to be made is asked again as unclear. The offline planner names a document only through `J2Run.mock_documents`, which a test sets; no word of a brief picks one (`j2_types.named` still reads the page types). The board\'s answer that asks to change a document says it is not a document of this run. `J2Run.docset`, `docs`, `chain`, `site_tag`, `blueprint` and `lld_revisions` are gone, and so are the `documents`/`content_door` features of `features.py` and `artifact_library` of the settings. `j2_schema.py` loses `CONTENT_EDGES` and `content_edge`, `j2_template_lib.py` the content door\'s implication of auto-reuse and the citation dependency of a run template, `j2_artifacts.py` the `reused_from` of a served section, `j2_types.py` `section_of` and `cites`. A run made before D472 is still read: its records, documents and views open as before (P87\'s and P56\'s readers stay); `rehydrate.py` (Sutra\'s own file) says in plain words that it can no longer be continued.',
    "P138": '(D591; prompt-changing per D249 only for the page runs that use the website template library, which no run without it reaches) the data and the module that went with the chain are not taken from J2 any more: the seven document types (`prd`, `hld`, `lld`, `business_report` and Sutra\'s `agent_prd`, `agent_hld`, `agent_lld`) leave `artifacts/types.json`, their `conditions/` and `templates/` files are excluded from the trees (REMOVED_TYPE_FILES) and `j2_artifact_lib.py` leaves CODE. `types.json` keeps `website`, `documents` and the records and forms; `website` and `documents` name no document in `groups` or `depends_on`. The one rule of the website template that named a deleted type, N8 (`implements` is a section id of the LLD), is removed: with no LLD in a run it could only ever report "not recorded" (`pass: null`), and a rule that names a type that does not exist is refused by the template check. Its result was one of the five rules Audit\'s prompt lists in a template-library run, so that run\'s later prompts changed (`golden/prompts_template_library.json` is recorded again); a page run without the template library, the realization run and the agent answer are byte for byte as before.',
}


# ---- Sutra's own data files (P87, D588) ----------------------------------------------------------------------------------
# Files of the engine's data folders (conditions/, templates/, artifacts/) that J2 does not have: Sutra wrote them, so there is no J2 text to
# derive them from. The script holds each to its sha256: `--check` says one is missing or changed, and no mode writes or removes one. A
# deliberate change to one of them is a new hash here (the report names the found one) and in the second table of VENDORED.md, which this
# script writes from this table.
OWN_PATCH = "P87"
OWN_NOTE = ("Files of the engine's data folders that J2 does not have (P87): Sutra added them by hand, so no J2 path and no J2 sha256. "
            "`tests/engine/test_engine_vendor.py` holds each to its hash and to this list, as it does the table above.")
OWN_FILES = {
    "sutra_app/engine/conditions/notes.json": "cf03aac6be5ba3e1ba99aa3b62a3f10d5927bdd8da3ef7beeaab678768f1d9ee",
    "sutra_app/engine/templates/notes/atom_rules.md": "fde9c60594fa9a7618813d44221ea96bdec6055f831ee96db2d1b7aabe3a4d40",
    "sutra_app/engine/templates/notes/builder.md": "800759c15cf4822227ef5268ba0a4f56cb69a7890c6ec70fe679a4ce1f928bf6",
    "sutra_app/engine/templates/notes/charter.txt": "cb72ae39620b7ed7b9468a73b30328a447d6041ab1b2df1f91a6a0a6c1b6c3b9",
    "sutra_app/engine/templates/notes/intake.md": "5c0176d9b58afc72def9aff26b0cfc008c7e7e9147c3f5a7290bd9d1e4e242b3",
}


@dataclass(frozen=True)
class Pinned:
    """The entry of a file the script cannot derive (one of OWN_FILES): `build` puts it where the bytes of a derived file go, and
    `compare` holds the file to this sha256."""
    sha256: str


# ---- applying edits -----------------------------------------------------------------------------------------------
def apply_edits(text: str, edits, *, name: str = "?"):
    """`text` with every edit applied in order. Each `old` must occur exactly `count` times in the text AS IT IS at that
    point; the same holds for the finished text and every `new` (an edit must not be undone or split by a later one).
    The overlay edits (`Over`, D588) come after all the plain ones: the plain ones are checked against the text they made, then each
    overlay is applied to the text so far (its `old` once) and must still be whole at the end; a patch's line ranges move with every
    overlay. Returns (new text, {patch id: [(first line, last line), ...]})."""
    plain = [e for e in edits if not e.overlay]
    over = [e for e in edits if e.overlay]
    for e in plain:
        found = text.count(e.old)
        if found != e.count:
            raise VendorError(f"{name}: {e.patch} expects its anchor {e.count} time(s), found {found}: {e.old[:90]!r}")
        text = text.replace(e.old, e.new)
    ranges = {}
    for e in plain:
        if text.count(e.new) != e.count:
            raise VendorError(f"{name}: after all edits {e.patch} appears {text.count(e.new)} time(s), not {e.count}: {e.new[:90]!r}")
        start = 0
        for _ in range(e.count):
            at = text.index(e.new, start)
            first = text.count("\n", 0, at) + 1
            ranges.setdefault(e.patch, []).append((first, first + e.new.rstrip("\n").count("\n")))
            start = at + len(e.new)
    spans = [[patch, a, b] for patch, pairs in ranges.items() for a, b in pairs]
    for e in over:
        found = text.count(e.old)
        if e.count != 1 or found != 1:
            raise VendorError(f"{name}: overlay {e.patch} expects its anchor once, found {found} (count {e.count}): {e.old[:90]!r}")
        at = text.index(e.old)
        text = text[:at] + e.new + text[at + len(e.old):]
        # the lines this overlay really changes: what is left of `old` and `new` once their common first and last lines are taken off
        old_lines, new_lines = e.old.split("\n"), e.new.split("\n")
        head = 0
        while head < min(len(old_lines), len(new_lines)) and old_lines[head] == new_lines[head]:
            head += 1
        tail = 0
        while tail < min(len(old_lines), len(new_lines)) - head and old_lines[-1 - tail] == new_lines[-1 - tail]:
            tail += 1
        k = text.count("\n", 0, at) + 1 + head                  # the first changed line, in the text before and after (the lines above it are the same)
        gone, came = len(old_lines) - head - tail, len(new_lines) - head - tail
        delta = came - gone
        if came == 0 and gone > 0:                              # D591: a deletion takes with it the lines of every patch that lay wholly inside it
            spans[:] = [s for s in spans if not (s[1] >= k and s[2] <= k + gone - 1)]
        for s in spans:
            if gone == 0:                                        # `came` lines inserted before line k
                if s[1] >= k:                                    # the span starts at or below the insertion: it moves down
                    s[1] += delta
                    s[2] += delta
                elif s[2] >= k:                                  # the insertion is inside the span: it grows
                    s[2] += delta
            elif s[2] >= k:                                      # lines k .. k + gone - 1 replaced, and the span is not above them
                if s[1] >= k + gone:
                    s[1] += delta
                    s[2] += delta
                else:
                    s[1] = min(s[1], k)
                    s[2] = max(s[2], k + gone - 1) + delta
        spans.append([e.patch, k, k + max(came, 1) - 1])
    for e in over:
        if text.count(e.new) != 1:
            raise VendorError(f"{name}: after all edits overlay {e.patch} appears {text.count(e.new)} time(s), not 1: {e.new[:90]!r}")
    out = {}
    for patch, a, b in spans:
        out.setdefault(patch, []).append((a, b))
    return text, {k: sorted(v) for k, v in out.items()}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---- P15: the one data patch ---------------------------------------------------------------------------------------------
SEED_INDEX = "library/index.json"
HOME_PATH = re.compile(r'"library": "/(?:Users|home)/[^"]*"')        # the pattern only: a literal path would put one into this product (R5)
NOT_RECORDED = '"library": "not recorded"'
HOME_PATHS = 6                                                          # what the pinned seed holds; J2 changing it stops the run


def scrub_seed_index(text: str):
    """P15: (new text, lines). The seed's `library/index.json` records, per development run, the library folder of the J2
    developer's machine (`runs[].library`). Six of those values are absolute home-folder paths; R5 forbids one in any file of this
    product and nothing reads the field, so each becomes `not recorded` (the two `/tmp/` values are left as they are). `lines`
    are the line numbers of the changed lines (the same in both texts: no newline is added or removed). It must find exactly
    HOME_PATHS values: any other number means J2 changed under the patch, which stops the run like a missing anchor."""
    found = list(HOME_PATH.finditer(text))
    if len(found) != HOME_PATHS:
        raise VendorError(f"{SEED_INDEX}: P15 expects {HOME_PATHS} home-folder paths in `runs[].library`, found {len(found)}")
    lines = sorted({text.count("\n", 0, m.start()) + 1 for m in found})
    return HOME_PATH.sub(NOT_RECORDED, text), lines


# ---- reading J2 ----------------------------------------------------------------------------------------------------
class Source:
    """The J2 files of one commit, read from `root`: an extraction of `prototypes/j2` (plain files; `commit` names the sutra commit
    it was taken from). A `root` that is itself a git repository is read as that commit's blobs instead."""

    def __init__(self, root: Path, commit: Optional[str]):
        self.root = Path(root)
        if (self.root / ".git").exists():
            rev = commit or "HEAD"
            out = self._git("rev-parse", "--verify", f"{rev}^{{commit}}")
            self.commit, self.git = out.decode().strip(), True
        else:
            if not commit:
                raise VendorError(f"{root} has no git history: name the commit the extraction was taken from with --commit")
            self.commit, self.git = commit, False

    def _git(self, *args: str) -> bytes:
        done = subprocess.run(["git", "-C", str(self.root), *args], capture_output=True)
        if done.returncode:
            raise VendorError(f"git {' '.join(args)}: {done.stderr.decode().strip()}")
        return done.stdout

    def read(self, rel: str) -> bytes:
        if self.git:
            return self._git("show", f"{self.commit}:{rel}")
        try:
            return (self.root / rel).read_bytes()
        except OSError as exc:
            raise VendorError(f"J2 file missing: {rel} ({exc.strerror})") from None

    def tree(self, rel: str) -> list:
        """Every file below the folder `rel`, as paths relative to the J2 root, sorted."""
        if self.git:
            out = self._git("ls-tree", "-r", "--name-only", self.commit, rel + "/")
            return sorted(line for line in out.decode().splitlines() if line)
        base = self.root / rel
        if not base.is_dir():
            raise VendorError(f"J2 folder missing: {rel}")
        return sorted(p.relative_to(self.root).as_posix() for p in base.rglob("*") if p.is_file() and not p.is_symlink())      # "/" on every OS


def extract_pin(commit: str, into: Path) -> str:
    """`git archive <commit> prototypes/j2`, unpacked below `into` with the first two path parts taken off: what the module docstring's
    `git archive ... | tar -x --strip-components=2` makes, with no `tar` and no shell (D588). Needs this repository's history to hold the
    commit (a CI checkout needs `fetch-depth: 0`). Returns the full commit id."""
    def git(*args: str) -> bytes:
        done = subprocess.run(["git", "-C", str(REPO), *args], capture_output=True)
        if done.returncode:
            raise VendorError(f"git {' '.join(args)}: {done.stderr.decode(errors='replace').strip()}")
        return done.stdout

    full = git("rev-parse", "--verify", f"{commit}^{{commit}}").decode().strip()
    top = git("rev-parse", "--show-toplevel").decode().strip()
    done = subprocess.run(["git", "-C", top, "archive", "--format=tar", full, "prototypes/j2"], capture_output=True)
    if done.returncode:
        raise VendorError(f"git archive {full} prototypes/j2: {done.stderr.decode(errors='replace').strip()}")
    with tarfile.open(fileobj=io.BytesIO(done.stdout)) as tar:
        for member in tar.getmembers():
            parts = Path(member.name).parts
            if not member.isfile() or parts[:2] != ("prototypes", "j2") or len(parts) < 3 or ".." in parts:
                continue      # a folder, a link, or a path that is not below prototypes/j2
            target = into.joinpath(*parts[2:])
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(tar.extractfile(member).read())
    return full


# ---- building the tree in memory --------------------------------------------------------------------------------------
def build(src: Source):
    """(files, rows, ranges): files maps a path relative to the repo to its bytes; rows are the VENDORED.md file rows
    (vendored path, J2 path, patch ids, J2 sha256, vendored sha256); ranges maps a patch id to ['file:first-last', ...]."""
    files, rows, ranges = {}, [], {}

    def add(dest: str, origin: str, data: bytes, original: bytes, patches=()):
        files[dest] = data
        rows.append((dest, origin, ",".join(patches), sha256(original), sha256(data)))

    for name in CODE:
        raw = src.read(name)
        mine = [e for e in EDITS if e.file == name]
        try:
            text, p1 = apply_p1(raw.decode("utf-8"), name)
            text, found = apply_edits(text, mine, name=name)
        except UnicodeDecodeError as exc:
            raise VendorError(f"{name} is not UTF-8: {exc}") from None
        if p1:
            found.setdefault("P1", []).extend((n, n) for n in p1_lines(text))
            found["P1"].sort()
        for patch, spans in found.items():
            ranges.setdefault(patch, []).extend(f"{name}:{a}-{b}" if a != b else f"{name}:{a}" for a, b in spans)
        add(f"sutra_app/engine/{name}", name, text.encode("utf-8"), raw,
            sorted({e.patch for e in mine} | ({"P1"} if p1 else set()), key=_pnum))
    seen = set()

    def data_file(dest: str, rel: str):      # D452: a data file takes the edits that name its J2 path, else a byte copy
        raw = src.read(rel)
        mine = [e for e in EDITS if e.file == rel]
        if not mine:
            return add(dest, rel, raw, raw)
        seen.add(rel)
        try:
            text, found = apply_edits(raw.decode("utf-8"), mine, name=rel)
        except UnicodeDecodeError as exc:
            raise VendorError(f"{rel} is not UTF-8: {exc}") from None
        for patch, spans in found.items():
            short = dest[len("sutra_app/engine/"):]
            ranges.setdefault(patch, []).extend(f"{short}:{a}-{b}" if a != b else f"{short}:{a}" for a, b in spans)
        add(dest, rel, text.encode("utf-8"), raw, sorted({e.patch for e in mine}, key=_pnum))

    for name in ROLE_FILES:
        data_file(f"sutra_app/engine/agents/j2/{name}", f"agents/j2/{name}")
    for folder, vendored, excluded in TREES:      # D161: types are data; every file of the tree, no name listed
        for rel in src.tree(folder):
            if rel not in excluded:
                data_file(f"{vendored}/{rel[len(folder) + 1:]}", rel)
    missing = {e.file for e in EDITS} - set(CODE) - seen
    if missing:
        raise VendorError(f"edits for files that are not vendored: {sorted(missing)}")
    patched_index = False
    for rel in src.tree("library"):
        data = src.read(rel)
        if rel == SEED_INDEX:        # P15: the only seed file that is not a byte copy
            try:
                text, lines = scrub_seed_index(data.decode("utf-8"))
            except UnicodeDecodeError as exc:
                raise VendorError(f"{rel} is not UTF-8: {exc}") from None
            ranges.setdefault("P15", []).extend(f"seed/{rel}:{n}" for n in lines)
            add(f"sutra_app/engine/seed/{rel}", rel, text.encode("utf-8"), data, ("P15",))
            patched_index = True
        else:
            add(f"sutra_app/engine/seed/{rel}", rel, data, data)
    if not patched_index:
        raise VendorError(f"the seed has no {SEED_INDEX}: P15 has nothing to patch")
    for name in REF_TOP:
        data = src.read(name)
        add(f"docs/reference/j2/{name}", name, data, data)
    for name in REF_DOCS:
        data = src.read(f"docs/{name}")
        add(f"docs/reference/j2/docs/{name}", f"docs/{name}", data, data)
    for tree in REF_TREES:
        for rel in src.tree(tree):
            data = src.read(rel)
            add(f"docs/reference/j2/{rel}", rel, data, data)
    for path, digest in OWN_FILES.items():      # D588: Sutra's own files are held to their hash, never derived or written
        files[path] = Pinned(digest)
    files[VENDORED_MD] = render_vendored_md(src.commit, rows, ranges).encode("utf-8")
    return files, rows, ranges


def _pnum(patch: str) -> int:
    return int(patch[1:])


def render_vendored_md(commit: str, rows, ranges) -> str:
    tree = f" (tree of `prototypes/j2`: `{BASELINE_TREE}`, J2's main, not tagged)" if commit == BASELINE else ""      # the tree id belongs to the pinned commit only
    out = [
        "# Vendored J2 engine",
        "",
        f"Source: the J2 prototype as it is kept in this repository's own copy `prototypes/j2`, at the sutra commit `{commit}`{tree}, "
        f"extracted with `git archive {commit} prototypes/j2 | tar -x --strip-components=2 -C <empty folder>` (sync 8, D244). That "
        "extraction, given to the script with `--source` and `--commit`, is the only source of every file below, never the working tree. "
        f"History, not a source: the earlier syncs took the J2 prototype at the commits `{PREVIOUS_BASELINES[0]}` and "
        f"`{PREVIOUS_BASELINES[1]}` and `{PREVIOUS_BASELINES[2]}` (sync 4) and `{PREVIOUS_BASELINES[3]}` (sync 5, the tag `cut-off/2026-11-12`) and `{PREVIOUS_BASELINES[4]}` (sync 6) and `{PREVIOUS_BASELINES[5]}` (sync 7); the design documents cite the line numbers (`j2.py:n`) of `{DESIGNED_AGAINST}`, and everything "
        "after `j2.py:8313` has moved. Patches are located by anchor text, never by line.",
        "",
        "Copied into `sutra_app/engine/` with the same module names; every change to a J2 file is one of the numbered patches "
        "below and nothing else (decision D13). Prompts stay byte-identical, except where a patch says it changes a prompt (D249: J2 is "
        "frozen at `cut-off/2026-11-17` and the app is the product, so a recorded patch may change what the engine asks the model; the "
        "prompt goldens are recorded from the engine with its patches applied): P24 changes Priority's reply format, P25 the raise "
        "question's text, and P30 Identity's intake and every builder's reply format and brief. There is no P6 (the design's table skips it) and no "
        "P13 (retired in sync 4, D140: its code is Sutra's own `engine/runlist.py`); P20 is reserved for a late-judge switch (D145, D162, D180); P21 (D245) keeps the host's own run files out of a builder's writes outside its folder; P22 (D246) refuses the workflow without a real run that covers a real run's item, and stops the cycle on the same validator rejection twice in a row; P23 (D247) makes `ended_workable` true only for a clean \"Done:\" end; P24 (D250) makes Priority's move a workflow's id and its envelope; P25 (D251) takes the budget cap only from J2_BUDGET_CAP and keeps every raise the Requester's own. P26 (D421, D422) is dollar mode (`J2_USD_BUDGET`): the engine sums each run's API price.  P27 lists only files, never folders, for a type's file pattern (main `c9d4e662`). P28 (D431) stops the cycle on the same build failure twice in a row, across workflows; P29 (D431) never offers or applies a \"Leave out\" that leaves nothing to build while nothing is built, and makes an audit taken with nothing built never workable; P30 (D433) gives every done-when item a runnable check and a status its builder sets, and ends \"Done:\" only when every item is built and passes; P31 (D434) keeps a real-run folder written `~/x` and, amended in D448, names a path only whole (its question and dry-run failure are gone, D452); P32 (D435, the dry run inside the sandbox runtime) is retired by D452, as P13 was; P33 (D436) has Audit read a real run's output and what it did to its folder against the brief, so exit 0 alone never passes an item; P34 (D437) removes the Claude CLI's `.claude` folder from a builder's output folder after every tools call and never copies it into `site/`; P35 (D438) makes a real run state what it creates, changes and deletes (`expect`), compared, since D452, with the real run's own diff of its folder. P41 (D446) gives every script a clean environment from an allowlist plus what its plan states. P42 (D447) gives a build with a requirements.txt an environment of its own (Sutra's `engine/runenv.py`), installed with no question since D452, and runs its test and real run with that python. P43 (D448) counts the Requester's own pick of an option (never Decide for me's) as their answer with the option's full text. P44 (D449, a host question and an offline dry run) is retired by D452, as P13 was; its `unparsed` diagnostic moved to P46. P46 (D452) runs a planned real run once, unasked, with no dry run, checks `expect` against its own diff, lets the planner list its hosts (syntax only), and never ends a run \"Done:\" while a required real run has not passed. "
        "Sync 5 (D160 to D163): the pin moved to the tag `cut-off/2026-11-12`; the types are vendored as data (`conditions/` and "
        "`templates/` as whole trees, D161); P1 is a counted rule, P7, P8, P9, P12 and P14 were repaired, P2 gained a third edit, "
        "P17 and P18 are new (D162). "
        "Sync 6 (D176 to D181): the pin moved to J2 main `1adb8ecd` (J2 has not tagged it; the tag name is added when it does); the "
        "seven commits labelled \"needs owner review\" (run templates, auto-reuse) are carried inert behind `J2_RUN_TEMPLATES` and "
        "`J2_AUTO_REUSE`; P1 (15 lines in `j2.py`, one in the new `j2_artifact_lib.py`, 41 in all), P7, P8 and P9 were re-anchored, "
        "P10 covers two more writers of the library index, P19 is new (the reviewer switch). "
        "Sync 7 (D239 to D241): the pin moved to J2 main `dee83d5c` (Disha's remove-restrictions #202 and group C #203: builders "
        "with tools on a general path, a planned real run, the sandbox off by default); the `artifacts/` folder is vendored as a "
        "tree (it gains `real_run.md`); P1 (seven lines in `j2_artifacts.py`), P7 (the call passes `tools` on), P8 (the import "
        "block) and P17 (`create` takes the form) were re-anchored; no patch was dropped. Sutra's `llm` shim reports builder tools "
        "off (D240), so the vendored engine takes J2's section path. "
        "Sync 8 (D244): the pin moved to J2 main `ee659fb5` (Kaivan's reuse fixes #205 and the review of 17 Nov, a workable run saved "
        "as a run template, and the dry-run fix #206: a real run passes its folders as arguments, a build that holds a real folder is "
        "refused, the real folders are read before and after the dry run, the charter lists only built files); every patch applied "
        "unchanged, none was re-anchored or dropped. The new reuse code is carried inert behind J2's library flags; builder tools stay "
        "off (D240). "
        "This file is written by `scripts/vendor_j2.py`; `scripts/py scripts/vendor_j2.py --source <the extraction> --commit "
        f"{commit} --check` re-derives every file below from the J2 source and fails on any difference.",
        "",
        "## Patches",
        "| Id | What changes | Where (vendored file:lines) |",
        "|---|---|---|",
    ]
    for patch in sorted(PATCH_NOTES, key=_pnum):
        where = "; ".join(ranges.get(patch, []))
        out.append(f"| {patch} | {PATCH_NOTES[patch]} | {where} |")
    out += ["", "## Files",
            "J2 sha256 is the file at the commit above; Vendored sha256 is the copy in this repository (equal when the file is "
            "copied unchanged). A vendored file that is not in this table, or whose hash differs, fails "
            "`tests/engine/test_engine_vendor.py`.", "",
            "| Vendored path | J2 path | Patches | J2 sha256 | Vendored sha256 |", "|---|---|---|---|---|"]
    for dest, origin, patches, original, vendored in rows:
        out.append(f"| `{dest}` | `{origin}` | {patches or '-'} | `{original}` | `{vendored}` |")
    out += ["", "Not vendored (engine design 3.2): `templates/README.md`, `tools/`, `fixtures/n6-sudoku-*` and `docs/word-matching-followups.md` (working notes and tools of J2, D161), the older studio (`studio.py`, `server.py`, `ui.html`, `mock_site.py`, "
                "`agents/{product,design,development,team}.md`), the budget-conflict demo (`negotiate*`, `scenarios/`), "
                "`agents/j2/_placeholders/`, the saved runs, the IDE and environment files, the page and its scripts "
                "(`j2_ui.html`, `j2_ui_render.js`, `j2_graph_layout.js`, `vendor/`: the UI package ports them), "
                "`docs/mocks/*.html` and `docs/build-on-run-design.md` of the copy (mocks; a design with no code), "
                "`j2_server.py` (WP E2) and the legacy test scripts (WP E5), and, since D591, the J2 files of the document chain (`j2_artifact_lib.py`, the "
                "four document types' `conditions/` and `templates/` files and their entries of `artifacts/types.json`).", ""]
    out += ["## Sutra's own data files", OWN_NOTE, "", "| Sutra's file | Patch | sha256 |", "|---|---|---|"]
    out += [f"| `{path}` | {OWN_PATCH} | `{digest}` |" for path, digest in sorted(OWN_FILES.items())]
    out.append("")
    return "\n".join(out)


# ---- writing / checking ---------------------------------------------------------------------------------------------
def existing(dest: Path):
    """Every file the script manages in `dest`, relative to it."""
    found = set()
    for rel in MANAGED:
        base = dest / rel
        if base.is_dir():
            found |= {str(p.relative_to(dest)) for p in base.rglob("*") if p.is_file() or p.is_symlink()}
    return found


_RANGE = re.compile(r"^(.+):(\d+)(?:-(\d+))?$")
CHECK_HINT = ("A change to a vendored file is a numbered patch (decision D13): write its Edit (an `Over` when it changes what another patch "
              "wrote) and its PATCH_NOTES row in scripts/vendor_j2.py, then write the tree with this script into an empty folder and copy "
              "VENDORED.md; a file of Sutra's own goes in OWN_FILES with its sha256.")
REGIONS_SHOWN = 6          # how many differing regions of one file `compare` spells out


def patches_at(ranges, short: str, first: int, last: int) -> list:
    """The patches whose line ranges (`build`'s `ranges`, in the snapshot's own numbering) cover a line of `first`..`last` in the
    vendored file `short` (its path below `sutra_app/engine/`)."""
    found = []
    for patch, spans in (ranges or {}).items():
        for span in spans:
            m = _RANGE.match(span)
            if m and m[1] == short and int(m[2]) <= last and first <= int(m[3] or m[2]):
                found.append(patch)
                break
    return sorted(found, key=_pnum)


def _excerpt(lines) -> str:
    if not lines:
        return "nothing"
    first = lines[0].strip()
    return repr(first[:70] + ("..." if len(first) > 70 else "")) + (f" and {len(lines) - 1} more line(s)" if len(lines) > 1 else "")


def _excerpts(want, got):
    """The two excerpts of one differing region. Where each side is one line, both are cut round the first character in which they
    differ, so a change at the end of a long line of j2.py is shown, not hidden behind the same first 70 characters."""
    if len(want) == 1 and len(got) == 1:
        a, b = want[0].rstrip(), got[0].rstrip()
        same = 0
        while same < min(len(a), len(b)) and a[same] == b[same]:
            same += 1
        start = max(0, same - 20)

        def cut(line):
            return repr(("..." if start else "") + line[start:start + 70] + ("..." if start + 70 < len(line) else ""))
        return cut(a), cut(b)
    return _excerpt(want), _excerpt(got)


def describe_difference(rel: str, want: bytes, got: bytes, ranges=None) -> str:
    """Why the vendored file `rel` is not what the snapshot and its patches make (D588): one `differs:` line, then one line per region
    that differs, in the snapshot's numbering, with the patches whose lines it is in, or "outside every patch" (an edit nobody wrote
    down). The files are trimmed to their differing middle first, so a single hand edit in a 16,000-line module is found at once."""
    try:
        a, b = want.decode("utf-8").split("\n"), got.decode("utf-8").split("\n")      # not splitlines(): the ranges count "\n" only
    except UnicodeDecodeError:
        return f"differs: {rel} (not UTF-8 text: {len(want)} bytes expected, {len(got)} found)"
    head = 0
    while head < min(len(a), len(b)) and a[head] == b[head]:
        head += 1
    tail = 0
    while tail < min(len(a), len(b)) - head and a[-1 - tail] == b[-1 - tail]:
        tail += 1
    ma, mb = a[head:len(a) - tail], b[head:len(b) - tail]
    matcher = difflib.SequenceMatcher(None, ma, mb, autojunk=False)
    if len(ma) * len(mb) > 1_000_000 and matcher.quick_ratio() < 0.3:
        ops = [("replace", 0, len(ma), 0, len(mb))]      # far apart: not worth aligning line by line, one region
    else:
        ops = [op for op in matcher.get_opcodes() if op[0] != "equal"]
    if not ops:
        return f"differs: {rel} (the bytes differ but every line is the same)"
    short = rel[len("sutra_app/engine/"):] if rel.startswith("sutra_app/engine/") else rel
    out = [f"differs: {rel} ({len(ops)} region(s))"]
    for _, i1, i2, j1, j2 in ops[:REGIONS_SHOWN]:
        if i1 == i2:
            where, who = f"after line {head + i1}", patches_at(ranges, short, head + i1, head + i1 + 1)
        else:
            first, last = head + i1 + 1, head + i2
            where, who = (f"line {first}" if first == last else f"lines {first}-{last}"), patches_at(ranges, short, first, last)
        owner = "written by this script" if rel == VENDORED_MD else (f"inside {', '.join(who)}" if who else "outside every patch")
        want_text, got_text = _excerpts(ma[i1:i2], mb[j1:j2])
        out.append(f"    {where} ({owner}): expected {want_text}, found {got_text}")
    if len(ops) > REGIONS_SHOWN:
        out.append(f"    ... and {len(ops) - REGIONS_SHOWN} more region(s)")
    return "\n".join(out)


def compare(files: dict, dest: Path, ranges=None) -> list:
    """Differences between the tree built in memory and the one in `dest`: one entry per file that is missing, differs or is not
    in the snapshot (an entry may take several lines: `describe_difference`), empty when equal. A file of OWN_FILES is held to
    its sha256."""
    problems = []
    for rel in sorted(files):
        path = dest / rel
        want = files[rel]
        if not path.is_file():
            problems.append(f"missing: {rel}")
        elif isinstance(want, Pinned):
            problems += own_problem(rel, want, path)
        elif path.read_bytes() != want:
            problems.append(describe_difference(rel, want, path.read_bytes(), ranges))
    for rel in sorted(existing(dest) - set(files)):
        problems.append(f"not in the J2 snapshot: {rel} (a stray file; one of Sutra's own belongs in OWN_FILES)")
    return problems


def own_problem(rel: str, want: Pinned, path: Path) -> list:
    """[] when the file at `path` is the one OWN_FILES pins, else the one line that says so."""
    got = sha256(path.read_bytes())
    return [] if got == want.sha256 else [f"differs: {rel} (Sutra's own file, {OWN_PATCH}: pinned sha256 {want.sha256}, found {got})"]


def write(files: dict, dest: Path) -> None:
    for rel in sorted(existing(dest) - set(files)):
        (dest / rel).unlink()
    for rel, data in files.items():
        if isinstance(data, Pinned):      # Sutra's own file: never written, never removed (`compare` holds it to its hash)
            continue
        path = dest / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.is_file() or path.read_bytes() != data:
            path.write_bytes(data)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Vendor the J2 engine from an extraction of prototypes/j2 into sutra_app/engine/ (WP E1, sync 5).")
    ap.add_argument("--source", default=os.environ.get(J2_ENV),
                    help=f"an extraction of this repository's prototypes/j2 (see the module docstring); default: ${J2_ENV}")
    ap.add_argument("--commit", default=None,
                    help="the sutra commit the extraction was taken from (required: an extraction is a plain folder with no history)")
    ap.add_argument("--from-git", action="store_true",
                    help="take the source from this repository's own history: `git archive` of --commit (default: the pinned baseline) is "
                         "unpacked into a temporary folder; replaces --source")
    ap.add_argument("--dest", default=str(REPO), help="the repository to write into (default: this one)")
    ap.add_argument("--check", action="store_true", help="write nothing; exit 1 if the repository differs from the J2 snapshot")
    args = ap.parse_args(argv)
    if not args.source and not args.from_git:
        ap.error(f"--source (an extraction of prototypes/j2, or ${J2_ENV}) or --from-git is required")
    scratch = tempfile.TemporaryDirectory() if args.from_git else None
    try:
        if scratch:
            src = Source(Path(scratch.name), extract_pin(args.commit or BASELINE, Path(scratch.name)))
        else:
            src = Source(Path(args.source), args.commit)
        if src.commit != BASELINE:
            print(f"note: vendoring {src.commit}, not the baseline {BASELINE}; check the patch table afterwards", file=sys.stderr)
        files, rows, ranges = build(src)
    except VendorError as exc:
        print(f"vendor_j2: {exc}", file=sys.stderr)
        return 2
    finally:
        if scratch:
            scratch.cleanup()
    dest = Path(args.dest)
    if args.check:
        problems = compare(files, dest, ranges)
        for line in problems:
            print(line)
        if problems:
            print(CHECK_HINT)
        print(f"vendor_j2 --check: {len(files)} files, {'ok' if not problems else str(len(problems)) + ' problem(s)'}")
        return 1 if problems else 0
    write(files, dest)
    own = [problem for rel, pin in files.items() if isinstance(pin, Pinned)
           for problem in (own_problem(rel, pin, dest / rel) if (dest / rel).is_file() else [f"missing: {rel}"])]
    print(f"vendor_j2: {len(files)} files written from J2 {src.commit[:7]} into {dest}"
          + (f" ({len(own)} of Sutra's own files are missing or differ from their pins there: they are never written, `--check` names them)" if own else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
