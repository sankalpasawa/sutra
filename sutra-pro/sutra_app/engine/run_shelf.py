"""The finished-work shelf (shelf/1, "Shelf 1"): the whole artifacts the saved runs produced. Sutra's own module, not a vendored file.

D785: the template library is deleted, its read side too (the shelf of templates, run templates, the template views). What it held
that is not a template moved here, unchanged but for the template parts: the finished-work shelf the Library page's Catalog tab
and the legacy /library page show (`shelf_artifacts`), the rows program sharing packs (`run_artifacts`, shared_share._pack_program)
and program_view reads, and `slug` and `lib_dir`. Old saved templates and templates.json files on disk are no longer read or shown.

    shelf_artifacts(run=None, root=None)   every whole artifact of every saved run, newest run first
    run_artifacts(run_dir)                 the whole artifacts one run produced
    run_facts(run_dir)                     what a run recorded about itself (title, date, live or mock, model)
"""
import hashlib
import json
import os
import re

from . import j2_studio, j2_types

HERE = os.path.dirname(os.path.abspath(__file__))
NOT_RECORDED = "not recorded"
SHELF_SCHEMA = "shelf/1"
RUN_ID = re.compile(r"^j2-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)")


def lib_dir():
    """The app's one library folder (J2_LIBRARY_DIR, else library/ beside this file): the passed outputs and workflow skills live in it."""
    return os.environ.get("J2_LIBRARY_DIR") or os.path.join(HERE, "library")


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", str(text or "").lower()).strip("-") or "template"


def _read(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def run_date(run_id):
    """The date and time in a run id (j2-20261103-184249 -> 2026-11-03 18:42:49), else "not recorded"."""
    m = RUN_ID.match(str(run_id or ""))
    return f"{m[1]}-{m[2]}-{m[3]} {m[4]}:{m[5]}:{m[6]}" if m else NOT_RECORDED


def run_facts(run_dir):
    """What a run recorded about itself: its business (goal.json), live or mock and the model (chat.jsonl's meta line),
    its date (its id). Missing records are "not recorded"."""
    rid = os.path.basename(run_dir.rstrip(os.sep))
    g = _read(os.path.join(run_dir, "goal.json")) or {}
    meta = {}
    try:
        with open(os.path.join(run_dir, "chat.jsonl"), encoding="utf-8") as f:
            first = json.loads(f.readline() or "{}")
        meta = first if first.get("meta") else {}
    except (OSError, ValueError):
        pass
    return {"run": rid, "date": run_date(rid), "business": j2_types.title_of(g) or NOT_RECORDED,      # D785: the one title reader
            "business_type": g.get("business_type") or NOT_RECORDED,
            "mock": bool(meta["mock"]) if "mock" in meta else NOT_RECORDED,
            "provider": meta.get("provider") or NOT_RECORDED, "model": meta.get("model") or NOT_RECORDED}


def type_data(name, run_dir=None):
    """What the shelf reads of a type, from data only: the deliverables this process declared and the records, with every field
    an entry leaves out taken from its form's entry, "{name}" filled in. A type it does not have is read from the run's own record
    of it (artifacts.json's row for that type). None when neither names it. No form or type name is compared anywhere: the fields
    say what the type is ("form", "output", "folder", "file", "label")."""
    d = {"types": j2_types.entries(), "forms": j2_types.forms()}      # D780: what this process declared, and the records
    e = next((t for t in d["types"] if t.get("name") == name), None)
    if e is None and run_dir:
        rows = (_read(os.path.join(run_dir, "artifacts.json")) or {}).get("rows") or []
        e = next((r for r in rows if isinstance(r, dict) and r.get("type") == name and r.get("kind") == "type"), None)
        e = {**e, "label": e.get("label") or e.get("name"), "name": name} if e else None
    if e is None and j2_types.NAME_RE.match(str(name or "")):      # D780: any well-formed name a run recorded is a deliverable
        e = j2_types.entry(name)
    if e is None:
        return None
    form = (d.get("forms") or {}).get(e.get("form"))
    out = {**(form if isinstance(form, dict) else {}), **e}
    return {k: (v.replace("{name}", str(name)) if isinstance(v, str) else v) for k, v in out.items()}


def run_types(run_dir):
    """{type name: type_data} of every output type a run can have made: the declared ones, then the types only the run's own
    artifacts.json records."""
    names = list(j2_types.names())
    for r in (_read(os.path.join(run_dir, "artifacts.json")) or {}).get("rows") or []:
        if isinstance(r, dict) and r.get("kind") in ("type", None) and r.get("type") and r["type"] not in names:      # D780: no list to find it in
            names.append(r["type"])
    return {n: t for n in names for t in [type_data(n, run_dir)] if t}


def folder_of(t):
    """The folder a type's builder writes its files in, inside the run folder (the type data's "folder"), else None: a
    type with one is a folder of files, whatever it is called."""
    f = str((t or {}).get("folder") or "").strip().strip("/")
    return f if f and not f.startswith(".") and ".." not in f.split("/") else None


def folder_files(run_dir, folder):
    """The files of a run's output folder, as sorted paths inside it (hidden files and caches left out)."""
    root, out = os.path.join(run_dir, folder), []
    for d, dirs, files in os.walk(root):
        dirs[:] = sorted(x for x in dirs if not x.startswith((".", "__")))
        out += [os.path.relpath(os.path.join(d, f), root).replace(os.sep, "/") for f in files if not f.startswith(".")]
    return sorted(out)


def runs_root(root=None):
    """The folder of saved runs: the one given, else J2_RUNS_DIR, else runs/ beside this file (as j2.py reads it)."""
    return root or os.environ.get("J2_RUNS_DIR") or os.path.join(HERE, "runs")


def _run_dirs(root=None):
    """Every saved run folder that recorded a charter or its workflows, newest first."""
    root = runs_root(root)
    names = sorted((n for n in os.listdir(root) if RUN_ID.match(n)), reverse=True) if os.path.isdir(root) else []
    return [os.path.join(root, n) for n in names
            if os.path.isfile(os.path.join(root, n, "goal.json")) or os.path.isfile(os.path.join(root, n, "workflows.json"))]


def run_artifacts(run_dir):
    """The whole artifacts one run produced: one entry per output type whose file (or folder of files) is in the run
    folder, with the run's business and date and its checks."""
    run_dir = os.path.abspath(run_dir).rstrip(os.sep)
    rid = os.path.basename(run_dir)
    facts = run_facts(run_dir)
    wfs = _read(os.path.join(run_dir, "workflows.json")) or []
    summary = _read(os.path.join(run_dir, "summary.json")) or {}
    rows = {r.get("type"): r for r in (_read(os.path.join(run_dir, "artifacts.json")) or {}).get("rows") or [] if isinstance(r, dict)}
    out = []
    for k, t in run_types(run_dir).items():
        folder = folder_of(t)
        files = folder_files(run_dir, folder) if folder else []
        file = str(t.get("file") or "")
        if not (files if folder else file and "*" not in file and os.path.isfile(os.path.join(run_dir, file))):
            continue
        mine = [w for w in wfs if isinstance(w, dict) and str(w.get("id")) in set(map(str, (rows.get(k) or {}).get("workflows") or []))]
        checks = {"workflows": {"done": sum(1 for w in mine if w.get("status") == "done" and not j2_studio.flagged(w, mine)), "of": len(mine)} if mine else NOT_RECORDED}      # P136 (D614)
        if summary.get("output_type") == k:
            for name in ("conditions", "necessary_conditions"):
                c = summary.get(name)
                if isinstance(c, dict) and "met" in c and "total" in c:
                    checks["conditions"] = {"met": c["met"], "of": c["total"]}
                    break
            dw = summary.get("done_when")
            if isinstance(dw, list) and dw:
                checks["done_when"] = {"passed": sum(1 for x in dw if isinstance(x, dict) and (x.get("pass") is True or str(x.get("verdict")).upper() == "PASS")), "of": len(dw)}
        valid = (_read(os.path.join(run_dir, f"{k}.json")) or {}).get("valid") if not folder else None
        if isinstance(valid, bool):
            checks["data_valid"] = valid
        data_file = f"{k}.json" if not folder and os.path.isfile(os.path.join(run_dir, f"{k}.json")) else file if file.endswith(".json") else None
        listing = {"folder": folder, "files": [{"path": f, "bytes": os.path.getsize(os.path.join(run_dir, folder, f)),
                                                 "sha256": hashlib.sha256(open(os.path.join(run_dir, folder, f), "rb").read()).hexdigest()} for f in files]} if folder else None
        out.append({"id": f"{rid}/{k}", "run": rid, "type": k, "label": str(t.get("label") or k), "tag": str(t.get("tag") or ""),
                    "data_file": data_file, "listing": listing,
                    "business": facts["business"], "business_type": facts["business_type"], "date": facts["date"], "mock": facts["mock"],
                    "status": summary.get("status") or NOT_RECORDED, "checks": checks,
                    "file": (folder + "/") if folder else file, "files": files, "preview": t.get("preview") or ("folder" if folder else None)})
    return out


_ARTS = {}


def _all_artifacts(root=None):
    """Every run's whole artifacts, read again only when a run folder, its summary or the declared types changed."""
    dirs = _run_dirs(root)
    stamp = lambda p: os.path.getmtime(p) if os.path.exists(p) else None  # noqa: E731
    key = (runs_root(root), tuple(j2_types.names()), tuple((d, stamp(d), stamp(os.path.join(d, "summary.json"))) for d in dirs))
    if _ARTS.get("key") != key:
        _ARTS.update(key=key, rows=[a for d in dirs for a in run_artifacts(d)])
    return [dict(a) for a in _ARTS["rows"]]


def shelf_artifacts(run=None, root=None):
    """Shelf 1: every whole artifact of every saved run, newest run first. run: the entries of that run are marked."""
    arts = _all_artifacts(root)
    for a in arts:
        a["highlight"] = bool(run) and a["run"] == run
    return {"schema": SHELF_SCHEMA, "shelf": "artifacts", "run": run or None, "runs_dir": os.path.basename(runs_root(root).rstrip(os.sep)),
            "artifacts": arts}
