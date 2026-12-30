"""What the right column of a run shows about one workflow, and what the team decided without asking (D896).

    workflow(ctx, "W-3")   what it is for, the method, each check with its last result, what it runs on, what it asked and was asked, and how long
                           each file it wrote is; None for a workflow that the run does not have
    decisions(ctx)         the questions that Decide for me answered, with the answer it took, and what the plan assumed for a fact that nobody gave; what
                           an earlier run decided stands with that run, also when this one went on from it
    yours(ctx, "price.ts") the text of a file of the run as it is in the project folder now, when it was changed there after the team saved it

Sutra's own module. It reads the run's records, and of the project folder only a file that the run saved there. What no record says is empty, never a guess.
"""
import os
import re
from pathlib import Path

from . import j2, map_links, views
from .map_links import clip
from .went_on import took_over

MAX_BYTES = 2_000_000        # the lines of a larger file are not counted


def _snapshot(ctx):
    d = views._dir(ctx)
    if views._saved(ctx):
        return (j2.saved_snapshot_dir(d, ctx.run_id, 0) if d else None) or {}
    return views.effective_snapshot(ctx) or {}


def _checks(w):
    """Each check of the workflow once, in the order of its atoms, with the last result that names it. `met` is None while it has not run."""
    out = {}
    for atom in w.get("atoms") or []:
        if not isinstance(atom, dict):
            continue
        last = {str(r.get("check")): r for r in atom.get("results") or [] if isinstance(r, dict)}
        for c in atom.get("verification") or []:
            text = str(c.get("text") or "") if isinstance(c, dict) else ""
            r = last.get(text)
            if text.strip():
                met = r.get("pass") if r else None
                out[text] = {"text": clip(text), "met": met if isinstance(met, bool) else None, "note": clip(r.get("evidence")) if r and met is False else ""}
    planned = clip(w.get("completion_check"))
    return list(out.values()) or ([{"text": planned, "met": None, "note": ""}] if planned else [])


def _lines(d, path):
    full = os.path.realpath(os.path.join(d, path))
    if not full.startswith(os.path.realpath(d) + os.sep) or not os.path.isfile(full) or os.path.getsize(full) > MAX_BYTES:
        return None
    with open(full, "rb") as f:
        data = f.read()
    return None if b"\0" in data else len(data.splitlines())


def workflow(ctx, wid):
    d, snap = views._dir(ctx), _snapshot(ctx)
    w = next((x for x in snap.get("workflows") or [] if isinstance(x, dict) and x.get("id") == wid), None)
    if not w:
        return None
    how = views.workflow_how(snap, {wid}, d)
    keep = ("id", "asked_by", "to", "question", "answer", "answered_by", "status")
    asked = [{k: e.get(k) for k in keep} for e in views._board_doc(ctx).get("entries") or []
             if e.get("asked_by") == wid or str(e.get("to") or "").split(".")[0] == wid]
    made = map_links._files(d, {wid: w}).get(wid, {}) if d else {}
    return {"id": wid, "purpose": clip(w.get("purpose")), "method": map_links.method(w), "checks": _checks(w), "how": how[0] if how else None,
            "asked": asked, "lines": {path: _lines(d, path) for path in made}}


def _open_facts(d):
    plan = (j2._read(d, "realization.json", {}) or {}).get("plan")
    return [o for o in (plan.get("open_facts") if isinstance(plan, dict) else None) or [] if isinstance(o, dict)]


def decisions(ctx):
    d = views._dir(ctx)
    chat = j2._jsonl(d, "chat.jsonl") if d else []
    copied, earlier = took_over(d, chat) if d else (0, None)
    out, question = [], None
    for m in chat[copied:]:
        if m.get("who") == "identity" and m.get("pause"):
            question = m
        elif m.get("who") == "user" and question:      # the mark `auto` stands on lines of other agents too: only the answer in the owner's place counts
            if m.get("auto"):
                out.append({"id": f"answer-{m.get('id')}", "kind": "answer", "t": str(m.get("t") or ""), "text": clip(m.get("auto_label") or m.get("text")),
                            "about": clip(re.sub(r"^@\w+\s+", "", str(question.get("text") or ""))), "workflow": ""})
            question = None
    facts = _open_facts(d) if d else []
    before = _open_facts(earlier) if earlier else []      # the plan of the earlier run is taken over with what it assumed
    names = {w.get("name"): w["id"] for w in reversed(j2._read(d, "workflows.json", []) or []) if isinstance(w, dict) and w.get("id")} if d else {}
    for n, o in enumerate(facts):
        if o not in before and str(o.get("fact") or "").strip() and str(o.get("handling") or "").strip():
            out.append({"id": f"fact-{n}", "kind": "fact", "t": "", "text": clip(o["handling"]), "about": clip(o["fact"]), "workflow": names.get(o.get("workflow"), "")})
    return {"decisions": out}


def yours(ctx, name):
    """None for a file that was not changed, is no text or is over MAX_BYTES: only what `folder_changed` names is read, so no other path of the folder is."""
    from .host.export import folder_changed
    d = views._dir(ctx)
    changed = folder_changed(Path(d), ctx.run_id) if d and ctx.run_id else None
    if not changed or name not in changed["files"]:
        return None
    root = os.path.realpath(changed["folder"])
    full = os.path.realpath(os.path.join(root, name))
    if not full.startswith(root + os.sep) or not os.path.isfile(full) or os.path.getsize(full) > MAX_BYTES:
        return None
    try:
        return {"name": name, "text": Path(full).read_bytes().decode("utf-8")}
    except (OSError, UnicodeDecodeError):
        return None
