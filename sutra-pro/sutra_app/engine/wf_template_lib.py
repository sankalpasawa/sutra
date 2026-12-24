"""wf_template_lib: the library of workflow templates (D861, D873, P311). Sutra's own module, not a vendored file.

A run writes a template for each workflow and code checks the files against it (wf_template.py, D628). A template whose files all
passed is kept here when its workflow is built. Before the next plan, Adaptation reads one line on each and picks the ones that fit
(one call, as it picks skills), and the plan is shown those in full, to start from. An error is a warning: neither may fail a run.

    <J2_LIBRARY_DIR>/workflow-templates/<name>/template.json    {"schema", "name", "purpose", "use_when", "version", "versions": [...], "uses": [...]}
                                               v<N>.md          version N, for people to read (the Library)

A version is never changed: other kinds of rules are version N+1; the same kinds, whatever names and paths they hold, are one more
use. A use is passed or failed, and a template that failed its last DROP_AFTER uses is not offered. Off while J2_WORKFLOW_TEMPLATES is off or
no library folder is named. Python 3.9 syntax throughout.
"""
import json
import os
import time
from typing import Any, Dict, List, Optional

from . import wf_template
from .wf_skills import _load, _write, clean
from .wf_skills_read import slug

SCHEMA = "workflow-template-library/1"
DIR = "workflow-templates"
INDEX_MAX = 40           # templates Adaptation reads a line on
OFFER_MAX = 20           # templates shown to a plan in full
OFFER_CHARS = 24000      # and their size together
DROP_AFTER = 3           # failures in a row that take a template off the list
PICK_FMT = '{"picks": [{"name": str (a name from LIBRARY), "why": str (the work of this goal it fits)}] ([] when none fits)}'


def root() -> Optional[str]:
    """The folder, or None while the feature is off."""
    lib = os.environ.get("J2_LIBRARY_DIR")
    return os.path.join(lib, DIR) if lib and wf_template.on() else None


def _bare(t: dict) -> dict:
    """A template without what is about the library: the one it started from, and when to use it."""
    return {k: v for k, v in t.items() if k not in ("base", "use_when")}


def _shape(t: dict) -> list:
    """The formats of its files and the kinds of their rules, no name, path or value: what makes two templates the same."""
    return sorted([str(f.get("format")), sorted({str(r.get("rule")) for r in f.get("rules") or []})] for f in t.get("files") or [])


def load(name: object) -> Optional[dict]:
    r, s = root(), slug(name)
    rec = _load(os.path.join(r, s, "template.json")) if r and s else None
    return rec if rec and rec.get("schema") == SCHEMA and isinstance(rec.get("versions"), list) and rec["versions"] else None


def everything() -> List[dict]:
    r = root()
    names = sorted(os.listdir(r)) if r and os.path.isdir(r) else []
    return [x for n in names if (x := load(n))]


def _passed(rec: dict) -> List[bool]:
    return [u.get("passed", True) for u in rec.get("uses") or []]      # a use from before D873 is a pass: only those were kept


def index() -> List[dict]:
    """What Adaptation picks from: a line for each template that did not fail its last DROP_AFTER uses, the better record first."""
    rows = []
    for rec in everything():
        ok = _passed(rec)
        if len(ok) < DROP_AFTER or any(ok[-DROP_AFTER:]):
            rows.append({"name": rec["name"], "use_when": rec.get("use_when") or rec.get("purpose"),
                         "files": [f"{f['path']} ({f['format']})" for f in rec["versions"][-1]["template"]["files"]], "used": len(ok), "passed": sum(ok)})
    return sorted(rows, key=lambda r: (r["used"] - 2 * r["passed"], r["name"]))[:INDEX_MAX]


def readable(rec: dict, v: dict) -> str:
    """One version as a note."""
    t, ok = v["template"], _passed(rec)
    out = [f"# {rec['name']}", rec.get("purpose") or "", rec.get("use_when") or "",
           f"Version {v['version']}. Used {len(ok)} times, passed {sum(ok)}. A builder's files are checked by code against these rules."]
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
    purpose, use_when = clean(purpose) or "", clean(str(template.get("use_when") or "")) or ""
    with _library_lock():
        rec = load(s) or {"schema": SCHEMA, "name": s, "purpose": purpose, "version": 0, "versions": [], "uses": []}
        v = next((x for x in reversed(rec["versions"]) if _shape(x["template"]) == _shape(template)), None)
        if v is None:
            v = {"version": rec["version"] + 1, "template": _bare(template), "made_by": made_by, "at": int(time.time())}
            rec["versions"].append(v)
            rec["version"], rec["purpose"] = v["version"], purpose or rec["purpose"]
        rec["use_when"] = rec.get("use_when") or use_when
        _use(rec, v, made_by, True)
    return f"{s} v{v['version']}"


def _use(rec: dict, v: dict, made_by: Dict[str, str], passed: bool) -> None:
    """One use of version v, written with the record. A workflow built again has one use, its last."""
    mine = {k: made_by.get(k) for k in ("run", "workflow")}
    rec["uses"] = [u for u in rec["uses"] if {k: u.get(k) for k in mine} != mine] + [{"version": v["version"], **made_by, "passed": passed, "at": int(time.time())}]
    d = os.path.join(str(root()), rec["name"])
    os.makedirs(d, exist_ok=True)
    _write(os.path.join(d, f"v{v['version']}.md"), readable(rec, v))
    _write(os.path.join(d, "template.json"), json.dumps(rec, indent=1, ensure_ascii=False))


def _guarded(run: Any, what: str, fn: Any, default: Any) -> Any:
    try:
        return fn()
    except Exception as e:      # noqa: BLE001  (the library may never fail a run)
        run.post("system", f"Warning: template library: {what} failed, so the work goes on without it ({type(e).__name__}: {str(e)[:200]}).", warning=True)
        return default


def offer(run: Any) -> str:
    """What the planner is told: the templates Adaptation picked for this goal. Empty when there is none."""
    return _guarded(run, "reading it", lambda: _offer(run), "") if root() else ""


def _offer(run: Any) -> str:
    idx = index()
    if not idx:
        return ""
    got = run.call("adaptation", PICK_FMT, "TEMPLATES: the plan for this goal is written next. A template is the rules that code checks a workflow's "
                   "files against, kept because files built to it passed. Name each template of LIBRARY that work of this goal could start from, best "
                   "first: the kind of work and of file must fit; names, paths and the project it came from need not, since the plan changes those. "
                   f"Prefer the better record (used, passed), and of two for the same work name one. At most {OFFER_MAX}.\n"
                   f"LIBRARY: {json.dumps(idx, ensure_ascii=False)}", lambda: json.dumps({"picks": []}), max_tokens=1500)
    names = [str(p.get("name")) for p in (got.get("picks") if isinstance(got, dict) else None) or [] if isinstance(p, dict)]
    rows, left = [], OFFER_CHARS
    for rec in [load(n) for n in dict.fromkeys(names) if n in {r["name"] for r in idx}][:OFFER_MAX]:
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
    """After a build: its template goes to the library when the workflow is built and every file of the template passed. When the workflow
    failed and a file of the template did not pass, the template it started from has a failed use."""
    if root():
        _guarded(run, "saving a template", lambda: _keep(run, w, ok), None)


def _keep(run: Any, w: dict, ok: bool) -> None:
    rec = run._tpl_read(f"{w['id']}.json")
    if rec is None or rec.get("blamed"):
        return
    sha = {wf_template.norm_path(p) for p, x in (rec.get("sha") or {}).items() if x}
    files = [f for f in rec["template"].get("files") or [] if isinstance(f, dict)]
    missed = any(wf_template.norm_path(f.get("path")) not in sha for f in files)
    made_by = {"run": os.path.basename(os.path.normpath(str(run.dir))), "workflow": str(w["id"])}
    if not ok and missed:
        from .j2_template_lib import _library_lock
        with _library_lock():
            if base := load(rec["template"].get("base")):
                _use(base, base["versions"][-1], made_by, False)
    if not ok or missed or not files:
        return
    got = save(rec.get("plan") or w.get("name") or "", str(w.get("purpose") or ""), rec["template"], made_by)
    run._event("code", "template_kept", f"{w['id']}: " + (got or "not kept: the cleaning check found a secret, a home path or an email in it"))
