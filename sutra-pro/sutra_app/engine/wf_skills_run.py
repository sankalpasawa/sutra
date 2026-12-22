"""wf_skills_run: what a run does with skills (D679, P195). Sutra's own module, not a vendored file.

j2.py calls three functions here and holds nothing else of the feature (the call sites are P195's overlays). Each returns at
once while J2_WORKFLOW_SKILLS is off, and none may fail a run: an error here is a warning, and the workflow builds without a skill.

    assign(run, registered)        after a batch of workflows is registered: Adaptation states each one's needs and names a skill
                                   for each; a named source skill is taken into the library, a need no skill covers gets one
                                   written; what each workflow was given is kept in the run as workflow_skills/<wid>.json
    brief(run, w, task, tools)     a builder's task with the text of its skills added, as the library hands it out now
    settle(run, w, meta, ok, n)    after the build: each skill's use is recorded with its version, pass or fail, the cost and
                                   the builder's notes

A provisional skill with notes against its newest version is corrected (one Adaptation call) the next time it is picked, before
it is handed out again, so no model call is made from inside a build. Python 3.9 syntax throughout.
"""
import json
import os
from typing import Any, Callable, Dict, List, Optional

from . import wf_skills as S
from .run_budget import BudgetReached

NO_SKILL = {"say": "No workflow of this batch needs a skill.", "workflows": []}
HELD = "(the words of this need were held back: the cleaning check found a secret, a home path or an email in them)"


def _mock(run: Any, key: str, default: Any) -> Callable[[], str]:
    """The offline reply of one of the three skill calls: `run.skill_mocks[key]` when a test set one, else `default`."""
    fn = (getattr(run, "skill_mocks", None) or {}).get(key)
    return fn if callable(fn) else (lambda: json.dumps(default))


def _run_id(run: Any) -> str:
    return os.path.basename(os.path.normpath(str(run.dir)))


def _view(w: dict) -> dict:
    """A workflow as Adaptation sees it for a skill: what it is for, what it writes and what its work atoms do."""
    atoms = [{"goal": a.get("goal"), "steps": (a.get("how") or {}).get("steps") if isinstance(a.get("how"), dict) else None}
             for a in w.get("atoms") or [] if isinstance(a, dict)]
    return {"id": w.get("id"), "name": w.get("name"), "purpose": w.get("purpose"), "outputs": w.get("outputs"), "atoms": atoms}


def eligible(run: Any, w: dict) -> bool:
    """A workflow whose builder reads a brief on the general path: not a real run."""
    try:
        return bool(run._general()) and w.get("real_run") is None
    except Exception:      # noqa: BLE001  (a provider that cannot give tools)
        return False


def record(run: Any, wid: str) -> Optional[dict]:
    """workflow_skills/<wid>.json of the run, or None."""
    rec = S._load(os.path.join(str(run.dir), S.RUN_DIR, f"{wid}.json"))
    return rec if rec is not None and isinstance(rec.get("skills"), list) else None


def _save(run: Any, wid: str, rec: dict) -> None:
    os.makedirs(os.path.join(str(run.dir), S.RUN_DIR), exist_ok=True)
    run.save(f"{S.RUN_DIR}/{wid}.json", rec)


def _warn(run: Any, words: str) -> None:
    run.post("system", f"Warning: skills: {words}", warning=True)


def _guarded(run: Any, what: str, fn: Callable[[], Any], default: Any = None) -> Any:
    try:
        return fn()
    except (Exception, BudgetReached) as e:      # noqa: BLE001  (a skill may never fail a run)
        try:
            _warn(run, f"{what} failed, so the work goes on without it ({type(e).__name__}: {str(e)[:200]}).")
        except Exception:      # noqa: BLE001
            pass
        return default


# ---- assign

def assign(run: Any, registered: List[dict]) -> None:
    if S.on() and registered:
        _guarded(run, "choosing skills", lambda: _assign(run, registered))


def _assign(run: Any, registered: List[dict]) -> None:
    wfs = [w for w in registered if isinstance(w, dict) and eligible(run, w)]
    if not wfs:
        return
    cfg = S.settings()
    idx, draft = S.index(cfg=cfg), cfg.get("draft") or {}
    if not idx and not cfg.get("sources") and not draft.get("enabled"):
        return      # nothing to offer and nothing may be written: no call
    reply = run.call("adaptation", S.ASSIGN_FMT, S.assign_task([_view(w) for w in wfs], idx, [], cfg),
                     _mock(run, "assign", NO_SKILL), max_tokens=3000)
    got = S.read_assignment(reply, [w["id"] for w in wfs], idx, [], cfg)
    for needs in got.values():      # a need is the planner's own words, kept in the run and the library: one the cleaning check refuses is not kept
        for n in needs:
            n["need"] = S.clean(n["need"]) or HELD
    cands = _from_sources(run, wfs, got, cfg)      # only for the needs the library left open, and only when a source is listed
    by_name, left, lines = {c["name"]: c for c in cands}, int(draft.get("max_per_batch", 0)) if draft.get("enabled") else 0, []
    for w in wfs:
        made_by = {"run": _run_id(run), "workflow": w["id"]}
        given, unmet = [], []  # type: List[dict], List[str]
        for n in got.get(w["id"]) or []:
            name, origin = None, n["from"]
            if origin == "library":
                name = n["skill"]
            elif origin == "source":
                res = S.take(by_name[n["skill"]], made_by, cfg=cfg)
                if res["ok"]:
                    name = res["name"]
                else:
                    _warn(run, f"the skill {n['skill']} of source {by_name[n['skill']]['source']} was not taken: {res['faults'][0]}.")
            if name is None and left > 0:
                left -= 1
                name, origin = _draft(run, w, n["need"], cfg, made_by), "written"
            h = _fresh(run, w, name, cfg, made_by) if name else None
            if h is None:
                unmet.append(n["need"])
            elif all(g["name"] != h["name"] for g in given):
                given.append({"name": h["name"], "version": h["version"], "status": h["status"], "sha": h["sha"], "need": n["need"],
                              "from": origin})
        if not given and not unmet:
            continue
        _save(run, w["id"], {"workflow": w["id"], "skills": given, "unmet": unmet})
        if given and isinstance(w.get("how"), dict):
            w["how"]["skills"] = [f"{g['name']} v{g['version']} ({g['status']})" for g in given]
        lines.append(f"{w['id']}: " + (", ".join(f"{g['name']} v{g['version']} ({g['status']}, {g['from']})" for g in given) or "none")
                     + (f"; {len(unmet)} need(s) left without a skill" if unmet else ""))
    if lines:
        run.post("system", "Skills for the new workflows. " + " ".join(x + "." for x in lines))


def _from_sources(run: Any, wfs: List[dict], got: Dict[str, List[dict]], cfg: dict) -> List[dict]:
    """The needs no library skill covers, offered against the listed sources' skills in a second call: the sources are read only now,
    when a need is open and a source is listed. `got` is changed in place: an open need the reply covers names the source's skill.
    Returns the candidates that were offered."""
    open_rows = [{"id": w["id"], "name": w.get("name"), "needs": [n["need"] for n in got.get(w["id"]) or [] if n["skill"] is None]} for w in wfs]
    open_rows = [r for r in open_rows if r["needs"]]
    if not open_rows or not cfg.get("sources"):
        return []
    problems = []  # type: List[str]
    cands = S.candidates(cfg=cfg, problems=problems)
    for p in problems:
        _warn(run, p + ".")
    if not cands:
        return []
    reply = run.call("adaptation", S.ASSIGN_FMT, S.source_task(open_rows, cands, cfg), _mock(run, "sources", NO_SKILL), max_tokens=3000)
    picked = S.read_assignment(reply, [r["id"] for r in open_rows], [], cands, cfg)
    key = lambda t: " ".join(str(t).lower().split())      # noqa: E731
    for r in open_rows:
        found = {key(n["need"]): n for n in picked.get(r["id"]) or [] if n["skill"]}
        rows = got[r["id"]]
        for k, n in enumerate(rows):
            hit = found.pop(key(n["need"]), None) if n["skill"] is None else None      # the same need's words only: never another need's pick
            if hit is not None:
                rows[k] = {"need": n["need"], "skill": hit["skill"], "from": "source"}
    return cands


def _draft(run: Any, w: dict, need: str, cfg: dict, made_by: dict) -> Optional[str]:
    """A skill written for a need: one Adaptation call, sent back once with the lint's faults. Its name, or None."""
    heads = [str(h) for h in ((cfg.get("draft") or {}).get("headings") or [])]
    task, mock, res = S.draft_task(need, _view(w), cfg), _mock(run, "draft", {}), {"ok": False, "faults": ["no reply"]}
    for attempt in (1, 2):
        ask = task if attempt == 1 else (task + "\nYOUR SKILL WAS REFUSED:\n- " + "\n- ".join(res["faults"])
                                         + "\nFix exactly these and send the whole skill again.")
        r = run.call("adaptation", S.DRAFT_FMT, ask, mock, max_tokens=6000)
        r = r if isinstance(r, dict) else {}
        res = S.save(r.get("name"), r.get("description"), r.get("body"), source={"kind": "written", **({"need": need} if need != HELD else {})},
                     made_by=made_by, cfg=cfg, headings=heads)
        if res["ok"]:
            return res["name"]
    _warn(run, f"no skill could be written for a need of {w['id']}: {res['faults'][0]}.")
    return None


def _fresh(run: Any, w: dict, name: str, cfg: dict, made_by: dict) -> Optional[dict]:
    """What the library hands out of a skill now. A provisional one with builder's notes against its newest version is
    corrected first (one Adaptation call), so what a run taught is in the text before the next builder reads it."""
    h = S.handout(name)
    if h is None or h["status"] != S.PROVISIONAL or not cfg.get("rewrite_on_notes") or (S.read(name) or {}).get("rewrite_tried") == h["version"]:
        return h      # nothing to correct, or a correction of this version was tried already (asked once, not at every pick)
    used = [u for u in S.uses(name) if u.get("version") == h["version"] and u.get("notes")]
    notes = [n for u in used for n in u["notes"]]
    if not notes:
        return h
    S.note_rewrite(name, h["version"])
    task, res = S.rewrite_task(h, notes, any(u.get("passed") for u in used), _view(w)), {"ok": False, "faults": ["no reply"]}
    for attempt in (1, 2):      # D764 (R-105): sent back once with the lint's faults, as a draft is; a lesson was lost on "over 12000 characters"
        ask = task if attempt == 1 else (task + "\nYOUR SKILL WAS REFUSED:\n- " + "\n- ".join(res["faults"])
                                         + "\nFix exactly these and send the whole skill again.")
        r = run.call("adaptation", S.REWRITE_FMT, ask, _mock(run, "rewrite", {}), max_tokens=6000)
        r = r if isinstance(r, dict) else {}
        res = S.save(name, r.get("description") or h["description"], r.get("body"), into=name, made_by=made_by, cfg=cfg,
                     source={"kind": "rewrite", "of": h["version"], "changed": str(r.get("changed") or "")[:300]})
        if res["ok"]:
            break
    if not res["ok"]:
        _warn(run, f"the skill {name} was not corrected from its builder's notes: {res['faults'][0]}.")
    return S.handout(name)


# ---- brief

def brief(run: Any, w: dict, task: str, tools: Optional[dict] = None) -> str:
    if not S.on():
        return task
    return _guarded(run, "adding the skills to a brief", lambda: _brief(run, w, task, tools), task)


def _brief(run: Any, w: dict, task: str, tools: Optional[dict]) -> str:
    rec = record(run, w["id"])
    if rec is None or not rec["skills"]:
        return task
    items = []
    for g in rec["skills"]:
        h = S.handout(g.get("name")) if isinstance(g, dict) else None      # as the library hands it out NOW: a dropped skill is not given
        if h is not None:
            g.update(version=h["version"], status=h["status"], sha=h["sha"], given=True)
            items.append(h)
        elif isinstance(g, dict):
            g["given"] = False
    rec["replay"] = None
    if items and tools and tools.get("tools"):      # a builder with tools: what a promotion test needs to build it again, its task before its skills
        rec["replay"] = S.save_replay(f"{_run_id(run)}-{w['id']}", {
            "task": task, "tools": {k: tools[k] for k in ("tools", "allow", "usd", "log_chars") if k in tools},
            "skills": [{k: h[k] for k in ("name", "version", "status", "description", "body", "sha")} for h in items],      # every skill it got, in order
            "checks": [c for a in w.get("atoms") or [] if isinstance(a, dict) for c in a.get("verification") or []],
            "workflow": _view(w)}, tools.get("cwd"),      # a plain build (no tools) keeps none: no test can build it again
            extras=[(os.path.relpath(x, tools["cwd"]), x) for x in tools.get("extra") or [] if tools.get("cwd")])      # the input copies it reads, where it reads them
    rec["call_at_brief"] = int(getattr(run, "calls", 0) or 0)      # the number of the run's last AI call before this brief
    if isinstance(w.get("how"), dict):      # "Runs on" names what this builder is given now, not what was assigned at registration
        w["how"]["skills"] = [f"{h['name']} v{h['version']} ({h['status']})" for h in items]      # a use counts only when a builder call read this brief (not a reused build)
    _save(run, w["id"], rec)
    return task + S.brief_block(items)


# ---- settle

def settle(run: Any, w: dict, meta: object, ok: bool, attempts: int = 0) -> None:
    if S.on():
        if ok and w.get("fixes") and w.get("fix_of"):
            _guarded(run, "recording a repair", lambda: _repaired(run, w), None)
        _guarded(run, "recording the skills' use", lambda: _settle(run, w, meta, ok, attempts))


def read_by_builder(run: Any, w: dict, rec: dict) -> bool:
    """Whether a builder call of this workflow came back after its brief: only a call that answered is logged (`call_log`), so a
    reused build that passed on its own files, a request the connector refused and a call stopped at its time limit are not a use."""
    since = rec.get("call_at_brief")
    if not isinstance(since, int):
        return False
    return any(isinstance(c, dict) and c.get("fn") == w["id"] and isinstance(c.get("id"), int) and c["id"] > since
               for c in getattr(run, "call_log", None) or [])


def _repaired(run: Any, w: dict) -> None:
    """D822: the work this one repaired passed its own checks and Audit still sent it back: that counts as a failed use of the skills
    it was built with, once."""
    rec = record(run, w["fix_of"]) or {}
    for u in rec.get("uses") or []:
        if u["passed"]:
            u.update(passed=False, notes=[f"repaired later by {w['id']}"])
            S.record_use(u["name"], u["version"], False, run=_run_id(run), workflow=w["fix_of"], notes=u["notes"])
            _save(run, w["fix_of"], rec)


def _settle(run: Any, w: dict, meta: object, ok: bool, attempts: int) -> None:
    rec = record(run, w["id"])
    given = [g for g in (rec or {}).get("skills") or [] if isinstance(g, dict) and g.get("given") is True]
    if not given:
        return
    if not read_by_builder(run, w, rec):      # no builder call that read the skills came back: a reused build, or a call refused or stopped
        if isinstance(w.get("how"), dict):
            w["how"]["skills"] = []      # "Runs on" never names a skill no builder read
        rec["reused"] = True
        _save(run, w["id"], rec)
        return
    cfg = S.settings()
    notes = S.read_notes(meta, [g["name"] for g in given], cfg)
    used = []
    for g in given:
        status = S.record_use(g["name"], g["version"], ok, run=_run_id(run), workflow=w["id"], cost=w.get("cost"), attempts=attempts,
                              notes=notes.get(g["name"], ()), cfg=cfg, replay=rec.get("replay"))
        used.append({"name": g["name"], "version": g["version"], "passed": bool(ok), "notes": notes.get(g["name"], []), "status": status})
        if status == S.DROPPED:
            run.post("system", f"The skill {g['name']} is dropped: it failed every use of its trial.")
    rec["uses"] = list(rec.get("uses") or []) + used
    _save(run, w["id"], rec)
