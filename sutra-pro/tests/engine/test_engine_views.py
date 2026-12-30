"""The 41 handlers of J2's server as functions (`views.py`) and the stdlib adapter over them (`j2_server.py`), work package E2,
engine design 4.6, 7.1 and 9 [S3-web-07]; J2 sync 4 added `plan_map`, `activity`, `catalog`, `artifacts_groups`, `ask`, `record`, `doc`,
`view` and `settings`, and `runlist` and `changes` are J2's own routes now. J2 runs in mock mode with its Chrome checks faked (as J2's own `--fast` flow does):
a whole Brew Lab run takes about a tenth of a second, so two real runs (a website and project work, the one document form left) are the fixtures.
D840: the Brew Lab run builds on the one path now (the offline team names "product" and writes its folder product/); what only a run saved as a
website has (page versions in site/, a page's sections) is read from a saved website run made by hand (saved_website below).

The golden file `golden/api_shapes.json` was recorded from J2 itself (`scripts/record_api_shapes.py`): per route the status,
the content type and the key paths of a JSON body, in three situations (live, saved, idle). The stdlib adapter is asked the same
questions and must give the same shapes, except for the keys the engine adds on purpose (the allow-list in the recorder)."""
import contextlib
import copy
import dataclasses
import html
import importlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace

import pytest

from sutra_app.engine import capabilities

REPO = Path(__file__).resolve().parents[2]
ENGINE = "sutra_app.engine"
J2_MODULES = ("j2", "j2_agent", "j2_agent_models", "j2_agent_views", "j2_artifact_models", "j2_artifacts", "j2_board", "j2_change",
              "j2_check", "j2_map", "j2_realization", "j2_rules", "j2_schema", "j2_send", "j2_story", "j2_studio", "j2_template_lib",
              "rehydrate", "views", "j2_server")
GOLD = json.loads((REPO / "tests" / "engine" / "golden" / "api_shapes.json").read_text(encoding="utf-8"))
SITE_ID, DOC_ID = "j2-20261104-100004-7f3a", "j2-20261104-100005-7f3a"
DOC_BRIEF = ("Check the details of the app in the repo and update the J2 prototype so that its settings page matches the app: look at the "
             "settings code, list what differs, change the prototype page to match, and say what you verified and what is left to do.")
NAMES = {"index", "vendor", "state", "runs", "call", "preview", "docs", "map", "plan", "library", "library_item", "run_template", "run_templates",
         "artifacts", "agent", "code", "artifacts_tree", "artifact", "story", "board", "audits", "refs", "file", "site",
         "say", "playbooks_clear", "lessons_clear", "output", "reset", "runlist", "changes", "plan_map", "activity", "catalog",
         "artifacts_groups", "ask", "record", "doc", "view", "settings", "timing"}


def load_recorder():
    spec = importlib.util.spec_from_file_location("record_api_shapes", REPO / "scripts" / "record_api_shapes.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


rec = load_recorder()


# ---- a fresh import of the vendored J2 and of the views (they read flags and paths when imported) ----------------------
@contextlib.contextmanager
def fresh_engine(base: Path):
    from sutra_app.engine import llm
    package = importlib.import_module(ENGINE)
    saved = {name: (sys.modules.pop(f"{ENGINE}.{name}", None), package.__dict__.pop(name, None)) for name in J2_MODULES}
    with pytest.MonkeyPatch.context() as mp:
        for name in list(os.environ):
            if name.startswith(("J2_", "STUDIO_")):
                mp.delenv(name)
        for key, value in {**rec.SCENARIO_ENV, "J2_RUNS_DIR": base / "runs", "J2_MEMORY_FILE": base / "memory" / "lessons.jsonl",
                           "J2_PLAYBOOK_FILE": base / "memory" / "playbooks.jsonl", "J2_LIBRARY_DIR": base / "library",
                           "J2_BUDGET": 200}.items():      # D457: an eleven-section PRD costs 148 on the rate card
            mp.setenv(key, str(value))
        for name in ("_PORT", "_DEFAULT_PORT", "_BASE_TAG", "_BOUND_ATOM", "MOCK", "PROVIDER", "MODEL"):
            mp.setattr(llm, name, getattr(llm, name))          # put back when the module is done
        llm.configure(mock=True)
        try:
            mods = SimpleNamespace(**{name: importlib.import_module(f"{ENGINE}.{name}") for name in ("j2", "views", "j2_server")})
            rec.fake_chrome(mods.j2.j2_check)
            yield mods
        finally:
            for name, (old, attr) in saved.items():
                sys.modules.pop(f"{ENGINE}.{name}", None)
                package.__dict__.pop(name, None)
                if old is not None:
                    sys.modules[f"{ENGINE}.{name}"] = old
                if attr is not None:
                    package.__dict__[name] = attr


def finish(run, text, timeout=60.0):
    assert run.user_says(text) is True
    deadline = time.time() + timeout
    while run.status != "waiting":
        assert time.time() < deadline, "the run did not stop"
        time.sleep(0.003)


class Server:
    """The stdlib adapter on a free port."""

    def __init__(self, mod):
        self.srv = mod.http.server.ThreadingHTTPServer(("127.0.0.1", 0), mod.Handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.srv.server_address[1]}"

    def ask(self, method, path, body=None, raw=None):
        data = raw if raw is not None else (None if body is None else json.dumps(body).encode())
        req = urllib.request.Request(self.base + path, data, {"Content-Type": "application/json"}, method=method)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.headers.get("Content-Type"), r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Content-Type"), e.read()

    def json(self, path):
        return json.loads(self.ask("GET", path)[2])


@pytest.fixture(scope="module")
def w(tmp_path_factory):
    base = tmp_path_factory.mktemp("views")
    shutil.copytree(REPO / "tests" / "engine" / "fixtures" / "library_d841", base / "library")
    with fresh_engine(base) as mods:
        site = mods.j2.J2Run(run_dir=base / "runs" / SITE_ID)
        finish(site, rec.BREW_LAB)
        assert site.outcome.startswith("Done"), site.outcome
        capabilities.register(mods.j2)      # D591: the one document-form run left is project work, a type the host registers
        doc = mods.j2.J2Run(run_dir=base / "runs" / DOC_ID)
        doc.set_output("project")
        finish(doc, DOC_BRIEF)
        assert doc.outcome.startswith("Done"), doc.outcome
        assert mods.j2.export_docx(doc.sites[-1], os.path.join(doc.dir, "project.docx")) is None      # the export an older document run wrote beside its markdown
        server = Server(mods.j2_server)
        yield SimpleNamespace(j2=mods.j2, views=mods.views, j2_server=mods.j2_server, base=base, runs_dir=base / "runs", site=site,
                              doc=doc, server=server, memory=mods.views.MemoryPaths(str(base / "memory" / "lessons.jsonl"),
                                                                                    str(base / "memory" / "playbooks.jsonl")))
        server.srv.shutdown()


# ---- helpers -----------------------------------------------------------------------------------------------------------
class FakeCommands:
    """The POSTs that act, recorded."""

    def __init__(self, say=True, accept=True, reset=True, output="website", ask_error=None, switch=False):
        self.results = {"say": say, "accept": accept, "reset": reset}
        self.output, self.calls, self.ask_error, self.switch = output, [], ask_error, switch

    def say(self, text, **extra):
        self.calls.append(("say", text, extra) if extra else ("say", text))
        return self.results["say"]

    def ask(self, who, question, run_id):
        self.calls.append(("ask", who, question, run_id))
        if self.ask_error is not None:
            raise self.ask_error
        return {"who": who, "answer": f"about {question}", "from": "records", "run": run_id}

    def settings(self, decide_for_me):
        self.calls.append(("settings", decide_for_me))
        if decide_for_me is not None:
            self.switch = decide_for_me
        return self.switch

    def set_output(self, out):
        self.calls.append(("set_output", out))
        return self.results["accept"], self.output

    def reset(self):
        self.calls.append(("reset",))
        return self.results["reset"]


def live_ctx(w, run, **kw):
    snap, live = w.views.live_state(run)
    name = os.path.basename(run.dir)
    return w.views.RunCtx("live", name, run.dir, str(w.runs_dir), name, w.memory, snap=snap, extras=live, **kw)


def saved_ctx(w, run_id, folder="runs"):
    d = w.base / folder / run_id
    return w.views.RunCtx("saved", run_id, str(d) if d.is_dir() else None, str(w.base / folder), SITE_ID, w.memory)


def idle_ctx(w, **kw):
    snap = w.views.idle_snapshot(w.views.EngineSettings(), w.memory, "j2-idle")
    return w.views.RunCtx("idle", None, None, str(w.runs_dir), None, w.memory, snap=snap, **kw)


def call(w, view, ctx, **q):
    return w.views.VIEWS[view](ctx, q)


def jbody(reply):
    assert reply.ctype == "application/json", reply
    return json.loads(reply.body)


def text_of(reply):
    return reply.body.decode("utf-8") if isinstance(reply.body, bytes) else reply.body


def deliverable_files(w, run_id=SITE_ID):
    """D840: the files of the run's deliverable as its artifact list names them (the folder <name>/ the one path's builder wrote)."""
    return [r["file"] for r in w.j2.j2_artifacts.listing(str(w.runs_dir / run_id))["deliverables"] if r.get("file")]


def saved_website(tmp_path, versions=2):
    """D840: a run saved as a website before D840, made by hand: its chat header names the website, it has page versions in site/ and its one
    workflow's atom built the section with the anchor `menu`. No run builds a page now; D841: such a run opens as its files and report only."""
    d = tmp_path / "runs" / "j2-20261101-100000-wwww"
    (d / "site").mkdir(parents=True)
    (d / "chat.jsonl").write_text(json.dumps({"meta": True, "output": "website"}) + "\n"
                                  + json.dumps({"id": 1, "who": "user", "text": rec.BREW_LAB}) + "\n", encoding="utf-8")
    pages = [f"<!doctype html><html><body><section id='menu'><h2>Menu v{n}</h2></section></body></html>" for n in range(1, versions + 1)]
    for n, page in enumerate(pages, 1):
        (d / "site" / f"v{n}.html").write_text(page, encoding="utf-8")
    (d / "site" / "index.html").write_text(pages[-1], encoding="utf-8")
    atom = {"id": "W-1.a1", "agent_output": {"atom": "W-1.a1", "anchor": "menu", "files": ["site/index.html"]}}
    (d / "workflows.json").write_text(json.dumps([{"id": "W-1", "name": "Menu", "status": "done", "atoms": [atom]}]), encoding="utf-8")
    return d, pages, atom


# ---- the golden file ---------------------------------------------------------------------------------------------------
def test_the_golden_was_recorded_from_j2_at_the_pinned_commit():
    assert GOLD["schema"] == rec.SCHEMA and GOLD["j2_commit"] == rec.BASELINE
    assert set(GOLD["get"]) == {"live", "saved", "idle"} and len(GOLD["get"]["live"]) == len(rec.ROUTES) == 42
    assert set(GOLD["post"]) == set(rec.POSTS) and len(rec.POSTS) == 11
    assert "patched" not in GOLD, "runlist and changes are J2's own routes: recorded from J2's server like the rest (D150)"
    assert {"runlist", "changes", "plan_map", "activity", "catalog", "artifacts_groups", "record_part", "record_art", "doc", "view"} <= set(GOLD["get"]["live"])
    assert {"ask", "ask_refused", "settings", "settings_read"} <= set(GOLD["post"])


def test_the_golden_pins_the_studio_keys_of_the_state_and_the_new_routes_answer_with_the_shapes_j2_gave():
    state = set(GOLD["get"]["live"]["state"]["keys"])
    assert {"decide_for_me", "auto_answers", "studio", "studio.parts", "studio.stream"} <= state
    assert GOLD["get"]["live"]["record_part"]["status"] == 200 and GOLD["get"]["idle"]["record_part"]["status"] == 404
    assert GOLD["get"]["live"]["doc"]["ctype"] == "text/html" and GOLD["get"]["live"]["activity"]["status"] == 200
    assert GOLD["post"]["ask_refused"]["status"] == 400 and GOLD["post"]["settings"]["keys"] == ["decide_for_me", "ok"]


def test_the_golden_has_the_template_copy_keys_of_the_j2_sync():
    keys = GOLD["get"]["live"]
    assert {"decisions[].source", "decisions[].saved"} <= set(keys["run_templates"]["keys"])
    assert {"source", "saved"} <= set(keys["library_item"]["keys"])
    assert GOLD["get"]["idle"]["run_templates"]["keys"] == ["decisions"]


def test_key_paths_collapse_maps_and_skip_opaque_values():
    value = {"a": {"x1": {"k": 1}, "x2": {"k": 2}}, "list": [{"p": 1}, {"q": 2}], "reply": {"free": 1}, "n": []}
    assert rec.key_paths(value, maps={"a"}, opaque={"reply"}) == ["a", "a.*", "a.*.k", "list", "list[].p", "list[].q", "n", "reply"]
    assert rec.key_paths([{"id": 1}]) == ["[].id"]


# D840: the golden was recorded from J2's website run. Inside these answers the keys are the data of what that run built (its page's atoms and
# sections, its browser checks, the templates it filled, the teams and files of its map), which the one path's folder run has not: only their
# top-level keys are compared. Every other route is compared to the last key, as before.
BUILT_DATA = frozenset({"state", "state_since", "map", "library_item", "catalog", "run_templates", "activity", "artifacts_tree", "artifacts_groups",
                        "story", "record_art"})
# D840: a status and type that are the built thing's own: a deck (a section's code) only a run with sections has, and a file's type is its own
BUILT_STATUS = frozenset({"code", "artifact"})
# D840: the one path's run filled no template, so the template asked for is the library's, which has no `saved` (as the golden's idle answer)
NO_TEMPLATE_FILLED = {"library_item": {"saved"}}


def top_keys(keys):
    return {k for k in keys if not re.search(r"[.\[]", k)}


def shape_problems(w, mode, run, run_q):
    """Ask the adapter every question the recorder asked J2 and list what differs from the golden."""
    srv = w.server
    probe = w.j2_server.RUN
    w.j2_server.RUN = w.site
    try:
        state, tree, lib, arts = (srv.json(p) for p in ("/api/state", "/api/artifacts/tree", "/api/library", "/api/artifacts"))
        decisions = srv.json("/api/run-templates")["decisions"]
    finally:
        w.j2_server.RUN = probe
    paths = rec.paths_for(state, tree, lib, arts, run_q, decisions)
    w.j2_server.RUN = run
    problems = []
    try:
        for name, path in paths.items():
            got, gold = rec.shape(*srv.ask("GET", path)), GOLD["get"][mode][name]
            if (got["status"], got["ctype"]) != (gold["status"], gold["ctype"]) and name not in BUILT_STATUS:
                problems.append(f"{name}: {got['status']} {got['ctype']} instead of {gold['status']} {gold['ctype']}")
            gold_keys, got_keys = set(gold.get("keys", ())), set(got.get("keys", ()))
            if name in BUILT_DATA:
                gold_keys, got_keys = top_keys(gold_keys), top_keys(got_keys)
            missing = gold_keys - got_keys - rec.REMOVED.get(name, set()) - NO_TEMPLATE_FILLED.get(name, set())      # D627: what only the style guide gave
            extra = got_keys - gold_keys - rec.ADDITIVE.get(name, set())
            if missing or extra:
                problems.append(f"{name}: missing {sorted(missing)[:6]} extra {sorted(extra)[:6]}")
    finally:
        w.j2_server.RUN = probe
    return problems


def test_the_shelf_view_a_run_answer_gains_is_exactly_the_one_j2_gives_without_a_run():
    """D475: what `library_item` adds for a live or a saved run is J2's own view, path for path: the golden's idle answer has it, its live and saved answers do not."""
    idle, live, saved = (GOLD["get"][mode]["library_item"]["keys"] for mode in ("idle", "live", "saved"))
    assert rec.ADDITIVE["library_item"] == {k for k in idle if k == "shelf" or k.startswith("shelf.")}
    assert not any(k.startswith("shelf") for k in live + saved)


def test_every_get_route_of_a_live_run_has_the_shape_j2_gave(w):
    assert shape_problems(w, "live", w.site, "") == []


def test_every_get_route_of_a_saved_run_has_the_shape_j2_gave(w):
    assert shape_problems(w, "saved", w.site, f"run={SITE_ID}") == []


def test_every_get_route_of_an_idle_run_has_the_shape_j2_gave(w):
    assert shape_problems(w, "idle", w.j2.J2Run(), "") == []


def test_every_post_route_has_the_shape_j2_gave(w, monkeypatch, tmp_path):
    monkeypatch.setattr(w.j2, "RUNS_DIR", str(tmp_path / "runs"))        # the run it starts is not one of the module's
    monkeypatch.setattr(w.j2_server, "RUN", w.j2.J2Run())
    monkeypatch.setattr(w.j2, "MEMORY_FILE", str(w.base / "none-l.jsonl"))
    monkeypatch.setattr(w.j2, "PLAYBOOK_FILE", str(w.base / "none-p.jsonl"))
    post = lambda path, body: rec.shape(*w.server.ask("POST", path, body))        # noqa: E731
    got = {"output_prd": post("/api/output", {"type": "prd"}), "say_empty": post("/api/say", {"text": "  "})}
    w.j2_server.RUN.set_output("website")
    got["say"] = post("/api/say", {"text": rec.BREW_LAB})
    deadline = time.time() + 60
    while w.j2_server.RUN.status != "waiting" and time.time() < deadline:
        time.sleep(0.01)
    got.update(ask=post("/api/ask", {"who": "adaptation", "q": "Why did you plan the work this way?"}),
               ask_refused=post("/api/ask", {"who": "nobody", "q": "Is anyone there?"}),
               settings=post("/api/settings", {"decide_for_me": True}), settings_read=post("/api/settings", {}))
    got.update(output_late=post("/api/output", {"type": "website"}), playbooks_clear=post("/api/playbooks/clear", {}),
               lessons_clear=post("/api/lessons/clear", {}), reset=post("/api/reset", {}))
    assert got == GOLD["post"]


@pytest.mark.skipif(not os.environ.get("SUTRA_J2_CHECKOUT"), reason="set SUTRA_J2_CHECKOUT to an extraction of prototypes/j2 to re-record")
def test_the_recorder_reproduces_the_golden_from_an_extraction_of_prototypes_j2():
    assert rec.main(["--source", os.environ["SUTRA_J2_CHECKOUT"], "--check"]) == 0


# ---- the registry ------------------------------------------------------------------------------------------------------
def test_the_views_are_the_42_handlers_of_the_design(w):
    v = w.views
    assert set(v.VIEWS) == NAMES and all(callable(f) for f in v.VIEWS.values())
    assert v.VIEWS["site"] is v.site and callable(v.site_saved) and callable(v.site_live)
    assert v.HANDLER_COUNT == 42 == len(v.VIEWS) - 1 + 2          # "site" has two rows (saved and live), one entry; D841: `shot` went
    assert not hasattr(v, "PATCH_VIEWS"), "runlist and changes are J2's own routes: no view is a patch's"
    assert v.LIVE_VIEWS <= set(v.VIEWS) and {"artifacts_groups", "record"} <= v.LIVE_VIEWS


# ---- publishing: live_state, read_published, idle_snapshot ------------------------------------------------------------
def test_live_state_builds_the_snapshot_and_the_live_dict_of_a_run(w):
    snap, live = w.views.live_state(w.site)
    assert snap == {**w.site.snapshot(0), "saved": None} and len(snap) == 56 and len(w.site.snapshot(0)) == 55      # D841: no page, docset(_files), style; no fixes, force_question, has_templates (review F6)
    assert set(live) == {"schema", "pid", "at", "output", "doc", "out_label", "stages", "stage_i", "board", "sites"}      # D591: no documents of a chain
    assert live["schema"] == "engine-live/1" and live["pid"] == os.getpid() and live["sites"] == len(w.site.sites) > 0
    assert (live["output"], live["doc"], live["out_label"]) == ("product", False, "Product")      # D840: the deliverable the offline team names
    json.dumps(snap), json.dumps(live)
    doc = w.views.live_state(w.doc)[1]
    assert (doc["output"], doc["doc"], doc["out_label"], doc["stages"]) == ("project", True, "Project work", [])


def test_read_published_reads_both_files_and_the_pid(w, tmp_path):
    assert w.views.read_published(tmp_path) is None
    (tmp_path / "snapshot.json").write_text("{torn", encoding="utf-8")
    assert w.views.read_published(tmp_path) is None, "a torn snapshot reads as none"
    (tmp_path / "snapshot.json").write_text('{"status": "running"}', encoding="utf-8")
    pub = w.views.read_published(tmp_path)
    assert (pub.snap, pub.live, pub.alive) == ({"status": "running"}, {}, True), "no live.json: nothing says it is gone"
    (tmp_path / "live.json").write_text(json.dumps({"pid": os.getpid(), "sites": 2}), encoding="utf-8")
    pub = w.views.read_published(tmp_path)
    assert pub.live == {"pid": os.getpid(), "sites": 2} and pub.alive is True
    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait()
    (tmp_path / "live.json").write_text(json.dumps({"pid": child.pid}), encoding="utf-8")
    assert w.views.read_published(tmp_path).alive is False
    (tmp_path / "snapshot.json").write_text("[1]", encoding="utf-8")
    assert w.views.read_published(tmp_path) is None, "a snapshot that is not an object is none"


def test_a_run_that_publishes_without_a_pause_is_never_read_as_no_run(w, tmp_path):
    """On Windows a file cannot be opened in the moment it is replaced; taken for a missing one it emptied the Map in the middle of the work."""
    from sutra_app.engine.host.publisher import _text_file_write
    text, path, end = json.dumps({"workflows": ["x" * 400] * 40}), str(tmp_path / "snapshot.json"), threading.Event()
    _text_file_write(path, text)

    def publish():
        while not end.is_set():
            _text_file_write(path, text)

    writer = threading.Thread(target=publish)
    writer.start()
    try:
        assert all(w.views.read_published(tmp_path) for _ in range(200))
    finally:
        end.set()
        writer.join()


def test_a_snapshot_that_cannot_be_opened_is_a_fault_and_not_a_team_without_a_run(w, tmp_path, monkeypatch):
    (tmp_path / "snapshot.json").write_text("{}", encoding="utf-8")

    def refuse(path):
        raise PermissionError(13, "refused")

    monkeypatch.setattr(w.views.oslayer, "read_text", refuse)
    with pytest.raises(PermissionError):
        w.views.read_published(tmp_path)


def test_idle_snapshot_has_the_keys_of_a_fresh_j2_snapshot(w):
    fresh = w.j2.J2Run().snapshot(0)
    idle = w.views.idle_snapshot(w.views.EngineSettings(), w.memory, "j2-idle")
    assert set(idle) == set(fresh) and len(idle) == 55      # D841 (review F6): no fixes, force_question, has_templates
    assert idle["chat"] == [] and idle["status"] == "idle" and idle["output"] is None, "no default type (D165)"


def test_idle_snapshot_overlays_the_departments_settings(w, tmp_path, monkeypatch):
    lessons, playbooks = tmp_path / "lessons.jsonl", tmp_path / "playbooks.jsonl"
    lessons.write_text('{"id": "L1"}\nnot json\n{"id": "L2"}\n', encoding="utf-8")
    playbooks.write_text('{"id": "P1"}\n', encoding="utf-8")
    memory = w.views.MemoryPaths(str(lessons), str(playbooks))
    monkeypatch.delenv("STUDIO_MOCK")
    monkeypatch.delenv("SUTRA_OFFLINE", raising=False)                # an offline machine (SUTRA_OFFLINE=1) means mock mode: the test asserts mock is off
    settings = w.views.EngineSettings(output="project", budget=50, memory=True)
    snap = w.views.idle_snapshot(settings, memory, "j2-idle")
    assert (snap["output"], snap["output_label"], snap["doc"], snap["budget"]) == ("project", "Project work", True, 50) and "fixes" not in snap      # D841 (review F6): the fixes switch went, and its key
    assert snap["memory"] is True and snap["lessons"] == [{"id": "L1"}, {"id": "L2"}] and snap["playbooks"] == [{"id": "P1"}]
    assert snap["rubric"][0][0] == "PJ-1" and snap["model"] is None and snap["mock"] is False
    assert not hasattr(w.j2, "RATES") and not hasattr(w.j2, "OUTPUT"), "D841: no rate card, so no module globals to put back"
    off = w.views.idle_snapshot(w.views.EngineSettings(memory=False), memory, "j2-idle")
    assert off["memory"] is False and off["lessons"] == [] and off["playbooks"] == []
    monkeypatch.setenv("SUTRA_MOCK", "1")
    assert w.views.idle_snapshot(settings, memory, "j2-idle")["mock"] is True
    assert not list(Path(tempfile_dir()).glob("sutra-idle-*/j2-idle")), "the throw-away run's folder is never made"


def tempfile_dir():
    import tempfile
    return tempfile.gettempdir()


# ---- state -------------------------------------------------------------------------------------------------------------
def test_live_state_returns_the_chat_from_since_and_the_additive_keys(w):
    ctx = live_ctx(w, w.site, dept_id="web")
    full = ctx.snap["chat"]
    r = call(w, "state", ctx, since="2")
    body = jbody(r)
    assert (r.code, r.ctype) == (200, "application/json") and r.cache == "no-store"
    assert body["chat"] == full[2:] and body["total"] == len(full) > 2 and body["saved"] is None
    assert body["host"] == {"pid": os.getpid(), "alive": True} and body["run_id"] == SITE_ID and body["dept_id"] == "web"
    assert jbody(call(w, "state", ctx))["chat"] == full
    assert jbody(call(w, "state", ctx, since="junk"))["chat"] == full, "a since that is no number reads as 0"
    assert jbody(call(w, "state", ctx, since="-4"))["chat"] == full, "and a negative one too"


def test_a_gone_process_with_a_running_snapshot_reads_as_waiting_with_an_error(w):
    ctx = live_ctx(w, w.site)
    ctx.snap = {**ctx.snap, "status": "running", "error": None}
    ctx.alive = False
    body = jbody(call(w, "state", ctx))
    assert body["status"] == "waiting" and body["error"] == "The department process stopped (exit unknown). Try again."
    assert body["host"]["alive"] is False
    ctx.alive = True
    body = jbody(call(w, "state", ctx))
    assert body["status"] == "running" and body["error"] is None
    ctx.alive, ctx.snap = False, {**ctx.snap, "status": "waiting"}
    assert jbody(call(w, "state", ctx))["error"] is None, "a run that is only waiting keeps its state"


def test_saved_state_is_read_from_the_folder_and_a_missing_run_is_404(w):
    body = jbody(call(w, "state", saved_ctx(w, SITE_ID), since="1"))
    assert body["saved"] == SITE_ID and body["status"] == "saved" and body["chat"] and "host" not in body
    assert body == json.loads(json.dumps(w.j2.saved_snapshot_dir(str(w.runs_dir / SITE_ID), SITE_ID, 1)))
    gone = call(w, "state", saved_ctx(w, "j2-20200101-000000"))
    assert gone.code == 404 and json.loads(gone.body) == {"error": "no such run"}


def test_the_idle_state_is_the_idle_snapshot_without_run_keys(w):
    ctx = idle_ctx(w)
    body = jbody(call(w, "state", ctx, since="5"))
    assert body == json.loads(json.dumps({**ctx.snap, "saved": None})) and "host" not in body and body["status"] == "idle"
    assert call(w, "state", w.views.RunCtx("live", None, None, "x", None, w.memory)).code == 404, "live without a snapshot"


# ---- a run the engine before J2 sync 4 made: its snapshot has no studio block (0.2.1 and older) ---------------------------
def without_studio(w, run, **kw):
    """The context of a live run whose snapshot was published as the engine before sync 4 published it: the same snapshot, minus its `studio`."""
    ctx = live_ctx(w, run, **kw)
    assert isinstance(ctx.snap["studio"], dict) and ctx.snap["studio"]["parts"], "the engine's own snapshot has the block"
    return dataclasses.replace(ctx, snap={k: v for k, v in ctx.snap.items() if k != "studio"})


def settled_parts(studio):
    """D614: the parts the studio counts as done: done, and not flagged by code (waits for its real run, last checks failed)."""
    flags = ("awaiting_real_run", "checks_failed")
    return sum(1 for p in studio["parts"] if p["st"] == "done" and not any(p.get(k) for k in flags))


def test_an_older_runs_state_gets_the_studio_block_built_as_the_engine_and_the_saved_path_build_it(w):
    for run, run_id in ((w.site, SITE_ID), (w.doc, DOC_ID)):
        made = jbody(call(w, "state", live_ctx(w, run, alive=False)))
        old = without_studio(w, run, alive=False)
        assert "studio" not in old.snap
        body = jbody(call(w, "state", old))
        assert body["studio"] == made["studio"] and body["studio"]["schema"] == "studio/1", "what the engine publishes today, built from the older snapshot"
        assert body["studio"]["total"] == len(body["studio"]["parts"]) > 0 and body["studio"]["done"] == settled_parts(body["studio"])
        assert {k: v for k, v in body.items() if k != "studio"} == {k: v for k, v in made.items() if k != "studio"}, "nothing else changes"
        saved = jbody(call(w, "state", saved_ctx(w, run_id)))["studio"]
        assert body["studio"]["parts"] == saved["parts"] and body["studio"]["qsec"] == saved["qsec"], "the run opened by its id shows the same parts"
        assert [p["doc"] for p in body["studio"]["parts"]] == [p["doc"] for p in saved["parts"]]
    assert {p["doc"] for p in body["studio"]["parts"]} == {"project"}, "a document form's parts are attributed to its output"


# D840: test_the_brew_lab_run_has_a_part_whose_checks_failed_and_the_studio_does_not_count_it_done retired: the website mock's failing W-2 page build is gone with the page form; the count is pinned by the test below


@pytest.mark.parametrize("flag", ["checks_failed", "awaiting_real_run"])
def test_clearing_a_flag_counts_the_part_again_and_setting_one_leaves_it_out(w, flag):
    """The same count with the flags taken off the snapshot (done == total), and with one flag set on one done workflow (one less)."""
    old = without_studio(w, w.site, alive=False)
    snap = copy.deepcopy(old.snap)
    for x in snap["workflows"]:
        x.pop("checks_failed", None), x.pop("awaiting_real_run", None)
    clear = jbody(call(w, "state", dataclasses.replace(old, snap=snap)))["studio"]
    assert clear["done"] == clear["total"] > 1, "control: no flag, every part of the finished run is done"
    row = next(x for x in snap["workflows"] if x.get("status") == "done")
    row[flag] = ["W-1.a1"] if flag == "checks_failed" else True
    studio = jbody(call(w, "state", dataclasses.replace(old, snap=snap)))["studio"]
    part = next(p for p in studio["parts"] if row["id"] in p["workflows"])
    assert part["st"] == "done" and part[flag] is True, part      # the part still reads done in the engine's own words
    assert studio["total"] == clear["total"] and studio["done"] == clear["total"] - 1, (studio["done"], studio["total"])


def test_the_published_files_of_an_older_engine_answer_the_live_state_with_the_parts_the_saved_state_has(w, tmp_path):
    for run, run_id in ((w.site, SITE_ID), (w.doc, DOC_ID)):
        snap, live = w.views.live_state(run)
        snap.pop("studio")                                                                  # snapshot.json as the engine before sync 4 wrote it
        out = tmp_path / run_id
        out.mkdir()
        (out / "snapshot.json").write_text(json.dumps(snap, ensure_ascii=False), encoding="utf-8")
        (out / "live.json").write_text(json.dumps(live), encoding="utf-8")
        pub = w.views.read_published(out)
        ctx = w.views.RunCtx("live", run_id, run.dir, str(w.runs_dir), run_id, w.memory, snap=pub.snap, extras=pub.live, alive=False)
        live_body, saved_body = jbody(call(w, "state", ctx)), jbody(call(w, "state", saved_ctx(w, run_id)))
        assert live_body["studio"]["parts"] and live_body["studio"]["parts"] == saved_body["studio"]["parts"], run_id
        assert live_body["studio"]["done"] == saved_body["studio"]["done"] == settled_parts(saved_body["studio"])
        assert saved_body["studio"]["total"] == live_body["studio"]["total"]


def test_the_studio_block_is_built_from_the_whole_chat_not_from_the_poll_slice(w):
    old = without_studio(w, w.site, alive=False)
    whole = jbody(call(w, "state", old))
    polled = jbody(call(w, "state", old, since=str(len(old.snap["chat"]) - 1)))
    assert len(polled["chat"]) == 1 and polled["studio"] == whole["studio"] and whole["studio"]["stream"]


def test_a_snapshot_that_already_has_the_studio_block_is_returned_as_it_is(w):
    ctx = live_ctx(w, w.site)
    own = {"schema": "studio/1", "parts": [], "stream": [], "qsec": None, "done": 0, "total": 0, "kept": "as published"}
    for studio in (own, {}):
        kept = dataclasses.replace(ctx, snap={**ctx.snap, "studio": studio})
        assert jbody(call(w, "state", kept))["studio"] == studio, "a block the engine published is never built again"
    assert jbody(call(w, "state", ctx))["studio"] == json.loads(json.dumps(ctx.snap["studio"]))
    assert jbody(call(w, "state", idle_ctx(w)))["studio"]["parts"] == []


def test_a_snapshot_with_no_list_of_workflows_gets_no_studio_block(w):
    for snap in ({"status": "waiting"}, {"status": "waiting", "workflows": None}, {"workflows": {"W-1": {}}}):
        body = jbody(call(w, "state", w.views.RunCtx("live", "j2-x", None, str(w.runs_dir), "j2-x", w.memory, snap=snap, extras={})))
        assert "studio" not in body, snap
    body = jbody(call(w, "state", w.views.RunCtx("live", "j2-x", None, str(w.runs_dir), "j2-x", w.memory, snap={"workflows": []}, extras={})))
    assert body["studio"] == {"schema": "studio/1", "parts": [], "stream": [], "qsec": None, "done": 0, "total": 0}, "a run with an empty plan has an empty one"


# ---- runs, call, preview -----------------------------------------------------------------------------------------------
def test_runs_lists_the_departments_folder_and_names_the_live_run(w):
    body = jbody(call(w, "runs", live_ctx(w, w.site)))
    assert body["live"] == SITE_ID and {r["id"] for r in body["runs"]} == {SITE_ID, DOC_ID}
    row = next(r for r in body["runs"] if r["id"] == SITE_ID)
    assert row["status"] == "done" and row["brief"].startswith("A one-page website for Brew Lab")
    assert [r["id"] for r in body["runs"]] == sorted((SITE_ID, DOC_ID), reverse=True), "newest first"
    ctx = idle_ctx(w)
    assert jbody(call(w, "runs", ctx))["live"] == ""
    ctx.runs_dir = str(w.base / "nothing-here")
    assert jbody(call(w, "runs", ctx)) == {"live": "", "runs": []}, "another department's folder holds other runs"


def test_call_returns_the_full_record_or_404(w):
    for ctx in (live_ctx(w, w.site), saved_ctx(w, SITE_ID)):
        rec1 = jbody(call(w, "call", ctx, id="1"))
        assert rec1["id"] == 1 and rec1["prompt"] and rec1["system"] and {"fn", "reply", "raw", "tokens"} <= set(rec1)
        for bad in ("99999", "x", None):
            r = call(w, "call", ctx, id=bad)
            assert r.code == 404 and json.loads(r.body) == {"error": "no such call"}
    assert call(w, "call", saved_ctx(w, "j2-20200101-000000"), id="1").code == 404
    assert call(w, "call", idle_ctx(w), id="1").code == 404


def first_atom(run, kind):
    return next(a["id"] for w_ in run._all_wfs() for a in w_.get("atoms") or [] if (a.get("agent_output") or {}).get("kind") == kind)


def test_preview_shows_no_page_section_of_a_run_saved_before_d840(w, tmp_path):
    """D841: a run saved as a website before D840 opens as its files and report; its atom's page section by anchor is no longer cut out of
    its saved page (the page is still one of its files)."""
    d, _, atom = saved_website(tmp_path)
    ctx = saved_ctx(w, d.name)
    ctx.dir = str(d)
    assert jbody(call(w, "preview", ctx, atom=atom["id"])) == {"anchor": None, "html": None}
    assert jbody(call(w, "preview", ctx, atom="nope")) == {"anchor": None, "html": None}
    one_path = next(a["id"] for w_ in w.site._all_wfs() for a in w_.get("atoms") or [])
    assert jbody(call(w, "preview", live_ctx(w, w.site), atom=one_path))["anchor"] is None, "the one path's folder has no page section"
    assert jbody(call(w, "preview", idle_ctx(w), atom=atom["id"])) == {"anchor": None, "html": None}


def test_preview_of_a_document_atom_renders_its_section(w):
    atom = first_atom(w.doc, "doc")
    for ctx in (live_ctx(w, w.doc), saved_ctx(w, DOC_ID)):
        body = jbody(call(w, "preview", ctx, atom=atom))
        assert body["anchor"] is None and body["html"] and "<h" in body["html"]


# ---- docs, map, plan ---------------------------------------------------------------------------------------------------
def test_docs_shows_which_documents_were_asked_for(w):
    for ctx in (live_ctx(w, w.doc), saved_ctx(w, DOC_ID)):
        body = jbody(call(w, "docs", ctx))
        assert set(body) == {"project"} and body["project"]["asked"] is True and body["project"]["text"].startswith("# The project")
        assert body["project"]["workflows"] == [] and set(body["project"]) == {"asked", "text", "workflows", "label", "tag", "color"}
        assert (body["project"]["label"], body["project"]["tag"]) == ("Project work", "Project"), "the data's own words (D168)"
    assert jbody(call(w, "docs", live_ctx(w, w.site))) == {}, "J2's docs_view lists only the documents a run has or asked for"
    assert jbody(call(w, "docs", idle_ctx(w))) == {}


def test_map_is_drawn_live_only_while_the_run_runs_or_is_paused(w, monkeypatch):
    seen = []
    monkeypatch.setattr(w.views.j2_map, "build", lambda d, live=None: seen.append(live) or {"schema": "map/1"})
    ctx = live_ctx(w, w.site)
    for status, paused, alive, expect in (("running", None, True, True), ("waiting", {"kind": "info"}, True, True),
                                          ("waiting", None, True, False), ("running", None, False, False), ("idle", None, True, False)):
        ctx.snap, ctx.alive = {**ctx.snap, "status": status, "paused": paused}, alive
        seen.clear()
        call(w, "map", ctx)
        assert (seen[0] is not None) is expect, (status, paused, alive)
    ctx.snap, ctx.alive = {**ctx.snap, "status": "running"}, True
    seen.clear()
    call(w, "map", ctx)
    live = seen[0]
    assert set(live) == {"snapshot", "stages", "stage_words", "board"} and live["stage_words"] == w.j2.J2Run.stage_words()
    assert live["snapshot"]["status"] == "running" and live["board"] == ctx.extras["board"]
    seen.clear()
    call(w, "map", saved_ctx(w, SITE_ID))
    assert seen == [None], "a saved run is never drawn live"


def test_the_map_of_a_finished_run_is_the_same_live_and_saved(w):
    live = jbody(call(w, "map", live_ctx(w, w.site)))
    assert live == jbody(call(w, "map", saved_ctx(w, SITE_ID))) and live["schema"] == "map/1" and live["nodes"]
    assert jbody(call(w, "map", idle_ctx(w)))["nodes"] == []


def test_plan_reads_the_folder(w):
    body = jbody(call(w, "plan", live_ctx(w, w.site)))
    assert body == w.j2.j2_map.plan_view(str(w.runs_dir / SITE_ID))
    assert jbody(call(w, "plan", idle_ctx(w))) == w.j2.j2_map.plan_view(None)


# ---- the library and the run's own copy of its templates (J2 sync 2026-11-04) -----------------------------------------
# D840: a run's own deliverable fills no template (templates.json records it under no_template); project work, a host's output with its own
# sections, still does, so the run-template rows read the project run. The library holds no host output's templates (P18), so a run's own copy
# of a library template is read from a run saved as a website that copied one (old_site_template).
SEED_TEMPLATE = ("website", "section", "flow-pilates-studio-filter", 1)


@pytest.fixture()
def old_site_template(w, tmp_path):
    """D840: a run saved as a website before D840 whose one section used a seed library template and copied it into the run (templates.json
    and templates/), made by hand. (its live context, its saved context, its decision)."""
    d, _, _ = saved_website(tmp_path)
    artifact, section, tslug, version = SEED_TEMPLATE
    src = REPO / "tests" / "engine" / "fixtures" / "library_d841" / artifact / section / tslug / f"v{version}"
    spec = json.loads((src / "spec.json").read_text(encoding="utf-8"))
    rel = f"templates/{artifact}/{section}/{tslug}@v{version}"
    shutil.copytree(src, d / rel)
    decision = {"run": d.name, "workflow": "W-1", "atom": "W-1.a1", "artifact": artifact, "section": spec["section"], "template": spec["name"],
                "version": version, "kind": "specialised", "action": "reused", "saved": rel}
    (d / "templates.json").write_text(json.dumps({"schema": "template-library/1", "decisions": [decision]}), encoding="utf-8")
    live = w.views.RunCtx("live", d.name, str(d), str(d.parent), d.name, w.memory, snap={}, extras={})
    saved = w.views.RunCtx("saved", d.name, str(d), str(d.parent), d.name, w.memory)
    return SimpleNamespace(live=live, saved=saved, decision=decision)


def item_q(w, d):
    return dict(artifact=d["artifact"], section=w.views.j2_template_lib.slug(d["section"]), slug=w.views.j2_template_lib.slug(d["template"]),
                version=f"v{d['version']}")


def test_library_lists_every_template_by_artifact_and_section(w):
    body = jbody(call(w, "library", idle_ctx(w)))
    assert body["schema"] == "template-library/1" and set(body["groups"]) >= {"website"}      # D841: the library holds the cut of the seed (website templates)
    assert body == w.views.j2_template_lib.library_view()


# D841: test_run_templates_answers_each_decision_with_where_its_template_is_read_from retired: no run writes templates.json or its own template copies since the router went (D841); test_library_item_serves_the_runs_own_copy_first_and_then_the_library reads an old run's copy
def test_run_templates_says_whether_the_library_was_on(w):
    assert jbody(call(w, "run_templates", idle_ctx(w))) == {"decisions": [], "library_on": False}, "no run: the library was not on for it (D805)"


# D841: test_run_templates_falls_back_to_the_library_and_then_to_not_recorded retired: no run writes templates.json or its own template copies since the router went (D841); test_library_item_serves_the_runs_own_copy_first_and_then_the_library reads an old run's copy


def test_library_item_serves_the_runs_own_copy_first_and_then_the_library(w, old_site_template):
    d = old_site_template.decision
    q = item_q(w, d)
    mine = jbody(call(w, "library_item", old_site_template.live, **q))
    assert mine["source"] == "from this run" and mine["saved"] == d["saved"] and mine["template"]["name"] == d["template"]
    assert "example" in mine and set(mine["files"]) == {"spec.json", "model.py", "schema.json", "meta.json"}
    assert jbody(call(w, "library_item", old_site_template.saved, **q))["source"] == "from this run"
    lib = jbody(call(w, "library_item", idle_ctx(w), **q))
    assert lib["source"] == "from library" and "example" not in lib and lib["template"] == mine["template"]


def test_library_item_carries_the_shelf_view_for_a_team_with_a_run_too(w, old_site_template):
    """D475 (library bug 7): the library page reads `shelf` from this answer. J2's template_view adds it only without a run folder, so a team with
    any run got an answer without it and the page said "Could not open this." It is the same view with a live run, a saved run and no run."""
    lib = w.views.j2_template_lib
    q = item_q(w, old_site_template.decision)
    idle = jbody(call(w, "library_item", idle_ctx(w), **q))
    assert idle["shelf"] == lib.template_skeleton("/".join(q[k] for k in ("artifact", "section", "slug", "version")))
    assert set(idle["shelf"]) == {"schema", "summary", "agent", "human"} and idle["shelf"]["summary"]["kind"] == "specialised"
    for ctx in (old_site_template.live, old_site_template.saved):
        got = jbody(call(w, "library_item", ctx, **q))
        assert got["source"] == "from this run" and got["shelf"] == idle["shelf"]          # the run's own copy, and the page's view beside it
    section = lib.slug(next(iter(lib.library_view()["groups"]["website"])))
    generic = {"artifact": "website", "section": section, "slug": "generic", "version": "v1"}
    blank = jbody(call(w, "library_item", idle_ctx(w), **generic))["shelf"]
    assert blank["summary"]["kind"] == "generic"
    assert jbody(call(w, "library_item", live_ctx(w, w.site), **generic))["shelf"] == blank       # the blank template of a section, for a team with a run


# D841: test_library_item_of_a_template_only_a_run_recorded_has_no_shelf_view retired: no run writes templates.json or its own template copies since the router went (D841); test_library_item_serves_the_runs_own_copy_first_and_then_the_library reads an old run's copy


def test_library_item_refuses_what_is_not_a_template_path(w, old_site_template):
    ctx = old_site_template.live
    good = item_q(w, old_site_template.decision)
    for bad in ({"artifact": "nope"}, {"section": "../x"}, {"slug": "A B"}, {"slug": ""}, {"version": "3"}, {"version": "vx"},
                {"version": "v-1"}, {"version": "v1.5"}, {"section": "none"}, {"version": "v999"}):
        r = call(w, "library_item", ctx, **{**good, **bad})
        assert r.code == 404 and json.loads(r.body) == {"error": "no such template"}, bad
    assert call(w, "library_item", ctx, **good).code == 200
    section = w.views.j2_template_lib.slug(next(iter(w.views.j2_template_lib.library_view()["groups"]["website"])))
    generic = jbody(call(w, "library_item", idle_ctx(w), artifact="website", section=section, slug="generic", version="v1"))
    assert generic["source"] == "from library" and generic["meta"]["kind"] == "generic"


# ---- artifacts, agent, code, artifact ----------------------------------------------------------------------------------
def test_artifacts_agent_and_code_read_the_run_folder(w):
    d = str(w.runs_dir / SITE_ID)
    ctx = live_ctx(w, w.site)
    assert jbody(call(w, "artifacts", ctx)) == w.j2.j2_artifacts.listing(d)
    assert jbody(call(w, "artifacts", idle_ctx(w))) == w.j2.j2_artifacts.listing(None)
    ag = jbody(call(w, "agent", ctx, who="identity"))
    assert ag["schema"] == "agent/1" and ag["found"] is True and ag["who"] == "identity" and ag["conversations"]
    assert jbody(call(w, "agent", ctx, who="nobody"))["found"] is False
    assert jbody(call(w, "agent", idle_ctx(w), who="identity"))["found"] is False
    doc = live_ctx(w, w.doc)      # D840: a deck is a section's code; project work has sections, the one path's folder has none
    row = next(c for c in rec_walk(jbody(call(w, "artifacts_tree", doc))) if c.get("deck"))
    r = call(w, "code", doc, deck=row["deck"], section=row.get("section"))
    assert r.code == 200 and r.ctype == "text/plain" and r.body
    miss = call(w, "code", ctx, deck="none")
    assert (miss.code, miss.body, miss.ctype) == (404, "not found", "text/plain")


def rec_walk(tree):
    return list(rec._walk_code(tree))


def test_a_file_outside_the_run_folder_is_never_served_whatever_the_request_names(w, tmp_path):
    """D475 (library bug 15): the Artifacts shelf opens a file with this route and `?run=`. The name is checked against the run's own list of files: a path
    that leaves the run folder, an absolute path, a link that leaves it and a file the run does not list are all 404, for a saved run as for a live one."""
    runs = tmp_path / "runs"
    copy = runs / SITE_ID
    shutil.copytree(w.runs_dir / SITE_ID, copy)
    outside = tmp_path / "outside.txt"
    outside.write_text("made-up text that is not the run's", encoding="utf-8")
    (runs / "neighbour.txt").write_text("another made-up file, beside the run folder", encoding="utf-8")
    folder = os.path.dirname(deliverable_files(w)[0]).replace(os.sep, "/")      # D840: the deliverable's folder, where site/ was
    (copy / folder / "link-out.txt").symlink_to(outside)                       # a link inside the run folder that points out of it: the run never listed it
    (copy / "unlisted.txt").write_text("in the folder, not in the run's list", encoding="utf-8")
    ctx = saved_ctx(w, SITE_ID)
    ctx.dir = str(copy)
    assert call(w, "artifact", ctx, name="goal.json").code == 200, "a listed file of the run is served"
    for bad in ("../outside.txt", "../../outside.txt", str(outside), "../neighbour.txt", f"{folder}/../../neighbour.txt", f"{folder}/link-out.txt",
                "task.json", "..", ".", f"{folder}/", "goal.json/../../neighbour.txt", "%2e%2e/neighbour.txt", "..\\neighbour.txt"):
        r = call(w, "artifact", ctx, name=bad)
        assert (r.code, r.body) == (404, "not found"), bad
        assert b"made-up" not in (r.body if isinstance(r.body, bytes) else r.body.encode()), bad
    listed = copy / "goal.json"
    listed.write_bytes(b"x" * (w.j2.j2_artifacts.MAX_BYTES + 1))                # a listed file over the limit is not served whole either
    assert call(w, "artifact", ctx, name="goal.json").code == 404


def test_the_catalog_says_the_form_of_each_artifacts_type(w):
    """D475: `form` is read from the run's own artifact rows (the engine recorded it with the type); the page says "Program, N files" for the agent form."""
    body = jbody(call(w, "catalog", saved_ctx(w, SITE_ID)))
    assert body["artifacts"], "the team's finished run is on the shelf"
    rows = {r["type"]: r["form"] for d in (w.runs_dir / SITE_ID,) for r in w.j2.j2_artifacts.listing(str(d))["deliverables"] if r.get("form")}
    for a in body["artifacts"]:
        assert "form" in a and (a["form"] == rows.get(a["type"]) if a["run"] == SITE_ID else True), a["id"]
    assert w.views.artifact_form({"run": SITE_ID, "type": "product"}, str(w.runs_dir)) == rows.get("product") == w.j2.j2_types.FORM      # D840: the one path's form
    for a, runs_dir in (({"run": "j2-20200101-000000", "type": "website"}, str(w.runs_dir)), ({"run": "../" + SITE_ID, "type": "website"}, str(w.runs_dir)),
                        ({"run": SITE_ID, "type": "no-such-type"}, str(w.runs_dir)), ({"run": SITE_ID, "type": "website"}, ""), ({"run": None, "type": None}, str(w.runs_dir))):
        assert w.views.artifact_form(a, runs_dir) is None, a


NOT_PROGRAMS = ("notes", "page", "document", "no-such-form", None, 7)      # D840: forms runs saved before it recorded, none of them a program


def test_a_program_is_told_from_its_forms_own_data_and_the_row_only_says_whether_it_is_one(w, monkeypatch):
    """D475, D500: a form whose builder writes a folder and has a test runner is a program; a folder of notes, a page and a document are not.
    D840: there is no table of forms: the one path (j2_types.FORM, whose builder has a test runner) is a program, and so is "agent", the name runs
    saved before D840 recorded for theirs. The catalog row says `form` and `is_program` and never carries what the run recorded."""
    one = w.j2.j2_types.FORM
    assert [f for f in (one, "agent") + NOT_PROGRAMS if w.views.is_program_form(f)] == [one, "agent"]
    assert w.j2.j2_types.GENERIC["test_runner"], "the one path's builder runs a test of what it wrote"
    monkeypatch.setattr(w.views, "artifact_form", lambda a, runs_dir: a["made_up_form"])
    row = {"run": SITE_ID, "type": "x", "file": "x/", "listing": {"folder": "x", "files": []}}
    for form, said in ((one, True), ("agent", True), ("notes", False), ("page", False), ("document", False), (None, False)):
        got = w.views.artifact_extra({**row, "made_up_form": form}, str(w.runs_dir))
        assert (got["form"], got["is_program"]) == (form, said) and "program" not in got, form


@pytest.fixture()
def made_up_program(w, tmp_path, monkeypatch):
    """A made-up team folder with one finished run that built a program: (runs_dir, run id, the artifact's catalog row, the files opened since)."""
    runs, run = tmp_path / "team" / "runs", "j2-19990101-050000"
    d = runs / run
    (d / "made-up-program").mkdir(parents=True)
    (d / "artifacts.json").write_text("{}", encoding="utf-8")
    (d / "receipts.jsonl").write_text(json.dumps({"type": "real_run", "id": "rr-W-5-1", "workflow": "W-5", "command": ["/made/up/bin/python3", "start_here.py"],
                                                  "folder": str(tmp_path / "team" / "work"), "settings": {}, "secret_files": {"MADE_UP_KEY_FILE": "/made/up/key"},
                                                  "ran": True, "exit": 0, "t": "1999-01-01T05:00:00", "sha256": {"start_here.py": "0" * 64}}) + "\n", encoding="utf-8")
    row = {"id": f"{run}/made-up-kind", "run": run, "type": "made-up-kind", "file": "made-up-program/", "listing": {"folder": "made-up-program", "files": []}}
    listed = []
    monkeypatch.setattr(w.j2.j2_artifacts, "listing", lambda folder: listed.append(folder) or {"deliverables": [{"type": "made-up-kind", "form": w.j2.j2_types.FORM},
                                                                                                                 {"type": "made-up-notes", "form": "notes"}]})      # D840: the one path, and a folder of notes saved before it
    monkeypatch.setattr(w.views.j2_template_lib, "run_artifacts", lambda folder: [dict(row)])
    w.views._FORMS.clear()
    opened = []
    real = open

    def spy(file, *a, **k):
        opened.append(os.path.basename(str(file)))
        return real(file, *a, **k)
    monkeypatch.setattr("builtins.open", spy)
    return SimpleNamespace(runs=runs, run=run, dir=d, row=row, opened=opened, listed=listed)


def test_the_catalog_list_never_opens_a_runs_receipts(w, made_up_program):
    """D500: the list is asked for on every visit; a program's recorded facts are read only when its detail asks for them."""
    m = made_up_program
    for _ in range(3):
        got = w.views.artifact_extra(m.row, str(m.runs))
        assert got["form"] == w.j2.j2_types.FORM and got["is_program"] is True and "program" not in got
    assert "receipts.jsonl" not in m.opened and "snapshot.json" not in m.opened, m.opened
    body = jbody(call(w, "catalog", idle_ctx(w)))          # and the real view, over the team's real saved runs
    assert body["artifacts"] and all("program" not in a and isinstance(a["is_program"], bool) for a in body["artifacts"])
    assert "receipts.jsonl" not in m.opened, m.opened
    reply = jbody(w.views.program_view(SimpleNamespace(runs_dir=str(m.runs)), {"run": m.run, "type": "made-up-kind"}))
    assert "receipts.jsonl" in m.opened, "the detail's own request is what reads them"
    assert reply["program"]["entry"] == ["start_here.py"]


def test_a_run_folders_forms_are_read_once_until_the_folder_changes(w, made_up_program):
    m = made_up_program
    for _ in range(5):
        assert w.views.artifact_form(m.row, str(m.runs)) == w.j2.j2_types.FORM
        assert w.views.artifact_form({**m.row, "type": "made-up-notes"}, str(m.runs)) == "notes"
    assert m.listed == [str(m.dir)], "one read for ten questions"
    (m.dir / "artifacts.json").write_text('{"changed": true}', encoding="utf-8")          # another size: read again
    assert w.views.artifact_form(m.row, str(m.runs)) == w.j2.j2_types.FORM and len(m.listed) == 2
    stamp = os.stat(m.dir / "summary.json").st_mtime_ns if (m.dir / "summary.json").exists() else None
    (m.dir / "summary.json").write_text("{}", encoding="utf-8")                            # a file of the list appears: read again
    assert stamp is None and w.views.artifact_form(m.row, str(m.runs)) == w.j2.j2_types.FORM and len(m.listed) == 3
    assert w.views.artifact_form(m.row, str(m.runs)) == w.j2.j2_types.FORM and len(m.listed) == 3


def test_a_programs_recorded_facts_are_their_own_request_names_only_and_only_for_a_program_of_this_team(w, made_up_program, tmp_path):
    m = made_up_program
    ctx = SimpleNamespace(runs_dir=str(m.runs))
    body = jbody(w.views.program_view(ctx, {"run": m.run, "type": "made-up-kind"}, project=str(tmp_path / "team")))
    assert set(body) == {"run", "type", "program"} and (body["run"], body["type"]) == (m.run, "made-up-kind")
    program = body["program"]
    assert program["command"] == ["python3", "start_here.py"] and program["folder"] == "work" and program["given"] == ["MADE_UP_KEY_FILE"]
    assert "/made/up" not in json.dumps(body) and str(tmp_path) not in json.dumps(body)
    other = tmp_path / "other-team" / "runs"
    other.mkdir(parents=True)
    for q, c in (({"run": m.run, "type": "made-up-notes"}, ctx), ({"run": m.run, "type": "no-such-kind"}, ctx), ({"run": "j2-19990101-000000", "type": "made-up-kind"}, ctx),
                 ({"run": "../" + m.run, "type": "made-up-kind"}, ctx), ({"run": m.run}, ctx), ({}, ctx), ({"run": m.run, "type": "made-up-kind"}, SimpleNamespace(runs_dir=str(other))),
                 ({"run": m.run, "type": "made-up-kind"}, SimpleNamespace(runs_dir=""))):
        assert w.views.program_view(c, q).code == 404, q


def test_the_folder_a_program_ran_in_is_shown_inside_the_teams_working_folder_and_from_home_when_it_is_not(w, made_up_program, tmp_path, monkeypatch):
    """Review of #251: a real run works in the team's working folder, never in the app's data folder, so that folder is the one a path is
    shown relative to. The made-up run ran in <tmp>/team/work; the run folder itself is <tmp>/team/runs/<run> (the data side)."""
    m = made_up_program
    ctx, q = SimpleNamespace(runs_dir=str(m.runs)), {"run": m.run, "type": "made-up-kind"}
    monkeypatch.setenv("HOME", str(tmp_path))                      # a made-up home: the fallback is shown from `~`
    shown = lambda project: jbody(w.views.program_view(ctx, q, project=project))["program"]["folder"]  # noqa: E731
    assert shown(str(tmp_path / "team")) == "work", "inside the team's working folder: relative to it"
    assert shown(str(tmp_path / "team" / "work")) == ".", "the working folder itself"
    elsewhere = tmp_path / "another-folder"
    elsewhere.mkdir()
    assert shown(str(elsewhere)) == "~/team/work", "not inside the team's working folder: from home"
    assert shown(None) == "~/team/work" and shown("") == "~/team/work", "no working folder: from home"
    assert jbody(w.views.program_view(ctx, q))["program"]["folder"] == "~/team/work", "the folder that holds the team's runs (the app's data) is never the base"
    monkeypatch.setenv("HOME", str(tmp_path / "no-such-home"))
    assert shown(str(elsewhere)) == "work", "outside both: its last part only"
    for project in (str(tmp_path / "team"), str(elsewhere), None):
        assert str(tmp_path) not in json.dumps(jbody(w.views.program_view(ctx, q, project=project))), "never an absolute path"


def test_artifacts_tree_is_drawn_from_the_same_data_as_the_map(w, monkeypatch):
    ctx = live_ctx(w, w.site)
    tree = jbody(call(w, "artifacts_tree", ctx))
    assert tree["schema"] == "artifacts-tree/1" and tree == jbody(call(w, "artifacts_tree", saved_ctx(w, SITE_ID)))
    assert jbody(call(w, "artifacts_tree", idle_ctx(w))) == w.j2.j2_artifacts.tree(None)
    seen, build = [], w.views.j2_map.build
    monkeypatch.setattr(w.views.j2_map, "build", lambda d, live=None: seen.append(live) or build(d, None))
    for status, paused, expect in (("running", None, True), ("waiting", None, False), ("waiting", {"kind": "x"}, True)):
        ctx.snap = {**ctx.snap, "status": status, "paused": paused}
        seen.clear()
        call(w, "artifacts_tree", ctx)
        assert (seen[0] is not None) is expect, (status, paused)


def test_artifact_serves_only_a_listed_file_with_its_type(w, tmp_path):
    ctx = live_ctx(w, w.site)
    for name in deliverable_files(w):      # D840: the files of the deliverable's folder, where the page versions were
        got = call(w, "artifact", ctx, name=name)
        assert (got.code, got.ctype) == (200, "text/html" if name.endswith(".html") else "text/plain"), name
        assert got.body == (w.runs_dir / SITE_ID / name).read_bytes(), name
    assert call(w, "artifact", ctx, name="goal.json").ctype == "text/plain"
    for bad in ("../" + SITE_ID + "/goal.json", "/etc/passwd", "task.json", "", None, "site/../goal.json"):
        r = call(w, "artifact", ctx, name=bad)
        assert (r.code, r.body, r.ctype) == (404, "not found", "text/plain"), bad
    big = w.runs_dir / SITE_ID / "big.csv"      # D896: the page said "larger than 2 MB, or gone": the answer knows which of the two
    big.write_bytes(b"x" * 2_000_001)
    r = call(w, "artifact", ctx, name="big.csv")
    big.unlink()
    assert (r.code, json.loads(r.body)["error"]["code"]) == (404, "too_large")
    docx = call(w, "artifact", live_ctx(w, w.doc), name="project.docx")
    assert (docx.code, docx.ctype, docx.name) == (200, w.views.DOCX, "project.docx") and docx.body[:2] == b"PK"
    copy = tmp_path / "runs" / SITE_ID
    shutil.copytree(w.runs_dir / SITE_ID, copy)
    (copy / "site" / "shots").mkdir(parents=True, exist_ok=True)
    (copy / "site" / "shots" / "v1.png").write_bytes(b"\x89PNG\r\n\x1a\nfake")
    ctx = saved_ctx(w, SITE_ID)
    ctx.dir = str(copy)
    png = call(w, "artifact", ctx, name="site/shots/v1.png")
    assert (png.code, png.ctype, png.body[:4]) == (200, "image/png", b"\x89PNG")


# ---- story, board, audits, refs ----------------------------------------------------------------------------------------
def test_story_and_board_are_live_while_the_run_runs_waits_or_is_paused(w, monkeypatch):
    seen = []
    monkeypatch.setattr(w.views.j2_story, "build", lambda d, live=None: seen.append(live) or {"schema": "story/1"})
    ctx = live_ctx(w, w.site)
    for status, paused, expect in (("running", None, True), ("waiting", None, True), ("waiting", {"kind": "x"}, True),
                                   ("idle", None, False), ("idle", {"kind": "x"}, True)):
        ctx.snap = {**ctx.snap, "status": status, "paused": paused}
        seen.clear()
        call(w, "story", ctx)
        assert (seen[0] is not None) is expect, (status, paused)
    ctx.snap = {**ctx.snap, "status": "running", "paused": None}
    seen.clear()
    call(w, "story", ctx)
    assert set(seen[0]) == {"snapshot", "board"} and seen[0]["board"] == ctx.extras["board"]
    seen.clear()
    call(w, "story", saved_ctx(w, SITE_ID))
    assert seen == [None]


def test_board_is_the_live_board_or_the_saved_file_or_the_empty_board(w):
    live = live_ctx(w, w.site)
    marker = {"schema": "board/1", "entries": [{"id": "Q-9"}]}
    live.extras = {**live.extras, "board": marker}
    for status, expect in (("running", marker), ("waiting", marker)):
        live.snap = {**live.snap, "status": status}
        assert jbody(call(w, "board", live)) == expect
    live.snap = {**live.snap, "status": "idle", "paused": None}
    on_disk = {"schema": "board/1", "entries": [{"id": "Q-1"}]}
    folder = w.base / "board-run"
    folder.mkdir(exist_ok=True)
    (folder / "board.json").write_text(json.dumps(on_disk))
    live.dir = str(folder)
    assert jbody(call(w, "board", live)) == on_disk, "the run is idle: the file"
    saved = saved_ctx(w, SITE_ID)
    saved.dir = str(folder)
    assert jbody(call(w, "board", saved)) == on_disk
    assert jbody(call(w, "board", saved_ctx(w, DOC_ID))) == {"schema": "board/1", "entries": []}
    assert jbody(call(w, "board", idle_ctx(w))) == {"schema": "board/1", "entries": []}


def test_audits_condense_the_stage_records_of_a_document_chain(w, tmp_path):
    d = tmp_path / "runs" / "j2-20261104-100009-aaaa"
    d.mkdir(parents=True)
    audit = {"cycle": 2, "results": [{"id": "D-1", "verdict": "PASS", "pass": True, "evidence": "long"}], "extra_issues": [{"id": "X", "verdict": "bad", "n": 1}],
             "rubric": [{"id": "R-1", "verdict": "ok", "pass": False, "note": "n"}], "conditions": [{"id": "N1", "met": True, "evidence": "e"}]}
    (d / "stage-prd.json").write_text(json.dumps({"stage": "prd", "audits": [audit]}))
    (d / "stage-notes.txt").write_text("not a stage file")
    ctx = saved_ctx(w, d.name)
    ctx.dir = str(d)
    assert jbody(call(w, "audits", ctx)) == [{"stage": "prd", "cycle": 2, "results": [{"id": "D-1", "verdict": "PASS", "pass": True}],
                                              "extra_issues": [{"id": "X", "verdict": "bad"}], "rubric": [{"id": "R-1", "verdict": "ok", "pass": False}],
                                              "conditions": [{"id": "N1", "met": True}]}]
    assert jbody(call(w, "audits", live_ctx(w, w.site))) == []
    assert jbody(call(w, "audits", idle_ctx(w))) == []


def test_refs_name_the_conditions_and_the_rubric_ids(w):
    body = jbody(call(w, "refs", idle_ctx(w)))
    assert {"C1", "C6"} <= set(body["conditions"]) and {"A-1", "D-3"} <= set(body["rubric"])      # D840: the one path's conditions and rubric
    assert all(isinstance(t, str) and t for t in {**body["conditions"], **body["rubric"]}.values())


# ---- file, site --------------------------------------------------------------------------------------------------------
# D841: test_shot_serves_a_screenshot_by_number_only retired: the screenshot route went with the page runs saved before D840


def test_file_serves_only_the_documents_the_output_allows(w):
    for ctx in (live_ctx(w, w.doc), saved_ctx(w, DOC_ID)):
        md = call(w, "file", ctx, name="project.md")
        assert (md.code, md.ctype) == (200, "text/markdown") and md.body.startswith(b"# The project")
        docx = call(w, "file", ctx, name="project.docx")
        assert (docx.ctype, docx.name, docx.body[:2]) == (w.views.DOCX, "project.docx", b"PK")
        for bad in ("goal.json", "../task.json", "project.txt", "", None, "hld.md"):
            r = call(w, "file", ctx, name=bad)
            assert (r.code, r.body, r.ctype) == (404, "not found", "text/plain"), bad
    for ctx in (live_ctx(w, w.site), saved_ctx(w, SITE_ID), idle_ctx(w)):
        assert call(w, "file", ctx, name="project.md").code == 404, "a website run has no document to download"


def test_a_design_run_saved_before_d472_opens_its_documents_as_files(w, tmp_path):
    """D841: the design documents of a run saved before D472 are no download of its output (`file`), but files of the run: the Files
    pane lists them and serves them (`artifacts`, `artifact`, `view`)."""
    d = tmp_path / "runs" / "j2-20261104-100010-bbbb"
    d.mkdir(parents=True)
    (d / "documents.json").write_text(json.dumps({"hld": {"workflows": []}}))
    (d / "hld.md").write_text("# HLD")
    ctx = saved_ctx(w, d.name)
    ctx.dir = str(d)
    assert call(w, "file", ctx, name="hld.md").code == 404 and call(w, "file", ctx, name="lld.md").code == 404
    listed = jbody(call(w, "artifacts", ctx))
    assert [r["file"] for r in listed["deliverables"]] == ["hld.md"] and "documents.json" in [r["file"] for r in listed["records"]]
    ok = call(w, "artifact", ctx, name="hld.md")
    assert (ok.code, ok.body) == (200, b"# HLD") and "<h1" in text_of(call(w, "view", ctx, name="hld.md"))


def test_the_live_site_serves_a_version_or_the_latest(w):
    ctx = live_ctx(w, w.doc)      # D840: the live run with versions on disk is project work (the one path's folder writes no site/vN)
    n = len(w.doc.sites)
    page = lambda i: w.views.doc_reader.reader_html(w.doc.sites[i], "Project work")      # noqa: E731
    latest = call(w, "site", ctx, key="latest")
    assert (latest.code, latest.ctype) == (200, "text/html") and latest.body == page(-1) and n > 1
    assert call(w, "site", ctx, key="v1").body == page(0) and call(w, "site", ctx, key=f"v{n}").body == page(-1)
    assert call(w, "site", ctx, key="2").body == page(1), "J2 took the v off"
    for bad in ("v0", f"v{n + 1}", "v99", "vx", "", "latest2", "v-1"):
        r = call(w, "site", ctx, key=bad)
        assert (r.code, r.body, r.ctype) == (404, "not found", "text/plain"), bad


def test_a_live_document_is_rendered_from_markdown(w):
    ctx = live_ctx(w, w.doc)
    page = text_of(call(w, "site", ctx, key="latest"))
    assert "<h2>Findings</h2>" in page, "the document reader (D455)"
    assert text_of(call(w, "site", ctx, key="v1")) == w.views.doc_reader.reader_html(w.doc.sites[0], "Project work")


def test_before_anything_is_built_the_live_site_is_a_stub(w):
    stub = text_of(call(w, "site", idle_ctx(w), key="latest"))
    assert "Your result will appear here" in stub, "no type chosen: nothing is assumed (D165)"
    ctx = live_ctx(w, w.doc)
    ctx.extras = {**ctx.extras, "sites": 0}
    assert "Your project work will appear here" in text_of(call(w, "site", ctx, key="v1")), "the run's own label"


def test_a_saved_page_run_from_before_d840_shows_its_files_not_its_page(w, tmp_path):
    """D841: a run saved as a website before D840 has no site of its own any more: `site` lists its files (each opens through /view),
    whatever version is asked; the saved project run still shows its document's latest version in the reader."""
    d, pages, _ = saved_website(tmp_path, versions=3)
    ctx = saved_ctx(w, d.name)
    ctx.dir = str(d)
    for key in ("latest", "v1", "v3", "v99", "junk"):
        page = text_of(call(w, "site", ctx, key=key))
        assert "The files of this run (4):" in page and "/view?name=site/index.html" in page and pages[-1] not in page, key
    assert "Your result will appear here" in text_of(call(w, "site", saved_ctx(w, "j2-20200101-000000"), key="latest"))
    doc = text_of(call(w, "site", saved_ctx(w, DOC_ID), key="latest"))
    assert "<h2>Findings</h2>" in doc and "No such version" in text_of(call(w, "site", saved_ctx(w, DOC_ID), key="v99"))


def test_a_folder_run_shows_its_folder_page_or_its_files_live_and_saved(w, tmp_path):
    """D841 (item 11): a folder run writes no site/ versions, so its live preview read nothing. `site` now shows the folder's own
    index.html when it has one, else a list of the files it delivered; live and saved alike."""
    live = live_ctx(w, w.site)
    assert w.site.out["output"] == "folder" and len(w.site.sites) > 0
    files = sorted(r["file"] for r in w.j2.j2_artifacts.listing(w.site.dir)["deliverables"])
    page = text_of(call(w, "site", live, key="latest"))
    assert files and f"The files of this run ({len(files)}):" in page and all(f"/view?name={f}" in page for f in files)
    assert text_of(call(w, "site", saved_ctx(w, SITE_ID), key="latest")) == page
    folder = os.path.dirname(os.path.join(w.site.dir, files[0]))
    index = os.path.join(folder, "index.html")
    try:
        with open(index, "w", encoding="utf-8") as fh:
            fh.write("<!doctype html><title>the folder's own page</title>")
        assert text_of(call(w, "site", live, key="latest")) == "<!doctype html><title>the folder's own page</title>"
        assert text_of(call(w, "site", saved_ctx(w, SITE_ID), key="latest")) == "<!doctype html><title>the folder's own page</title>"
    finally:
        os.remove(index)


def test_a_folder_page_carries_its_own_stylesheet_script_and_picture_live_saved_and_in_view(w):
    """The page is served at /site/latest?dept= and /view?name=, so a relative link in it ("style.css") resolved to /site/style.css with no dept:
    a styled site showed as bare HTML and its script never ran. The page's own files go in as data: URLs (only files the run serves); every
    other link is left exactly as written."""
    import base64
    b64 = lambda data: base64.b64encode(data if isinstance(data, bytes) else data.encode()).decode()
    live = live_ctx(w, w.site)
    files = sorted(r["file"] for r in w.j2.j2_artifacts.listing(w.site.dir)["deliverables"])
    folder = os.path.dirname(os.path.join(w.site.dir, files[0]))
    rel = os.path.relpath(folder, w.site.dir).replace("\\", "/")
    png = b"\x89PNG\r\n\x1a\n-a-picture"
    page = ('<!doctype html><link rel="stylesheet" href="style.css"><link rel="icon" href="style.css">'
            '<script src="app.js" defer></script><img alt="x" src=\'pic.png\'><a href="#menu">menu</a>'
            '<script src="https://cdn.example/x.js"></script><link rel=stylesheet href="../../../outside.css"><script src="missing.js"></script>')
    made = {"index.html": page, "style.css": "body{color:red}", "app.js": "var x = 1;", "pic.png": png}
    try:
        for name, data in made.items():
            with open(os.path.join(folder, name), "wb") as fh:
                fh.write(data if isinstance(data, bytes) else data.encode())
        shown = {"site, live": text_of(call(w, "site", live, key="latest")),
                 "site, saved": text_of(call(w, "site", saved_ctx(w, SITE_ID), key="latest")),
                 "view": text_of(call(w, "view", live, name=f"{rel}/index.html"))}
        for where, html_ in shown.items():
            assert f'<link rel="stylesheet" href="data:text/css;base64,{b64("body{color:red}")}">' in html_, where
            assert f'<script src="data:text/javascript;base64,{b64("var x = 1;")}" defer></script>' in html_, where
            assert f'<img alt="x" src="data:image/png;base64,{b64(png)}">' in html_, where
            for kept in ('<link rel="icon" href="style.css">', 'href="#menu"', 'src="https://cdn.example/x.js"',
                         'href="../../../outside.css"', 'src="missing.js"'):
                assert kept in html_, (where, kept)
        assert text_of(call(w, "view", live, name=f"{rel}/style.css")).count("data:") == 0      # only a page is changed
    finally:
        for name in made:
            os.remove(os.path.join(folder, name))


@pytest.mark.parametrize("policy, inside", [
    ("default-src 'none'; script-src 'self' file: 'unsafe-inline'", True), ("default-src 'self' 'unsafe-inline'", True),
    ("script-src 'self' data: 'unsafe-inline'", False), ("script-src 'self'", False), ("script-src 'unsafe-inline' 'nonce-abc'", False), ("img-src 'self'", False)])
def test_a_page_whose_policy_refuses_a_data_address_gets_the_text_of_its_scripts(tmp_path, monkeypatch, w, policy, inside):
    (tmp_path / "app").mkdir()
    code = {"late.js": "document.title = '</script><!-- x'; if (1<2) go()", "first.js": "var img = '<img src=pic.png>'", "mod.js": "export {}"}
    for name, text in code.items():
        (tmp_path / "app" / name).write_text(text, encoding="utf-8")
    monkeypatch.setattr(w.views, "served_inside", lambda d, name: str(tmp_path / name) if (tmp_path / name).is_file() else None)
    page = (f'<head><meta http-equiv="Content-Security-Policy" content="{policy}"><script defer src="late.js"></script><script src=\'first.js\'></script>'
            '<script type="module" src="mod.js"></script><script src="gone.js"></script></head><body><p>x</p></body>')
    got = w.views.with_page_assets(page, str(tmp_path), "app/index.html")
    assert '<script src="gone.js"></script>' in got
    if not inside:
        assert got.count("data:text/javascript;base64,") == 3 and "document.title" not in got
        return
    assert "data:text/javascript" not in got and "of this page" not in got
    assert "<script>var img = '<img src=pic.png>'</script><script type=\"module\">export {}</script>" in got
    # the one that waits for the page stands at its end, and nothing in its text ends the element
    assert got.endswith("<p>x</p><script defer>document.title = '\\x3c/script>\\x3c!-- x'; if (1<2) go()</script></body>")


def test_a_page_asset_never_leaves_the_run_folder_or_names_another_kind_of_file(w, tmp_path):
    d = w.site.dir
    for value in ("", "#top", "?q=1", "/abs.css", "//host/x.css", "https://x/y.css", "data:text/css,x", "javascript:x", "..\\x.css",
                  "../../../../etc/passwd.css", "notes.txt", "page.html"):
        assert w.views._page_asset(d, "site/index.html", value) is None, value
    assert w.views.with_page_assets("<link rel=stylesheet href=a.css>", None, "index.html") == "<link rel=stylesheet href=a.css>"


# ---- index and vendor ---------------------------------------------------------------------------------------------------
def test_index_and_vendor_need_the_folder_the_adapter_was_given(w, tmp_path):
    ctx = idle_ctx(w)
    for name in ("index", "vendor"):
        r = call(w, name, ctx)
        assert (r.code, r.body, r.ctype) == (404, "not found", "text/plain")
    (tmp_path / "j2_ui.html").write_text("<html>page</html>", encoding="utf-8")
    (tmp_path / "vendor").mkdir()
    (tmp_path / "vendor" / "d3.min.js").write_bytes(b"var d3 = 1;")
    ctx = idle_ctx(w, here=str(tmp_path), vendor=str(tmp_path / "vendor"))
    page, js = call(w, "index", ctx), call(w, "vendor", ctx)
    assert (page.code, page.ctype, page.body) == (200, "text/html", "<html>page</html>")
    assert (js.code, js.ctype, js.body, js.cache) == (200, "text/javascript", b"var d3 = 1;", "max-age=3600")
    empty = idle_ctx(w, here=str(tmp_path / "none"), vendor=str(tmp_path / "none"))
    assert call(w, "index", empty).code == 404 and call(w, "vendor", empty).code == 404


# ---- the POSTs ---------------------------------------------------------------------------------------------------------
def test_say_validates_the_text_and_reports_busy(w):
    cmd = FakeCommands()
    ctx = idle_ctx(w, commands=cmd)
    ok = call(w, "say", ctx, text="  hello team  ")
    assert (ok.code, json.loads(ok.body)) == (200, {"ok": True}) and cmd.calls == [("say", "hello team")]
    for bad in ({}, {"text": ""}, {"text": "   \n"}, {"text": None}, {"text": 5}, {"text": ["x"]}):
        r = call(w, "say", ctx, **bad)
        assert (r.code, json.loads(r.body)) == (400, {"error": "empty"}), bad
    assert len(cmd.calls) == 1, "an empty message never reaches the run"
    busy = call(w, "say", idle_ctx(w, commands=FakeCommands(say=False)), text="hi")
    assert (busy.code, json.loads(busy.body)) == (409, {"ok": False})


def test_say_reads_no_run_template_and_its_workflows_never_reach_the_command_object(w):
    """D841: no run starts from a run template; `template` and `workflows` in a body are not read, whatever their shape."""
    cmd = FakeCommands()
    ctx = idle_ctx(w, commands=cmd)
    for body in ({"template": "thread-boutique-website", "workflows": "all"}, {"template": "Bad id", "workflows": "W 1"}, {"workflows": "W-1"}):
        assert call(w, "say", ctx, text="a site", **body).code == 200, body
    assert cmd.calls == [("say", "a site")] * 3


# D841: test_say_refuses_a_malformed_run_template_or_workflow_list_with_the_violation_and_never_starts_the_run retired: /api/say reads no run template since D841


def test_say_without_a_command_object_is_501_and_an_empty_text_is_still_400_first(w):
    assert call(w, "say", idle_ctx(w), text="hi").code == 501
    assert json.loads(call(w, "say", idle_ctx(w), text=" ", template="BAD").body) == {"error": "empty"}


def test_output_reports_whether_the_type_was_accepted(w):
    cmd = FakeCommands(output="prd")
    ok = call(w, "output", idle_ctx(w, commands=cmd), type="prd")
    assert (ok.code, json.loads(ok.body)) == (200, {"ok": True, "output": "prd"}) and cmd.calls == [("set_output", "prd")]
    late = call(w, "output", idle_ctx(w, commands=FakeCommands(accept=False, output="website")), type="prd")
    assert (late.code, json.loads(late.body)) == (409, {"ok": False, "output": "website"})


def test_reset_is_refused_with_409_while_a_run_is_going(w):
    cmd = FakeCommands()
    ok = call(w, "reset", idle_ctx(w, commands=cmd))
    assert (ok.code, json.loads(ok.body)) == (200, {"ok": True}) and cmd.calls == [("reset",)]
    busy = call(w, "reset", idle_ctx(w, commands=FakeCommands(reset=False)))
    assert (busy.code, json.loads(busy.body)) == (409, {"ok": False})


def test_a_post_without_a_command_object_is_501_and_nothing_is_done(w):
    ctx = idle_ctx(w)
    for name, body in (("say", {"text": "hi"}), ("output", {"type": "prd"}), ("reset", {})):
        assert call(w, name, ctx, **body).code == 501, name


def test_the_clear_routes_empty_the_departments_memory_files(w, tmp_path):
    memory = w.views.MemoryPaths(str(tmp_path / "l.jsonl"), str(tmp_path / "p.jsonl"))
    ctx = idle_ctx(w)
    ctx.memory = memory
    Path(memory.lessons).write_text('{"id": 1}\n{"id": 2}\n\n{"id": 3}\n')
    Path(memory.playbooks).write_text('{"id": 1}\n')
    assert jbody(call(w, "lessons_clear", ctx)) == {"ok": True, "cleared": 3} and not Path(memory.lessons).exists()
    assert Path(memory.playbooks).exists(), "each route clears its own file"
    assert jbody(call(w, "playbooks_clear", ctx)) == {"ok": True, "cleared": 1} and not Path(memory.playbooks).exists()
    assert jbody(call(w, "lessons_clear", ctx)) == {"ok": True, "cleared": 0}


# ---- the file-based live mode and the stdlib adapter give the same bodies ---------------------------------------------
LIVE_QUERIES = {"state": {"since": "1"}, "runlist": {}, "preview": {}, "docs": {}, "map": {}, "artifacts_tree": {}, "artifacts_groups": {},
                "record": {}, "story": {}, "board": {}, "file": {"name": "prd.md"}, "site": {"key": "latest"}}


def test_the_files_the_host_publishes_give_the_same_bodies_as_the_live_run(w, tmp_path):
    assert set(LIVE_QUERIES) == set(w.views.LIVE_VIEWS)
    for run in (w.site, w.doc):
        snap, live = w.views.live_state(run)
        out = tmp_path / os.path.basename(run.dir)
        out.mkdir()
        (out / "snapshot.json").write_text(json.dumps(snap, ensure_ascii=False), encoding="utf-8")
        (out / "live.json").write_text(json.dumps(live), encoding="utf-8")
        pub = w.views.read_published(out)
        mem = live_ctx(w, run)
        files = w.views.RunCtx("live", mem.run_id, run.dir, mem.runs_dir, mem.live_id, w.memory, snap=pub.snap, extras=pub.live,
                               alive=pub.alive)
        for name, q in LIVE_QUERIES.items():
            q = {**q, **({"atom": first_atom(run, "doc")} if name == "preview" and run is w.doc else {}),
                 **({"sec": snap["studio"]["parts"][0]["sec"]} if name == "record" else {})}
            a, b = call(w, name, mem, **q), call(w, name, files, **q)
            assert (a.code, a.ctype, a.body) == (b.code, b.ctype, b.body), (os.path.basename(run.dir), name)


def test_the_stdlib_adapter_answers_from_the_run_it_holds(w, monkeypatch):
    monkeypatch.setattr(w.j2_server, "RUN", w.doc)
    srv = w.server
    state = srv.json("/api/state?since=2")
    assert state["output"] == "project" and state["chat"] == w.doc.chat[2:] and state["host"]["alive"] is True
    assert srv.ask("GET", "/file/project.docx")[2][:2] == b"PK"
    status, ctype, body = srv.ask("GET", f"/site/latest?run={DOC_ID}")
    assert status == 200 and ctype.startswith("text/html") and b"<h2>Findings</h2>" in body
    sv = srv.json(f"/api/state?run={DOC_ID}")
    assert sv["saved"] == DOC_ID and sv["versions"] == len(w.doc.sites)


def test_the_live_runs_id_before_its_folder_exists_is_the_live_run(w, monkeypatch, tmp_path):
    fresh = w.j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261104-100011-cccc")
    monkeypatch.setattr(w.j2_server, "RUN", fresh)
    status, _, body = w.server.ask("GET", "/api/state?run=j2-20261104-100011-cccc")
    assert status == 200 and json.loads(body)["saved"] is None and json.loads(body)["status"] == "idle"
    assert w.server.ask("GET", "/api/state?run=j2-20200101-000000")[0] == 404


def test_the_adapter_routes_a_post_by_its_path_and_not_its_query(w, monkeypatch):
    said = []
    fresh = w.j2.J2Run()
    monkeypatch.setattr(fresh, "user_says", lambda text: said.append(text) or True)
    monkeypatch.setattr(w.j2_server, "RUN", fresh)
    plain = w.server.ask("POST", "/api/say", {"text": "one"})
    queried = w.server.ask("POST", "/api/say?dept=web", {"text": "two"})
    assert plain[0] == queried[0] == 200 and plain[2] == queried[2] == b'{"ok": true}'
    assert said == ["one", "two"]
    assert w.server.ask("POST", "/api/output?dept=web&x=1", {"type": "prd"})[0] == 200
    assert w.server.ask("POST", "/api/nothing?dept=web", {})[0] == 404


def test_the_adapter_turns_a_bad_body_into_400_and_an_unknown_path_into_404(w, monkeypatch):
    monkeypatch.setattr(w.j2_server, "RUN", w.j2.J2Run())
    srv = w.server
    assert srv.ask("POST", "/api/say", raw=b"{broken")[0] == 400
    assert srv.ask("POST", "/api/say", raw=b"[1]")[0] == 400
    assert srv.ask("POST", "/api/say", raw=b"")[0] == 400, "no body is an empty object: no text"
    assert srv.ask("POST", "/api/other", {}) == (404, "application/json; charset=utf-8", b"{}")
    assert srv.ask("GET", "/api/other") == (404, "text/plain; charset=utf-8", b"not found")
    assert srv.ask("GET", "/api/library/website/x") [0] == 404


def test_the_adapter_resets_and_sets_the_output_of_its_run(w, monkeypatch):
    fresh = w.j2.J2Run()
    monkeypatch.setattr(w.j2_server, "RUN", fresh)
    assert json.loads(w.server.ask("POST", "/api/output", {"type": "project"})[2]) == {"ok": True, "output": "project"}
    assert fresh.output == "project"
    fresh.status = "running"
    assert w.server.ask("POST", "/api/reset", {}) == (409, "application/json; charset=utf-8", b'{"ok": false}')
    fresh.status = "waiting"
    assert w.server.ask("POST", "/api/reset", {})[0] == 200 and fresh.output is None


def test_the_adapter_serves_the_page_and_d3_only_from_a_given_folder(w, monkeypatch, tmp_path):
    monkeypatch.setattr(w.j2_server, "RUN", w.j2.J2Run())
    monkeypatch.setattr(w.j2_server, "HERE", None)
    monkeypatch.setattr(w.j2_server, "VENDOR", None)
    assert w.server.ask("GET", "/")[0] == 404 and w.server.ask("GET", "/vendor/d3.min.js")[0] == 404
    (tmp_path / "j2_ui.html").write_text("<p>page</p>", encoding="utf-8")
    (tmp_path / "vendor").mkdir()
    (tmp_path / "vendor" / "d3.min.js").write_bytes(b"var d3;")
    monkeypatch.setattr(w.j2_server, "HERE", str(tmp_path))
    monkeypatch.setattr(w.j2_server, "VENDOR", str(tmp_path / "vendor"))
    assert w.server.ask("GET", "/") == (200, "text/html; charset=utf-8", b"<p>page</p>")
    assert w.server.ask("GET", "/index.html")[2] == b"<p>page</p>"
    status, ctype, body = w.server.ask("GET", "/vendor/d3.min.js")
    assert (status, ctype, body) == (200, "text/javascript; charset=utf-8", b"var d3;")


def test_the_adapter_redacts_secrets_in_every_text_body_and_leaves_png_and_docx_alone(w, monkeypatch, tmp_path):
    monkeypatch.setenv("TEST_API_KEY", "sk-secret-value-1234567")
    (tmp_path / ".env").write_text("OTHER=dotenv-secret-9876543\n# comment=skipped-value-1111\n", encoding="utf-8")
    (tmp_path / "j2_ui.html").write_text("<p>sk-secret-value-1234567 and dotenv-secret-9876543</p>", encoding="utf-8")
    monkeypatch.setattr(w.j2_server, "HERE", str(tmp_path))
    monkeypatch.setattr(w.j2_server, "RUN", w.j2.J2Run())
    assert w.server.ask("GET", "/")[2] == b"<p>[redacted] and [redacted]</p>"
    assert w.j2_server.redact("x skipped-value-1111 y") == "x skipped-value-1111 y"
    assert {"sk-secret-value-1234567", "dotenv-secret-9876543"} <= set(w.j2_server.secrets())
    monkeypatch.setattr(w.j2_server, "RUN", w.doc)
    assert w.server.ask("GET", "/file/project.docx")[2][:2] == b"PK"


def test_the_adapter_answers_500_when_a_handler_breaks_and_stays_up(w, monkeypatch, capsys):
    def broken(ctx, q):
        raise RuntimeError("boom")
    monkeypatch.setitem(w.views.VIEWS, "runs", broken)
    monkeypatch.setattr(w.j2_server, "RUN", w.j2.J2Run())
    assert w.server.ask("GET", "/api/runs") == (500, "application/json; charset=utf-8", b'{"error": "internal"}')
    assert "boom" in capsys.readouterr().err
    assert w.server.ask("GET", "/api/refs")[0] == 200


def test_the_adapter_reads_runs_dir_and_memory_files_per_request(w, monkeypatch, tmp_path):
    other = tmp_path / "other-runs"
    (other / "j2-20261104-100012-dddd").mkdir(parents=True)
    (other / "j2-20261104-100012-dddd" / "chat.jsonl").write_text('{"who": "user", "text": "hello there"}\n')
    monkeypatch.setattr(w.j2, "RUNS_DIR", str(other))
    monkeypatch.setattr(w.j2_server, "RUN", w.j2.J2Run())
    assert [r["id"] for r in w.server.json("/api/runs")["runs"]] == ["j2-20261104-100012-dddd"]
    lessons = tmp_path / "lessons.jsonl"
    lessons.write_text('{"id": 1}\n')
    monkeypatch.setattr(w.j2, "MEMORY_FILE", str(lessons))
    assert json.loads(w.server.ask("POST", "/api/lessons/clear", {})[2]) == {"ok": True, "cleared": 1} and not lessons.exists()


def test_the_route_table_of_the_adapter_names_a_view_for_every_get_path(w):
    route = w.j2_server.route
    assert route("/") == ("index", {}) and route("/index.html") == ("index", {}) and route("/vendor/d3.min.js") == ("vendor", {})
    assert route("/library") == ("index", {}), "J2's own /library is the same page showing the catalog"
    assert route("/api/library") == ("library", {}) and route("/api/artifacts/tree") == ("artifacts_tree", {})
    assert route("/api/library/prd/goals/acme/v3") == ("library_item", {"artifact": "prd", "section": "goals", "slug": "acme", "version": "v3"})
    assert route("/api/library/prd/goals")[1] == {"artifact": "", "section": "", "slug": "", "version": ""}
    assert route("/shot/4") is None and route("/file/prd.md") == ("file", {"name": "prd.md"})      # D841: no screenshot row
    assert route("/doc/prd") == ("doc", {"name": "prd"}) and route("/view") == ("view", {})
    assert route("/site/latest") == ("site", {"key": "latest"}) and route("/nothing") is None
    names = {route(p)[0] for p in ("/api/state", "/api/runs", "/api/call", "/api/preview", "/api/docs", "/api/map", "/api/plan",
                                   "/api/run-templates", "/api/run-template", "/api/artifacts", "/api/agent", "/api/code", "/api/artifact", "/api/story",
                                   "/api/board", "/api/audits", "/api/refs")}
    assert names == {"state", "runs", "call", "preview", "docs", "map", "plan", "run_templates", "run_template", "artifacts", "agent", "code",
                     "artifact", "story", "board", "audits", "refs"}
    assert {route(p)[0] for p in ("/api/runlist", "/api/changes", "/api/plan-map", "/api/catalog", "/api/activity", "/api/artifacts/groups",
                                  "/api/record")} == {"runlist", "changes", "plan_map", "catalog", "activity", "artifacts_groups", "record"}
    every_get = {view for view in NAMES if view not in ("say", "ask", "settings", "playbooks_clear", "lessons_clear", "output", "reset")}
    reached = {route(p)[0] for p in ("/", "/vendor/d3.min.js", "/api/state", "/api/runs", "/api/runlist", "/api/changes", "/api/call", "/api/preview",
                                     "/api/docs", "/api/map", "/api/plan", "/api/plan-map", "/api/library", "/api/library/a/b/c/v1", "/api/catalog",
                                     "/api/run-templates", "/api/run-template", "/api/artifacts", "/api/agent", "/api/activity", "/api/record", "/api/code",
                                     "/api/artifacts/tree", "/api/artifacts/groups", "/api/artifact", "/api/story", "/api/board", "/api/audits",
                                     "/api/refs", "/file/x", "/doc/x", "/view", "/site/latest", "/api/timing")}
    assert reached == every_get, "every GET view is reached by some path of the adapter, and no other"


# ---- the adapter never reaches the page code --------------------------------------------------------------------------
def test_the_views_and_the_adapter_do_not_import_the_ui_package():
    code = ("import sys, sutra_app.engine.views, sutra_app.engine.j2_server\n"
            "bad = [m for m in sys.modules if m == 'sutra_app.ui' or m.startswith('sutra_app.ui.')]\n"
            "sys.exit(1 if bad else 0)")
    done = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=REPO, timeout=120,
                          env={**os.environ, "PYTHONPATH": str(REPO)})
    assert done.returncode == 0, done.stderr[-500:]
    for name in ("views.py", "j2_server.py"):
        source = (REPO / "sutra_app" / "engine" / name).read_text(encoding="utf-8")
        assert "sutra_app.ui" not in source.replace("sutra_app.ui` ", "").split('"""', 2)[-1], name


# ---- runlist and changes (D140): J2's own routes since sync 4, over engine/runlist.py ----------------------------------------------
RUN_DONE, RUN_STOPPED, RUN_BARE = "j2-20261105-091500-aaaa", "j2-20261106-101500-bbbb", "j2-20261106-111500-cccc"


def write_runs_fixture(runs_dir):
    """Three saved runs in `runs_dir`: one finished with a goal, a summary and two change requests, one that never finished (only a chat and
    a goal statement) and one whose folder has no chat.jsonl (not a run: the list skips it). Returns the live run's id."""
    runs = Path(runs_dir)

    def put(name, **files):
        folder = runs / name
        folder.mkdir(parents=True, exist_ok=True)
        for file, value in files.items():
            text = "\n".join(json.dumps(row) for row in value) + "\n" if file == "chat.jsonl" else json.dumps(value)
            (folder / file).write_text(text, encoding="utf-8")

    put(RUN_DONE, **{"chat.jsonl": [{"meta": True, "output": "website"}, {"who": "user", "text": rec.BREW_LAB}],
                     "goal.json": {"site_name": "Brew Lab", "statement": "A one-page website."},
                     "summary.json": {"status": "done", "output_type": "website", "brief": rec.BREW_LAB},
                     "change.json": [{"id": "c1", "request": "Add a map", "cycle": 2, "revise": ["a"], "new": []},
                                     {"id": "c2", "request": "Warmer colours", "cycle": 3, "revise": [], "new": ["b", "c"]}]})
    put(RUN_STOPPED, **{"chat.jsonl": [{"meta": True, "output": "prd"}, {"who": "user", "text": "Write a PRD for QuickQueue."}],
                        "goal.json": {"statement": "A PRD for QuickQueue. It has two users."}})
    put(RUN_BARE, **{"goal.json": {}})
    return RUN_STOPPED


def test_the_golden_has_runlist_and_changes_recorded_from_j2s_own_server():
    assert {"runlist", "changes"} <= set(GOLD["get"]["live"]) and "patched" not in GOLD
    assert set(GOLD["get"]["live"]["runlist"]["keys"]) == {"live", "runs", "runs[].id", "runs[].title", "runs[].status",
                                                          "runs[].output", "runs[].label", "runs[].form", "runs[].when", "runs[].brief"}
    assert GOLD["get"]["live"]["changes"]["keys"] == ["changes"]


def test_the_runlist_of_the_real_runs_lists_both_newest_first(w):
    ctx = saved_ctx(w, SITE_ID)
    body = jbody(call(w, "runlist", ctx))
    ids = [r["id"] for r in body["runs"]]
    assert ids == [DOC_ID, SITE_ID] and body["live"] == SITE_ID          # the saved ctx of this fixture names SITE_ID as its live id
    by = {r["id"]: r for r in body["runs"]}
    assert by[SITE_ID]["status"] == "done" and by[SITE_ID]["output"] == "product" and by[SITE_ID]["when"] == "2026-11-04T10:00:04"      # D840
    assert by[DOC_ID]["output"] == "project" and by[DOC_ID]["brief"].startswith("Check the details of the app in the repo")
    assert by[SITE_ID]["brief"] == rec.BREW_LAB[:160]


def test_the_live_run_reads_running_only_while_it_runs_and_its_process_exists(w):
    ctx = live_ctx(w, w.site)
    assert {r["id"]: r["status"] for r in jbody(call(w, "runlist", ctx))["runs"]}[SITE_ID] == "done"
    snap = {**ctx.snap, "status": "running"}
    running = w.views.RunCtx("live", SITE_ID, ctx.dir, ctx.runs_dir, SITE_ID, w.memory, snap=snap, extras=ctx.extras, alive=True)
    assert {r["id"]: r["status"] for r in jbody(call(w, "runlist", running))["runs"]} == {DOC_ID: "done", SITE_ID: "running"}
    gone = w.views.RunCtx("live", SITE_ID, ctx.dir, ctx.runs_dir, SITE_ID, w.memory, snap=snap, extras=ctx.extras, alive=False)
    assert jbody(call(w, "runlist", gone))["runs"][1]["status"] == "done"
    saved = saved_ctx(w, SITE_ID)
    assert jbody(call(w, "runlist", saved))["runs"][1]["status"] == "done"


def test_the_runlist_of_a_department_with_no_runs_is_empty(w, tmp_path):
    ctx = w.views.RunCtx("idle", None, None, str(tmp_path / "none"), None, w.memory, snap=None)
    assert jbody(call(w, "runlist", ctx)) == {"live": "", "runs": []}
    assert jbody(call(w, "changes", ctx)) == {"changes": []}


def test_the_changes_of_a_run_without_a_change_file_are_empty_and_a_torn_file_reads_as_none(w, tmp_path):
    assert jbody(call(w, "changes", saved_ctx(w, SITE_ID))) == {"changes": []}
    assert jbody(call(w, "changes", idle_ctx(w))) == {"changes": []}
    d = tmp_path / "j2-20261106-120000-dddd"
    d.mkdir()
    ctx = w.views.RunCtx("saved", d.name, str(d), str(tmp_path), None, w.memory)
    for text in ("{not json", '{"a": 1}', "[1, 2]"):
        (d / "change.json").write_text(text)
        assert jbody(call(w, "changes", ctx)) == {"changes": []}
    (d / "change.json").write_text(json.dumps([{"id": "c1", "request": "Add a map", "cycle": 2, "revise": ["a", "b"], "new": ["c"]}, "x"]))
    assert jbody(call(w, "changes", ctx)) == {"changes": [{"id": "c1", "request": "Add a map", "cycle": 2, "revise": 2, "new": 1}]}


def test_the_fixture_runs_give_titles_statuses_and_skip_what_is_not_a_run(w, tmp_path):
    live = write_runs_fixture(tmp_path / "runs")
    ctx = w.views.RunCtx("saved", RUN_DONE, str(tmp_path / "runs" / RUN_DONE), str(tmp_path / "runs"), live, w.memory)
    body = jbody(call(w, "runlist", ctx))
    assert [r["id"] for r in body["runs"]] == [RUN_STOPPED, RUN_DONE]      # newest first; the folder without a chat is skipped
    stopped, done = body["runs"]
    assert (done["title"], done["status"], done["output"]) == ("Brew Lab", "done", "website")
    assert (stopped["title"], stopped["status"], stopped["output"]) == ("A PRD for QuickQueue.", "stopped", "prd")
    assert stopped["brief"] == "Write a PRD for QuickQueue." and stopped["when"] == "2026-11-06T10:15:00"
    assert jbody(call(w, "changes", ctx))["changes"][1] == {"id": "c2", "request": "Warmer colours", "cycle": 3, "revise": 0, "new": 2}


def test_the_stdlib_adapter_serves_runlist_and_changes(w, monkeypatch):
    monkeypatch.setattr(w.j2_server, "RUN", w.doc)
    body = w.server.json("/api/runlist")
    assert body["live"] == DOC_ID and [r["id"] for r in body["runs"]] == [DOC_ID, SITE_ID]
    assert w.server.json(f"/api/runlist?run={SITE_ID}")["runs"] == body["runs"]
    assert w.server.json("/api/changes") == {"changes": []} and w.server.json(f"/api/changes?run={SITE_ID}") == {"changes": []}


# ---- plan_map, activity, catalog, artifacts_groups (J2 sync 4, D140) ------------------------------------------------------------
def test_plan_map_reads_the_folder_and_says_not_found_for_a_run_with_no_plan(w):
    d = str(w.runs_dir / SITE_ID)
    for ctx in (live_ctx(w, w.site), saved_ctx(w, SITE_ID)):
        assert jbody(call(w, "plan_map", ctx)) == w.j2.j2_map.plan_map(d) == {"found": False}, "the recorded scenario has realization off"
    assert jbody(call(w, "plan_map", idle_ctx(w))) == {"found": False}
    assert jbody(call(w, "plan_map", saved_ctx(w, "j2-20200101-000000"))) == {"found": False}


def test_plan_map_of_a_run_with_a_plan_is_the_plan_as_a_map(w, tmp_path):
    d = tmp_path / "runs" / "j2-20261110-100000-aaaa"
    d.mkdir(parents=True)
    plan = {"stages": [{"id": "s1", "thinking": "Make the page", "goal": "A page"}],
            "workflows": [{"name": "Hero", "stage": "s1", "certainty": "operate", "goal": "A hero"}], "certainty_assessment": {"zone": "operate"}}
    (d / "realization.json").write_text(json.dumps({"plan": plan, "stages": {"s1": {"zone": "operate", "confidence": 0.9}}, "plan_confidence": 0.9}))
    (d / "workflows.json").write_text(json.dumps([{"id": "W-1", "name": "Hero", "stage": "s1", "status": "done", "cycle": 1}]))
    (d / "goal.json").write_text(json.dumps({"site_name": "Brew Lab", "statement": "A site."}))
    ctx = w.views.RunCtx("saved", d.name, str(d), str(d.parent), None, w.memory)
    body = jbody(call(w, "plan_map", ctx))
    assert body == w.j2.j2_map.plan_map(str(d)) and body["found"] is True and body["goal"] == "Brew Lab"
    assert [(s["id"], s["workflows"]) for s in body["stages"]] == [("s1", ["W-1"])] and body["workflows"][0]["zone"] == "operate"


def test_activity_is_one_functions_feed_from_the_run_folder(w):
    d = str(w.runs_dir / SITE_ID)
    for ctx in (live_ctx(w, w.site), saved_ctx(w, SITE_ID)):
        body = jbody(call(w, "activity", ctx, who="adaptation"))
        assert body == w.views.j2_agent.activity(d, "adaptation") and body["schema"] == "activity/1" and body["found"] is True
        assert {e["kind"] for e in body["events"]} >= {"msg", "call"} and body["persona"] == "Strategist"
    live = live_ctx(w, w.site)
    assert jbody(call(w, "activity", live, who="nobody"))["found"] is False and jbody(call(w, "activity", live))["found"] is False
    assert jbody(call(w, "activity", idle_ctx(w), who="adaptation")) == {"schema": "activity/1", "who": "adaptation", "found": False, "events": []}


def test_catalog_shows_a_runs_library_folder_only_when_it_is_this_apps_own(w, tmp_path):
    """D475 (library bug 13): the seed's rows name the folder of the machine they were made on (a developer's /tmp/j2-...). J2's catalog_view still
    has them (the seed is vendored data and is not changed); the page's answer says "not recorded" for every folder that is not this app's library."""
    lib = w.views.j2_template_lib
    theirs = [r["library"] for r in lib.catalog_view()["runs"]]
    assert sum(1 for x in theirs if x.startswith("/tmp/j2-")) == 5, "the seed still carries the five temp paths"
    mine = [r["library"] for r in jbody(call(w, "catalog", idle_ctx(w)))["runs"]]
    assert len(mine) == len(theirs) and set(mine) == {"not recorded"}, mine
    assert "/tmp/" not in json.dumps(jbody(call(w, "catalog", idle_ctx(w)))["runs"])
    own = lib.lib_dir()
    assert w.views.own_library(own, own) == own                                            # a run made with this app's library names it
    link = tmp_path / "link-to-the-library"
    link.symlink_to(own, target_is_directory=True)
    assert w.views.own_library(str(link), own) == str(link)                                # the same folder by another path
    for other in ("/tmp/j2-rt-lib", str(tmp_path), "", None, 7, "not recorded", "relative/library"):
        assert w.views.own_library(other, own) == "not recorded", other


def test_catalog_is_the_one_global_library_and_does_not_read_the_run(w):
    body = jbody(call(w, "catalog", idle_ctx(w)))
    assert set(body) == {"schema", "dir", "run_templates", "groups", "runs", "artifacts", "shelf", "library_artifacts"}      # D472
    theirs = w.views.j2_template_lib.catalog_view()
    assert {k: v for k, v in body.items() if k not in ("library_artifacts", "runs", "artifacts")} == {k: v for k, v in theirs.items() if k not in ("runs", "artifacts")}
    assert [{k: v for k, v in a.items() if k not in ("form", "is_program")} for a in body["artifacts"]] == theirs["artifacts"]      # D475, D500: the two keys views adds to a row
    drop = lambda rows: [{k: v for k, v in r.items() if k != "library"} for r in rows]      # noqa: E731  (D475: the library folder is the one value views changes)
    assert drop(body["runs"]) == drop(theirs["runs"])
    assert body["groups"] and body["runs"], "the seed library names the runs that gave it templates"
    assert len(body["run_templates"]) == 1 and {"run_templates", "types"} <= set(body["shelf"]), "sync 6: the run templates and the second shelf (D841: the cut holds one)"
    for ctx in (live_ctx(w, w.site), saved_ctx(w, SITE_ID), saved_ctx(w, "j2-20200101-000000")):
        assert jbody(call(w, "catalog", ctx)) == body


def test_artifacts_groups_are_the_four_groups_of_the_run_and_are_drawn_live_like_the_tree(w, monkeypatch):
    d = str(w.runs_dir / SITE_ID)
    live = jbody(call(w, "artifacts_groups", live_ctx(w, w.site)))
    assert live["schema"] == "artifacts-groups/1" and [g["id"] for g in live["groups"]] == ["plan", "guides", "documents", "records"]      # D841: no page sections
    assert live == jbody(call(w, "artifacts_groups", saved_ctx(w, SITE_ID))) == w.j2.j2_artifacts.groups(d, w.j2.j2_map.build(d))
    assert jbody(call(w, "artifacts_groups", idle_ctx(w))) == w.j2.j2_artifacts.groups(None)
    assert jbody(call(w, "artifacts_groups", saved_ctx(w, "j2-20200101-000000"))) == w.j2.j2_artifacts.groups(None)
    doc = jbody(call(w, "artifacts_groups", saved_ctx(w, DOC_ID)))
    docs = next(g for g in doc["groups"] if g["id"] == "documents")
    assert [r["id"] for r in docs["rows"]] == ["project"] and docs["rows"][0]["views"]["human"] == {"format": "markdown", "file": "project.md"}
    seen, build = [], w.views.j2_map.build
    monkeypatch.setattr(w.views.j2_map, "build", lambda d_, live=None: seen.append(live) or build(d_, None))
    ctx = live_ctx(w, w.site)
    for status, paused, expect in (("running", None, True), ("waiting", None, False), ("waiting", {"kind": "x"}, True)):
        ctx.snap = {**ctx.snap, "status": status, "paused": paused}
        seen.clear()
        call(w, "artifacts_groups", ctx)
        assert (seen[0] is not None) is expect, (status, paused)


def project_run(w, tmp_path, text="## Findings\n\nSomething was found.\n"):
    """A saved run folder of the project output: the first line of its chat names it, and its report is written."""
    d = tmp_path / "runs" / "j2-20261110-100000-pppp"
    d.mkdir(parents=True)
    (d / "chat.jsonl").write_text(json.dumps({"meta": True, "output": "project"}) + "\n" + json.dumps({"id": 1, "who": "user", "text": "Check the repo"}) + "\n")
    (d / "goal.json").write_text(json.dumps({"statement": "Project work"}))
    if text is not None:
        (d / "project.md").write_text(text)
    return d, w.views.RunCtx("saved", d.name, str(d), str(d.parent), None, w.memory)


def test_the_report_of_an_engine_output_is_a_row_of_the_documents_group_and_a_page_of_it(w, tmp_path):
    d, ctx = project_run(w, tmp_path)
    body = jbody(call(w, "artifacts_groups", ctx))
    docs = next(g for g in body["groups"] if g["id"] == "documents")
    assert [r["id"] for r in docs["rows"]] == ["project"]
    row = docs["rows"][0]
    assert (row["kind"], row["name"], row["file"], row["doc_file"], row["nodes"]) == ("document", "Project work report", "project.md", "project.md", [])
    assert row["views"] == {"summary": True, "agent": {"format": "text", "file": "project.md", "schema": None, "model": None, "valid": None},
                            "human": {"format": "markdown", "file": "project.md"}}
    assert body["documents"] == {"project": {"sections": {}, "file": "project.md", "kind": "document"}}
    assert text_of(call(w, "artifact", ctx, name="project.md")).startswith("## Findings"), "the file is served: the tree lists every file of a run folder"
    own = jbody(call(w, "artifacts_groups", live_ctx(w, w.site)))
    assert own == w.j2.j2_artifacts.groups(str(w.runs_dir / SITE_ID), w.j2.j2_map.build(str(w.runs_dir / SITE_ID))), "a website run gets no extra row"


def test_a_project_run_whose_report_is_not_written_yet_has_no_row_and_one_with_its_data_file_has_a_json_tab(w, tmp_path):
    d, ctx = project_run(w, tmp_path, text=None)
    body = jbody(call(w, "artifacts_groups", ctx))
    assert next(g for g in body["groups"] if g["id"] == "documents")["rows"] == [] and body["documents"] == {}
    (d / "project.md").write_text("## Findings\n\nx\n")
    (d / "project.json").write_text(json.dumps({"schema": "agent-views/1", "model": "GenericGuide", "valid": True}))
    row = next(g for g in jbody(call(w, "artifacts_groups", ctx))["groups"] if g["id"] == "documents")["rows"][0]
    assert row["views"]["agent"] == {"format": "json", "file": "project.json", "schema": "agent-views/1", "model": "GenericGuide", "valid": True}


# ---- record, doc and view: the Simple view's records and pages (J2 sync 4) -------------------------------------------------------
def a_part(w, run=None):
    return jbody(call(w, "state", live_ctx(w, run or w.site)))["studio"]["parts"][0]["sec"]


def test_record_is_one_parts_goal_method_output_and_check_live_and_saved(w):
    sec = a_part(w)
    snap = jbody(call(w, "state", live_ctx(w, w.site)))
    for ctx in (live_ctx(w, w.site), saved_ctx(w, SITE_ID)):
        part = jbody(call(w, "record", ctx, sec=sec))
        assert part == w.j2.j2_studio.record(snap, sec) or part["sec"] == sec
        assert part["schema"] == "studio/1" and part["sec"] == sec and {"goal", "method", "output", "check", "history", "person"} <= set(part)
    r = call(w, "record", live_ctx(w, w.site), sec="nothing")
    assert (r.code, json.loads(r.body)) == (404, {"error": "no such part"})
    assert call(w, "record", live_ctx(w, w.site)).code == 404, "no part named"
    assert call(w, "record", idle_ctx(w), sec=sec).code == 404 and call(w, "record", saved_ctx(w, "j2-20200101-000000"), sec=sec).code == 404


def test_record_is_a_whole_deliverables_goal_method_output_and_check(w):
    for run, run_id in ((w.site, SITE_ID),):
        name = jbody(call(w, "artifacts", live_ctx(w, run)))["deliverables"][0]["name"]
        for ctx in (live_ctx(w, run), saved_ctx(w, run_id)):
            rec_ = jbody(call(w, "record", ctx, art=name))
            assert rec_["schema"] == "studio/1" and rec_["name"] == name and {"goal", "method", "output", "check"} <= set(rec_)
            assert {"parts_done", "parts", "items_met", "items"} <= set(rec_["check"])
        assert call(w, "record", live_ctx(w, run), art="nothing").code == 404
    assert call(w, "record", idle_ctx(w), art="site").code == 404


def test_doc_and_view_serve_the_files_the_artifact_list_names_as_readable_pages(w):
    for ctx in (live_ctx(w, w.doc), saved_ctx(w, DOC_ID)):
        page = call(w, "doc", ctx, name="project")
        assert (page.code, page.ctype) == (200, "text/html") and "<h2>Findings</h2>" in page.body
        assert call(w, "view", ctx, name="project.md").body == page.body, "the same file, the same page"
        data = call(w, "view", ctx, name="goal.json").body
        assert data.startswith("<!doctype html>") and "<pre" in data
    for name in deliverable_files(w):      # D840: the deliverable's folder; a page in it is shown as it is, code and data as readable text
        text = (w.runs_dir / SITE_ID / name).read_text(encoding="utf-8")
        shown = call(w, "view", live_ctx(w, w.site), name=name).body
        if name.endswith(".html"):
            assert shown == text, "a page is shown as it is"
        elif not name.endswith(".md"):
            assert "<pre" in shown and html.escape(text) in shown, name
    nothing = "This isn't written yet."
    for ctx, name in ((live_ctx(w, w.doc), "hld"), (live_ctx(w, w.site), "project"), (idle_ctx(w), "project"), (saved_ctx(w, "j2-20200101-000000"), "project")):
        assert nothing in call(w, "doc", ctx, name=name).body, name
    for bad in ("../" + SITE_ID + "/goal.json", "/etc/passwd", "task.json", "", None, "site/../goal.json", "snapshot.json"):
        r = call(w, "view", live_ctx(w, w.site), name=bad)
        assert (r.code, r.ctype) == (200, "text/html") and nothing in r.body and "<pre" not in r.body, bad


@pytest.mark.writes_undeclared_keys      # D622: a hand-made goal.json that holds one planted key, to show the view escapes it
def test_view_shows_an_image_inline_escapes_text_and_renders_markdown(w, tmp_path):
    copy = tmp_path / "runs" / SITE_ID
    shutil.copytree(w.runs_dir / SITE_ID, copy)
    (copy / "site" / "shots").mkdir(parents=True, exist_ok=True)
    (copy / "site" / "shots" / "v1.png").write_bytes(b"\x89PNG\r\n\x1a\nfake")
    (copy / "goal.json").write_text('{"x": "<script>alert(1)</script> & more"}')
    ctx = saved_ctx(w, SITE_ID)
    ctx.dir = str(copy)
    image = call(w, "view", ctx, name="site/shots/v1.png").body
    assert "<img src='data:image/png;base64," in image and "alt='v1.png'" in image and "<script" not in image
    text = call(w, "view", ctx, name="goal.json").body
    assert "&lt;script&gt;alert(1)&lt;/script&gt; &amp; more" in text and "<script>" not in text
    assert set(w.views.IMAGE_TYPES) == {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}
    assert w.views.view_page(None) == "<p style='font:15px system-ui;color:#667;padding:24px'>This isn't written yet.</p>"


# ---- ask and settings, the commands that act (J2 sync 4, D147) --------------------------------------------------------------------
def test_ask_refuses_what_is_not_a_function_in_j2s_words_and_asks_nothing(w):
    cmd = FakeCommands()
    ctx = idle_ctx(w, commands=cmd)
    for who in ("nobody", "", "W-3", "Adaptation", None, 5):
        r = call(w, "ask", ctx, who=who, q="why?")
        assert (r.code, json.loads(r.body)) == (400, {"error": "not a function"}), who
    assert (call(w, "ask", ctx, q="why?").code, cmd.calls) == (400, [])
    assert call(w, "ask", idle_ctx(w), who="adaptation", q="why?").code == 501, "no command object"


def test_ask_passes_the_function_the_question_and_the_run_and_answers_with_what_the_command_gives(w):
    cmd = FakeCommands()
    r = call(w, "ask", idle_ctx(w, commands=cmd), who="audit", q="  Why?  ", run=SITE_ID)
    assert (r.code, r.ctype) == (200, "application/json")
    assert json.loads(r.body) == {"who": "audit", "answer": "about   Why?  ", "from": "records", "run": SITE_ID}
    assert cmd.calls == [("ask", "audit", "  Why?  ", SITE_ID)], "the command collapses the white space, the view does not"
    call(w, "ask", idle_ctx(w, commands=cmd), who="validator", q=None)
    assert cmd.calls[-1] == ("ask", "validator", None, ""), "an empty run is the run the page shows"


def test_ask_takes_a_question_as_long_as_a_note_and_refuses_a_longer_one(w):
    cmd = FakeCommands()
    ctx = idle_ctx(w, commands=cmd)
    assert w.views.ASK_CHARS == 2000
    assert call(w, "ask", ctx, who="audit", q=" " + "x" * 2000 + " ").code == 200
    r = call(w, "ask", ctx, who="audit", q="x" * 2001)
    assert (r.code, json.loads(r.body)) == (400, {"error": "question too long"}) and len(cmd.calls) == 1


def test_a_chat_that_is_busy_is_409_busy(w):
    ctx = idle_ctx(w, commands=FakeCommands(ask_error=w.views.AskBusy("busy")))
    r = call(w, "ask", ctx, who="audit", q="why?")
    assert (r.code, json.loads(r.body)) == (409, {"error": "busy"})


def test_ask_does_not_hide_a_bug_of_the_command_as_a_busy_answer(w):
    ctx = idle_ctx(w, commands=FakeCommands(ask_error=RuntimeError("boom")))
    with pytest.raises(RuntimeError):
        call(w, "ask", ctx, who="audit", q="why?")


def test_settings_sets_the_switch_or_reads_it_and_answers_in_j2s_shape(w):
    cmd = FakeCommands()
    ctx = idle_ctx(w, commands=cmd)
    assert jbody(call(w, "settings", ctx, decide_for_me=True)) == {"ok": True, "decide_for_me": True}
    assert jbody(call(w, "settings", ctx)) == {"ok": True, "decide_for_me": True}, "no key: nothing changes, the switch is read"
    assert jbody(call(w, "settings", ctx, decide_for_me=False)) == {"ok": True, "decide_for_me": False}
    assert jbody(call(w, "settings", ctx, other=1)) == {"ok": True, "decide_for_me": False}
    assert jbody(call(w, "settings", ctx, decide_for_me=1))["decide_for_me"] is True and jbody(call(w, "settings", ctx, decide_for_me=0))["decide_for_me"] is False
    assert cmd.calls == [("settings", True), ("settings", None), ("settings", False), ("settings", None), ("settings", True), ("settings", False)]
    assert call(w, "settings", idle_ctx(w), decide_for_me=True).code == 501


# ---- the library is the data folder's, read per call (the server never sets J2_LIBRARY_DIR) ---------------------------------------
def test_the_library_views_point_j2_at_the_contexts_library_for_one_call_and_put_the_environment_back(w, tmp_path, monkeypatch):
    shutil.copytree(REPO / "tests" / "engine" / "fixtures" / "library_d841", tmp_path / "data-library")
    ctx = idle_ctx(w, library=str(tmp_path / "data-library"))
    monkeypatch.delenv("J2_LIBRARY_DIR")                                    # the server process has none
    seed_runs = jbody(call(w, "catalog", ctx))["runs"]
    assert len(seed_runs) == 11 and jbody(call(w, "catalog", ctx))["dir"] == str(tmp_path / "data-library")
    assert os.environ.get("J2_LIBRARY_DIR") is None, "put back: it was not set"
    monkeypatch.setenv("J2_LIBRARY_DIR", str(w.base / "library"))
    special = [t for sections in jbody(call(w, "library", ctx))["groups"].values() for slot in sections.values()
               for t in slot["templates"] if t.get("kind") != "generic"]
    assert special and os.environ["J2_LIBRARY_DIR"] == str(w.base / "library"), "put back: it was another folder"
    plain = jbody(call(w, "library", idle_ctx(w)))                          # no library given: J2's own resolution, here the fixture's folder
    assert jbody(call(w, "library", idle_ctx(w, library=str(w.base / "library")))) == plain


def test_a_data_folder_without_a_library_shows_no_specialised_template_and_the_views_still_answer(w, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_LIBRARY_DIR")
    ctx = idle_ctx(w, library=str(tmp_path / "no-library-here"))
    groups = jbody(call(w, "library", ctx))["groups"]
    assert not [t for sections in groups.values() for slot in sections.values() for t in slot["templates"] if t.get("kind") != "generic"]
    assert jbody(call(w, "catalog", ctx))["runs"] == []
    assert call(w, "library_item", ctx, artifact="prd", section="goals", slug="nothing", version="v1").code == 404
    assert jbody(call(w, "run_templates", ctx)) == {"decisions": [], "library_on": False}


# ---- J2 sync 6: the run template views and the team's runs folder (D183, D184) -------------------------------------------------
def seen_env(monkeypatch, w, *names):
    """Replace the three J2 readers the views call with spies that record the environment they were called under."""
    seen = []

    def spy(label, answer):
        def fn(*args, **kw):
            seen.append((label, {n: os.environ.get(n) for n in names}))
            return answer
        return fn
    return seen, spy


def test_the_library_views_also_point_j2s_runs_folder_at_the_asking_teams_runs_and_put_it_back(w, tmp_path, monkeypatch):
    lib, runs = tmp_path / "data-library", tmp_path / "team-a" / "runs"
    seen, spy = seen_env(monkeypatch, w, "J2_LIBRARY_DIR", "J2_RUNS_DIR")
    monkeypatch.setattr(w.views.j2_template_lib, "catalog_view", spy("catalog", {"artifacts": []}))
    monkeypatch.setenv("J2_RUNS_DIR", "elsewhere")
    ctx = w.views.RunCtx("idle", None, None, str(runs), None, w.memory, snap={}, library=str(lib))
    assert jbody(call(w, "catalog", ctx)) == {"artifacts": [], "library_artifacts": []}      # D472: the shared library's outputs too
    assert seen == [("catalog", {"J2_LIBRARY_DIR": str(lib), "J2_RUNS_DIR": str(runs)})]
    assert os.environ["J2_RUNS_DIR"] == "elsewhere", "put back: it was another folder"
    monkeypatch.delenv("J2_RUNS_DIR")
    call(w, "catalog", ctx)
    assert "J2_RUNS_DIR" not in os.environ, "put back: it was not set"
    seen.clear()
    call(w, "catalog", w.views.RunCtx("idle", None, None, str(runs), None, w.memory, snap={}))
    assert seen[0][1]["J2_RUNS_DIR"] is None, "no library given (the stdlib adapter): J2's own resolution of both, nothing is set"


def test_two_teams_asking_in_turn_each_see_their_own_runs_and_neither_leaks_into_the_other(w, tmp_path, monkeypatch):
    seen, spy = seen_env(monkeypatch, w, "J2_RUNS_DIR")
    monkeypatch.setattr(w.views.j2_template_lib, "catalog_view", spy("catalog", {}))
    for team in ("a", "b", "a"):
        call(w, "catalog", w.views.RunCtx("idle", None, None, str(tmp_path / team / "runs"), None, w.memory, snap={}, library=str(tmp_path / "lib")))
    assert [e["J2_RUNS_DIR"] for _, e in seen] == [str(tmp_path / t / "runs") for t in "aba"]


def test_run_template_answers_the_view_read_only_and_never_enabled(w, tmp_path, monkeypatch):
    """D841: no run starts from a run template, so `enabled` is False whatever the environment holds."""
    seen, spy = seen_env(monkeypatch, w, "J2_LIBRARY_DIR")
    row = {"schema": "run-template/1", "id": "thread-boutique-website", "workflows": []}
    monkeypatch.setattr(w.views.j2_template_lib, "run_template_view", spy("view", dict(row)), raising=False)
    ctx = w.views.RunCtx("idle", None, None, str(w.runs_dir), None, w.memory, snap={}, library=str(tmp_path / "lib"))
    for env in ({}, {"J2_RUN_TEMPLATES": "1", "J2_AUTO_REUSE": "1"}):
        for key in ("J2_RUN_TEMPLATES", "J2_AUTO_REUSE"):
            monkeypatch.delenv(key, raising=False)
        for key, value in env.items():
            monkeypatch.setenv(key, value)
        assert jbody(call(w, "run_template", ctx, id="thread-boutique-website")) == {**row, "enabled": False}, env
    assert seen[0] == ("view", {"J2_LIBRARY_DIR": str(tmp_path / "lib")}), "read under the library of the data folder"
    assert not hasattr(w.views.RunCtx("idle", None, None, "", None, w.memory), "run_templates_on")


@pytest.mark.parametrize("tid", ["", "Thread", "a b", "a/b", "../x", "a_b", "a.b", "é", "x" * 90 + "!"])
def test_run_template_refuses_an_id_that_is_not_lowercase_letters_digits_and_hyphens_without_asking_j2(w, monkeypatch, tid):
    monkeypatch.setattr(w.views.j2_template_lib, "run_template_view", lambda t: pytest.fail("J2 was asked for " + t), raising=False)
    r = call(w, "run_template", idle_ctx(w), id=tid)
    assert (r.code, json.loads(r.body)) == (404, {"error": "no such run template"})
    assert call(w, "run_template", idle_ctx(w)).code == 404, "no id at all"


def test_run_template_of_an_unknown_id_is_404_and_a_non_string_id_is_too(w, monkeypatch):
    monkeypatch.setattr(w.views.j2_template_lib, "run_template_view", lambda t: None, raising=False)
    for tid in ("nothing-here", ["a"], 5):
        r = call(w, "run_template", idle_ctx(w), id=tid)
        assert (r.code, json.loads(r.body)) == (404, {"error": "no such run template"}), tid


def test_run_templates_adds_the_run_template_and_the_reuse_rows_only_for_a_run_that_has_one(w, monkeypatch):
    lib = w.views.j2_template_lib
    rows = [{"template": "t", "version": 1, "source": "from library"}]
    monkeypatch.setattr(lib, "run_templates", lambda d: list(rows))
    monkeypatch.setattr(lib, "run_template_use", lambda d: None, raising=False)
    monkeypatch.setattr(lib, "reuse_rows", lambda decs, run_dir=None: pytest.fail("rows are widened only for a run template"), raising=False)
    ctx = live_ctx(w, w.site)
    on = (w.runs_dir / SITE_ID / "templates.json").is_file()      # D805: whether the library was on for the run is said beside the rows
    assert jbody(call(w, "run_templates", ctx)) == {"decisions": rows, "library_on": on}, "no run template: J2's answer as before"
    use = {"id": "thread-boutique-website", "name": "Thread", "selected": 5, "of": 5}
    monkeypatch.setattr(lib, "run_template_use", lambda d: dict(use), raising=False)
    monkeypatch.setattr(lib, "reuse_rows", lambda decs, run_dir=None: [{**d, "group": "website", "kind_shown": "reused"} for d in decs], raising=False)
    assert jbody(call(w, "run_templates", ctx)) == {"decisions": [{**rows[0], "group": "website", "kind_shown": "reused"}], "library_on": on, "run_template": use}
    monkeypatch.setattr(lib, "run_templates", lambda d: [])
    monkeypatch.setattr(lib, "run_template_use", lambda d: pytest.fail("a run without decisions has no use"), raising=False)
    assert jbody(call(w, "run_templates", ctx)) == {"decisions": [], "library_on": on}
    assert jbody(call(w, "run_templates", idle_ctx(w))) == {"decisions": [], "library_on": False}


def test_the_stdlib_adapter_routes_run_template_and_its_say_reads_no_template(w, monkeypatch):
    assert w.j2_server.route("/api/run-template") == ("run_template", {})
    said = []
    fresh = w.j2.J2Run(run_dir=w.base / "runs" / "j2-unused")
    monkeypatch.setattr(fresh, "user_says", lambda text: said.append(("say", text)) or True)
    monkeypatch.setattr(w.j2_server, "RUN", fresh)
    assert w.server.ask("POST", "/api/say", {"text": "one", "template": "a-b", "workflows": "W-1,W-2"})[0] == 200
    assert w.server.ask("POST", "/api/say", {"text": "two"})[0] == 200
    assert w.server.ask("POST", "/api/say", {"text": "three", "template": "Bad"})[0] == 200, "D841: a template in the body is not read"
    assert said == [("say", "one"), ("say", "two"), ("say", "three")]


def test_the_artifacts_shelf_of_a_team_lists_its_own_finished_runs_and_no_other_teams(w, tmp_path, monkeypatch):
    """D184: two teams over one global library. Team A holds the two finished runs of the fixture, team B none; each sees only its own, and the
    templates, the run templates and the `runs` rows of the index are the same for both."""
    lib = tmp_path / "data-library"
    shutil.copytree(REPO / "tests" / "engine" / "fixtures" / "library_d841", lib)
    monkeypatch.delenv("J2_LIBRARY_DIR")
    monkeypatch.delenv("J2_RUNS_DIR")
    team_b_runs = tmp_path / "team-b" / "runs"
    team_b_runs.mkdir(parents=True)
    ask = lambda runs: jbody(call(w, "catalog", w.views.RunCtx("idle", None, None, str(runs), None, w.memory, snap={}, library=str(lib))))
    a, b = ask(w.runs_dir), ask(team_b_runs)
    mine = {x["id"] for x in a["artifacts"]}
    assert len(mine) == 2, "team A's two finished runs are on its shelf"
    assert b["artifacts"] == [], "team B has no finished run: its shelf is empty, not team A's"
    assert {k: a[k] for k in ("groups", "run_templates", "runs")} == {k: b[k] for k in ("groups", "run_templates", "runs")}, "the library is one"
    assert [t["type"] for t in a["shelf"]["types"]] == [t["type"] for t in b["shelf"]["types"]] and a["shelf"]["schema"] == b["shelf"]["schema"]

    assert "J2_RUNS_DIR" not in os.environ and "J2_LIBRARY_DIR" not in os.environ, "both put back"
    assert ask(w.runs_dir)["artifacts"] == a["artifacts"], "asking again, after the other team, gives the first answer"


def test_the_run_template_view_reads_a_saved_run_template_through_the_real_j2(w, tmp_path, monkeypatch):
    lib = tmp_path / "data-library"
    shutil.copytree(REPO / "tests" / "engine" / "fixtures" / "library_d841", lib)      # D841: a cut of the seed library, which went
    monkeypatch.delenv("J2_LIBRARY_DIR")
    assert sorted(p.name for p in (lib / "run-templates").iterdir()) == ["thread-boutique-website"]
    ctx = w.views.RunCtx("idle", None, None, str(w.runs_dir), None, w.memory, snap={}, library=str(lib))
    got = jbody(call(w, "run_template", ctx, id="thread-boutique-website"))
    assert got["enabled"] is False and got["id"] == "thread-boutique-website" and len(got["workflows"]) == 5 and all("ref" in x for x in got["workflows"])
    assert got["stage_labels"] and isinstance(got["used_by"], list)
    assert call(w, "run_template", ctx, id="no-such-template").code == 404


def test_the_asking_cap_of_a_question_is_the_note_cap_of_the_orchestrator(w):
    from sutra_app.orchestrator.agent_sessions import NOTE_CHARS
    assert w.views.ASK_CHARS == NOTE_CHARS, "the engine cannot import the orchestrator, so the one copy is pinned here (D188 R-1)"


# ---- the stdlib adapter serves the new routes, and answers a question from the records only --------------------------------------
def test_the_stdlib_adapter_serves_the_new_routes(w, monkeypatch):
    monkeypatch.setattr(w.j2_server, "RUN", w.site)
    srv = w.server
    assert srv.json("/api/plan-map") == {"found": False} and srv.json("/api/activity?who=adaptation")["found"] is True
    assert srv.json("/api/catalog")["schema"] == w.views.j2_template_lib.SCHEMA
    assert [g["id"] for g in srv.json("/api/artifacts/groups")["groups"]] == ["plan", "guides", "documents", "records"]
    sec = srv.json("/api/state")["studio"]["parts"][0]["sec"]
    assert srv.json(f"/api/record?sec={sec}")["sec"] == sec and srv.ask("GET", "/api/record?sec=nothing")[0] == 404
    status, ctype, body = srv.ask("GET", "/view?name=site/v1.html")
    assert (status, ctype.split(";")[0]) == (200, "text/html") and body == w.site.sites[0].encode("utf-8") or status == 200
    assert b"isn't written yet" in srv.ask("GET", "/doc/prd")[2]
    # J2's /library is the page, which this adapter has only when J2's page files are found (an extraction named by SUTRA_J2_CHECKOUT has them)
    assert srv.ask("GET", "/library")[0] == (200 if os.environ.get("SUTRA_J2_CHECKOUT") else 404)


def test_the_stdlib_adapter_answers_a_question_from_the_records_and_never_asks_a_model(w, monkeypatch):
    monkeypatch.setattr(w.j2_server, "RUN", w.site)
    got = json.loads(w.server.ask("POST", "/api/ask", {"who": "adaptation", "q": "Why did you plan the work this way?"})[2])
    assert set(got) == {"who", "answer", "from"} and got["from"] == "records" and got["answer"]
    named = json.loads(w.server.ask("POST", "/api/ask", {"who": "adaptation", "q": "plan", "run": SITE_ID})[2])
    assert named["from"] == "records"
    assert json.loads(w.server.ask("POST", "/api/ask", {"who": "adaptation", "q": "plan", "run": "j2-20200101-000000"})[2])["answer"] == \
        "This run recorded nothing for Strategist."
    assert w.server.ask("POST", "/api/ask", {"who": "nobody", "q": "?"}) == (400, "application/json; charset=utf-8", b'{"error": "not a function"}')
    calls = []
    monkeypatch.setattr(w.j2.llm, "ask", lambda *a, **k: calls.append(a) or "never")
    w.server.ask("POST", "/api/ask", {"who": "adaptation", "q": "why"})
    assert calls == [], "no model is called for an answer on this adapter"


def test_no_path_of_the_engine_api_calls_llm_ask_for_an_answer():
    import ast
    for rel in ("views.py", "j2_server.py", "api/commands.py"):
        tree = ast.parse((REPO / "sutra_app" / "engine" / rel).read_text(encoding="utf-8"))
        bad = [n.lineno for n in ast.walk(tree) if isinstance(n, ast.Attribute) and n.attr == "ask"
               and isinstance(n.value, ast.Name) and n.value.id == "llm"]
        assert bad == [], f"{rel} calls llm.ask on line {bad}: an answer is a turn of the function's own session or the records (R2)"


def test_the_stdlib_adapter_sets_and_reads_the_switch_of_its_run(w, monkeypatch):
    fresh = w.j2.J2Run()
    monkeypatch.setattr(w.j2_server, "RUN", fresh)
    post = lambda body: json.loads(w.server.ask("POST", "/api/settings", body)[2])           # noqa: E731
    assert post({}) == {"ok": True, "decide_for_me": False}
    assert post({"decide_for_me": True}) == {"ok": True, "decide_for_me": True} and fresh.auto is True
    assert post({}) == {"ok": True, "decide_for_me": True}
    assert post({"decide_for_me": False}) == {"ok": True, "decide_for_me": False} and fresh.auto is False
    assert w.server.json("/api/state")["decide_for_me"] is False


# ---- J2 sync 5: /api/timing, a run with no type, the data's types (D167, D168) -------------------------------------------------------------
def test_timing_is_a_saved_runs_timing_json_else_rebuilt_from_its_calls_else_404(w, tmp_path):
    d = tmp_path / "runs" / "j2-20261104-100000-aaaa"
    d.mkdir(parents=True)
    ctx = w.views.RunCtx("saved", d.name, str(d), str(tmp_path / "runs"), d.name, w.memory)
    got = call(w, "timing", ctx)
    assert (got.code, json.loads(got.body)) == (404, {"error": "no timing"})
    (d / "timing.json").write_text(json.dumps({"total_s": 3, "steps": []}), encoding="utf-8")
    got = call(w, "timing", ctx)
    assert (got.code, json.loads(got.body)) == (200, {"total_s": 3, "steps": []})
    missing = w.views.RunCtx("saved", "j2-nope", None, str(tmp_path / "runs"), d.name, w.memory)
    assert call(w, "timing", missing).code == 404
    assert call(w, "timing", idle_ctx(w)).code == 404


def test_the_empty_live_state_has_no_type_and_a_run_with_no_type_publishes_null(w):
    assert w.views.EMPTY_LIVE["output"] is None and w.views.EMPTY_LIVE["out_label"] is None and w.views.EMPTY_LIVE["doc"] is False
    run = w.j2.J2Run()
    assert run.output is None and run.out is None
    snap, live = w.views.live_state(run)
    assert (live["output"], live["out_label"], live["doc"]) == (None, None, False)
    json.dumps(snap), json.dumps(live)


def test_refs_and_file_read_the_data_so_a_registered_type_and_a_new_one_are_in_them(w):
    body = jbody(call(w, "refs", idle_ctx(w)))
    assert "PJ-1" in body["rubric"] and "PJ1" in body["conditions"], "the project type (host-registered) is in the refs"
    assert call(w, "file", idle_ctx(w), name="project.md").code == 404, "no type: no file of its own, no crash"


def test_d452_artifacts_list_an_old_real_run_row_and_a_new_one(w):
    """AC-23, NFR-6: a row written before D452 (approved false, a filled dry_run, offline) and a row without them both read
    without error; the projection the page shows carries `approved` only for the old row that has it (E31, review R1-6)."""
    d = w.base / "runs-d452" / SITE_ID
    shutil.copytree(w.site.dir, d)
    old = {"type": "real_run", "workflow": "W-1", "command": ["python3", "s.py"], "folder": "/made/up", "reads": [], "code": "abc123",
           "approved": False, "answer_msg": 7, "ran": False, "exit": None, "evidence": "not run: the Requester chose Don't run",
           "dry_run": {"ran": True, "exit": 0, "created": ["a.txt"], "changed": [], "deleted": []},
           "offline": {"command": ["python3", "s.py", "--offline"], "same_files": True}, "t": "2026-11-20T10:00:00", "by": "code"}
    new = {"type": "real_run", "workflow": "W-2", "command": ["python3", "s.py"], "folder": "/made/up", "reads": [], "ran": True,
           "exit": 0, "evidence": "python3 s.py exited 0 without a sandbox (done)", "t": "2026-11-26T10:00:00", "by": "code"}
    with open(d / "receipts.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(old) + "\n" + json.dumps(new) + "\n")
    for view in ("artifacts", "artifacts_groups"):      # both answer with the old row in the file
        assert jbody(call(w, view, saved_ctx(w, SITE_ID, folder="runs-d452")))
    got = w.j2.j2_artifacts._deliverable_extras(str(d))["real_runs"]      # what a deliverable row of /api/artifacts/groups carries
    assert [r["workflow"] for r in got] == ["W-1", "W-2"] and got[0]["approved"] is False and "approved" not in got[1], got
    assert got[1]["ran"] is True and got[0]["evidence"].startswith("not run")
