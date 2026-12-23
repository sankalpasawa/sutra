"""wf_templates_run: what a run does with Adaptation's template choice (D807, P290). Sutra's own module, not a vendored file.

j2.py calls two functions here (the call sites are P290's overlays); the host's finish step calls a third. Each returns at once while
J2_TEMPLATE_CHOICE is off, and none may fail a run: an error is a warning, and the router decides as it did before D807.

    choose(run, registered)        after a batch of workflows is registered (after the skills call): one Adaptation call names, for
                                   each workflow that has template cards, reuse, extend or create, with a reason; a workflow with no
                                   card is a create by code, with no call. Kept in the run as template_choice/<wid>.json
    pick(run, w)                   the pick j2_template_lib.route takes for this workflow (None: no pick, the router decides)
    settle_run(run_dir, run_id)    at the run's end (host finish, under the library lock): each template use is marked passed or
                                   failed from its workflow's final status

Python 3.9 syntax throughout.
"""
import json
import os
import time
from typing import Any, Callable, Dict, List, Optional

from . import wf_templates as T
from .run_budget import BudgetReached

NO_PICK = {"say": "No template is chosen in this batch.", "workflows": []}


def _mock(run: Any, key: str, default: Any) -> Callable[[], str]:
    """The offline reply of the choice call: `run.template_mocks[key]` when a test set one, else `default` (no pick)."""
    fn = (getattr(run, "template_mocks", None) or {}).get(key)
    return fn if callable(fn) else (lambda: json.dumps(default))


def record(run: Any, wid: str) -> Optional[dict]:
    """template_choice/<wid>.json of the run, or None."""
    path = os.path.join(str(run.dir), T.RUN_DIR, f"{wid}.json")
    try:
        with open(path, encoding="utf-8") as f:
            rec = json.load(f)
    except (OSError, ValueError):
        return None
    return rec if isinstance(rec, dict) and isinstance(rec.get("pick"), dict) else None


def _save(run: Any, wid: str, rec: dict) -> None:
    os.makedirs(os.path.join(str(run.dir), T.RUN_DIR), exist_ok=True)
    run.save(f"{T.RUN_DIR}/{wid}.json", rec)


def _guarded(run: Any, what: str, fn: Callable[[], Any], default: Any = None) -> Any:
    try:
        return fn()
    except (Exception, BudgetReached) as e:      # noqa: BLE001  (a template choice may never fail a run)
        try:
            run.post("system", f"Warning: templates: {what} failed, so the router decides as before ({type(e).__name__}: {str(e)[:200]}).",
                     warning=True)
        except Exception:      # noqa: BLE001
            pass
        return default


# ---- choose

def library_on(run: Any) -> bool:
    """The choice depends on the Template library switch (J2_TEMPLATE_LIBRARY, the run's `tpl_lib`): with the library off there are no
    templates to choose, so nothing is asked, written or read."""
    return bool(getattr(run, "tpl_lib", False))


def choose(run: Any, registered: List[dict]) -> None:
    if T.on() and registered and library_on(run):
        _guarded(run, "choosing templates", lambda: _choose(run, registered))


def _view(w: dict, key: str, need: dict) -> dict:
    """A workflow as Adaptation sees it for a template: what it is for, its role, the facts and fields of its need, its cards' key."""
    return {"id": w.get("id"), "name": w.get("name"), "purpose": w.get("purpose"), "role": w.get("role"), "cards": key,
            "facts": list(need.get("facts") or []), "fields": list(need.get("fields") or [])}


def _choose(run: Any, registered: List[dict]) -> None:
    rows = []
    for w in registered:
        kind, sec = run._template_target(w) if isinstance(w, dict) else (None, None)
        if kind:
            rows.append((w, kind, sec, run._template_need(w, kind, sec)))
    if not rows:
        return
    cfg = T.settings()
    groups: Dict[str, List[dict]] = {}
    shown: Dict[str, List[str]] = {}
    for w, kind, sec, need in rows:
        key = f"{kind} {sec}"
        if key not in groups:
            groups[key] = T.cards(kind, sec, need.get("site"), cfg)
        shown[w["id"]] = [c["template"] for c in groups[key]]
    asked = [w for w, kind, sec, need in rows if shown[w["id"]]]
    got: Dict[str, dict] = {}
    call = None
    if asked:
        views = [_view(w, f"{kind} {sec}", need) for w, kind, sec, need in rows if shown[w["id"]]]
        t0 = time.monotonic()
        reply = run.call("adaptation", T.CHOOSE_FMT, T.choose_task(views, {k: g for k, g in groups.items() if g}),
                         _mock(run, "choose", NO_PICK), max_tokens=int(cfg.get("max_tokens", 3000)))
        call = {"seconds": round(time.monotonic() - t0, 2), "workflows": [w["id"] for w in asked]}
        got = T.read_choice(reply, {w["id"]: shown[w["id"]] for w in asked}, cfg)
    lines = []
    for w, kind, sec, need in rows:
        wid = w["id"]
        if shown[wid]:
            pick = got.get(wid)
            if pick is None:
                continue      # Adaptation left it out: the router decides as before
            pick = {**pick, "by": "adaptation"}
        else:
            pick = {"action": "create", "template": None, "add": None, "rejected": [], "by": "code",
                    "reason": f"the library has no {kind} {sec} template of this business"}
        _save(run, wid, {"workflow": wid, "artifact": kind, "section": sec, "cards": shown[wid], "pick": pick,
                         **({"call": call} if shown[wid] else {})})
        lines.append(f"{wid}: {pick['action']}" + (f" {pick['template']}" if pick["template"] else "")
                     + (" (refused: " + "; ".join(r["why"] for r in pick["rejected"]) + ")" if pick["rejected"] else ""))
    if lines:
        run.post("system", "Templates for the new workflows. " + " ".join(x + "." for x in lines), humans_only=True)


# ---- pick

def pick(run: Any, w: dict) -> Optional[dict]:
    if not (T.on() and library_on(run)):
        return None
    return _guarded(run, "reading the template choice", lambda: (record(run, w["id"]) or {}).get("pick"))


# ---- settle (host finish)

def settle_run(run_dir: str, run_id: str) -> int:
    """Each template use of the run marked passed (its workflow ended done) or failed (it ended failed), from templates.json and
    workflows.json. The caller holds the library lock (the host's catalog step), so the lock's original is called. Returns the uses
    marked. A workflow that was superseded, skipped or never ran is not marked."""
    from . import j2_template_lib as L
    try:
        with open(os.path.join(run_dir, "templates.json"), encoding="utf-8") as f:
            decisions = json.load(f).get("decisions") or []
        with open(os.path.join(run_dir, "workflows.json"), encoding="utf-8") as f:
            wfs = json.load(f)
    except (OSError, ValueError, AttributeError):
        return 0
    status = {w.get("id"): w.get("status") for w in wfs if isinstance(w, dict)} if isinstance(wfs, list) else {}
    n = 0
    for d in decisions:
        st = status.get(d.get("workflow"))
        if d.get("kind") != "specialised" or st not in ("done", "failed"):
            continue
        t = L.get(f"{d.get('template')}@{d.get('version')}", d.get("artifact"), d.get("section"))
        if t is not None:
            n += L._settle_use(t, run_id, d["workflow"], st == "done")
    return n
