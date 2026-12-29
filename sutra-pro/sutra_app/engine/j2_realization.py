"""Realization axis for Adaptation (the planning part of agents/j2/adaptation.md, docs/realization-axis.md): plan, check, judge, revise.

plan_goal(goal) runs the planning half on its own, outside J2's loop. Nothing is built here.
1. Adaptation proposes factors, stages and workflows (adaptation.md: its Realization and Certainty sections).
2. Code checks the rules (plan_faults); a plan with faults is sent back once with the faults named.
3. A separate judge call answers a yes/no checklist about every workflow (confidence-judge.md): fixed questions under six
   checks, item questions written once per charter, and one per owned factor. Code computes each score from the
   answers and rolls scores up: a stage is its weakest workflow, the plan its weakest stage. A revision the judge
   calls no better can't score higher; near the gate the judge looks twice and the lower result counts.
4. Below 0.80, Adaptation revises for the weakest check and the judge scores again, up to three rounds.
5. Whatever is still below 0.80 is not_ready and not funded; workflows behind it, and behind a blocking Requester fact,
   are held.
The returned record (and trace.json / report.md when out_dir is given) keeps every round.
"""
import json
import os
import re
import time

from . import llm
from . import wf_template      # P152 (D628): Sutra's own module, the workflow template, its lint and its file-shape checks

HERE = os.path.dirname(os.path.abspath(__file__))
AGENTS = os.getenv("J2_AGENTS_DIR") or os.path.join(HERE, "agents", "j2")     # P2: J2_AGENTS_DIR replaces the folder
THRESHOLD = 0.80
MAX_ROUNDS = 3          # revision rounds after the first judgement
PARTS_MAX = 3          # P316 (D877): a workflow that delivers more checkable parts than this is opened once (R8)
TIERS = ("strategy", "capability", "architecture", "feature", "contract", "implementation")


def load_stages():
    """The stage list (agents/j2/stages.json): one entry per kind of thinking Adaptation may plan by."""
    with open(os.path.join(AGENTS, "stages.json"), encoding="utf-8") as f:
        return json.load(f)["stages"]


STAGES = tuple(s["id"] for s in load_stages())


def stage_table():
    """The Realization section's stage table, rendered from stages.json, grouped."""
    st = load_stages()
    rows = ["| Stage | Kind of thinking | Tiers | Output | How to approach | Use it when |", "|---|---|---|---|---|---|"]
    for g in dict.fromkeys(s["group"] for s in st):
        rows.append(f"| **{g}** | | | | | |")
        rows += [f"| `{s['id']}` | {s['thinking']} | {', '.join(t.title() for t in s['tiers'])} | {s['output']} | "
                 f"{s['approach']} | {s['use_when']}" + (f". Note: {s['note']}" if s.get("note") else "") + " |" for s in st
                 if s["group"] == g]
    return "\n".join(rows)
SOURCES = ("brief", "general", "research", "budget")
CHECKS = ("inputs", "method", "done_test", "factors", "zone_fit", "size", "fits")     # fits: G0, on a change only
ANSWERS = ("yes", "partly", "no")
CITATION = re.compile(r"^research\.md#R-\d+$")

# ---- certainty (adaptation.md, Certainty section), the same rule J2_CERTAINTY uses in the earlier prototype
ZONES = ("operate", "analyze", "experiment", "stabilize")       # Cynefin: Clear, Complicated, Complex, Chaotic
SIGNALS = ("broken", "reaction", "facts_given", "known_pattern", "open_choices")
EXPERIMENT_FIELDS = ("hypothesis", "signal", "fails_if", "limit")


def lst(x):
    return x if isinstance(x, list) else []


def as_int(x, default=0):
    try:
        return int(x)
    except (TypeError, ValueError):
        return default


def signal_answer(signals, k):
    """yes, no or unknown, from {"answer": ..., "evidence": ...} or a bare string."""
    v = (signals or {}).get(k)
    a = str((v.get("answer") if isinstance(v, dict) else v) or "unknown").strip().lower()
    return a if a in ("yes", "no") else "unknown"


def certainty_zone(signals):
    """The Certainty section's rule: broken -> stabilize; reaction -> experiment; facts, pattern and no open choices ->
    operate; else analyze. Two or more unknowns move one zone toward less certainty."""
    a = lambda k: signal_answer(signals, k)
    if a("broken") == "yes":
        return "stabilize"
    if a("reaction") == "yes":
        zone = "experiment"
    elif a("facts_given") == "yes" and a("known_pattern") == "yes" and a("open_choices") == "no":
        zone = "operate"
    else:
        zone = "analyze"
    if sum(a(k) == "unknown" for k in SIGNALS) >= 2 and zone in ("operate", "analyze"):
        zone = ZONES[ZONES.index(zone) + 1]
    return zone


def certainty_faults(p):
    """The certainty reading must follow its own signals, and each workflow's shape must match its zone."""
    ca = p.get("certainty_assessment") if isinstance(p.get("certainty_assessment"), dict) else {}
    zone, sig = str(ca.get("zone") or "").lower(), ca.get("signals") if isinstance(ca.get("signals"), dict) else {}
    if zone not in ZONES:
        return [f"certainty_assessment.zone must be one of {', '.join(ZONES)}"]
    out = []
    miss = [k for k in SIGNALS if not isinstance(sig.get(k), dict) or sig[k].get("answer") is None]
    if miss:
        out.append(f"certainty_assessment.signals lacks {', '.join(miss)} (each {{answer: yes|no|unknown, evidence}})")
    elif certainty_zone(sig) != zone:
        out.append(f"your signals give {certainty_zone(sig)} by the Certainty rule, but zone says {zone}: fix "
                   "the signals or the zone, and shape the workflows to match")
    an = p.get("analysis") if isinstance(p.get("analysis"), dict) else {}
    if zone == "analyze" and not (an.get("chosen") and an.get("options")):
        out.append("zone analyze needs analysis with options and chosen")
    wfs = [w for w in lst(p.get("workflows")) if isinstance(w, dict)]
    probes = [w for w in wfs if str(w.get("certainty") or "").lower() == "experiment"]
    if zone == "experiment" and not 1 <= len(probes) <= 3:
        out.append(f"zone experiment needs 1 to 3 experiment workflows (has {len(probes)})")
    for w in wfs:
        n, z = w.get("name") or "?", str(w.get("certainty") or "").lower()
        if z not in ZONES:
            out.append(f"workflow {n}: certainty must be one of {', '.join(ZONES)}")
        elif z == "experiment":
            ex = w.get("experiment") if isinstance(w.get("experiment"), dict) else {}
            if lack := [f for f in EXPERIMENT_FIELDS if not ex.get(f)]:
                out.append(f"workflow {n}: experiment lacks {', '.join(lack)}")
        if not str(w.get("approach") or "").strip():
            out.append(f"workflow {n}: approach is empty")
    return out


# ---- the realization rules (Realization section, Step 2 and "Research workflows")

def kind(w):
    """research, deliver or decide: derived, never stored."""
    return "research" if isinstance(w.get("research"), dict) else "deliver" if lst(w.get("delivers")) else "decide"


def _cycle(wfs):
    """The first workflow found on an inputs_from cycle, or None."""
    deps = {w.get("name"): [d for d in lst(w.get("inputs_from"))] for w in wfs}
    state = {}

    def visit(n):
        state[n] = 1
        for d in deps.get(n, []):
            if state.get(d) == 1 or (d in deps and state.get(d) is None and visit(d)):
                return True
        state[n] = 2
        return False
    return next((n for n in deps if state.get(n) is None and visit(n)), None)


# P82 (D504): a scheduler, or a tool of one system, and the words a plan uses for it. A tool is had when the charter's host
# facts list it (schedulers) or name its system. ponytail: words, not meaning; a plan that says "not systemd" is refused too.
HOST_TOOLS = {"launchd": ("launchd", "launchctl", "launchagents", "launchdaemons"),
              "cron": ("crontab", "cron job", "cron entry", "cron schedule"),
              "systemd": ("systemd", "systemctl"),
              "Task Scheduler": ("task scheduler", "schtasks", "taskschd"),
              "PowerShell": ("powershell", ".ps1")}
HOST_TOOL_SYSTEM = {"PowerShell": "Windows"}


def host_faults(p, goal):
    """P82 (D504): each workflow that uses a scheduler or tool the computer does not have, by the charter's host facts. [] when
    the charter has none (an offline run, a run from before P82)."""
    f = next((x for x in lst((goal or {}).get("facts")) if isinstance(x, dict) and x.get("kind") == "host"
              and isinstance(x.get("schedulers"), list)), None)
    if f is None:
        return []
    have = set(f["schedulers"]) | {t for t, s in HOST_TOOL_SYSTEM.items() if s == f.get("system")}
    out = []
    for w in lst((p or {}).get("workflows")):
        if not isinstance(w, dict):
            continue
        text = json.dumps({k: v for k, v in w.items() if k != "judge"}, ensure_ascii=False, default=str).lower()
        for tool, words in HOST_TOOLS.items():
            if tool not in have and any(x in text for x in words):
                out.append(f"workflow {w.get('name')}: it uses {tool}, which this computer does not have ({f.get('system')}; "
                           f"schedulers: {', '.join(f['schedulers']) or 'none'}): use one it has")
    return out


def program_files(w):
    """P269 (D781): the files a workflow writes that are part of a program: its template's paths and its writes, but for documents (.md,
    .txt) and tests (a test_ or _test file, a .test. or .spec. file, anything in a tests, test or __tests__ folder)."""
    paths = [f.get("path") for f in lst((w.get("template") or {}).get("files") if isinstance(w.get("template"), dict) else [])
             if isinstance(f, dict)] + lst(w.get("writes"))
    out = []
    for x in paths:
        bits = str(x or "").replace("\\", "/").strip("/").lower().split("/")
        name = bits[-1]
        if (not name or name.endswith((".md", ".txt")) or name.startswith("test_") or ".test." in name or ".spec." in name
                or name.rsplit(".", 1)[0].endswith("_test") or {"tests", "test", "__tests__"} & set(bits[:-1])):
            continue
        out.append(x)
    return out


def join_faults(wfs):
    """P269 (D781): R7 joined, checked by code. Two or more workflows that each build a part on the same workflow (they name it in
    inputs_from), and that no workflow writing a part of the program reads, are parts nothing joins: the workflow they build on was made
    before them and cannot load or register them, and each passes its own tests while the program does not work. Runs j2-20261214-111441-e754
    (D656) and j2-20261221-031312-6ed4 (a dashboard core and three panels on it, joined only after Audit failed them a whole cycle later)."""
    parts = {w.get("name") for w in wfs if program_files(w)}
    readers = {}
    for w in wfs:
        if w.get("name") in parts:
            for d in lst(w.get("inputs_from")):
                readers.setdefault(d, []).append(w.get("name"))
    loose = [n for n in parts if not readers.get(n)]
    out = []
    for w in wfs:
        core = w.get("name")
        on = [n for n in readers.get(core, []) if n in loose] if core in parts else []
        if len(on) > 1:
            out.append(f"R7: {', '.join(repr(n) for n in on)} each build a part on '{core}', and no workflow after them reads them all: add one "
                       f"workflow that lists them in inputs_from, owns the files that load or register them (the program's entry point, its "
                       f"list of parts or routes; '{core}' then leaves those files to it), and whose done_test runs the whole program from "
                       f"that entry point and sees what each part adds")
    return out


def plan_faults(p, goal, items=None, types=None, documents=None, picked=False, templates=False):      # picked: P147 (D616); templates: P152 (D628)
    """What a plan breaks: [] when it follows the Realization and Certainty sections. Each fault names what to fix.
    items: the active charter numbers (a change); by default done-when positions 1 to n. types (before the
    charter): the type list the deliverables are checked against. templates (P152, D628): lint each workflow's template while
    J2_WORKFLOW_TEMPLATES is on; only plan_goal's planning calls ask, so a change plan never faults on a template (its templates
    are linted at registration)."""
    out = host_faults(p, goal)      # P82 (D504): a scheduler or tool the computer does not have
    for k in ("factors", "unplaced", "stages", "workflows", "open_facts"):
        if not isinstance(p.get(k), list):
            out.append(f"{k} must be a list")
    span = None if items is None else ", ".join(map(str, sorted(set(items))))
    items = set(range(1, len(goal.get("done_when") or []) + 1)) if items is None else set(items)
    span = span or f"1 to {len(items)}"
    factors = [f for f in lst(p.get("factors")) if isinstance(f, dict)]
    stages = [s for s in lst(p.get("stages")) if isinstance(s, dict)]
    wfs = [w for w in lst(p.get("workflows")) if isinstance(w, dict)]
    if not factors:
        out.append("factors is empty: list what is consequential to the output")
    if not wfs:
        return out + ["workflows is empty"] + (deliverable_faults(p, types, picked) if types is not None else [])

    sid = [s.get("id") for s in stages]
    for x in sorted({x for x in sid if sid.count(x) > 1}, key=str):
        out.append(f"stage {x} appears twice")
    thinking = [str(s.get("thinking") or "").strip().lower() for s in stages]
    for t in sorted({t for t in thinking if t and thinking.count(t) > 1}):
        out.append(f"R3: two stages share the kind of thinking '{t}'")
    for s in stages:
        i = s.get("id")
        if i not in STAGES:
            out.append(f"stage {i!r} is not one of {', '.join(STAGES)}")
            continue
        for k in ("thinking", "goal", "done_test"):
            if not str(s.get(k) or "").strip():
                out.append(f"R6: stage {i} has no {k}")
        if "method" not in s:
            out.append(f"R6: stage {i} has no method (write null when no standard method exists)")
        if not lst(s.get("tiers")) or any(t not in TIERS for t in lst(s.get("tiers"))):
            out.append(f"stage {i}: tiers must be some of {', '.join(TIERS)}")
        for d in lst(s.get("inputs_from")):
            if d not in sid:
                out.append(f"stage {i}: inputs_from names {d}, which is not a stage in this plan")

    owned = {}
    for s in stages:
        for n in lst(s.get("owns_factors")):
            owned.setdefault(n, set()).add(s.get("id"))
    names = [f.get("name") for f in factors]
    for f in factors:
        n, src, xs = f.get("name") or "?", f.get("source"), set(lst(f.get("stages")))
        if src not in SOURCES:
            out.append(f"factor {n}: source must be one of {', '.join(SOURCES)}")
        if src == "brief" and not str(f.get("quote") or "").strip():
            out.append(f"factor {n}: a brief factor quotes the charter")
        if src == "research" and not CITATION.match(str(f.get("citation") or "")):
            out.append(f"factor {n}: a research factor cites its research.md entry (research.md#R-n)")
        if src == "budget":
            if xs:
                out.append(f"factor {n}: budget factors constrain every stage and own none (stages must be [])")
            continue
        if src in ("brief", "general") and not owned.get(n):      # P314 (D875): general too
            out.append(f"R1: {src} factor '{n}' is owned by no stage")
        if xs != owned.get(n, set()):
            out.append(f"factor {n}: its stages {sorted(xs)} and the stages that list it in owns_factors "
                       f"{sorted(owned.get(n, set()))} must agree")
    for n in owned:
        if n not in names:
            out.append(f"a stage owns '{n}', which is not in factors")

    wnames = [w.get("name") for w in wfs]
    for x in sorted({x for x in wnames if wnames.count(x) > 1}, key=str):
        out.append(f"workflow name '{x}' appears twice")
    deferred = {as_int(d.get("item")) for d in lst(p.get("deferred")) if isinstance(d, dict)} | (set(real_run_items(goal)) & items)      # P113 (D596): a real-run item is code's: no R1, no R2
    delivered = {}
    for w in wfs:
        n = w.get("name") or "?"
        if w.get("stage") not in sid:
            out.append(f"workflow {n}: stage {w.get('stage')} is not in stages")
        for k in ("goal", "done_test"):
            if not str(w.get(k) or "").strip():
                out.append(f"workflow {n}: {k} is empty")
        for i in lst(w.get("delivers")) + lst(w.get("informs")):
            if i not in items:
                out.append(f"workflow {n}: item {i} does not exist (done-when items are {span})")
        for i in lst(w.get("delivers")):
            delivered.setdefault(i, []).append(n)
        for d in lst(w.get("inputs_from")):
            if d not in wnames:
                out.append(f"workflow {n}: inputs_from names '{d}', which is not a workflow in this plan")
        r = w.get("research")
        if r is not None:
            if not isinstance(r, dict):
                out.append(f"workflow {n}: research must be an object")
                continue
            if lack := [k for k in ("question", "feeds", "output") if not str(r.get(k) or "").strip()]:
                out.append(f"workflow {n}: research lacks {', '.join(lack)}")
            if as_int(r.get("min_sources")) < 3:
                out.append(f"workflow {n}: research needs min_sources of at least 3")
            if r.get("output") and not CITATION.match(str(r.get("output"))):
                out.append(f"workflow {n}: research output is its research.md entry (research.md#R-n)")
            if lst(w.get("delivers")):
                out.append(f"workflow {n}: a research workflow delivers no item; it informs")
            if w.get("stage") == "build":
                out.append(f"workflow {n}: a research workflow sits in the stage that owns the question, never build")
    for i in sorted(items - deferred):
        who = delivered.get(i, [])
        if not who:
            out.append(f"R1: item {i} has no delivering workflow")
        elif len(who) > 1:
            out.append(f"R2: item {i} is delivered by {', '.join(who)}; one delivers, the others inform")
    for s in stages:
        mine = [w for w in wfs if w.get("stage") == s.get("id")]
        if not lst(s.get("owns_factors")) and not any(lst(w.get("delivers")) or lst(w.get("informs")) for w in mine):
            out.append(f"R4: stage {s.get('id')} owns no factor and none of its workflows touches an item")
        if not mine:
            out.append(f"stage {s.get('id')} has no workflows")
    if c := _cycle(wfs):
        out.append(f"workflow {c} is on an inputs_from cycle")
    if templates and wf_template.on():      # P152 (D628): each workflow's template, linted by code; only plan_goal's planning calls ask
        out += template_faults(p, goal)
    out += join_faults(wfs)      # P269 (D781): R7, parts that nothing joins
    for o in lst(p.get("open_facts")):
        if not isinstance(o, dict) or o.get("workflow") not in wnames or not isinstance(o.get("blocking"), bool):
            out.append(f"open fact {o!r}: needs fact, workflow (a workflow in this plan), blocking (true|false), "
                       "handling")
    return (out + certainty_faults(p) + (deliverable_faults(p, types, picked) if types is not None else [])
            + document_faults(p, documents or []))      # P56 (D472)


# ---- deliverables (docs/remove-hardcoding-plan.md step 3): before the charter, Adaptation chooses which
# output types the run builds and in what order; code only checks the choice against artifacts/types.json.

def type_list(path=None):
    """D840: there is no type list. A run names its own deliverable (`choose_text`); [] keeps the callers' shape."""
    return []


def deliverables(p):
    """The chosen type names, in build order ({"type": name} entries or bare names)."""
    return [str(d.get("type") if isinstance(d, dict) else d) for d in lst((p or {}).get("deliverables"))]


def new_types(p):
    """{name: {"label", "sections", "file", "recommended_practice"}}: the deliverables that ask J2 to make a new type
    (document form)."""
    return {str(d.get("type")): d["new"] for d in lst((p or {}).get("deliverables"))
            if isinstance(d, dict) and isinstance(d.get("new"), dict)}


DOC_FILE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_./-]*\.md")


def documents(p, product=None):
    """P56 (D472): the written documents the plan names ({"file", "why"}, in its order) and what is wrong with the list.
    A file is a relative .md path inside the product's folder: a leading "<product>/" is dropped; an absolute path, a
    "..", another suffix or a second entry for the same file is refused."""
    raw = (p or {}).get("documents")
    if raw is None:
        return [], []
    if not isinstance(raw, list):
        return [], ["documents must be a list of {file, why}"]
    out, bad = [], []
    for d in raw:
        f = str(d.get("file") or "").strip().replace("\\", "/") if isinstance(d, dict) else ""
        if product and f.startswith(f"{product}/"):
            f = f[len(product) + 1:]
        if not f:
            bad.append(f"document {d!r} names no file")
        elif not DOC_FILE.fullmatch(f) or ".." in f.split("/"):
            bad.append(f"document {f!r} must be a relative .md path inside the product's folder")
        elif f in [x["file"] for x in out]:
            bad.append(f"document {f} appears twice")
        else:
            out.append({"file": f, "why": str(d.get("why") or "")})
    return out, bad


def document_faults(p, documents):
    """P56 (D472): every document the brief asks for is written by exactly one workflow of the plan (its writes, or a
    file path that ends in it). A workflow that writes no named document is never a fault."""
    out = []
    for d in documents or []:
        f = d["file"] if isinstance(d, dict) else str(d)
        by = [w.get("name") for w in lst((p or {}).get("workflows")) if isinstance(w, dict)
              and any(str(x).replace("\\", "/") == f or str(x).replace("\\", "/").endswith("/" + f) for x in lst(w.get("writes")))]
        if not by:
            out.append(f"document {f} is written by no workflow")
        elif len(by) > 1:
            out.append(f"document {f} is written by {len(by)} workflows ({', '.join(map(str, by))})")
    return out


def deliverable_faults(p, types=(), picked=False, workflows=True):
    """D840: what the declared deliverable breaks: none named, more than one, a name that is no lower-case name, or no label. Every run is
    built on the one path, so no form or type list is read. workflows=False (P148, D625): the declaration alone, with no plan; with a plan,
    a workflow serving another deliverable, or a deliverable no workflow serves (R4)."""
    names = deliverables(p)
    if not names:
        return ["deliverables is empty: name the one deliverable this run builds"]
    out = [] if len(names) == 1 else [f"name one deliverable, not {len(names)} ({', '.join(names)}): one product is built per run"]
    for n in names:
        if not re.fullmatch(r"[a-z][a-z0-9_]{1,40}", n):
            out.append(f"deliverable {n!r}: its name is lower case letters, digits and _ (2 to 41 characters)")
    if not workflows:
        return out
    serves = {}
    for w in lst(p.get("workflows")):
        if isinstance(w, dict):
            serves.setdefault(w.get("serves"), []).append(w.get("name"))
    out += [f"workflow {w}: serves {s!r}, which is not the deliverable" for s, ws in serves.items() if s not in names for w in ws]
    out += [f"R4: deliverable {n} has no workflow that serves it" for n in names if n not in serves]
    return out


# ---- the judge's checklist (confidence-judge.md): yes/no answers, code computes the score
# Borrowed: fixed binary questions instead of a free score (CheckEval), code-fixed weights and leaves (DeepEval DAG),
# item questions written once per plan and frozen across rounds (TICK), comparison for revisions, a second look near
# the gate (self-consistency).

BASE = 0.95
CRITICAL = 0.25          # one critical "no" alone puts a workflow below the gate
BORDER = 0.05            # within this of the gate, the judge looks twice and the lower result counts
QUESTIONS = (            # id, check, weight, question
    ("I1", "inputs", 0.25, "Everything it needs is in the charter, in the Audit findings it lists in findings_to_fix (its builder is given each in full), or made by a workflow it lists in inputs_from."),
    ("I2", "inputs", 0.25, "Nothing it needs is a fact only the Requester knows that the plan neither lists in "
                           "open_facts nor writes as an assumption."),
    ("M1", "method", 0.25, "A known method or pattern, or a decision workflow it reads from, tells it how to make its "
                           "output."),
    ("M2", "method", 0.08, "Where several valid approaches exist, the plan has already chosen one (a decide or analysis "
                           "workflow it reads, or the analysis named in its approach). n/a if only one approach makes "
                           "sense."),
    ("D1", "done_test", 0.25, "The done-test names something observable: a file, element, section, behaviour or "
                              "the output's heading."),
    ("D2", "done_test", 0.08, "The done-test states a pass line: a number, a count, an exact text or an explicit "
                              "condition."),
    ("D3", "done_test", 0.10, "The done-test checks behaviour or content, not only that something exists."),
    ("D4", "done_test", 0.06, "Code or Audit can run the done-test without a judgement call."),
    ("Z1", "zone_fit", 0.25, "Its shape matches its certainty zone under the Certainty section: direct build for operate; options "
                             "weighed and one chosen for analyze; hypothesis, signal, fails_if and limit for experiment; "
                             "fix-only for stabilize."),
    ("S1", "size", 0.15, "It needs only one kind of thinking (it does not mix, for example, deciding what to say with "
                         "deciding how it looks)."),
    ("S2", "size", 0.15, "It makes one result (R8), or the whole goal is small: a person who does such work makes and checks all of it within a day. Its own test file is its check, not a second result. What the finished product can only hold in one file is one result. Joining parts that others made is one result; making a new part as well is two."),
)
CHANGE_QUESTIONS = (     # asked only when the charter changed (j2_change): the owner of a changed item must fit it
    ("G0", "fits", 0.25, "The changed done-when items listed for it under CHANGE are this workflow's own job: the same "
                         "kind of thinking and output as its goal, not a second job added on."),
)
DELIVERABLE_QUESTIONS = (  # asked only when the plan chooses the deliverables (before the charter)
    ("T1", "deliverables", 0.25, "R4: the deliverable it serves earns its place: the brief asks for that type, or a "
                                 "chosen type needs it first; when no type in TYPES fits the brief, it is a new type "
                                 "whose form fits what the brief asks for."),
)
# P152 (D628): asked only while J2_WORKFLOW_TEMPLATES is on, of each workflow whose row holds a template. The judge can cost
# a template, never a workflow: one still failing either after the last round is dropped (drop_templates).
TEMPLATE_QUESTIONS = (
    ("TP1", "template", 0.25, "Every part of its done_test that the text of a file can show has a rule in its template. What only "      # D845
                              "running the file can show (what a function returns, what a click does, a real run) is proved by the "
                              "workflow's own checks and tests, never by the template: it is no reason to answer no."),
    ("TP2", "template", 0.15, "No rule of its template asks for more than the workflow asks: no exact heading, value, count "
                              "or maximum that its goal, done_test, approach, research or delivered items do not state."),
)
ITEM_WEIGHT, FACTOR_WEIGHT = 0.10, 0.08
JUDGE_ANSWERS = ("yes", "no", "n/a")


def numbered(goal):
    """The active done-when items as (charter number, text): the charter number is the charter_items position + 1, so
    it never moves after a drop (positions when there is no charter_items, as on a first plan)."""
    done = list(goal.get("done_when") or [])
    charter = list(goal.get("charter_items") or done)
    charter += [t for t in done if t not in charter]
    return sorted((charter.index(t) + 1, t) for t in dict.fromkeys(done))


def real_run_items(goal):
    """P113 (D596): {charter number: text} of the active done-when items only a real run decides (item_checks type "real-run": code runs
    the built script once on the Requester's own files or accounts and keeps a receipt). {} for a charter without item_checks (FR-9),
    without done_when, or whose item_checks is not a dict."""
    checks = (goal or {}).get("item_checks")
    if not isinstance(checks, dict):
        return {}
    return {n: t for n, t in numbered(goal or {}) if isinstance(checks.get(t), dict) and checks[t].get("type") == "real-run"}


def real_run_text(goal):
    """P113 (D596): the judge's note on those items; "" when there is none, so the task is then exactly what it was."""
    rows = real_run_items(goal)
    if not rows:
        return ""
    return ("REAL-RUN ITEMS (decided by a real run: code runs the built script once on the Requester's own files or accounts and keeps a "
            "receipt; no workflow delivers them):\n" + "\n".join(f"  {n}. {t}" for n, t in rows.items())
            + "\nDo not count them toward S1 or S2, toward what any workflow delivers or informs, or in any answer. Judge every workflow as "
            "if its goal and done-test did not mention running what it builds on the Requester's real data.\n\n")


def fallback_checklist(goal, items=None):
    """One item question per done-when item (items: only these charter numbers), for when the checklist call fails."""
    rows = enumerate(goal.get("done_when") or [], 1) if items is None else [(n, t) for n, t in numbered(goal) if n in items]
    return [{"id": f"K{i}", "item": i, "question": f"The done-test verifies, by behaviour or content: {d}"} for i, d in rows]


def checklist_items(r, goal, items=None):
    """The judge's per-plan item questions (TICK), numbered K1..; falls back to one question per item. items: only these
    charter numbers (a change)."""
    want = set(range(1, len(goal.get("done_when") or []) + 1)) if items is None else set(items)
    rows = [x for x in lst((r or {}).get("items")) if isinstance(x, dict)
            and as_int(x.get("item")) in want and str(x.get("question") or "").strip()]
    if {as_int(x["item"]) for x in rows} != want:
        have = {as_int(x["item"]) for x in rows}
        rows += [x for x in fallback_checklist(goal, items) if x["item"] not in have]
    return [{"id": f"K{i}", "item": as_int(x["item"]), "question": str(x["question"]).strip()}
            for i, x in enumerate(sorted(rows, key=lambda x: as_int(x["item"])), 1)]


def question_spec(p, checklist, names=None, skip=()):      # P113 (D596): skip: charter numbers that get no K question
    """Workflow name -> {question id: (check, weight, text)}: the fixed questions, plus K questions for the items it
    delivers and F questions for the factors its stage owns. names: only these workflows."""
    factors = [f for f in lst(p.get("factors")) if isinstance(f, dict)]
    fid = {f.get("name"): f"F{i}" for i, f in enumerate(factors, 1)}
    why = {f.get("name"): f.get("why") or "" for f in factors}
    owns = {s.get("id"): lst(s.get("owns_factors")) for s in lst(p.get("stages")) if isinstance(s, dict)}
    spec = {}
    for w in lst(p.get("workflows")):
        if not isinstance(w, dict) or (names is not None and w.get("name") not in names):
            continue
        q = {i: (c, wt, t) for i, c, wt, t in QUESTIONS}
        for k in checklist:
            if k["item"] in lst(w.get("delivers")) and k["item"] not in skip:
                q[k["id"]] = ("done_test", ITEM_WEIGHT, k["question"])
        for name in owns.get(w.get("stage"), []):
            if name in fid:
                q[fid[name]] = ("factors", FACTOR_WEIGHT,
                                f"Factor '{name}' ({why[name]}) is addressed: by this workflow, or clearly by another "
                                f"workflow in the {w.get('stage')} stage. Answer no only if no workflow in the stage "
                                "addresses it.")
        spec[w.get("name")] = q
    return spec


def judge_spec(p, checklist, names=None, change=None, types=None, skip=(), templates=False):      # P113 (D596); templates: P152 (D628)
    """question_spec, plus on a change ({workflow: the charter numbers it is asked to take on}) G0 and the K questions
    of those items for each of those workflows; with types (choosing the deliverables), T1 for every workflow."""
    spec = question_spec(p, checklist, names, skip)
    if types is not None:
        for q in spec.values():
            q.update({i: (c, wt, t) for i, c, wt, t in DELIVERABLE_QUESTIONS})
    for n, its in (change or {}).items():
        if n in spec:
            spec[n].update({i: (c, wt, t) for i, c, wt, t in CHANGE_QUESTIONS})
            spec[n].update({k["id"]: ("done_test", ITEM_WEIGHT, k["question"]) for k in checklist if k["item"] in its and k["item"] not in skip})
    if templates and wf_template.on():      # P152 (D628): TP1 and TP2 for each workflow whose row holds a template (plan_goal only)
        for w in lst(p.get("workflows")):
            if isinstance(w, dict) and isinstance(w.get("template"), dict) and w.get("name") in spec:
                spec[w["name"]].update({i: (c, wt, t) for i, c, wt, t in TEMPLATE_QUESTIONS})
    return spec


def judge_faults(r, spec):
    """Answers by workflow name, and what the judge's reply lacks. Unanswered questions count as no."""
    got, out = {}, []
    for a in lst((r or {}).get("answers")):
        n = a.get("workflow") if isinstance(a, dict) else None
        if n not in spec:
            out.append(f"answered {n!r}, which is not a workflow to judge")
            continue
        got[n] = a
    if miss := [n for n in spec if n not in got]:
        out.append(f"no answers for {', '.join(map(str, miss))}")
    for n, a in got.items():
        ans = a.get("a") if isinstance(a.get("a"), dict) else {}
        if bad := [i for i in spec[n] if _answer(ans, i) not in JUDGE_ANSWERS]:
            out.append(f"{n}: {', '.join(bad)} need answer yes|no|n/a")
    return got, out


def _answer(answers, k):
    v = (answers or {}).get(k)
    return str((v.get("answer") if isinstance(v, dict) else v) or "").strip().lower()


def _note(answers, k):
    v = (answers or {}).get(k)
    return str(v.get("note") or "").strip() if isinstance(v, dict) else ""


def settle(a, spec):
    """Code's score from one workflow's answers: 0.95 less the weight of each "no" (unanswered counts as no). A check is
    "no" when a critical question failed or its failures weigh 0.15 or more; any such check keeps the score below
    the gate. weakest is the check that lost the most."""
    ans = (a or {}).get("a") if isinstance((a or {}).get("a"), dict) else {}
    keys = CHECKS + tuple(dict.fromkeys(c for c, _, _ in spec.values() if c not in CHECKS and c != "template"))
    lost, critical, failed, tno = {k: 0.0 for k in keys}, set(), [], {}
    for i, (check, weight, text) in spec.items():
        if _answer(ans, i) in ("yes", "n/a"):
            continue
        if check == "template":      # D845: a "no" about the template is the template's (repair_templates), never the workflow's score
            tno[i] = _note(ans, i) or f"{i}: {text}"
            continue
        lost[check] += weight
        if weight >= CRITICAL:
            critical.add(check)
        failed.append((weight, i, _note(ans, i) or f"{i}: {text}"))
    checks = {k: "no" if k in critical or lost[k] >= 0.15 - 1e-9 else "partly" if lost[k] else "yes" for k in keys}
    score = round(max(0.0, BASE - sum(lost.values())), 2)
    capped = any(v == "no" for v in checks.values()) and score >= THRESHOLD
    if capped:
        score = round(THRESHOLD - 0.01, 2)
    weakest = max(keys, key=lambda k: lost[k]) if any(lost.values()) else None
    return {"score": score, "weakest": weakest, "capped": capped, "checks": checks,
            "missing": [note for _, _, note in sorted(failed, key=lambda x: -x[0])],
            "failed": [i for _, i, _ in sorted(failed, key=lambda x: -x[0])],
            "compare": (a or {}).get("compare"), **({"template_no": tno} if tno else {})}


def only_size(sc):
    """P316 (D877): nothing but its size keeps this workflow below the gate: size asks for a cut, it never stops a build (as D674 for later rows)."""
    w = {i: (c, x) for i, c, x, _ in QUESTIONS + CHANGE_QUESTIONS + DELIVERABLE_QUESTIONS}
    rest = sum(w.get(i, ("", ITEM_WEIGHT if i.startswith("K") else FACTOR_WEIGHT))[1] for i in sc.get("failed") or [] if w.get(i, ("",))[0] != "size")
    checks = sc.get("checks") or {}
    return checks.get("size") in ("no", "partly") and all(v != "no" for k, v in checks.items() if k != "size") and BASE - rest >= THRESHOLD - 1e-9


def rollup(p, scores):
    """Stage confidence = its weakest workflow; plan confidence = its weakest stage; stage zone = its least certain
    workflow (derived for the Map, never read)."""
    stages = {}
    for w in lst(p.get("workflows")):
        st = stages.setdefault(w.get("stage"), {"confidence": 1.0, "zone": None})
        if w.get("name") in scores:
            st["confidence"] = min(st["confidence"], scores[w["name"]]["score"])
        z = str(w.get("certainty") or "").lower()
        if z in ZONES and (st["zone"] is None or ZONES.index(z) > ZONES.index(st["zone"])):
            st["zone"] = z
    plan = min((s["confidence"] for s in stages.values()), default=0.0)
    return stages, plan


def route(s):
    """Where a workflow still below the gate goes: identity when a Requester fact or decision would close it,
    else priority (a risk Priority may fund explicitly as at_risk)."""
    return "identity" if any(m.lower().startswith("ask:") for m in s["missing"]) else "priority"


def blocked(p):
    """Workflows named by a blocking Requester fact: they wait for Identity's answer."""
    return {o["workflow"] for o in lst(p.get("open_facts"))
            if isinstance(o, dict) and o.get("blocking") is True and o.get("workflow")}


def only_asks(s):
    """Every gap the judge named is a Requester fact: no revision can close it, only Identity's answer."""
    return bool(s["missing"]) and all(m.lower().startswith("ask:") for m in s["missing"])


def holds(p, not_ready):
    """Workflow name -> why it is held: behind a blocking Requester fact, not_ready itself, or downstream of either."""
    wfs = [w for w in lst(p.get("workflows")) if isinstance(w, dict)]
    held = {n: "waiting_on_identity" for n in blocked(p)}
    for n in not_ready:
        held.setdefault(n, "not_ready")
    changed = True
    while changed:
        changed = False
        for w in wfs:
            if w.get("name") not in held and any(d in held for d in lst(w.get("inputs_from"))):
                held[w["name"]] = "waiting_on_dependency"
                changed = True
    return held


# ---- P152 (D628): the workflow templates (wf_template.py), while J2_WORKFLOW_TEMPLATES is on

def template_faults(p, goal):
    """P152 (D628): what the plan's templates break, one fault per line: a row with no template key, a null template for
    a workflow that writes a file, and wf_template.lint's faults (L1 to L8)."""
    texts = dict(numbered(goal or {}))      # `delivers` holds charter numbers: done-when text by number
    done_when = [texts.get(i, "") for i in range(1, max(texts, default=0) + 1)]
    out = []
    for w in lst(p.get("workflows")):
        if not isinstance(w, dict):
            continue
        n = w.get("name") or "?"
        if "template" not in w:
            out.append(f"workflow {n}: template is missing (write null only when it writes no file)")
        elif w["template"] is None:
            if need := wf_template.required_files(w):
                out.append(f"workflow {n}: it writes {', '.join(need)}, so template cannot be null")
        else:
            out += wf_template.lint(w["template"], w, done_when)
    return out


def template_reasons(plan, scores, goal=None):
    """D845: {workflow name: why its template cannot stay}: none where one is needed, the lint's faults, and the judge's "no" to TP1 or TP2."""
    out = {}
    for w in lst(plan.get("workflows")):
        if not isinstance(w, dict):
            continue
        n = w.get("name")
        if not isinstance(w.get("template"), dict):      # no key, not an object, or null on a workflow that writes a file
            if "template" not in w or w["template"] is not None or wf_template.required_files(w):
                out[n] = ["template missing"]
            continue
        tno = (scores.get(n) or {}).get("template_no") or {}
        why = template_faults({"workflows": [w]}, goal) + [m if str(m).startswith(i + ":") else f"{i}: {m}" for i, m in tno.items()]
        if why:
            out[n] = why
    return out


def repair_templates(s, plan, scores, goal, mocks, rnd):
    """D845, after the last round: the templates that cannot stay are sent back once, on their own, with why; each new one that passes
    the lint is judged by TP1 and TP2 alone. The workflows and their scores are left as they are. plan and scores are changed in place."""
    why = template_reasons(plan, scores, goal)
    if not why:
        return
    rows = {w.get("name"): w for w in lst(plan.get("workflows")) if isinstance(w, dict) and w.get("name") in why}
    s.log(f"  templates sent back once: {', '.join(map(str, rows))}")
    task = (f"{charter_block(goal)}\n\nTHESE WORKFLOWS ARE PLANNED AND STAY AS THEY ARE. Only the template of each is at fault:\n"
            f"{json.dumps(list(rows.values()), ensure_ascii=False)}\n\nWHAT IS WRONG WITH EACH TEMPLATE:\n"
            + "\n".join(f"- {n}: " + "; ".join(why[n]) for n in rows)
            + "\n\nWrite each of these templates again so that nothing named is wrong with it (the Templates section). Reply with one JSON "
            'object: {"templates": [{"workflow": str (its name), "template": the whole template}]}')
    got = s.ask_plan(planner_system(), task, mocks.get("templates") or (lambda: "{}")) or {}
    new = {t["workflow"]: t["template"] for t in lst(got.get("templates"))
           if isinstance(t, dict) and isinstance(t.get("workflow"), str) and t["workflow"] in rows and isinstance(t.get("template"), dict)}
    new = {n: t for n, t in new.items() if not template_faults({"workflows": [{**rows[n], "template": t}]}, goal)}
    if not new:
        return
    for n, t in new.items():
        rows[n]["template"] = t
    spec = {n: {i: (c, wt, q) for i, c, wt, q in TEMPLATE_QUESTIONS} for n in new}
    again, _ = s._answers(goal, plan, spec, {}, lambda sp: mocks["judge"](rnd, plan, sp))
    for n in new:
        tno = (again.get(n) or {}).get("template_no")
        if n in scores:
            scores[n] = {**{k: v for k, v in scores[n].items() if k != "template_no"}, **({"template_no": tno} if tno else {})}


def drop_templates(plan, scores, goal=None):
    """P152 (D628), D845: each workflow whose template still cannot stay after its repair loses it (template null), never the workflow
    or any of its score. plan and scores are changed in place. Rows {"workflow", "reasons"}."""
    why = template_reasons(plan, scores, goal)
    for w in lst(plan.get("workflows")):
        if isinstance(w, dict) and w.get("name") in why:
            w["template"] = None
            if w["name"] in scores:
                scores[w["name"]] = {k: v for k, v in scores[w["name"]].items() if k != "template_no"}
    return [{"workflow": n, "reasons": r} for n, r in why.items()]


# ---- the calls

PLAN_FMT = """{
 "certainty_assessment": {"zone": "operate"|"analyze"|"experiment"|"stabilize", "signals": {"broken"|"reaction"|"facts_given"|"known_pattern"|"open_choices": {"answer": "yes"|"no"|"unknown", "evidence": str}}, "rationale": str},
 "analysis": {"options": [str], "chosen": str, "why": str, "assumptions": [str]}|null,
 "deferred": [{"item": int, "until": str}],
 "factors": [{"name": str, "source": "brief"|"general"|"research"|"budget", "quote": str|null, "citation": str|null, "why": str, "stages": [stage id] (exactly the stages that list it in owns_factors; [] for a budget factor)}],
 "unplaced": [{"name": str, "why": str}],
 "stages": [{"id": str (a stage id from the stage table in the Realization section), "thinking": str, "tiers": ["strategy"|"capability"|"architecture"|"feature"|"contract"|"implementation"], "goal": str, "done_test": str, "method": str|null, "owns_factors": [factor name], "inputs_from": [stage id]}],
 "workflows": [{"name": str (unique), "stage": stage id, "certainty": zone, "certainty_signals": [str], "approach": str (one sentence), "goal": str, "done_test": str (observable, pass/fail), "delivers": [item number], "informs": [item number], "inputs_from": [workflow name], "experiment": {"hypothesis": str, "signal": str, "fails_if": str, "limit": str}|null, "research": {"question": str, "feeds": str, "min_sources": int (3 or more), "output": "research.md#R-n"}|null}],
 "open_facts": [{"fact": str, "workflow": workflow name, "blocking": bool, "handling": str}],
 "not_ready": []
}"""
CHANGES_FMT = ',\n "changes": [{"workflow": str, "weakest": str, "remedy": str, "axis": "ask"|"research:find"|"research:method"|"certainty:analyze"|"certainty:experiment"|"certainty:stabilize"|"certainty:reread"|"realization:add"|"realization:deepen"|"realization:split"|"rewrite"}]\n}'
REVISE_FMT = PLAN_FMT[:-2] + CHANGES_FMT
DELIVERABLES_FMT = (',\n "deliverables": [{"type": str (the deliverable\'s name: lower case, _ between words), "why": str (one clause), '
                    '"new": {"label": str, "recommended_practice": bool (true when the deliverable is guidance '
                    'people follow, where labelled good-practice lines help)}}] (build order: a '
                    'deliverable after every one it reads),\n "documents": [{"file": str (a .md path inside the product\'s folder), '
                    '"why": str (one clause)}] (each written document the brief asks for; [] when none),\n '
                    '"sends": ["send_email"|"send_slack_message"] ([] when none),\n "needs_real_data": bool (true when what this '
                    'brief asks for reads the Requester\'s own accounts or services, e.g. their Slack, Gmail or calendar; a file the '
                    'Requester gave to this run is not such data),\n "named": bool (false when the brief does not say clearly what is delivered and the first deliverable is your best reading),\n "alternatives": [str] (when named is false: the other deliverables it could be, likeliest first; [] otherwise)\n}')      # sends: P54 (D470); documents: P56 (D472); named, alternatives: P81 (D503); needs_real_data: P147 (D616)


# P148 (D625): Adaptation's choice of the deliverable after the charter: the deliverables part of the plan's format,
# without the documents and sends (Identity's) and without workflows; it keeps P147's needs_real_data (D616)
_D = DELIVERABLES_FMT
QUALITY_MAX, QUALITY_LEN = 9, 300      # D841 (Stage A): the count and length limits of D729's model-written rubric (P226), for any deliverable
QUALITY_FMT = (f',\n "quality": [str] (1 to {QUALITY_MAX} quality points for THIS deliverable: each one quality a reviewer can check in '
               f'the result, one sentence of at most {QUALITY_LEN} characters; none repeats a done-when item or another point)')
TYPE_FMT = ('{"say": str (one sentence to the team: what this run delivers and why)' + QUALITY_FMT + _D[:_D.index(',\n "documents"')]
            + _D[_D.index(',\n "needs_real_data"'):])      # needs_real_data: P147 (D616), kept; quality: D841 (Stage A)


def plan_fmt(types=None, revise=False, writes=False):
    """PLAN_FMT (REVISE_FMT), with types: plus deliverables, and the type each workflow serves. writes (P56, D472): the
    brief names documents, so each workflow lists the ones it writes (with types, always)."""
    f = PLAN_FMT
    if wf_template.on():      # P152 (D628): each workflow's template, after its research
        f = f.replace('"output": "research.md#R-n"}|null}', '"output": "research.md#R-n"}|null, ' + wf_template.TEMPLATE_FMT + '}')
    w = ' "writes": [str] (the documents it writes, by their file; [] when none),'
    if types is not None:
        f = f.replace('"inputs_from": [workflow name],', '"inputs_from": [workflow name], "serves": str (the '
                      'deliverable type it builds),' + w)[:-2] + DELIVERABLES_FMT
    elif writes:
        f = f.replace('"inputs_from": [workflow name],', '"inputs_from": [workflow name],' + w)
    return f[:-2] + CHANGES_FMT if revise else f


JUDGE_FMT = """{"answers": [{"workflow": str, "a": {"<question id>": {"answer": "yes"|"no"|"n/a", "note": str (required for no: what is missing; start with ask:, research: or probe: when it is missing information)}}, "compare": "better"|"same"|"worse"|null (only for workflows listed under REVISED)}]}"""
CHECKLIST_FMT = """{"items": [{"item": int (done-when number), "question": str}]}"""
SPLIT_FMT = """{"splits": [{"workflow": str (its name in the plan), "whole": str|null (why it stays one workflow; null when it is cut), "workflows": [the pieces, each with the same keys as the plan's workflows; [] when it stays whole], "readers": [{"workflow": str (a workflow that read the old one), "reads": [piece names]}]}]}"""
IMPROVE_FMT = """{"workflows": [each workflow named above, improved, with the same keys as the plan's workflows], "changes": [{"workflow": str, "remedy": str}]}"""


def _read(name):
    with open(os.path.join(AGENTS, name), encoding="utf-8") as f:
        return f.read()


PART = "<!-- {0}:START[^>]*-->\n?(.*?)<!-- {0}:END -->"
PLANNING_PART = re.compile(r"\s*" + PART.format("PLANNING"), re.S)      # stripped from Adaptation's role (j2.py)
TEMPLATES_PART = re.compile(r"\s*" + PART.format("TEMPLATES"), re.S)      # P152 (D628): stripped from the planner's part while off
TEMPLATES_MARK = re.compile(r"^[ \t]*<!-- TEMPLATES:(?:START|END)[^>]*-->[ \t]*\n?", re.M)      # P152 (D628): its marker lines, while on


def adaptation_part(name):
    """A marked part of adaptation.md: "PLANNING" (all of it), "REALIZATION" or "CERTAINTY"."""
    m = re.search(PART.format(name), _read("adaptation.md"), re.S)
    return m.group(1).strip() if m else ""




def planner_system():
    part = adaptation_part("PLANNING")
    # P152 (D628): the TEMPLATES part goes to the planner only while J2_WORKFLOW_TEMPLATES is on, and its marker lines never
    # do; with the switch off the prompt is byte for byte what it was
    part = TEMPLATES_MARK.sub("", part) if wf_template.on() else TEMPLATES_PART.sub("", part)
    return ("You are Adaptation in J2, the department's planner. Identity has set the goal; you decide how it becomes "
            "real. Follow the planning part of adaptation.md below exactly: the Realization section says where to cut, "
            "the Certainty section what kind of cut each workflow gets. Reply with one JSON object and nothing else.\n\n"
            + part.replace("<!-- STAGE TABLE -->", stage_table()))


def judge_system():
    return (_read("confidence-judge.md") + "\n\nThe Certainty section of adaptation.md, for the zone_fit check:\n\n"
            + adaptation_part("CERTAINTY") + "\n\nReply with one JSON object and nothing else.")


def charter_text(goal, by_number=False):
    """What Adaptation and the judge read of Identity's charter. by_number: items by charter number (a change)."""
    lines = [f"STATEMENT: {goal.get('statement', '')}"]
    for k in ("audience", "standards", "rules"):
        if goal.get(k):
            v = goal[k]
            lines.append(f"{k.upper()}: " + ("; ".join(v) if isinstance(v, list) else str(v)))
    lines.append("DONE WHEN:")
    lines += [f"  {i}. {d}" for i, d in (numbered(goal) if by_number else enumerate(goal.get("done_when") or [], 1))]
    def fact(x):      # P60 (D478): an entry as Identity wrote it: a plain string, or {"fact", "item"} / {"criterion", "fact"} (j2.py's _tbc)
        return x if isinstance(x, str) else str(x.get("fact") or x.get("criterion") or x)
    for k, head in (("facts", "FACTS (from the brief and the Requester, word for word)"),
                    ("exact_facts", "EXACT FACTS (must appear exactly as written)"),
                    ("confirmed_facts", "CONFIRMED BY THE REQUESTER (word for word)")):
        if goal.get(k):      # P60 (D478): the planner and the judge read every fact of the charter, one per line
            lines.append(head + ":")
            lines += [f"  - {fact(x)}" + (f" (item {x['item']})" if isinstance(x, dict) and x.get("item") else "") for x in goal[k]]
    if goal.get("open_inputs"):
        lines.append("OPEN_INPUTS: " + "; ".join(fact(x) for x in goal["open_inputs"]))
    if goal.get("to_be_confirmed"):      # P60 (D478): word for word, one per line, and named as not confirmed
        lines.append("TO BE CONFIRMED (not confirmed by the Requester; do not treat as fact):")
        lines += [f"  - {fact(x)}" for x in goal["to_be_confirmed"]]
    return "\n".join(lines)


def charter_block(goal, by_number=False):
    """The charter as the planner and the judge read it; before the charter (choosing the deliverables), the brief."""
    if goal.get("brief"):
        return ("BRIEF (the Requester's words and answers so far; Identity writes the charter for each chosen type "
                f"afterwards):\n{goal.get('statement', '')}")
    return f"CHARTER (from Identity):\n{charter_text(goal, by_number)}"


ONE_PATH = ("Everything is built the same way: a builder with tools writes the files of ONE folder (code with the test it runs, HTML "
            "files, written documents) and code checks them. ")


def choose_text(types=()):
    """P148 (D625), D840: what Adaptation is told when it names the deliverable, after the charter (no plan, no judge)."""
    return (ONE_PATH + "Name what this run delivers: ONE deliverable, named for what it makes (lower case, _ between words, such as "
            "rosa_bakery_site or photo_renamer), with a one-clause why and \"new\": its label (a few words a person reads) and "
            "recommended_practice: true when it is guidance people follow (it may give labelled good practice), else false. A written "
            "document the charter asks for is a file inside it. Set named to false only when the charter does not say clearly what is "
            "delivered.")


QUALITY_TEXT = (f"Also write quality: 1 to {QUALITY_MAX} points on which THIS deliverable is judged, beyond the done-when items. Each "
                "is one quality a reviewer can check in the result, in one sentence (for example: every number carries its unit). Write "
                "these first: for each word or number that could be read in two ways, and each record one part of the result writes and "
                "another reads, a point that fixes it for every part (its one meaning and how it is worked out, or its field names). Keep "      # P311 (D862)
                "at least two points for what sets good work of this kind apart for the person who receives it, as someone who does it for a "
                "living would judge it, each exact enough to see in the result. A "      # P314 (D875)
                "done-when item is checked already: do not repeat one. Code adds the points to the rubric Audit judges, as Q-1, Q-2 "
                "and so on.")      # D841 (Stage A)


def _flat(s):
    return " ".join(re.sub(r"[^a-z0-9]+", " ", str(s).lower()).split())


def quality_points(p, done_when=()):
    """D841 (Stage A): the quality points Adaptation wrote for THIS deliverable (its reply's "quality") and what is wrong with them:
    (points, faults). The shape of D729's check of a model-written rubric (a list of 1 to QUALITY_MAX sentences), with a length limit,
    no point twice and no point that repeats a done-when item (compared without case and punctuation). Any fault: no points ([])."""
    raw = (p or {}).get("quality") if isinstance(p, dict) else None
    if not isinstance(raw, list) or not 1 <= len(raw) <= QUALITY_MAX:
        n = f"{len(raw)} points" if isinstance(raw, list) else "none"
        return [], [f"quality: write 1 to {QUALITY_MAX} quality points for this deliverable, each a sentence (it has {n})"]
    out, faults, items = [], [], {_flat(c): i for i, c in enumerate(done_when or [], 1)}
    for n, t in enumerate(raw, 1):
        if not isinstance(t, str) or not t.strip():
            faults.append(f"quality point {n}: it must be a sentence, not {t!r}")
        elif len(t.strip()) > QUALITY_LEN:
            faults.append(f"quality point {n}: at most {QUALITY_LEN} characters (it has {len(t.strip())})")
        elif _flat(t) in items:
            faults.append(f"quality point {n}: it repeats done-when item {items[_flat(t)]}, which is checked already")
        elif _flat(t) in [_flat(x) for x in out]:
            faults.append(f"quality point {n}: it repeats another point")
        else:
            out.append(t.strip())
    return ([] if faults else out), faults


def types_text(types=()):
    """The deliverable the planner names (before the charter): as `choose_text`, plus the documents and the sends."""
    return (choose_text() + " Every workflow serves it.\ndocuments: each written document the brief asks for (requirements, a "
            "design, a report, rules), as a .md file inside the product's folder with a one-clause why; a workflow that serves the "
            "product writes it and names it in writes.\nsends: list a send only when the Requester asks that a finished file of this "
            "run be sent to them by email or Slack. What the built product will do is not a send of this run, and a sentence that "
            "forbids sending is not one.")


def _web_note(web):
    return ("WEB ACCESS: research workflows in this run can read outside sources." if web else
            "WEB ACCESS: none in this run. Do not plan research workflows; keep such factors general and mark them "
            "unverified in why.")


def plan_task(goal, web, extra="", types=None, writes=False):
    return (f"{charter_block(goal)}\n\n{_web_note(web)}{extra}"
            + (f"\n\n{types_text(types)}" if types is not None else "") + "\n\nPlan how this goal becomes real. "
            "Work through the Realization section's Steps 1 to 3: factors, stages, then workflows inside the stages, each with "
            "its certainty zone. Every done-when item is delivered by exactly one workflow (or deferred). A separate "
            f"judge will score each workflow afterwards; you don't score.\n\nReply format:\n{plan_fmt(types, writes=writes)}")


def revise_task(goal, web, plan, low, extra="", only=None, types=None, writes=False):
    """only (a change's one small fix): revise just these workflows, keeping their names; the charter by number."""
    if only is not None:
        low = {n: s for n, s in low.items() if n in only}
    lines = [f"- {n}: score {s['score']:.2f}, weakest {s['weakest']}; missing: " + ("; ".join(s["missing"]) or "-")
             for n, s in low.items()]
    how = ("Revise the plan (the Realization section's Step 5): for each workflow above, apply the remedy "
           "for its weakest check. Keep every other workflow exactly as it is, with the same name. Keep a revised "
           "workflow's name unless you split it." if only is None else
           "Revise only the workflows above, as one small fix (the Realization section's Step 5): apply the remedy for "
           "each one's weakest check without splitting it, and keep its name. Keep every other workflow exactly as it "
           "is, with the same name.")
    return (f"{charter_block(goal, only is not None)}\n\n{_web_note(web)}{extra}"
            + (f"\n\n{types_text(types)}" if types is not None else "") + "\n\nYOUR CURRENT PLAN:\n"
            f"{json.dumps(plan, ensure_ascii=False)}\n\nTHE JUDGE SCORED THESE WORKFLOWS BELOW {THRESHOLD:.2f}:\n"
            + "\n".join(lines) + f"\n\n{how} Name each change in changes.\n\nReply with the full plan in this "
            f"format:\n{plan_fmt(types, revise=True, writes=writes)}")


def wire_inputs(plan, scores):
    """P171 (D651): for each workflow whose weakest check is "inputs", every other workflow of this plan that the judge's missing
    text names by its exact name, and that is not in its inputs_from yet, is added there, unless that workflow reads from it
    already (no loop). Only the plan's own names are read, never a word list. Returns the names whose inputs_from changed."""
    wfs = {w["name"]: w for w in lst(plan.get("workflows")) if isinstance(w, dict) and isinstance(w.get("name"), str) and w["name"]}

    def reads(n, seen):
        for d in lst((wfs.get(n) or {}).get("inputs_from")):
            if d not in seen:
                seen.add(d)
                reads(d, seen)
        return seen
    wired = []
    for n, sc in scores.items():
        if (sc or {}).get("weakest") != "inputs" or n not in wfs:
            continue
        text, have = " ".join(str(m) for m in sc.get("missing") or []), set(lst(wfs[n].get("inputs_from")))
        add = [m for m in wfs if m != n and m not in have and n not in reads(m, set())
               and re.search(r"(?<![\w-])" + re.escape(m) + r"(?![\w-])", text)]
        if add:
            wfs[n]["inputs_from"] = [*lst(wfs[n].get("inputs_from")), *add]
            wired.append(n)
    return wired


def parts_over(plan, checklist, goal):
    """P316 (D877), R8: workflow name -> the checkable parts it delivers, for each workflow that delivers more than PARTS_MAX. The parts are the
    judge's item questions, written once for this charter, so the measure follows the goal and names no kind of output."""
    skip, out = set(real_run_items(goal)), {}
    for w in lst(plan.get("workflows")):
        if isinstance(w, dict) and w.get("name"):
            mine = [k["question"] for k in checklist if k["item"] in lst(w.get("delivers")) and k["item"] not in skip]
            if len(mine) > PARTS_MAX:
                out[w["name"]] = mine
    return out


def split_task(goal, web, plan, parts, extra="", faults=()):
    return (f"{charter_block(goal)}\n\n{_web_note(web)}{extra}\n\nTHE PLAN:\n{json.dumps(plan, ensure_ascii=False)}\n\n"
            "OPEN THESE WORKFLOWS. Each delivers several checkable parts:\n"
            + "\n".join(f"- {n}:\n" + "\n".join(f"  - {q}" for q in qs) for n, qs in parts.items())
            + "\n\nCode opened these by counting; the count is no verdict. For each one, apply rule R8. When it makes one result, or "
            "the whole goal is a small one, keep it whole and say why in one clause. Otherwise cut it:\n"
            "- One workflow per result. The parts listed show where to look; parts that can only be checked together stay together.\n"
            "- One piece keeps the workflow's name and reads the others. It makes the last result and, where the pieces meet, joins them; its "
            "done_test runs them together.\n"
            "- Every other piece has a new name, makes a result (never only tests), writes files that no other workflow writes, and has a "
            "done_test that passes before the joining piece exists.\n"
            "- Together the pieces deliver exactly the items the old one delivered, each item by one piece: the first after which the whole item "
            "can be checked. A piece that makes a part of an item lists it in informs.\n"
            "- What two pieces share (a name, a format, a function) is settled by a workflow both read.\n"
            "- Workflows that read the old one go on reading it by that name. When one needs only some of the pieces, name it in readers with "
            "those pieces, so it need not wait for the rest. A piece may read a piece of another workflow you cut here.\n"
            "Change no other workflow."
            + ("\n\nTHESE CUTS BROKE THE PLAN:\n- " + "\n- ".join(faults) + "\nSend only these again, corrected, or keep them whole."
               if faults else "") + f"\n\nReply format:\n{SPLIT_FMT}")


def apply_splits(plan, reply, parts, goal, check):
    """The plan with every cut that keeps it sound, and what is wrong with the others ({workflow: fault}). A cut is taken alone, so one
    bad cut never costs a good one; a workflow whose cut is refused stays whole. check(plan) gives a plan's faults."""
    done, bad, todo = set(), {}, [x for x in lst((reply or {}).get("splits")) if isinstance(x, dict)]
    for x in todo + todo:      # twice: a piece may read a piece of a cut that comes later
        n = str(x.get("workflow"))
        new = [w for w in lst(x.get("workflows")) if isinstance(w, dict)] if n in parts else []
        if len(new) < 2 or n in done:
            continue
        old = next(w for w in plan["workflows"] if isinstance(w, dict) and w.get("name") == n)
        reads = {str(y.get("workflow")): lst(y.get("reads")) for y in lst(x.get("readers")) if isinstance(y, dict) and lst(y.get("reads"))}
        wfs = [y for w in plan["workflows"] for y in (new if w is old else [w if w.get("name") not in reads or n not in lst(w.get("inputs_from")) else
               {**w, "inputs_from": [d for d in w["inputs_from"] if d != n] + [d for d in reads[w["name"]] if d not in w["inputs_from"] or d == n]}])]
        had, files, why = set(check(plan)), {}, []
        if [w.get("name") for w in new].count(n) != 1:
            why.append("one piece must keep its name")
        if sorted(i for w in new for i in lst(w.get("delivers"))) != sorted(lst(old.get("delivers"))):
            why.append(f"its pieces must deliver exactly items {lst(old.get('delivers'))}, each once")
        join = next((w for w in new if w.get("name") == n), {})
        if miss := [w.get("name") for w in new if w is not join and w.get("name") not in lst(join.get("inputs_from"))
                    and not any(w.get("name") in lst(o.get("inputs_from")) for o in new if o is not join)]:
            why.append(f"the piece that keeps its name does not read {', '.join(map(str, miss))}")
        for w in new:
            for f in program_files(w):
                files.setdefault(str(f), set()).add(w.get("name"))
        why += [f"{f} is written by {' and '.join(sorted(map(str, who)))}" for f, who in files.items() if len(who) > 1]
        why += [f for f in check({**plan, "workflows": wfs}) if f not in had]
        if why:
            bad[n] = "; ".join(why[:4])
        else:
            plan = {**plan, "workflows": wfs}
            done.add(n)
            bad.pop(n, None)
    return plan, bad


def improve_task(goal, plan, low):
    """A change's improvement round: only the workflows in low ({name: the judge's settled result}) are rewritten."""
    lines = [f"- {n}: score {s['score']:.2f}, weakest {s['weakest']}; missing: " + ("; ".join(s["missing"]) or "-")
             for n, s in low.items()]
    return (f"CHARTER (from Identity):\n{charter_text(goal, True)}\n\nTHE PLAN:\n{json.dumps(plan, ensure_ascii=False)}"
            f"\n\nTHE JUDGE SCORED THESE WORKFLOWS BELOW {THRESHOLD:.2f}:\n" + "\n".join(lines) + "\n\nImprove only "
            "these workflows, once (the Realization section's Step 5): close the gaps named, for example by reading a "
            "workflow of the plan that makes what is missing (inputs_from) or by making the done-test checkable. Keep "
            "each one's name, stage and delivers; don't split it. Reply with only these workflows.\n\n"
            f"Reply format:\n{IMPROVE_FMT}")


def checklist_task(goal, items=None):
    which = "each done-when item" if items is None else f"each of done-when items {', '.join(map(str, items))}"
    return (f"CHARTER (from Identity):\n{charter_text(goal, items is not None)}\n\nWrite the item questions for this "
            f"charter: for {which}, 1 to 3 yes/no questions, each asking whether a done-test verifies one concrete, "
            "checkable part of that item. Use the charter's own numbers and words, and ask about behaviour or content, not only "
            "presence. Example, for 'a round lasts exactly 30 seconds, then the end screen appears': 'Does a check "
            "verify that a round ends after exactly 30 seconds?' and 'Does a check verify that the end screen appears "
            "when the round ends?'. The questions are frozen for every round of this plan.\n\n"
            f"Reply format:\n{CHECKLIST_FMT}")


def judge_task(goal, plan, spec, revised, change=None):
    qs = [{"workflow": n, "questions": {i: t for i, (_, _, t) in q.items()}} for n, q in spec.items()]
    rev = ""
    if revised:
        rev = ("\n\nREVISED since the last round: say in compare whether each new version closes the gaps named then "
               "(better, same or worse):\n" + json.dumps(revised, ensure_ascii=False))
    if change:
        rev += ("\n\nCHANGE: the charter changed. Each workflow below was edited to take on the done-when items listed "
                "for it (charter numbers); judge it as written now. G0 asks whether those items are its job at all:\n"
                + json.dumps(change))
    return (f"{charter_block(goal, change is not None)}\n\n"
            + (f"REQUESTER'S BRIEF (what the charter's items point back to; never ask for what it says):\n{goal['requester_brief']}\n\n"
               if goal.get("requester_brief") else "") +      # P183 (D667)
            f"THE PLAN:\n{json.dumps(plan, ensure_ascii=False)}\n\n"
            f"{real_run_text(goal)}"      # P113 (D596)
            f"QUESTIONS, per workflow (answer every id):\n{json.dumps(qs, ensure_ascii=False)}{rev}"
            f"{goal.get('product_files') or ''}\n\n"      # P93 (D562): the product folder's files, from j2.py
            f"Reply format:\n{JUDGE_FMT}")


PLAN_TRIES = 3      # D842: how often a plan that is not readable JSON is asked for


def from_inside(x, folder):
    """D844: the plan x with every path written from inside the output folder: `folder/` in front of a path is taken off, in the
    files a workflow writes, its template and its texts alike, so they name one file. Builders work inside the folder: run
    j2-20261222-093706-773f's plan named pulse_app/docs/safety.md, code looked for it below the folder and the builder made a second
    copy in pulse_app/pulse_app."""
    if not folder:
        return x
    if isinstance(x, dict):
        return {k: from_inside(v, folder) for k, v in x.items()}
    if isinstance(x, list):
        return [from_inside(v, folder) for v in x]
    return re.sub(r"(?<![\w./\\-])(?:\./)?" + re.escape(folder) + r"[/\\](?=[\w.*])", "", x) if isinstance(x, str) else x


def to_score(old, new, scores):
    """D843: the workflows of a revised plan the judge scores: each one that is new, was changed, reads from one of those, or has no
    score yet. The others keep the score they have: judged again with the same words, 12 workflows of run j2-20261222-093706-773f
    that had passed and were not touched fell below the gate in one round, and one of them held 16 more back."""
    was = {w.get("name"): w for w in lst(old.get("workflows")) if isinstance(w, dict)}
    rows = [w for w in lst(new.get("workflows")) if isinstance(w, dict)]
    touched = {w.get("name") for w in rows
               if json.dumps(was.get(w.get("name")), sort_keys=True) != json.dumps(w, sort_keys=True)}
    return [w.get("name") for w in rows if w.get("name") in touched or w.get("name") not in scores
            or touched & {d for d in lst(w.get("inputs_from")) if isinstance(d, str)}]


class NoPlan(Exception):
    """D842: the planner gave no plan to build from, so the run stops instead of going on with an empty one. calls: the calls made."""

    def __init__(self, why, calls=0):
        super().__init__(why)
        self.calls = calls


def unreadable(raw):
    """D842: why a reply is not readable JSON, in one line that names the place."""
    try:
        llm.extract_json(raw)
    except json.JSONDecodeError as e:
        return f"{e.msg} at line {e.lineno}, column {e.colno}, near: {e.doc[max(0, e.pos - 80):e.pos + 80]!r}"
    except ValueError as e:
        return str(e)
    return ""


class Session:
    """One planning run: counts calls and time, and keeps every call for the trace. keep (D842): called with (who, raw, why) for
    every reply that is not readable JSON, so it can be looked at afterwards."""

    def __init__(self, log=print, keep=None, folder=None):      # folder: D844, the output folder's name
        self.calls, self.seconds, self.log, self.trail, self.keep, self.folder = 0, 0.0, log, [], keep, folder

    def ask_plan(self, system, user, mock):
        """D842: Adaptation's plan as a dict, or None when none of PLAN_TRIES replies could be read. An unreadable reply is sent
        back with the error and its place, never as if the plan itself were at fault."""
        again = ""
        for _ in range(PLAN_TRIES):
            reply = self.ask("adaptation", system, user + again, mock)
            if isinstance(reply, dict):
                return from_inside(reply, self.folder)      # D844
            raw = self.trail[-1]["raw"]
            again = (f"\n\nYOUR LAST REPLY COULD NOT BE READ AS JSON: {unreadable(raw) or 'it was not one JSON object'}\n"
                     "Send the same plan again as one valid JSON object and nothing else. Inside a string write a quote as \\\", a "
                     "backslash as \\\\ and a line break as \\n.\nYOUR LAST REPLY:\n" + raw)
        return None

    def ask(self, who, system, user, mock):
        t0 = time.time()
        purpose = "change" if llm.current_tag().purpose == "change" else ("plan" if who == "adaptation" else "judge")
        with llm.tagged(role="planner" if who == "adaptation" else "judge", purpose=purpose):      # P7
            raw = llm.ask(system, user, mock, max_tokens=32000, effort="high", json_mode=True)      # P182 (D665): was 16000
        dt = time.time() - t0
        self.calls += 1
        self.seconds += dt
        try:
            reply = llm.extract_json(raw)
        except ValueError:
            reply = None
        self.trail.append({"who": who, "seconds": round(dt, 1), "meta": dict(llm.LAST_META),
                           "user": user, "raw": raw, "parsed": reply is not None})
        if reply is None and self.keep:
            self.keep(who, raw, unreadable(raw))      # D842
        self.log(f"  {who}: {dt:.0f}s" + ("" if reply is not None else " (reply was not JSON)"))
        return reply

    def plan(self, goal, task, mock, types=None, documents=None, picked=False, templates=False):      # picked: P147 (D616); templates: P152 (D628)
        """A plan, sent back once with its faults named. Returns (plan, faults still open)."""
        p = self.ask_plan(planner_system(), task, mock)
        if p is None:      # D842
            return {}, [f"no reply of {PLAN_TRIES} was readable JSON"]
        faults = plan_faults(p, goal, types=types, documents=documents, picked=picked, templates=templates)
        if faults:
            self.log(f"  plan faults: {len(faults)}; sent back once")
            p2 = self.ask_plan(planner_system(), task + "\n\nTHE PLAN CHECK FAILED:\n- " + "\n- ".join(faults)
                               + "\nFix exactly these and send the whole plan again.", mock) or {}
            f2 = plan_faults(p2, goal, types=types, documents=documents, picked=picked, templates=templates)
            if len(f2) <= len(faults) and p2.get("workflows"):
                p, faults = p2, f2
        return p, faults

    def split(self, goal, web, plan, checklist, mock, extra="", documents=None, templates=False):
        """P316 (D877), R8, once per plan: every workflow over PARTS_MAX is opened and cut into one workflow per result, or kept whole with a reason.
        A cut that breaks the plan is sent back once, then dropped. Returns (plan, its changes)."""
        parts = parts_over(plan, checklist, goal)
        if not parts:
            return plan, []
        check = lambda p: plan_faults(p, goal, documents=documents, templates=templates)
        whole, todo, bad, cut = {}, parts, {}, {}
        for _ in range(2):
            reply = self.ask("adaptation", planner_system(), split_task(goal, web, plan, todo, extra, [f"{n}: {f}" for n, f in bad.items()]), mock)
            reply = from_inside(reply, self.folder) if isinstance(reply, dict) else {}
            whole.update({str(x.get("workflow")): x["whole"] for x in lst(reply.get("splits")) if isinstance(x, dict) and str(x.get("workflow")) in todo and x.get("whole")})
            plan, bad = apply_splits(plan, reply, todo, goal, check)
            have = {w.get("name") for w in plan["workflows"] if isinstance(w, dict)}
            for x in lst(reply.get("splits")):      # P325 (D896): the names of the pieces, so the Map can draw them inside one circle
                new = [w.get("name") for w in lst(x.get("workflows")) if isinstance(w, dict)] if isinstance(x, dict) and str(x.get("workflow")) in todo else []
                if len(new) > 1 and str(x.get("workflow")) not in bad and have.issuperset(new):
                    cut.setdefault(str(x["workflow"]), new)
            if not bad:
                break
            todo = {n: parts[n] for n in bad}
        return plan, [{"workflow": n, "weakest": "size", "axis": "realization:split", "remedy": f"opened, {len(q)} checkable parts: "
                       + (f"kept whole, the cut broke the plan ({bad[n]})" if n in bad else f"kept whole: {whole[n]}" if n in whole else "cut (R8)"),
                       **({"pieces": cut[n]} if n in cut else {})} for n, q in parts.items()]

    def checklist(self, goal, mock):
        """The per-plan item questions (TICK), written once and frozen for every round."""
        return checklist_items(self.ask("judge", judge_system(), checklist_task(goal), mock), goal)

    def _answers(self, goal, plan, spec, revised, mock, change=None):
        task = judge_task(goal, plan, spec, revised, change)
        r = self.ask("judge", judge_system(), task, lambda: mock(spec))
        got, faults = judge_faults(r, spec)
        if faults:
            self.log(f"  judge faults: {len(faults)}; sent back once")
            r2 = self.ask("judge", judge_system(), task + "\n\nYOUR REPLY LACKED:\n- " + "\n- ".join(faults)
                          + "\nAnswer every question id for every workflow.", lambda: mock(spec))
            got2, f2 = judge_faults(r2, spec)
            if len(f2) <= len(faults):
                got, faults = got2, f2
        return {n: settle(got.get(n), q) for n, q in spec.items()}, faults

    def judge(self, goal, plan, checklist, mock, previous=None, names=None, change=None, types=None,
              templates=False):      # P152 (D628): TP1 and TP2 only when plan_goal asks (it alone drops a template)
        """Scores for every workflow. previous: last round's {"plan", "scores"}. A revised workflow that is not better
        than before can't score higher than before; a workflow within BORDER of the gate is judged again and the
        lower result counts. names: judge only these workflows. change (a charter change, j2_change): {workflow: the
        charter numbers it is asked to take on}; those workflows also get G0 and the K questions of those items, and
        the charter is shown by charter number ({} for numbers alone)."""
        spec = judge_spec(plan, checklist, names, change, types, skip=set(real_run_items(goal)), templates=templates)      # P113 (D596); P152
        revised, kept = {}, {}
        if previous:
            old = {w.get("name"): w for w in lst(previous["plan"].get("workflows")) if isinstance(w, dict)}
            for w in lst(plan.get("workflows")):
                n = w.get("name")
                if n not in old or n not in previous["scores"]:
                    continue
                if json.dumps(old[n], sort_keys=True) != json.dumps(w, sort_keys=True):
                    revised[n] = {"previous_version": old[n], "gaps_named": previous["scores"][n]["missing"]}
                elif previous["scores"][n].get("held_by_compare"):
                    kept[n] = previous["scores"][n]["score"]     # unchanged since a revision that didn't help
        scores, faults = self._answers(goal, plan, spec, revised, mock, change)
        for n in revised:
            prev = previous["scores"][n]["score"]
            if str(scores[n].get("compare") or "").lower() in ("same", "worse") and scores[n]["score"] > prev:
                scores[n].update(score=prev, held_by_compare=True)
        for n, prev in kept.items():
            if scores[n]["score"] > prev:
                scores[n].update(score=prev, held_by_compare=True)
        border = {n: q for n, q in spec.items() if abs(scores[n]["score"] - THRESHOLD) < BORDER}
        if border:
            self.log(f"  second look near the gate: {', '.join(border)}")
            again, f2 = self._answers(goal, plan, border, {}, mock, change)
            faults += f2
            for n, s2 in again.items():
                first = scores[n]["score"]
                if s2["score"] < first:
                    scores[n] = s2
                scores[n]["second_look"] = [first, s2["score"]]
        return scores, faults


def plan_goal(goal, web=True, out_dir=None, log=print, mocks=None, extra="", types=None, trail=False,      # P46 (D452): trail
              documents=None, picked=False, keep=None, folder=None):      # keep: D842; folder: D844, the output folder's name; P56 (D472): the documents the brief asks for, each written by one workflow; picked: P147 (D616), the Requester chose the type on the start page
    """The planning half of realization for one charter. mocks: {"checklist", "plan", "revise", "judge"} callables for
    offline runs (plan and revise take the round; judge takes the round, the plan and the question spec), used only
    when llm.MOCK. extra: rules of the system the plan runs in (J2 passes its own), added to Adaptation's task.
    types : the plan also chooses the deliverables from this type list, checked by code and judged (T1);
    goal is then the brief ({"statement", "brief": True}), with no done-when items and so no item questions.
    keep: see Session. Raises NoPlan when the first plan names no workflow (D842)."""
    mocks = mocks or default_mocks(goal, documents)      # documents: P56 (D472)
    s = Session(log, keep, folder)
    checklist = [] if goal.get("brief") else s.checklist(goal, lambda: mocks["checklist"]())
    writes = bool(documents)
    plan, faults = s.plan(goal, plan_task(goal, web, extra, types, writes), lambda: mocks["plan"](0), types, documents, picked,
                          templates=True)      # P152 (D628): the first plan's templates are linted
    if not [w for w in lst(plan.get("workflows")) if isinstance(w, dict)]:      # D842: judging and building an empty plan costs money and builds nothing asked for
        raise NoPlan("; ".join(faults[:3]) or "the plan names no workflow", s.calls)
    cuts, n = [], len(plan["workflows"])
    if types is None:      # P316 (D877), R8: the second cut, before the judge looks
        plan, cuts = s.split(goal, web, plan, checklist, lambda: mocks.get("split", lambda: '{"splits": []}')(), extra, documents, templates=True)
        if cuts:
            log(f"  opened {len(cuts)}: {n} workflows became {len(plan['workflows'])}")
            faults = plan_faults(plan, goal, documents=documents, picked=picked, templates=True)
    rounds = [{"round": 0, "plan": plan, "plan_faults": faults, "changes": cuts}]
    scores, jf = s.judge(goal, plan, checklist, lambda spec: mocks["judge"](0, plan, spec), types=types, templates=True)      # P152 (D628)
    if wired := wire_inputs(plan, scores):      # P171 (D651): code wires what the judge named, then it looks again at those
        log(f"  inputs wired by code: {', '.join(wired)}")
        scores = {**scores, **s.judge(goal, plan, checklist, lambda spec: mocks["judge"](0, plan, spec), names=wired, types=types, templates=True)[0]}
    rounds[0].update(scores=scores, judge_faults=jf)
    history = {n: [sc["score"]] for n, sc in scores.items()}
    for rnd in range(1, MAX_ROUNDS + 1):
        # A workflow behind a blocking fact, or whose gaps are all Requester facts, waits for Identity: revising it
        # can't raise its score.
        waiting = blocked(plan)
        low = {n: sc for n, sc in scores.items()
               if sc["score"] < THRESHOLD and n not in waiting and not only_asks(sc) and not (rnd > 1 and only_size(sc))}      # size alone: one round, no more
        if not low:
            break
        log(f"  round {rnd}: {len(low)} below {THRESHOLD:.2f}: {', '.join(low)}")
        new, faults = s.plan(goal, revise_task(goal, web, plan, low, extra, types=types, writes=writes),
                             lambda: mocks["revise"](rnd), types, documents, picked, templates=True)      # P152 (D628)
        if not new.get("workflows"):
            log("  the revision came back empty; keeping the last plan")
            break
        previous = {"plan": plan, "scores": scores}
        again = to_score(plan, new, scores)      # D843: the workflows the revision left alone keep their score
        plan = new
        names = [w.get("name") for w in lst(plan.get("workflows")) if isinstance(w, dict)]
        judged, jf = s.judge(goal, plan, checklist, lambda spec: mocks["judge"](rnd, plan, spec), previous, names=again, types=types,
                             templates=True) if again else ({}, [])      # P152 (D628)
        scores = {n: judged.get(n, scores.get(n)) for n in names if n in judged or n in scores}
        if wired := wire_inputs(plan, scores):      # P171 (D651)
            log(f"  inputs wired by code: {', '.join(wired)}")
            scores = {**scores, **s.judge(goal, plan, checklist, lambda spec: mocks["judge"](rnd, plan, spec), names=wired, types=types, templates=True)[0]}
        for n, sc in scores.items():
            history.setdefault(n, []).append(sc["score"])
        rounds.append({"round": rnd, "plan": plan, "plan_faults": faults, "changes": lst(new.get("changes")),
                       "scores": scores, "judge_faults": jf, "scored": again})

    dropped = None
    if wf_template.on():      # P152 (D628): a template still failing its lint, TP1 or TP2 is repaired once (D845), then dropped, never the workflow
        plan = {**plan, "workflows": [dict(w) if isinstance(w, dict) else w for w in plan["workflows"]]} \
            if isinstance(plan.get("workflows"), list) else plan      # a copy: the rounds keep what the judge saw
        scores = dict(scores)
        repair_templates(s, plan, scores, goal, mocks, rounds[-1]["round"])
        dropped = drop_templates(plan, scores, goal)
    waiting = blocked(plan)
    not_ready = [{"workflow": n, "score": sc["score"], "weakest": sc["weakest"],
                  "stop_reason": (sc["missing"] or [f"weakest check: {sc['weakest']}"])[0], "route": route(sc)}
                 for n, sc in scores.items() if sc["score"] < THRESHOLD and n not in waiting and not only_size(sc)]      # size asks for a cut, it never stops a build
    held = holds(plan, [x["workflow"] for x in not_ready])
    questions = [{"workflow": n, "score": scores[n]["score"] if n in scores else None,
                  "ask": [m for m in scores.get(n, {}).get("missing", []) if m.lower().startswith("ask:")]
                  or [o.get("fact") for o in lst(plan.get("open_facts")) if isinstance(o, dict) and o.get("workflow") == n]}
                 for n in sorted(waiting, key=str)]
    stages, plan_conf = rollup(plan, scores)
    result = {
        "goal": goal.get("statement"), "web": web, "provider": llm.PROVIDER, "model": llm.MODEL, "mock": llm.MOCK,
        "checklist": checklist,
        "plan": plan, "scores": scores, "history": history, "rounds": rounds, "not_ready": not_ready, "held": held,
        "waiting_on_identity": questions,
        "stages": stages, "plan_confidence": plan_conf, "plan_faults": rounds[-1]["plan_faults"],
        "calls": s.calls, "seconds": round(s.seconds, 1),
        **({"deliverables": deliverables(plan)} if types is not None else {}),
        **({"trail": s.trail} if trail else {}),      # P46 (D452): every call, only when asked
        **({"templates_dropped": dropped} if dropped is not None else {}),      # P152 (D628): only while the switch is on
    }
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
        with open(os.path.join(out_dir, "trace.json"), "w", encoding="utf-8") as f:
            json.dump({**result, "trail": s.trail}, f, ensure_ascii=False, indent=1)
        with open(os.path.join(out_dir, "report.md"), "w", encoding="utf-8") as f:
            f.write(report(result))
    return result


# ---- decide workflows: Adaptation's analysis before the build (in J2 a function's thinking is not priced; building is)

def decide_workflows(p):
    return [w for w in lst(p.get("workflows")) if isinstance(w, dict) and kind(w) == "decide"]


def run_order(wfs):
    """The plan's workflows in dependency order (plan order kept among those ready together), so J2 numbers them
    W-1, W-2, ... in the order they can run."""
    names, out, done = {w.get("name") for w in wfs}, [], set()
    while len(out) < len(wfs):
        ready = [w for w in wfs if w.get("name") not in done
                 and all(d in done or d not in names for d in lst(w.get("inputs_from")))]
        nxt = ready[0] if ready else next(w for w in wfs if w.get("name") not in done)    # a cycle: plan order
        out.append(nxt)
        done.add(nxt.get("name"))
    return out


def proposal_brief(result, decisions=None, answered=False):
    """What Adaptation's J2 proposal follows: every workflow of the judged plan that is not held, in run order, each
    as a plain J2 workflow (Adaptation names its output), and the items to leave out with why. answered: Identity has
    answered the blocking facts, so the workflows waiting on them are proposed too. decisions: unused (kept for older
    callers)."""
    p, held = result["plan"], result["held"]
    wfs = run_order([w for w in lst(p.get("workflows")) if isinstance(w, dict)])
    names = {w.get("name") for w in wfs}
    go = [w for w in wfs if w.get("name") not in held or (answered and held[w["name"]] != "not_ready")]
    gone = {w.get("name") for w in go}
    left = [{"item": i, "reason": f"{w.get('name')} is {held[w['name']].replace('_', ' ')}: "
                                  + ("; ".join(result["scores"].get(w["name"], {}).get("missing", [])[:2]) or "see realization.md")}
            for w in wfs if w.get("name") not in gone for i in lst(w.get("delivers"))]
    rows = [{"name": w.get("name"), "stage": w.get("stage"), "certainty": w.get("certainty"), "approach": w.get("approach"),
             "goal": w.get("goal"), "done_test": w.get("done_test"), "covers": lst(w.get("delivers")),
             "informs": lst(w.get("informs")), "after": [d for d in lst(w.get("inputs_from")) if d in names],
             **({"experiment": w["experiment"]} if isinstance(w.get("experiment"), dict) else {}),
             **({"writes": lst(w.get("writes"))} if lst(w.get("writes")) else {})} for w in go]      # writes: P56 (D472)
    if wf_template.on():      # P152 (D628): a row whose workflow holds a template writes its files, so the outputs match its paths
        for row, w in zip(rows, go):
            t = w.get("template")
            if isinstance(t, dict):
                paths = [e.get("path") for e in lst(t.get("files")) if isinstance(e, dict)]
                files = [wf_template.norm_path(x) or x for x in lst(w.get("writes")) + paths + wf_template.required_files(
                    {"research": w.get("research")}) if isinstance(x, str) and x.strip()]
                if files:
                    row["writes"] = list(dict.fromkeys(files))
    return rows, left


def without(plan, items):
    """P317 (D878): the plan without these done-when items: a workflow that delivers only them goes, and so does one that only such workflows read.
    A workflow that stays and loses an item or an input loses its template too: that was written for the whole plan. It still writes its files."""
    kept = lambda w, key, out: [x for x in lst(w.get(key)) if x not in out]      # noqa: E731
    wfs = [w for w in lst(plan.get("workflows")) if isinstance(w, dict)]
    gone = {w.get("name") for w in wfs if lst(w.get("delivers")) and set(lst(w["delivers"])) <= set(items)}
    while more := {w.get("name") for w in wfs if w.get("name") not in gone and not lst(w.get("delivers"))
                   and (r := {x.get("name") for x in wfs if w.get("name") in lst(x.get("inputs_from"))}) and r <= gone}:
        gone |= more
    files = lambda w: [f["path"] for f in lst((w.get("template") or {}).get("files") if isinstance(w.get("template"), dict) else []) if isinstance(f, dict) and f.get("path")]      # noqa: E731
    return {**plan, "workflows": [{**w, "delivers": kept(w, "delivers", items), "informs": kept(w, "informs", items), "inputs_from": kept(w, "inputs_from", gone),
                                   **({"template": None, "writes": list(dict.fromkeys(lst(w.get("writes")) + files(w)))} if set(items) & set(lst(w.get("delivers"))) or gone & set(lst(w.get("inputs_from"))) else {})}
                                  for w in wfs if w.get("name") not in gone]}


# ---- the report a person reads

def _cell(x):
    return str(x).replace("|", "/").replace("\n", " ")


def report(r):
    p, sc = r["plan"], r["scores"]
    out = [f"# Realization plan: {_cell(r['goal'])}", "",
           f"Plan confidence **{r['plan_confidence']:.2f}** · {len(lst(p.get('workflows')))} workflows · "
           f"{len(r['rounds']) - 1} revision round(s) · {r['calls']} AI calls · {r['seconds']:.0f}s · "
           f"{r['model'] or 'mock'}{' (mock)' if r['mock'] else ''} · web {'on' if r['web'] else 'off'}", ""]
    ca = p.get("certainty_assessment") or {}
    out += [f"Goal zone: `{ca.get('zone')}`. {_cell(ca.get('rationale') or '')}", "", "## Factors", "",
            "| Factor | Source | Stages | Why |", "|---|---|---|---|"]
    out += [f"| {_cell(f.get('name'))} | {f.get('source')} | {', '.join(lst(f.get('stages'))) or '-'} | "
            f"{_cell(f.get('why'))} |" for f in lst(p.get("factors")) if isinstance(f, dict)]
    if lst(p.get("unplaced")):
        out += ["", "Unplaced: " + "; ".join(_cell(u.get("name")) for u in lst(p.get("unplaced")) if isinstance(u, dict))]
    out += ["", "## Stages", "", "| Stage | Thinking | Zone (derived) | Confidence | Owns |", "|---|---|---|---|---|"]
    for s in lst(p.get("stages")):
        st = r["stages"].get(s.get("id"), {})
        out.append(f"| {s.get('id')} | {_cell(s.get('thinking'))} | {st.get('zone')} | "
                   f"{st.get('confidence', 0):.2f} | {_cell(', '.join(lst(s.get('owns_factors'))) or '-')} |")
    out += ["", "## Workflows", "", "| Workflow | Stage | Kind | Zone | Delivers | Informs | Reads | Scores | Held |",
            "|---|---|---|---|---|---|---|---|---|"]
    for w in lst(p.get("workflows")):
        n = w.get("name")
        hist = " → ".join(f"{x:.2f}" for x in r["history"].get(n, []))
        out.append(f"| {_cell(n)} | {w.get('stage')} | {kind(w)} | {w.get('certainty')} | "
                   f"{', '.join(map(str, lst(w.get('delivers')))) or '-'} | {', '.join(map(str, lst(w.get('informs')))) or '-'} | "
                   f"{_cell(', '.join(lst(w.get('inputs_from')))) or '-'} | {hist} | {r['held'].get(n, '')} |")
    for w in lst(p.get("workflows")):
        if kind(w) == "research":
            q = w["research"]
            out += ["", f"Research **{_cell(w.get('name'))}** ({w.get('stage')}): {_cell(q.get('question'))} → feeds "
                        f"{_cell(q.get('feeds'))}"]
    def flags(s):
        f = [" (capped)"] if s["capped"] else []
        if s.get("second_look"):
            f.append(" (looked twice: " + " / ".join(f"{x:.2f}" for x in s["second_look"]) + ")")
        if s.get("held_by_compare"):
            f.append(" (revision not better: held at the last score)")
        return "".join(f)
    out += ["", "## Judge, last round", "", "| Workflow | Score | Weakest | Failed | Missing |", "|---|---|---|---|---|"]
    out += [f"| {_cell(n)} | {s['score']:.2f}{flags(s)} | {s['weakest'] or '-'} | {', '.join(s['failed']) or '-'} | "
            f"{_cell('; '.join(s['missing'])) or '-'} |" for n, s in sc.items()]
    if r.get("checklist"):
        out += ["", "Item questions (frozen for this plan): " + "; ".join(
            f"{k['id']} (item {k['item']}): {_cell(k['question'])}" for k in r["checklist"])]
    for rd in r["rounds"][1:]:
        out += ["", f"## Round {rd['round']} changes", ""]
        out += [f"- **{_cell(c.get('workflow'))}** ({c.get('weakest')}, `{c.get('axis')}`): {_cell(c.get('remedy'))}"
                for c in rd["changes"] if isinstance(c, dict)] or ["- (none named)"]
    if r.get("waiting_on_identity"):
        out += ["", "## Waiting on Identity (held until the Requester answers, then judged again)", ""]
        out += [f"- **{_cell(x['workflow'])}**" + (f" {x['score']:.2f}" if x["score"] is not None else "") + ": "
                + _cell("; ".join(str(a) for a in x["ask"]) or "-") for x in r["waiting_on_identity"]]
    if r["not_ready"]:
        out += ["", "## Not ready (not funded)", ""]
        out += [f"- **{_cell(x['workflow'])}** {x['score']:.2f}, weakest {x['weakest']}, route {x['route']}: "
                f"{_cell(x['stop_reason'])}" for x in r["not_ready"]]
    if lst(p.get("open_facts")):
        out += ["", "## Open facts", ""]
        out += [f"- {_cell(o.get('fact'))} ({'blocking' if o.get('blocking') else 'non-blocking'}, "
                f"{_cell(o.get('workflow'))}): {_cell(o.get('handling'))}" for o in lst(p.get("open_facts")) if isinstance(o, dict)]
    if lst(p.get("deferred")):
        out += ["", "Deferred: " + "; ".join(f"item {d.get('item')} until {_cell(d.get('until'))}"
                                             for d in lst(p.get("deferred")) if isinstance(d, dict))]
    if r["plan_faults"]:
        out += ["", "## Plan faults still open", ""] + [f"- {_cell(f)}" for f in r["plan_faults"]]
    return "\n".join(out) + "\n"


# ---- offline replies (llm.MOCK): a plain plan, and a judge that passes everything on the second look

def mock_plan(goal):
    n = len(goal.get("done_when") or [])
    quote = (goal.get("statement") or "the goal")[:60]
    sig = {k: {"answer": a, "evidence": "mock"} for k, a in
           zip(SIGNALS, ("no", "no", "yes", "yes", "yes"))}
    wfs = [{"name": "Plan", "stage": "product", "certainty": "analyze", "certainty_signals": ["mock"],
            "approach": "Weigh the options and choose the structure first.", "goal": "One plan every build follows",
            "done_test": "Every done-when item has a place in the plan", "delivers": [], "informs": list(range(1, n + 1)),
            "inputs_from": [], "experiment": None, "research": None}]
    wfs += [{"name": f"Build item {i}", "stage": "build", "certainty": "operate", "certainty_signals": ["mock"],
             "approach": "Direct build from the plan.", "goal": f"Item {i} is real", "done_test": f"Item {i} passes its check",
             "delivers": [i], "informs": [], "inputs_from": ["Plan"], "experiment": None, "research": None}
            for i in range(1, n + 1)]
    if wf_template.on():      # P152 (D628): no mock workflow writes a file, so each has a null template
        for w in wfs:
            w["template"] = None
    return {"certainty_assessment": {"zone": "analyze", "signals": sig, "rationale": "Mock reading."},
            "analysis": {"options": ["a", "b"], "chosen": "a", "why": "mock", "assumptions": []}, "deferred": [],
            "factors": [{"name": "the goal", "source": "brief", "quote": quote, "citation": None, "why": "mock",
                         "stages": ["product"]}],
            "unplaced": [],
            "stages": [{"id": "product", "thinking": "users", "tiers": ["capability", "feature"], "goal": "A plan",
                        "done_test": "Plan covers every item", "method": "story mapping", "owns_factors": ["the goal"],
                        "inputs_from": []},
                       {"id": "build", "thinking": "making", "tiers": ["implementation"], "goal": "Every item built",
                        "done_test": "Checks pass", "method": "builder checks", "owns_factors": [],
                        "inputs_from": ["product"]}],
            "workflows": wfs, "open_facts": [], "not_ready": []}


def mock_judge(spec, fail=None, note="no step for the goal", compare=None):
    """yes to every question, except fail: {workflow: [question ids]} answered no with the note."""
    fail = fail or {}
    return json.dumps({"answers": [
        {"workflow": n, "a": {i: {"answer": "no", "note": note} if i in fail.get(n, ()) else {"answer": "yes", "note": ""}
                              for i in q}, "compare": compare}
        for n, q in spec.items()]})


def mock_template(w):
    """P152 (D628): while J2_WORKFLOW_TEMPLATES is on, a mock row that writes a file gets the smallest template the lint passes:
    one text file entry per file it writes, each with one min_words rule from done_test, and every other field unchecked."""
    need = wf_template.required_files(w)
    if wf_template.on() and need:
        w["template"] = {"schema": wf_template.SCHEMA,
                         "files": [{"path": f, "format": "text", "rules": [{"rule": "min_words", "min": 1, "from": "done_test"}]}
                                   for f in need],
                         "unchecked": [{"from": k, "why": "mock plan"} for k in wf_template.fields_of(w) if k != "done_test"]}
    return w


def deliverable_mocks(goal, names, sends=list, documents=list):      # P54 (D470): sends is called only when the offline plan is asked for
    """Choosing the deliverables offline: names as the choice, one build workflow per type and one per named document
    (P56: none reads another), and a judge that passes every workflow. names may be a callable taking the call number
    (0, 1, ...), so a test can give a first answer that fails the check and a revised one."""
    n = {"i": 0}

    def plan(rnd):
        ent = names(n["i"]) if callable(names) else names
        n["i"] += 1
        got = [d["type"] if isinstance(d, dict) else d for d in ent]      # a dict entry may carry a "new" type
        p = mock_plan(goal)
        p["stages"] = [dict(p["stages"][1], owns_factors=["the goal"], inputs_from=[])]
        p["factors"][0]["stages"] = ["build"]
        p["workflows"] = [{**{k: v for k, v in mock_plan({"done_when": ["x"]})["workflows"][1].items()},
                           "name": f"Build {t}", "goal": f"The {t} is built", "done_test": f"The {t} passes its checks",
                           "delivers": [], "serves": t, "inputs_from": [], "writes": []}
                          for t in got]
        docs = documents()
        p["workflows"] += [{**{k: v for k, v in mock_plan({"done_when": ["x"]})["workflows"][1].items()},
                            "name": f"Write {d['file']}", "goal": f"{d['file']} is written", "done_test": f"{d['file']} exists",
                            "delivers": [], "serves": got[0] if got else None, "inputs_from": [], "writes": [d["file"]]}
                           for d in docs]
        p["deliverables"] = [d if isinstance(d, dict) else {"type": d, "why": ""} for d in ent]
        p["documents"] = docs
        p["sends"] = sends()
        p["workflows"] = [mock_template(w) for w in p["workflows"]]      # P152 (D628): after writes is set
        return json.dumps(p)
    return {"plan": plan, "revise": plan, "checklist": lambda: json.dumps({"items": []}),
            "judge": lambda rnd, p, spec: mock_judge(spec)}


def mock_item_file(goal, n):
    """Mock only (D841): the file the scripted builder writes for done-when item n. A charter that lists files gives its test to the
    item that names the test and its first other file to the first item that does not; any other item writes item-<n>.md."""
    items, test = (goal or {}).get("done_when") or [], str((goal or {}).get("test") or "")
    listed = (goal or {}).get("files")
    files = [str(f).strip() for f in (listed if isinstance(listed, list) else [listed]) if str(f or "").strip() and str(f).strip() != test]
    if files and n is not None and 1 <= n <= len(items):
        if test and test in str(items[n - 1]):
            return test
        if n == next((i for i, d in enumerate(items, 1) if not (test and test in str(d))), None):
            return files[0]
    return f"item-{n}.md"


def file_mocks(goal, documents=None):
    """Mock only (D841): default_mocks for the one path's offline run: while J2_WORKFLOW_TEMPLATES is on, each build row writes the files
    of the items it delivers (mock_item_file), so each gets a template (mock_template); off, it is default_mocks unchanged."""
    m = default_mocks(goal, documents)
    plain = m["plan"]

    def plan(rnd):
        p = json.loads(plain(rnd))
        if wf_template.on():
            for w in p["workflows"]:
                if lst(w.get("delivers")) and not lst(w.get("writes")):
                    w["writes"] = [mock_item_file(goal, i) for i in lst(w["delivers"])]
                    mock_template(w)
        return json.dumps(p)
    return {**m, "plan": plan, "revise": plan}


def default_mocks(goal, documents=None):
    """The first build workflow fails D1 (critical: 0.70) on the first look and passes (0.95) after one revision.
    documents (P56, D472): each named document is written by the workflow that delivers the item naming it, else by a
    workflow of its own."""
    def plan(rnd):
        p = mock_plan(goal)
        for d in documents or []:
            f = d["file"] if isinstance(d, dict) else str(d)
            w = next((w for w in p["workflows"] if any(f in str((goal.get("done_when") or [""])[i - 1])
                                                       for i in lst(w.get("delivers")) if 0 < i <= len(goal.get("done_when") or []))), None)
            if w is None:
                w = {**p["workflows"][-1], "name": f"Write {f}", "delivers": [], "informs": [], "inputs_from": [], "writes": []}
                p["workflows"].append(w)
            w["writes"] = lst(w.get("writes")) + [f]
            mock_template(w)      # P152 (D628): after writes is set
        if rnd:
            p["workflows"][1]["done_test"] = "Item 1 is built and its check passes"
            p["changes"] = [{"workflow": "Build item 1", "weakest": "done_test", "remedy": "mock: named what to check",
                             "axis": "rewrite"}]
        return json.dumps(p)
    return {"plan": plan, "revise": plan,
            "checklist": lambda: json.dumps({"items": [{"item": i, "question": f"Is item {i} checked?"}
                                                       for i in range(1, len(goal.get("done_when") or []) + 1)]}),
            "judge": lambda rnd, p, spec: mock_judge(spec, fail={"Build item 1": ["D1"]} if rnd == 0 else None,
                                                     compare="better")}
