"""What a run's records say about its workflows beyond map/1, for the circles of the Map tab (D896).

    links(run folder, map/1) -> the same map, with `groups`, and on each workflow:
        purpose, stage, cycle   from workflows.json, as the plan and the engine wrote them. `purpose` says what was missing before the work began
        covers                  what you asked for that it takes care of, in the words of the charter (`covers_text`)
        method                  how the plan says it is made: the steps of its first atom that has any
        later                   the workflow that took its place (`superseded_by`), or that took over its real run when that failed (`real_run_retired_by`),
                                or that does its work after the run was stopped in the middle of it (`went_on.taken_on`)
        revises                 the workflow whose work it fixes (`revises`, or `fix_of` as the engine names it for a fault of the review)
        awaiting_real_run       it is built, and its program has not run with the real data yet: it does not count as built (`j2_studio.UNSETTLED`)
        unbuilt                 nobody ever began it: the engine gave it up because something that it needs was not built
        stopped                 it was at work when the run was stopped, so it was cut off and did not fail
        not_needed              it was cut off, and nothing of it is left to do (`went_on.done_by_others`)
        files                   the files it wrote: [{path, size, t}], from workflow_artifacts.jsonl; when it has no row there, the outputs of
                                its plan that stand in the run folder and that no other workflow noted. One that never began has none
        plans                   the files that its plan says it makes (`outputs`), also before it begins
        given                   the files of this run that it was handed by name (`context` of its atoms). Most reads name only the
                                workflow, and stay in `reads`: a file nobody wrote down is never guessed
    groups: [{id, name, workflow, holds}], one for each workflow that was cut into several (`pieces` of its row in realization.json, P325). `workflow` is the
        piece that kept the name and joins the others; it is one of `holds`.

Read only. A record that is missing or broken leaves its fields empty.
"""
import json
import os
import re

from .j2_map import _num, _read
from .went_on import cut_off, done_by_others, taken_on


def _lines(path):
    """The rows of a file that a running workflow may be writing: a line that is not whole yet is left out, the others stay."""
    try:
        with open(path, encoding="utf-8", errors="replace") as f:       # the last line may end inside of a letter
            for line in f:
                try:
                    yield json.loads(line)
                except ValueError:
                    pass
    except OSError:
        return


def clip(text, n=600):
    t = re.sub(r"\s+", " ", str(text or "")).strip()
    return t if len(t) <= n else t[:n - 1] + "…"


def method(w):
    for atom in w.get("atoms") or []:
        steps = (atom.get("how") or {}).get("steps") if isinstance(atom, dict) and isinstance(atom.get("how"), dict) else None
        if steps:
            return clip(steps if isinstance(steps, str) else " ".join(str(s) for s in steps))
    return ""


def _files(d, rows):
    """workflow id -> {path: {path, size, t}}, each file as its workflow last wrote it."""
    made = {}
    for x in _lines(os.path.join(d, "workflow_artifacts.jsonl")):
        if isinstance(x, dict) and x.get("workflow") in rows and isinstance(x.get("file"), str):
            path = x["file"].replace("\\", "/")
            made.setdefault(x["workflow"], {})[path] = {"path": path, "size": x.get("size"), "t": x.get("time")}
    root, noted = os.path.realpath(d), {path for files in made.values() for path in files}
    for wid, w in rows.items():
        began = w.get("calls_used") != 0 or w.get("status") == "done"      # what the engine does by itself is done without a call
        for out in (w.get("outputs") or []) if wid not in made and began else []:
            path = str(out).replace("\\", "/")
            full = os.path.realpath(os.path.join(root, path))
            if path not in noted and full.startswith(root + os.sep) and os.path.isfile(full):
                made.setdefault(wid, {})[path] = {"path": path, "size": os.path.getsize(full), "t": None}
    return made


def _given(w, made, reads):
    """The files of the run that a workflow's atoms name in their context. A name that fits several files is the one of a workflow it reads, else none."""
    mine = {path: wid for wid, files in made.items() if wid != w["id"] for path in files}
    out = []
    for atom in w.get("atoms") or []:
        for named in (atom.get("context") or []) if isinstance(atom, dict) else []:
            name = str(named).strip().replace("\\", "/")
            hits = [p for p in mine if p == name or p.endswith("/" + name)] if name else []
            if len(hits) > 1:
                hits = [p for p in hits if p == name] or [p for p in hits if mine[p] in reads]
            if len(hits) == 1 and hits[0] not in out:
                out.append(hits[0])
    return out


def _plans(w):
    """An old plan says its outputs in words: only what is written like the path of a file counts."""
    named = [str(out).replace("\\", "/") for out in w.get("outputs") or []]
    return list(dict.fromkeys(p for p in named if re.fullmatch(r"\S+\.\w{1,8}", p)))


def _known(rows, *ids):
    """The first of these ids that is a workflow of the run, else None."""
    return next((i for i in ids if isinstance(i, str) and i in rows), None)


def _groups(d, rows):
    first = {}      # a name -> the first workflow that had it: a cut is made before anything is built
    for wid in sorted(rows, key=_num):
        first.setdefault(rows[wid].get("name"), wid)
    plan = _read(d, "realization.json", {}) or {}
    out = []
    for rnd in plan.get("rounds") or []:
        for c in (rnd.get("changes") or []) if isinstance(rnd, dict) else []:
            pieces = [first[n] for n in (c.get("pieces") or []) if n in first] if isinstance(c, dict) else []
            if len(pieces) > 1 and first.get(c.get("workflow")) in pieces:
                wid = first[c["workflow"]]
                out.append({"id": f"in:{wid}", "name": c["workflow"], "workflow": wid, "holds": pieces})
    return out


def links(d, m):
    if not d or not m.get("workflows"):
        return {**m, "groups": []}
    rows = {w["id"]: w for w in _read(d, "workflows.json", []) or [] if isinstance(w, dict) and w.get("id")}
    made = _files(d, rows)
    flows = []
    for f in m["workflows"]:
        w = rows.get(f["id"], {"id": f["id"]})
        flows.append({**f, "purpose": w.get("purpose") or "", "covers": [clip(c) for c in w.get("covers_text") or []], "method": method(w),
                      "stage": w.get("stage") or "", "cycle": w.get("cycle"),
                      "later": _known(rows, w.get("superseded_by"), w.get("status") == "failed" and w.get("real_run_retired_by"), taken_on(rows.values(), w)),
                      "revises": _known(rows, w.get("revises"), w.get("fix_of")),
                      "awaiting_real_run": w.get("status") == "done" and bool(w.get("awaiting_real_run")),
                      "unbuilt": w.get("status") == "failed" and (w.get("failure") or [""])[0] == "parked" and not w.get("charged") and not w.get("calls_used"),
                      "stopped": cut_off(w), "not_needed": done_by_others(rows.values(), w, (m.get("status") or {}).get("state") == "Done"),
                      "files": list(made.get(f["id"], {}).values()), "plans": _plans(w), "given": _given(w, made, f.get("reads") or [])})
    return {**m, "workflows": flows, "groups": _groups(d, rows)}
