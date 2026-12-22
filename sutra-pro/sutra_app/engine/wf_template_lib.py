"""wf_template_lib: the library of workflow templates (D815, P278). Sutra's own module, not a vendored file.

A run writes a template for each workflow and code checks the files against it (wf_template.py, D628). A template whose files all
passed is kept here when its workflow is built, and the next plan is shown the ones that fit its goal, to start from. No model call
is made for either, and neither may fail a run: an error is a warning.

    <J2_LIBRARY_DIR>/workflow-templates/<name>/template.json    {"schema", "name", "purpose", "version", "versions": [...], "uses": [...]}
                                               v<N>.md          version N, for people to read (the Library)

A version is never changed: other rules are version N+1, the same rules are one more use. Off while J2_WORKFLOW_TEMPLATES is off or
no library folder is named. Python 3.9 syntax throughout.
"""
import hashlib
import json
import os
import re
import time
from typing import Any, Dict, List, Optional

from . import wf_template
from .wf_skills import _load, _write, clean
from .wf_skills_read import slug

SCHEMA = "workflow-template-library/1"
DIR = "workflow-templates"
OFFER_MAX = 12           # templates shown to a plan
OFFER_CHARS = 9000       # and their size together
FIT_WORDS = 2            # words a template's name and purpose must share with the goal
FIT_SHARE = 0.25         # and the share of its own words those are
_WORD = re.compile(r"[a-z0-9]{4,}")
_COMMON = frozenset("with from that this into each when then than only every them they their your have will must file files write writes "
                    "build builds make makes using used uses data".split())


def root() -> Optional[str]:
    """The folder, or None while the feature is off."""
    lib = os.environ.get("J2_LIBRARY_DIR")
    return os.path.join(lib, DIR) if lib and wf_template.on() else None


def _bare(t: dict) -> dict:
    """A template without the name of the one it started from: what makes two of them the same."""
    return {k: v for k, v in t.items() if k != "base"}


def _sha(t: dict) -> str:
    return hashlib.sha256(json.dumps(_bare(t), sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def load(name: object) -> Optional[dict]:
    r, s = root(), slug(name)
    rec = _load(os.path.join(r, s, "template.json")) if r and s else None
    return rec if rec and rec.get("schema") == SCHEMA and isinstance(rec.get("versions"), list) and rec["versions"] else None


def everything() -> List[dict]:
    r = root()
    names = sorted(os.listdir(r)) if r and os.path.isdir(r) else []
    return [x for n in names if (x := load(n))]


def readable(rec: dict, v: dict) -> str:
    """One version as a note."""
    t = v["template"]
    out = [f"# {rec['name']}", rec.get("purpose") or "", f"Version {v['version']}. A builder's files are checked by code against these rules."]
    for f in t.get("files") or []:
        out.append(f"## {f['path']}\n\n" + "\n".join(f"- {wf_template.describe(r)}" for r in f.get("rules") or []))
    if t.get("unchecked"):
        out.append("## Not checked by code\n\n" + "\n".join(f"- {u.get('from')}: {u.get('why')}" for u in t["unchecked"]))
    return "\n\n".join(x for x in out if x) + "\n"


def save(name: str, purpose: str, template: dict, made_by: Dict[str, str]) -> Optional[str]:
    """Keep a template that passed: "<name> v<N>", or None when the cleaning check (a secret, a home path, an email) refuses it."""
    from .j2_template_lib import _library_lock
    base = load(template.get("base"))
    s = base["name"] if base else slug(name)
    r = root()
    if not r or not s or clean(json.dumps(_bare(template), ensure_ascii=False)) is None:
        return None
    purpose = clean(purpose) or ""
    with _library_lock():
        rec = load(s) or {"schema": SCHEMA, "name": s, "purpose": purpose, "version": 0, "versions": [], "uses": []}
        sha, now = _sha(template), int(time.time())
        v = next((x for x in rec["versions"] if x["sha"] == sha), None)
        if v is None:
            v = {"version": rec["version"] + 1, "sha": sha, "template": _bare(template), "made_by": made_by, "at": now}
            rec["versions"].append(v)
            rec["version"], rec["purpose"] = v["version"], purpose or rec["purpose"]
        use = {"version": v["version"], **made_by}
        if not any({k: u.get(k) for k in use} == use for u in rec["uses"]):
            rec["uses"].append({**use, "at": now})
        os.makedirs(os.path.join(r, s), exist_ok=True)
        _write(os.path.join(r, s, f"v{v['version']}.md"), readable(rec, v))
        _write(os.path.join(r, s, "template.json"), json.dumps(rec, indent=1, ensure_ascii=False))
    return f"{s} v{v['version']}"


def _words(text: str) -> set:
    return set(_WORD.findall(text.lower())) - _COMMON


def fitting(goal: str) -> List[dict]:
    """The library's templates whose name and purpose share enough words with the goal, best first, the more used first among equals."""
    want, found = _words(goal), []
    for rec in everything():
        mine = _words(f"{rec['name'].replace('-', ' ')} {rec.get('purpose') or ''}")
        both = len(mine & want)
        if both >= FIT_WORDS and both / len(mine) >= FIT_SHARE:
            found.append((both / len(mine), len(rec.get("uses") or []), rec["name"], rec))
    return [x[3] for x in sorted(found, key=lambda x: (-x[0], -x[1], x[2]))[:OFFER_MAX]]


def _guarded(run: Any, what: str, fn: Any, default: Any) -> Any:
    try:
        return fn()
    except Exception as e:      # noqa: BLE001  (the library may never fail a run)
        run.post("system", f"Warning: template library: {what} failed, so the work goes on without it ({type(e).__name__}: {str(e)[:200]}).", warning=True)
        return default


def offer(run: Any) -> str:
    """What the planner is told: the templates that fit this goal. Empty when there is none."""
    return _guarded(run, "reading it", lambda: _offer(run), "") if root() else ""


def _offer(run: Any) -> str:
    goal = run.goal or {}
    rows, left = [], OFFER_CHARS
    for rec in fitting("\n".join([str(goal.get("statement") or ""), *map(str, goal.get("done_when") or []), str(run.request or "")])):
        row = json.dumps({"base": rec["name"], "purpose": rec.get("purpose"), "template": rec["versions"][-1]["template"]}, ensure_ascii=False)
        if len(row) <= left:
            rows.append(row)
            left -= len(row)
    if not rows:
        return ""
    run._event("adaptation", "templates_offered", ", ".join(json.loads(r)["base"] for r in rows))
    return ("\n\nTEMPLATE LIBRARY: templates whose files passed their checks in earlier runs. When one fits a workflow, start that workflow's "
            "template from it: keep the rules that hold here, change the paths, names and values to this goal's, and add \"base\": \"<its base>\" "
            "to the template. Drop a rule this charter does not ask for, and never shape the plan to fit a template. When none fits, write a "
            "new one without \"base\".\n" + "\n".join(rows))


def keep(run: Any, w: dict, ok: bool) -> None:
    """After a build: its template goes to the library when the workflow is built and every file of the template passed."""
    if ok and root():
        _guarded(run, "saving a template", lambda: _keep(run, w), None)


def _keep(run: Any, w: dict) -> None:
    rec = run._tpl_read(f"{w['id']}.json")
    if rec is None or rec.get("blamed"):
        return
    sha = {wf_template.norm_path(p) for p, x in (rec.get("sha") or {}).items() if x}
    files = [f for f in rec["template"].get("files") or [] if isinstance(f, dict)]
    if not files or any(wf_template.norm_path(f.get("path")) not in sha for f in files):
        return
    made_by = {"run": os.path.basename(os.path.normpath(str(run.dir))), "workflow": str(w["id"])}
    got = save(rec.get("plan") or w.get("name") or "", str(w.get("purpose") or ""), rec["template"], made_by)
    run._event("code", "template_kept", f"{w['id']}: " + (got or "not kept: the cleaning check found a secret, a home path or an email in it"))
