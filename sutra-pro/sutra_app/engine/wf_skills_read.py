"""wf_skills_read: the read-only half of the workflow skill library (D679, P195). Sutra's own module, not a vendored file.

Everything here only reads: the settings, a skill's record, the text of a version (checked against its hash), its uses, its replays,
and what a list shows of it. `wf_skills` holds the writes and imports these; the Vault imports this module alone, for it may import
nothing that writes (tests/orchestrator/test_vault_readonly.py scans this file too). Python 3.9 syntax throughout.
"""
import hashlib
import json
import os
import re
from typing import Dict, List, Optional, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))


SCHEMA = "workflow-skill/1"


PROVISIONAL, PROVEN, DROPPED = "provisional", "proven", "dropped"


STATUSES = (PROVISIONAL, PROVEN, DROPPED)


RUN_DIR = "workflow_skills"      # in a run folder: <wid>.json, what its builder was given


SETTINGS_FILE = "settings.json"


FILE = "SKILL.md"


_DEFAULTS = {}  # type: Dict[str, dict]


_SLUG = re.compile(r"[^a-z0-9]+")


def lib_dir() -> str:
    """The library folder, as j2_template_lib.lib_dir reads it."""
    return os.environ.get("J2_LIBRARY_DIR") or os.path.join(HERE, "library")


def root(lib: Optional[str] = None) -> str:
    return os.path.join(lib or lib_dir(), "skills")


def defaults(path: Optional[str] = None) -> dict:
    """`wf_skills.json`, read once (cached per path)."""
    key = path or ""
    if key not in _DEFAULTS:
        with open(path or os.path.join(HERE, "wf_skills.json"), encoding="utf-8") as f:
            _DEFAULTS[key] = json.load(f)
    return _DEFAULTS[key]


def settings(lib: Optional[str] = None) -> dict:
    """The defaults with the library's own `settings.json` laid over them: a key of the override replaces the default's, and an
    object is merged one level deep. A missing or damaged override changes nothing."""
    out = {k: (dict(v) if isinstance(v, dict) else v) for k, v in defaults().items()}
    over = _load(os.path.join(root(lib), SETTINGS_FILE))
    for k, v in (over or {}).items():
        out[k] = {**out[k], **v} if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def slug(name: object) -> Optional[str]:
    """A name as the library keeps it: lower case, letters and digits joined by hyphens. None when nothing is left."""
    s = _SLUG.sub("-", str(name or "").lower()).strip("-")
    return s or None


def parse(text: object) -> Tuple[Dict[str, str], str]:
    """(front matter, body) of a SKILL.md. The front matter is read as plain `key: value` lines (a value may go on over indented
    lines, after `|` or `>` too); a text without one has an empty front matter and is all body."""
    s = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    if not s.startswith("---\n"):
        return {}, s.strip()
    end = s.find("\n---", 3)
    if end < 0:
        return {}, s.strip()
    meta, key = {}, None  # type: Dict[str, str], Optional[str]
    for line in s[4:end].split("\n"):
        m = re.match(r"^([A-Za-z][\w-]*):[ \t]*(.*)$", line)
        if m:
            key, val = m.group(1).lower(), m.group(2).strip()
            meta[key] = "" if val in ("|", ">", "|-", ">-", "|+", ">+") else val.strip("\"'")
        elif key and line.strip() and line[:1] in " \t":
            meta[key] = (meta[key] + " " + line.strip()).strip()
        else:
            key = None
    rest = s[end + 4:]
    return meta, rest[rest.find("\n") + 1:].strip() if "\n" in rest else ""


def sha_of(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _load(path: str) -> Optional[dict]:
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return None
    return d if isinstance(d, dict) else None


def names(lib: Optional[str] = None) -> List[str]:
    """Every skill of the library, dropped ones too, by name."""
    r = root(lib)
    try:
        found = sorted(os.listdir(r))
    except OSError:
        return []
    return [n for n in found if n[:1] not in "_." and n == slug(n) and os.path.isfile(os.path.join(r, n, "skill.json"))]


def read(name: object, lib: Optional[str] = None) -> Optional[dict]:
    """A skill's record, or None when it is missing or not a record."""
    n = slug(name)
    rec = _load(os.path.join(root(lib), n, "skill.json")) if n else None
    if rec is None or rec.get("schema") != SCHEMA or rec.get("name") != n or rec.get("status") not in STATUSES \
            or not isinstance(rec.get("versions"), list) or not isinstance(rec.get("version"), int):
        return None
    got = [e.get("version") for e in rec["versions"] if isinstance(e, dict) and isinstance(e.get("sha"), str)]
    if got != list(range(1, len(rec["versions"]) + 1)) or rec["version"] != len(got) or not got:
        return None      # versions 1..n, each with its hash, and the newest is n: anything else is a damaged record
    return rec


def _entry(rec: dict, version: Optional[int]) -> Optional[dict]:
    v = rec["version"] if version is None else version
    return next((e for e in rec["versions"] if isinstance(e, dict) and e.get("version") == v), None)


def text(name: object, version: Optional[int] = None, lib: Optional[str] = None) -> Optional[str]:
    """The stored SKILL.md of a version (the newest by default), or None when it is missing or no longer has the sha256 the
    record holds: a version's text never changes, so a changed file is not that version."""
    rec = read(name, lib)
    return _text_of(rec, version, lib) if rec else None


def _text_of(rec: dict, version: Optional[int], lib: Optional[str]) -> Optional[str]:
    """The stored text of a version of THIS record (it is never read again, so the version, its hash and its text agree)."""
    e = _entry(rec, version)
    if e is None:
        return None
    try:
        with open(os.path.join(root(lib), rec["name"], f"v{e['version']}", FILE), encoding="utf-8", newline="") as f:
            s = f.read()
    except OSError:
        return None
    return s if sha_of(s) == e.get("sha") else None


def handout(name: object, lib: Optional[str] = None) -> Optional[dict]:
    """What a builder may be given of a skill: {"name", "version", "status", "description", "body", "sha"} of its newest
    version, or None for a skill that is missing, dropped, or whose text is not the recorded one. Nothing else hands a skill out."""
    rec = read(name, lib)
    return handout_of(rec, lib) if rec is not None else None


def handout_of(rec: dict, lib: Optional[str] = None) -> Optional[dict]:
    """The handout of THIS record (read once by the caller): its status, version and text agree. None for a dropped skill or a text
    that is not the recorded one."""
    if rec["status"] == DROPPED:
        return None
    s = _text_of(rec, None, lib)
    if s is None:
        return None
    meta, body = parse(s)
    return {"name": rec["name"], "version": rec["version"], "status": rec["status"], "description": meta.get("description", ""),
            "body": body, "sha": sha_of(s)}


def uses(name: object, lib: Optional[str] = None) -> List[dict]:
    n = slug(name)
    out = []  # type: List[dict]
    try:
        with open(os.path.join(root(lib), n or "_", "uses.jsonl"), encoding="utf-8") as f:
            for line in f:
                try:
                    u = json.loads(line)
                except ValueError:
                    continue
                if isinstance(u, dict):
                    out.append(u)
    except OSError:
        pass
    return out


def counts(rec: dict, lib: Optional[str] = None) -> Dict[str, int]:
    """{"used", "passed", "failed"} of a skill, over the uses of its present trial: the versions from `since` on."""
    since = rec.get("since") if isinstance(rec.get("since"), int) else 1
    mine = [u for u in uses(rec["name"], lib) if isinstance(u.get("version"), int) and u["version"] >= since]
    ok = sum(1 for u in mine if u.get("passed") is True)
    return {"used": len(mine), "passed": ok, "failed": len(mine) - ok}


def ready(rec: dict, lib: Optional[str] = None, cfg: Optional[dict] = None) -> bool:
    """A provisional skill that has been used enough, and passed once, to be worth a promotion test."""
    c = counts(rec, lib)
    need = int(((cfg or settings(lib)).get("promotion") or {}).get("ready_after_uses", 2))
    return rec["status"] == PROVISIONAL and c["used"] >= need and c["passed"] >= 1 and find_replay(rec, lib) is not None


def find_replay(rec: dict, lib: Optional[str] = None) -> Optional[dict]:
    """The newest runnable replay of a use of the skill's present trial (a passed use before a failed one), or None: without one there
    is no workflow to build again, so no test."""
    since = rec.get("since") if isinstance(rec.get("since"), int) else 1
    mine = [u for u in uses(rec["name"], lib) if u.get("replay") and isinstance(u.get("version"), int) and u["version"] >= since]
    for u in sorted(mine, key=lambda u: (u.get("passed") is True, u.get("at") or 0), reverse=True):
        r = read_replay(u["replay"], lib)
        if r is not None and runnable(r):
            return {**r, "used_version": u.get("version")}      # the version that build was given
    return None


def _workflow_name(replay: dict) -> Optional[str]:
    """The kept build's workflow as a person knows it: its name, else its id."""
    w = replay.get("workflow") if isinstance(replay.get("workflow"), dict) else {}
    name = w.get("name") or w.get("id")
    return str(name)[:120] if name else None


def version_view(name: object, version: int, lib: Optional[str] = None) -> Optional[dict]:
    """An earlier version of a skill as a note shows it: its own text and hash, and where the skill stands now. None when it is not
    an earlier version or its text is not the recorded one."""
    rec = read(name, lib)
    if rec is None or not isinstance(version, int) or not 1 <= version < rec["version"] or _text_of(rec, version, lib) is None:
        return None
    return {"name": rec["name"], "version": version, "newest": rec["version"], "status": rec["status"], "old": True}


def runnable(replay: dict) -> bool:
    """A replay a test can build again: the folder as it stood was kept whole, and its builder had tools."""
    tools = replay.get("tools")
    return replay.get("snapshot") is True and replay.get("before") is not None and isinstance(tools, dict) and bool(tools.get("tools"))


def view(name: object, lib: Optional[str] = None, cfg: Optional[dict] = None) -> Optional[dict]:
    """A skill as a list shows it."""
    rec = read(name, lib)
    if rec is None:
        return None
    e = _entry(rec, None) or {}
    c, cfg = counts(rec, lib), cfg or settings(lib)
    rows = uses(rec["name"], lib)
    mine = [u for u in rows if u.get("version") == rec["version"]]
    is_ready = ready(rec, lib, cfg)
    rp = find_replay(rec, lib) if is_ready else None
    return {"name": rec["name"], "description": rec.get("description", ""), "status": rec["status"], "version": rec["version"],
            **c, "last_used": max([u["at"] for u in rows if isinstance(u.get("at"), int)], default=None), "version_used": len(mine), "version_passed": sum(1 for u in mine if u.get("passed") is True),
            "ready": is_ready, "replay_version": rp.get("used_version") if rp else None,
            "replay_id": rp.get("id") if rp else None, "replay_workflow": _workflow_name(rp) if rp else None, "waiting": None if is_ready or rec["status"] != PROVISIONAL else waiting(rec, c, lib, cfg),
            "source": e.get("source"), "made_by": (rec["versions"][0] or {}).get("made_by"),
            "at": e.get("at"), "made_at": (rec["versions"][0] or {}).get("at"), "why": rec.get("why"), "test": rec.get("test")}


def waiting(rec: dict, c: Dict[str, int], lib: Optional[str], cfg: dict) -> str:
    """Why a skill on trial is not ready for its test, in plain words: what it still needs."""
    need = int((cfg.get("promotion") or {}).get("ready_after_uses", 2))
    if c["used"] < need:
        left = need - c["used"]
        return f"It needs {left} more build{'s' if left != 1 else ''} to use it before it can be tested."
    if c["passed"] < 1:
        return "It needs one build that used it to pass its checks before it can be tested."
    return ("No build that used it kept its folder whole for a test (a build with tools keeps one; a folder over the size limit, "
            "one with a secret file, or an old one does not). The next build with tools that uses it makes it ready.")


def _replay_dir(rid: str, lib: Optional[str]) -> str:
    return os.path.join(root(lib), "_replays", rid)


def read_replay(rid: object, lib: Optional[str] = None) -> Optional[dict]:
    """A kept replay: {"task", "tools", "checks", "workflow", "snapshot", "before": its folder or None, "extras": [(where the builder
    found it, relative to its folder; the kept copy)]}, or None. A kept input folder that is missing leaves no folder to build in."""
    rid = slug(rid)
    d = _replay_dir(rid, lib) if rid else None
    rec = _load(os.path.join(d, "replay.json")) if d else None
    if rec is None or not isinstance(rec.get("task"), str):
        return None
    before = os.path.join(d, "before")
    rels = rec.get("extra") if isinstance(rec.get("extra"), list) else []
    extras = [(str(r), os.path.join(d, "extra", str(n))) for n, r in enumerate(rels)]
    whole = rec.get("snapshot") is True and os.path.isdir(before) and all(os.path.isdir(p) for _, p in extras)
    return {**rec, "id": rid, "before": before if whole else None, "extras": extras if whole else []}
