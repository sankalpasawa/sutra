#!/usr/bin/env python3
"""Record the shapes of J2's HTTP API into `tests/engine/golden/api_shapes.json` (work package E2, engine design 9; J2 sync 4, D150; sync 5, D160).

    scripts/py scripts/record_api_shapes.py --source <an extraction of prototypes/j2> [--commit <sutra commit>] [--out FILE] [--check]

The one J2 this product follows is the folder `prototypes/j2` of this repository. `--source` (or the variable SUTRA_J2_CHECKOUT) is
a new, empty folder it was extracted into with `git archive <commit> prototypes/j2 | tar -x --strip-components=2 -C <folder>`, and
`--commit` is that sutra commit (recorded as `j2_commit`; the default is `BASELINE`). An extraction, never the working tree, so an
edited file or a `.pyc` can never matter.

Runs J2's own `j2_server.Handler` from that folder in a child process, in mock mode with the Chrome checks faked as J2's `--fast`
flow does, and with every J2 path under a temp folder (`J2_RUNS_DIR`, memory, library): nothing is written to the extraction. It
drives one Brew Lab run to Done, then asks every GET route in three situations:

    live    no `?run=`: the run that is held by the server
    saved   `?run=<id>`: the same run read from its folder
    idle    a fresh run, before any message

and the POST routes on a fresh run. Per route it keeps the status, the content type and, for a JSON body, the KEY PATHS (the
names of the keys at every depth, `[]` for a list; a map keyed by ids is written with `*`, and so is `enums`, the enum names of a
template version: they are data, a new seed template adds some, D150), never a value: ids and times change between runs, the shape
does not. Every route of J2's server is recorded the same way, `/api/runlist` and `/api/changes` and the routes added in sync 4
(`/api/plan-map`, `/api/activity`, `/api/catalog`, `/api/artifacts/groups`, `/api/record`, `/doc/<name>`, `/view`, `POST /api/ask` and
`POST /api/settings`) included. `tests/engine/test_engine_views.py` runs the same requests against `views.py` and compares. `--check`
records again and exits 1 when the file differs. The module is also imported by that test (and by two library tests) for `key_paths`,
`ROUTES` and the scenario constants, so the two sides ask the same questions.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
BASELINE = "ee659fb54aec75bf7f5139516791aee20a0474fa"       # the sutra commit whose `prototypes/j2` the golden is recorded from (sync 8, D244: J2 main)
DEFAULT_OUT = REPO / "tests" / "engine" / "golden" / "api_shapes.json"
SCHEMA = "api-shapes/1"

BREW_LAB = ("A one-page website for Brew Lab, a small specialty coffee shop in Indiranagar, Bengaluru. Visitors should "
            "see the menu with prices, the opening hours, and where to find us, and be able to pre-order a coffee for "
            "pickup. It should feel warm and modern and work well on a phone. Include a section about our beans and the "
            "farms they come from, and a simple loyalty-card explainer (buy 9, get the 10th free).")
# The flags of the recorded run: mock, J2's own template library, artifact schemas and message board on, so that the routes that
# read those records have something to show; realization off (the unmodified mock cannot pass its cost check, E1 notes).
# D190: pinned like the engine host does (`DataPaths.j2_env()`); not part of the recorded `scenario_env`.
PINNED_ENV = {"J2_RUN_BY": "sutra-pro", "J2_PUSH_RUNS": "0"}
SCENARIO_ENV = {"STUDIO_MOCK": "1", "J2_MEMORY": "0", "J2_REALIZATION": "0", "J2_TEMPLATE_LIBRARY": "1",
                "J2_ARTIFACT_SCHEMA": "1", "J2_BOARD": "1", "J2_FORCE_QUESTION": "adaptation"}
# Maps keyed by ids: their keys are written as `*` in a key path. `enums` is the map of a template version's enum names (`FormField.type`,
# `Requirement.priority`, ...): data, which every new seed template extends, so no template can move the golden again (D150).
# `types` (the snapshot's `output_info.types`: type name -> label, tag, form, ...) is a map keyed by type names, which are data too: a
# type J2 adds, or a user's local type, must not move the golden (sync 5, D161).
MAPS = frozenset({"atoms_v1", "agents", "conditions", "rubric", "constellations", "names", "groups", "groups.*", "enums",
                  "types", "item_checks", "item_status"})      # D433: keyed by done-when item text
# Free-form agent output: the key is kept, what is inside it is not (it is the model's reply, not part of the API).
OPAQUE = frozenset({"reply", "proposal", "adaptation_final", "priority_final", "metrics"})
# Keys that exist on the engine's side only, on purpose (engine design 4.6): the live state's host, run_id and dept_id, and the
# provider and usd that calls.jsonl records gain (`call_log[]` in the state, the record of /api/call). Everything else is equal.
_CALL_LOG = {"call_log[].provider", "call_log[].usd"}
_LIVE_STATE = {"host", "host.pid", "host.alive", "run_id", "dept_id", "live"}      # live: D453, the run's agent_live.json entries
# D433: engine-only, on purpose: each done-when item's runnable check and its builder-set status (the J2 the golden is recorded from has neither)
_DONE_BUILT = {"goal.item_checks", "goal.item_checks.*", "goal.item_checks.*.type", "goal.item_checks.*.target", "goal.item_checks.*.expect",
               "workflows[].item_status", "workflows[].item_status.*", "workflows[].item_status.*.status", "workflows[].item_status.*.reason"}
# P56 (D472): an artifact row names the workflow that wrote it, its stage and zone, and each passed write
_WORKFLOW_ROW = {f"{g}[].{k}" for g in ("deliverables", "records") for k in (
    "workflow", "workflow_name", "stage", "zone", "document", "writes", "writes[].workflow", "writes[].sha256", "writes[].time",
    "writes[].version")}
# D472: the catalog also lists the shared library's workflow outputs (views.library_artifacts)
_VERSION_KEYS = ("version", "sha256", "time", "stored", "team", "run", "mock", "workflow", "workflow_name", "stage", "zone")
_LIBRARY_ARTIFACTS = ({"library_artifacts"} | {f"library_artifacts[].{k}" for k in ("slug", "name", "product", "file", "versions", "latest", "text")}
                      | {f"library_artifacts[].versions[].{k}" for k in _VERSION_KEYS} | {f"library_artifacts[].latest.{k}" for k in _VERSION_KEYS})
# D475: a template's answer carries the library page's view of it (`shelf`) with a run folder too. J2 gives it only without one (the idle shape of the
# golden has exactly these paths); views.library_item adds J2's own template_skeleton to the live and the saved answers, nothing of Sutra's.
_SHELF_VIEW = ({"shelf", "shelf.schema", "shelf.agent", "shelf.agent[].name", "shelf.agent[].text", "shelf.human", "shelf.human.format", "shelf.human.skeleton", "shelf.summary"}
               | {f"shelf.human.skeleton.{k}" for k in ("artifact", "description", "extends", "facts", "fields", "kind", "name", "objects", "rules", "section", "version")}
               | {f"shelf.human.skeleton.fields[].{k}" for k in ("description", "enum", "name", "nullable", "required", "type")}
               | {f"shelf.human.skeleton.rules[].{k}" for k in ("from", "name", "path", "rule", "values")}
               | {f"shelf.summary.{k}" for k in ("adapted_from", "artifact", "extends", "fields", "generic_key", "key", "kind", "made_by", "made_by.run", "made_by.workflow", "mock",
                                                "name", "outputs", "section", "version")}
               | {f"shelf.summary.outputs[].{k}" for k in ("id", "label", "run", "section", "type", "workflow")})
# D475, D500: the form of an artifact's type and whether it makes a program (views.artifact_extra); a program's recorded facts are their own request
_ARTIFACT_EXTRA = {"artifacts[].form", "artifacts[].is_program"}
# D558 (P89): how a workflow with a zone runs, and its failed check runs (the J2 the golden is recorded from has neither)
_HOW = {"workflows[].check_fails", "workflows[].how"} | {f"workflows[].how.{k}" for k in (
    "check", "check_from", "model", "effort", "backup", "template", "skills", "reason")}
# D597, D598 (P115, P117): what code stamps on a workflow row that is built but waits for its real run or whose last checks failed, and on its part
_CODE_FLAGS = {"workflows[].awaiting_real_run", "workflows[].checks_failed", "studio.parts[].awaiting_real_run", "studio.parts[].checks_failed"}
# D614 (P136, review of 0.17.4): the one boolean the page reads for "finished": per part, per activity line (only on a line that is not a clean finish), per history row of a part's record and per method row of a deliverable's
_SETTLED = {"studio.parts[].settled", "studio.stream[].settled"}
# D598 (review fix): a build whose last checks failed posts one more chat line for the Requester, marked humans_only (no agent reads it); a run with no such build has no such key
_REQUESTER_LINE = {"chat[].humans_only"}
# D627 (P151): no run writes a style guide, so the snapshot's `style` is null where J2's held the guide's fields; the key itself stays
_STYLE_GUIDE = {"style." + k for k in ("buttons", "buttons.primary", "buttons.secondary", "card", "fonts", "fonts.body", "fonts.google_fonts_url",
                                     "fonts.heading", "notes", "palette", "palette.accent", "palette.background", "palette.muted", "palette.primary",
                                     "palette.secondary", "palette.surface", "palette.text", "radius", "spacing", "spacing.section", "spacing.unit")}
# and in the recorded page run the style guide was the one file a builder read, so the map's inputs and readers and the tree's read_by have
# no entry to show now (a run whose builders read another workflow's file still shows them)
_STYLE_GUIDE_ROW = {"workflows[].style_guide"}
# D841: a run saved before D840 opens as its files and report, so the snapshot's keys that only such a run filled went: the page, the
# design-document set and the style guide
_PRE_D840 = {"docset", "docset_files", "page", "style"} | _STYLE_GUIDE
# D841 (review F6): the keys of the deleted features (the fixes switch, the forced question, the template router) are not written
_DEAD_SWITCHES = {"fixes", "force_question", "has_templates"}
REMOVED = {"state": _PRE_D840 | _STYLE_GUIDE_ROW | _DEAD_SWITCHES, "state_since": _PRE_D840 | _STYLE_GUIDE_ROW | _DEAD_SWITCHES,      # keys of J2's answer the engine no longer gives
           "map": {"constellations.*.inputs[].file", "constellations.*.inputs[].id", "constellations.*.inputs[].label",
                   "constellations.*.inputs[].section", "constellations.*.inputs[].team", "edges[].readers", "edges[].sources",
                   "edges[].sources[].field", "edges[].sources[].file", "edges[].sources[].value", "edges[].sources[].workflow",
                   "nodes[].team_reads", "nodes[].team_reads.made_by", "nodes[].team_reads.read_by", "nodes[].team_reads.sources", "nodes[].team_reads.sources[].field", "nodes[].team_reads.sources[].file", "nodes[].team_reads.sources[].value", "nodes[].team_reads.sources[].workflow"},
           "artifacts_tree": {"groups[].*[].read_by"},
           "artifacts_groups": {"groups[].*[].made_in", "groups[].*[].read_by", "site"}}      # D841: the page's sections group went
# D730 (P227): the render checks an audit counted, the type's own pick (an audit saved before has none and counts all)
_RENDER_COUNTS = {"audits[].mechanical.counts"}
# D784 (P272): a template decision whose need had fewer facts than coverage_min_facts says so (none on a need with enough facts)
_TOO_FEW_FACTS = {"decisions[].too_few_facts", "decisions[].too_few_facts.facts", "decisions[].too_few_facts.least"}
# D805 (P288): whether the template library was on for the run; a decision that reused instead of a version that added nothing (rule f), or this run's
# own version (rule g), and what a new version added; a part's workflow says its library decision and its D628 workflow template inline
_D805_RUN = {"library_on", "decisions[].unchanged_extend", "decisions[].run_versions", "decisions[].run_versions.made", "decisions[].run_versions.made[]",
             "decisions[].run_versions.most", "decisions[].added", "decisions[].added.fields", "decisions[].added.fields[]", "decisions[].added.rules",
             "decisions[].added.rules[]", "decisions[].updated_version", "decisions[].updated_version.fields", "decisions[].updated_version.fields[]",
             "decisions[].updated_version.rules", "decisions[].updated_version.rules[]", "decisions[].not_updated", "decisions[].not_updated.why",
             "decisions[].not_updated.runs", "decisions[].not_updated.runs[]"}
_D805_HOW = {f"how[].library.{k}" for k in ("template", "version", "kind", "action", "reason", "too_few_facts", "too_few_facts.facts", "too_few_facts.least")} \
    | {"how[].library", "how[].workflow_template"} \
    | {f"how[].workflow_template.{k}" for k in ("label", "workflow", "version", "files", "files[].path", "files[].format", "files[].fields", "files[].fields[]",
                                                 "files[].checks", "files[].checks[]")}
ADDITIVE = {"state": _CALL_LOG | _LIVE_STATE | _DONE_BUILT | _HOW | _CODE_FLAGS | _SETTLED | _REQUESTER_LINE | _RENDER_COUNTS,
            "state_since": _CALL_LOG | _LIVE_STATE | _DONE_BUILT | _HOW | _CODE_FLAGS | _SETTLED | _REQUESTER_LINE | _RENDER_COUNTS,
            "call": {"provider", "usd"},
            "artifacts": _WORKFLOW_ROW, "catalog": _LIBRARY_ARTIFACTS | _ARTIFACT_EXTRA, "library_item": _SHELF_VIEW,
            "record_art": {"method[].settled"}, "map": {"groups"},      # D896: engine/map_links.py
            "run_templates": _TOO_FEW_FACTS | _D805_RUN,
            "record_part": {"how", "history[].settled"} | {f"how[].{k}" for k in ("workflow", "model", "effort", "template", "skills", "reason")} | _D805_HOW
            | {"questions"} | {f"questions[].{k}" for k in ("id", "asked_by", "to", "question", "answer", "answered_by", "status")}}      # D890


def key_paths(value, maps=MAPS, opaque=OPAQUE):
    """The sorted key paths of a JSON value: `a.b`, `a[]`, `a[].c`. The keys of a map (a last name in `maps`, or a whole path
    such as `groups.*`) become `*`; the inside of a key named in `opaque` is not followed."""
    out = set()

    def walk(v, path):
        if isinstance(v, dict):
            for k, x in v.items():
                name = "*" if (path.split(".")[-1].rstrip("[]") in maps or path in maps) else str(k)
                p = f"{path}.{name}" if path else name
                out.add(p)
                if name not in opaque:
                    walk(x, p)
        elif isinstance(v, list):
            for x in v:
                walk(x, path + "[]")
    walk(value, "")
    return sorted(out)


def shape(status, ctype, body):
    """What is kept of one response."""
    ctype = (ctype or "").split(";")[0].strip()
    out = {"status": status, "ctype": ctype}
    if ctype == "application/json":
        out["keys"] = key_paths(json.loads(body))
    return out


def fake_check(j2_check, html):
    """J2's `--fast` stub: the render check without a browser (static checks, no overflow, no script errors)."""
    st = j2_check.static_checks(html)
    return {"available": True, **st, "phone": {"width": 360, "overflow_px": 0}, "desktop": {"width": 1280, "overflow_px": 0},
            "js_errors": [], "design": {}, "form_results": [{"index": i + 1, "has_submit": True, "submitted": True, "invalid": [],
                                                           "errors_during": [], "ok": True} for i in range(st["forms"])]}


def fake_chrome(j2_check):
    j2_check.find_chrome = lambda: None
    j2_check.tap_targets = lambda html, selector, min_px=44: {"available": True, "roots": 1, "checked": 0, "small_count": 0,
                                                              "small": []}
    j2_check.check = lambda html: fake_check(j2_check, html)


# The GET routes: (name, path with {run} where the query starts). `{run}` is "" live and idle, "run=<id>" saved. The routes that
# take an id or a name are filled from the run itself by `ask_routes`.
ROUTES = ("state", "state_since", "runs", "runlist", "changes", "call", "call_missing", "preview", "docs", "map", "plan", "plan_map",
          "library", "library_item", "library_missing", "catalog", "run_templates", "artifacts", "agent", "activity", "code",
          "code_missing", "artifacts_tree", "artifacts_groups", "artifact", "artifact_missing", "story", "board", "audits", "refs",
          "shot_missing", "file_missing", "record_part", "record_art", "record_missing", "doc", "view", "view_missing", "site_latest",
          "site_v1", "site_v99", "unknown")
POSTS = ("output_prd", "say_empty", "say", "ask", "ask_refused", "settings", "settings_read", "output_late", "playbooks_clear",
         "lessons_clear", "reset")


def slug(text):
    """j2_template_lib.slug."""
    return re.sub(r"[^a-z0-9]+", "-", str(text or "").lower()).strip("-") or "template"


def paths_for(state, tree, lib, artifacts, run_q, decisions=()):
    """name -> path for every GET route, from a run's state, its artifacts tree, the library view, its artifact list and its
    template decisions (the template of the library_item route is one the run used, so that the run's own copy is shown)."""
    q = lambda extra="": ("?" + "&".join(x for x in (run_q, extra) if x)) if (run_q or extra) else ""       # noqa: E731
    atoms = [a for w in state.get("workflows") or [] for a in w.get("atoms") or []]
    atom = next((a["id"] for a in atoms if (a.get("agent_output") or {}).get("anchor")), atoms[0]["id"] if atoms else "x")
    mine = next(((d["artifact"], slug(d["section"]), slug(d["template"]), d["version"]) for d in decisions
                 if d.get("kind") != "generic"), None)
    tpl = mine or next(((t["artifact"], t["section_slug"], t["slug"], t["versions"][-1]["version"])
                for sections in (lib.get("groups") or {}).values() for slot in sections.values()
                for t in slot.get("templates") or [] if t.get("versions")), None)
    art = next((r["file"] for r in artifacts.get("deliverables", []) if r.get("file")), "site/v1.html")
    parts = (state.get("studio") or {}).get("parts") or []                  # the Simple view's parts: one record each (/api/record?sec=)
    sec = parts[0]["sec"] if parts else "W-1"
    deliverable = next((r["name"] for r in artifacts.get("deliverables", []) if r.get("name")), "site")
    code = next(((r["deck"], r.get("section")) for r in _walk_code(tree)), ("x", None))
    return {
        "state": "/api/state" + q(), "state_since": "/api/state" + q("since=3"), "runs": "/api/runs" + q(),
        "runlist": "/api/runlist" + q(), "changes": "/api/changes" + q(),
        "call": "/api/call" + q("id=1"), "call_missing": "/api/call" + q("id=99999"),
        "preview": "/api/preview" + q(f"atom={atom}"), "docs": "/api/docs" + q(), "map": "/api/map" + q(), "plan": "/api/plan" + q(),
        "plan_map": "/api/plan-map" + q(), "library": "/api/library" + q(),
        "library_item": ("/api/library/%s/%s/%s/v%s" % tpl if tpl else "/api/library/website/x/x/v1") + q(),
        "library_missing": "/api/library/website/none/none/v1" + q(), "catalog": "/api/catalog" + q(),
        "run_templates": "/api/run-templates" + q(), "artifacts": "/api/artifacts" + q(), "agent": "/api/agent" + q("who=identity"),
        "activity": "/api/activity" + q("who=adaptation"),
        "code": "/api/code" + q(f"deck={code[0]}" + (f"&section={code[1]}" if code[1] else "")),
        "code_missing": "/api/code" + q("deck=none"), "artifacts_tree": "/api/artifacts/tree" + q(),
        "artifacts_groups": "/api/artifacts/groups" + q(),
        "artifact": "/api/artifact" + q(f"name={art}"), "artifact_missing": "/api/artifact" + q("name=nothing.txt"),
        "story": "/api/story" + q(), "board": "/api/board" + q(), "audits": "/api/audits" + q(), "refs": "/api/refs" + q(),
        "shot_missing": "/shot/99" + q(), "file_missing": "/file/goal.json" + q(),
        "record_part": "/api/record" + q(f"sec={sec}"), "record_art": "/api/record" + q(f"art={deliverable}"),
        "record_missing": "/api/record" + q("sec=nothing"), "doc": "/doc/prd" + q(), "view": "/view" + q(f"name={art}"),
        "view_missing": "/view" + q("name=nothing.txt"), "site_latest": "/site/latest" + q(),
        "site_v1": "/site/v1" + q(), "site_v99": "/site/v99" + q(), "unknown": "/api/nothing" + q(),
    }


def _walk_code(tree):
    """Rows of an artifacts-tree/1 that have a `code` reference ({deck, section}), if the tree has any."""
    stack = [tree]
    while stack:
        n = stack.pop()
        if isinstance(n, dict):
            c = n.get("code")
            if isinstance(c, dict) and c.get("deck"):
                yield c
            stack.extend(n.values())
        elif isinstance(n, list):
            stack.extend(n)


# ---------------------------------------------------------------------------------------------------------------- the child
def child(source, work):
    """Runs inside the subprocess: J2 at `source`, everything it writes under `work`."""
    sys.dont_write_bytecode = True
    os.chdir(work)
    lib = Path(work) / "library"
    if (Path(source) / "library").is_dir():
        shutil.copytree(Path(source) / "library", lib)
    env = {**SCENARIO_ENV, "J2_RUNS_DIR": f"{work}/runs", "J2_MEMORY_FILE": f"{work}/memory/lessons.jsonl",
           "J2_PLAYBOOK_FILE": f"{work}/memory/playbooks.jsonl", "J2_LIBRARY_DIR": str(lib)}
    os.environ.update({**env, **PINNED_ENV})
    sys.path.insert(0, source)
    import j2
    import j2_check
    import j2_server
    fake_chrome(j2_check)

    def say(run, text):
        assert run.user_says(text)
        end = time.time() + 120
        while run.status != "waiting":
            assert time.time() < end, "the run did not stop"
            time.sleep(0.01)

    run = j2.J2Run()
    say(run, BREW_LAB)
    assert (run.outcome or "").startswith("Done"), run.outcome
    srv = j2_server.http.server.ThreadingHTTPServer(("127.0.0.1", 0), j2_server.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"

    def ask(method, path, body=None):
        req = urllib.request.Request(base + path, None if body is None else json.dumps(body).encode(),
                                     {"Content-Type": "application/json"}, method=method)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.headers.get("Content-Type"), r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Content-Type"), e.read()

    def get_json(path):
        return json.loads(ask("GET", path)[2])

    out = {"schema": SCHEMA, "j2_commit": os.environ.get("J2_COMMIT", ""), "scenario_env": SCENARIO_ENV, "maps": sorted(MAPS), "opaque": sorted(OPAQUE),
           "get": {}, "post": {}}
    try:
        j2_server.RUN = run
        name = os.path.basename(run.dir)
        state = get_json("/api/state")
        tree, lib_view, arts = get_json("/api/artifacts/tree"), get_json("/api/library"), get_json("/api/artifacts")
        decisions = get_json("/api/run-templates")["decisions"]
        for mode, run_q in (("live", ""), ("saved", f"run={name}")):
            paths = paths_for(state, tree, lib_view, arts, run_q, decisions)
            out["get"][mode] = {n: shape(*ask("GET", p)) for n, p in paths.items()}
        j2_server.RUN = j2.J2Run()          # idle: a fresh run before any message
        out["get"]["idle"] = {n: shape(*ask("GET", p)) for n, p in paths_for(state, tree, lib_view, arts, "", decisions).items()}
        j2_server.RUN = j2.J2Run()          # the POSTs, in an order a page would use
        post = lambda path, body: shape(*ask("POST", path, body))       # noqa: E731
        out["post"]["output_prd"] = post("/api/output", {"type": "prd"})
        out["post"]["say_empty"] = post("/api/say", {"text": "  "})
        j2_server.RUN.set_output("website")
        out["post"]["say"] = post("/api/say", {"text": BREW_LAB})
        end = time.time() + 120
        while j2_server.RUN.status != "waiting" and time.time() < end:
            time.sleep(0.01)
        out["post"]["ask"] = post("/api/ask", {"who": "adaptation", "q": "Why did you plan the work this way?"})      # mock: from the records
        out["post"]["ask_refused"] = post("/api/ask", {"who": "nobody", "q": "Is anyone there?"})
        out["post"]["settings"] = post("/api/settings", {"decide_for_me": True})                 # the Simple view's Decide for me switch
        out["post"]["settings_read"] = post("/api/settings", {})
        out["post"]["output_late"] = post("/api/output", {"type": "website"})
        out["post"]["playbooks_clear"] = post("/api/playbooks/clear", {})
        out["post"]["lessons_clear"] = post("/api/lessons/clear", {})
        out["post"]["reset"] = post("/api/reset", {})
    finally:
        srv.shutdown()
    print(json.dumps(out, indent=1, sort_keys=True))


# ---------------------------------------------------------------------------------------------------------------- the parent
def extraction_of(source):
    """The folder to run J2 from: the extraction of `prototypes/j2` that `--source` names (it must hold J2's own server)."""
    folder = Path(source).resolve()
    if not (folder / "j2_server.py").is_file():
        raise SystemExit(f"{folder} is not an extraction of prototypes/j2 (no j2_server.py in it): make one with "
                         "`git archive <commit> prototypes/j2 | tar -x --strip-components=2 -C <new, empty folder>`")
    return folder


def record(source, commit=BASELINE):
    folder = extraction_of(source)
    work = Path(tempfile.mkdtemp(prefix="j2-shapes-work-"))
    try:
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "J2_COMMIT": commit}
        for name in list(env):
            if name.startswith(("J2_", "STUDIO_")) and name != "J2_COMMIT":
                del env[name]
        res = subprocess.run([sys.executable, str(Path(__file__).resolve()), "--child", str(folder), str(work)],
                             capture_output=True, text=True, env=env, timeout=600)
        if res.returncode:
            raise SystemExit(f"the J2 child failed:\n{res.stderr[-3000:]}")
        return json.loads(res.stdout)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--source", default=os.environ.get("SUTRA_J2_CHECKOUT"),
                    help="an extraction of prototypes/j2 (git archive into a new folder); the variable SUTRA_J2_CHECKOUT names it too")
    ap.add_argument("--commit", default=BASELINE, help="the sutra commit the extraction was made from (recorded as j2_commit)")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--check", action="store_true", help="record again and exit 1 when the file differs")
    ap.add_argument("--child", nargs=2, metavar=("SOURCE", "WORK"), help=argparse.SUPPRESS)
    a = ap.parse_args(argv)
    if a.child:
        return child(*a.child)
    if not a.source:
        ap.error("--source (or SUTRA_J2_CHECKOUT) is required: an extraction of prototypes/j2")
    out = Path(a.out)
    data = record(a.source, a.commit)
    text = json.dumps(data, indent=1, sort_keys=True) + "\n"
    if a.check:
        same = out.is_file() and out.read_text(encoding="utf-8") == text
        print("api shapes: " + ("up to date" if same else "DIFFERENT from " + str(out)))
        return 0 if same else 1
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding="utf-8")
    print(f"wrote {out} ({len(data['get']['live'])} routes x 3 modes, {len(data['post'])} POSTs)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
