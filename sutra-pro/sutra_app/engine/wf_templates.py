"""wf_templates: Adaptation chooses the template each workflow reuses (D819, P298), the way wf_skills chooses skills (D679). Sutra's own
module, not a vendored file; wf_templates_run.py holds what a run does with it.

    cards(artifact, section, site)      the library's templates this workflow may take, as Adaptation reads them: name, role, use_when
                                        (else the description), the fields it adds, business, latest version, used and passed
    choose_task(workflows, groups)      Adaptation's task for one batch of registered workflows: reuse, extend or create, with a reason
    read_choice(reply, shown)           the reply as {workflow id: pick}; a template not shown to that workflow is refused, and recorded

Code only guards: it shows a workflow only templates of its own artifact and section and of its own business (or of none recorded), at
most `max_cards`, and it never scores a template's sentences against the need. j2_template_lib.route guards the pick again (shape,
business, reason) and keeps rule a (the same need is reused without asking). Python 3.9 syntax throughout.
"""
import json
import os
from typing import Any, Dict, Iterable, List, Optional, Sequence

ENV = "J2_TEMPLATE_CHOICE"
RUN_DIR = "template_choice"
HERE = os.path.dirname(os.path.abspath(__file__))
SETTINGS_PATH = os.path.join(HERE, "wf_templates.json")
ACTIONS = ("reuse", "extend", "create")


def on() -> bool:
    """The switch, read on every call."""
    return os.environ.get(ENV) == "1"


def settings() -> dict:
    with open(SETTINGS_PATH, encoding="utf-8") as f:
        return json.load(f)


def _words(text: object, cap: int) -> str:
    return " ".join(str(text or "").split())[:cap]


# ---- the cards

def _uses(e: dict) -> List[dict]:
    return [u for v in e.get("versions") or [] for u in v.get("used_by") or [] if isinstance(u, dict)]


def card(e: dict, gen: Any) -> Optional[dict]:
    """One template as Adaptation reads it: its latest version, and the uses of every version."""
    from . import j2_template_lib as L
    rows = sorted(e.get("versions") or [], key=lambda v: int(v["version"]))
    if not rows:
        return None
    latest = rows[-1]
    t = L.get(f"{e['name']}@{latest['version']}", e["artifact"], e["section"])
    if t is None:
        return None
    own = {f.name for f in (gen.fields if gen else [])}
    uses = _uses(e)
    return {"template": f"{e['name']}@{latest['version']}", "name": e["name"], "role": latest.get("role"),
            "use_when": latest.get("use_when") or latest.get("description") or e.get("description") or "",
            "fields": [f.name + (" (required)" if f.required else "") for f in t.fields if f.name not in own],
            "business": L.template_business(e), "latest_version": int(latest["version"]),
            "used": len(uses), "passed": sum(1 for u in uses if u.get("passed") is True)}


def cards(artifact: str, section: str, site: Optional[str], cfg: Optional[dict] = None) -> List[dict]:
    """The templates one workflow may take: same artifact and section, made for this business or for none recorded; at most
    max_cards, proven ones first (passed, then used, then the newest)."""
    from . import j2_template_lib as L
    cfg = cfg or settings()
    gen = L.generic(artifact, section)
    out = []
    for e in L.index()["templates"]:
        if e["artifact"] != artifact or e["section"] != section:
            continue
        theirs = L.template_business(e)
        if theirs and not L.same_site(theirs, site):
            continue      # another business's template is never offered
        c = card(e, gen)
        if c is not None:
            out.append(c)
    out.sort(key=lambda c: (-c["passed"], -c["used"], -c["latest_version"], c["name"]))
    return out[:int(cfg.get("max_cards", 6))]


# ---- the call

CHOOSE_FMT = ('{"say": str (one line for the team: which workflows reuse or extend a template, or that each gets a new one), '
              '"workflows": [{"id": str (a workflow id from WORKFLOWS), "action": "reuse"|"extend"|"create", "template": str|null (the '
              'name@version of one card listed for this workflow; null for create), "add": str|null (extend only: what the template '
              'lacks for this workflow), "fits": {str: str}|null (reuse or extend: for each (required) field of the card whose name is not a '
              'word of the workflow\'s facts, that field and the exact words of the one fact of this workflow that holds it), "reason": '
              'str (in your own words: why this template fits, or why none does)}]}')


def choose_task(workflows: Sequence[dict], groups: Dict[str, List[dict]]) -> str:
    """Adaptation's task for one batch: for each workflow, reuse a card's template, extend it, or create one."""
    return ("TEMPLATES: a template is the shape of the data one workflow's builder fills (its fields and the rules code checks). "
            "For each workflow below, decide from the cards listed for it (by its `cards` key): reuse a template as it is when it "
            "already fits this workflow's part; extend it when it fits but lacks something this workflow needs (say what in add); "
            "create a new one only when no card fits. Decide from each card's role, use_when and fields: the same kind of part "
            "(a list with prices, a contact section, a test file) fits even when the wording of the work differs. A template for the "
            "whole deliverable never fits one part of it. Prefer a card that was used and passed. Give every workflow a reason. When a card "
            "requires a field the workflow's facts name in other words (the card's categories, the facts' groups), say in fits which "
            "fact holds it, quoting that fact as it is written: code checks the quote, and refuses the pick when no fact of this "
            "workflow holds a required field."
            f"\nWORKFLOWS: {json.dumps(list(workflows), ensure_ascii=False)}"
            f"\nCARDS (by key; only this business's templates): {json.dumps(groups, ensure_ascii=False)}")


def read_choice(reply: object, shown: Dict[str, Iterable[str]], cfg: Optional[dict] = None) -> Dict[str, dict]:
    """The reply as {workflow id: {"action", "template", "add", "reason", "rejected"}}: only the batch's workflows, the first row of
    each. A template that was not on that workflow's cards is refused here (the pick is a create, the refusal is kept in
    `rejected`); the rest is guarded by the router. A workflow the reply leaves out gets no pick."""
    cfg = cfg or settings()
    cap = int(cfg.get("reason_max_chars", 400))
    rows = reply.get("workflows") if isinstance(reply, dict) else None
    out: Dict[str, dict] = {}
    for row in rows if isinstance(rows, list) else []:
        wid = row.get("id") if isinstance(row, dict) else None
        if wid not in shown or wid in out:
            continue
        act = str(row.get("action") or "").strip().lower()
        ref = _words(row.get("template"), 300) or None
        raw = row.get("fits") if isinstance(row.get("fits"), dict) else {}
        fits = {_words(k, 80): _words(v, cap) for k, v in list(raw.items())[:10] if _words(k, 80) and _words(v, cap)}
        pick = {"action": act, "template": ref, "add": _words(row.get("add"), cap) or None,
                "reason": _words(row.get("reason"), cap), "fits": fits, "rejected": []}
        if act in ("reuse", "extend") and ref not in set(shown[wid]):
            pick["rejected"].append({"action": act, "template": ref, "why": f"{ref or 'no template'} was not one of the cards shown for {wid}"})
            pick.update(action="create", template=None, add=None)
        out[wid] = pick
    return out
