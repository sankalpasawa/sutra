"""The judge and improve calls the late judgement of a workflow uses (j2.py `_late_judge`), and the plan and revision-chain helpers
they need (through j2_realization's Session). D810: the charter change planner and the Relay protocol (J2_CHANGE, change.json) went;
a change request after Done is planned by Adaptation as any other proposal.
Nothing here names a stage, a document or a workflow: everything comes from the run."""
from . import j2_realization as R


# ---- workflows by id and name, and revision chains
def _index(workflows):
    """Every workflow by id and by name."""
    ix = {}
    for w in workflows:
        ix[str(w.get("id"))] = w
        if w.get("name"):
            ix.setdefault(str(w["name"]), w)
    return ix


def ix_get(workflows, ref):
    """A workflow by id or name, or None."""
    return _index(workflows).get(str(ref))


def _root_id(workflows, wid):
    """The original workflow a revision chain ends at (a workflow that revises nothing is its own root)."""
    ix, seen, cur = _index(workflows), set(), ix_get(workflows, wid)
    while cur and cur.get("revises") and cur["id"] not in seen:
        seen.add(cur["id"])
        nxt = ix.get(str(cur["revises"]))
        if not nxt:
            break
        cur = nxt
    return cur["id"] if cur else None






# ---- what a judged workflow lost most
THRESHOLD = 0.80          # as j2_realization.THRESHOLD
PART = {"done_test": "goal", "inputs": "context", "method": "how", "zone_fit": "how", "factors": "constraints",
        "size": "size", "fits": "goal"}         # a work-atom label over the judge's checks; weights do not change


def weakest_part(settled, spec):
    """The work-atom part that lost the most in j2_realization.settle's result: each failed question's weight counts
    for its check's part (spec: the workflow's {question id: (check, weight, text)}). None when nothing was lost."""
    lost = {}
    for i in (settled or {}).get("failed") or []:
        if i in spec:
            part = PART[spec[i][0]]
            lost[part] = lost.get(part, 0) + spec[i][1]
    return max(lost, key=lost.get) if lost else None


# ---- the calls (j2_realization's Session; every reply is checked here and sent back once with its faults named)
def ask_checked(s, who, system, task, mock, check):
    """(result, faults): one call, and one more naming the faults when its reply breaks check(reply) -> (result,
    faults); the reply with fewer faults counts."""
    got, faults = check(s.ask(who, system, task, mock))
    if faults:
        got2, f2 = check(s.ask(who, system, task + "\n\nYOUR REPLY LACKED:\n- " + "\n- ".join(faults)
                               + "\nSend the whole reply again.", mock))
        if len(f2) <= len(faults):
            got, faults = got2, f2
    return got, faults


# ---- judge and improve; each takes the current plan and returns a new one; the caller's plan is never changed
def _wfs(plan):
    return [w for w in R.lst(plan.get("workflows")) if isinstance(w, dict)]


def _put(plan, w):
    """The plan with the workflow of w's name replaced by w."""
    return {**plan, "workflows": [w if x.get("name") == w.get("name") else x for x in _wfs(plan)]}


def judged(s, goal, plan, checklist, mock, names, change=None, previous=None):
    """{name: the judge's settled result + "weakest_part"} for the named workflows the judge's reply answered; a name
    its reply lacked (after the judge's own retry) is left out, so the caller routes it, never reads a silent 0."""
    sc, faults = s.judge(goal, plan, checklist, mock, previous=previous, names=list(names), change=change)
    lacked = {n for f in faults if f.startswith("no answers for ") for n in f[len("no answers for "):].split(", ")}
    spec = R.judge_spec(plan, checklist, list(names), change)
    return {n: {**sc[n], "weakest_part": weakest_part(sc[n], spec[n])} for n in names if n in sc and n not in lacked}


def improve(s, goal, plan, low, mock):
    """One improvement call for the workflows in low ({name: settled result}), given the judge's missing notes; the
    reply holds only those workflows. Code keeps each one's name, stage and delivers. (plan, names the reply lacked)."""
    def check(r):
        got = {w.get("name"): w for w in R.lst((r or {}).get("workflows")) if isinstance(w, dict) and w.get("name") in low}
        return got, ([f"no improved workflow for {', '.join(n for n in low if n not in got)}"] if len(got) < len(low)
                     else [])

    got, _ = ask_checked(s, "adaptation", R.planner_system(), R.improve_task(goal, plan, low), lambda: mock(list(low)),
                         check)
    for n, w in got.items():
        old = next(x for x in _wfs(plan) if x.get("name") == n)
        plan = _put(plan, {**old, **w, "name": n, "stage": old.get("stage"), "delivers": R.lst(old.get("delivers"))})
    return plan, [n for n in low if n not in got]


# D810: the charter change planner (plan_change, its match, edit, place and break-down calls) and the Relay graph went with J2_CHANGE
