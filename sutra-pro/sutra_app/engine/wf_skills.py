"""wf_skills: workflow skills (D679, P195). Sutra's own module, not a vendored file.

A skill is one markdown text of know-how with a name and a description that says when to use it. Adaptation states, in its own
words, what each workflow's builder needs, and names the skill that covers each need; a need no skill covers is met from a
listed internet source or by a skill written for it. The skill's text goes into the builder's brief (wf_skills_run.py). Nothing
here knows a kind of work or a particular skill: every limit, source and threshold is data in `wf_skills.json`, beside this
file, and `<library>/skills/settings.json` overrides it key by key.

The library, under `<J2_LIBRARY_DIR>/skills/`:

    <name>/skill.json       {"schema", "name", "description", "status", "version", "since", "versions": [...], "test", "why"}
    <name>/v<N>/SKILL.md    the text of version N: written once, never changed (its sha256 is in skill.json)
    <name>/uses.jsonl       one line per use: the version, the run and workflow, passed or not, the cost, the builder's notes
    settings.json           the owner's settings (optional)
    _sources/<id>/          a copy of a listed git source, never checked out: its files are read as text only
    _replays/<id>/          what one workflow's builder was asked, before its skills, and its folder as it stood: the
                            material of a promotion test. It holds a run's own text, so it stays on this computer
    _tests/<id>/            the folders of a promotion test (wf_skills_promote.py)

A skill is `provisional` (on trial: usable, rewritten from what a run taught), `proven` (it won a with/without test; its
text is then fixed) or `dropped` (out of every index and every brief). What reaches a builder comes from `handout` alone:
the stored text of a version that is not dropped and whose sha256 still matches.

Python 3.9 syntax throughout. Standard library only, but for the cleaning check (shared_clean.py), imported when a text is linted.
"""
import contextlib
import fnmatch
import hashlib
import json
import os
import re
import threading
import time
import uuid
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from .wf_skills_read import (      # the read-only half, which the Vault may import (it writes nothing)
    DROPPED, FILE, HERE, PROVEN, PROVISIONAL, RUN_DIR, SCHEMA, SETTINGS_FILE, STATUSES, _entry, _load, _replay_dir, _text_of, counts, defaults,
    find_replay, handout, handout_of, lib_dir, names, parse, read, read_replay, ready, root, runnable, settings, sha_of, slug, text, uses, view)

ENV = "J2_WORKFLOW_SKILLS"

_ITEM = re.compile(r"^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\S", re.M)
_ROW = re.compile(r"^[ \t]*\|.*\|[ \t]*$", re.M)
_RULE_ROW = re.compile(r"^[ \t]*\|[ \t:|-]+\|[ \t]*$", re.M)
_HEADING = re.compile(r"^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t#]*$", re.M)
_LINK = re.compile(r"\]\(([^)\s]+)")
_FILE_REF = re.compile(r"(?<![\w/.-])(?:scripts|assets|references)/[\w./-]+")      # the three folders a skill's own files sit in, by convention
_HIDDEN = re.compile("[​-‏‪-‮⁠-⁤﻿]")
_COMMENT = re.compile(r"<!--")
_WORD = re.compile(r"[a-z0-9]{4,}")
_SHA = re.compile(r"^[0-9a-f]{40}$")


def on() -> bool:
    """The switch, read on every call."""
    return os.environ.get(ENV) == "1"


# ---- settings


# ---- the text of a skill


def render(name: str, description: str, body: str) -> str:
    """The one way a skill is written to disk."""
    desc = " ".join(str(description).split())
    return f"---\nname: {name}\ndescription: {desc}\n---\n\n{str(body).strip()}\n"


def lint(name: object, description: object, body: object, cfg: Optional[dict] = None, headings: Sequence[str] = ()) -> List[str]:
    """What stops a text from being a skill, one fault per line; [] is the only pass. S1 the name, S2 the description, S3 the
    size, S4 enough concrete items, S5 the headings asked for, S6 files it leans on that are not taken, S7 hidden text, S8 the
    cleaning check (a secret, a home path, an email). No fault quotes what S8 found."""
    c = (cfg or settings()).get("lint") or {}
    out = []  # type: List[str]
    nm, desc, text = str(name or ""), " ".join(str(description or "").split()), str(body or "")
    if not nm or nm != slug(nm) or len(nm) > int(c.get("max_name_chars", 64)):
        out.append(f"S1: the name must be lower-case words joined by hyphens, at most {c.get('max_name_chars', 64)} characters")
    words = [str(w).lower() for w in c.get("description_words") or []]
    if not desc:
        out.append("S2: the description is empty")
    elif len(desc) > int(c.get("max_description_chars", 1024)):
        out.append(f"S2: the description is over {c.get('max_description_chars', 1024)} characters")
    elif words and not any(re.search(r"\b" + re.escape(w) + r"\b", desc.lower()) for w in words):
        out.append("S2: the description does not say when to use the skill (it needs the word: " + ", ".join(words) + ")")
    lo, hi, lines = int(c.get("min_body_chars", 0)), int(c.get("max_body_chars", 12000)), int(c.get("max_lines", 500))
    if len(text.strip()) < lo:
        out.append(f"S3: the body is under {lo} characters")
    if len(text) > hi:
        out.append(f"S3: the body is over {hi} characters")
    if text.count("\n") + 1 > lines:
        out.append(f"S3: the body is over {lines} lines")
    items = len(_ITEM.findall(text)) + max(len(_ROW.findall(text)) - 2 * len(_RULE_ROW.findall(text)), 0)
    if items < int(c.get("min_items", 0)):
        out.append(f"S4: the body has {items} list items or table rows; a skill needs at least {c.get('min_items')} concrete ones")
    have = {h.strip().lower() for h in _HEADING.findall(text)}
    for h in headings or ():
        if str(h).strip().lower() not in have:
            out.append(f"S5: the heading '{h}' is missing")
    if c.get("refuse_file_refs", True):
        refs = [u for u in _LINK.findall(text) if not re.match(r"^(?:[a-z][a-z0-9+.-]*:|#|//)", u, re.I)] + _FILE_REF.findall(text)
        if refs:
            out.append(f"S6: it leans on a file that is not part of the skill ({refs[0][:80]}); only the text is taken")
    whole = nm + "\n" + desc + "\n" + text
    if _HIDDEN.search(whole) or _COMMENT.search(whole):
        out.append("S7: it holds text a reader cannot see (an HTML comment or an invisible character)")
    out += _clean(render(nm, desc, text))
    return out


def clean(text: object) -> Optional[str]:
    """`text` when the cleaning check finds nothing in it (no secret, home path or email, no hidden text), else None."""
    s = str(text or "")
    return None if _clean(s) or _HIDDEN.search(s) or _COMMENT.search(s) else s


def _clean(text: str) -> List[str]:
    """S8: the central library's cleaning check on one text. The finding names the rule and the line, never what was found."""
    from . import shared_clean
    seen, out = set(), []  # type: set, List[str]
    for f in shared_clean._text_findings(FILE, text, [], None):
        if f["rule"] not in seen:
            seen.add(f["rule"])
            out.append(f"S8: {f['words']}" + (f" (line {f['line']})" if f.get("line") else ""))
    return out


# ---- the library


def _write(path: str, text: str) -> None:
    tmp = f"{path}.tmp-{os.getpid()}-{threading.get_ident()}-{uuid.uuid4().hex[:8]}"      # never shared by two writers
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(tmp, path)


_HELD = threading.local()
_THREAD_LOCKS = {}  # type: Dict[str, threading.Lock]
_THREAD_LOCKS_GUARD = threading.Lock()
LOCK_FILE, LOCK_WAIT_S, LOCK_STALE_S = ".lock", 15.0, 120.0
CREATE_LOCK = "_create"      # the library-wide lock under which a save chooses its target (names() never lists a name starting with _)


@contextlib.contextmanager
def _locked(name: str, lib: Optional[str]):
    """One writer at a time for a skill's record, in this process and across processes: every read-modify-write of skill.json and
    uses.jsonl holds it. Re-entrant in one thread. A lock file older than LOCK_STALE_S is a writer that died, and is taken over."""
    folder = os.path.join(root(lib), name)
    key = os.path.realpath(folder)
    held = getattr(_HELD, "keys", None)
    if held is None:
        held = _HELD.keys = set()
    if key in held:
        yield
        return
    with _THREAD_LOCKS_GUARD:
        tl = _THREAD_LOCKS.setdefault(key, threading.Lock())
    with tl:
        os.makedirs(folder, exist_ok=True)
        path, deadline = os.path.join(folder, LOCK_FILE), time.time() + LOCK_WAIT_S
        while True:
            try:
                os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
                break
            except FileExistsError:
                try:
                    if time.time() - os.path.getmtime(path) > LOCK_STALE_S:
                        os.remove(path)
                        continue
                except OSError:
                    continue
                if time.time() > deadline:
                    raise TimeoutError(f"the skill {name} is being written by another process")
                time.sleep(0.02)
        held.add(key)
        try:
            yield
        finally:
            held.discard(key)
            with contextlib.suppress(OSError):
                os.remove(path)


def _save_rec(rec: dict, lib: Optional[str]) -> None:
    _write(os.path.join(root(lib), rec["name"], "skill.json"), json.dumps(rec, ensure_ascii=False, indent=1) + "\n")


def index(lib: Optional[str] = None, cfg: Optional[dict] = None) -> List[dict]:
    """The skills Adaptation may pick from: every one that can be handed out, each with its own description, its status and
    its record. Proven first, then the better record; at most `index_max`."""
    rows = []
    for n in names(lib):
        h = handout(n, lib)
        rec = read(n, lib) if h else None
        if rec is not None:
            c = counts(rec, lib)
            rows.append({"name": n, "description": h["description"], "status": h["status"], "version": h["version"],
                         "used": c["used"], "passed": c["passed"]})
    rows.sort(key=lambda r: (r["status"] != PROVEN, r["used"] - 2 * r["passed"], -r["used"], r["name"]))      # D822: passes less failures
    return rows[:int((cfg or settings(lib)).get("index_max", 40))]


def _tokens(*parts: object) -> set:
    return set(_WORD.findall(" ".join(str(p or "") for p in parts).lower().replace("-", " ")))


def similar(name: object, description: object, lib: Optional[str] = None, cfg: Optional[dict] = None) -> Optional[str]:
    """The skill of the library that already covers this one: the one of the same name, else the one that is not dropped whose
    name and description share the most words with it, when that share (shared words over all words) reaches `similar`."""
    n = slug(name)
    if n and read(n, lib) is not None:
        return n
    mine, limit = _tokens(n, description), float((cfg or settings(lib)).get("similar", 0.6))
    best, score = None, 0.0
    for other in names(lib):
        rec = read(other, lib)
        if rec is None or rec["status"] == DROPPED:
            continue
        theirs = _tokens(other, rec.get("description"))
        s = len(mine & theirs) / len(mine | theirs) if mine | theirs else 0.0
        if s >= limit and s > score:
            best, score = other, s
    return best


def save(name: object, description: object, body: object, source: Optional[dict] = None, made_by: Optional[dict] = None,
         lib: Optional[str] = None, cfg: Optional[dict] = None, headings: Sequence[str] = (), into: Optional[str] = None,
         now: Optional[float] = None) -> dict:
    """Take a text into the library. It must pass the lint (else {"ok": False, "faults"} and nothing is written). A skill that
    already covers it (`into`, else `similar`) gets it as its next version while it is provisional or dropped (a dropped one is
    on trial again from that version); a proven one is kept as it is and named, for its text won a test. Otherwise it is a new
    provisional skill, version 1. The record is read and written under the skill's lock. Returns {"ok", "name", "version",
    "status", "new", "kept"}."""
    cfg = cfg or settings(lib)
    nm = slug(name) or ""
    desc = " ".join(str(description or "").split())
    faults = lint(nm, desc, body, cfg, headings)
    if faults:
        return {"ok": False, "faults": faults}
    if into:
        target = slug(into) or nm
        with _locked(target, lib):
            return _save_locked(target, nm, desc, body, source, made_by, lib, now)
    with _locked(CREATE_LOCK, lib):      # one at a time chooses a target, so two near-duplicates never become two skills
        target = similar(nm, desc, lib, cfg) or nm
        with _locked(target, lib):
            return _save_locked(target, nm, desc, body, source, made_by, lib, now)


def _save_locked(target: str, nm: str, desc: str, body: object, source: Optional[dict], made_by: Optional[dict], lib: Optional[str],
                 now: Optional[float]) -> dict:
    rec = read(target, lib)
    stamp = int(now if now is not None else time.time())
    entry = {"source": dict(source or {}), "made_by": dict(made_by) if made_by else None, "at": stamp}
    if rec is not None:
        if rec["status"] == PROVEN:
            return {"ok": True, "name": rec["name"], "version": rec["version"], "status": PROVEN, "new": False, "kept": True}
        s = render(rec["name"], desc, str(body))
        cur = _entry(rec, None) or {}
        if cur.get("sha") == sha_of(s) and rec["status"] != DROPPED:
            return {"ok": True, "name": rec["name"], "version": rec["version"], "status": rec["status"], "new": False, "kept": True}
        v = _write_version(rec["name"], rec["version"] + 1, s, lib)      # always the next number: a folder left by an interrupted save is reused
        rec["versions"].append({"version": v, "sha": sha_of(s), **entry})
        rec["version"], rec["description"] = v, desc
        if rec["status"] == DROPPED:
            rec.update(status=PROVISIONAL, since=v, why=None, test=None)
        _save_rec(rec, lib)
        return {"ok": True, "name": rec["name"], "version": v, "status": rec["status"], "new": False, "kept": False}
    if os.path.isfile(os.path.join(root(lib), target, "skill.json")):
        return {"ok": False, "faults": [f"S9: the record of {target} is damaged, so nothing was written to it"]}
    s = render(target, desc, str(body))
    v = _write_version(target, 1, s, lib)
    rec = {"schema": SCHEMA, "name": target, "description": desc, "status": PROVISIONAL, "version": v, "since": v,
           "versions": [{"version": v, "sha": sha_of(s), **entry}], "test": None, "why": None}
    _save_rec(rec, lib)
    return {"ok": True, "name": target, "version": v, "status": PROVISIONAL, "new": True, "kept": False}


def _write_version(name: str, v: int, s: str, lib: Optional[str]) -> int:
    """Write v<N>/SKILL.md, called under the skill's lock with N one past the record's newest version. A folder of that number is
    one an interrupted save left before its record was written (the record does not list it): it is written over, so the versions
    stay 1..n and no accepted version is ever hidden."""
    d = os.path.join(root(lib), name, f"v{v}")
    if os.path.isdir(d):
        _rmtree(d)
    os.makedirs(d)
    _write(os.path.join(d, FILE), s)
    return v


def record_use(name: object, version: int, passed: bool, run: Optional[str] = None, workflow: Optional[str] = None,
               cost: object = None, attempts: object = None, notes: Iterable[str] = (), lib: Optional[str] = None,
               cfg: Optional[dict] = None, now: Optional[float] = None, replay: Optional[str] = None) -> Optional[str]:
    """One use of a version, appended to the skill's uses.jsonl. A provisional skill that has now failed `drop_after_fails`
    uses of its present trial without one pass is dropped. Returns its status, or None when the skill or the version is not there."""
    n = slug(name)
    if not n or read(n, lib) is None:
        return None
    with _locked(n, lib):
        rec = read(n, lib)
        if rec is None or _entry(rec, version) is None:
            return None
        row = {"at": int(now if now is not None else time.time()), "version": version, "passed": passed is True, "run": run,
               "workflow": workflow, "cost": cost, "attempts": attempts, "notes": [str(x) for x in notes or ()],
               **({"replay": replay} if replay else {})}
        with open(os.path.join(root(lib), rec["name"], "uses.jsonl"), "a", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
        if rec["status"] == PROVISIONAL:
            c, limit = counts(rec, lib), int((cfg or settings(lib)).get("drop_after_fails", 3))
            if c["passed"] == 0 and c["failed"] >= limit:
                drop(rec["name"], f"it failed {c['failed']} uses and passed none", lib=lib)
                return DROPPED
        return rec["status"]


def note_rewrite(name: object, version: int, lib: Optional[str] = None) -> None:
    """Remember that a correction of this version from its builder's notes was tried, so a correction the lint refused is not asked
    for again at every pick. The record's own fields stay as they are."""
    n = slug(name)
    if not n or read(n, lib) is None:
        return
    with _locked(n, lib):
        rec = read(n, lib)
        if rec is not None and rec.get("rewrite_tried") != version:
            rec["rewrite_tried"] = version
            _save_rec(rec, lib)


def promote(name: object, test: dict, lib: Optional[str] = None) -> bool:
    """A provisional skill becomes proven, on a test of its newest version that the skill won. Anything else: False, nothing changes."""
    n = slug(name)
    if not n or read(n, lib) is None:
        return False
    with _locked(n, lib):
        rec = read(n, lib)
        if rec is None or rec["status"] != PROVISIONAL or not isinstance(test, dict) or test.get("winner") != "skill" \
                or test.get("version") != rec["version"]:
            return False
        rec.update(status=PROVEN, test=dict(test), why=None)
        _save_rec(rec, lib)
        return True


def drop(name: object, why: str, test: Optional[dict] = None, lib: Optional[str] = None, version: Optional[int] = None) -> bool:
    """A skill leaves every index and every brief. Its files stay, for the record. With `version` (a test's result), only while that is
    still its newest version and it is still on trial: a test never drops a version it did not test, nor one another test proved."""
    n = slug(name)
    if not n or read(n, lib) is None:
        return False
    with _locked(n, lib):
        rec = read(n, lib)
        if rec is None or rec["status"] == DROPPED or (version is not None and (rec["version"] != version or rec["status"] != PROVISIONAL)):
            return False
        rec.update(status=DROPPED, why=str(why)[:300], **({"test": dict(test)} if test else {}))
        _save_rec(rec, lib)
        return True


# ---- replays: what a promotion test needs to build a workflow again


def save_replay(rid: object, replay: dict, folder: Optional[str] = None, lib: Optional[str] = None, cfg: Optional[dict] = None,
                extras: Sequence[Tuple[str, str]] = ()) -> Optional[str]:
    """Keep what a workflow's builder was asked, as it was before its skills, so a promotion test can ask it again with and
    without a skill: `_replays/<id>-<n>/replay.json`, and `before/`, a copy of the builder's folder as it stood (plain files only,
    no link, none of the folders `snapshot_skip` names and no secret file by its name). A replay is never written over: each build
    gets its own number. `snapshot` says what was kept: true (the folder, whole, empty folders too; an empty folder is an empty copy),
    "left_out" (a link or a secret file by its name was there and is not copied, so the copy would not be the folder the builder
    had: no test uses it), "too_big" (over the size or file limit), "unreadable" (a file could not be read) or "none" (no folder).
    The folders `snapshot_skip` names are made again by any build (packages, caches, git) and are not copied. The oldest replays
    beyond `keep_replays` are removed. `extras` are the other folders the builder was given to read, each (its path relative to the
    builder's folder, the folder): each is kept as `extra/<n>/` by the same rule, and when one cannot be kept whole, neither is the
    replay. Returns the id, or None when it has no usable name."""
    base_id = slug(rid)
    if not base_id:
        return None
    c = (cfg or settings(lib)).get("promotion") or {}
    os.makedirs(os.path.join(root(lib), "_replays"), exist_ok=True)
    n = 1
    while True:      # mkdir is the claim: two builds never share a replay
        rid = f"{base_id}-{n}"
        try:
            os.mkdir(_replay_dir(rid, lib))
            break
        except FileExistsError:
            n += 1
    d = _replay_dir(rid, lib)
    state = _keep_folder(folder, os.path.join(d, "before"), c) if folder and os.path.isdir(folder) else "none"
    rels = []
    for n, (rel, src) in enumerate(extras):
        rel = str(rel).replace(os.sep, "/")
        if state is not True:
            break
        if os.path.isabs(rel) or not os.path.isdir(src):
            state = "left_out"      # an input folder that cannot be put back where the builder found it: no copy is whole
            break
        state = _keep_folder(src, os.path.join(d, "extra", str(n)), c)
        rels.append(rel)
    if state is not True:
        _rmtree(os.path.join(d, "before"))
        _rmtree(os.path.join(d, "extra"))
    _write(os.path.join(d, "replay.json"), json.dumps({**replay, "extra": rels if state is True else [], "snapshot": state,
                                                       "at": int(time.time())}, ensure_ascii=False) + "\n")
    keep = int(c.get("keep_replays", 20))
    base = os.path.join(root(lib), "_replays")
    old = sorted((n for n in os.listdir(base) if os.path.isfile(os.path.join(base, n, "replay.json"))),
                 key=lambda n: (os.path.getmtime(os.path.join(base, n, "replay.json")), n))
    for n in old[:-keep] if keep > 0 else []:
        if n != rid:
            _rmtree(os.path.join(base, n))
    return rid


def _keep_folder(folder: str, dst: str, c: dict) -> object:
    """Copy a folder whole to `dst` by `_snapshot_files`' rule: True, or why it was not (and then nothing is left at `dst`)."""
    state, files, folders = _snapshot_files(folder, c)
    if state is not True:
        return state
    try:
        os.makedirs(dst, exist_ok=True)
        for rel in folders:
            os.makedirs(os.path.join(dst, rel), exist_ok=True)
        for rel in files:
            out = os.path.join(dst, rel)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with open(os.path.join(folder, rel), "rb") as a, open(out, "wb") as b:
                b.write(a.read())
    except OSError:
        _rmtree(dst)
        return "unreadable"
    return True


def _snapshot_files(folder: str, c: dict) -> Tuple[object, List[str], List[str]]:
    """(state, files, folders) of a folder, relative to it: state True when every entry can be copied, "left_out" when a link or a
    secret file by its name is there (never copied), "too_big" past `snapshot_max_files` or `snapshot_max_bytes`."""
    from .artifact_store import SECRET_NAMES
    skip, out, dirs_out, size = set(c.get("snapshot_skip") or ()), [], [], 0
    for base, dirs, files in os.walk(folder, followlinks=False):
        if any(os.path.islink(os.path.join(base, x)) for x in dirs):
            return "left_out", [], []
        dirs[:] = sorted(x for x in dirs if x not in skip)
        dirs_out += [os.path.relpath(os.path.join(base, x), folder) for x in dirs]
        for n in sorted(files):
            p = os.path.join(base, n)
            if os.path.islink(p) or not os.path.isfile(p) or any(fnmatch.fnmatch(n.lower(), pat) for pat in SECRET_NAMES):
                return "left_out", [], []      # a link, or a key, token or credentials file: never copied, so no copy is whole
            size += os.path.getsize(p)
            out.append(os.path.relpath(p, folder))
            if len(out) > int(c.get("snapshot_max_files", 400)) or size > int(c.get("snapshot_max_bytes", 2000000)):
                return "too_big", [], []
    return True, out, dirs_out


def _rmtree(path: str) -> None:
    import shutil
    shutil.rmtree(path, ignore_errors=True)


# ---- the internet sources: text only

def _source_id(src: dict) -> Optional[str]:
    return slug(src.get("name") or src.get("url") or src.get("path"))


def _folder_skills(path: str, limit: int) -> List[Tuple[str, str]]:
    """(relative path, text) of every SKILL.md under a folder: plain files only, no link is followed, nothing else is opened."""
    out = []
    for base, dirs, files in os.walk(path, followlinks=False):
        dirs[:] = sorted(d for d in dirs if not os.path.islink(os.path.join(base, d)) and d[:1] != ".")
        if FILE in files:
            p = os.path.join(base, FILE)
            try:
                if os.path.islink(p) or os.path.getsize(p) > limit:
                    continue
                with open(p, encoding="utf-8") as f:
                    out.append((os.path.relpath(p, path).replace(os.sep, "/"), f.read()))
            except (OSError, UnicodeDecodeError):
                continue
    return out


def _git_skills(src: dict, sid: str, lib: Optional[str], limit: int, problems: List[str]) -> List[Tuple[str, str]]:
    """(path, text) of every SKILL.md of a git source at its pinned commit, read with `git show`: the copy is never checked
    out, so no file of the source is ever a file on this computer."""
    from . import shared_repo
    url, commit = str(src.get("url") or "").strip(), str(src.get("commit") or "").strip().lower()
    if shared_repo.address_problem(url) or not _SHA.match(commit):
        problems.append(f"source {sid}: it needs an address this app can use and a full commit id (40 characters), so what is read never changes")
        return []
    dest = os.path.join(root(lib), "_sources", sid, "repo")
    if not os.path.isdir(os.path.join(dest, ".git")):
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        code, _, _ = shared_repo.git(["clone", "--quiet", "--no-checkout", "--no-tags", "--no-recurse-submodules", "--", url, dest], timeout=180)
        if code != 0:
            problems.append(f"source {sid}: it could not be reached")
            return []
    if shared_repo.git(["cat-file", "-e", commit + "^{commit}"], cwd=dest)[0] != 0:
        shared_repo.git(["fetch", "--quiet", "--no-tags", "origin", commit], cwd=dest, timeout=180)
        if shared_repo.git(["cat-file", "-e", commit + "^{commit}"], cwd=dest)[0] != 0:
            problems.append(f"source {sid}: it does not hold the commit it is pinned to")
            return []
    code, listing, _ = shared_repo.git(["ls-tree", "-r", "--name-only", commit], cwd=dest)
    if code != 0:
        return []
    pre = str(src.get("path") or "").strip("/")
    out = []
    for p in listing.splitlines():
        if (p == FILE or p.endswith("/" + FILE)) and (not pre or p.startswith(pre + "/")):
            code, size, _ = shared_repo.git(["cat-file", "-s", f"{commit}:{p}"], cwd=dest)
            if code != 0 or not size.isdigit() or int(size) > limit:
                continue
            code, body, _ = shared_repo.git(["show", f"{commit}:{p}"], cwd=dest)
            if code == 0:
                out.append((p, body))
    return out


def candidates(lib: Optional[str] = None, cfg: Optional[dict] = None, problems: Optional[List[str]] = None) -> List[dict]:
    """The skills of the listed sources that are not in the library yet: {"source", "name", "description", "ref", "commit"},
    at most `sources_max_candidates`. A source is {"name", "kind": "folder", "path"} or {"name", "kind": "git", "url", "commit",
    "path" (optional: the folder of the repository to read)}. With no source listed: []. A source that cannot be read is named
    in `problems` and skipped."""
    cfg = cfg or settings(lib)
    problems = problems if problems is not None else []
    limit, have, out = int(cfg.get("source_max_file_bytes", 65536)), set(names(lib)), []
    for src in cfg.get("sources") or []:
        sid = _source_id(src) if isinstance(src, dict) else None
        if not sid:
            continue
        kind = src.get("kind")
        if kind == "folder" and isinstance(src.get("path"), str) and os.path.isdir(src["path"]):
            found = _folder_skills(src["path"], limit)
        elif kind == "git":
            found = _git_skills(src, sid, lib, limit, problems)
        else:
            problems.append(f"source {sid}: it is not a folder that exists or a git source")
            continue
        for ref, body in found:
            meta, _ = parse(body)
            n = slug(meta.get("name") or os.path.basename(os.path.dirname(ref)))
            desc = " ".join(str(meta.get("description") or "").split())[:int((cfg.get("lint") or {}).get("max_description_chars", 1024))]
            if n and n not in have and desc and not _clean(n + "\n" + desc) and not _HIDDEN.search(desc) and not _COMMENT.search(desc):
                have.add(n)      # only a name and description that pass the cleaning check are ever shown to the planner
                out.append({"source": sid, "name": n, "description": desc, "ref": ref,
                            "commit": src.get("commit") if kind == "git" else None, "_text": body})
    return out[:int(cfg.get("sources_max_candidates", 30))]


def take(cand: dict, made_by: Optional[dict] = None, lib: Optional[str] = None, cfg: Optional[dict] = None) -> dict:
    """A candidate's text, taken into the library as `save` takes any text: linted, cleaned, provisional. Its SKILL.md is the
    only thing read from the source."""
    meta, body = parse(cand.get("_text"))
    return save(cand.get("name"), meta.get("description") or cand.get("description"), body,
                source={"kind": "internet", "source": cand.get("source"), "ref": cand.get("ref"), "commit": cand.get("commit")},
                made_by=made_by, lib=lib, cfg=cfg)


# ---- what Adaptation is asked, and what a builder is told

ASSIGN_FMT = ('{"say": str (one line for the team: which workflows got a skill, or that none needs one), "workflows": [{"id": str (a workflow '
              'id from WORKFLOWS), "needs": [{"need": str (in your own words: the know-how this workflow\'s builder lacks, that a written '
              'skill could give it), "skill": str|null (the name of the one skill from LIBRARY or SOURCES that gives it; null when none does, and then one is written)}] '
              '([] when its builder needs no skill)}]}')
DRAFT_FMT = ('{"name": str (lower-case words joined by hyphens: what the skill is about, never this run), "description": str (one or two '
             'sentences: what the skill gives and when to use it), "body": str (markdown)}')
REWRITE_FMT = '{"description": str, "body": str (markdown: the whole skill, corrected), "changed": str (one line: what you changed and why)}'
NOTES_KEY = "skill_notes"


def assign_task(workflows: Sequence[dict], idx: Sequence[dict], cands: Sequence[dict], cfg: dict) -> str:
    """Adaptation's task for one batch of registered workflows: state each one's needs, and name the skill for each need."""
    shown = [{k: c[k] for k in ("source", "name", "description")} for c in cands]
    return ("SKILLS: decide which of the workflows below need a skill. A skill is a short written piece of know-how (a method, a "
            "reference, the traps of a tool or a service) that a builder reads before it works. First, for each workflow, write each "
            "need in your own words, whatever LIBRARY and SOURCES hold: a need is about the work, not about the skills that exist. "
            "Most workflows need none: write a need only where the builder would likely get something wrong, or spend effort finding "
            "out what a skill could simply tell it (an outside service's API and its limits, a file format, a method with known traps). "
            "Then name, for each need, the one skill that covers it. Decide from each skill's own description; prefer a proven skill, "
            "then the one with the better record (used, passed); take one from SOURCES only when nothing in LIBRARY fits. When no skill "
            "fits, or LIBRARY and SOURCES are empty, keep the need and write null: a skill is written for it. A skill that only half "
            f"fits is not named. At most {int(cfg.get('max_per_workflow', 2))} needs for one workflow."
            f"\nWORKFLOWS: {json.dumps(list(workflows), ensure_ascii=False)}"
            f"\nLIBRARY (the skills this computer has; provisional = on trial, proven = tested): {json.dumps(list(idx), ensure_ascii=False)}"
            f"\nSOURCES (skills of the listed internet sources, not yet in the library): {json.dumps(shown, ensure_ascii=False)}")


def source_task(rows: Sequence[dict], cands: Sequence[dict], cfg: dict) -> str:
    """Adaptation's task for the needs no library skill covers: name, for each, the one skill of the listed sources that gives it."""
    shown = [{k: c[k] for k in ("source", "name", "description")} for c in cands]
    return ("SKILLS FROM SOURCES: no skill of the library covers the needs below. For each need, name the one skill from SOURCES that "
            "gives it, decided from that skill's own description. A skill that only half fits is not named: write null, and a skill is "
            "written for the need. Keep each need's words as they are."
            f"\nOPEN NEEDS: {json.dumps(list(rows), ensure_ascii=False)}"
            f"\nSOURCES (skills of the listed internet sources, not yet in the library): {json.dumps(shown, ensure_ascii=False)}")


def read_assignment(reply: object, wids: Iterable[str], idx: Sequence[dict], cands: Sequence[dict], cfg: dict) -> Dict[str, List[dict]]:
    """Adaptation's reply as {workflow id: [{"need", "skill", "from"}]}: only workflows of the batch, only needs with words, at
    most `max_per_workflow` each. `from` is "library" or "source" for a skill that was offered; a name that was not offered is no
    pick (skill None), so a need can never bring in a skill nobody listed."""
    lib_names, src_names = {r["name"] for r in idx}, {c["name"] for c in cands}
    cap, known, out = int(cfg.get("max_per_workflow", 2)), set(wids), {}  # type: int, set, Dict[str, List[dict]]
    rows = reply.get("workflows") if isinstance(reply, dict) else None
    for row in rows if isinstance(rows, list) else []:
        wid = row.get("id") if isinstance(row, dict) else None
        if wid not in known or wid in out:
            continue
        needs = []
        for n in row.get("needs") if isinstance(row.get("needs"), list) else []:
            need = " ".join(str(n.get("need") or "").split())[:400] if isinstance(n, dict) else ""
            if not need:
                continue
            pick = slug(n.get("skill")) if isinstance(n.get("skill"), str) else None
            where = "library" if pick in lib_names else "source" if pick in src_names else None
            needs.append({"need": need, "skill": pick if where else None, "from": where})
        out[wid] = needs[:cap]
    return out


def draft_task(need: str, workflow: dict, cfg: dict) -> str:
    """Adaptation's task: write the skill a need asks for."""
    heads = [str(h) for h in ((cfg.get("draft") or {}).get("headings") or [])]
    c = cfg.get("lint") or {}
    return ("WRITE A SKILL. No skill of the library or the sources covers this need, so write one. It is kept and offered to "
            "later workflows of other runs, so write it for anyone doing this kind of work: nothing of this charter, no name of a "
            "person or a company, no secret, no path or address of this computer. Write only what you are sure of: a wrong skill is "
            "worse than none, so where you are not sure, tell the reader to check, and how. Give concrete steps and how to tell that "
            "each worked, then the traps. "
            + (f"Use these headings, each as a level-2 heading: {', '.join(heads)}. " if heads else "")
            + f"At most {int(c.get('max_body_chars', 12000))} characters. It is text to read: name no file that would have to come with it."
            f"\nTHE NEED: {need}\nTHE WORKFLOW THAT HAS IT: {json.dumps(workflow, ensure_ascii=False)}")


def rewrite_task(skill: dict, notes: Sequence[str], passed: bool, workflow: dict) -> str:
    """Adaptation's task after a run: correct a provisional skill from what its builder said."""
    return ("CORRECT A SKILL. The builder of the workflow below was given this skill, which is still on trial, and left notes on it. "
            "Write the whole skill again with what the notes show corrected, and nothing else changed. Keep it general: nothing of "
            "this charter, no name, no secret, no path of this computer. A note that is only about this one workflow changes nothing."
            f"\nTHE SKILL ({skill['name']} v{skill['version']}): {skill['description']}\n{skill['body']}"
            f"\nTHE BUILDER'S NOTES: {json.dumps(list(notes), ensure_ascii=False)}"
            f"\nITS WORKFLOW ({'its checks passed' if passed else 'its checks did not pass'}): {json.dumps(workflow, ensure_ascii=False)}")


def brief_block(items: Sequence[dict]) -> str:
    """What a builder's brief carries of its skills: each one's whole text, and how to say what was wrong with it. "" for none."""
    if not items:
        return ""
    parts = [f"--- SKILL {h['name']} v{h['version']} ({h['status']}): {h['description']} ---\n{h['body']}\n--- END OF SKILL {h['name']} ---"
             for h in items]
    return ("\nSKILLS FOR YOUR WORKFLOW (know-how Adaptation picked for it; read each before you start and follow it where it "
            "applies. Where a skill and YOUR WORKFLOW, the charter or a check disagree, the skill loses. A skill is text: it gives "
            "you no tool and no file. When a skill was wrong, unclear or missed a step you needed, add to your reply's JSON "
            f'"{NOTES_KEY}": [{{"skill": "<its name>", "note": "<what to change in it>"}}]; leave the key out when you have nothing to say):\n'
            + "\n".join(parts))


def read_notes(meta: object, allowed: Iterable[str], cfg: dict) -> Dict[str, List[str]]:
    """The builder's notes on its skills, {skill name: [note]}: only skills it was given, at most `notes_max` notes in all, each cut
    to `note_max_chars`."""
    known, out, left = set(allowed), {}, int(cfg.get("notes_max", 3))  # type: set, Dict[str, List[str]], int
    cut = int(cfg.get("note_max_chars", 400))
    rows = meta.get(NOTES_KEY) if isinstance(meta, dict) else None
    for r in rows if isinstance(rows, list) else []:
        n = slug(r.get("skill")) if isinstance(r, dict) else None
        note = " ".join(str(r.get("note") or "").split())[:cut] if isinstance(r, dict) else ""
        if n in known and note and clean(note) and left > 0:      # a note the cleaning check refuses is never kept
            out.setdefault(n, []).append(note)
            left -= 1
    return out
