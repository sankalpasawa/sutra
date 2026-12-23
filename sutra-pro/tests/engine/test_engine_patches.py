"""The patches of the vendored J2 (work package E1, engine design 3.4): P2 role-file folder, P3 explicit run folder and id,
P4 non-blocking user_says and apply_override, P5 explicit-path memory and saved-run functions, P7 tagged model calls,
P8 hooks, P9 the system addendum, P14 `single` with no type, P16 Decide for me's settings file, P17 the local type store and
P18 host type registration (sync 5), and since sync 6 P19 (the reviewer switch) and the P7, P8 and P9 anchors at the new pin. J2 runs in mock mode with its Chrome checks faked (as J2's own `--fast` flow does), so a
whole Brew Lab run takes about a tenth of a second. P1 (imports) and P10 (the library lock) are in test_engine_vendor.py and
test_engine_library_lock.py, P11 (rehydrate) in test_engine_rehydrate.py."""
import contextlib
import copy
import hashlib
import importlib
import itertools
import math
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from test_sandbox_runtime import needs_bundled_srt      # D462: the real-srt tests run the bundled srt

ENGINE = "sutra_app.engine"
J2_MODULES = ("j2", "j2_agent", "j2_agent_models", "j2_agent_views", "j2_artifact_models", "j2_artifacts", "j2_board", "j2_change",
              "j2_check", "j2_map", "j2_realization", "j2_rules", "j2_schema", "j2_send", "j2_story", "j2_studio", "j2_template_lib",
              "j2_types", "rehydrate")
BREW_LAB = ("A one-page website for Brew Lab, a small specialty coffee shop in Indiranagar, Bengaluru. Visitors should "
            "see the menu with prices, the opening hours, and where to find us, and be able to pre-order a coffee for "
            "pickup. It should feel warm and modern and work well on a phone. Include a section about our beans and the "
            "farms they come from, and a simple loyalty-card explainer (buy 9, get the 10th free).")
VAGUE = ["a website for my cafe",
         "It's called Little Fig, in Koramangala, Bengaluru. Visitors should see our menu with prices, opening hours and "
         "where to find us. Cozy and simple, and it must work on phones.",
         "Option 2: skip the stories, keep the reserve for fixes."]
BASE_RUN = "j2-20261104-100004-7f3a"


# ---- a fresh import of the vendored J2 (it reads its flags and paths when it is imported) ----------------------------
def fake_check(j2_check, html):
    """J2's --fast stub: the render check without a browser (static checks, no overflow, no script errors)."""
    st = j2_check.static_checks(html)
    return {"available": True, **st, "phone": {"width": 360, "overflow_px": 0}, "desktop": {"width": 1280, "overflow_px": 0},
            "js_errors": [], "design": {}, "form_results": [{"index": i + 1, "has_submit": True, "submitted": True, "invalid": [],
                                                           "errors_during": [], "ok": True} for i in range(st["forms"])]}


@contextlib.contextmanager
def fresh_j2(base: Path, **env):
    """Import the vendored J2 anew in mock mode with its paths under `base` and extra environment variables `env`; put the
    modules (and the environment) back afterwards."""
    from sutra_app.engine import llm
    package = importlib.import_module(ENGINE)
    # a submodule is found twice: in sys.modules and as an attribute of the package (`from . import x` trusts the attribute)
    saved = {name: (sys.modules.pop(f"{ENGINE}.{name}", None), package.__dict__.pop(name, None)) for name in J2_MODULES}
    with pytest.MonkeyPatch.context() as mp:
        for name in list(os.environ):
            if name.startswith(("J2_", "STUDIO_")):
                mp.delenv(name)
        for key, value in {"STUDIO_MOCK": "1", "J2_MEMORY": "0", "J2_REALIZATION": "0", "J2_MEMORY_FILE": str(base / "lessons.jsonl"),
                           "J2_PLAYBOOK_FILE": str(base / "playbooks.jsonl"), "J2_RUNS_DIR": str(base / "runs"),
                           "J2_LIBRARY_DIR": str(base / "library"), **env}.items():
            mp.setenv(key, str(value))
        mp.setattr(llm, "MOCK", True)               # J2 reads llm.MOCK when it is imported
        try:
            mod = importlib.import_module(f"{ENGINE}.j2")
            mod.j2_check.find_chrome = lambda: None
            mod.j2_check.tap_targets = lambda html, selector, min_px=44: {"available": True, "roots": 1, "checked": 0,
                                                                          "small_count": 0, "small": []}
            mod.j2_check.check = lambda html: fake_check(mod.j2_check, html)
            yield mod
        finally:
            for name, (old, attr) in saved.items():
                sys.modules.pop(f"{ENGINE}.{name}", None)
                package.__dict__.pop(name, None)
                if old is not None:
                    sys.modules[f"{ENGINE}.{name}"] = old
                if attr is not None:
                    package.__dict__[name] = attr


@pytest.fixture(scope="module")
def j2(tmp_path_factory):
    with fresh_j2(tmp_path_factory.mktemp("j2-env")) as mod:
        yield mod


@pytest.fixture(autouse=True)
def mock_mode(llm_reset):
    llm_reset.configure(mock=True)
    return llm_reset


@pytest.fixture
def make_run(j2, tmp_path):
    counter = itertools.count(1)

    def make(**kw):
        return j2.J2Run(run_dir=tmp_path / "runs" / f"j2-20261104-1000{next(counter):02d}-7f3a", **kw)
    return make


def say(run, text, timeout=60.0):
    assert run.user_says(text) is True
    deadline = time.time() + timeout
    while run.status != "waiting" or run.lock.locked():      # "waiting" is set before the run's thread lets its lock go: an answer sent between is refused
        assert time.time() < deadline, "the run did not stop"
        time.sleep(0.003)


@pytest.fixture(autouse=True)
def no_dry_run(request, monkeypatch):
    """D502 (P80): every test of this file predates the real-data dry run and is about what comes after it (the real run, its record,
    its receipt), so the dry run is switched off here; it has its own tests (test_real_data_dry_run.py). A test that never loads J2
    is left alone."""
    if "j2ft" in request.fixturenames or "j2env" in request.fixturenames:
        mod = request.getfixturevalue("j2env" if "j2env" in request.fixturenames else "j2ft")
        monkeypatch.setattr(mod.J2Run, "_real_data_held", lambda self, w, r: False)


def hooks_module():
    from sutra_app.engine import hooks
    return hooks


def recorder(run_getter=None):
    hooks = hooks_module()

    class Recorder(hooks.NullHooks):
        """Keeps every hook call as (name, *args)."""

        def __init__(self):
            self.calls, self.run, self.addendum = [], None, ""

        def run_status(self, snap):
            self.calls.append(("run_status", snap))

        def turn_started(self, t):
            self.calls.append(("turn_started", t))

        def turn_finished(self, t, o):
            self.calls.append(("turn_finished", t, o))

        def call_finished(self, c):
            self.calls.append(("call_finished", c))

        def message_posted(self, m, questions=None):
            self.calls.append(("message_posted", m, questions, bool(self.run and self.run.paused)))

        def record_saved(self, name, data):
            self.calls.append(("record_saved", name, data))
            return []

        def run_error(self, code, message):
            self.calls.append(("run_error", code, message))

        def system_addendum(self, fn):
            self.calls.append(("system_addendum", fn))
            return self.addendum

        def of(self, name):
            return [c[1:] for c in self.calls if c[0] == name]
    return Recorder()


def captured_port():
    """A ScriptedPort that remembers every request."""
    from sutra_app.engine.llm import ScriptedPort

    class Capture(ScriptedPort):
        def __init__(self):
            super().__init__()
            self.requests = []

        def complete(self, req, on_progress=None):
            self.requests.append(req)
            return super().complete(req, on_progress)
    return Capture()


def base_tag():
    from sutra_app.engine.port import CallTag
    return CallTag(run_id=BASE_RUN, dept_id="web", task_id="tsk_a1b2c3d4e5f6")


def with_timeout(fn, seconds=3.0):
    """fn() on a thread: (finished, result). A patch that blocks must fail a test, not hang it."""
    box = {}
    thread = threading.Thread(target=lambda: box.setdefault("v", fn()), daemon=True)
    thread.start()
    thread.join(seconds)
    return (not thread.is_alive()), box.get("v")


# ---- the runs --------------------------------------------------------------------------------------------------------
def test_a_mock_brew_lab_run_reaches_done_in_process(j2, make_run):
    run = make_run()
    say(run, BREW_LAB)
    assert run.outcome.startswith("Done: the site is workable"), run.outcome
    summary = json.loads((Path(run.dir) / "summary.json").read_text())
    assert summary["status"] == "done" and summary["mock"] is True
    assert len(run.workflows) >= 4 and run.sites and run.calls >= 20
    assert (Path(run.dir) / "calls.jsonl").is_file() and (Path(run.dir) / "chat.jsonl").is_file()


# ---- P3: the host names the run folder and id --------------------------------------------------------------------
def test_p3_the_host_names_the_run_folder_and_id(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / BASE_RUN, run_id="host-id")
    assert run.dir == str(tmp_path / "runs" / BASE_RUN) and run.run_id == "host-id"
    assert not (tmp_path / "runs").exists(), "constructing a run writes nothing"


def test_p3_without_an_id_the_run_id_is_the_folder_name_without_j2(j2, tmp_path):
    assert j2.J2Run(run_dir=tmp_path / BASE_RUN).run_id == BASE_RUN[3:]


def test_p3_an_id_without_a_folder_is_refused(j2):
    with pytest.raises(ValueError, match="run_id needs run_dir"):
        j2.J2Run(run_id="host-id")


def test_p3_a_relative_folder_is_made_absolute(j2, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert j2.J2Run(run_dir="runs/j2-x").dir == str(tmp_path / "runs" / "j2-x")


def test_p3_without_arguments_j2_makes_its_timestamp_folder_and_has_no_hooks(j2):
    run = j2.J2Run()
    assert os.path.dirname(run.dir) == j2.RUNS_DIR and os.path.basename(run.dir).startswith("j2-")
    assert run.run_id == os.path.basename(run.dir)[3:]
    assert type(run.hooks) is hooks_module().NullHooks


def test_p3_only_the_first_reset_takes_the_hosts_folder(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / BASE_RUN)
    run.reset()
    assert os.path.dirname(run.dir) == j2.RUNS_DIR, "a later reset is J2's own: a new timestamp folder"


# ---- P4: user_says and apply_override never wait for the run --------------------------------------------------------
def test_p4_user_says_returns_false_at_once_while_the_run_holds_the_lock(j2, make_run):
    run = make_run()
    run.lock.acquire()
    try:
        started = time.time()
        done, result = with_timeout(lambda: run.user_says("hello"))
        assert done and result is False and time.time() - started < 1.0
        assert run.chat == [] and run.status == "idle", "a refused line posts nothing and starts nothing"
    finally:
        run.lock.release()


def test_p4_user_says_is_false_while_running_and_releases_the_lock(j2, make_run):
    run = make_run()
    run.status = "running"
    assert run.user_says("hello") is False
    assert run.lock.acquire(blocking=False), "the lock is free again"
    run.lock.release()


def test_p4_a_normal_message_still_starts_the_run_and_frees_the_lock(j2, make_run):
    run = make_run()
    say(run, BREW_LAB)
    assert run.lock.acquire(blocking=False)
    run.lock.release()


def test_p4_apply_override_applies_the_command_without_a_key(j2, make_run):
    run = make_run()
    say(run, BREW_LAB)
    before = run.budget
    assert run.apply_override("budget +5") is True
    assert run.budget == before + 5 and run.raises[-1]["override"] is True
    note = run.chat[-1]
    assert note["who"] == "system" and note["text"].startswith("Owner override applied: budget +5") and note["override"]


def test_p4_apply_override_ship_and_a_bad_command(j2, make_run):
    run = make_run()
    say(run, BREW_LAB)
    assert run.apply_override("what") is True
    assert run.chat[-1]["text"].startswith("Owner override not applied")
    assert run.apply_override("ship") is True and run.chat[-1]["text"].startswith("Owner override applied: ship")


def test_p4_apply_override_is_false_while_locked_or_running(j2, make_run):
    run = make_run()
    run.lock.acquire()
    try:
        done, result = with_timeout(lambda: run.apply_override("budget +5"))
        assert done and result is False
    finally:
        run.lock.release()
    run.status = "running"
    assert run.apply_override("budget +5") is False and run.budget == j2.BUDGET


def test_p4_the_override_key_in_the_environment_is_still_j2s_own(j2, make_run, monkeypatch):
    run = make_run()
    say(run, BREW_LAB)
    monkeypatch.setenv("J2_OVERRIDE_KEY", "sesame")
    before, n = run.budget, len(run.chat)
    assert run.user_says("sesame budget +3") is True
    assert run.budget == before + 3 and len(run.chat) == n + 1, "the key is never posted"


# ---- P5: explicit paths, the old constants as defaults --------------------------------------------------------------
def test_p5_lessons_and_playbooks_take_a_path(j2, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_MEMORY", "1")
    lessons, playbooks = tmp_path / "other" / "lessons.jsonl", tmp_path / "other" / "playbooks.jsonl"
    j2.save_lesson({"id": "L-1", "fix": "a"}, lessons)
    j2.save_lesson({"id": "L-2", "fix": "b"}, lessons)
    assert [x["id"] for x in j2.load_lessons(lessons)] == ["L-1", "L-2"] and j2.load_lessons() == []
    assert j2.load_lessons(tmp_path / "missing.jsonl") == []
    assert j2.clear_lessons(lessons) == 2 and not lessons.exists() and j2.clear_lessons(lessons) == 0
    j2.save_playbook({"id": "P-1", "v": 1}, playbooks)
    j2.save_playbook({"id": "P-2", "v": 1}, playbooks)
    j2.save_playbook({"id": "P-1", "v": 2}, playbooks)
    assert [(x["id"], x["v"]) for x in j2.load_playbooks(playbooks)] == [("P-2", 1), ("P-1", 2)], "a playbook replaces its own id"
    assert j2.load_playbooks() == [] and j2.clear_playbooks(playbooks) == 2 and not playbooks.exists()


def test_p5_without_a_path_the_old_constants_are_used(j2, monkeypatch):
    monkeypatch.setenv("J2_MEMORY", "1")
    j2.save_lesson({"id": "L-9"})
    j2.save_playbook({"id": "P-9"})
    try:
        assert os.path.exists(j2.MEMORY_FILE) and [x["id"] for x in j2.load_lessons()] == ["L-9"]
        assert [x["id"] for x in j2.load_playbooks(j2.PLAYBOOK_FILE)] == ["P-9"]
    finally:
        assert j2.clear_lessons() == 1 and j2.clear_playbooks() == 1


def test_p5_saved_runs_are_read_from_the_runs_folder_given(j2, make_run, tmp_path):
    run = make_run()
    say(run, BREW_LAB)
    runs, name = os.path.dirname(run.dir), os.path.basename(run.dir)
    assert j2.saved_dir(name) is None and j2.saved_dir(name, runs) == run.dir
    assert j2.saved_dir("../" + name, runs) is None and j2.saved_dir("not-a-run", runs) is None
    assert [r["id"] for r in j2.list_runs(runs_dir=runs)] == [name] and j2.list_runs(runs_dir=str(tmp_path / "none")) == []
    snap = j2.saved_snapshot_dir(run.dir, name)
    assert snap["saved"] == name and snap["status"] == "saved" and snap["total"] == len(run.chat)
    assert j2.saved_snapshot_dir(run.dir, name, since=len(run.chat) - 1)["chat"] == run.chat[-1:]
    assert j2.saved_snapshot(name) is None, "saved_snapshot still looks in J2_RUNS_DIR"


def test_p5_saved_snapshot_reads_through_saved_snapshot_dir(j2, tmp_path):
    name = "j2-20261104-100004-9999"
    target = Path(j2.RUNS_DIR) / name
    run = j2.J2Run(run_dir=target)
    say(run, BREW_LAB)
    assert j2.saved_snapshot(name) == j2.saved_snapshot_dir(str(target), name)
    assert j2.list_runs()[0]["id"] == name and j2.saved_dir(name) == str(target)


# ---- P2: the role-file folder ---------------------------------------------------------------------------------------
def test_p2_the_role_files_default_to_the_package_copy(j2):
    package = Path(j2.__file__).parent / "agents" / "j2"
    assert Path(j2.J2_DIR) == package and Path(j2.j2_realization.AGENTS) == package
    assert (package / "identity.md").is_file() and "Identity" in j2.system_prompt("identity", "{}")


def test_p2_j2_agents_dir_replaces_the_folder(tmp_path):
    custom = tmp_path / "roles"
    custom.mkdir()
    package = Path(importlib.import_module(ENGINE).__file__).parent / "agents" / "j2"
    for f in package.iterdir():
        text = f.read_text(encoding="utf-8")
        (custom / f.name).write_text(text + ("\nCUSTOM-MARKER-X\n" if f.name == "identity.md" else ""), encoding="utf-8")
    with fresh_j2(tmp_path / "env", J2_AGENTS_DIR=custom) as mod:
        assert mod.J2_DIR == str(custom) and mod.j2_realization.AGENTS == str(custom)
        assert mod.j2_types.AGENTS_DIR == str(custom), "P2, third edit: a page type's builder is a role file"
        assert os.path.join(mod.j2_types.AGENTS_DIR, mod.j2_types.load("website")["builder"]) == str(custom / "builder.md")
        assert "CUSTOM-MARKER-X" in mod.system_prompt("identity", "{}")
        assert "CUSTOM-MARKER-X" not in mod.system_prompt("audit", "{}")


# ---- P7: every model call is tagged ---------------------------------------------------------------------------------
def tagged_run(j2, make_run, mock_mode, text=BREW_LAB, **kw):
    port = captured_port()
    mock_mode.configure(port, mock=True, base_tag=base_tag())
    run = make_run(**kw)
    say(run, text)
    settle(run)
    return run, port


def test_p7_every_agent_call_carries_its_function_step_and_the_hosts_base_tag(j2, make_run, mock_mode):
    run, port = tagged_run(j2, make_run, mock_mode)
    logged = [json.loads(line) for line in (Path(run.dir) / "calls.jsonl").read_text().splitlines()]
    agent = [r for r in port.requests if r.tag.purpose == "agent_turn"]
    assert len(agent) == len(logged) > 20
    for req, rec in zip(agent, logged):
        t = req.tag
        assert (t.run_id, t.dept_id, t.task_id) == (BASE_RUN, "web", "tsk_a1b2c3d4e5f6")
        assert t.function == rec["fn"] and t.step == rec["step"] and t.cycle == rec["cycle"] and t.call_no == rec["id"]
        assert t.stage in ("website", None, "deliverables") and req.allowance is None, "the engine sends no allowance (S1-contracts-06)"
    stages = [r.tag.stage for r in agent]      # P148 (D625): Identity's charter has no type yet, then Adaptation chooses it
    assert stages[0] is None and stages[-1] == "website"
    assert {r.tag.function for r in agent} >= {"identity", "adaptation", "priority", "coordination", "audit", "W-1"}


def test_p7_builder_calls_carry_their_role_and_atom(j2, make_run, mock_mode):
    run, port = tagged_run(j2, make_run, mock_mode)
    built = [r.tag for r in port.requests if r.tag.function.startswith("W-")]
    assert built and all(t.role == "builder" and t.atom and t.atom.startswith(t.function + ".a") for t in built)
    others = [r.tag for r in port.requests if not r.tag.function.startswith("W-")]
    assert all(t.role is None and t.atom is None for t in others if t.purpose == "agent_turn")


def test_p7_the_reviewer_and_the_summariser_are_tagged_and_unlogged(j2, make_run, mock_mode, monkeypatch):
    monkeypatch.setattr(j2, "CHAT_FULL_CHARS", 300)          # a short limit: the chat is summarised
    run, port = tagged_run(j2, make_run, mock_mode)
    by = {(r.tag.function, r.tag.purpose): r.tag for r in port.requests}
    assert ("reviewer", "review") in by and ("summariser", "summary") in by
    assert by[("reviewer", "review")].call_no == 0 and by[("summariser", "summary")].call_no == 0, "J2 does not log them"
    assert by[("reviewer", "review")].run_id == BASE_RUN


def test_p7_the_planner_and_the_judge_inherit_the_function_of_the_turn(j2, make_run, mock_mode, monkeypatch):
    monkeypatch.setenv("J2_REALIZATION", "1")
    run, port = tagged_run(j2, make_run, mock_mode)
    helpers = [r.tag for r in port.requests if r.tag.role in ("planner", "judge")]
    assert {t.role for t in helpers} == {"planner", "judge"}
    for t in helpers:
        assert t.function == "adaptation" and t.purpose == ("plan" if t.role == "planner" else "judge")
        assert t.step == 2 and t.run_id == BASE_RUN


def test_p7_a_session_call_in_a_change_turn_has_the_purpose_change(j2, mock_mode):
    port = captured_port()
    mock_mode.configure(port, mock=True)
    session = j2.j2_realization.Session(log=lambda *a: None)
    session.ask("judge", "s", "u", lambda: "{}")
    with mock_mode.tagged(purpose="change"):
        session.ask("adaptation", "s", "u", lambda: "{}")
    assert [(r.tag.role, r.tag.purpose) for r in port.requests] == [("judge", "judge"), ("planner", "change")]


def test_p7_the_template_generator_is_tagged(j2, make_run, mock_mode, monkeypatch):
    monkeypatch.setenv("J2_TEMPLATE_LIBRARY", "1")
    run, port = tagged_run(j2, make_run, mock_mode)
    tags = [r.tag for r in port.requests if r.tag.purpose == "template"]
    assert tags and all(t.function == "template" and t.call_no == 0 for t in tags)


def test_p7_the_turn_tag_does_not_leak_out_of_the_turn(j2, make_run, mock_mode):
    mock_mode.configure(captured_port(), mock=True, base_tag=base_tag())
    run = make_run()
    say(run, BREW_LAB)
    assert mock_mode.current_tag() == base_tag()


# ---- P8: hooks --------------------------------------------------------------------------------------------------------
def settle(run):
    """J2 (since sync 6) writes report.json, report.md and artifacts.json after the run is `waiting`, from the reviewer's thread
    (D179): a test that reads the folder or the hook calls waits for it, as the host does."""
    thread = getattr(run, "review_thread", None)
    if thread is not None:
        thread.join(30)
        assert not thread.is_alive()


def hooked_run(j2, make_run, mock_mode, texts=(BREW_LAB,), **kw):
    mock_mode.configure(mock=True, base_tag=base_tag())
    rec = recorder()
    run = make_run(hooks=rec, **kw)
    rec.run = run
    for text in texts:
        say(run, text)
    settle(run)
    return run, rec


def test_p8_a_hooked_run_pairs_every_turn_start_with_its_finish(j2, make_run, mock_mode):
    run, rec = hooked_run(j2, make_run, mock_mode)
    names = [c[0] for c in rec.calls]
    assert names[:3] == ["message_posted", "run_status", "turn_started"]
    last_status = max(i for i, n in enumerate(names) if n == "run_status")
    late = [c[1] for c in rec.calls[last_status + 1:]]
    assert late and set(late) <= {"report.json", "artifacts.json"} and all(n == "record_saved" for n in names[last_status + 1:]), \
        "after the run end hook only the reviewer's thread writes (the host joins it, D179)"
    saved = [c[1] for c in rec.calls if c[0] == "record_saved"]
    assert saved.index("goal.json") < saved.index("deliverables.json"), "P148 (D625): nothing is planned before the charter"
    open_turn, numbers = None, []
    for c in rec.calls:
        if c[0] == "turn_started":
            assert open_turn is None, "a turn started inside another"
            open_turn = c[1].turn_no
            numbers.append(open_turn)
        elif c[0] == "turn_finished":
            assert c[1].turn_no == open_turn
            open_turn = None
    assert open_turn is None and numbers == list(range(1, run.turn_no + 1)) and run.turn_no > 20


def test_p8_calls_happen_inside_turns_and_every_message_is_reported_once(j2, make_run, mock_mode):
    run, rec = hooked_run(j2, make_run, mock_mode)
    inside = False
    for c in rec.calls:
        inside = {"turn_started": True, "turn_finished": False}.get(c[0], inside)
        if c[0] == "call_finished":
            assert inside, "a call finished outside a turn"
    posted = [c[1]["id"] for c in rec.calls if c[0] == "message_posted"]
    assert posted == [m["id"] for m in run.chat]
    assert [c[1].call_no for c in rec.calls if c[0] == "call_finished"] == [r["id"] for r in run.call_log]


def test_p8_the_turn_info_is_complete(j2, make_run, mock_mode):
    run, rec = hooked_run(j2, make_run, mock_mode)
    first = rec.of("turn_started")[0][0]
    assert (first.run_id, first.dept_id, first.task_id) == (BASE_RUN, "web", "tsk_a1b2c3d4e5f6")
    assert (first.turn_no, first.function, first.kind, first.step, first.cycle, first.stage) == (1, "identity", "intake", 1, 0, None)      # P148 (D625): no type before the charter
    assert first.step_label == "J2.a Enough information to work?" and first.task == "intake"
    assert first.context and all(isinstance(p, tuple) and len(p) == 2 for p in first.context)
    assert [label for label, _ in first.context] == ["chat"]
    later = rec.of("turn_started")[8][0]          # Priority checks an envelope: its context has the ledger and workflows
    assert later.function == "priority" and later.kind == "envelope"
    assert {"charter", "ledger", "workflows"} <= {label for label, _ in later.context} and "task" not in {l for l, _ in later.context}
    why = next(t for (t,) in rec.of("turn_started") if run.turn_no and t.task != (t.kind or ""))
    assert why.task and why.task != why.kind, "the handoff's why is the task"


def test_p8_a_charter_change_turn_is_adaptations(j2, make_run, mock_mode):
    mock_mode.configure(mock=True, base_tag=base_tag())
    rec = recorder()
    run = make_run(hooks=rec)
    rec.run = run
    run.goal, run.cycle = {"done_when": ["a", "b", "c"]}, 1
    seen = {}
    run._turn_change = lambda h: seen.update(tag=mock_mode.current_tag()) or run._handoff("coordination", kind="schedule")
    run._handoff("change", change={}, start={}, new_cycle=False)
    run._dispatch_turn()
    t = rec.of("turn_started")[0][0]
    assert (t.function, t.kind, t.step) == ("adaptation", "change", 2)
    assert (seen["tag"].function, seen["tag"].purpose, seen["tag"].step) == ("adaptation", "change", 2)


def test_p8_the_step_told_at_the_start_is_the_step_of_the_first_call(j2, make_run, mock_mode):
    wrong = []
    for texts in ((BREW_LAB,), VAGUE + ["Add a section for visiting hours"]):
        run, rec = hooked_run(j2, make_run, mock_mode, texts)
        started = None
        for c in rec.calls:
            if c[0] == "turn_started":
                started = [c[1], False]
            elif c[0] == "call_finished" and started and not started[1]:
                started[1] = True
                if c[1].step != started[0].step:
                    wrong.append((started[0].function, started[0].kind, started[0].step, c[1].step))
    assert wrong == []


def test_p8_turn_step_covers_every_dispatch_kind(j2):
    step = j2.turn_step
    assert [step("identity", k, 5) for k in ("intake", "resolve", "question", "ruling_budget", "approval", "stage_decision",
                                              "requester_answered", "limit", "audit", "whatever")] == [1, 4, 4, 4, 6, 8, 8, 8, 8, 4]
    assert [step("adaptation", k, 5) for k in ("propose", "respond", "atom_failed", "dispute", "change")] == [2] * 5
    assert [step("priority", k, 5) for k in ("proposal", "ruling", "envelope", "dispute")] == [3, 3, 6, 5]
    assert [step("coordination", k, 5) for k in ("schedule", "dispute")] == [6, 5]
    assert [step("audit", k, 5) for k in ("audit", "dispute")] == [7, 5]
    assert step("identity", "send_confirm", 5) == 5 and step("W-3", "build", 1) == 6


def test_p8_the_outcome_of_an_ordinary_turn(j2, make_run, mock_mode):
    run, rec = hooked_run(j2, make_run, mock_mode)
    t, o = rec.of("turn_finished")[0]
    assert t.turn_no == 1 and o.result == "ok" and o.next == "adaptation"
    assert o.messages == [m["id"] for m in run.chat[1:1 + len(o.messages)]] and len(o.messages) >= 2, "message 1 is the owner's"
    assert o.calls == [1] and o.notes == []
    last = rec.of("turn_finished")[-1][1]
    assert last.next is None, "the last turn hands over to no one"
    assert "redirected" in {o.result for _, o in rec.of("turn_finished")}


def test_p8_a_turn_that_asks_the_requester_ends_paused_and_the_hook_hears_the_question_once(j2, make_run, mock_mode):
    run, rec = hooked_run(j2, make_run, mock_mode, VAGUE[:1])
    assert run.paused and run.paused["kind"] == "info"
    t, o = rec.of("turn_finished")[-1]
    assert (t.function, t.kind, o.result, o.next) == ("identity", "intake", "paused", None)
    asked = [c for c in rec.calls if c[0] == "message_posted" and c[1].get("act") == "ASK_REQUESTER"]
    assert len(asked) == 1, "post() leaves the question to _ask_user: told once"
    _, message, questions, paused_when_told = asked[0]
    assert questions == run.paused["questions"] and message["id"] == run.paused["msg"] and paused_when_told is True
    assert message["id"] in o.messages
    assert [c[1]["id"] for c in rec.calls if c[0] == "message_posted"] == [m["id"] for m in run.chat]


def test_p8_run_status_reports_running_and_waiting(j2, make_run, mock_mode):
    run, rec = hooked_run(j2, make_run, mock_mode, VAGUE[:1])
    states = [(s["status"], s["paused"]["kind"] if s["paused"] else None) for (s,) in rec.of("run_status")]
    assert states == [("running", None), ("waiting", "info")]
    snap = rec.of("run_status")[-1][0]
    assert set(snap) == {"status", "done", "turn", "step", "cycle", "calls", "error", "outcome", "paused"}
    assert snap["done"] is True and snap["outcome"].startswith("Paused") and snap["calls"] == run.calls
    run2, rec2 = hooked_run(j2, make_run, mock_mode)
    final = rec2.of("run_status")[-1][0]
    assert final["status"] == "waiting" and final["paused"] is None and final["outcome"].startswith("Done")


def test_p8_record_saved_gets_the_name_and_the_data_that_was_written(j2, make_run, mock_mode):
    run, rec = hooked_run(j2, make_run, mock_mode)
    saved = {name: data for name, data in rec.of("record_saved")}
    assert {"goal.json", "workflows.json", "summary.json", "sections.json", "audits.json"} <= set(saved)
    assert saved["goal.json"] == json.loads((Path(run.dir) / "goal.json").read_text())
    assert saved["summary.json"]["status"] == "done"


def test_p8_call_finished_describes_the_call(j2, make_run, mock_mode):
    mock_mode.bind_atom("a-1234567890-01")
    run, rec = hooked_run(j2, make_run, mock_mode)
    first = rec.of("call_finished")[0][0]
    assert (first.call_no, first.function, first.step, first.purpose, first.stage) == (1, "identity", 1, "agent_turn", None)      # P148 (D625)
    assert first.reply["reason"] and first.reason == first.reply["reason"] == run.call_log[0]["reason"]
    assert "reason" not in run.call_log[0]["reply"] and set(first.reply) - {"reason"} == set(run.call_log[0]["reply"])
    assert first.inputs == run.call_log[0]["inputs"] and first.model is None and first.tokens is None
    assert first.atom == "a-1234567890-01", "a call outside a builder is charged to the bound atom"
    built = next(c for (c,) in rec.of("call_finished") if c.function == "W-1")
    assert built.atom == "W-1.a1", "a builder's own atom id wins over the binding"
    first.reply["enough"] = "mutated"
    assert run.call_log[0]["reply"]["enough"] is True, "the hook got a copy"


def test_p8_calls_jsonl_gains_provider_and_usd(j2, make_run, mock_mode, monkeypatch):
    run = make_run()
    rec = run._log_call("identity", "task", "sys", "usr", "{}", {"say": "x", "reason": "r"}, 0.5)
    assert rec["provider"] is None and rec["usd"] is None, "mock mode leaves them empty"
    monkeypatch.setattr(mock_mode, "MOCK", False)
    mock_mode.LAST_META.update(provider="claude", usd=0.0123, model="sonnet", input_tokens=5, output_tokens=7)
    rec = run._log_call("identity", "task", "sys", "usr", "{}", {"say": "x", "reason": "r"}, 0.5)
    assert (rec["provider"], rec["usd"], rec["model"], rec["tokens"]) == ("claude", 0.0123, "sonnet", {"input": 5, "output": 7})
    stored = json.loads((Path(run.dir) / "calls.jsonl").read_text().splitlines()[-1])
    assert stored["provider"] == "claude" and stored["usd"] == 0.0123
    mock_mode.LAST_META.clear()


def test_p8_a_turn_that_raises_still_finishes_and_the_error_goes_on(j2, make_run, mock_mode):
    rec = recorder()
    run = make_run(hooks=rec)
    run.goal, run.cycle = {"done_when": ["a", "b", "c"]}, 1
    run._handoff("audit", kind="audit")

    def boom(h):
        raise RuntimeError("the model is gone")
    run._turn_audit = boom
    with pytest.raises(RuntimeError, match="the model is gone"):
        run._dispatch_turn()
    t, o = rec.of("turn_finished")[0]
    assert (t.function, o.result) == ("audit", "error") and o.notes[0] == "RuntimeError: the model is gone"


def test_p8_a_redirected_turn_is_reported_with_its_notes(j2, make_run, mock_mode):
    rec = recorder()
    run = make_run(hooks=rec)
    run.goal, run.cycle = {"done_when": ["a", "b", "c"]}, 1
    run._handoff("audit", kind="audit")
    run._turn_audit = lambda h: run._say("audit", "@Requester can you send the phone number?", "adaptation")
    run._dispatch_turn()
    t, o = rec.of("turn_finished")[0]
    assert o.result == "redirected" and o.next == "audit" and any(n.startswith("redirect:") for n in o.notes)
    assert len(o.messages) == 2 and o.calls == []


def test_p8_hooks_that_raise_never_reach_the_run(j2, make_run, mock_mode, capsys):
    hooks = hooks_module()

    class Broken(hooks.NullHooks):
        def __getattribute__(self, name):
            if name in ("message_posted", "turn_started", "turn_finished", "call_finished", "record_saved", "run_status",
                        "system_addendum"):
                def raiser(*a, **k):
                    raise ValueError(f"{name} is broken")
                return raiser
            return super().__getattribute__(name)
    run = make_run(hooks=Broken())
    say(run, BREW_LAB)
    assert run.outcome.startswith("Done") and run.error is None
    err = capsys.readouterr().err
    for name in ("message_posted", "turn_started", "call_finished", "record_saved", "run_status", "system_addendum"):
        assert f"hook {name} failed: ValueError: {name} is broken" in err


def test_p8_a_hook_error_class_named_record_rejected_stops_the_run(j2, make_run, mock_mode):
    class RecordRejected(Exception):
        pass
    rec = recorder()

    def reject(name, data):
        if name == "workflows.json":
            raise RecordRejected("workflows.json is not valid")
        return []
    rec.record_saved = reject
    run = make_run(hooks=rec)
    say(run, BREW_LAB)
    assert run.error.startswith("RecordRejected: workflows.json") and run.outcome.startswith("Crashed")
    assert run.status == "waiting" and any(m["text"].startswith("Stopped: RecordRejected") for m in run.chat)
    code, message = rec.of("run_error")[0]
    assert code == "internal" and message == run.error
    assert rec.of("run_status")[-1][0]["status"] == "waiting"


def test_p8_a_hook_error_with_fatal_true_stops_the_run(j2, make_run, mock_mode):
    class Fatal(Exception):
        fatal = True
    rec = recorder()

    def stop(m, questions=None):
        if m["id"] == 3:
            raise Fatal("no")
    rec.message_posted = stop
    run = make_run(hooks=rec)
    say(run, BREW_LAB)
    assert run.error == "Fatal: no" and run.outcome == "Crashed: Fatal: no"


def test_p8_a_model_error_ends_the_run_with_its_code(j2, make_run, mock_mode):
    from sutra_app.engine.llm import ScriptedPort
    from sutra_app.engine.port import QuotaExhausted

    class Quota(ScriptedPort):
        def complete(self, req, on_progress=None):
            if req.tag.call_no == 3:
                raise QuotaExhausted("out of quota")
            return super().complete(req, on_progress)
    mock_mode.configure(Quota(), mock=True, base_tag=base_tag())
    rec = recorder()
    run = make_run(hooks=rec)
    say(run, BREW_LAB)
    assert run.error == "QuotaExhausted: out of quota" and run.outcome == "Crashed: QuotaExhausted: out of quota"
    assert rec.of("run_error") == [("quota", "QuotaExhausted: out of quota")]
    t, o = rec.of("turn_finished")[-1]
    assert o.result == "error" and o.notes[0].startswith("QuotaExhausted")
    assert (Path(run.dir) / "summary.json").is_file() and json.loads((Path(run.dir) / "summary.json").read_text())["status"] == "crashed"


def test_p8_a_run_with_no_hooks_builds_no_records(j2, make_run, mock_mode, monkeypatch):
    def refuse(*a, **k):
        raise AssertionError("a record was built for NullHooks")
    for name in ("_turn_info", "_call_finished", "_status_snap"):
        monkeypatch.setattr(j2.J2Run, name, refuse)
    run = make_run()
    monkeypatch.setattr(j2.J2Run, "_status_snap", j2.J2Run._status_snap, raising=False)
    say(run, BREW_LAB)
    assert run.outcome.startswith("Done")


# ---- P9: the system addendum -----------------------------------------------------------------------------------------
def system_prompts(run):
    """[function, sha of the system prompt, sha of the prompt] per call. A builder's prompt quotes the receipts of its checks,
    which carry the wall clock ("t": "2026-11-04T13:09:04"); that one field is blanked."""
    stamp = re.compile(r'"t": "\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d"')
    sha = lambda text: hashlib.sha256(stamp.sub('"t": "T"', text).encode()).hexdigest()
    return [(r["fn"], sha(r["system"]), sha(r["prompt"]))
            for r in (json.loads(line) for line in (Path(run.dir) / "calls.jsonl").read_text().splitlines())]


def test_p9_an_empty_addendum_leaves_every_prompt_byte_identical(j2, make_run, mock_mode):
    plain = make_run()
    say(plain, BREW_LAB)
    run, rec = hooked_run(j2, make_run, mock_mode)
    assert rec.addendum == "" and len(rec.of("system_addendum")) == len(run.call_log), "asked before every agent call"
    assert system_prompts(run) == system_prompts(plain) and len(system_prompts(plain)) > 20


def test_p9_an_addendum_is_appended_to_that_functions_system_prompt_only(j2, make_run, mock_mode):
    plain = make_run()
    say(plain, BREW_LAB)
    rec = recorder()
    rec.system_addendum = lambda fn: "\n\n## Node context\nbe brief" if fn == "identity" else ""
    run = make_run(hooks=rec)
    say(run, BREW_LAB)
    for (fn, sys_a, usr_a), (_, sys_b, usr_b) in zip(system_prompts(run), system_prompts(plain)):
        assert usr_a == usr_b
        assert (sys_a != sys_b) == (fn == "identity")
    first = json.loads((Path(run.dir) / "calls.jsonl").read_text().splitlines()[0])
    assert first["system"].endswith("\n\n## Node context\nbe brief")


def test_p9_an_addendum_that_raises_or_is_not_text_is_empty(j2, make_run, mock_mode, capsys):
    plain = make_run()
    say(plain, BREW_LAB)
    rec = recorder()
    rec.system_addendum = lambda fn: (_ for _ in ()).throw(KeyError("no file")) if fn == "identity" else 42
    run = make_run(hooks=rec)
    say(run, BREW_LAB)
    assert system_prompts(run) == system_prompts(plain)
    assert "hook system_addendum failed: KeyError" in capsys.readouterr().err


# ---- P16: Decide for me adds its key to the settings file the host wrote; it never replaces the file ---------------------------------
HOST_SETTINGS = {"realization": True, "record_mode": "log", "nested": {"a": [1, 2]}}      # keys of the host's own resolved-settings dump


def settings_of(run):
    return json.loads((Path(run.dir) / "settings.json").read_text(encoding="utf-8"))


def host_wrote(run, content=HOST_SETTINGS):
    """What the engine host does before J2 starts: the resolved engine settings go to <run>/settings.json."""
    Path(run.dir).mkdir(parents=True, exist_ok=True)
    (Path(run.dir) / "settings.json").write_text(content if isinstance(content, str) else json.dumps(content), encoding="utf-8")


def test_p16_decide_for_me_on_at_the_start_adds_its_key_and_keeps_the_hosts_dump(j2, make_run):
    run = make_run()
    host_wrote(run)
    run.set_auto(True)                                   # nothing has been said yet: the switch writes nothing
    assert settings_of(run) == HOST_SETTINGS
    say(run, BREW_LAB)                                   # the run's first turn writes `decide_for_me` next to the host's keys
    assert settings_of(run) == {**HOST_SETTINGS, "decide_for_me": True}


def test_p16_switching_it_on_and_off_later_keeps_the_hosts_dump_too(j2, make_run):
    run = make_run()
    host_wrote(run)
    say(run, BREW_LAB)
    assert settings_of(run) == HOST_SETTINGS, "off: J2 writes nothing at the start"
    run.set_auto(True)
    assert settings_of(run) == {**HOST_SETTINGS, "decide_for_me": True}
    run.set_auto(False)
    assert settings_of(run) == {**HOST_SETTINGS, "decide_for_me": False}


def test_p16_without_a_host_file_the_file_is_j2s_own_one_key(j2, make_run):
    run = make_run()
    run.set_auto(True)
    say(run, BREW_LAB)
    assert settings_of(run) == {"decide_for_me": True}


@pytest.mark.parametrize("torn", ["{not json", "", "   "])
def test_p16_a_settings_file_that_is_not_json_reads_as_empty(j2, make_run, torn):
    run = make_run()
    host_wrote(run, torn)
    run.set_auto(True)
    say(run, BREW_LAB)
    assert settings_of(run) == {"decide_for_me": True}


def test_p16_a_saved_run_reads_decide_for_me_back_from_the_merged_file(j2, make_run):
    on, off = make_run(), make_run()
    for run, flag in ((on, True), (off, False)):
        host_wrote(run)
        run.set_auto(flag)
        say(run, BREW_LAB)
    assert j2.saved_snapshot_dir(str(on.dir), on.run_id)["decide_for_me"] is True
    assert j2.saved_snapshot_dir(str(off.dir), off.run_id)["decide_for_me"] is False
    assert settings_of(on)["nested"] == HOST_SETTINGS["nested"] and "decide_for_me" not in settings_of(off)


def test_p16_the_records_hook_gets_the_merged_file(j2, make_run):
    rec = recorder()
    run = make_run(hooks=rec)
    host_wrote(run)
    run.set_auto(True)
    say(run, BREW_LAB)
    saved = [data for name, data in [c[1:3] for c in rec.calls if c[0] == "record_saved"] if name == "settings.json"]
    assert saved == [{**HOST_SETTINGS, "decide_for_me": True}]


# ---- P7 (timeout): a builder's call that times out is retried once, through the shim ----------------------------------------
def timing_out_port(times):
    """A capturing port that raises a ModelTimeout for the first `times` builder requests."""
    from sutra_app.engine.port import ModelTimeout
    port = captured_port()
    real, left = port.complete, [times]

    def complete(req, on_progress=None):
        if req.tag.function.startswith("W-") and left[0] > 0:
            left[0] -= 1
            port.requests.append(req)
            raise ModelTimeout("took too long")
        return real(req, on_progress)
    port.complete = complete
    return port


def test_p7_only_builder_calls_carry_the_builder_time_limit_to_the_port(j2, make_run, mock_mode):
    run, port = tagged_run(j2, make_run, mock_mode)
    limited = [r for r in port.requests if r.timeout_s is not None]
    assert limited and all(r.tag.function.startswith("W-") and r.timeout_s == j2.BUILDER_NO_LIMIT_S for r in limited)      # D818: no limit by default
    assert all(r.timeout_s is None for r in port.requests if not r.tag.function.startswith("W-"))


def test_p7_a_builder_call_that_times_out_once_is_retried_and_the_run_goes_on(j2, make_run, mock_mode):
    port = timing_out_port(1)
    mock_mode.configure(port, mock=True, base_tag=base_tag())
    run = make_run()
    say(run, BREW_LAB)
    timeouts = [e for e in run.events if e["type"] == "builder_timeout"]
    assert len(timeouts) == 1 and "retried once" in timeouts[0]["detail"]
    assert run.error is None and run.done


def test_p7_a_builder_call_that_times_out_twice_is_not_retried_again(j2, make_run, mock_mode):
    port = timing_out_port(2)
    mock_mode.configure(port, mock=True, base_tag=base_tag())
    run = make_run()
    say(run, BREW_LAB)
    timeouts = [e for e in run.events if e["type"] == "builder_timeout"]
    assert len(timeouts) == 2 and "not retried again" in timeouts[1]["detail"]
    assert "retried once" in timeouts[0]["detail"] and run.error is None, "J2 handles the second stop itself (j2.py): the envelope retries"


# ---- P14: a `single` output keeps its output and makes no planner call; no output yet is not an error ---------------------------
def test_p14_a_run_with_no_output_yet_plans_its_stages_without_crashing(j2, make_run, mock_mode):
    port = captured_port()
    mock_mode.configure(port, mock=True, base_tag=base_tag())
    run = make_run()
    assert run.out is None
    say(run, BREW_LAB)
    assert run.error is None and run.out is not None, "the planner chose the type"


def test_p14_a_single_output_returns_before_the_planner_call(j2, make_run, mock_mode):
    port = captured_port()
    mock_mode.configure(port, mock=True, base_tag=base_tag())
    run = make_run()
    run.out, run.request = {"single": True}, "update the PRD in the repo"
    run._plan_stages()
    assert port.requests == [] and not run.stages and not run.goal


# ---- P17 and P18: j2_types (sync 5) ---------------------------------------------------------------------------------------------
@pytest.fixture
def jt(tmp_path):
    """A fresh j2_types whose local store is under tmp_path/store (J2_TYPES_DIR is read when the module is imported)."""
    with fresh_j2(tmp_path / "env", J2_TYPES_DIR=tmp_path / "store") as mod:
        yield mod.j2_types


SECTIONS = ["Beans", "Water"]


def package_dir(jt):
    return Path(jt.__file__).parent


def test_p17_with_the_store_set_create_writes_under_it_and_nothing_under_the_package(jt, tmp_path):
    store, package = tmp_path / "store", package_dir(jt)
    before = sorted(p.relative_to(package).as_posix() for p in package.rglob("*") if p.is_file())
    assert jt.LOCAL_TYPES_PATH == str(store / "types.local.json") and jt.LOCAL_LIBRARY_DIR == str(store / "templates")
    entry = jt.create("brew_notes", "Brew notes", None, form="agent")      # P56 (D472): a new type is never of a templated form
    assert entry["name"] == "brew_notes" and "brew_notes" in jt.names()
    assert (store / "types.local.json").is_file()
    assert sorted(p.relative_to(package).as_posix() for p in package.rglob("*") if p.is_file()) == before
    assert not (package / "artifacts" / "types.local.json").exists() and not (package / "library" / "types").exists()
    assert not list(store.glob("*.tmp")), "the temp file of the atomic write is gone"


def test_p17_without_the_store_j2s_own_places_apply(tmp_path):
    with fresh_j2(tmp_path / "env") as mod:
        t = mod.j2_types
        assert t.LOCAL_TYPES_PATH == str(Path(t.__file__).parent / "artifacts" / "types.local.json")
        assert t.LOCAL_LIBRARY_DIR == str(Path(t.__file__).parent / "library" / "types")


def test_p17_a_held_lock_gives_a_value_error_and_writes_nothing(jt, tmp_path, monkeypatch):
    from sutra_app import oslayer
    monkeypatch.setattr(jt, "TYPES_LOCK_WAIT_S", 0.2)
    store = tmp_path / "store"
    store.mkdir()
    fd = os.open(store / ".lock", os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
    try:
        assert oslayer.try_lock(fd)
        with pytest.raises(ValueError, match="locked by another run"):
            jt.create("brew_notes", "Brew notes", None, form="agent")
    finally:
        oslayer.unlock(fd)
        os.close(fd)
    assert not (store / "types.local.json").exists()
    assert jt.create("brew_notes", "Brew notes", None, form="agent")["name"] == "brew_notes", "free again"


def test_p17_two_threads_creating_different_types_lose_neither(jt, tmp_path):
    errors, names = [], ["alpha_notes", "beta_notes", "gamma_notes", "delta_notes"]

    def make(name):
        try:
            jt.create(name, name.replace("_", " ").title(), None, form="agent")
        except Exception as e:  # noqa: BLE001
            errors.append(e)
    threads = [threading.Thread(target=make, args=(n,)) for n in names]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    assert errors == []
    saved = json.loads((tmp_path / "store" / "types.local.json").read_text(encoding="utf-8"))["types"]
    assert sorted(t["name"] for t in saved) == sorted(names)


def host_entry(tmp_path, jt, name="host_doc", owner="tests", **extra):
    template = tmp_path / f"{name}.generic.json"
    template.write_text(json.dumps(jt.template_for(name, "Host doc", SECTIONS), indent=1) + "\n", encoding="utf-8")
    return {"name": name, "kind": "type", "label": "Host doc", "tag": "Host", "color": "--other", "form": "document",
            "template": str(template), "file": f"{name}.md", "deliverable": False, "triggers": [], "groups": [],
            "depends_on": [], "host": owner, **extra}


def test_p18_a_registered_type_is_known_chosen_by_default_and_carries_its_extras(jt, tmp_path, monkeypatch):
    calls = lambda: "mock"
    jt.register(host_entry(tmp_path, jt), {"single": True, "workspace": "edit", "mock_charter": calls})
    assert "host_doc" in jt.names()
    monkeypatch.setenv("J2_OUTPUT", "host_doc")
    assert jt.default() == "host_doc"
    out = jt.load("host_doc")
    assert out["single"] is True and out["workspace"] == "edit" and out["mock_charter"] is calls
    assert out["sections"] == tuple(SECTIONS) and out["file"] == "host_doc.md"
    assert jt.load("website").get("single") is None, "the extras belong to the type that registered them"


def test_p18_a_host_type_is_not_a_planner_choice_and_not_a_template_library_artifact(jt, tmp_path):
    jt.register(host_entry(tmp_path, jt))
    realization = importlib.import_module(f"{ENGINE}.j2_realization")
    assert "host_doc" not in jt.templated()
    assert "host_doc" not in str(realization.type_list())
    assert "website" in jt.templated()


def test_p18_every_entry_stays_json_serialisable_with_a_callable_in_the_extras(jt, tmp_path):
    jt.register(host_entry(tmp_path, jt), {"single": True, "mock_atom": lambda *a: {}})
    json.dumps(jt.entries())
    json.dumps(jt.HOST["host_doc"]["entry"])
    arts = importlib.import_module(f"{ENGINE}.j2_artifacts")
    json.dumps(arts.load_types())


def test_p18_a_name_the_data_has_is_refused_the_same_owner_replaces_another_owner_is_refused(jt, tmp_path):
    with pytest.raises(ValueError, match="already a type"):
        jt.register(host_entry(tmp_path, jt, name="website"))
    jt.register(host_entry(tmp_path, jt, label="First"))
    jt.register(host_entry(tmp_path, jt, label="Second"))
    assert [e["label"] for e in jt.entries() if e["name"] == "host_doc"] == ["Second"] and list(jt.HOST) == ["host_doc"]
    with pytest.raises(ValueError, match="already registered by tests"):
        jt.register(host_entry(tmp_path, jt, owner="someone_else"))


def test_p18_an_entry_must_be_a_type_with_a_good_name_and_an_owner(jt, tmp_path):
    good = host_entry(tmp_path, jt)
    for bad, why in (({**good, "kind": "record"}, "kind: type"), ({**good, "name": "Bad Name"}, "must match"),
                     ({**{k: v for k, v in good.items() if k != "host"}}, "owner"), ({**good, "x": object()}, "JSON-safe")):
        with pytest.raises(ValueError, match=why):
            jt.register(bad)
    assert jt.HOST == {}


def test_p18_a_local_type_with_a_host_name_is_refused_by_create(jt, tmp_path):
    jt.register(host_entry(tmp_path, jt))
    with pytest.raises(ValueError):
        jt.create("host_doc", "Host doc", SECTIONS, form="document")


def test_p18_register_clears_the_cache_so_the_type_shows_at_once(jt, tmp_path):
    before = jt.names()
    jt.register(host_entry(tmp_path, jt))
    assert set(jt.names()) == set(before) | {"host_doc"}


# ---- sync 6: P7 on a run template's planner call, P8 order at the run end, P9 and the delay, P19 the reviewer switch ------------------
SEED_LIBRARY = Path(__file__).resolve().parents[2] / "sutra_app" / "engine" / "seed" / "library"
RUN_TEMPLATE = "thread-boutique-website"          # a mock-made run template of the seed (the runs here are mock runs)


@pytest.fixture
def j2_tpl(tmp_path):
    """J2 imported with run templates on (J2_RUN_TEMPLATES) and the seed library as its library."""
    import shutil
    shutil.copytree(SEED_LIBRARY, tmp_path / "env" / "library")
    with fresh_j2(tmp_path / "env", J2_RUN_TEMPLATES="1") as mod:
        yield mod


def test_p7_p146_a_run_template_run_makes_no_planner_call_before_the_charter(j2_tpl, tmp_path, mock_mode):
    """P148 (D625): a run template's stages are taken as they are; no planner reads the brief for more before the charter, so
    the first model call of a template run is Identity's intake (before D625 it was the planner's, tagged Adaptation step 2)."""
    port = captured_port()
    mock_mode.configure(port, mock=True, base_tag=base_tag())
    run = j2_tpl.J2Run(run_dir=tmp_path / "runs" / "j2-20261104-100001-7f3a")
    assert run.set_run_template(RUN_TEMPLATE, "all") is True and run.run_tpl
    assert run.user_says(BREW_LAB) is True
    deadline = time.time() + 60
    while run.status != "waiting":
        assert time.time() < deadline
        time.sleep(0.003)
    first = port.requests[0].tag
    assert (first.function, first.step) == ("identity", 1), "the first model call of a template run is Identity's intake"
    settle(run)


def test_p8_the_run_end_hook_fires_after_the_report_is_made_and_the_reviewer_is_running(j2, make_run, mock_mode):
    """P8's anchor moved in sync 6: `_make_report` starts the reviewer thread, then the status is `waiting`, then the hook. The
    placeholder report is on disk when `run_status("waiting")` is heard; the host's join (D179) is what makes the folder stable."""
    seen = {}
    rec = recorder()
    original = rec.run_status

    def run_status(snap):
        original(snap)
        if snap["status"] == "waiting":
            seen["report"] = json.loads((Path(rec.run.dir) / "report.json").read_text())
            seen["thread"] = getattr(rec.run, "review_thread", None)
    rec.run_status = run_status
    mock_mode.configure(mock=True, base_tag=base_tag())
    run = make_run(hooks=rec)
    rec.run = run
    say(run, BREW_LAB)
    assert seen["report"]["review"]["verdict"] and seen["thread"] is not None, "report.json existed and the reviewer thread was started"
    settle(run)
    assert rec.of("run_status")[-1][0]["status"] == "waiting"


def test_p9_the_delay_lines_of_call_use_call_delay_and_the_other_two_sites_are_untouched():
    text = (Path(__file__).resolve().parents[2] / "sutra_app" / "engine" / "j2.py").read_text(encoding="utf-8")
    assert text.count("if self.calls and call_delay():") == 3 and text.count("time.sleep(call_delay())") == 3
    at = text.index("system = system_prompt(fn, reply_format, self._builder_for(fn))")
    assert text[at:at + 400].count("system_addendum") == 1 and text[at:at + 600].count("call_delay()") == 2


def test_p9_an_addendum_still_reaches_the_prompt_with_the_new_delay(j2, make_run, mock_mode):
    rec = recorder()
    rec.system_addendum = lambda fn: "\n\n## Node context\nbe brief" if fn == "identity" else ""
    run = make_run(hooks=rec)
    say(run, BREW_LAB)
    settle(run)
    first = json.loads((Path(run.dir) / "calls.jsonl").read_text().splitlines()[0])
    assert first["system"].endswith("\n\n## Node context\nbe brief")


def test_p9_a_mock_run_has_no_call_delay(j2):
    assert j2.call_delay() == 0


# ---- P19: the reviewer switch (D179) ---------------------------------------------------------------------------------------------
def reviewer_calls(port):
    return [r for r in port.requests if r.tag.function == "reviewer"]


def run_with_hooks(j2, make_run, mock_mode, hooks):
    port = captured_port()
    mock_mode.configure(port, mock=True, base_tag=base_tag())
    run = make_run(**({"hooks": hooks} if hooks is not None else {}))
    if hooks is not None and hasattr(hooks, "run"):
        hooks.run = run
    say(run, BREW_LAB)
    settle(run)
    return run, port


def verdict_of(run):
    return json.loads((Path(run.dir) / "report.json").read_text())["review"]["verdict"]


def test_p19_the_reviewer_runs_under_null_hooks_as_before(j2, make_run, mock_mode):
    run, port = run_with_hooks(j2, make_run, mock_mode, None)
    assert len(reviewer_calls(port)) == 1 and "switched off" not in verdict_of(run)
    assert json.loads((Path(run.dir) / "report.json").read_text())["metrics"]["ai_calls"] == run.calls, "the reviewer's call is counted"


def test_p19_a_hook_that_says_true_or_nothing_leaves_the_reviewer_on(j2, make_run, mock_mode):
    for answer in (True, None, "no", 0):
        rec = recorder()
        rec.review_enabled = lambda answer=answer: answer
        run, port = run_with_hooks(j2, make_run, mock_mode, rec)
        assert len(reviewer_calls(port)) == 1, answer      # only an explicit False switches it off
        assert "switched off" not in verdict_of(run), answer


def test_p19_an_explicit_false_switches_the_reviewer_off_and_the_report_says_so(j2, make_run, mock_mode):
    rec = recorder()
    rec.review_enabled = lambda: False
    run, port = run_with_hooks(j2, make_run, mock_mode, rec)
    assert reviewer_calls(port) == [] and getattr(run, "review_thread", None) is None
    assert verdict_of(run) == "The reviewer is switched off in this team's settings."
    report = json.loads((Path(run.dir) / "report.json").read_text())
    assert report["metrics"]["ai_calls"] == run.calls, "the reviewer's call is not counted"
    assert "switched off in this team's settings" in (Path(run.dir) / "report.md").read_text()
    assert run.outcome.startswith("Done")


def test_p19_a_pause_for_the_requester_keeps_its_own_placeholder_even_when_the_reviewer_is_off(j2, make_run, mock_mode):
    rec = recorder()
    rec.review_enabled = lambda: False
    mock_mode.configure(mock=True, base_tag=base_tag())
    run = make_run(hooks=rec)
    say(run, VAGUE[0])
    assert run.paused and verdict_of(run).startswith("Paused for the Requester")


def test_p19_a_hook_that_raises_does_not_switch_the_reviewer_off(j2, make_run, mock_mode, capsys):
    rec = recorder()

    def boom():
        raise RuntimeError("hook failed")
    rec.review_enabled = boom
    run, port = run_with_hooks(j2, make_run, mock_mode, rec)
    assert len(reviewer_calls(port)) == 1 and run.error is None


def test_p19_the_edit_is_in_the_vendored_make_report():
    text = (Path(__file__).resolve().parents[2] / "sutra_app" / "engine" / "j2.py").read_text(encoding="utf-8")
    assert text.count('off = review and self._hook("review_enabled") is False') == 1
    assert text.count("The reviewer is switched off in this team's settings.") == 1


# ---- P21 (D245): the host's own run files during a builder tools call ----------------------------------------------------------

def tools_call(j2, run, said=None, extra=None, temps=(), inside=None):
    """One builder call with tools, through J2Run.call in mock mode: the scripted reply plays the CLI (it writes in the builder's
    folder, and `said` is what its tool calls named) and the app's host (it updates agent_live.json and snapshot.json meanwhile)."""
    from sutra_app.engine import llm
    run._apply_output("website")
    cwd = Path(run.dir) / "out"
    cwd.mkdir(parents=True, exist_ok=True)
    for name in ("agent_live.json", "snapshot.json"):
        (Path(run.dir) / name).write_text("{}")
    tools = {"tools": ["Write"], "allow": ["Write"], "cwd": str(cwd), "root": str(run.dir), "usd": 1.0, "log_chars": 200,
             "max_files": 50, "max_bytes": 1_000_000}

    def mock():
        (cwd / "build.py").write_text("print('built')\n")
        for name, body in (inside or {}).items():      # more files in the builder's folder (P34: the CLI's .claude)
            (cwd / name).parent.mkdir(parents=True, exist_ok=True)
            (cwd / name).write_text(body)
        (Path(run.dir) / "agent_live.json").write_text(json.dumps({"agents": {"W-1": {"text": "writing"}}}))     # the host's live view
        (Path(run.dir) / "snapshot.json").write_text(json.dumps({"turn": "W-1"}))                                  # the host's snapshot
        for name, body in (extra or {}).items():
            (Path(run.dir) / name).write_text(body)
        for name in temps:              # an atomic write caught mid-way: its temp file is there when the call ends
            from sutra_app import oslayer
            oslayer.temp_path(Path(run.dir) / name).write_text("{")
        llm.LAST_META["tool_calls"] = [{"n": 1, "name": "Write", "input": said or {"file_path": "build.py"}, "ok": True}]
        return json.dumps({"say": "built"})
    return run.call("identity", '{"say": str}', "build it", mock, tools=tools)


def test_p21_host_files_written_during_a_tools_call_are_not_the_builders_writes(j2, make_run):
    run = make_run()
    run.post("user", "go")
    tools_call(j2, run)
    assert not [e for e in run.events if e["type"] == "outside_write"], "the host's agent_live.json and snapshot.json are not the builder's"
    from sutra_app.engine.rehydrate import HOST_FILES
    assert {"agent_live.json", "snapshot.json", "events.jsonl"} <= set(HOST_FILES)


def test_d780_the_engine_log_written_mid_build_is_not_the_builders_write(j2, make_run):
    # The Pulse run of 2026-12-21: the engine printed a warning to run.stderr.log during a build and blamed the builder for it.
    run = make_run()
    run.post("user", "go")
    (Path(run.dir) / "run.stderr.log").write_text("")
    tools_call(j2, run, extra={"run.stderr.log": "could not write agent_live.json (PermissionError)\n", "run.stdout.log": "x\n"})
    assert not [e for e in run.events if e["type"] == "outside_write"]


def test_p21_a_host_file_the_cli_names_and_any_other_file_outside_are_still_stopped(j2, make_run):
    run = make_run()
    run.post("user", "go")
    with pytest.raises(j2.BuilderToolFault, match="snapshot.json"):
        tools_call(j2, run, said={"command": "echo x > ../snapshot.json"})                 # the CLI wrote a host file itself
    run = make_run()
    run.post("user", "go")
    with pytest.raises(j2.BuilderToolFault, match="notes.txt"):
        tools_call(j2, run, extra={"notes.txt": "x"})                                         # not a host file: outside its folder


def test_p264_a_file_of_the_build_whose_name_holds_the_hosts_is_not_the_hosts(j2, make_run):
    """Run j2-20261220-161049-63b3: Audit read the build's own source_snapshot.json, the host rewrote its snapshot.json meanwhile, and the run crashed with every part built."""
    for said, inside in (({"command": "python -c \"import json; json.load(open('source_snapshot.json'))\""}, {"source_snapshot.json": "{}"}),
                         ({"file_path": "data/snapshot.json"}, {"data/snapshot.json": "{}"}), ({"command": "cat snapshot.json.bak"}, {"snapshot.json.bak": "{}"})):
        run = make_run()
        run.post("user", "go")
        tools_call(j2, run, said=said, inside=inside)
        assert not [e for e in run.events if e["type"] == "outside_write"], said


# mutation: leave a mention out because the build has a file of that name -> red
def test_p264_any_mention_in_a_command_counts_and_a_file_tools_path_is_exact(j2, tmp_path):
    out = tmp_path / "out"
    out.mkdir()
    (out / "snapshot.json").write_text("{}")      # the build's own, which must not hide a write to the app's
    name = lambda given: j2.names_file([{"input": given}], str(out), "snapshot.json")      # noqa: E731
    for text in ("echo x > ../snapshot.json", "cd .. && echo x > snapshot.json", "echo x > $PWD/../snapshot.json", r"del ..\snapshot.json", "cat snapshot.json"):
        assert name({"command": text}) is True, text
    assert name({"command": "cat source_snapshot.json my-snapshot.json x.snapshot.json snapshot.json5"}) is False
    assert name({"file_path": "snapshot.json"}) is False and name({"file_path": str(out / "snapshot.json")}) is False
    assert name({"file_path": "../snapshot.json"}) is True and name({"file_path": str(tmp_path / "snapshot.json")}) is True


# mutation: ask names_file before host_wrote, or take any content for the host's -> red
def test_p264_what_the_host_itself_wrote_is_the_hosts_whatever_a_command_says(j2, make_run):
    import hashlib
    for mine in (True, False):
        run = make_run()
        run.post("user", "go")
        run.host_sums = {"snapshot.json": {hashlib.sha256(json.dumps({"turn": "W-1"} if mine else {"turn": "other"}).encode()).hexdigest()}}
        if mine:
            tools_call(j2, run, said={"command": "cat snapshot.json"})
            assert not [e for e in run.events if e["type"] == "outside_write"]
        else:
            with pytest.raises(j2.BuilderToolFault, match="snapshot.json"):
                tools_call(j2, run, said={"command": "cd .. && echo x > snapshot.json"})


def test_p264_the_publisher_leaves_the_sum_of_the_very_bytes_it_writes(j2, tmp_path):
    from types import SimpleNamespace
    from sutra_app.engine.host import publisher
    run = SimpleNamespace(dir=str(tmp_path))
    text = json.dumps({"a": "\u00e9 line"}, ensure_ascii=False) + "\n"
    publisher.StatePublisher._mine(SimpleNamespace(run=run), "snapshot.json", text)
    publisher._text_file_write(str(tmp_path / "snapshot.json"), text)
    assert j2.host_wrote(run, "snapshot.json") is True
    (tmp_path / "snapshot.json").write_text("forged")
    assert j2.host_wrote(run, "snapshot.json") is False and j2.host_wrote(run, "live.json") is False


# ---- P266 (D777): a real run of `python -m package` -------------------------------------------------------------------------------------

@pytest.mark.parametrize("guarded", [False, True])
def test_p266_a_built_package_runs_as_a_module_in_the_plans_folder(j2, monkeypatch, tmp_path, guarded):
    """Runs j2-20261201-023933-7369 and -050819-3795: `python -m pulse.main --once` ended `No module named pulse`."""
    import sys
    monkeypatch.setenv("J2_SANDBOX", "0")
    out, folder, guard = tmp_path / "out", tmp_path / "work", None
    for d in (out / "pulse", folder):
        d.mkdir(parents=True)
    (out / "pulse" / "__init__.py").write_text("")
    (out / "pulse" / "__main__.py").write_text("import os, sys\nopen('ran.txt', 'w').write(' '.join(sys.argv[1:]))\nprint('in', os.path.basename(os.getcwd()))\n")
    if guarded:
        (tmp_path / "guard").mkdir()
        (tmp_path / "guard" / "sitecustomize.py").write_text("print('guard first')\n")
        guard = {"dir": str(tmp_path / "guard"), "writes": str(tmp_path / "w.json"), "log": str(tmp_path / "blocked.log")}
    monkeypatch.setattr(j2, "form_python_env", lambda program="python3": None)
    got = j2.real_run(str(out), {"command": [sys.executable, "-m", "pulse", "run"], "folder": str(folder)}, 60, guard=guard)
    assert got["exit"] == 0 and "in work" in got["output"], got
    assert (folder / "ran.txt").read_text() == "run" and ("guard first" in got["output"]) is guarded


def test_p266_only_a_module_the_build_holds(j2, tmp_path):
    (tmp_path / "one.py").write_text("")
    (tmp_path / "pkg").mkdir()
    for command, held in ((["python3", "-m", "one"], True), (["python3", "-m", "pkg.sub", "x"], True), (["python3", "-m", "http.server"], False), (["python3", "one.py"], False),
                          (["python3", "-m"], False), (["node", "-m", "one"], False)):
        assert j2.built_module(command, str(tmp_path)) is held, command


# ---- P267 (D778): the build's own package ------------------------------------------------------------------------------------------------

# mutation: look only beside the script, as before -> red: the builder is told to take its own package from PyPI
def test_p267_a_package_the_build_holds_is_no_missing_download(j2, tmp_path):
    """Run j2-20261220-182003-ee34: "__main__.py imports relwatch, not installed ...: name each one's PyPI package in requirements.txt"."""
    import sys
    (tmp_path / "relwatch").mkdir()
    (tmp_path / "helper.py").write_text("")
    script = tmp_path / "relwatch" / "__main__.py"
    script.write_text("import json\nimport helper\nimport no_such_package_a1\nfrom relwatch import store\n")
    found = j2.j2_runenv.missing_imports(sys.executable, str(script))
    assert set(found) == {"helper", "no_such_package_a1", "relwatch"}
    assert j2.not_built(found, str(tmp_path)) == ["no_such_package_a1"]
    assert j2.not_built(None, str(tmp_path)) is None and j2.not_built([], str(tmp_path)) == []


# ---- P269 (D781): R7 joined, checked by code -------------------------------------------------------------------------------------------

def _wf(name, files, reads=(), writes=()):
    return {"name": name, "inputs_from": list(reads), "writes": list(writes),
            "template": {"files": [{"path": f} for f in files]}}


# mutation: drop join_faults from plan_faults, or count a part read by a later part as loose -> red
def test_p269_parts_built_on_one_core_that_nothing_joins_fault_the_plan_until_one_workflow_joins_them():
    """Run j2-20261221-031312-6ed4: a dashboard core, then three panels on it; none registered in the server, found by Audit a cycle later."""
    from sutra_app.engine import j2_realization as r
    core = _wf("Dashboard core", ["pulse/server.py", "pulse/cli_serve.py", "pulse/web/index.html"])
    panels = [_wf("Top panel", ["pulse/routes_top.py", "pulse/web/top.js", "tests/test_top.py"], ["Dashboard core"]),
              _wf("Threads tab", ["pulse/routes_threads.py", "pulse/web/threads.js"], ["Dashboard core"]),
              _wf("Filters", ["pulse/web/filters.js"], ["Dashboard core", "Threads tab"]),
              _wf("Other tabs", ["pulse/routes_tabs.py", "pulse/web/tabs.js"], ["Dashboard core"])]
    readme = _wf("README", ["README.md"], ["Top panel", "Filters", "Other tabs"])
    tests = _wf("Test coverage", ["tests/test_required.py"], ["Top panel", "Filters", "Other tabs"])
    faults = r.join_faults([core, *panels, readme, tests])
    assert len(faults) == 1 and faults[0].startswith("R7: ") and "'Dashboard core'" in faults[0]
    assert all(f"'{n}'" in faults[0] for n in ("Top panel", "Filters", "Other tabs")) and "'Threads tab'" not in faults[0], "read by Filters, so joined through it"
    joiner = _wf("Assemble the dashboard", ["pulse/cli_serve.py", "pulse/web/index.html"], ["Top panel", "Filters", "Other tabs"])
    assert r.join_faults([core, *panels, readme, tests, joiner]) == []
    # the pipeline of that run: ten parts read by one workflow that builds on them is joined; a document or test reader never joins
    assert r.join_faults([_wf("Skeleton", ["pulse/config.py"]), _wf("Gmail", ["pulse/gmail.py"], ["Skeleton"]),
                          _wf("Slack", ["pulse/slack.py"], ["Skeleton"]), _wf("Pipeline", ["pulse/pipeline.py"], ["Gmail", "Slack"])]) == []
    assert r.join_faults([core, _wf("Spec", ["docs/spec.md"], ["Dashboard core"]), _wf("Tests", ["tests/test_a.py", "web/a.test.js"], ["Dashboard core"])]) == []


def test_p269_plan_faults_says_r7_and_adaptation_is_told_code_checks_it():
    from pathlib import Path
    from sutra_app.engine import j2_realization as r
    plan = {"factors": [{"name": "f", "source": "general", "why": "w", "stages": []}], "unplaced": [], "open_facts": [],
            "stages": [{"id": "build", "thinking": "t", "tiers": ["implementation"], "goal": "g", "done_test": "d", "method": None,
                        "owns_factors": [], "inputs_from": []}],
            "workflows": [{**_wf("Core", ["app/main.py"]), "stage": "build", "goal": "g", "done_test": "d", "delivers": [1]},
                          {**_wf("A", ["app/a.py"], ["Core"]), "stage": "build", "goal": "g", "done_test": "d"},
                          {**_wf("B", ["app/b.py"], ["Core"]), "stage": "build", "goal": "g", "done_test": "d"}]}
    assert any(f.startswith("R7: ") for f in r.plan_faults(plan, {"done_when": ["one"]}))
    text = (Path(r.__file__).parent / "agents" / "j2" / "adaptation.md").read_text(encoding="utf-8")
    assert "Code checks R1, R2, R3, R6 and R7." in text


# ---- D780: an import inside a function stops a real run as surely as one at the top ---------------------------------------------------

# mutation: look at the script's top-level imports only, as before -> red: the Pulse real run failed on ModuleNotFoundError at its first Gmail call
def test_d780_an_import_the_code_needs_anywhere_is_looked_up_before_the_real_run(j2, tmp_path):
    import sys
    (tmp_path / "pkg").mkdir()
    (tmp_path / "pkg" / "gmail.py").write_text(
        "def read():\n    from no_such_mail_lib_b2.auth import x\n    import json\n    return x\n"
        "try:\n    import no_such_optional_c3\nexcept ImportError:\n    no_such_optional_c3 = None\n"
        "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    import no_such_typing_d4\n"
        "import sys\nif sys.platform == 'win32':\n    import winreg\nelse:\n    import fcntl\n")
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests" / "test_gmail.py").write_text("import no_such_test_only_e5\n")
    (tmp_path / "venv").mkdir()
    (tmp_path / "venv" / "pyvenv.cfg").write_text("home = x\n")
    (tmp_path / "venv" / "lib.py").write_text("import no_such_installed_f6\n")
    script = tmp_path / "run.py"
    script.write_text("import pkg.gmail\n")
    assert j2.j2_runenv.needed_imports(str(tmp_path)) == ["pkg", "no_such_mail_lib_b2"]
    assert j2.not_built(j2.j2_runenv.missing_imports(sys.executable, str(script)), str(tmp_path)) == ["no_such_mail_lib_b2"]


# ---- P265 (D775): a bare name in an element check ------------------------------------------------------------------------------------

def test_p265_a_bare_name_is_an_id_or_a_class_in_the_rendered_page_too(j2, monkeypatch, tmp_path):
    """Run j2-20261220-163823-6a5a: the charter's check named `country-row`, as it was told to; the page's script made 20 of that class, the browser looked for a tag and counted 0."""
    asked = []
    there = {"#country-row, .country-row": 20, "main": 1}
    monkeypatch.setattr(j2.j2_check, "rendered_count", lambda html, sel: asked.append(sel) or there.get(sel, 0))
    page = "<html><body><main></main><script>make()</script></body></html>"
    count = lambda target, n: j2.run_check({"type": "element-count", "target": target, "expect": n}, str(tmp_path), page)["pass"]      # noqa: E731
    assert count("country-row", 20) is True and asked == ["#country-row, .country-row"]
    assert count("main", 1) is True, "a name that is no id and no class may be a tag"
    asked.clear()
    assert count(".country-row", 20) is False and count("#t th", 9) is False and asked == [".country-row", "#t th"], "a selector goes as it is written"


@pytest.mark.parametrize("target, selector", [("dial", "#dial, .dial"), ("code-line", "#code-line, .code-line"), (".dial", ""), ("#x", ""), ("[data-a]", ""), ("a b", ""), ("9x", ""), (None, "")])
def test_p265_only_a_bare_name_is_read_as_one(j2, target, selector):
    assert j2.named_element(target) == selector


@pytest.mark.parametrize("wrote, raised", [("notes.txt", "BuilderToolFault"), ("", "BudgetReached")])
def test_p51_a_builder_stopped_at_the_budget_still_goes_through_the_outside_write_check(j2, make_run, monkeypatch, wrote, raised):
    """SUT-20 (D467, review R1-3): a change outside its folder wins over the budget's own stop; with none, the stop goes on as it is."""
    from sutra_app.engine.run_budget import BudgetReached
    run = make_run()
    run.post("user", "go")
    run._apply_output("website")
    cwd = Path(run.dir) / "out"
    cwd.mkdir(parents=True)
    tools = {"tools": ["Write"], "allow": ["Write"], "cwd": str(cwd), "root": str(run.dir), "usd": 1.0, "log_chars": 200,
             "max_files": 50, "max_bytes": 1_000_000}

    def stopped(*a, **k):
        (cwd / "build.py").write_text("x")
        if wrote:
            (Path(run.dir) / wrote).write_text("x")
        raise BudgetReached(20.0, 20.0, 0.0, stopped=True)
    monkeypatch.setattr(j2, "_ask", stopped)
    with pytest.raises(BaseException) as e:
        run.call("identity", '{"say": str}', "build it", lambda: "{}", tools=tools)
    assert type(e.value).__name__ == raised
    assert [x["detail"] for x in run.events if x["type"] == "outside_write"] == (["identity: changed outside its folder: notes.txt"] if wrote else [])


def test_p21_a_host_file_caught_mid_write_is_the_hosts_and_a_builders_temp_file_still_counts(j2, make_run):
    from sutra_app import oslayer
    t = oslayer.temp_path("runs/r/agent_live.json")
    assert Path(oslayer.temp_target(t)) == Path("runs/r/agent_live.json") and oslayer.temp_target(t.name) == "agent_live.json"      # the OS's separator
    assert oslayer.temp_target("agent_live.json") is None and oslayer.temp_target(".agent_live.json.tmp") is None
    run = make_run()
    run.post("user", "go")
    tools_call(j2, run, temps=("agent_live.json", "snapshot.json"))
    assert not [e for e in run.events if e["type"] == "outside_write"], "the host's temp files, mid-write, are the host's"
    run = make_run()
    run.post("user", "go")
    with pytest.raises(j2.BuilderToolFault, match=r"\.notes\.txt\.[0-9a-f]{8}\.tmp"):
        tools_call(j2, run, temps=("notes.txt",))                                            # not a host file's temp: outside its folder


# ---- P22 (D246): a real run's item covered by another workflow ------------------------------------------------------------------
# The proposals of beta run j2-20261118-110800-0c75 (software-engineering): Adaptation's plan (calls 15 to 17) and its fix (call 30),
# with the Requester's folder replaced by a temp folder. "Write run_on_sort_me.md" covered item 3, which the real run of
# "Build sort_files.py" checks, and the validator refused the script four times saying item 3 must leave its covers.
FT = "copy_script"
SORT_DONE_WHEN = ["sort_files.py sorts the files in a given folder into subfolders named for each file's extension.",
                  "test_sort_files.py is an automated test that checks sort_files.py puts each file in its folder, and passes.",
                  "Run on the sort-me folder, the script leaves a.pdf in pdf/, b.jpg in jpg/, c.txt in txt/ and d.csv in csv/."]


@pytest.fixture(scope="module")
def j2ft(tmp_path_factory):
    """J2 with the folder type FT made in its own type store (as J2's flow test makes it)."""
    base = tmp_path_factory.mktemp("j2-ft")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod:
        mod.j2_types.create(FT, "Script", None, form="agent")
        mod._data_type.cache_clear()
        yield mod


@pytest.fixture
def sort_run(j2ft, tmp_path):
    real = tmp_path / "sort-me"
    real.mkdir()
    counter = itertools.count(1)

    def make():
        run = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261118-1108{next(counter):02d}-0c75")
        run._apply_output(FT)
        run.request = f"Build sort_files.py with a test, then run it on {real}"
        run.goal, run.budget = {"statement": "x", "done_when": list(SORT_DONE_WHEN)}, 100
        os.makedirs(run._out_dir(), exist_ok=True)
        return run
    return make, str(real)


def sort_proposals(real, *, fix=False):
    """Calls 15 to 17 of the run (fix=False): the script with its real run, the test, the run notes; call 43 (fix=True): the
    script again, alone, after the run notes were registered as W-3."""
    def wf(name, out, covers, deps, real_run=None):
        atom = {"id": "a1", "goal": f"write {out}", "context": ["charter"], "constraints": ["only the folder"],
                "how": {"kind": "AI", "agent": "Builder", "steps": f"write {out}"},
                "expected_output": [{"text": f"{out} exists", "kind": "file", "target": out}],
                "verification": [{"text": f"{out} exists", "type": "file-exists", "target": out, "expect": True}]}
        return {"name": name, "kind": "build", "goal_gap": "x", "outputs": [out], "completion_check": "z", "covers": covers,
                "dependencies": deps, "parts": ["agent_file"] * max(1, len(covers)), "atoms": [atom], "real_run": real_run}
    rr = {"command": ["python3", "sort_files.py", real], "folder": real, "reads": [],
          "why": "The brief asks to run the script on the Requester's own folder.", "checks": [3],
          "expect": {"created": ["done.txt"], "changed": [], "deleted": []}}      # P35 (D438): what P31_OK and P33_OK create
    script = wf("Build sort_files.py", "sort_files.py", [1], [], rr)
    if fix:
        return [script]
    return [script, wf("Write test_sort_files.py", "test_sort_files.py", [2], ["Build sort_files.py"]),
            wf("Write run_on_sort_me.md", "run_on_sort_me.md", [3], ["Build sort_files.py", "Write test_sort_files.py"])]


def notes_alone(real):
    """The run notes registered on their own (W-3 of the run, covers [3]), before the script came back."""
    return [{**sort_proposals(real)[2], "dependencies": []}]


def test_p22_a_workflow_without_a_real_run_that_covers_its_item_loses_it_and_registers(sort_run):
    """P188 (D672): the refusal named its only fix, so code takes the item out of covers and says so; nothing is refused."""
    make, real = sort_run
    run = make()
    reg, refused, _ = run._register(sort_proposals(real))
    assert not refused and [w["name"] for w in reg] == ["Build sort_files.py", "Write test_sort_files.py", "Write run_on_sort_me.md"]
    assert reg[0]["real_run"]["checks"] == [3] and reg[0]["covers"] == [1]
    assert 3 not in run._covers(reg[2])
    assert any("Code fixed the plan's form itself" in str(m.get("text")) and "Write run_on_sort_me.md" in str(m.get("text"))
               for m in run.chat)


@pytest.mark.parametrize("status", ["registered", "held"])
def test_p22_a_waiting_workflow_that_covers_the_item_is_named_with_supersede_or_replace(sort_run, status):
    """The run notes are W-1, registered (or held), not built, when the script comes back: the refusal names W-1 and says
    to supersede or replace it."""
    make, real = sort_run
    run = make()
    run._register(notes_alone(real))
    run.workflows[0]["status"] = status
    reg, refused, _ = run._register(sort_proposals(real, fix=True))
    who = "W-1 Write run_on_sort_me.md"
    assert not reg and refused == [f"Build sort_files.py (done-when item 3 is checked by this real run, but {who} covers it, so "
                                   f"the conflict is in {who}: it is {status} and not built, so supersede it (name W-1 in "
                                   "\"replaces\") or replace it with a workflow that doesn't cover item 3; this workflow keeps "
                                   "it in real_run checks)"]


def test_p22_following_the_advice_supersedes_the_waiting_workflow_and_the_real_run_workflow_registers(sort_run):
    make, real = sort_run
    run = make()
    run._register(notes_alone(real))
    notes = {**notes_alone(real)[0], "name": "Rewrite run_on_sort_me.md", "covers": [], "replaces": ["W-1"]}
    reg, refused, _ = run._register(sort_proposals(real, fix=True) + [notes])
    assert run.workflows[0]["status"] == "superseded" and not refused, refused
    assert [w["name"] for w in reg] == ["Build sort_files.py", "Rewrite run_on_sort_me.md"]


def test_p22_a_done_workflow_that_covers_the_item_does_not_stop_the_real_run(sort_run):
    """Amended by D470 (P54): W-3 (here W-1) was built, so its coverage is no conflict: the real-run workflow registers."""
    make, real = sort_run
    run = make()
    run._register(notes_alone(real))
    run.workflows[0]["status"] = "done"
    reg, refused, _ = run._register(sort_proposals(real, fix=True))
    assert [w["name"] for w in reg] == ["Build sort_files.py"] and not refused, refused
    assert reg[0]["real_run"]["checks"] == [3] and run.workflows[0]["status"] == "done"


def test_p22_a_running_workflow_that_covers_the_item_cant_be_replaced_and_the_repeat_goes_to_the_requester(sort_run):
    """Cycles 2 to 4 of the run, with W-3 (here W-1) running (D470): it can't be superseded (_supersede takes only registered or
    held): the refusal says the item can't be met by this real run in this run, and the second identical refusal stops the cycle."""
    make, real = sort_run
    run = make()
    run._register(notes_alone(real))
    run.workflows[0]["status"] = "running"
    reg, refused, _ = run._register(sort_proposals(real, fix=True))
    who = "W-1 Write run_on_sort_me.md"
    assert not reg and refused == [f"Build sort_files.py (done-when item 3 is checked by this real run, but {who} covers it, so "
                                   f"the conflict is in {who}: it is running and can't be superseded or replaced, so item 3 "
                                   "can't be met by this real run in this run)"]
    run._agree(sort_proposals(real, fix=True))
    assert run.turn == "identity" and run.handoff["kind"] == "limit" and "can't be superseded" in run.handoff["reason"]


def test_p22_the_real_run_workflow_covering_its_own_item_has_it_taken_out_of_covers_by_code(sort_run):
    """D633 (P156) amends D246 for a row's own real-run item: code takes it out of covers and says so, no refusal."""
    make, real = sort_run
    script = sort_proposals(real, fix=True)[0]
    run = make()
    reg, refused, _ = run._register([{**script, "covers": [1, 3], "parts": ["agent_file"] * 2}])
    assert reg and not refused and reg[0]["covers"] == [1] and reg[0]["real_run"]["checks"] == [3], refused
    assert run.autofixes[-1]["kind"] == "real_run_covers"


@pytest.mark.parametrize("checks, why", [([9], "real_run checks item 9, which is not a done-when item"),
                                          ([], "real_run checks is empty")])
def test_d452_a_real_runs_checks_must_name_done_when_items(sort_run, checks, why):
    """Review R1-8: J2's checks refusals, kept from the legacy real_run_checks block (skipped in D452 for its approval part)."""
    make, real = sort_run
    script = sort_proposals(real, fix=True)[0]
    reg, refused, _ = make()._register([{**script, "real_run": {**script["real_run"], "checks": checks}}])
    assert not reg and any(why in str(x) for x in refused), refused


def test_p22_the_same_rejection_of_the_same_workflow_twice_in_a_row_stops_the_cycle(sort_run):
    """Cycles 2 to 4 of the run refused the script again and again; the second identical refusal stops the cycle: Identity
    asks the Requester (a limit), and "keep going" resumes where the validator was going."""
    make, real = sort_run
    run = make()
    run._register(notes_alone(real))
    run.workflows[0]["status"] = "running"                    # W-3, the run notes, was being built when the script came back (D470)
    run._agree(sort_proposals(real, fix=True))                # first refusal: back to Adaptation
    assert run.turn == "adaptation" and not run.repeat_rejected
    run._agree(sort_proposals(real, fix=True))                # the same refusal again
    assert run.turn == "identity" and run.handoff["kind"] == "limit", run.handoff
    assert run.handoff["reason"].startswith("The same failure came back twice in a row: the validator rejected Build sort_files.py")
    assert "resume" not in run.handoff                        # nothing was registered: "keep going" starts a new cycle
    assert [e for e in run.events if e["type"] == "repeat" and "Build sort_files.py" in json.dumps(e)]


def test_p22_a_repeated_rejection_beside_new_work_stops_the_cycle_and_keep_going_builds_it(sort_run):
    make, real = sort_run
    run = make()
    run._register(notes_alone(real))
    run.workflows[0]["status"] = "running"                    # W-3 was being built when the script came back (D470)
    run._agree(sort_proposals(real, fix=True))
    test = sort_proposals(real)[1]
    run._agree(sort_proposals(real, fix=True) + [{**test, "dependencies": []}])
    assert [w["name"] for w in run.workflows if w["status"] == "registered"][-1] == "Write test_sort_files.py"
    assert run.handoff["kind"] == "limit" and run.handoff["resume"] == {"to": "coordination", "handoff": {"kind": "schedule"}}


def test_p22_a_different_rejection_in_between_is_not_twice_in_a_row(sort_run):
    make, real = sort_run
    run = make()
    run._register(notes_alone(real))
    run.workflows[0]["status"] = "running"                    # W-3 was being built when the script came back (D470)
    run._agree(sort_proposals(real, fix=True))
    run._agree([{"name": "Something else"}])                 # another refusal in between
    run._agree(sort_proposals(real, fix=True))
    assert run.turn == "adaptation", run.handoff


def test_p22_a_renamed_proposal_rejected_for_the_same_reason_stops_the_cycle(sort_run):
    """D431 amends P22: the repeat is the rejection's reason, whatever the workflow is called (run 17e1's replacements were
    reworded copies)."""
    make, real = sort_run
    run = make()
    run._register(notes_alone(real))
    run.workflows[0]["status"] = "running"                    # D470: a done one is no conflict
    run._agree(sort_proposals(real, fix=True))
    assert run.turn == "adaptation"
    run._agree([{**sort_proposals(real, fix=True)[0], "name": "Build the sorter"}])       # renamed, refused for the same reason
    assert run.turn == "identity" and run.handoff["kind"] == "limit", run.handoff
    assert run.handoff["reason"].startswith("The same failure came back twice in a row: the validator rejected Build the sorter")


def test_p22_the_covers_clash_is_never_a_rejection(sort_run):
    """P188 (D672): the clash that review R1-2's repeat key was about is repaired, so it is never recorded as a rejection."""
    make, real = sort_run
    run = make()
    run._register(sort_proposals(real))
    assert not run.rejections and not run.repeat_rejected


def test_p22_a_rejection_of_another_kind_is_not_the_same_rejection(sort_run):
    make, real = sort_run
    run = make()
    script, test, notes = sort_proposals(real)
    run._register([script, notes])                                      # refused: it covers the real run's item
    run._register([{**notes, "completion_check": ""}])                   # refused: a required field is missing
    assert run.rejections[-1]["workflow"] == "Write run_on_sort_me.md" and not run.repeat_rejected


# ---- P23 (D247): ended_workable only for a clean "Done:" end ---------------------------------------------------------------------

def ended(run_dir, outcome, fail=False, **audit_keys):
    """A run folder as J2 leaves it: audits.json (a document audit, item 2 failing when `fail`) and summary.json with `outcome`."""
    run_dir.mkdir(parents=True, exist_ok=True)
    results = [{"id": "F-1", "item": 1, "criterion": "the policy is written", "pass": True, "verdict": "PASS", "note": "ok"},
               {"id": "F-2", "item": 2, "criterion": "the script has been run on the folder", "pass": not fail,
                "verdict": "FAIL" if fail else "PASS", "note": ""}]
    (run_dir / "audits.json").write_text(json.dumps([{"output": "prd", "results": results, "rubric": [], "conditions": [], **audit_keys}]))
    if outcome is not None:
        (run_dir / "summary.json").write_text(json.dumps({"outcome": outcome}))
    return run_dir


PENDING = dict(fail=True, after_real_run=["the script has been run on the folder"])       # a real run that never ran
ACCEPTED = dict(fail=True, accepted=["the script has been run on the folder"])             # finished as it is


def test_p23_ended_workable_is_true_only_for_a_clean_done(j2, tmp_path):
    assert j2.ended_workable(ended(tmp_path / "clean", "Done: the PRD is workable."))
    for name, outcome, keys in (("pending", "Done with open items: the real run has not run.", PENDING),
                                ("accepted", "Done with open items: finished as it is.", ACCEPTED),
                                ("done-accepted", "Done: the PRD is workable.", ACCEPTED),           # an accepted item never counts as passing
                                ("done-pending", "Done: the PRD is workable.", PENDING)):
        d = ended(tmp_path / name, outcome, **keys)
        audit = json.loads((d / "audits.json").read_text())[-1]
        assert j2.workable(audit) == [], (name, "J2's workable() takes these items as passing: the hole P23 closes")
        assert not j2.ended_workable(d), name
    assert not j2.ended_workable(ended(tmp_path / "no-summary", None)), "no summary.json: not a clean end"
    assert not j2.ended_workable(ended(tmp_path / "stopped", "Stopped: the plan chose nothing J2 can build."))
    assert "P23 (D247)" in j2.ended_workable.__doc__


def test_p23_a_run_that_ended_with_open_items_is_never_saved_as_a_run_template(j2, make_run, monkeypatch):
    saved = []
    monkeypatch.setenv("J2_RUN_TEMPLATES", "1")
    monkeypatch.setattr(j2.j2_template_lib, "auto_save_run_template", lambda d: saved.append(d) or (None, False, "test"))
    for outcome, keys in (("Done with open items: the real run has not run.", PENDING),
                          ("Done with open items: finished as it is.", ACCEPTED)):
        run = make_run()
        ended(Path(run.dir), outcome, **keys)
        run.outcome = outcome
        run._save_run_template()
        assert not saved, outcome
    run = make_run()
    ended(Path(run.dir), "Done: the PRD is workable.")
    run.outcome = "Done: the PRD is workable."
    run._save_run_template()
    assert saved == [run.dir], "a clean Done: is saved"


def test_p23_a_run_that_ended_with_open_items_is_never_reused_as_a_folder(j2, make_run, monkeypatch, tmp_path):
    for name, outcome, keys, reused in (("pending", "Done with open items: the real run has not run.", PENDING, False),
                                        ("accepted", "Done with open items: finished as it is.", ACCEPTED, False),
                                        ("clean", "Done: the script is workable.", {}, True)):
        src = ended(tmp_path / "runs" / f"j2-src-{name}", outcome, **keys)
        (src / "copy").mkdir()
        (src / "copy" / "copy_files.py").write_text("print('copy')\n")
        run = make_run()
        run.output = "copy_script"
        run.run_tpl = {"id": "t", "from_run": src.name, "outputs": {"copy_script": {"folder": "copy", "files": ["copy_files.py"]}}}
        monkeypatch.setattr(j2, "saved_dir", lambda n, _src=src: str(_src) if n == _src.name else None)
        monkeypatch.setattr(j2.j2_template_lib, "get_run_template", lambda tid: None)
        monkeypatch.setattr(j2.j2_template_lib, "folder_decision", lambda *a, **k: {"action": "reused"})
        cwd = tmp_path / f"out-{name}"
        cwd.mkdir()
        try:
            got = run._reuse_folder({"id": "W-1", "atoms": [{"id": "W-1.a1"}]}, str(cwd))
        except Exception:          # past the check, the rest of the reuse needs a real run template: the copy is what this test reads
            got = "past the check"
        assert bool(os.listdir(cwd)) is reused, (name, os.listdir(cwd))
        if not reused:
            assert got is None and any(e["type"] == "reuse_skipped" for e in run.events), name


# ---- P24 (D250): Priority's move is a workflow's id and its envelope -------------------------------------------------------------
# Beta run j2-20261118-090053-4a9c (people-hr): Priority COUNTERed Adaptation's three fixes from 24 to 18 (6, 7, 5) and also added
# F-10 to their "fixes"; the validator logged "kept as Adaptation proposed it" as an autofix. Fixture: Adaptation's proposal (chat 32)
# and Priority's COUNTER (call 14), with the three registered workflows they revise.
P24 = json.loads((Path(__file__).parent / "fixtures" / "p24" / "counter_4a9c.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def j2hp(tmp_path_factory):
    """J2 with the run's document type (hiring_policy, its nine sections) made in its own type store."""
    base = tmp_path_factory.mktemp("j2-hp")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod, pytest.MonkeyPatch.context() as mp:
        real = mod.j2_types.create_problems      # P56 (D472): the run made this document type before new ones were refused
        mp.setattr(mod.j2_types, "create_problems", lambda *a, **k: [x for x in real(*a, **k) if "is not offered" not in x])
        mod.j2_types.create("hiring_policy", "Hiring policy", P24["sections"], practice=True, form="document")
        mp.undo()
        mod._data_type.cache_clear()
        yield mod


@pytest.fixture
def hp_run(j2hp, tmp_path, monkeypatch):
    """The run as Priority found it: W-1 to W-3 done (72 of 100 spent), Adaptation's three fixes proposed. `rates`: the rate card
    (none by default, as in the run)."""
    def make(rates=None):
        run = j2hp.J2Run(run_dir=tmp_path / "runs" / "j2-20261118-090053-4a9c")
        run._apply_output("hiring_policy")
        monkeypatch.setattr(j2hp, "RATES", rates or {})
        run.goal, run.budget, run.spent = {"statement": "x", "done_when": list(P24["done_when"])}, P24["budget"], P24["spent_before"]
        run.workflows = [{**w, "covers": [], "fixes": [], "section": w["id"], "envelope": {"money_limit": w["cost"]}, "charged": True,
                          "outputs": [], "dependencies": [], "kind": "build", "cycle": 1} for w in P24["registered_before"]]
        run.cycle = 2
        table = j2hp.norm(json.loads(json.dumps(P24["proposal"])))
        for w in table:
            for k in (w.get("id"), w.get("name")):
                run.proposed_fields[str(k)] = json.loads(json.dumps(w))
        return run, table
    return make


def p24_counter(j2, run, table, workflows=None):
    """Priority's turn and Adaptation's ACCEPT: the reply expanded (_carry with the table shown), then the validator (_agree)."""
    wfs = run._carry(j2.norm(json.loads(json.dumps(workflows or P24["counter"]["workflows"]))), "Priority", table)
    run._agree(wfs, counter=True)
    return [m for m in run.chat if m["who"] == "validator"]


def test_p24_the_counter_of_run_4a9c_is_charged_6_7_5_and_adaptation_is_told_of_f10(j2hp, hp_run):
    run, table = hp_run()      # rate card off, as in the run: the same parts ["fix"] were charged 6, 7 and 5 (a card charges 8 each)
    said = p24_counter(j2hp, run, table)
    new = [w for w in run.workflows if w["id"] not in ("W-1", "W-2", "W-3")]
    assert [(w["id"], w["cost"], w["envelope"]["money_limit"]) for w in new] == [("W-4", 6, 6), ("W-5", 7, 7), ("W-6", 5, 5)], run.rejections
    assert all(w["fixes"] == ["D-3"] for w in new), [w["fixes"] for w in new]          # the proposal's, not the move's
    assert said[-1].get("charged") == 18 and "Budget: 90/100 used." in said[-1]["text"], said[-1]
    note = said[0]["text"]
    assert note.startswith("@Adaptation Priority also set ") and said[0].get("audience") == "adaptation", note
    for name in ("Fix unlabelled claims in roles and sourcing", "Fix unlabelled claims in selection, fairness and privacy",
                 "Fix unlabelled claim in onboarding"):
        assert f"fixes of '{name}' to [\"D-3\", \"F-10\"]" in note, note
    assert "atoms" not in note, note      # the move's atoms only lack the item numbers code tagged on the proposal
    assert "estimated_resources of 'Fix unlabelled claim in onboarding' to {\"money\": 5, \"calls\": 3, \"time_minutes\": 5}" in note, note
    assert "stays as you proposed it" in note, note
    assert not [f for f in run.__dict__.get("autofixes", []) if f["kind"] == "carried"], run.__dict__.get("autofixes")


def test_p24_a_counter_without_a_money_limit_is_rejected(j2hp, hp_run):
    run, table = hp_run()
    bare = [{k: v for k, v in w.items() if k != "envelope"} for w in P24["counter"]["workflows"]]
    p24_counter(j2hp, run, table, bare)
    assert [w["id"] for w in run.workflows] == ["W-1", "W-2", "W-3"] and run.spent == 72
    assert [r["reason"] for r in run.rejections] == ["a counter must state its money limit"] * 3, run.rejections


def test_p24_a_grant_without_a_money_limit_still_keeps_the_proposals_price(j2hp, hp_run):
    run, table = hp_run()
    bare = [{"id": w["id"]} for w in P24["counter"]["workflows"]]
    wfs, lost = run._kept_price(run._carry(j2hp.norm(bare), "Priority", table), table)
    assert not lost and [j2hp.granted(w) for w in wfs] == [8, 9, 7]


@pytest.mark.parametrize("limit, ok", [(7, False), (8, True), (9, True)])
def test_p24_with_the_rate_card_on_it_is_a_floor_never_the_price(j2hp, hp_run, limit, ok):
    run, table = hp_run({"fix": 8})
    run.p_refused = {}
    move = [{**w, "envelope": {**w["envelope"], "money_limit": limit}} for w in P24["counter"]["workflows"][:1]]
    p24_counter(j2hp, run, table, move)
    new = [w for w in run.workflows if w["id"] not in ("W-1", "W-2", "W-3")]
    if ok:
        assert [(w["cost"], w["envelope"]["money_limit"]) for w in new] == [(limit, limit)], (new, run.rejections)
    else:
        assert not new and [r["reason"] for r in run.rejections] == ["its money limit 7 is below its rate-card price 8 (fix), the floor"]


def test_p24_priority_is_asked_for_the_id_and_the_envelope_only(j2hp):
    fmt = j2hp.J2Run.PRICE_FMT
    assert json.loads(re.sub(r" \(the proposed workflow's id\)", "", fmt).replace("str", '"s"').replace("int", "0")) == \
        [{"id": "s", "envelope": {"money_limit": 0, "model_call_limit": 0, "time_limit_minutes": 0, "retry_limit": 0, "stop_loss": "s"}}]
    src = Path(j2hp.__file__).read_text(encoding="utf-8")
    assert src.count("self.PRICE_FMT") == 2 and "self.GRANT_FMT + ' (what you fund" not in src


# ---- P25 (D251): the budget cap only from J2_BUDGET_CAP; every raise is the Requester's own ------------------------------------
def test_p25_the_cap_comes_from_j2_budget_cap_only_when_it_is_set(tmp_path):
    with fresh_j2(tmp_path / "a", J2_BUDGET="100") as mod:
        assert mod.BUDGET_CAP is None and mod.budget_room(100) == float("inf")      # J2 made it twice the budget
    with fresh_j2(tmp_path / "b", J2_BUDGET="100", J2_BUDGET_CAP="150") as mod:
        assert mod.BUDGET_CAP == 150 and mod.budget_room(100) == 50


def test_p25_without_a_cap_a_raise_adds_all_and_its_option_names_no_most(j2, make_run, monkeypatch):
    monkeypatch.setattr(j2, "BUDGET_CAP", None)
    run = make_run()
    run.budget = 100
    run._raise_budget(500, "the Requester's answer")
    assert run.budget == 600 and j2.own_number(j2.budget_room(600)) == "Or type your own number"
    monkeypatch.setattr(j2, "BUDGET_CAP", 650)
    run._raise_budget(500, "the Requester's answer")
    assert run.budget == 650 and j2.own_number(j2.budget_room(600)) == "Or type your own number, up to 50"


LIMIT_Q = {"question": "Add more and keep going, or finish as it is?", "options": ["Add 30 work credits and keep going", "Finish as it is"],
           "budget": [30, 0]}


def test_p25_a_raise_question_shows_the_credits_approved_so_far(j2, make_run, monkeypatch):
    monkeypatch.setattr(j2, "BUDGET_CAP", None)
    run = make_run()
    run.budget = 100
    assert run._so_far() == "So far: 100 work credits approved."
    run._raise_budget(30, "the Requester's answer")
    assert run._so_far() == "So far: 100 + 30 = 130 work credits approved."
    run._ask_user("The work you approved is used up.", [dict(LIMIT_Q)], "limit", handoff={"kind": "limit", "choices": ["continue", "ship"]})
    assert run.paused["questions"][0]["question"].endswith(" So far: 100 + 30 = 130 work credits approved."), run.paused
    other = make_run()
    other._ask_user("Which one?", [{"question": "Which layout?", "options": ["A", "B"]}], "limit", handoff={"kind": "limit"})
    assert "So far" not in other.paused["questions"][0]["question"]          # a question that adds no credits shows no total
    asks = make_run()
    asks.budget = 100
    asks._ask_user("Over its envelope.", [{"question": "Run W-2 for 20 more?", "options": ["Yes", "No"]}], "approval")
    assert asks.paused["questions"][0]["question"].endswith(" So far: 100 work credits approved.")


@pytest.mark.parametrize("kind", ["approval", "ruling_budget"])
def test_p25_decide_for_me_never_approves_a_raise(j2, make_run, kind):
    run = make_run()
    run.auto = True
    run.paused = {"kind": kind, "questions": [{"question": "Add 20 work credits?", "options": []}], "handoff": {}, "msg": 1}
    assert run._auto_choice(run.paused)[0] == "Yes, approve it."          # still what the Simple view suggests
    assert run._auto_pick() is None                                     # but only the Requester answers it


def test_p25_decide_for_me_waits_on_a_limit_whose_pick_adds_credits_and_since_p29_on_every_limit(j2, make_run):
    run = make_run()
    run.auto = True
    run.paused = {"kind": "limit", "questions": [dict(LIMIT_Q)], "handoff": {"choices": ["continue", "ship"]}, "msg": 1}
    assert run._auto_pick() is None
    run.paused = {"kind": "limit", "questions": [{"question": "q", "options": ["Leave out the stories", "Finish as it is"]}],
                  "handoff": {"choices": ["drop", "ship"]}, "msg": 1}
    assert run._auto_pick() is None                                     # P29 (D431): a limit question is the Requester's own
    assert run._auto_choice(run.paused)[:2] == ("Option 1", "Leave out the stories")      # still what the Simple view suggests


# ---- P26 (D421, D422): dollar mode (J2_USD_BUDGET). Part 1: the run's cost from its AI calls --------------------------------------
def test_p26_call_usd_takes_the_reported_price_or_estimates_from_tokens(j2):
    assert j2.call_usd({"usd": 0.12, "tokens": {"input": 1000, "output": 10}}, None) == (0.12, False)      # reported
    assert j2.call_usd({"usd": 0.0, "tokens": {"input": 9, "output": 1}}, 1.0) == (0.0, False)             # a rate card's (or a free) price
    usd, est = j2.call_usd({"usd": None, "tokens": {"input": 900_000, "output": 100_000}}, 4e-6)            # at the run's own rate
    assert est is True and usd == pytest.approx(4.0)
    usd, est = j2.call_usd({"tokens": {"input": 900_000, "output": 100_000}}, None)                         # no priced call yet: fallback
    assert est is True and usd == pytest.approx(j2.USD_PER_MTOK_FALLBACK) and j2.USD_PER_MTOK_FALLBACK == 3.18
    usd, est = j2.call_usd({"tokens": None, "chars": {"prompt": 3_000_000, "reply": 1_000_000}}, None)        # mock: characters / 4
    assert est is True and usd == pytest.approx(3.18)


@pytest.mark.parametrize("x, text", [(20, "$20"), (20.4, "$20.40"), (1.25, "$1.25"), (0.004, "$0.01"), (0, "$0"), (10000, "$10,000")])
def test_p26_fmt_usd(j2, x, text):
    assert j2.fmt_usd(x) == text


@pytest.mark.parametrize("text, amount", [("Add $10 and keep going", 10.0), ("$12.50", 12.5), ("add 10 dollars", 10.0), ("Add $ 1,000 please", 1000.0),
                                          ("add 30", None), ("Option 1", None), ("", None)])
def test_p26_parse_usd(j2, text, amount):
    assert j2.parse_usd(text) == amount


def logged(run, j2, meta):
    from sutra_app.engine import llm
    llm.LAST_META.clear()
    llm.LAST_META.update(meta)
    return run._log_call("identity", "", "s" * 400, "u" * 400, "r" * 200, {}, 0.1)


def test_p26_cost_is_summed_from_reported_usd_and_unpriced_calls_are_estimated(tmp_path):
    with fresh_j2(tmp_path, J2_USD_BUDGET="20") as j2:
        assert (j2.USD_BUDGET, j2.USD_CAP) == (20.0, None)
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261104-100001-7f3a")
        assert (run.usd_used, run.usd_limit, run.usd_raises, run.usd_estimated_calls) == (0.0, 20.0, [], 0)
        logged(run, j2, {"provider": "claude", "usd": 0.5, "input_tokens": 90_000, "output_tokens": 10_000})
        assert run.usd_used == pytest.approx(0.5) and run.usd_estimated_calls == 0
        rec = logged(run, j2, {"provider": "codex", "input_tokens": 18_000, "output_tokens": 2_000})          # no price: the run's $5 per million
        assert rec["usd_estimated"] is True and rec["usd_counted"] == pytest.approx(0.1)
        assert run.usd_used == pytest.approx(0.6) and run.usd_estimated_calls == 1 and run.usd_estimated_by == {"codex": 1}
        rows = [json.loads(line) for line in Path(run.dir, "calls.jsonl").read_text(encoding="utf-8").splitlines()]
        assert [r.get("usd_counted") for r in rows] == [0.5, pytest.approx(0.1)] and rows[1]["usd_estimated"] is True
        assert run._usd_metrics() == {"usd": {"used": 0.6, "limit": 20.0, "approved": [20.0], "estimated_calls": 1}}


def test_p26_off_without_env_is_unchanged(j2, make_run):
    assert j2.USD_BUDGET is None
    run = make_run()
    rec = logged(run, j2, {"provider": "claude", "usd": 0.5, "input_tokens": 90_000, "output_tokens": 10_000})
    assert "usd_counted" not in rec and "usd_estimated" not in rec and run.usd_used == 0.0 and run._usd_metrics() == {}


# ---- P26 part 2 (D422): the dollar limit, credit top-ups by code, the dollar question ---------------------------------------------
@pytest.fixture
def usd_j2(tmp_path):
    with fresh_j2(tmp_path / "usd-env", J2_USD_BUDGET="20") as mod:
        yield mod


def usd_run(mod, tmp_path, name="j2-20261104-100009-7f3a"):
    return mod.J2Run(run_dir=tmp_path / "runs" / name)


def built_run(mod, tmp_path, name="j2-20261104-100011-7f3a"):
    """A run that has made the Brew Lab site in mock mode (a generous limit), then stands still: the handlers below need its
    output and charter."""
    run = usd_run(mod, tmp_path, name)
    run.usd_limit = 10_000.0
    say(run, BREW_LAB)
    run.review_thread.join(10)
    run.paused, run.usd_used, run.usd_limit, run.usd_raises = None, 15.4, 20.0, []      # dollars left: a state the gate allows (D467)
    return run


def test_p26_starting_credits_follow_the_dollar_limit_and_j2_budget_is_ignored(tmp_path):
    with fresh_j2(tmp_path / "a", J2_USD_BUDGET="20", J2_BUDGET="100") as mod:
        assert mod.BUDGET == math.ceil(20 / mod.USD_PER_CREDIT) == 1070 and mod.USD_PER_CREDIT == 0.0187
        assert usd_run(mod, tmp_path).budget == 1070
    with fresh_j2(tmp_path / "b", J2_BUDGET="100") as mod:
        assert mod.BUDGET == 100 and mod.USD_BUDGET is None


def test_p26_top_up_follows_the_dollars_left_without_a_question(usd_j2, tmp_path):
    run = usd_run(usd_j2, tmp_path)
    run.budget, run.spent, run.usd_used = 10, 10, 19.9
    assert run._top_up(5) is True and run.budget == 15                      # $0.10 left buys 5 credits at $0.0187
    assert run.raises[-1] == {"cycle": 0, "asked": 5, "from": 10, "to": 15, "why": "code top-up from dollars left", "code": True}
    assert run._top_up(6) is False and run.budget == 15 and run.paused is None
    assert not any("work credits" in str(m["text"]) for m in run.chat), "D700 (P207): a top-up is an event, not a chat line in credits"


def test_p26_approval_is_funded_by_code(usd_j2, tmp_path, monkeypatch):
    run = usd_run(usd_j2, tmp_path)
    w = {"id": "W-1", "name": "Menu", "cost": 50}
    monkeypatch.setattr(run, "_wf", lambda wid: w)
    run.budget, run.spent = 20, 0
    run._identity_approval({"wid": "W-1", "over": ["money 50 > 20"]})
    assert run.paused is None and run.turn == "priority" and run.handoff["kind"] == "envelope" and run.budget >= 50
    assert run.raises[-1]["code"] is True


def test_p26_ruling_over_budget_is_funded_by_code(usd_j2, tmp_path, monkeypatch):
    run = built_run(usd_j2, tmp_path)
    table = [{"id": "W-1", "name": "Menu", "cost": 50, "envelope": {"money_limit": 50, "model_call_limit": 2, "retry_limit": 1}}]
    c = {"id": "C-1", "identity": [{"say": "Build the menu."}], "pending_winner": "adaptation", "ruled_wfs": table}
    settled, agreed = [], []
    monkeypatch.setattr(run, "_conflict", lambda cid: c)
    monkeypatch.setattr(run, "_settle", lambda conflict, winner, note: settled.append((winner, note)))
    monkeypatch.setattr(run, "_agree", lambda wfs, counter=False: agreed.append(wfs))
    monkeypatch.setattr(run, "_save_conflicts", lambda: None)
    run.budget = run.spent = 10
    run.usd_used = 0.0
    run._priority_prices_ruling({"conflict": "C-1", "table": table})
    assert run.paused is None and agreed == [table] and settled[-1][0] == "adaptation"
    assert run.budget - run.spent >= 50 and run.raises[-1]["code"] is True


def test_p26_raise_from_need_at_run_ratio_half_without_need_and_cap_room(usd_j2, tmp_path, monkeypatch):
    run = usd_run(usd_j2, tmp_path)
    run.spent, run.usd_used = 100, 4.0                                       # $0.04 per credit in this run
    run.call_log = run.call_log + [{}] * usd_j2.USD_RATE_MIN_CALLS           # its own rate counts from its 8th call (R2-1)
    assert run._usd_raise(50) == 2.0
    assert run._usd_raise(None) == 10.0                                     # half of $20
    run.usd_limit = 31
    assert run._usd_raise(None) == 16.0                                     # above $10: to the dollar
    run.usd_limit, run.usd_used = 2, 2
    assert run._usd_raise(None) == 1.0                                      # never below $1
    monkeypatch.setattr(usd_j2, "USD_CAP", 25.0)
    run.usd_limit = 20
    assert run._usd_raise(None) == 5.0                                      # the cap's room
    run.usd_limit = 25
    assert run._usd_raise(None) == 0                                        # at the cap: no raise


def test_p26_no_cap_unless_set(usd_j2, tmp_path):
    assert usd_j2.USD_CAP is None
    run = usd_run(usd_j2, tmp_path)
    run._usd_add(5000, "Add $5000")
    assert run.usd_limit == 5020


def test_p157_an_approved_raise_is_posted_with_its_amounts_so_the_host_raises_the_project_too(usd_j2, tmp_path):
    """D634 (SUT-79): the raise's line carries {from, to}; the host's say event and the projector read it, never the words."""
    run = usd_run(usd_j2, tmp_path)
    run._usd_add(20, "Add $20")
    line = next(m for m in run.chat if m.get("usd_raise"))      # by its field, not its place: P158 (D635) says the raise back after it
    assert line["who"] == "system" and line["usd_raise"] == {"from": 20.0, "to": 40.0}, line


USD_Q = {"question": "This run has used $15.40 of $20 (API price). Add $10? So far: $20 approved.",
         "options": ["Add $10 and keep going: you get more of the missing parts built. Or type your own amount", "Finish as it is: you get the site"],
         "budget": [10.0, 0]}


def answer_usd(run, text, q=None):
    h = {"kind": "requester_answered", "limit": "Dollar limit", "choices": ["continue", "ship"], "resume": None, "usd": True,
         "asked": [dict(q or USD_Q)], "answer": text}
    run._identity_hears_requester(h)


def test_p26_typed_over_5x_is_asked_back_and_a_click_confirms(usd_j2, tmp_path):
    run = built_run(usd_j2, tmp_path)
    answer_usd(run, "Add $150 and keep going")
    p = run.paused
    assert p and p["kind"] == "limit" and run.usd_limit == 20 and run.usd_raises == []
    assert p["questions"][0]["question"].startswith("This run has used $15.40 of $20 (API price). Add $150? So far: $20 approved.")
    assert p["questions"][0]["options"][0].startswith("Add $150 and keep going") and p["questions"][0]["budget"][0] == 150
    said = [m["text"] for m in run.chat if m.get("who") == "identity"][-1]
    assert "You typed $150, more than 5 times this run's limit of $20. Pick it to confirm, or choose another option." in said
    assert p["handoff"]["usd"] is True
    run.paused = None
    answer_usd(run, "Option 1", p["questions"][0])                          # a click is never checked
    assert run.usd_limit == 170 and len(run.usd_raises) == 1


def test_p26_typed_under_5x_is_applied_and_the_model_add_is_ignored(usd_j2, tmp_path):
    run = built_run(usd_j2, tmp_path)
    answer_usd(run, "Add $30 and keep going")
    assert run.usd_limit == 50 and run.usd_raises[0]["from"] == 20 and run.usd_raises[0]["to"] == 50
    assert run._usd_so_far().startswith("So far: $20 + $30 = $50 approved.")
    other = built_run(usd_j2, tmp_path, "j2-20261104-100010-7f3a")
    answer_usd(other, "add 30")                                             # no dollar amount: asked again, never the model's reading (D467)
    assert other.usd_limit == 20 and other.paused["handoff"].get("reasked")
    other.paused = None
    answer_usd(other, "Option 1")                                           # the option's own $10
    assert other.usd_limit == 30


def test_p26_estimated_calls_are_named(usd_j2, tmp_path):
    run = usd_run(usd_j2, tmp_path)
    run.usd_estimated_calls, run.usd_estimated_by = 3, {"codex": 3}
    assert run._so_far() == "So far: $20 approved. 3 calls estimated: Codex reports no price."


def test_p26_decide_for_me_never_answers_the_dollar_question(usd_j2, tmp_path):
    run = usd_run(usd_j2, tmp_path)
    run.auto = True
    run.paused = {"kind": "limit", "questions": [dict(USD_Q)], "handoff": {"choices": ["continue", "ship"], "usd": True}, "msg": 1}
    assert run._auto_pick() is None and run.snapshot()["paused"]["auto_waits"] is True


def test_p26_spec_fields_bounds_and_old_credit_keys(tmp_path):
    from pydantic import ValidationError
    from sutra_app.engine.spec import EngineSettings
    s = EngineSettings()
    assert (s.usd_budget, s.usd_cap) == (20.0, None) and s.to_env()["J2_USD_BUDGET"] == "20.0" and "J2_USD_CAP" not in s.to_env()
    assert EngineSettings(usd_budget=12.5, usd_cap=100).to_env()["J2_USD_CAP"] == "100.0"
    for bad in ({"usd_budget": 0.5}, {"usd_budget": 10_001}, {"usd_cap": 0}, {"usd_budget": float("nan")}):
        with pytest.raises(ValidationError):
            EngineSettings(**bad)
    assert EngineSettings(budget=250, budget_cap=500, limit_add=40).budget == 250       # stored credit settings stay valid


# ---- P28 (D431): the same build failure twice in a row, across workflows, stops the cycle -------------------------------------
# Beta run j2-20261118-071410-17e1 (Bean There): every builder failed with "changed outside its folder: agent_live.json,
# events.jsonl, snapshot.json", and Adaptation replaced the failed workflow six times (W-1, W-6, W-7, W-11, W-12, W-13).
OUTSIDE_17E1 = ["agent_live.json", "events.jsonl", "snapshot.json"]


def failed_receipts(*pairs, text="a check"):
    """A built workflow whose one atom's latest receipts fail with these (type, evidence) pairs; `text` is the check's own wording."""
    return [{"id": "a1", "results": [{"check": f"{text} {n}", "type": t, "evidence": e, "pass": False}
                                     for n, (t, e) in enumerate(pairs)] + [{"check": "ok", "type": "file-exists", "evidence": "x", "pass": True}]}]


def test_p28_build_failure_outside_write_in_any_order_is_the_same_and_another_file_set_is_not(j2):
    one = {"id": "W-1", "name": "Write the exact copy sheet", "status": "failed", "failure": ["outside_write", list(OUTSIDE_17E1)]}
    six = {"id": "W-6", "name": "Write the copy sheet again", "status": "failed", "failure": ["outside_write", OUTSIDE_17E1[::-1]]}
    other = {"id": "W-7", "name": "Write the exact copy sheet", "status": "failed", "failure": ["outside_write", ["notes.txt"]]}
    assert j2.build_failure(one) == j2.build_failure(six) == ("outside_write", tuple(OUTSIDE_17E1))
    assert j2.build_failure(other) != j2.build_failure(one)          # the same name, another cause: not the same failure


def test_p28_build_failure_of_failed_checks_reads_type_and_evidence_never_the_name_or_check_text(j2):
    a = {"id": "W-2", "name": "Build the menu", "status": "done", "atoms": failed_receipts(("file-exists", "index.html not found"))}
    b = {"id": "W-5", "name": "Rebuild the menu section", "status": "done",
         "atoms": failed_receipts(("file-exists", "index.html not found"), text="the menu page is there")}
    c = {**b, "atoms": failed_receipts(("file-exists", "menu.html not found"))}
    assert j2.build_failure(a) == j2.build_failure(b) == ("checks", (("file-exists", "index.html not found"),))
    assert j2.build_failure(c) != j2.build_failure(a)


def test_p28_build_failure_is_none_for_a_pass_and_failed_for_a_record_from_before(j2):
    passed = {"id": "W-3", "status": "done", "atoms": [{"id": "a1", "results": [{"type": "file-exists", "evidence": "x", "pass": True}]}]}
    assert j2.build_failure(passed) is None and j2.build_failure({"id": "W-4", "status": "registered"}) is None
    assert j2.build_failure({"id": "W-1", "status": "failed"}) == ("failed", "")


def test_p28_a_builder_tool_fault_keeps_every_outside_file_sorted(j2, make_run):
    assert j2.BuilderToolFault("outside", "x", files=["b", "a"]).files == ["a", "b"]
    assert j2.BuilderToolFault("limits", "x").files == []
    run = make_run()
    run.post("user", "go")
    names = {f"n{i}.txt": "x" for i in range(7)}                     # the message names 5 of them; the fault keeps all 7
    with pytest.raises(j2.BuilderToolFault) as e:
        tools_call(j2, run, extra=names)
    assert e.value.files == sorted(names) and "and 2 more" in str(e.value)


DONE_17E1 = ["The page shows the business name Bean There and its address 12 Park Road.",
             "The page shows the opening hours 7am-6pm daily.",
             "The page shows a menu listing espresso £2.50, flat white £3.20 and croissant £2.80.",
             "The page has no JavaScript errors, no horizontal overflow at 360px and 1280px, and every in-page link points to an "
             "existing section."]


@pytest.fixture
def replay_17e1(j2, make_run, monkeypatch):
    """Replay A: run 17e1's website run (4 done-when items, 100 credits) with builder tools on. A build whose `fault` entry
    is a file list fails as the run's builders did (the CLI wrote those files outside its folder); None builds and passes.
    Returns (run, add, fault, builder_calls)."""
    run = make_run()
    run.post("user", "A one-page website for Bean There")
    run._apply_output("website")
    run.goal, run.budget = {"statement": "Bean There", "done_when": list(DONE_17E1)}, 100
    cwd = Path(run.dir) / "out"
    cwd.mkdir(parents=True, exist_ok=True)
    tools = {"tools": ["Write"], "allow": ["Write"], "cwd": str(cwd), "root": str(run.dir), "usd": 1.0, "log_chars": 200,
             "max_files": 50, "max_bytes": 1_000_000}
    monkeypatch.setattr(run, "_builder_tools", lambda: tools)
    fault, builder_calls, real_call = {"files": list(OUTSIDE_17E1)}, [], run.call

    def call(fn, fmt, task, mock, **kw):
        if not str(fn).startswith("W-"):
            return real_call(fn, fmt, task, mock, **kw)
        builder_calls.append(fn)
        if fault["files"] is None:
            (cwd / run._main_file()).write_text("<!doctype html><title>Bean There</title><main>Bean There</main>")
            return {"say": "built", "human_output": "I built it.", "atom_human_output": "Built."}
        files = fault["files"]
        raise j2.BuilderToolFault("outside", "changed outside its folder: " + ", ".join(files), files=files)
    monkeypatch.setattr(run, "call", call)

    def add(wid, name, cost=6, checks=(), **kw):
        j2.add_workflow_agent(wid)
        w = {"id": wid, "name": name, "section": wid, "status": "registered", "cost": cost, "charged": True, "cycle": 1,
             "envelope": {"money_limit": cost, "model_call_limit": 2, "retry_limit": 1}, "calls_used": 0, "retries_used": 0,
             "outputs": ["copy.md"], "covers": [], "covers_text": [], "dependencies": [], "kind": "build",
             "atoms": [{"id": f"{wid}.a1", "goal": name, "verification": list(checks)}], **kw}
        run.workflows.append(w)
        run._recalc_spent()
        return w
    return run, add, fault, builder_calls


def test_p28_replay_17e1_stops_after_the_second_identical_failure(replay_17e1):
    run, add, fault, calls = replay_17e1
    add("W-1", "Write the exact copy sheet")
    run._turn_workflow_agent({"wid": "W-1"})
    assert run.turn == "coordination" and run._wf("W-1")["failure"] == ["outside_write", OUTSIDE_17E1]
    add("W-6", "Write the exact copy sheet", replaces="W-1")       # Adaptation's reworded replacement
    run._turn_workflow_agent({"wid": "W-6"})
    assert run.turn == "identity" and run.handoff["kind"] == "limit", run.handoff
    assert run.handoff["reason"] == ("The same failure came back twice in a row: W-1 and W-6 both failed (changed files outside "
                                     "its folder: agent_live.json, events.jsonl, snapshot.json), so another attempt would likely "
                                     "repeat it.")
    assert calls == ["W-1", "W-6"] and run.spent == 12 and run.repeat_steps == ["W-1", "W-6"]
    assert [e for e in run.events if e["type"] == "repeat" and "W-1 and W-6" in json.dumps(e)]


def test_p28_a_different_file_set_is_not_the_same_failure(replay_17e1):
    run, add, fault, _ = replay_17e1
    add("W-1", "Write the exact copy sheet")
    run._turn_workflow_agent({"wid": "W-1"})
    fault["files"] = ["notes.txt"]
    add("W-6", "Write the exact copy sheet", replaces="W-1")
    run._turn_workflow_agent({"wid": "W-6"})
    assert run.turn == "coordination" and run.repeat_steps == []


def test_p28_a_passing_build_in_between_clears_it(replay_17e1):
    run, add, fault, _ = replay_17e1
    add("W-1", "Write the exact copy sheet")
    run._turn_workflow_agent({"wid": "W-1"})
    fault["files"] = None
    add("W-2", "Build the page base")
    run._turn_workflow_agent({"wid": "W-2"})
    assert run._wf("W-2")["status"] == "done" and run.last_failure is None
    fault["files"] = list(OUTSIDE_17E1)
    add("W-6", "Write the exact copy sheet", replaces="W-1")
    run._turn_workflow_agent({"wid": "W-6"})
    assert run.turn == "coordination", run.handoff


def test_p28_the_same_failed_checks_across_reworded_workflows_stop_and_keep_going_resumes_atom_failed(replay_17e1):
    run, add, fault, _ = replay_17e1
    fault["files"] = None                                            # both build, and the same check fails on the same evidence
    menu = {"type": "file-exists", "target": "menu.html", "expect": True}
    add("W-4", "Build the menu section", checks=[{**menu, "text": "The menu page is there"}])
    run._turn_workflow_agent({"wid": "W-4"})
    assert run.turn == "adaptation" and run.handoff["kind"] == "atom_failed"
    add("W-9", "Build the menu section from the charter", checks=[{**menu, "text": "menu.html exists in the folder"}])
    run._turn_workflow_agent({"wid": "W-9"})
    assert run.turn == "identity" and run.handoff["kind"] == "limit", run.handoff
    assert run.handoff["reason"].startswith("The same failure came back twice in a row: W-4 and W-9 both failed (the same "
                                            "checks failed: file-exists: ")
    assert run.handoff["resume"]["to"] == "adaptation" and run.handoff["resume"]["handoff"]["kind"] == "atom_failed"
    assert run.handoff["resume"]["handoff"]["wid"] == "W-9"


def test_p28_a_keep_going_answer_does_not_clear_the_memory(replay_17e1):
    """OQ-1: "keep going" changes nothing about the cause, so the next identical failure asks again (run 17e1 went on to
    W-12 and W-13 after "Option 1")."""
    run, add, fault, calls = replay_17e1
    for wid in ("W-1", "W-6"):
        add(wid, "Write the exact copy sheet")
        run._turn_workflow_agent({"wid": wid})
    run._identity_limit(run.handoff)
    p = run.paused
    assert p and p["kind"] == "limit" and p["handoff"]["choices"][0] == "continue", p
    run.paused = None
    run._identity_hears_requester({**p["handoff"], "asked": p["questions"], "answer": "Option 1"})
    add("W-11", "Build the page base and intro from the charter", outputs=["index.html"])
    run._turn_workflow_agent({"wid": "W-11"})
    assert run.turn == "identity" and run.handoff["kind"] == "limit" and "W-6 and W-11" in run.handoff["reason"], run.handoff
    assert calls == ["W-1", "W-6", "W-11"]


def copy_sheet(cause=None, **kw):
    """A proposal after Replay A: by default the page base again, covering item 1 as the repeated step did, and writing
    index.html as nearly every page workflow does."""
    atom = {"id": "a1", "goal": "write the page base", "context": ["charter"], "constraints": ["only the folder"],
            "how": {"kind": "AI", "agent": "Builder", "steps": "write index.html"},
            "expected_output": [{"text": "index.html exists", "kind": "file", "target": "index.html"}],
            "verification": [{"text": "index.html exists", "type": "file-exists", "target": "index.html", "expect": True}]}
    return {"name": "Build the page base into the output folder", "kind": "build", "goal_gap": "the page base",
            "outputs": ["index.html"], "completion_check": "index.html exists", "covers": [1], "dependencies": [], "atoms": [atom],
            "parts": ["page_section"], "cost": 10, **({"cause_change": cause} if cause is not None else {}), **kw}


def repeated(replay_17e1):
    """Replay A on the page base (run 17e1's W-7 and W-11: covers item 1, writes index.html)."""
    run, add, fault, calls = replay_17e1
    for wid in ("W-1", "W-6"):
        add(wid, "Build the page base and intro from the charter", covers=[1], covers_text=[DONE_17E1[0]], outputs=["index.html"])
        run._turn_workflow_agent({"wid": wid})
    assert run.repeat_steps == ["W-1", "W-6"]
    return run


def test_p28_a_redo_of_a_repeated_step_without_cause_change_is_rejected(replay_17e1):
    run = repeated(replay_17e1)
    why = ("it redoes W-1 and W-6, which failed the same way twice, and its cause_change is empty: say what is different about "
           "the cause this time")
    for cause in (None, "", "  "):                                    # it covers their item 1
        reg, refused, _ = run._register([copy_sheet(cause)])
        assert not reg and refused == [f"Build the page base into the output folder ({why})"], refused
    reg, refused, _ = run._register([copy_sheet(replaces=["W-6"], covers=[], outputs=["copy.md"], parts=["styling"], cost=5)])
    assert not reg and "(it redoes W-6, which failed the same way twice, and its cause_change is empty" in refused[0], refused
    reg, refused, _ = run._register([copy_sheet("write the page into out/, not the run folder")])
    assert [w["name"] for w in reg] == ["Build the page base into the output folder"] and not refused, refused
    assert reg[0]["cause_change"] == "write the page into out/, not the run folder"


def test_p28_a_proposal_for_other_items_needs_no_cause_change_even_when_it_writes_the_same_file(replay_17e1):
    """Owner's follow-up to D431: only replacing the failed workflow or covering its items is a redo; sharing index.html,
    which nearly every page workflow writes, is not."""
    run = repeated(replay_17e1)
    menu = copy_sheet(name="Build the menu section", covers=[3])                  # outputs ["index.html"], like W-1 and W-6
    reg, refused, _ = run._register([menu])
    assert [w["name"] for w in reg] == ["Build the menu section"] and not refused, refused
    assert "cause_change" not in reg[0]


def test_p28_the_prompt_lines_appear_only_after_a_repeat(replay_17e1, monkeypatch):
    run, add, fault, calls = replay_17e1
    seen = {}

    class Seen(Exception):
        pass

    def spy(fn, fmt, task, mock, **kw):
        seen[fn] = task
        raise Seen
    table = [{**copy_sheet("write the copy into out/"), "id": "p1"}]      # it covers item 1, as W-1 and W-6 did

    def prompts():
        seen.clear()
        with monkeypatch.context() as mp:
            mp.setattr(run, "call", spy)
            for turn, h in ((run._turn_adaptation, {"kind": "propose", "why": "x"}), (run._turn_priority, {"kind": "price", "table": table})):
                with pytest.raises(Seen):
                    turn(h)
        return seen["adaptation"], seen["priority"]
    adapt, prio = prompts()
    assert "cause_change" not in adapt and "cause_change" not in prio.split("ON THE TABLE")[1].split("]")[-1]
    assert "FAILED THE SAME WAY TWICE" not in adapt + prio
    for wid in ("W-1", "W-6"):
        add(wid, "Build the page base and intro from the charter", covers=[1], covers_text=[DONE_17E1[0]], outputs=["index.html"])
        run._turn_workflow_agent({"wid": wid})
    adapt, prio = prompts()
    assert ("W-1 and W-6 failed the same way twice (changed files outside its folder: agent_live.json, events.jsonl, "
            "snapshot.json)") in adapt and '"cause_change"' in adapt and "the validator rejects it" in adapt
    assert ('REDOES A STEP THAT FAILED THE SAME WAY TWICE: {"p1": "write the copy into out/"}. If a cause_change names '
            "nothing new about the cause, the money buys the same failure: REFUSE it with that reason.") in prio


# ---- P29 (D431): with nothing built, no option that leaves nothing to build, and never Done ---------------------------------------
# Replay B: run 17e1's [81]-[90]. No site, the 4 items, one audit at version 0 failing them, 100 of 100 credits spent; Identity's
# question offered "Leave out" all four items, "Option 2" was picked, and Identity then declared the run done with no site.
def audit_v0(crit, failing, output="website", version=0):
    return {"cycle": 1, "version": version, "output": output, "rubric": [], "conditions": [], "all_pass": not failing,
            "mechanical": {"available": False, "note": "nothing was built"},
            "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": c not in failing,
                         "verdict": "FAIL" if c in failing else "PASS", "note": ""} for i, c in enumerate(crit, 1)]}


@pytest.fixture
def nothing_built(make_run):
    def make(failing=DONE_17E1):
        run = make_run()
        run.post("user", "A one-page website for Bean There")
        run._apply_output("website")
        run.goal, run.budget, run.spent = {"statement": "Bean There", "done_when": list(DONE_17E1)}, 100, 100
        run.audits = [audit_v0(DONE_17E1, failing)]
        assert not run.sites
        run._identity_limit({"reason": "The same failure came back twice in a row, so another cycle would likely repeat it."})
        return run
    return make


def test_p29_replay_17e1_offers_no_leave_out_that_leaves_nothing_with_nothing_built(nothing_built):
    run = nothing_built()
    h, opts = run.paused["handoff"], run.paused["questions"][0]["options"]
    assert "drop" not in h["choices"], (h["choices"], opts)
    assert not [o for o in opts if o.startswith("Finish as it is")]
    assert h["choices"] == ["continue", "ship"] and opts[-1] == "Stop here: nothing is built yet, so you get no site", opts


def test_p29_a_partial_leave_out_is_still_offered(nothing_built):
    """OQ-4: narrowing the scope is not shipping as is."""
    run = nothing_built(failing=[DONE_17E1[2]])
    h = run.paused["handoff"]
    assert "drop" in h["choices"] and h["drop_texts"] == [DONE_17E1[2]], h


def test_p29_leaving_everything_out_with_nothing_built_stops_never_done(nothing_built, monkeypatch):
    run = nothing_built(failing=[DONE_17E1[2]])
    p, real = run.paused, run.call
    monkeypatch.setattr(run, "call", lambda fn, *a, **kw: {"decision": "drop", "drop_items": [1, 2, 3, 4], "to_requester": "Sure.",
                                                           "to_agents": "", "confirmed": [], "still_to_be_confirmed": []}
                        if fn == "identity" else real(fn, *a, **kw))
    run.paused = None
    run._identity_hears_requester({**p["handoff"], "asked": p["questions"], "answer": "Leave all of it out"})
    assert re.fullmatch(r"Stopped on the Requester's decision \(.*\): nothing was built\.", run.outcome or ""), run.outcome
    assert run.goal["done_when"] == DONE_17E1 and run.turn is None
    assert run.last_limit["decision"] == "stop"
    run._write_summary()
    assert json.loads((Path(run.dir) / "summary.json").read_text())["status"] == "stopped"
    from sutra_app.orchestrator.stopwords import plain_outcome
    assert plain_outcome(run.outcome) == "It stopped: nothing was built."


def test_p29_workable_is_false_for_an_audit_at_version_0_and_unchanged_without_a_version(j2):
    a = audit_v0(DONE_17E1, [], output="prd")
    assert j2.workable(a) == ["nothing has been built yet"]
    old = {k: v for k, v in a.items() if k != "version"}
    assert j2.workable(old) == [] and j2.workable({**a, "version": 1}) == []


def test_p29_identity_cannot_declare_a_document_done_with_nothing_built(make_run, monkeypatch):
    run = make_run()
    run.post("user", "A PRD for Bean There")
    run._apply_output("prd")
    crit = ["The PRD names the users.", "The PRD lists the goals."]
    run.goal, run.budget, run.spent = {"statement": "PRD", "done_when": crit}, 100, 0
    run.audits = [audit_v0(crit, [], output="prd")]
    real = run.call
    monkeypatch.setattr(run, "call", lambda fn, *a, **kw: {"to_requester": "Your PRD is ready.", "to_agents": "", "done": True,
                                                           "clause": "done_when", "next": "Requester"}
                        if fn == "identity" else real(fn, *a, **kw))
    run._identity_audit({})
    assert run.turn == "adaptation" and not str(run.outcome or "").startswith("Done"), (run.turn, run.outcome)


def test_p29_decide_for_me_never_answers_a_limit_question_nor_the_repeat_question(replay_17e1, nothing_built):
    """Decide for me answered a second limit question with its last option (run 17e1: drop everything with nothing built).
    A limit question, the P28 repeat question among them, waits for the Requester, as the dollar question does (P26)."""
    run, add, fault, _ = replay_17e1
    for wid in ("W-1", "W-6"):
        add(wid, "Write the exact copy sheet")
        run._turn_workflow_agent({"wid": wid})
    run._identity_limit(run.handoff)
    run.auto = True
    assert run.paused["kind"] == "limit" and run._auto_pick() is None and run.snapshot()["paused"]["auto_waits"] is True
    second = nothing_built(failing=[DONE_17E1[2]])
    second.auto, second.auto_log = True, [{"kind": "limit"}]       # a second limit question: it took the last option
    assert second._auto_pick() is None and second.snapshot()["paused"]["auto_waits"] is True
    second.paused = {"kind": "limit", "questions": [{"question": "q", "options": ["Leave out the stories", "Finish as it is"]}],
                     "handoff": {"choices": ["drop", "ship"]}, "msg": 1}
    assert second._auto_pick() is None


# ---- P29 (D431, follow-up): the same necessary condition unmet for the same reason in two audits in a row stops the cycle ---------
# Beta run j2-20261123-103238-3429 (Pulse, 23 Nov): the charter listed no files and no test, so the gate conditions C1 ("the
# charter lists no files") and C2 ("the test '' is not a file in the folder") failed in every audit while the done-when results
# moved, and the run kept building. The run's folder is not on this Mac: the audits are rebuilt from that description, with the
# conditions' evidence made by code (_conditions on the folder) as in the run.
PULSE_DONE_WHEN = ["pulse.py prints the CPU and memory use every second.", "test_pulse.py checks pulse.py's output format and passes."]


@pytest.fixture
def pulse_run(j2ft, tmp_path):
    def make():
        run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261123-103238-3429")
        run.post("user", "Build pulse.py, a tiny system monitor, with a test")
        run._apply_output(FT)
        run.goal, run.budget, run.spent = {"statement": "Pulse", "done_when": list(PULSE_DONE_WHEN)}, 100, 40      # no files, no test
        os.makedirs(run._out_dir(), exist_ok=True)
        (Path(run._out_dir()) / "pulse.py").write_text("print('cpu 3% mem 41%')\n")
        run.sites = ["pulse.py"]
        return run
    return make


def pulse_audit(run, cycle, failing):
    conds = run._conditions("pulse.py")
    return {"cycle": cycle, "version": len(run.sites), "output": run.output, "rubric": [], "conditions": conds, "all_pass": False,
            "mechanical": {},
            "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": c not in failing, "verdict": "FAIL" if c in failing else "PASS",
                         "note": ""} for i, c in enumerate(PULSE_DONE_WHEN, 1)]}


def test_p29_replay_3429_a_charter_that_lists_nothing_leaves_nothing_unmet(pulse_run):
    """P200 (D688), amending P29: run 3429's and run f788's charters listed no files and named no test; C1 and C2 were unmet
    in every audit and the run asked the Requester as stuck. Nothing to check is met, said plainly, and never asks."""
    run = pulse_run()
    first = pulse_audit(run, 1, [PULSE_DONE_WHEN[1]])
    got = {c["id"]: (c["met"], c["evidence"]) for c in first["conditions"] if c["id"] in ("C1", "C2")}
    assert got == {"C1": (True, "the charter lists no files, so there is nothing to check"),
                   "C2": (True, "the charter names no test, so there is no test to rerun")}, got
    run.audits = [first]
    run._identity_audit({})
    assert run.turn == "adaptation" and not run.paused
    run.audits.append(pulse_audit(run, 2, [PULSE_DONE_WHEN[0]]))
    run._identity_audit({})
    assert not (run.paused and run.paused["kind"] == "limit"), run.paused


def test_p29_the_same_condition_with_another_reason_is_not_the_same_failure(pulse_run):
    run = pulse_run()
    first = pulse_audit(run, 1, [PULSE_DONE_WHEN[1]])
    run.goal.update(files=["pulse.py", "test_pulse.py"], test=["test_pulse.py"])      # the charter now lists them: new reasons
    second = pulse_audit(run, 2, [PULSE_DONE_WHEN[0]])
    unmet = {c["id"]: c["evidence"] for c in second["conditions"] if not c["met"]}
    assert unmet["C1"] == "missing: test_pulse.py" and unmet["C2"].endswith("the test 'test_pulse.py' is not a file in the folder")
    run.audits = [first, second]
    run._identity_audit({})
    assert run.turn == "adaptation" and not run.paused, run.paused


def test_p29_a_buildable_condition_unmet_the_same_way_twice_goes_back_to_adaptation(make_run):
    """Review R1-1: only a condition the charter decides asks the Requester. A website's in-page link (N4) is the build's
    to fix: unmet for the same reason in two audits, it goes back to Adaptation as before."""
    run = make_run()
    run.post("user", "A one-page website")
    run._apply_output("website")
    crit = ["The page shows the name.", "The page shows the hours."]
    run.goal, run.budget, run.spent = {"statement": "x", "done_when": list(crit)}, 100, 20
    run.sites = ["<!doctype html><title>x</title>", "<!doctype html><title>y</title>"]

    def audit(failing, version):
        return {"cycle": 1, "version": version, "output": "website", "rubric": [], "all_pass": False,
                "mechanical": {"available": True, "js_errors": [], "broken_in_page_links": []},
                "conditions": [{"id": "N4", "text": "Every in-page link resolves", "check": "links-well-formed", "met": False,
                                "evidence": "broken in-page link: #menu"}],
                "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": c not in failing,
                             "verdict": "FAIL" if c in failing else "PASS", "note": ""} for i, c in enumerate(crit, 1)]}
    run.audits = [audit([crit[0]], 1), audit([crit[1]], 2)]
    run._identity_audit({})
    assert run.turn == "adaptation" and not run.paused, (run.paused or {}).get("handoff")


def test_p29_with_nothing_built_a_lone_stop_here_is_asked_never_applied(make_run):
    """Review R1-3: nothing built and "keep going" can't be offered again (the last "keep going" changed nothing), so
    "Stop here" is the only option. The Requester is still asked; the run does not end, and Decide for me waits."""
    run = make_run()
    run.post("user", "A one-page website for Bean There")
    run._apply_output("website")
    run.goal, run.budget, run.spent = {"statement": "Bean There", "done_when": list(DONE_17E1)}, 100, 40
    run.audits = [audit_v0(DONE_17E1, DONE_17E1)]
    run.last_limit = {"state": (len(run.sites), len(run.workflows), run.spent), "decision": "continue"}
    run._identity_limit({"reason": "The same failure came back twice in a row, so another cycle would likely repeat it."})
    assert run.paused and run.paused["kind"] == "limit", run.outcome
    assert run.paused["handoff"]["choices"] == ["ship"]
    assert run.paused["questions"][0]["options"] == ["Stop here: nothing is built yet, so you get no site"]
    assert not str(run.outcome or "").startswith("Stopped")
    run.auto = True
    assert run._auto_pick() is None and run.snapshot()["paused"]["auto_waits"] is True


def test_p28_keep_going_after_a_repeat_stop_builds_the_waiting_queue(replay_17e1):
    """Review R1-5: when the stopped build had handed back to Coordination and other workflows wait, "keep going" resumes
    there and builds them, as P22's repeat does, instead of a fresh Adaptation cycle."""
    run, add, fault, calls = replay_17e1
    add("W-2", "Build the opening hours section", covers=[2], covers_text=[DONE_17E1[1]], outputs=["index.html"])     # waits
    for wid in ("W-1", "W-6"):
        add(wid, "Write the exact copy sheet")
        run._turn_workflow_agent({"wid": wid})
    assert run.handoff["kind"] == "limit" and run.handoff["resume"] == {"to": "coordination", "handoff": {"kind": "schedule"}}
    run._identity_limit(run.handoff)
    p = run.paused
    run.paused = None
    run._identity_hears_requester({**p["handoff"], "asked": p["questions"], "answer": "Option 1"})
    assert run.turn == "coordination" and run.handoff["kind"] == "schedule", (run.turn, run.handoff)


def test_p22_every_rejection_path_in_the_validator_sets_its_own_key():
    """D431 (R1-2 follow-up): every rejection carries a key set by code, distinct per rule, so a rule added later without
    one fails here instead of sharing another rule's bucket. Derived from the code, not from a hand-kept list:
    - every `self._reject(...)` call in j2.py passes a third argument, the key: a tuple literal naming its rule, or the
      rule chain's `key`;
    - in `_register`, `key_rules` has one entry per test of the reason chain (`reason = (... if ... else ...) or
      (budget)`), with the same test, in the same order (plus `over_budget` for the `or` tail);
    - the rule names are distinct across all of them."""
    import ast
    src = (Path(__file__).resolve().parents[2] / "sutra_app" / "engine" / "j2.py").read_text(encoding="utf-8")
    tree = ast.parse(src)
    calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "_reject"]
    assert len(calls) >= 7, len(calls)
    names = []
    for c in calls:
        assert len(c.args) == 3, f"line {c.lineno}: _reject without a key"
        k = c.args[2]
        if isinstance(k, ast.Name):
            assert k.id == "key", f"line {c.lineno}: key {k.id}"
            continue
        assert isinstance(k, ast.Tuple) and k.elts and isinstance(k.elts[0], ast.Constant) and isinstance(k.elts[0].value, str) \
            and k.elts[0].value, f"line {c.lineno}: the key must be a tuple naming its rule"
        names.append(k.elts[0].value)
    reg = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == "_register")
    chain = next(n.value for n in ast.walk(reg) if isinstance(n, ast.Assign) and [getattr(t, "id", None) for t in n.targets] == ["reason"]
                 and isinstance(n.value, ast.BoolOp))
    tests, node = [], chain.values[0]
    while isinstance(node, ast.IfExp):
        tests.append(ast.dump(node.test))
        node = node.orelse
    entries = next(n.value for n in ast.walk(reg) if isinstance(n, ast.Assign)
                   and [getattr(t, "id", None) for t in n.targets] == ["key_rules"]).elts
    rules = [(e.elts[0].elts[0].value, ast.dump(e.elts[1])) for e in entries]
    assert [t for r, t in rules if r != "over_budget"] == tests, "the key list must follow the reason chain test by test"
    assert "over_budget" in [r for r, _ in rules] and len(tests) >= 17
    names += [r for r, _ in rules]
    assert len(names) == len(set(names)), sorted(x for x in names if names.count(x) > 1)


# ---- P30 (D433): every done-when item has a runnable check and a builder-set status; Done only when all are built and pass
MORNING = ["The tool lists new files every morning.", "The summary is posted to the team channel.", "The list names each file's size."]


def recording(run, monkeypatch, who):
    """run.call recorded for the functions `who` accepts (fmt, task), passed through to J2's mock."""
    seen, real = [], run.call
    monkeypatch.setattr(run, "call", lambda fn, *a, **kw: (seen.append((fn, a[0], a[1])) if who(fn) else None) or real(fn, *a, **kw))
    return seen


def intake(run, monkeypatch, done_when, checks, **h):
    """Identity's intake with a charter and item_checks of the test's own (no facts, so the fact check passes)."""
    real = run.call
    monkeypatch.setattr(run, "call", lambda fn, *a, **kw: {"to_requester": "Thanks, starting now.", "to_agents": "@Adaptation Charter.",
                                                           "enough": True, "next": "Adaptation", "item_checks": checks,
                                                           "goal": {"statement": "A morning file list", "site_name": "Morning",
                                                                    "done_when": list(done_when)}}
                        if fn == "identity" else real(fn, *a, **kw))
    run._identity_intake({"kind": "intake", **h})


@pytest.fixture
def site_run(make_run):
    run = make_run()
    run.post("user", "A one-page website that lists new files every morning")
    run.request = "A one-page website that lists new files every morning"
    run._apply_output("website")
    return run


def test_p30_intake_stores_a_check_per_item_by_text(j2, make_run, site_run, monkeypatch):
    run = make_run()
    say(run, BREW_LAB)
    g = run.goal
    assert set(g["item_checks"]) == set(g["done_when"])
    assert all(set(c) <= {"type", "target", "expect"} for c in g["item_checks"].values())
    # a change request keeps the checks of the items that stay (Identity's new list has the wrong length: none of it is taken)
    fe = {"type": "file-exists", "target": "index.html", "expect": True, "extra": "dropped"}
    intake(site_run, monkeypatch, MORNING, [fe] * 3)
    assert site_run.goal["item_checks"] == {t: {k: v for k, v in fe.items() if k != "extra"} for t in MORNING}
    intake(site_run, monkeypatch, MORNING[:2] + ["The list is sorted by time."], [fe], change="sort the list by time")
    assert site_run.goal["item_checks"] == {t: {"type": "file-exists", "target": "index.html", "expect": True} for t in MORNING[:2]}
    # the no-errors gate is code's own render check, whatever Identity sent for it
    intake(site_run, monkeypatch, MORNING[:2] + ["The page has no JavaScript errors."], [fe] * 3)
    assert site_run.goal["item_checks"][j2.GATE_TEXT] == {"type": "render-check"}


def test_p30_intake_prompt_asks_one_item_per_required_behaviour(j2, make_run, monkeypatch):
    run = make_run()
    seen = recording(run, monkeypatch, lambda fn: fn in ("identity", "adaptation"))
    say(run, BREW_LAB)
    fmt, task = next((f, t) for fn, f, t in seen if fn == "identity" and '"goal":' in f)
    assert j2.BEHAVIOUR_RULE in task and '"item_checks"' not in fmt      # P148 (D625): no type yet, so no check in the charter
    checks = next(f for fn, f, _ in seen if fn == "adaptation" and '"item_checks"' in f)
    assert '"file-exists"' in checks and '"real-run"' not in checks      # Adaptation gives each item its check once it has chosen
    # the type; a page has no runner, so it is never offered a real run (D625)


def test_p30_a_charter_with_an_item_without_an_allowed_check_is_refused(site_run, monkeypatch):
    intake(site_run, monkeypatch, MORNING, [{"type": "file-exists", "target": "index.html"}, {"type": "made-up-check"}, None])
    assert set(site_run.goal["item_checks"]) == {MORNING[0]}
    ok, why = site_run._stamp_check()
    assert not ok and why.startswith("done-when item(s) [2, 3] have no runnable check"), why
    assert any("Charter rejected: done-when item(s) [2, 3]" in m["text"] for m in site_run.chat)


def test_p30_a_builder_sees_its_items_with_check_and_status(j2, make_run, monkeypatch):
    run = make_run()
    seen = recording(run, monkeypatch, lambda fn: fn.startswith("W-"))
    say(run, BREW_LAB)
    built = [(f, t) for _, f, t in seen if "YOUR WORKFLOW: " in t]
    assert built and all('"item_status"' in f for f, _ in built)
    brief = json.loads(built[0][1].split("YOUR WORKFLOW: ", 1)[1].split("\n", 1)[0])
    assert brief["items"] and all(set(x) == {"item", "text", "check", "status"} for x in brief["items"])
    assert all(x["check"] == run.goal["item_checks"][x["text"]] and x["status"] == "not_built" for x in brief["items"])
    assert all(w["item_status"] and {s["status"] for s in w["item_status"].values()} == {"built"}
               for w in run.workflows if w["status"] == "done" and w.get("covers_text"))


PREPARED_NOT_PERFORMED = ("an item whose action you prepared but did not perform (e.g. a message written but never sent, "
                          "for lack of access or credentials) is blocked with that reason, never built")


def test_p30_a_prepared_but_not_performed_action_is_blocked_not_built(make_run, site_run, monkeypatch):
    """Beta fix (c), plumbing only: every builder prompt carries the rule, and a scripted builder reply that follows it ends
    blocked with its reason. Whether a live model follows the rule is not tested here."""
    run = make_run()
    seen = recording(run, monkeypatch, lambda fn: fn.startswith("W-"))
    say(run, BREW_LAB)
    built = [f for _, f, t in seen if "YOUR WORKFLOW: " in t]
    assert built and all(PREPARED_NOT_PERFORMED in f for f in built)
    morning_goal(site_run)
    w = {"id": "W-2", "status": "done", "covers_text": [MORNING[1]]}
    site_run.workflows = [w]
    site_run._store_item_status(w, {"item_status": [{"item": 2, "status": "blocked",
                                                     "reason": "the team channel's webhook address (the post is written, never sent)"}]})
    assert w["item_status"] == {MORNING[1]: {"status": "blocked", "reason": "the team channel's webhook address (the post is written, never sent)"}}
    assert site_run._blocked_items() == [MORNING[1]]


def morning_goal(run, checks=True):
    run.goal = {"statement": "A morning file list", "done_when": list(MORNING), "charter_items": list(MORNING),
                **({"item_checks": {t: {"type": "file-exists", "target": "index.html", "expect": True} for t in MORNING}} if checks else {})}


def test_p30_builder_status_is_a_field_missing_or_unknown_is_not_built(site_run):
    run = site_run
    morning_goal(run)
    w = {"id": "W-1", "covers_text": list(MORNING)}
    run._store_item_status(w, {"human_output": "The channel part is not yet built.", "item_status": [
        {"item": 1, "status": "built", "reason": ""}, {"item": 2, "status": "done"}, {"item": 9, "status": "built"}]})
    assert w["item_status"] == {MORNING[0]: {"status": "built", "reason": ""},       # words in human_output are never read
                                MORNING[1]: {"status": "not_built", "reason": "the builder set no status"},
                                MORNING[2]: {"status": "not_built", "reason": "the builder set no status"}}
    run._store_item_status(w, {"item_status": [{"item": 1, "status": "blocked", "reason": " "},
                                               {"item": 2, "status": "blocked", "reason": "no channel token given"},
                                               {"item": 3, "status": "not_built", "reason": "out of time"}]})
    assert w["item_status"] == {MORNING[0]: {"status": "not_built", "reason": "blocked without a reason"},
                                MORNING[1]: {"status": "blocked", "reason": "no channel token given"},
                                MORNING[2]: {"status": "not_built", "reason": "out of time"}}
    morning_goal(run, checks=False)
    w2 = {"id": "W-2", "covers_text": list(MORNING)}
    run._store_item_status(w2, {})
    assert "item_status" not in w2


def passing_rows(crit):
    return [{"id": f"F-{i}", "item": i, "criterion": c, "verdict": "PASS", "pass": True, "note": "Audit saw it"} for i, c in enumerate(crit, 1)]


def test_p30_audit_pass_without_a_passing_check_is_blocked_by_evidence(site_run):
    run = site_run
    morning_goal(run)
    del run.goal["item_checks"][MORNING[1]]
    run.goal["item_checks"][MORNING[0]] = {"type": "file-exists", "target": "menu.html", "expect": True}
    os.makedirs(Path(run.dir) / "site", exist_ok=True)
    (Path(run.dir) / "site" / "index.html").write_text("<html><body></body></html>")
    rows = passing_rows(MORNING)
    run._item_check_gate(rows, "<html><body></body></html>", {})
    assert [r["verdict"] for r in rows] == ["BLOCKED_BY_EVIDENCE", "BLOCKED_BY_EVIDENCE", "PASS"]
    assert [r["pass"] for r in rows] == [False, False, True]
    assert rows[0]["note"] == "Code ran this item's check (file-exists): menu.html not found in the build. (Audit's own note: Audit saw it)"
    assert rows[1]["note"].startswith("Code ran this item's check (none): this item has no runnable check.")
    assert [e["type"] for e in run.events if e["agent"] == "validator"].count("item_check") == 2


def finish(run, statuses):
    """Two done workflows own the items; the last audit passes everything; then Identity's done."""
    run.workflows = [{"id": "W-1", "name": "List", "status": "done", "covers_text": MORNING[:1] + MORNING[2:], "cycle": 1},
                     {"id": "W-2", "name": "Post", "status": "done", "covers_text": MORNING[1:2], "cycle": 1}]
    for w in run.workflows:
        if statuses is not None:
            run._store_item_status(w, {"item_status": [{"item": run._no(t), **statuses.get(t, {"status": "built", "reason": ""})}
                                                       for t in w["covers_text"]]})
    run.sites = run.sites or ["<html></html>"]
    run.audits = [{**audit_v0(MORNING, [], output="website", version=1), "mechanical": {"available": True, "js_errors": [], "broken_in_page_links": []}}]
    run.outcome = None
    run._goal_done({})
    return run.outcome


def test_p30_done_only_when_every_item_is_built_and_passes(site_run):
    run = site_run
    morning_goal(run)
    out = finish(run, {MORNING[1]: {"status": "blocked", "reason": "a channel token"}})
    assert out.startswith("Done with open items: not every done-when item is built."), out
    assert f"done-when item 2: {MORNING[1].rstrip('.')} blocked: needs a channel token. Send it as a follow-up to finish." in out
    run.sites = ["<html></html>"]
    assert f"{MORNING[1].rstrip('.')} blocked: needs a channel token. Send it as a follow-up to finish." in run._ship_outcome("on request")
    assert finish(run, {}).startswith("Done:") and run._ship_outcome("on request").startswith("Done:")
    # the no-errors gate is code's own check: no workflow owns it, and it is not an open item for that
    run.goal["item_checks"][MORNING[2]] = {"type": "render-check"}
    run.workflows[0]["covers_text"] = MORNING[:1]
    run._store_item_status(run.workflows[0], {"item_status": [{"item": 1, "status": "built", "reason": ""}]})
    assert run._open_items() == []


# mutation: leave out the version, or let "blocked" end too -> red
@pytest.mark.parametrize("status, left, audited, passed, open_", [
    ("not_built", 3, 12, True, False), ("not_built", 12, 12, True, False), ("not_built", 13, 12, True, True), ("not_built", None, 12, True, True), ("not_built", 3, 12, False, True), ("blocked", 3, 12, True, True)])
def test_p268_not_built_ends_when_a_later_version_passed_the_item(site_run, status, left, audited, passed, open_):
    """Run j2-20261220-182003-ee34: two items' tests were another workflow's to write; they were written and passed, Audit passed both items, and the run still closed with them open."""
    run = site_run
    morning_goal(run)
    run.workflows = [{"id": "W-2", "name": "Fetch", "status": "done", "covers_text": list(MORNING), "cycle": 1, **({"version": left} if left else {})}]
    run._store_item_status(run.workflows[0], {"item_status": [{"item": i, "status": status if i == 1 else "built", "reason": "its test is another's" if i == 1 else ""} for i in (1, 2, 3)]})
    run.audits = [{"version": audited, "results": [{**r, "pass": passed or r["item"] != 1} for r in passing_rows(MORNING)]}]
    assert any("done-when item 1" in x for x in run._open_items()) is open_
    assert not any("done-when item 2" in x for x in run._open_items())


def test_p30_a_charter_without_item_checks_behaves_as_before(site_run):
    run = site_run
    morning_goal(run, checks=False)
    assert run._stamp_check() == (True, "passes code checks")
    rows = passing_rows(MORNING)
    run._item_check_gate(rows, "", {})
    assert [r["verdict"] for r in rows] == ["PASS"] * 3
    assert run._open_items() == [] and finish(run, None).startswith("Done:")


def test_p30_inside_folder_is_no_item_check_and_the_mock_folder_default_is_file_exists(j2ft, sort_run):
    # review R1-5: inside-folder holds for every build, so it is never evidence for one item
    run = sort_run[0]()
    assert "inside-folder" in run.out["check_types"] and "inside-folder" not in run._item_check_types()
    crit = list(SORT_DONE_WHEN)
    got = run._item_checks_from([{"type": "inside-folder", "target": "."}, {"type": "file-exists", "target": "sort_files.py"},
                                 {"type": "real-run"}], crit)
    assert set(got) == set(crit[1:])
    assert j2ft.mock_item_check(run.out) == {"type": "file-exists", "target": "main.py", "expect": True}
    assert "main.py" in j2ft.mock_form_folder_files(FT, {})      # the file the mock folder builder always writes


# ---- P46 (D452): a planned real run runs once, unasked, when the rest is workable (P31's question is gone) --------------------
# Made-up script: it names the folder it was given and fails with "missing argument".
P31_FAIL = "import sys\nsys.stderr.write('cannot read ' + sys.argv[1] + '\\nmissing argument\\n')\nsys.exit(2)\n"
P31_OK = "import os, sys\nopen(os.path.join(sys.argv[1], 'done.txt'), 'w').write('1')\n"
P31_SRT = ("import json, subprocess, sys\na = sys.argv[1:]\njson.load(open(a[a.index('-s') + 1]))\n"
           "sys.exit(subprocess.run(a[a.index('-c') + 1], shell=True).returncode)\n")


@pytest.fixture
def p31(sort_run, tmp_path, monkeypatch):
    """A sort run with W-1 (the script and its real run on item 3) registered and done, its sort_files.py written; the real
    run goes through a fake srt the test writes."""
    fake = tmp_path / "fake_srt.py"
    fake.write_text(P31_SRT)
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", f"python3 {fake}")
    make, real = sort_run

    def go(script=P31_FAIL):
        run = make()
        reg, refused, _ = run._register(sort_proposals(real, fix=True))
        assert [w["id"] for w in reg] == ["W-1"] and not refused, refused
        run.workflows[0]["status"] = "done"
        (Path(run._out_dir()) / "sort_files.py").write_text(script)
        run.post("user", "Build it and run it on my folder")
        return run
    return go, real


def p31_receipts(run):
    p = Path(run.dir) / "receipts.jsonl"
    return [json.loads(x) for x in p.read_text().splitlines() if '"real_run"' in x] if p.exists() else []


FR27_KEYS = ["type", "workflow", "command", "folder", "reads", "why", "expect", "checks", "ran", "exit", "output", "stdout", "stderr",
             "seconds", "sha256", "evidence", "audit", "id", "run_output", "result", "created", "changed", "deleted", "files_truncated",
             "t", "by"]      # FR-27, for a plan with no hosts, settings or secret files; P49 (D464) added the seven before "t"


def p31_audit(run):
    """The last audit: items 1 and 2 pass, item 3 waits for its real run."""
    crit = run.goal["done_when"]
    run.audits = [{"output": FT, "rubric": [], "conditions": [], "after_real_run": [crit[2]], "cycle": 1, "version": 1,
                   "all_pass": False, "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": i != 3,
                                                   "verdict": "PASS" if i != 3 else "FAIL", "note": ""} for i, c in enumerate(crit, 1)]}]


def test_p46_a_planned_real_run_runs_once_unasked(p31, j2ft, monkeypatch):
    """AC-1, AC-23: real_run is called once, no message holds RUN, nothing pauses, one row with exactly FR-27's keys."""
    go, real = p31
    run = go(P31_OK)
    p31_audit(run)
    calls, orig = [], j2ft.real_run
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: calls.append(a) or orig(*a, **k))
    assert run._real_run_next({}) is True
    assert len(calls) == 1 and run.paused is None and not [m for m in run.chat if "RUN " in m["text"]]
    r = p31_receipts(run)
    assert len(r) == 1 and list(r[0]) == FR27_KEYS, list(r[0])
    assert r[0]["ran"] and r[0]["exit"] == 0 and r[0]["by"] == "code" and os.path.exists(os.path.join(real, "done.txt"))
    assert any(m["text"].startswith("Ran for real: ") for m in run.chat if m["who"] == "system")
    assert run._real_run_next({}) is False and len(calls) == 1, "once per workflow id"
    assert str(run.outcome).startswith("Done:"), run.outcome


def test_p46_a_failed_real_run_never_runs_again(p31, j2ft, monkeypatch):
    """AC-2: it exits 2; the command ran exactly once, its item failed (D470: the library's word), there is no second row for W-1."""
    go, real = p31
    run = go()      # P31_FAIL
    p31_audit(run)
    calls, orig = [], j2ft.real_run
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: calls.append(a) or orig(*a, **k))
    run._real_run_next({})
    for _ in range(2):
        run._identity_audit({})
        run._goal_done({})
    assert len(calls) == 1 and [x["workflow"] for x in p31_receipts(run)] == ["W-1"]
    row = next(x for x in run.audits[-1]["results"] if x["item"] == 3)
    assert row["verdict"] == "NEEDS_REVISION" and row["pass"] is False and run.real_runs_done == {"W-1": False}


def test_p46_no_real_run_or_hosts_pause_exists(j2ft):
    """AC-3: nothing asks for a real run, or its hosts. D488 (P69): a real run that sends asks, its own pause. D502 (P80): reading the
    real data asks once a run, before the dry run, its own pause (read_approval); never for the real run itself."""
    assert j2ft.AUTO_ASK == {"send_confirm", "limit", "send_approval", "read_approval", "wait"} and "real_run" not in j2ft.PAUSES and "hosts" not in j2ft.PAUSES      # D507 (P83): a wait asks nothing
    assert "real_run" not in j2ft.DECISION_PAUSES
    src = Path(j2ft.__file__).read_text(encoding="utf-8")
    for gone in ("REAL_RUN_DECLINE", "HOSTS_DENY", "real_runs_asked", "_ask_real_run", "_identity_real_run", "_env_ask",
                 "_identity_env_install", "real_run_env_lines"):
        assert gone not in src, gone


def test_p46_decide_for_me_on_the_real_run_runs_once(p31):
    """AC-4: with Decide for me on there is no pause to skip; the real run runs once."""
    go, real = p31
    run = go(P31_OK)
    run.auto = True
    assert run._real_run_next({}) is True and run.paused is None and run._auto_pick() is None
    assert len(p31_receipts(run)) == 1 and os.path.exists(os.path.join(real, "done.txt"))


def test_p46_the_receipt_answer_says_ran_not_approved(p31):
    """AC-5: _real_run_answer from the receipt: ran (or did not start) and its evidence; never "approved"."""
    go, _ = p31
    run = go(P31_OK)
    assert run._real_run_answer(3) == {"item": 3, "receipt": "none yet: code runs it once the rest is workable"}
    run._real_run_next({})
    a = run._real_run_answer(3)["receipt"]
    assert a.startswith("W-1: ran, ") and "exited 0" in a and "approv" not in a, a


def test_p46_a_follow_up_never_reruns_a_parents_real_run(p31, j2ft, monkeypatch, tmp_path):
    """AC-29 (review R1-9): a finished run continued as a follow-up through rehydrate (which copies receipts.jsonl and
    restores the workflows): a W-1 with a row there never runs again, one without runs once."""
    go, real = p31
    calls, orig = [], j2ft.real_run
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: calls.append(a) or orig(*a, **k))
    package = sys.modules[j2ft.__name__.rpartition(".")[0]]      # rehydrate imports J2 from its package: this module's copy, as
    monkeypatch.setattr(package, "j2", j2ft)                     # in the app (another test module's fresh copy may sit there)
    monkeypatch.setattr(package, "j2_types", j2ft.j2_types)
    for ran_before in (True, False):
        parent = go(P31_OK)
        if ran_before:
            parent._real_run_next({})
        parent.outcome = "Done with open items: x."
        parent.save("goal.json", parent.goal)
        parent.save("workflows.json", parent.workflows)
        parent._write_summary()
        nxt = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261126-1200{int(ran_before):02d}-a29f")
        nxt.rehydrate(parent.dir)
        assert [w["id"] for w in nxt.workflows] == ["W-1"] and nxt.workflows[0]["real_run"]
        assert (Path(nxt.dir) / "receipts.jsonl").exists() == ran_before
        before = len(calls)
        nxt._real_run_next({})
        assert len(calls) - before == (0 if ran_before else 1), (ran_before, calls)


P46_LEAVES_UNREADABLE = P31_OK + ("os.symlink(os.path.join(sys.argv[1], 'gone'), os.path.join(sys.argv[1], 'broken'))\n"
                                  "p = os.path.join(sys.argv[1], 'locked'); open(p, 'w').write('x'); os.chmod(p, 0)\n")


def test_p46_a_real_run_that_leaves_an_unreadable_file_still_writes_its_row(p31, j2ft):
    """Review R1-3: a script that leaves a broken symlink and an unreadable file in its folder: the after-run record lists
    them as unreadable instead of raising, the row is written, and the real run never runs again."""
    go, real = p31
    run = go(P46_LEAVES_UNREADABLE)
    try:
        assert run._real_run_next({}) is True
        assert j2ft._tree(real)["broken"] == j2ft._tree(real)["locked"] == "unreadable"
        rows = p31_receipts(run)
        assert len(rows) == 1 and rows[0]["ran"] and rows[0]["exit"] == 0, rows
        assert any(m["text"].startswith("Ran for real: ") for m in run.chat if m["who"] == "system")
        assert run._real_run_next({}) is False
    finally:
        os.chmod(os.path.join(real, "locked"), 0o600)


def test_p46_a_step_that_fails_after_the_real_run_still_writes_its_row(p31, monkeypatch):
    """Review R1-3: Audit's call fails after the command ran: the row is written with the items not judged, so the real
    run stays open and is never run again."""
    go, _ = p31
    run = go(P31_OK)

    def boom(*a, **k):
        raise RuntimeError("the model is away")
    monkeypatch.setattr(run, "_judge_real_run", boom)
    with pytest.raises(RuntimeError):
        run._real_run_next({})
    rows = p31_receipts(run)
    assert len(rows) == 1 and rows[0]["ran"] and rows[0]["audit"]["3"]["verdict"] == "NEEDS_REVISION", rows
    assert "not judged: RuntimeError" in rows[0]["audit"]["3"]["evidence"]
    assert run._real_run_next({}) is False
    assert any("W-1's real run did not pass" in x for x in run._real_run_open())


@pytest.mark.parametrize("dollars, status", [(20.0, "not_judged"), (None, "passed")])
def test_p51_a_real_run_never_reads_passed_while_audit_has_not_read_it(p31, j2ft, monkeypatch, dollars, status):
    """R3-4: with a dollar limit the record is not judged also while Audit's call runs; with none it is main's own default."""
    go, _ = p31
    run = go(P31_OK)
    p31_audit(run)
    monkeypatch.setattr(j2ft, "USD_BUDGET", dollars)
    judge, seen = run._judge_real_run, []
    monkeypatch.setattr(run, "_judge_real_run", lambda w, res, diff, mine, extra=None: (
        seen.append(j2ft.j2_runout.load(run.dir, extra["id"])["status"]), judge(w, res, diff, mine, extra))[1])
    assert run._real_run_next({}) is True
    assert seen == [status] and j2ft.j2_runout.load(run.dir, p31_receipts(run)[0]["id"])["status"] == "passed"


def test_p51_two_runs_with_no_record_id_are_both_shown(j2ft, tmp_path):
    (tmp_path / "receipts.jsonl").write_text("".join(json.dumps({"type": "real_run", "workflow": w, "ran": True, "exit": 0}) + "\n" for w in ("W-1", "W-2")))
    assert [r["workflow"] for r in j2ft.j2_artifacts._deliverable_extras(str(tmp_path))["real_runs"]] == ["W-1", "W-2"]


def test_p80_a_dry_run_is_shown_with_the_real_runs_and_marked(j2ft, tmp_path):
    """D502: the Result tab lists a real-data dry run beside the real runs, from its own row; the page reads "dry_run" to label it."""
    rows = [{"type": "real_data_dry_run", "workflow": "W-1", "ran": True, "exit": 0, "id": "rr-W-1-1", "run_output": "run_output/rr-W-1-1.json", "t": "1"},
            {"type": "real_run", "workflow": "W-1", "ran": True, "exit": 0, "id": "rr-W-1-2", "run_output": "run_output/rr-W-1-2.json", "t": "2"},
            {"type": "read_approval", "answer": "yes"}]
    (tmp_path / "receipts.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
    got = j2ft.j2_artifacts._deliverable_extras(str(tmp_path))["real_runs"]
    assert [(r["id"], r.get("dry_run")) for r in got] == [("rr-W-1-1", True), ("rr-W-1-2", None)]


def test_p51_a_real_run_whose_audit_call_the_budget_refused_is_judged_after_the_raise_and_never_run_again(p31, j2ft, monkeypatch):
    """SUT-20 (D467, review R1-6): the command ran, the Audit call was refused: its row says not judged; taken again, the stored result is
    judged, the command does not run a second time, and the run can end Done."""
    from sutra_app.engine.run_budget import BudgetReached
    go, _ = p31
    run = go(P31_OK)
    p31_audit(run)
    ran, orig, judge, refused = [], j2ft.real_run, run._judge_real_run, []
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: ran.append(a) or orig(*a, **k))

    def refuse_once(w, res, diff, mine, extra=None):
        if not refused:
            refused.append((diff, extra))
            raise BudgetReached(20.0, 20.0, 0.3)
        assert (diff, extra) == refused[0], "judged on what the command did and the record it left, not on the folder as it is now"
        return judge(w, res, diff, mine, extra)
    monkeypatch.setattr(run, "_judge_real_run", refuse_once)
    with pytest.raises(BudgetReached):
        run._real_run_next({})
    why = "budget reached, $20 of $20, before Audit could read the result"
    row = p31_receipts(run)[0]
    assert row["audit"]["3"] == {"verdict": "NEEDS_REVISION", "evidence": "not judged: " + why} and row["not_judged"] == why and run.outcome is None
    rec = j2ft.j2_runout.load(run.dir, row["id"])      # R3-4: the record says so, with the reason, while the run waits and after "Stop here"
    assert rec["status"] == "not_judged" and rec["summary"]["text"] == f"Not judged: {why}." and rec["summary"]["by"] == "code"
    shown = j2ft.j2_artifacts._deliverable_extras(str(run.dir))["real_runs"]
    assert [(r["id"], r["not_judged"]) for r in shown] == [(row["id"], why)]
    monkeypatch.setattr(run, "_env_stops_real_run", lambda *a: pytest.fail("its packages were checked again: it already ran"))      # R3-8
    assert run._real_run_next({}) is True
    assert j2ft.j2_runout.load(run.dir, row["id"])["status"] == "passed" and "not_judged" not in p31_receipts(run)[-1]
    shown = j2ft.j2_artifacts._deliverable_extras(str(run.dir))["real_runs"]
    assert len(p31_receipts(run)) == 2 and [r["id"] for r in shown] == [row["id"]] and "not_judged" not in shown[0]      # R3-3: one run, shown once
    assert len(ran) == 1 and p31_receipts(run)[-1]["audit"]["3"]["verdict"] == "PASS" and run.real_run_unjudged == {}
    assert run._real_run_open() == [] and str(run.outcome).startswith("Done:"), run.outcome
    assert run._real_run_next({}) is False and len(ran) == 1


P46_NO_MODULE = "import sys, os\nimport made_up_module_d452\n"      # imports a module that is not installed: FR-9 sends it back


def p46_summary_status(run):
    run._write_summary()
    return json.loads((Path(run.dir) / "summary.json").read_text())["status"]


@pytest.mark.parametrize("case", ["exit_1", "mismatch", "sent_back_then_finished", "exit_1_no_audit", "accepted_as_is"])
def test_p46_no_done_without_the_required_real_run(p31, case):
    """AC-28 (FR-40): a required real run that did not pass, or never ran, never ends "Done:"; the outcome names the workflow
    and why, and summary.json says done_with_open_items."""
    go, real = p31
    run = go({"exit_1": P31_FAIL, "exit_1_no_audit": P31_FAIL, "accepted_as_is": P31_FAIL, "sent_back_then_finished": P46_NO_MODULE,
              "mismatch": P31_OK.replace("'done.txt'", "'other.txt'")}[case])
    if case != "exit_1_no_audit":
        p31_audit(run)
    if case == "accepted_as_is":
        run.accepted = [run.goal["done_when"][2]]
        run.audits[-1]["accepted"] = [run.goal["done_when"][2]]
    if case == "sent_back_then_finished":
        assert run._real_run_next({}) is True and run.workflows[0]["failure"][0] == "real_run_setup"
        run.sites = ["v1"]
        run.outcome = run._ship_outcome("on the Requester's decision")
    elif case in ("exit_1", "mismatch"):      # P168 (D647): a real run that ran and failed goes to the fix round, never to the end
        run._real_run_next({})
        assert run.outcome is None and run.turn == "adaptation" and "NEEDS_REVISION" in run.handoff["why"], run.handoff
        run.sites = ["v1"]
        run.outcome = run._ship_outcome("on the Requester's decision")      # finished as it is later: still never "Done:"
    else:
        run._real_run_next({})
    out = str(run.outcome)
    why = {"exit_1": "W-1's real run did not pass: python3 sort_files.py", "exit_1_no_audit": "W-1's real run did not pass: python3",
           "accepted_as_is": "W-1's real run did not pass: python3", "sent_back_then_finished": "W-1's real run has not run",
           "mismatch": "W-1's real run did not pass: not what it said it would do: created: expected done.txt, got none"}[case]
    assert out.startswith("Done with open items:") and why in out, out
    assert p46_summary_status(run) == "done_with_open_items"


P46_OPEN = "W-1's real run has not run"


@pytest.mark.parametrize("ending", ["tpl", "stages", "deeds_pass", "deeds_fail", "chain_stages"])
def test_p46_every_chain_ending_names_the_open_real_run(p31, ending):
    """Review R1-2, R1-5 (FR-40): the endings that write their own outcome through _chain_done (a run template's partial
    stage, the last stage, a send deed that passed or failed) and the stage gate's "finish as it is" (_chain_blocked) name
    a required real run that has not run, and never start "Done:"."""
    go, _ = p31
    run = go(P31_OK)      # W-1 is done; its real run has not run
    if ending == "tpl":
        run.run_tpl = {"name": "t", "selected": ["W-1"], "total": 2}
        run._run_tpl_stage_end()
    elif ending == "stages":
        run._stages_finished()
    elif ending.startswith("deeds"):
        run.deed_log = [{"note": "Sent.", "pass": ending == "deeds_pass", "status": "done"}]
        run._deeds_finished()
    else:      # a chain of stages: the stage gate's "finish as it is" reads _chain_blocked, as _chain_done does
        run.stages = ["a", "b"]
        assert P46_OPEN in run._chain_blocked()
        run.outcome = run._chain_done("Done: x")
    assert run.outcome.startswith("Done with open items:") and P46_OPEN in run.outcome, run.outcome
    if ending == "deeds_fail":
        assert "Sent." in run.outcome


def test_p46_the_chat_never_says_done_while_a_real_run_is_open(p31, monkeypatch):
    """Review R1-2 (FR-40): an ending that sets "Done: ..." itself (here a change with nothing to build) is turned into "Done
    with open items: <why>" straight after the loop, before the export and the closing system line, so
    neither the snapshot (the page's run summary, review R2-1), a chat line nor summary.json starts "Done:"."""
    go, _ = p31
    run = go(P31_OK)
    run.goal = {**run.goal, "to_be_confirmed": [{"criterion": "x", "fact": "y"}]}      # any path: the handoff is stubbed

    def ends(*a, **k):
        run.turn, run.outcome = None, "Done: the change left the charter's items, rules and standards as they were; nothing to build."
    monkeypatch.setattr(run, "_handoff", ends)
    seen, post = [], run.post      # review R2-1: the snapshot (the page's run summary) is right when the closing line is posted

    def post_sees(who, text, *a, **k):
        if who == "system" and str(text).startswith(("Done", "Stopped")):
            seen.append(run.snapshot()["outcome"])
        return post(who, text, *a, **k)
    monkeypatch.setattr(run, "post", post_sees)
    run.post("user", "change nothing")
    run._run()
    assert seen and seen[0].startswith(f"Done with open items: {P46_OPEN}."), seen
    assert not run.snapshot()["outcome"].startswith("Done:")
    closing = [m["text"] for m in run.chat if m["who"] == "system"]
    assert not [t for t in closing if t.startswith("Done:")], closing
    assert any(t.startswith(f"Done with open items: {P46_OPEN}.") for t in closing), closing
    assert json.loads((Path(run.dir) / "summary.json").read_text())["status"] == "done_with_open_items"


def test_p46_a_passing_real_run_ends_done_and_a_replacement_that_passed_too(p31):
    go, real = p31
    run = go(P31_OK)
    p31_audit(run)
    run._real_run_next({})
    assert str(run.outcome).startswith("Done:") and run._real_run_open() == [] and p46_summary_status(run) == "done"
    os.remove(os.path.join(real, "done.txt"))      # the same made-up folder: its expect says it creates done.txt
    run = go()      # P31_FAIL, then a replacement whose real run passes
    p31_audit(run)
    run._real_run_next({})
    assert run.outcome is None and run.turn == "adaptation" and run.handoff["kind"] == "propose" \
        and "NEEDS_REVISION" in run.handoff["why"], run.handoff      # P168 (D647): it ran and failed: the fix round, not the end
    assert run._real_run_open() and run._real_run_open()[0].startswith("W-1's real run did not pass"), run._real_run_open()
    reg, refused, _ = run._register([{**sort_proposals(real, fix=True)[0], "revises": "W-1", "parts": ["fix"]}])
    assert len(reg) == 1 and not refused, refused
    reg[0]["status"] = "done"
    (Path(run._out_dir()) / "sort_files.py").write_text(P31_OK)
    run._real_run_next({})
    assert run._real_run_open() == [] and str(run.outcome).startswith("Done:"), run.outcome


def test_p46_a_replacements_real_run_decides_the_item_the_failed_one_checked(p31):
    """Q-1: a replacement (a new workflow id) runs its own real run once, unasked."""
    go, real = p31
    run = go()
    run._real_run_next({})      # it ran on the folder itself and exited 2
    assert run.real_runs_done == {"W-1": False} and p31_receipts(run)[-1]["exit"] == 2
    reg, refused, _ = run._register([{**sort_proposals(real, fix=True)[0], "revises": "W-1", "parts": ["fix"]}])      # W-1 is done:
    assert len(reg) == 1 and not refused, refused      # only its real run failed, so rewriting it is priced as a fix
    w2 = reg[0]
    w2["status"] = "done"
    (Path(run._out_dir()) / "sort_files.py").write_text(P31_OK)
    assert run._real_run_next({}) and run.paused is None
    assert run.real_runs_done == {"W-1": False, w2["id"]: True} and run._real_run_pending() == []


# ---- P46 (D452): with the sandbox switch off the real run runs without it (P32's fenced dry run is retired) -----------------
# Made-up stand-in for srt: it keeps the settings it was given beside itself, then runs the command (no sandbox: test only).
P32_SRT = ("import shutil, subprocess, sys\na = sys.argv[1:]\nshutil.copy(a[a.index('-s') + 1], sys.argv[0] + '.json')\n"
           "sys.exit(subprocess.run(a[a.index('-c') + 1], shell=True).returncode)\n")


def test_p46_with_the_sandbox_switch_off_the_real_run_runs_without_it(p31, tmp_path, monkeypatch):
    go, real = p31
    fake = tmp_path / "rec_srt.py"
    fake.write_text(P32_SRT)
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setenv("J2_SANDBOX_CMD", f"python3 {fake}")
    run = go(P31_OK)
    run._real_run_next({})
    r = p31_receipts(run)[-1]
    assert r["ran"] and r["exit"] == 0 and "without a sandbox" in r["evidence"], r["evidence"]
    assert not (tmp_path / "rec_srt.py.json").exists() and os.path.exists(os.path.join(real, "done.txt"))


# ---- P33 (D436): Audit reads a real run's output and its diff against the brief; exit 0 alone never passes an item -----------
# Made-up script: it exits 0 and prints what it did.
P33_OK = ("import os, sys\nprint('moved a.pdf to pdf/')\nprint('moved b.jpg to jpg/')\nprint('sorted 2 files in ' + sys.argv[1])\n"
          "open(os.path.join(sys.argv[1], 'done.txt'), 'w').write('1')\n")      # P35 (D438): what its real run's expect says
P33_SAYS = "the output lists only a.pdf and b.jpg moved; c.txt and d.csv are not named"


@pytest.fixture
def p33(p31, monkeypatch):
    """p31's run with P33_OK written, item 3 pending its real run in the last audit, and every AI call recorded:
    (run, real, calls [(fn, task)])."""
    go, real = p31
    run = go(P33_OK)
    crit = run.goal["done_when"]
    run.audits = [{"output": FT, "rubric": [], "conditions": [], "after_real_run": [crit[2]], "cycle": 1, "version": 1,
                   "all_pass": False,      # as an audit row holds them: the Audit call's context reads these
                   "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": i != 3, "verdict": "PASS" if i != 3 else "FAIL",
                                "note": ""} for i, c in enumerate(crit, 1)]}]
    calls, real_call = [], run.call
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: calls.append((fn, task)) or real_call(fn, fmt, task, *a, **k))
    return run, real, calls


def p33_row(run):
    return next(x for x in run.audits[-1]["results"] if x["item"] == 3)


def test_p46_the_note_and_the_audit_prompt_promise_no_question(p33):
    """AC-25 (FR-34): _real_run_note of a run with a planned real run and the P33 Audit prompt hold none of FR-34's phrases."""
    run, _, calls = p33
    run._real_run_next({})
    for text in (run._real_run_note(), calls[0][1]):
        for phrase in ("RUN <code>", "RUN {code}", "Don't run", "Don't allow", "dry run", "on copies", "placeholder", "offline",
                       "approval", "approved"):
            assert phrase.lower() not in text.lower(), (phrase, text[:300])
    assert "Code runs it once, when everything else is workable" in run._real_run_note()


def test_p33_a_real_run_is_judged_by_audit_on_its_output(p33):
    run, _, calls = p33
    run._real_run_next({})
    assert [fn for fn, _ in calls] == ["audit"], calls
    task = calls[0][1]
    assert f"REQUESTER'S BRIEF: {run.request}" in task and "moved b.jpg to jpg/" in task and "sorted 2 files in " in task
    assert '"item": 3' in task and "COMMAND: python3 sort_files.py" in task and "DRY RUN" not in task      # AC-15: the real diff
    assert 'WHAT THE RUN DID TO THE FOLDER: {"created": ["done.txt"], "changed": [], "deleted": []}' in task
    row, r = p33_row(run), p31_receipts(run)[-1]
    assert row["pass"] is True and row["verdict"] == "PASS" and row["note"].endswith("Audit read its output: mock: the output was read")
    assert r["exit"] == 0 and r["audit"] == {"3": {"verdict": "PASS", "evidence": "mock: the output was read"}} and "approved" not in r
    assert run.real_runs_done == {"W-1": True}
    assert run._run_item_check(run.goal["done_when"][2], {"type": "real-run"}, "", {})["pass"] is True


@pytest.mark.parametrize("finding, says", [({"item": 3, "verdict": "NEEDS_REVISION", "evidence": P33_SAYS}, P33_SAYS),
                                           ({"item": 3, "verdict": "PASS", "evidence": "  "}, "Audit gave no evidence"),
                                           (None, "Audit filed no finding")])
def test_p33_exit_0_with_audit_needs_revision_leaves_the_item_open(p33, monkeypatch, finding, says):
    run, real, calls = p33
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: calls.append((fn, a[1])) or {"say": "x", "findings": [finding] if finding else []})
    run._real_run_next({})
    assert [fn for fn, _ in calls] == ["audit", "identity"]      # P168 (D647): one Audit call on the output, then the fix round's Identity
    row, r = p33_row(run), p31_receipts(run)[-1]
    assert r["ran"] and r["exit"] == 0      # it ran and exited 0 ...
    assert row["pass"] is False and row["verdict"] == "NEEDS_REVISION"      # ... and that alone does not pass the item
    assert f"real run receipt (W-1): {r['evidence']}" in row["note"] and row["note"].endswith(f"Audit read its output: {says}")
    assert r["audit"] == {"3": {"verdict": "NEEDS_REVISION", "evidence": says}}
    # the receipt's result stays "exit 0" (review R1-4); Audit's verdict is kept per item, and the check reads both
    assert run.real_runs_done == {"W-1": True} and run._real_run_receipt(run.goal["done_when"][2]) == (r, False)      # D470: the row decides
    assert run._run_item_check(run.goal["done_when"][2], {"type": "real-run"}, "", {}) == {
        "pass": False, "evidence": "its real run did not pass"}
    assert run.outcome is None and run.turn == "adaptation" and run.handoff["kind"] == "propose" \
        and "F-3 NEEDS_REVISION" in run.handoff["why"], run.handoff      # P168 (D647): it ran: the fix round, not the end
    run.sites = run.sites or ["v1"]
    run.outcome = run._ship_outcome("on the Requester's decision")      # P168 (D647): finished as it is: still open
    assert str(run.outcome).startswith("Done with open items"), run.outcome


@pytest.mark.parametrize("ran", [{"ran": True, "exit": 3, "output": "boom", "evidence": "sort_files.py exited 3"},
                                 {"ran": False, "exit": None, "evidence": "J2_SANDBOX_CMD is not set, so nothing was run"}])
def test_p33_no_judge_call_when_the_run_did_not_pass(p33, j2ft, monkeypatch, ran):
    run, _, calls = p33
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(ran))
    run._real_run_next({})
    r = p31_receipts(run)[-1]
    assert "audit" not in [fn for fn, _ in calls]      # no judge call
    assert "audit" not in r and p33_row(run)["verdict"] == "NEEDS_REVISION" and p33_row(run)["pass"] is False and run.real_runs_done == {"W-1": False}
    assert "Audit read" not in p33_row(run)["note"]
    if ran["ran"]:      # P168 (D647): it ran and failed: the fix round (its Identity call), not the end
        assert [fn for fn, _ in calls] == ["identity"] and run.outcome is None and run.turn == "adaptation" \
            and "F-3 NEEDS_REVISION" in run.handoff["why"], (calls, run.handoff)
        run.sites = run.sites or ["v1"]
        run.outcome = run._ship_outcome("on the Requester's decision")
    else:      # it never started: the run ends as before, with no AI call
        assert calls == []
    assert str(run.outcome).startswith("Done with open items"), run.outcome


def test_p33_mixed_verdicts_leave_the_passed_item_passing(p33, monkeypatch):
    # review R1-4: PASS on item 3 and NEEDS_REVISION on item 2 of the same run; item 3's check still passes
    run, _, calls = p33
    crit = run.goal["done_when"]
    run.workflows[0]["real_run"]["checks"] = [2, 3]
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: calls.append((fn, a[1])) or {"say": "x", "findings": [
        {"item": 3, "verdict": "PASS", "evidence": "pdf/a.pdf is listed"}, {"item": 2, "verdict": "NEEDS_REVISION", "evidence": "no test ran"}]})
    run._real_run_next({})
    rows = {x["item"]: x for x in run.audits[-1]["results"]}
    assert (rows[3]["pass"], rows[3]["verdict"]) == (True, "PASS") and (rows[2]["pass"], rows[2]["verdict"]) == (False, "NEEDS_REVISION")
    assert run.real_runs_done == {"W-1": True} and [run._real_run_receipt(t)[1] for t in crit[1:]] == [False, True]      # D470: the row decides
    assert run._run_item_check(crit[2], {"type": "real-run"}, "", {}) == {
        "pass": True, "evidence": "its real run exited 0 and Audit passed its output"}
    assert run._run_item_check(crit[1], {"type": "real-run"}, "", {})["pass"] is False


def test_p33_an_item_checks_charter_with_a_real_run_item_ends_done(p33):
    # review R1-1: no builder owns an item a real run decides; a real run, exit 0 and Audit PASS ends "Done:"
    run, _, calls = p33
    crit = run.goal["done_when"]
    run.goal["item_checks"] = {crit[0]: {"type": "file-exists", "target": "sort_files.py", "expect": True},
                               crit[1]: {"type": "file-exists", "target": "sort_files.py", "expect": True},
                               crit[2]: {"type": "real-run"}}
    run.workflows[0]["item_status"] = {crit[0]: {"status": "built", "reason": ""}}
    run.workflows.append({"id": "W-2", "status": "done", "covers_text": [crit[1]],
                          "item_status": {crit[1]: {"status": "built", "reason": ""}}})
    for x in run.audits[-1]["results"]:
        x["pass"], x["verdict"] = (x["item"] != 3, "PASS" if x["item"] != 3 else "FAIL")
    assert run._open_items() == []      # item 3 is the real run's, never "not built: no workflow built it"
    run._real_run_next({})
    assert run.real_runs_done == {"W-1": True} and str(run.outcome).startswith("Done:"), run.outcome


def test_p33_without_the_real_run_the_item_stays_open(p33):
    run, real, calls = p33
    crit = run.goal["done_when"]
    assert run._real_run_pending() == [f"done-when item 3: {crit[2]} (its real run has not run)"]
    assert run._run_item_check(crit[2], {"type": "real-run"}, "", {})["pass"] is False
    assert calls == [] and p31_receipts(run) == [] and p33_row(run)["pass"] is False


def test_p33_the_judge_call_counts_in_budget_and_dollar_mode_and_raises_no_route_event(p33, j2ft, monkeypatch):
    run, _, calls = p33
    monkeypatch.setattr(j2ft, "USD_BUDGET", 20.0)      # dollar mode (P26) for this run's accounting
    n, usd, rows, events = run.calls, run.usd_used, len(run.call_log), len(run.events)
    run._real_run_next({})
    assert [fn for fn, _ in calls] == ["audit"] and run.calls == n + 1 and len(run.call_log) == rows + 1
    logged = json.loads((Path(run.dir) / "calls.jsonl").read_text().splitlines()[-1])
    assert logged["fn"] == "audit" and logged["usd_counted"] > 0 and run.usd_used == pytest.approx(usd + logged["usd_counted"], abs=1e-6)      # the row rounds to 6 places
    assert not [e for e in run.events[events:] if e["type"] in ("redirect", "invalid_move")]


# ---- beta fix, P30 amended (D433): a blocked item does not hold back the real run ----------------------------------------
def blocked_run(p31, status):
    """p31's run with an item_checks charter: item 1 built (W-1, which also holds the real run of item 3), item 2 with the
    given builder status (W-2) and failed by Audit, item 3 pending its real run."""
    go, _ = p31
    run = go(P33_OK)
    crit = run.goal["done_when"]
    run.goal["item_checks"] = {crit[0]: {"type": "file-exists", "target": "sort_files.py", "expect": True},
                               crit[1]: {"type": "file-exists", "target": "test_sort_files.py", "expect": True},
                               crit[2]: {"type": "real-run"}}
    run.workflows[0]["item_status"] = {crit[0]: {"status": "built", "reason": ""}}
    run.workflows.append({"id": "W-2", "status": "done", "covers_text": [crit[1]], "item_status": {crit[1]: status}})
    run.audits = [{"output": FT, "rubric": [], "conditions": [], "after_real_run": [crit[2]], "cycle": 1, "version": 1,
                   "all_pass": False,
                   "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": i == 1,
                                "verdict": "PASS" if i == 1 else "NEEDS_REVISION", "note": "x"} for i, c in enumerate(crit, 1)]}]
    return run


def test_p30_a_blocked_item_does_not_hold_back_the_real_run_and_the_run_ends_done_with_open_items(p31, monkeypatch):
    run = blocked_run(p31, {"status": "blocked", "reason": "a channel token"})
    crit, calls, real_call = run.goal["done_when"], [], run.call
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: calls.append(fn) or real_call(fn, *a, **k))
    run._identity_audit({})
    r = p31_receipts(run)[-1]      # it ran at once, by code (D452: unasked)
    assert r["ran"] and r["exit"] == 0 and calls == ["audit"]      # only P33's reading of the output
    assert len(run.audits) == 1 and run.paused is None and run.turn is None      # no audit loop, no question: the end
    out = str(run.outcome)
    assert out.startswith("Done with open items: not every done-when item is built."), out
    assert f"done-when item 2: {crit[1].rstrip('.')} blocked: needs a channel token. Send it as a follow-up to finish." in out \
        and "done-when item 3" not in out, out
    assert out.count("done-when item 2") == 1, out      # review R3-2: listed once, with its reason


def test_p30_a_real_run_item_a_builder_set_blocked_is_still_decided_by_its_real_run(p31):
    """Review R3-1: a fix workflow of F-3 owns real-run item 3 and its builder sets it blocked. The real run fails: P168 (D647)
    the fix round starts; finished as it is, the run ends "Done with open items" naming the real run, never "Done:"."""
    go, _ = p31
    run = go()      # P31_FAIL
    crit = run.goal["done_when"]
    run.goal["item_checks"] = {crit[0]: {"type": "file-exists", "target": "sort_files.py", "expect": True},
                               crit[1]: {"type": "file-exists", "target": "test_sort_files.py", "expect": True},
                               crit[2]: {"type": "real-run"}}
    run.workflows[0]["item_status"] = {crit[0]: {"status": "built", "reason": ""}, crit[1]: {"status": "built", "reason": ""}}
    run.workflows.append({"id": "W-9", "status": "done", "covers_text": [], "fixes": ["F-3"],
                          "item_status": {crit[2]: {"status": "blocked", "reason": "needs the real folder"}}})
    run.audits = [{"output": FT, "rubric": [], "conditions": [], "after_real_run": [crit[2]], "cycle": 1, "version": 1,
                   "all_pass": False,
                   "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": i < 3,
                                "verdict": "PASS" if i < 3 else "NEEDS_REVISION", "note": "x"} for i, c in enumerate(crit, 1)]}]
    assert crit[2] in run._owned_items(run.workflows[-1])
    run._identity_audit({})
    assert run.real_runs_done == {"W-1": False} and run.outcome is None and run.turn == "adaptation" \
        and run.handoff["kind"] == "propose" and "F-3 NEEDS_REVISION" in run.handoff["why"], run.handoff      # P168 (D647): the fix round
    run.sites = run.sites or ["v1"]
    run.outcome = run._ship_outcome("on the Requester's decision")      # P168 (D647): finished as it is
    out = str(run.outcome)
    assert out.startswith("Done with open items: ") and "W-1's real run did not pass: " in out, out
    assert out.count("done-when item 3") == 1, out
    assert run._blocked_items() == []      # a builder's status never decides a real-run item


def to_be_confirmed(run, n, fact):
    """Identity's charter field to_be_confirmed names item n, and the latest audit marks it TO_BE_CONFIRMED (as
    _audit_findings does for that entry), whatever the builder set."""
    crit = run.goal["done_when"]
    run.goal["to_be_confirmed"] = [{"criterion": crit[n - 1], "fact": fact}]
    row = next(r for r in run.audits[-1]["results"] if r["item"] == n)
    row.update(verdict="TO_BE_CONFIRMED", note=f"Waiting on the Requester: {fact}. (Audit's own note: x)", **{"pass": False})


def test_p30_a_to_be_confirmed_item_is_blocked_with_its_missing_fact(p31):
    """Beta fix (b): a charter with one to_be_confirmed item: it is blocked, its reason the entry's fact (a field, never a
    word of a note), so it does not hold back the real run, and the outcome names it once with that fact."""
    run = blocked_run(p31, {"status": "built", "reason": "the post is written, it was never sent"})      # 8b10: built
    crit = run.goal["done_when"]
    to_be_confirmed(run, 2, "the team channel's address")
    assert run._blocked_items() == [crit[1]]
    assert run._open_items() == [f"done-when item 2: {crit[1].rstrip('.')} blocked: needs the team channel's address. "
                                 "Send it as a follow-up to finish."]
    run._identity_audit({})
    assert run._ran_real_run("W-1") and run.paused is None      # it does not hold back the real run
    out = str(run.outcome)
    assert out.startswith("Done with open items: not every done-when item is built."), out
    assert f"done-when item 2: {crit[1].rstrip('.')} blocked: needs the team channel's address. Send it as a follow-up to finish." \
        in out and out.count("done-when item 2") == 1, out
    run.sites = ["x"]
    assert run._ship_outcome("on request").count("done-when item 2") == 1      # listed once there too


def test_p30_a_to_be_confirmed_real_run_item_is_never_blocked(p31):
    run = blocked_run(p31, {"status": "built", "reason": ""})
    to_be_confirmed(run, 3, "the real folder")      # review R3-1: only its receipt and Audit decide a real-run item
    assert run.goal["done_when"][2] not in run._blocked_items()


# ---- beta fix d, P30 amended (D433): a blocked item with no real run ends the run at once -------------------------------
FOLLOW_UP = "Send it as a follow-up to finish."
WEBHOOK = "the team channel's webhook address"


def no_real_run(sort_run, status, tbc=False):
    """A folder run (no render check, as 8b10) with no planned real run: item 1 built by W-1 and passed, item 2 owned by W-2
    with the given builder status and failed by Audit (TO_BE_CONFIRMED when tbc: the charter names it)."""
    make, _ = sort_run
    run = make()
    crit = run.goal["done_when"] = list(SORT_DONE_WHEN[:2])
    run.goal["item_checks"] = {t: {"type": "file-exists", "target": "sort_files.py", "expect": True} for t in crit}
    run.workflows = [{"id": "W-1", "status": "done", "covers_text": [crit[0]], "item_status": {crit[0]: {"status": "built", "reason": ""}}},
                     {"id": "W-2", "status": "done", "covers_text": [crit[1]], "item_status": {crit[1]: status}}]
    run.sites = ["x"]
    run.audits = [{"output": FT, "rubric": [], "conditions": [], "cycle": 1, "version": 1, "all_pass": False,
                   "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": i == 1,
                                "verdict": "PASS" if i == 1 else "NEEDS_REVISION", "note": "x"} for i, c in enumerate(crit, 1)]}]
    if tbc:
        to_be_confirmed(run, 2, WEBHOOK)
    return run


def calls_of(run, monkeypatch):
    calls, real_call = [], run.call
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: calls.append(fn) or real_call(fn, *a, **k))
    return calls


@pytest.mark.parametrize("status, tbc", [({"status": "blocked", "reason": WEBHOOK}, False),      # the builder's field (c)
                                         ({"status": "blocked", "reason": f"{WEBHOOK}."}, False),      # R4-3: no ".."
                                         ({"status": "built", "reason": "the post is written"}, True)])      # the charter's (b), 8b10
def test_p30_a_blocked_item_with_no_real_run_ends_the_run_at_once(sort_run, monkeypatch, status, tbc):
    run = no_real_run(sort_run, status, tbc)
    crit, calls = run.goal["done_when"], calls_of(run, monkeypatch)
    run._identity_audit({})
    out = str(run.outcome)
    assert calls == [] and len(run.audits) == 1 and run.turn is None and run.paused is None, (calls, out)      # no Identity,
    assert out.startswith("Done with open items: not every done-when item is built."), out      # no Adaptation, no audit
    assert f"{crit[1].rstrip('.')} blocked: needs {WEBHOOK}. {FOLLOW_UP}" in out and out.count("done-when item 2") == 1, out
    assert "done-when item 1" not in out and ".." not in out, out


@pytest.mark.parametrize("status", [{"status": "not_built", "reason": "out of time"},
                                    {"status": "built", "reason": ""}])      # Audit failed it while its builder says built
def test_p30_a_not_built_or_failed_item_still_goes_back_to_adaptation(sort_run, monkeypatch, status):
    run = no_real_run(sort_run, status)
    calls = calls_of(run, monkeypatch)
    run._identity_audit({})
    assert run.outcome is None and calls == ["identity"] and run.turn == "adaptation", (calls, run.outcome)


@pytest.mark.parametrize("status", [{"status": "not_built", "reason": "out of time"},
                                    {"status": "built", "reason": ""}])
def test_p30_a_blocked_item_beside_an_open_one_does_not_end_the_run(sort_run, monkeypatch, status):
    """Only when every other item is built and passes: a blocked item 2 beside a not-built or failed item 1 goes back."""
    run = no_real_run(sort_run, {"status": "blocked", "reason": WEBHOOK})
    crit = run.goal["done_when"]
    run.workflows[0]["item_status"] = {crit[0]: status}
    if status["status"] == "built":
        run.audits[-1]["results"][0].update(verdict="NEEDS_REVISION", **{"pass": False})
    calls = calls_of(run, monkeypatch)
    run._identity_audit({})
    assert run.outcome is None and calls == ["identity"] and run.turn == "adaptation", (calls, run.outcome)


@pytest.mark.parametrize("status", [{"status": "not_built", "reason": "the builder set no status"},
                                    {"status": "built", "reason": ""}])      # Audit failed it: built alone never passes
def test_p30_an_item_that_is_not_blocked_no_longer_holds_back_the_real_run_and_goes_to_a_fix_round(p31, status):
    # P168 (D647): W-1's own checks pass, so its real run runs now even though item 2 is held; item 2 then goes to the fix round
    run = blocked_run(p31, status)
    run._identity_audit({})
    assert run._ran_real_run("W-1") and [(r["ran"], r["exit"]) for r in p31_receipts(run)] == [(True, 0)]
    assert run.real_runs_done == {"W-1": True} and run.outcome is None and run.turn == "adaptation" \
        and run.handoff["kind"] == "propose" and "done-when item 2 (F-2 NEEDS_REVISION)" in run.handoff["why"], run.handoff


# ---- beta fix, P30 amended (D433): a follow-up to a run with a to-be-confirmed item goes through Identity's intake ---------
TEAM_POST = "Post the summary to the team channel."      # made up, as the fact (WEBHOOK)


def scripted_identity(run, *, tbc, dropped=()):
    """The mock Identity, scripted by structure, never by a message's words: the first charter adds TEAM_POST and (tbc)
    records WEBHOOK as to be confirmed for it; an intake given the current charter (a follow-up) returns that charter
    without any to_be_confirmed entry, as Identity does when the follow-up supplies the fact. Every charter leaves out the
    brief items in dropped (review R5-2). Returns those intakes' tasks."""
    intakes, real_call = [], run.call

    def call(fn, fmt, task, mock, *a, **k):
        if fn != "identity":
            return real_call(fn, fmt, task, mock, *a, **k)

        def scripted():
            r = json.loads(mock())
            goal = r.get("goal")
            if isinstance(goal, dict) and dropped:
                goal["dropped_from_brief"] = list(dropped)
            if isinstance(goal, dict) and (not run.goal or "CURRENT CHARTER" not in task):      # run 1's charter (again
                if TEAM_POST not in goal["done_when"]:                                       # after a drop answer)
                    goal["done_when"] = list(goal["done_when"]) + [TEAM_POST]
                goal["to_be_confirmed"] = [{"item": goal["done_when"].index(TEAM_POST) + 1, "fact": WEBHOOK}] if tbc else []
            elif isinstance(goal, dict) and "CURRENT CHARTER" in task:
                intakes.append(task)
                goal["to_be_confirmed"] = []
            return json.dumps(r)
        return real_call(fn, fmt, task, scripted, *a, **k)
    run.call = call
    return intakes


def first_run(make_run, tbc):
    """A mock Brew Lab run. With tbc, a website's open fact holds a necessary condition, so Identity asks the limit question
    (`only_tbc`) and the Requester picks "finish as it is" (a folder run, 8b10, ends at once, fix d)."""
    run = make_run()
    scripted_identity(run, tbc=tbc)
    say(run, BREW_LAB)
    if tbc:
        assert run.paused and "finish as it is" in run.outcome, run.outcome
        say(run, "Finish as it is")
    return run


def follow_up(make_run, earlier, text, tbc):
    run = make_run()
    run.rehydrate(earlier.dir)
    intakes = scripted_identity(run, tbc=tbc)
    say(run, text)
    return run, intakes


def test_p30_a_follow_up_that_gives_the_missing_fact_finishes_the_item(make_run):
    run = first_run(make_run, tbc=True)
    n = run.goal["done_when"].index(TEAM_POST) + 1
    assert run.outcome.startswith("Done with open items"), run.outcome
    assert f"done-when item {n}: {TEAM_POST.rstrip('.')} blocked: needs {WEBHOOK}. {FOLLOW_UP}" in run.outcome, run.outcome
    follow, intakes = follow_up(make_run, run, "The webhook address is https://hooks.example.test/T000/B000", tbc=True)
    assert len(intakes) == 1 and WEBHOOK in intakes[0] and "leave its entry out of to_be_confirmed" in intakes[0], \
        "Identity's intake gets the charter with the entry, and is told it may drop it"
    assert follow.goal["to_be_confirmed"] == [] and TEAM_POST in follow.goal["done_when"]
    assert follow._item_states()[TEAM_POST]["status"] == "built" and len(follow.audits) > len(run.audits)
    row = next(r for r in follow.audits[-1]["results"] if r["criterion"] == TEAM_POST)
    assert row["pass"] is True, row
    assert follow.outcome.startswith("Done:") and "open items" not in follow.outcome and FOLLOW_UP not in follow.outcome, \
        follow.outcome


def test_p30_a_folder_run_ended_by_fix_d_takes_the_fact_from_a_follow_up(sort_run, monkeypatch):
    """review R5-4, the 8b10 shape: a folder output whose to-be-confirmed item is the only gap ends at once (fix d) with its
    "blocked: needs" line; the follow-up giving the fact goes first to Identity's intake with the current charter, which clears
    the entry. The rebuild is not asserted: the mock Adaptation's workflows are refused for a folder type."""
    run = no_real_run(sort_run, {"status": "built", "reason": "the post is written"}, tbc=True)
    crit = run.goal["done_when"]
    run._identity_audit({})
    assert f"{crit[1].rstrip('.')} blocked: needs {WEBHOOK}. {FOLLOW_UP}" in str(run.outcome), run.outcome
    assert run.goal["to_be_confirmed"], run.goal
    run.done, run.status = True, "waiting"      # the run ended (fix d); the Requester sends the follow-up
    calls = calls_of(run, monkeypatch)
    intakes = scripted_identity(run, tbc=True)
    say(run, "The webhook address is https://hooks.example.test/T000/B000")
    assert calls and calls[0] == "identity" and len(intakes) == 1, calls
    assert "CURRENT CHARTER" in intakes[0] and WEBHOOK in intakes[0] and "leave its entry out of to_be_confirmed" in intakes[0]
    assert run.goal["to_be_confirmed"] == [], run.goal["to_be_confirmed"]


@pytest.mark.parametrize("reply", [None, []])      # None: Identity's charter has no to_be_confirmed key at all
def test_p30_a_follow_up_keeps_a_to_be_confirmed_entry_unless_identity_lists_the_key(sort_run, monkeypatch, reply):
    """review R5-5: a follow-up that does not give the fact goes through Identity's intake; a charter reply without the
    to_be_confirmed key keeps the old entry (its item is still in the charter); an explicit empty list clears it."""
    run = no_real_run(sort_run, {"status": "built", "reason": "the post is written"}, tbc=True)
    run._identity_audit({})
    run.done, run.status, old, real_call, seen = True, "waiting", list(run.goal["to_be_confirmed"]), run.call, []

    def call(fn, fmt, task, mock, *a, **k):
        if fn != "identity" or "CURRENT CHARTER" not in task:
            return real_call(fn, fmt, task, mock, *a, **k)

        def scripted():
            r = json.loads(mock())
            r["goal"]["done_when"] = list(run.goal["done_when"])      # everything already in it is kept, as the prompt asks
            r["goal"].pop("to_be_confirmed", None) if reply is None else r["goal"].update(to_be_confirmed=reply)
            return json.dumps(r)
        out = real_call(fn, fmt, task, scripted, *a, **k)
        seen.append(True)
        return out
    run.call = call
    say(run, "Add a line about visiting hours to the notes")
    assert seen, "Identity's intake ran"
    assert run.goal["to_be_confirmed"] == (old if reply is None else []), run.goal["to_be_confirmed"]


def test_p30_a_follow_up_does_not_ask_again_about_brief_items_already_dropped(make_run):
    """review R5-2: run 1's charter left a brief item out and the Requester answered "Drop them"; the follow-up that gives
    the fact goes through Identity's intake, whose charter still leaves it out, and must not ask the drop question again."""
    run = make_run()
    scripted_identity(run, tbc=True, dropped=["a printed menu"])
    say(run, BREW_LAB)
    assert run.paused and run.paused["kind"] == "charter_drop", run.paused
    assert run.paused["about"] == ["scope"]      # P52 (D468): what is left out is never Decide for me's
    say(run, "Drop them")
    if run.paused:
        say(run, "Finish as it is")
    assert run.goal["dropped_from_brief"] == ["a printed menu"] and run.outcome.startswith("Done with open items"), run.outcome
    follow = make_run()
    follow.rehydrate(run.dir)
    intakes = scripted_identity(follow, tbc=True, dropped=["a printed menu"])
    say(follow, "The webhook address is https://hooks.example.test/T000/B000")
    assert len(intakes) == 1 and not (follow.paused and follow.paused["kind"] == "charter_drop"), follow.paused
    assert follow.goal["to_be_confirmed"] == [] and follow.outcome.startswith("Done:"), follow.outcome


def test_p30_a_follow_up_still_asks_about_a_brief_item_newly_dropped(make_run):
    """review R5-2, guard: a brief item the follow-up's charter newly leaves out is still asked about."""
    run = make_run()
    scripted_identity(run, tbc=True)
    say(run, BREW_LAB)
    say(run, "Finish as it is")
    follow = make_run()
    follow.rehydrate(run.dir)
    scripted_identity(follow, tbc=True, dropped=["a printed menu"])
    say(follow, "The webhook address is https://hooks.example.test/T000/B000")
    assert follow.paused and follow.paused["kind"] == "charter_drop", follow.paused


def test_p30_a_follow_up_without_a_to_be_confirmed_item_still_goes_to_identitys_intake(make_run):
    """P293 (D812, the owner's choice of 22 Dec; was: skips Identity's intake): Identity reads every change after the goal and puts
    it on the checklist, so a follow-up's work is never refused as unasked (pulse-slack-32's dashboard)."""
    run = first_run(make_run, tbc=False)
    assert run.outcome.startswith("Done:"), run.outcome
    follow, intakes = follow_up(make_run, run, "Add a section for visiting hours", tbc=False)
    assert len(intakes) == 1 and "Add a section for visiting hours" in intakes[0], intakes
    assert follow.outcome.startswith("Done:"), follow.outcome


# ---- review R4-1, P30 amended (D433): a stage left with a blocked item is named in the run's outcome -------------------------
CAMPUS_DOCS = ("Design docs for Campus Notes. Users: students and teachers. Problem: students lose track of their notes. "
               "Must-have features: upload notes, search notes. Constraints: free to use. Success: 50 uploads per week.")      # a brief only: D591, no word of it picks a document


NEW_RUN = "Start a new run with it to finish."      # review R5-3: the hint of an earlier stage's blocked item


# ---- P55 (D471): a real run that did not pass in a stage that is not the last is named in the run's outcome --------------------
# D591: what follows a product is a send, so the stage that is not the last is the product (the app, its W-1 and its real run) and
# the one after it a test email of a document the run wrote.
def app_then_send(p31, monkeypatch, script, stages=(FT, "send_email")):
    """The app is the product, a test email follows it, and a document is there to send; the app's stage is at its end: everything
    but its real run passes."""
    monkeypatch.setenv("J2_TEST_EMAIL", "me@example.invalid")
    monkeypatch.delenv("J2_SEND_MODE", raising=False)
    go, _ = p31
    run = go(script)
    run.stages, run.stage_i, run.budget = list(stages), 0, 900
    (Path(run.dir) / "artifacts").mkdir(exist_ok=True)
    (Path(run.dir) / "artifacts" / "summary.md").write_text("# Sorted\n\nThe files are sorted.\n")
    p31_audit(run)
    return run


def change_ends(run):
    """J2_CHANGE: an ending that writes "Done: ..." itself, through the run's own loop (its net reads every earlier stage)."""
    run.turn, run.paused = None, None
    run.goal["to_be_confirmed"] = []

    def ends(*a, **k):
        run.turn, run.outcome = None, "Done: the change left the charter's items, rules and standards as they were; nothing to build."
    run._handoff = ends
    run.done = True
    run.post("user", "change nothing")
    run._run()
    return str(run.outcome)


P55_LINE = FT.upper() + " W-1's real run "
P55_CASES = pytest.mark.parametrize("script,done", [("import sys\nsys.exit(1)\n", False), (P31_OK, True)], ids=["exit 1", "passes"])


@P55_CASES
def test_p55_a_failed_real_run_before_the_last_stage_is_named_when_the_chain_ends(p31, monkeypatch, script, done):
    run = app_then_send(p31, monkeypatch, script)
    assert run._real_run_next({}) is True and len(p31_receipts(run)) == 1      # it runs once
    if done:      # then the chain goes on to the email
        assert run.stage_kind == "send_email" and [x["kind"] for x in run.deed_log] == ["send_email"], (run.stage_kind, run.deed_log)
        out = str(run.outcome)
        assert out.startswith("Done: ") and "real run" not in out and p46_summary_status(run) == "done", out
        assert "blocked" not in run.stage_archive[0]
    else:      # P168 (D647): it ran and failed: the stage's fix round; the chain never moves on to the email
        assert run.stage_i == 0 and run.deed_log == [] and run.stage_archive == [], (run.stage_i, run.deed_log)
        assert run.outcome is None and run.turn == "adaptation" and run.handoff["kind"] == "propose" \
            and "F-3 NEEDS_REVISION" in run.handoff["why"], run.handoff
        assert not (Path(run.dir) / f"stage-{FT}.json").exists()      # P168 (D647): the stage is not archived while its fix round runs
        run.sites = run.sites or ["v1"]
        run.outcome = run._ship_outcome("on the Requester's decision")      # P168 (D647): the chain ends there, finished as it is
        out = str(run.outcome)
        assert out.startswith("Done with open items:") and out.count("W-1's real run did not pass: python3 sort_files.py") == 1, out
        assert p46_summary_status(run) == "done_with_open_items"


@P55_CASES
def test_p55_the_net_of_the_loop_names_the_earlier_stages_failed_real_run(p31, monkeypatch, script, done):
    """An ending that writes "Done: ..." itself after the chain: the loop's net names the earlier stage's line, once."""
    run = app_then_send(p31, monkeypatch, script)
    run._real_run_next({})
    if not done:      # P168 (D647): it ran and failed: the stage's fix round, so the stage is still the current one, not an earlier one
        assert run.stage_i == 0 and run.outcome is None and run.turn == "adaptation" and "F-3 NEEDS_REVISION" in run.handoff["why"], run.handoff
    out = change_ends(run)
    assert out.count(P55_LINE) == 0 and out.count("W-1's real run did not pass") == (0 if done else 1) \
        and out.startswith("Done with open items:") is not done, out      # P168 (D647): named once, as the current stage's


def test_p55_a_real_run_that_never_started_or_was_not_judged_is_named(p31, monkeypatch):
    run = app_then_send(p31, monkeypatch, P31_OK)      # not started: the stage ends as a run template's partial stage, and the email goes
    run.run_tpl = {"name": "t", "selected": ["W-1"], "total": 2}
    run._run_tpl_stage_end()
    assert P55_LINE + "has not run" in str(run.outcome), run.outcome
    run = app_then_send(p31, monkeypatch, P31_OK)      # ran, and Audit's reading failed: not judged

    def boom(*a, **k):
        raise RuntimeError("the model is away")
    monkeypatch.setattr(run, "_judge_real_run", boom)
    with pytest.raises(RuntimeError):
        run._real_run_next({})
    run._goal_done({})
    out = str(run.outcome)
    assert out.startswith("Done with open items:") and P55_LINE + "did not pass" in out, out
    run = app_then_send(p31, monkeypatch, P46_NO_MODULE)      # sent back to the build, and the stage is left without it
    assert run._real_run_next({}) is True and run.workflows[0]["status"] == "failed"
    run._goal_done({})
    assert P55_LINE + "has not run" in str(run.outcome), run.outcome


@pytest.mark.parametrize("ending", ["gate_drop", "last_stage_tpl"])      # D591: the funding question has no "finish as it is" (that was the documents's)
def test_p55_an_ending_at_the_stage_itself_names_its_real_run_once(p31, monkeypatch, ending):
    """The stage is archived and still the current one (the funding question before the email, or the last stage): its
    real run is named, once."""
    run = app_then_send(p31, monkeypatch, P31_FAIL, (FT,) if ending == "last_stage_tpl" else (FT, "send_email"))
    if ending == "last_stage_tpl":
        run._real_run_once(run.workflows[0])
        run.run_tpl = {"name": "t", "selected": ["W-1"], "total": 2}
        run._run_tpl_stage_end()
    else:
        monkeypatch.setattr(run, "_stage_gate", lambda i, started=False: True)
        run._real_run_next({})
        # P168 (D647): it ran and failed, so the stage gate is never reached: the stage's fix round, and the Requester finishes
        # as it is from there (the stage gate's "drop" after a failed real run that ran is no longer a path)
        assert run.stage_i == 0 and run.outcome is None and run.turn == "adaptation" and "F-3 NEEDS_REVISION" in run.handoff["why"], run.handoff
        run.sites = run.sites or ["v1"]
        run.outcome = run._ship_outcome("on the Requester's decision")
    out = str(run.outcome)
    assert out.startswith("Done with open items:") and out.count("W-1's real run did not pass") == 1, out


@pytest.mark.parametrize("last", [False, True], ids=["then a test email", "last stage"])
@pytest.mark.parametrize("case", ["passes", "exit 1", "did not start", "not judged", "Audit says no", "sent back"])
def test_p55_the_chat_says_workable_at_a_stages_end_only_when_its_real_run_passed(p31, j2ft, monkeypatch, case, last):
    """review R2-1: the line at a stage's end, right after its real run."""
    script = {"exit 1": P31_FAIL, "sent back": P46_NO_MODULE}.get(case, P31_OK)
    run = app_then_send(p31, monkeypatch, script, (FT,) if last else (FT, "send_email"))
    noun, why = run.out["noun"], "W-1's real run did not pass: "
    if case == "did not start":
        monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: {"ran": False, "exit": None, "evidence": "nothing was run"})
    if case == "not judged":
        def boom(*a, **k):
            raise RuntimeError("the model is away")
        monkeypatch.setattr(run, "_judge_real_run", boom)
        with pytest.raises(RuntimeError):
            run._real_run_next({})
        run._goal_done({})
    else:
        if case == "Audit says no":
            monkeypatch.setattr(run, "_judge_real_run", lambda w, res, diff, mine, extra: {t: (False, "The log is empty.") for t in mine})
        assert run._real_run_next({}) is True
        if case == "sent back":      # back to the build, and the stage is left without it
            run._goal_done({})
    said = [m["text"] for m in run.chat if m["who"] == "system" and ("workable" in m["text"] or "has open items" in m["text"])]
    if case == "passes":
        assert said == [f"The {noun} is workable: every check passes."], said
    elif case in ("exit 1", "Audit says no"):      # P168 (D647): it ran and failed: the stage does not end (no line), its fix round starts
        assert said == [] and run.stage_i == 0 and run.outcome is None and run.turn == "adaptation" \
            and "F-3 NEEDS_REVISION" in run.handoff["why"], (said, run.handoff)
    else:
        line = {"did not start": why + "nothing was run", "not judged": why + "python3 sort_files.py", "sent back": "W-1's real run has not run"}[case]
        assert len(said) == 1 and said[0].startswith(f"The {noun} has open items: {line}"), said
        assert said[0].endswith(".") and not said[0].endswith(".."), said


def app_with_a_blocked_item(p31, monkeypatch, script, reason="a channel token"):
    """app_then_send whose app stage also has an item its builder set blocked (D433), left for the end of the run."""
    run = app_then_send(p31, monkeypatch, script)
    crit = run.goal["done_when"]
    run.goal["item_checks"] = {crit[0]: {"type": "file-exists", "target": "sort_files.py", "expect": True},
                               crit[1]: {"type": "file-exists", "target": "test_sort_files.py", "expect": True},
                               crit[2]: {"type": "real-run"}}
    run.workflows[0]["item_status"] = {crit[0]: {"status": "built", "reason": ""}}
    run.workflows.append({**{k: v for k, v in run.workflows[0].items() if k != "real_run"}, "id": "W-2", "atoms": [], "covers_text": [crit[1]],
                          "item_status": {crit[1]: {"status": "blocked", "reason": reason}}})
    assert run._real_run_next({}) is True
    return run, f"{FT.upper()} done-when item 2: {crit[1].rstrip('.')} blocked: needs {reason.rstrip('.')}. {NEW_RUN}"


@pytest.mark.parametrize("ending", ["chain", "change"])
def test_p55_a_failed_real_run_and_a_blocked_item_of_one_earlier_stage_are_both_named(p31, monkeypatch, ending):
    """review R2-3: the real run's line joins the stage's blocked lines, it never takes their place."""
    run, item = app_with_a_blocked_item(p31, monkeypatch, P31_FAIL)
    # P168 (D647): it ran and failed: the stage's fix round; the stage is never archived, so both are named as the current stage's
    assert run.stage_i == 0 and run.outcome is None and run.turn == "adaptation" and "F-3 NEEDS_REVISION" in run.handoff["why"], run.handoff
    if ending == "change":
        out = change_ends(run)
    else:      # P168 (D647): the chain ends where it is, finished as it is
        run.sites = run.sites or ["v1"]
        out = run.outcome = run._ship_outcome("on the Requester's decision")
    assert out.startswith("Done with open items:") and out.count(P55_LINE) == 0 and out.count("W-1's real run did not pass") == 1, out
    if ending == "chain":      # the blocked item is named beside it, once, with the current stage's hint
        assert out.count(item.removeprefix(f"{FT.upper()} ").replace(NEW_RUN, FOLLOW_UP)) == 1, out


@pytest.mark.parametrize("script", [P31_OK, P31_FAIL], ids=["passes", "fails"])
def test_p55_the_net_of_every_ending_never_doubles_the_full_stop(p31, monkeypatch, script):
    """review R2-4 (R4-3's rule): an earlier stage's line ends in "." already."""
    run, item = app_with_a_blocked_item(p31, monkeypatch, script)
    out = change_ends(run)
    if script == P31_FAIL:      # P168 (D647): it ran and failed, so the stage is still the current one: its real run's line ends the outcome
        assert "W-1's real run did not pass" in out and out.endswith(".") and ".." not in out, out
    else:
        assert out.endswith(item) and ".." not in out, out


# ---- beta fix, P31 amended (D434): a folder the brief names as ~/x is the same folder as its expanded form ------------------
@pytest.mark.parametrize("stated", ["~/demo/rename-test", "{home}/demo/rename-test"])
def test_p31_a_tilde_folder_and_its_expanded_form_both_register(sort_run, tmp_path, monkeypatch, stated):
    monkeypatch.setenv("HOME", str(tmp_path))      # a made-up home: no real home path in any file
    (tmp_path / "demo" / "rename-test").mkdir(parents=True)
    make, _ = sort_run
    run = make()
    run.request = "Build sort_files.py with a test, then run it on ~/demo/rename-test"
    folder = stated.format(home=tmp_path)
    rr = {**sort_proposals(folder, fix=True)[0]["real_run"], "command": ["python3", "sort_files.py", folder], "folder": folder}
    reg, refused, _ = run._register([{**sort_proposals(folder, fix=True)[0], "real_run": rr}])
    full = str(tmp_path / "demo" / "rename-test")
    assert [w["id"] for w in reg] == ["W-1"] and not refused, refused
    assert reg[0]["real_run"]["folder"] == full and reg[0]["real_run"]["command"] == ["python3", "sort_files.py", full]


def test_p31_a_folder_the_brief_does_not_name_is_still_refused(sort_run, tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    (tmp_path / "demo" / "other").mkdir(parents=True)
    make, _ = sort_run
    run = make()
    run.request = "Build sort_files.py with a test, then run it on ~/demo/rename-test"
    for folder in ("~/demo/other", str(tmp_path / "demo" / "other")):
        rr = {**sort_proposals(folder, fix=True)[0]["real_run"], "command": ["python3", "sort_files.py", folder], "folder": folder}
        reg, refused, _ = run._register([{**sort_proposals(folder, fix=True)[0], "real_run": rr}])
        assert reg == [] and len(refused) == 1 and "is not named in the brief" in str(refused[0]), refused


# ---- P34 (D437): a build's output holds only what was built; the CLI's .claude folder is removed and never copied ---------------

CLI_FOLDER = {".claude/.cc-writes/.keep": "", ".claude/note.json": "{}"}      # made up: the CLI's staging folder, and a file beside it


def test_p34_the_cli_folder_is_removed_after_a_builder_call_and_is_not_a_written_file(j2, make_run):
    run = make_run()
    run.post("user", "go")
    tools_call(j2, run, inside=CLI_FOLDER)
    out = Path(run.dir) / "out"
    assert (out / "build.py").is_file() and not (out / ".claude").exists()
    assert [f["path"] for f in run.call_log[-1]["tools"]["files_written"]] == ["build.py"]
    assert not [e for e in run.events if e["type"] == "outside_write"]


def test_p34_the_outside_write_check_still_stops_a_call_and_the_cli_folder_is_still_removed(j2, make_run):
    run = make_run()
    run.post("user", "go")
    with pytest.raises(j2.BuilderToolFault) as e:
        tools_call(j2, run, extra={"notes.txt": "x"}, inside=CLI_FOLDER)
    assert e.value.files == ["notes.txt"] and not (Path(run.dir) / "out" / ".claude").exists()


def test_p34_no_site_copy_carries_a_claude_folder(j2, make_run):
    run = make_run()
    run.post("user", "go")
    run._apply_output("website")
    out = Path(run._out_dir())
    for rel, body in {run._main_file(): "<!doctype html><title>t</title>", "pages/about.html": "<p>a</p>", **CLI_FOLDER,
                      "pages/.claude/y.json": "{}"}.items():
        (out / rel).parent.mkdir(parents=True, exist_ok=True)
        (out / rel).write_text(body)
    run._publish_out("<!doctype html><title>t</title>")
    site = Path(run.dir) / "site"
    assert (site / run._main_file()).is_file() and (site / "pages" / "about.html").is_file()
    assert not [p for p in site.rglob(".claude")]


# ---- P35 (D438): a real run states what it creates, changes and deletes; code compares it with the real run's own diff (D452)
# SUT-12 (impact.md §9), made up: in/ holds two notes, out/ is empty, and copy.py <input> <output> upper-cases each input file
# into the output and writes report.txt. Passed the folders swapped, it reads the empty out/ and writes report.txt into in/.
P35_COPY = ("import os, sys\nsrc, dst = sys.argv[1], sys.argv[2]\nnames = sorted(os.listdir(src))\n"
            "for n in names:\n    open(os.path.join(dst, n), 'w').write(open(os.path.join(src, n)).read().upper())\n"
            "open(os.path.join(dst, 'report.txt'), 'w').write(str(len(names)) + ' files\\n')\nprint('processed', len(names))\n")
P35_ALL = {"created": ["a.txt", "b.txt", "report.txt"], "changed": [], "deleted": []}
P35_DONE_WHEN = ["copy.py upper-cases each file of a given input folder into a given output folder.",
                 "copy.py writes report.txt with the number of files it copied.",
                 "Run on the notes folder, out/ holds A.txt-style upper-case copies and report.txt."]


@pytest.fixture
def p35(j2ft, tmp_path, monkeypatch):
    """(go, in, out): go(args, expect) makes a run whose W-1 (copy.py, its real run writing out/ and reading in/, checking
    item 3) is registered and done. The real run goes through P31's fake srt, which enforces nothing."""
    fake = tmp_path / "fake_srt.py"
    fake.write_text(P31_SRT)
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", f"python3 {fake}")
    src, dst = tmp_path / "in", tmp_path / "out"
    src.mkdir()
    dst.mkdir()
    (src / "a.txt").write_text("alpha\n")
    (src / "b.txt").write_text("beta\n")
    counter = itertools.count(1)

    def go(args=("in", "out"), expect=P35_ALL):
        run = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261124-0900{next(counter):02d}-5e12")
        run._apply_output(FT)
        run.request = f"Build copy.py, then run it on my notes in {src} and write the results to {dst}"
        run.goal, run.budget = {"statement": "x", "done_when": list(P35_DONE_WHEN)}, 100
        os.makedirs(run._out_dir(), exist_ok=True)
        where = {"in": str(src), "out": str(dst)}
        rr = {"command": ["python3", "copy.py", *(where[a] for a in args)], "folder": str(dst), "reads": [str(src)],
              "why": "The brief asks to run it on the Requester's notes.", "checks": [3], "expect": expect}
        reg, refused, _ = run._register([{**sort_proposals(str(dst), fix=True)[0], "real_run": rr}])
        assert [w["id"] for w in reg] == ["W-1"] and not refused, refused
        run.workflows[0]["status"] = "done"
        (Path(run._out_dir()) / "copy.py").write_text(P35_COPY)
        run.post("user", "Build it and run it on my notes")
        return run
    return go, src, dst


def test_p35_expect_mismatch_missing_and_unexpected(j2ft):
    em = j2ft.expect_mismatch
    dry = {"created": ["z.txt", "a.txt", "report.txt"], "changed": [], "deleted": []}
    assert em(P35_ALL | {"created": ["*.txt"]}, dry) == ""
    assert em(P35_ALL | {"created": ["a.txt", "report.txt", "z.txt"]}, dry) == ""
    assert em(P35_ALL | {"created": ["*.csv", "a.txt"]}, dry) == \
        "created: expected *.csv, got none; created: unexpected report.txt; created: unexpected z.txt"
    assert em({"created": ["*.txt"], "changed": [], "deleted": []}, {**dry, "deleted": ["old.txt"]}) == "deleted: unexpected old.txt"
    assert em({"created": ["*.txt"], "changed": ["keep.txt"], "deleted": []}, dry) == "changed: expected keep.txt, got none"
    assert em(P35_ALL, {"created": [], "changed": [], "deleted": []}) == \
        "created: expected a.txt, got none; created: expected b.txt, got none; created: expected report.txt, got none"


def p35_ran(run, monkeypatch, j2ft):
    """W-1's real run, unasked; (the AI calls it made, how often real_run ran)."""
    calls, runs, orig = [], [], j2ft.real_run
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: calls.append(fn) or {"say": "x", "findings": []})
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: runs.append(a) or orig(*a, **k))
    assert run._real_run_next({}) and run.paused is None
    return calls, runs


def test_p46_a_created_file_the_plan_did_not_name_goes_to_audit_who_decides(p35, j2ft, monkeypatch):
    """AC-14, amended by P292 (D811): expect says a.txt and b.txt; the script also writes report.txt. Before, its items failed
    with the mismatch and no Audit call (pulse-slack-32's real send failed so over its own state/pending.json). Now Audit reads
    the run, told by code which created file the plan did not name, and its verdict decides: here NEEDS_REVISION, so the item
    fails on Audit's word. Since P49 (D464) the row lists what the run created; a.txt and b.txt are both named, so none is
    the result. A changed file the plan did not name is still a mismatch (test_p49_a_changed_file_...)."""
    go, src, dst = p35
    run = go(expect={"created": ["a.txt", "b.txt"], "changed": [], "deleted": []})
    crit = run.goal["done_when"]
    run.audits = [{"output": FT, "rubric": [], "conditions": [], "after_real_run": [crit[2]], "cycle": 1, "version": 1,
                   "all_pass": False, "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": i != 3,
                                                   "verdict": "PASS" if i != 3 else "FAIL", "note": ""} for i, c in enumerate(crit, 1)]}]
    asked, runs, orig = [], [], j2ft.real_run
    stray = {"say": "x", "findings": [{"item": 3, "verdict": "NEEDS_REVISION", "evidence": "report.txt is a stray file"}]}
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: asked.append((fn, " ".join(map(str, a)))) or (stray if fn == "audit" else {"say": "x", "findings": []}))
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: runs.append(a) or orig(*a, **k))
    assert run._real_run_next({}) and run.paused is None
    r = p31_receipts(run)[-1]
    audit = [t for fn, t in asked if fn == "audit"]
    assert len(runs) == 1 and r["ran"] and r["exit"] == 0 and len(audit) == 1, (asked, r)
    assert "NOT IN ITS PLAN (by code): it also created report.txt, which its plan's expect does not name" in audit[0]
    assert r["audit"] == {"3": {"verdict": "NEEDS_REVISION", "evidence": "report.txt is a stray file"}}
    assert (r["created"], r["changed"], r["deleted"], r["result"]) == (["a.txt", "b.txt", "report.txt"], [], [], "")
    row = next(x for x in run.audits[-1]["results"] if x["item"] == 3)
    assert (row["pass"], row["verdict"]) == (False, "NEEDS_REVISION"), row
    assert run.real_runs_done == {"W-1": True}, "it did what it said; Audit's verdict fails the item, not the receipt"
    assert sorted(os.listdir(dst)) == ["a.txt", "b.txt", "report.txt"], "it ran on the folder itself; nothing runs again"
    assert not any("Not what it said it would do" in m["text"] for m in run.chat)


def test_p46_no_copy_no_placeholder_one_run(p35, j2ft, monkeypatch, tmp_path):
    """AC-9: no .dryrun- folder, no placeholder file, the command runs once, on the folder itself."""
    go, src, dst = p35
    run = go()
    made = []
    orig_mkdtemp = j2ft.tempfile.mkdtemp
    monkeypatch.setattr(j2ft.tempfile, "mkdtemp", lambda *a, **k: made.append(k.get("prefix")) or orig_mkdtemp(*a, **k))
    calls, runs = p35_ran(run, monkeypatch, j2ft)
    assert len(runs) == 1 and runs[0][1]["folder"] == str(dst) and runs[0][1]["command"][2:] == [str(src), str(dst)]
    assert ".dryrun-" not in made and not list(tmp_path.rglob(".dryrun-*")) and not list(tmp_path.rglob("secrets/s0"))
    assert sorted(os.listdir(dst)) == ["a.txt", "b.txt", "report.txt"] and calls == ["audit"]
    assert not hasattr(j2ft, "real_run_dry") and not hasattr(j2ft, "dry_secret_files") and not hasattr(run, "real_runs_dry")


@pytest.mark.parametrize("expect", [None, {"created": [], "changed": [], "deleted": []}, "report.txt",
                                    {"created": ["report.txt"]}, {"created": ["report.txt", ""], "changed": [], "deleted": []},
                                    {"created": ["/abs/report.txt"], "changed": [], "deleted": []},
                                    {"created": ["../report.txt"], "changed": [], "deleted": []},
                                    {"created": ["./report.txt"], "changed": [], "deleted": []},      # review R1-8: never matches a
                                    {"created": ["pdf/"], "changed": [], "deleted": []}])      # file path of the diff, so refused
def test_p35_a_real_run_without_expect_is_refused_with_its_own_key(p35, j2ft, expect):
    go, src, dst = p35
    run = go()
    rr = {**run.workflows[0]["real_run"], "expect": expect}
    if expect is None:
        rr.pop("expect")
    run.workflows[0]["status"] = "failed"      # as after a failed build: the fix proposes the same real run again
    reg, refused, _ = run._register([{**sort_proposals(str(dst), fix=True)[0], "real_run": rr, "revises": "W-1"}])
    assert not reg and len(refused) == 1 and "real_run expect" in refused[0], refused
    assert run.rejections[-1]["key"] == ["real_run_expect"]
    assert j2ft.real_run_expect_problems(rr) and j2ft.real_run_expect_problems({**rr, "expect": P35_ALL}) == []


def test_p35_the_proposal_rules_ask_for_expect(j2ft, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261124-090100-5e12")
    run._apply_output(FT)
    assert run.out.get("test_runner") and j2ft.llm.tools_on()
    # P41 (D446) appends its environment rule right after this one and P46 (D452) its internet rule after that
    assert run.ATOM_RULES.endswith(j2ft.REAL_RUN_EXPECT_RULE + j2ft.REAL_RUN_ENV_RULE + j2ft.REAL_RUN_NET_RULE + j2ft.work_folder_rule() + j2ft.REAL_RUN_TIME_RULE + j2ft.REAL_RUN_SEND_RULE
                                   + j2ft.REAL_DATA_PLAN_RULE + j2ft.REAL_DATA_RUN_LINE + j2ft.JUDGMENT_PLAN_RULE + j2ft.HUMAN_ATTENTION_RULE + j2ft.AFTER_REAL_RUN_RULE + j2ft.REAL_RUN_FORM_RULE) \
        and '"expect"' in j2ft.REAL_RUN_EXPECT_RULE      # D488 (P69): the send rule last of them; P126 (D603): the real-data rules; P153 (D630): the after-real-run rule; P156 (D633): the form rule last of all
    assert "file paths or globs" in j2ft.REAL_RUN_EXPECT_RULE and "never a folder" in j2ft.REAL_RUN_EXPECT_RULE
    assert j2ft.REAL_RUN_EXPECT_RULE.count("An output the command names: by exact path, never by glob; a glob only for names not "
                                           "known beforehand.") == 1      # D466 (review R1-2, R2-1)
    monkeypatch.setenv("J2_AGENT_TOOLS", "0")
    run._apply_output(FT)
    assert j2ft.REAL_RUN_EXPECT_RULE not in run.ATOM_RULES


# ---- P41 (D446): a script gets only PATH, HOME, locale and temp folder, plus what its plan states; secrets go by file path ---
# Made-up script: it reports its environment's names, a few values and the secret file's size, never the file's content;
# printed, and written to argv[2] when given.
P41_DUMP = ("import json, os, sys\nf = os.environ.get('API_CRED_FILE')\nok = bool(f) and os.path.isfile(f)\n"
            "r = json.dumps({'names': sorted(os.environ), 'vals': {k: os.environ.get(k) for k in ('SUT22_LEAK', "
            "'FAKE_SERVICE_TOKEN', 'PLAN_LEVEL', 'API_CRED_FILE', 'J2_SMTP_PASSWORD', 'PYTHONPATH')}, "
            "'cred': {'exists': ok, 'size': os.path.getsize(f) if ok else None}}, separators=(',', ':'))\n"
            "print(r)\nif len(sys.argv) > 2:\n    open(sys.argv[2], 'w').write(r)\n")
# Made-up stand-in for srt: it records its own environment and the allowRead it was given, then runs the -c command as a
# list (never a shell; no sandbox: test only).
P41_SRT = ("import json, os, shlex, subprocess, sys\na = sys.argv[1:]\nconf = json.load(open(a[a.index('-s') + 1]))\n"
           "json.dump({'env': sorted(os.environ), 'allowRead': conf['filesystem']['allowRead']}, open(sys.argv[0] + '.seen', 'w'))\n"
           "sys.exit(subprocess.run(shlex.split(a[a.index('-c') + 1])).returncode)\n")
P41_CRED = "made-up-cred"


@pytest.fixture
def p41(tmp_path, monkeypatch):
    """(out, folder, cred, fake srt, report): a built folder holding the dump, the stated folder, a made-up secret file, the
    fake srt and where the dump writes its report; the app's environment holds made-up leaks."""
    out, folder = tmp_path / "out", tmp_path / "folder"
    out.mkdir()
    folder.mkdir()
    (out / "dump.py").write_text(P41_DUMP)
    cred = tmp_path / "cred.txt"
    cred.write_text(P41_CRED)
    fake = tmp_path / "fake_srt.py"
    fake.write_text(P41_SRT)
    monkeypatch.setenv("SUT22_LEAK", "x")
    monkeypatch.setenv("FAKE_SERVICE_TOKEN", "x")
    monkeypatch.setenv("PYTHONPATH", str(tmp_path / "made-up-path"))
    monkeypatch.setenv("J2_SANDBOX", "0")
    return out, folder, cred, fake, tmp_path / "report.json"


def p41_rr(folder, report=None, **extra):
    return {"command": [sys.executable, "dump.py", str(folder)] + ([str(report)] if report else []), "folder": str(folder), **extra}


def p41_dump(res):
    assert res["ran"] and res["exit"] == 0, res
    return json.loads(res["output"].strip().splitlines()[-1])


def p41_fake_srt(monkeypatch, fake):
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", shlex.join([sys.executable, str(fake)]))      # shlex.join: split back exactly, on any OS
    return Path(str(fake) + ".seen")


P41_ENV = {"settings": {"PLAN_LEVEL": "basic"}}


def test_p41_real_run_env_is_clean_without_a_sandbox(j2ft, p41):
    out, folder, *_ = p41
    d = p41_dump(j2ft.real_run(str(out), p41_rr(folder), 30))
    assert d["vals"] == dict.fromkeys(d["vals"]), d["vals"]      # no leak, no PYTHONPATH, no SMTP password
    # __CF*: macOS adds __CF_USER_TEXT_ENCODING to every process it starts
    assert {n for n in d["names"] if not n.startswith("__CF")} - set(j2ft.llm.RUN_PASS_NAMES) == set(), d["names"]


def test_p41_real_run_gets_settings_and_secret_paths(j2ft, p41, monkeypatch):
    out, folder, cred, fake, _ = p41
    rr = p41_rr(folder, **P41_ENV, secret_files={"API_CRED_FILE": str(cred)})
    res = j2ft.real_run(str(out), rr, 30)
    d = p41_dump(res)
    assert d["vals"]["PLAN_LEVEL"] == "basic" and d["vals"]["API_CRED_FILE"] == str(cred) and d["vals"]["SUT22_LEAK"] is None
    assert d["cred"] == {"exists": True, "size": len(P41_CRED)} and P41_CRED not in json.dumps(res)
    seen = p41_fake_srt(monkeypatch, fake)
    res = j2ft.real_run(str(out), rr, 30)
    d = p41_dump(res)
    assert "in the sandbox" in res["evidence"], res["evidence"]
    assert d["vals"]["PLAN_LEVEL"] == "basic" and d["vals"]["API_CRED_FILE"] == str(cred) and d["vals"]["SUT22_LEAK"] is None
    assert str(cred) in json.loads(seen.read_text())["allowRead"] and P41_CRED not in json.dumps(res)


@pytest.mark.skipif(os.name == "nt", reason="on Windows the names are passed to srt with env=; there is no env program to wrap with")
def test_p41_srt_itself_gets_the_base_only(j2ft, p41, monkeypatch):
    out, folder, cred, fake, _ = p41
    seen = p41_fake_srt(monkeypatch, fake)
    d = p41_dump(j2ft.real_run(str(out), p41_rr(folder, **P41_ENV, secret_files={"API_CRED_FILE": str(cred)}), 30))
    srt_env = json.loads(seen.read_text())["env"]
    assert not {"PLAN_LEVEL", "API_CRED_FILE", "SUT22_LEAK"} & set(srt_env), srt_env
    assert d["vals"]["PLAN_LEVEL"] == "basic" and d["vals"]["API_CRED_FILE"] == str(cred)


def test_p41_smtp_password_from_env_file_never_reaches_a_script(j2ft, p41, monkeypatch, tmp_path):
    from sutra_app.engine import paths
    out, folder, *_ = p41
    monkeypatch.setenv("J2_SMTP_PASSWORD", "")
    (tmp_path / ".env").write_text("J2_SMTP_PASSWORD=made-up-pass\n")
    assert paths.load_env_file(tmp_path / ".env") == ("J2_SMTP_PASSWORD",)
    assert os.environ["J2_SMTP_PASSWORD"] == "made-up-pass"
    d = p41_dump(j2ft.real_run(str(out), p41_rr(folder), 30))
    assert "J2_SMTP_PASSWORD" not in d["names"] and d["vals"]["J2_SMTP_PASSWORD"] is None


@needs_bundled_srt
def test_p41_real_srt_reads_a_secret_file_under_home(j2ft, p41, monkeypatch, tmp_path):
    out, folder, *_ = p41
    home = tmp_path / "home"
    home.mkdir()
    cred = home / "cred.txt"
    cred.write_text(P41_CRED)
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)      # the bundled srt (D462)
    res = j2ft.real_run(str(out), p41_rr(folder, secret_files={"API_CRED_FILE": str(cred)}), 60)
    assert res["exit"] == 0 and "in the sandbox" in res["evidence"], res
    assert p41_dump(res)["cred"] == {"exists": True, "size": len(P41_CRED)}


# What srt 0.0.83 (bundled, D462) adds itself for the script it starts (generateProxyEnvVars, sandbox-utils.js): its own localhost proxy, with a
# per-process random token (sandbox-manager.js, randomBytes(16)), and the per-tool proxy and trust settings that point at it.
# None of these comes from the app: srt is started with the base environment only (test_p41_srt_itself_gets_the_base_only).
SRT_OWN_NAMES = {
    "SANDBOX_RUNTIME", "TMPDIR", "PWD", "SHLVL", "_",
    "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "FTP_PROXY", "GRPC_PROXY", "RSYNC_PROXY", "NO_PROXY",
    "http_proxy", "https_proxy", "all_proxy", "ftp_proxy", "grpc_proxy", "no_proxy",
    "DOCKER_HTTP_PROXY", "DOCKER_HTTPS_PROXY", "GIT_CONFIG_PARAMETERS", "GIT_SSH_COMMAND", "SRT_SSH_PROXY_COMMAND",
    "JAVA_TOOL_OPTIONS", "CLOUDSDK_PROXY_TYPE", "CLOUDSDK_PROXY_ADDRESS", "CLOUDSDK_PROXY_PORT",
    "CLOUDSDK_PROXY_USERNAME", "CLOUDSDK_PROXY_PASSWORD",
}


@needs_bundled_srt
def test_p41_real_srt_adds_only_its_own_proxy_names(j2ft, p41, monkeypatch, tmp_path):
    """Under the real srt the script sees the base, the plan's settings and srt's own local-proxy names: nothing else."""
    out, folder, *_ = p41
    home = tmp_path / "home"      # srt denies reads under ~; a temp HOME keeps this interpreter readable, as the tests below do
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)      # the bundled srt (D462)
    res = j2ft.real_run(str(out), p41_rr(folder, **P41_ENV), 60)
    assert res["exit"] == 0 and "in the sandbox" in res["evidence"], res
    d = p41_dump(res)
    extra = {n for n in d["names"] if not n.startswith("__CF")} - set(j2ft.llm.RUN_PASS_NAMES) - set(P41_ENV["settings"])
    assert extra <= SRT_OWN_NAMES, sorted(extra - SRT_OWN_NAMES)
    assert d["vals"]["SUT22_LEAK"] is None and d["vals"]["J2_SMTP_PASSWORD"] is None


@needs_bundled_srt
def test_p41_real_srt_reads_a_secret_file_named_through_a_symlink(j2ft, p41, monkeypatch, tmp_path):
    """R1-2: the stored path is the real file, so srt's allowRead (and the env and the card) name what the script opens."""
    out, folder, *_ = p41
    keys = tmp_path / "home" / "keys"
    keys.mkdir(parents=True)
    (keys / "real.txt").write_text(P41_CRED)
    link = tmp_path / "home" / "link.txt"
    link.symlink_to(keys / "real.txt")
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)      # the bundled srt (D462)
    stored = j2ft.real_run_env_fields({"secret_files": {"API_CRED_FILE": "~/link.txt"}})      # as _register stores it
    assert stored == {"secret_files": {"API_CRED_FILE": os.path.realpath(keys / "real.txt")}}
    res = j2ft.real_run(str(out), p41_rr(folder, **stored), 60)
    assert res["exit"] == 0 and "in the sandbox" in res["evidence"], res
    assert p41_dump(res)["cred"] == {"exists": True, "size": len(P41_CRED)}


def test_p41_test_rerun_sees_no_app_variable(j2ft, p41):
    """T3 (owner Q4): the builder's test rerun gets the clean base only; a made-up app variable never reaches it."""
    _, folder, *_ = p41
    (folder / "t.py").write_text("import os, sys\nsys.exit(1 if {'SUT22_LEAK', 'PYTHONPATH'} & set(os.environ) else 0)\n")
    res = j2ft.sandbox_rerun(str(folder), [sys.executable, "{target}"], "t.py", 30)
    assert res["pass"] is True, res


# Made-up values for the base names added in the SUT-22 follow-up; the script exits 0 only when it sees every one.
P41_USER_ENV = {"USER": "made-up-user", "LOGNAME": "made-up-user", "SHELL": "/made/up/sh", "TZ": "UTC", "TERM": "dumb"}
P41_READS = "import os, sys\nwant = {}\nsys.exit(0 if all(os.environ.get(k) == v for k, v in want.items()) else 3)\n"


def test_p41_a_real_run_passes_a_script_that_reads_user(j2ft, p41, monkeypatch):
    """D446 follow-up: USER, LOGNAME, SHELL, TZ and TERM are in the base, so a script reading $USER passes its real run."""
    out, folder, _, fake, _ = p41
    for k, v in P41_USER_ENV.items():
        monkeypatch.setenv(k, v)
    (out / "reads.py").write_text(P41_READS.format(P41_USER_ENV))
    p41_fake_srt(monkeypatch, fake)
    res = j2ft.real_run(str(out), {"command": [sys.executable, "reads.py"], "folder": str(folder)}, 30)
    assert res["ran"] is True and res["exit"] == 0, res
    assert set(P41_USER_ENV) <= set(j2ft.llm.RUN_PASS_NAMES)


def test_p41_an_arbitrary_setting_reaches_the_script(j2ft, p41, monkeypatch, tmp_path):
    """D446: any variable the plan names as a setting reaches the script, with or without the sandbox runtime."""
    out, folder, _, fake, _ = p41
    named = {"MY_TOOL_HOME": "/made/up/path"}
    assert j2ft.real_run_env_problems({"settings": named}, "", str(tmp_path)) == []
    (out / "reads.py").write_text(P41_READS.format(named))
    rr = {"command": [sys.executable, "reads.py"], "folder": str(folder), "settings": named}
    res = j2ft.real_run(str(out), rr, 30)
    assert res["ran"] and res["exit"] == 0, res
    assert j2ft.real_run(str(out), {**rr, "settings": {}}, 30)["exit"] == 3, "not named: not passed"
    p41_fake_srt(monkeypatch, fake)
    assert j2ft.real_run(str(out), rr, 30)["exit"] == 0


def test_p41_builders_and_planner_are_told_the_base_and_to_name_the_rest(j2ft, tmp_path, monkeypatch):
    """D446 follow-up: Adaptation's rule and the tools builder's prompt list the base names and say any other variable is
    named in the real run's settings (secrets as secret_files)."""
    base = "PATH, HOME, USER, LOGNAME, SHELL, TZ, TERM"
    assert base in j2ft.REAL_RUN_ENV_RULE and '"settings"' in j2ft.REAL_RUN_ENV_RULE
    rule = j2ft.SCRIPT_ENV_RULE
    assert base in rule and "settings" in rule and "secret_files" in rule
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261125-090200-5e12")
    run._apply_output(FT)
    run.goal, run.budget = {"statement": "copy", "done_when": ["copy.py copies the files"]}, 100
    os.makedirs(run._out_dir(), exist_ok=True)
    w = {"id": "W-1", "name": "copier", "purpose": "copy", "outputs": [f"{FT}/copy.py"], "status": "running", "calls_used": 0,
         "retries_used": 0, "cost": 10, "cycle": 1, "section": "W-1", "covers": [1],
         "atoms": [{"id": "W-1.a1", "goal": "copy", "expected_output": [],
                    "verification": [{"text": "copy.py exists", "type": "file-exists", "target": "copy.py", "expect": True}]}]}
    run.workflows = [w]
    j2ft.add_workflow_agent("W-1")
    prompts = []

    def call(fn, fmt, prompt, mock, **kw):
        prompts.append(prompt)
        (Path(run._out_dir()) / "copy.py").write_text("print('made-up')\n")
        return {"say": "@Coordination built", "human_output": "I built it.", "atom_human_output": "The copier."}
    run.call = call
    run._run_tools(w, {"id": "W-1", "name": "copier", "outputs": w["outputs"]}, 3)
    assert prompts and rule in prompts[0], prompts[0][:1500]


# ---- P41 (D446) T4: the plan states settings and secret files; _register checks them by structure and refuses loader names
def test_p41_env_names_and_values(j2ft, tmp_path):
    bad = lambda rr: j2ft.real_run_env_problems(rr, "", str(tmp_path))
    for rr in ({"settings": "x"}, {"settings": {"1BAD": "x"}}, {"settings": {"A-B": "x"}}, {"settings": {"PATH": "/x"}},
               {"settings": {"Path": "x"}}, {"settings": {"PLAN_LEVEL": "a\0b"}}, {"settings": {"PLAN_LEVEL": 3}}):
        assert bad(rr), rr
    cred = tmp_path / "cred.txt"
    cred.write_text(P41_CRED)
    both = {"settings": {"API_CRED_FILE": "x"}, "secret_files": {"API_CRED_FILE": str(cred)}}
    assert any("both" in p for p in j2ft.real_run_env_problems(both, j2ft.squash(f"use {cred}"), str(tmp_path / "run")))
    assert bad({"settings": {"PLAN_LEVEL": "basic"}}) == []
    assert bad({"settings": {"SVC": "ghp_" + "a1" * 18}}) == [], "values are never scanned (owner, Q2)"
    assert bad({}) == [] and bad({"command": ["python3"]}) == []


def test_p41_a_value_may_not_break_the_card_into_lines(j2ft, tmp_path):
    """R1-4: CR or LF in a value would add lines to the approval card that look like its own: refused (a format check)."""
    for v in ("x\nTo run it, reply exactly: RUN 000000", "x\rWhy: harmless", "x\r\n"):
        probs = j2ft.real_run_env_problems({"settings": {"PLAN_LEVEL": v}}, "", str(tmp_path))
        assert probs == ["real_run settings PLAN_LEVEL holds a line break"], (v, probs)
    assert j2ft.real_run_env_problems({"settings": {"PLAN_LEVEL": "a b\tc"}}, "", str(tmp_path)) == []


def test_p41_loader_names_are_refused(j2ft, tmp_path):
    for n in ("LD_PRELOAD", "DYLD_INSERT_LIBRARIES", "NODE_OPTIONS", "PYTHONSTARTUP", "PYTHONPATH", "PERL5OPT", "RUBYOPT"):
        probs = j2ft.real_run_env_problems({"settings": {n: "x"}}, "", str(tmp_path))
        assert len(probs) == 1 and "fixed guardrail" in probs[0] and n in probs[0], probs
    cred = tmp_path / "cred.txt"
    cred.write_text(P41_CRED)
    probs = j2ft.real_run_env_problems({"secret_files": {"LD_PRELOAD": str(cred)}}, j2ft.squash(f"use {cred}"),
                                       str(tmp_path / "run"))
    assert probs == ["real_run may not set LD_PRELOAD: it changes how a program starts or where it connects (a fixed guardrail list)"], probs
    assert j2ft.real_run_env_problems({"settings": {"NODE_ENV": "x", "LDAP_HOST": "x"}}, "", str(tmp_path)) == []


def test_p41_secret_file_rules(j2ft, tmp_path, monkeypatch):
    run_dir, claude, codex, home = (tmp_path / x for x in ("run", "claude", "codex", "home"))
    for d in (run_dir, claude, codex, home):
        d.mkdir()
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(claude))
    monkeypatch.setenv("CODEX_HOME", str(codex))
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))      # Windows: expanduser reads USERPROFILE
    files = {}
    for k, d in (("ok", tmp_path), ("unnamed", tmp_path), ("run", run_dir), ("claude", claude), ("codex", codex), ("home", home)):
        files[k] = d / f"{k}.txt"
        files[k].write_text(P41_CRED)
    named = [str(files[k]) for k in ("ok", "run", "claude", "codex")] + [str(tmp_path / "gone.txt"), str(tmp_path)]
    source = j2ft.squash("Use " + ", ".join(named) + " and ~/home.txt")
    probs = lambda p: j2ft.real_run_env_problems({"secret_files": {"API_CRED_FILE": p}}, source, str(run_dir))
    for p in ("cred.txt", str(files["unnamed"]), str(tmp_path / "gone.txt"), str(tmp_path), str(files["run"]),
              str(files["claude"]), str(files["codex"])):
        assert probs(p), p
    assert any("not named" in x for x in probs(str(files["unnamed"])))
    assert any("sign-in" in x for x in probs(str(files["claude"])))
    assert probs(str(files["ok"])) == [] and probs("~/home.txt") == []
    assert j2ft.real_run_env_fields({"secret_files": {"API_CRED_FILE": "~/home.txt"}, "command": ["x"]}) == {
        "secret_files": {"API_CRED_FILE": os.path.expanduser("~/home.txt")}}


def test_p41_case_variant_of_a_sign_in_file_is_refused(j2ft, tmp_path, monkeypatch):
    """R1-1: on a case-insensitive disk (macOS, Windows default) an upper-cased path names the same sign-in file: refused."""
    claude = tmp_path / "claudecfg"
    claude.mkdir()
    (claude / "creds.json").write_text(P41_CRED)
    if not (tmp_path / "CLAUDECFG").exists():
        pytest.skip("the temp folder's file system is case-sensitive: a case variant is another file there")
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(claude))
    variant = str(tmp_path / "CLAUDECFG" / "creds.json")
    probs = j2ft.real_run_env_problems({"secret_files": {"API_CRED_FILE": variant}}, j2ft.squash(f"use {variant}"),
                                       str(tmp_path / "run"))
    assert any("sign-in" in x for x in probs), probs


@pytest.fixture
def p41_reg(j2ft, tmp_path, monkeypatch):
    """register(**fields): a fresh p35-style run (copy.py reading in/, writing out/) whose request names the made-up secret
    file and a fake Claude sign-in folder's file; it registers W-1 with fields on its real run: (run, registered, refused)."""
    src, dst, claude, home = (tmp_path / x for x in ("in", "out", "claude", "home"))
    for d in (src, dst, claude, home):
        d.mkdir()
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(claude))
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    (home / "cred.txt").write_text(P41_CRED)
    (claude / "cred.txt").write_text(P41_CRED)
    counter = itertools.count(1)

    def register(**fields):
        run = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261125-0900{next(counter):02d}-5e12")
        run._apply_output(FT)
        run.request = (f"Build copy.py, then run it on my notes in {src} and write the results to {dst}; "
                       f"the key is in ~/cred.txt (or {claude / 'cred.txt'})")
        run.goal, run.budget = {"statement": "x", "done_when": list(P35_DONE_WHEN)}, 100
        rr = {"command": ["python3", "copy.py", str(src), str(dst)], "folder": str(dst), "reads": [str(src)],
              "why": "The brief asks to run it on the Requester's notes.", "checks": [3], "expect": P35_ALL, **fields}
        reg, refused, _ = run._register([{**sort_proposals(str(dst), fix=True)[0], "real_run": rr}])
        return run, reg, refused
    return register, home, claude


def test_p41_register_stores_and_refuses_with_its_key(p41_reg):
    register, home, claude = p41_reg
    run, reg, refused = register(settings={"PLAN_LEVEL": "basic"}, secret_files={"API_CRED_FILE": "~/cred.txt"})
    assert len(reg) == 1 and not refused, refused
    assert reg[0]["real_run"]["settings"] == {"PLAN_LEVEL": "basic"}
    assert reg[0]["real_run"]["secret_files"] == {"API_CRED_FILE": os.path.expanduser("~/cred.txt")}      # written out
    run, reg, refused = register(secret_files={"API_CRED_FILE": str(claude / "cred.txt")})
    assert not reg and len(refused) == 1 and run.rejections[-1]["key"] == ["real_run_env"], refused
    run, reg, refused = register(settings={"NODE_OPTIONS": "--x"})
    assert not reg and "fixed guardrail" in refused[0] and run.rejections[-1]["key"] == ["real_run_env"], refused
    run, reg, refused = register()
    assert len(reg) == 1 and not {"settings", "secret_files"} & set(reg[0]["real_run"]), reg[0]["real_run"]


def test_p41_rule_joins_atom_rules_with_tools_and_runner(j2ft, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261125-090100-5e12")
    run._apply_output(FT)
    assert run.out.get("test_runner") and j2ft.llm.tools_on()
    assert run.ATOM_RULES.endswith(j2ft.REAL_RUN_EXPECT_RULE + j2ft.REAL_RUN_ENV_RULE + j2ft.REAL_RUN_NET_RULE + j2ft.work_folder_rule() + j2ft.REAL_RUN_TIME_RULE + j2ft.REAL_RUN_SEND_RULE
                                   + j2ft.REAL_DATA_PLAN_RULE + j2ft.REAL_DATA_RUN_LINE + j2ft.JUDGMENT_PLAN_RULE + j2ft.HUMAN_ATTENTION_RULE + j2ft.AFTER_REAL_RUN_RULE + j2ft.REAL_RUN_FORM_RULE)      # P46 (D452); D488 (P69); P296 (D817); P126 (D603); P153 (D630); P156 (D633): last of all
    rule = j2ft.REAL_RUN_ENV_RULE
    assert '"settings"' in rule and '"secret_files"' in rule and "placeholder" not in rule and "NODE_OPTIONS" in rule      # D452
    monkeypatch.setenv("J2_AGENT_TOOLS", "0")
    run._apply_output(FT)
    assert j2ft.REAL_RUN_ENV_RULE not in run.ATOM_RULES


@pytest.mark.skipif(sys.platform == "win32", reason="the FT form's runner is python3, which a Windows runner may not have")
def test_p41_no_message_holds_a_secret_path_or_a_setting_value(j2ft, p41_reg, monkeypatch, tmp_path):
    """AC-22: the run happens; no chat message holds the secret file's path or a setting's value; the row holds the path;
    the process gets the clean environment plus those names."""
    register, home, _ = p41_reg
    fake = tmp_path / "fake_srt.py"
    fake.write_text(P41_SRT)
    p41_fake_srt(monkeypatch, fake)
    cred = os.path.expanduser("~/cred.txt")
    run, reg, refused = register(settings={"PLAN_LEVEL": "made-up-level", "REGION": "eu"}, secret_files={"API_CRED_FILE": "~/cred.txt"})
    assert len(reg) == 1 and not refused, refused
    run.workflows[0]["status"] = "done"
    os.makedirs(run._out_dir(), exist_ok=True)
    (Path(run._out_dir()) / "copy.py").write_text(P35_COPY)
    (tmp_path / "in" / "a.txt").write_text("alpha\n")
    (tmp_path / "in" / "b.txt").write_text("beta\n")
    run.post("user", "Build it and run it on my notes")
    assert run._real_run_next({}) is True and run.paused is None
    r = p31_receipts(run)[-1]
    assert r["ran"] and r["exit"] == 0, r
    assert r["settings"] == {"PLAN_LEVEL": "made-up-level", "REGION": "eu"} and r["secret_files"] == {"API_CRED_FILE": cred}
    said = json.dumps([m["text"] for m in run.chat])
    assert cred not in said and "made-up-level" not in said and P41_CRED not in json.dumps(r) and P41_CRED not in said
    assert str(Path(cred)) in json.loads(Path(str(fake) + ".seen").read_text())["allowRead"]


# ---- P42 (D447): a build with a requirements.txt gets an environment of its own, installed with no question (D452); its test and
# its real run use that python. No network: a fake python stands in for the interpreter, its venv module and pip, and a fake
# sandbox runtime records its settings. The fakes hold their log's path: D446's clean environment passes them no variable ---------------------------------------------------------------------------------------------
# TEST ONLY: "-m venv" makes a folder holding a copy of this file, "-m pip install" writes one module per requirements line into it,
# "-m pip list" lists them, and anything else runs with the real python, which sees those modules only through the environment's copy.
P42_FAKE_PYTHON = """#!{exe}
import json, os, shutil, subprocess, sys
me, a = os.path.abspath(sys.argv[0]), sys.argv[1:]
site = os.path.join(os.path.dirname(os.path.dirname(me)), "site")
def note(kind):
    with open({log!r}, "a") as f:
        f.write(json.dumps({{"kind": kind, "argv": a, "python": me}}) + "\\n")
if a[:2] == ["-m", "venv"]:
    note("venv")
    os.makedirs(os.path.join(a[2], "bin"))
    os.makedirs(os.path.join(a[2], "site"))
    shutil.copy(me, os.path.join(a[2], "bin", "python"))
    sys.exit(0)
if a[:3] == ["-m", "pip", "install"]:
    note("pip install")
    if os.path.exists({log!r} + ".pipfail"):
        sys.stderr.write("ERROR: No matching distribution found for " + open({log!r} + ".pipfail").read() + "\\n")
        sys.exit(1)
    for line in open(a[a.index("-r") + 1]):
        name, _, version = line.strip().partition("==")
        if name:
            open(os.path.join(site, name.replace("-", "_") + ".py"), "w").write("VERSION = %r\\n" % version)
    sys.exit(0)
if a[:3] == ["-m", "pip", "list"]:
    print(json.dumps([{{"name": f[:-3], "version": open(os.path.join(site, f)).read().split("'")[1]}}
                      for f in sorted(os.listdir(site)) if f.endswith(".py")]))
    sys.exit(0)
note("run")
env = dict(os.environ)
if os.path.isdir(site):
    env["PYTHONPATH"] = site
sys.exit(subprocess.run([{exe!r}] + a, env=env).returncode)
"""
# TEST ONLY stand-in for the sandbox runtime (srt -s <settings> -c <command>): records the settings, runs the command WITHOUT a sandbox
P42_FAKE_SANDBOX = """import json, os, subprocess, sys
LOG = __LOG__
a = sys.argv[1:]
with open(LOG, "a") as f:
    f.write(json.dumps({"kind": "sandbox", "settings": json.load(open(a[a.index("-s") + 1])), "command": a[a.index("-c") + 1]}) + "\\n")
sys.exit(subprocess.run(a[a.index("-c") + 1], shell=True).returncode)
"""
P42_GOOD = "import sys, os\nopen(os.path.join(sys.argv[1], 'out.txt'), 'w').write('done')\n"
P42_NEEDS = "import sys, os\nimport pulsedep\nopen(os.path.join(sys.argv[1], 'out.txt'), 'w').write(pulsedep.VERSION)\n"
# the fake interpreter is a `#!` script: Windows can't run one, so the tests that install with it run on macOS and Linux only
p42_posix = pytest.mark.skipif(os.name == "nt", reason="the fake interpreter is a #! script, which Windows can't run")
P42_FILES = {"s.py": P42_NEEDS, "test_s.py": "import pulsedep\nassert pulsedep.VERSION == '1.2.0'\n", "requirements.txt": "pulsedep==1.2.0\n"}


@pytest.fixture(scope="module")
def j2env(tmp_path_factory):
    """J2 with the folder type FT, builder tools on (the general path), its data folder and the fake interpreter."""
    base = tmp_path_factory.mktemp("j2-p42")
    fake, srt = base / "python3.12", base / "fake_srt.py"
    fake.write_text(P42_FAKE_PYTHON.format(exe=sys.executable, log=str(base / "fake.log")), encoding="utf-8")
    fake.chmod(0o755)
    srt.write_text(P42_FAKE_SANDBOX.replace("__LOG__", repr(str(base / "fake.log"))), encoding="utf-8")
    with fresh_j2(base, J2_TYPES_DIR=base / "types", J2_AGENT_TOOLS="1", J2_DATA_DIR=base / "data", J2_RUN_PYTHON=fake) as mod:
        mod.j2_types.create(FT, "Script", None, form="agent")
        mod._data_type.cache_clear()
        mod.p42_log = lambda kind: [r for r in map(json.loads, (base / "fake.log").read_text().splitlines())
                                    if r["kind"] == kind] if (base / "fake.log").exists() else []
        mod.p42_srt = f"{sys.executable} {srt}"
        mod.p42_pip_fail = base / "fake.log.pipfail"      # while this file exists the fake pip fails, naming its text
        yield mod


@pytest.fixture
def env_run(j2env, tmp_path):
    """made(files, status, attempts, test) -> (run, workflow): one workflow that plans a real run on a folder of the Requester's."""
    real = tmp_path / "inbox"
    real.mkdir()
    (real / "mail.txt").write_text("one")
    counter = itertools.count(1)

    def made(files, status="done", attempts=1, test=None):
        run = j2env.J2Run(run_dir=tmp_path / "runs" / f"j2-20261124-0628{next(counter):02d}-01a2")
        run._apply_output(FT)
        run.goal, run.budget = {"statement": "read the folder", "done_when": ["the script has been run on the folder"]}, 300
        os.makedirs(run._out_dir(), exist_ok=True)
        for name, text in files.items():
            Path(run._out_dir(), name).write_text(text)
        checks = [{"text": "s.py exists", "type": "file-exists", "target": "s.py", "expect": True}] + (
            [{"text": "its test passes", "type": "test-passed", "target": test, "expect": True}] if test else [])
        w = {"id": "W-1", "name": "reader", "purpose": "read", "outputs": [f"{FT}/s.py"], "status": status, "calls_used": attempts,
             "retries_used": 0, "cost": 10, "cycle": 1, "section": "W-1", "covers": [],
             "real_run": {"command": ["python3", "s.py", str(real)], "folder": str(real), "why": "read it", "checks": [1]},
             "atoms": [{"id": "W-1.a1", "goal": "read", "expected_output": [], "verification": checks}]}
        run.workflows = [w]
        j2env.add_workflow_agent("W-1")
        run.sites = ["v1"]
        run.post("user", "go")
        return run, w
    return made, real


def p42_builder(run, *rounds):
    """The run's builder, scripted: each call writes the next round's files (the last one again after that)."""
    prompts = []

    def call(fn, fmt, prompt, mock, **kw):
        prompts.append(prompt)
        for name, text in rounds[min(len(prompts), len(rounds)) - 1].items():
            Path(run._out_dir(), name).write_text(text)
        return {"say": "@Coordination built", "human_output": "I built the reader script and its test for the folder.", "atom_human_output": "The reader."}
    run.call = call
    return prompts


def p42_receipts(run, kind="real_run"):
    path = Path(run.dir, "receipts.jsonl")
    return [r for r in map(json.loads, path.read_text().splitlines()) if r.get("type") == kind] if path.exists() else []


def p42_system(run):
    return [m["text"] for m in run.chat if m["who"] == "system"]


@p42_posix
def test_p42_packages_install_without_a_question_and_a_cached_one_is_reused(j2env, env_run, monkeypatch):
    """AC-6: installed once with no pause and no code; one info line names the packages; the env_install row has FR-28's keys."""
    made, real = env_run
    runenv = j2env.j2_runenv
    venvs, pips = len(j2env.p42_log("venv")), len(j2env.p42_log("pip install"))
    run, w = made({}, status="running", attempts=0, test="test_s.py")
    prompts = p42_builder(run, P42_FILES)
    run._turn_workflow_agent({"wid": "W-1"})
    plan = runenv.plan(run._out_dir())
    assert not run.paused and run._auto_pick() is None, run.paused
    assert len(j2env.p42_log("venv")) == venvs + 1 and len(j2env.p42_log("pip install")) == pips + 1
    assert plan["ready"] and plan["dir"].startswith(os.path.realpath(os.environ["J2_DATA_DIR"])) and str(run.dir) not in plan["dir"]
    said = [x for x in p42_system(run) if "pulsedep==1.2.0" in x]
    assert said == [f"Installed pulsedep==1.2.0 in {plan['dir']} for W-1."], p42_system(run)
    assert not [m for m in run.chat if "RUN " in m["text"] or m.get("pause")], "no question, no code"
    argv = j2env.p42_log("pip install")[-1]["argv"]
    assert argv[argv.index("--index-url") + 1] == "https://pypi.org/simple" and "--isolated" in argv and "--extra-index-url" not in argv
    e = p42_receipts(run, "env_install")[-1]
    assert list(e)[:4] == ["type", "workflow", "requirements_sha256", "packages"] and list(e)[-2:] == ["t", "by"], list(e)
    assert not {"code", "approved", "declined", "answer_msg"} & set(e), list(e)
    assert e["exit"] == 0 and e["requirements_sha256"] == plan["hash"] and e["installed"] == {"pulsedep": "1.2.0"} and e["by"] == "code"
    assert e["python"] == runenv.env_python(plan["dir"]) and e["python_version"] and e["packages"] == ["pulsedep==1.2.0"] and e["workflow"] == "W-1"
    from sutra_app.library.records import _p_receipt
    assert [k for k, _ in _p_receipt("receipts.jsonl", e)] == ["run_file.object"], "the install receipt is open JSON for the catalogue"
    test = next(x for x in run.receipts if x["check"] == "its test passes")
    assert len(prompts) == 1 and w["status"] == "done" and test["pass"] is True
    assert any(m.get("human_output") == "I built the reader script and its test for the folder." for m in run.chat)
    assert [r for r in j2env.p42_log("run") if r["python"] == runenv.env_python(plan["dir"]) and r["argv"] == ["test_s.py"]], \
        "the test rerun used the environment's python (the system one has no pulsedep)"
    # the real run uses the environment's python too
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", j2env.p42_srt)
    assert run._real_run_next({}) and not run.paused
    assert any("uses packages installed in an environment of its own" in x and "pulsedep==1.2.0" in x for x in p42_system(run))
    r = p42_receipts(run)[-1]
    want = {"python": runenv.env_python(plan["dir"]), "requirements_sha256": plan["hash"], "installed": {"pulsedep": "1.2.0"}}
    assert r["exit"] == 0 and {k: r["env"].get(k) for k in want} == want and r["env"]["python_version"]
    assert (real / "out.txt").read_text() == "1.2.0"
    monkeypatch.delenv("J2_SANDBOX")
    # a second run with the same requirements.txt reuses the environment: no install, no receipt
    n = len(j2env.p42_log("pip install"))
    run2, w2 = made({}, status="running", attempts=0, test="test_s.py")
    p42_builder(run2, P42_FILES)
    run2._turn_workflow_agent({"wid": "W-1"})
    assert not run2.paused and w2["status"] == "done" and not p42_receipts(run2, "env_install")
    assert len(j2env.p42_log("pip install")) == n and len(j2env.p42_log("venv")) == venvs + 1
    assert next(x for x in run2.receipts if x["check"] == "its test passes")["pass"] is True


@p42_posix
def test_p42_a_failed_install_goes_back_to_the_builder_with_pips_error(j2env, env_run, monkeypatch):
    """AC-7: pip's error goes to the builder; the same requirements.txt is not installed again in the run."""
    made, real = env_run
    run, w = made({}, status="running", attempts=0, test="test_s.py")
    bad = {**P42_FILES, "requirements.txt": "pulsedep==1.2.0\nnosuch==9.9\n"}
    prompts = p42_builder(run, bad, P42_FILES)
    j2env.p42_pip_fail.write_text("nosuch==9.9")
    try:
        run._turn_workflow_agent({"wid": "W-1"})
    finally:
        j2env.p42_pip_fail.unlink()
    e = [x for x in p42_receipts(run, "env_install") if x["exit"] != 0]
    assert len(e) == 1 and "No matching distribution found for nosuch==9.9" in e[0]["stderr"], e
    assert len(prompts) == 2 and "No matching distribution found for nosuch==9.9" in prompts[1] and "ATTEMPT 2 OF 3" in prompts[1]
    assert not run.paused and w["status"] == "done"
    for name, text in bad.items():      # the same requirements.txt again: not installed again in this run
        Path(run._out_dir(), name).write_text(text)
    n, rows = len(j2env.p42_log("pip install")), len(p42_receipts(run, "env_install"))
    assert run._env_install(w, run._out_dir()) == ""
    assert len(j2env.p42_log("pip install")) == n and len(p42_receipts(run, "env_install")) == rows


def test_p42_a_missing_import_goes_back_to_the_build_and_bad_requirement_lines_are_refused(j2env, env_run, monkeypatch, tmp_path):
    made, real = env_run
    run, w = made({"s.py": "import sys\nimport notinstalledmod\nfrom helper import go\n", "helper.py": "def go():\n    pass\n"})
    assert run._real_run_next({}) is True and not run.paused and not run._ran_real_run("W-1")
    assert w["status"] == "failed" and w["failure"][0] == "real_run_setup" and run.turn == "adaptation"
    assert "s.py imports notinstalledmod, not installed" in w["failure"][1] and "requirements.txt" in w["failure"][1] and "helper" not in w["failure"][1]
    assert "notinstalledmod" in run.handoff["why"] and not p42_receipts(run)
    assert [m["text"] for m in run.chat if m["text"].startswith("Sent back to the builder: s.py imports notinstalledmod")]
    assert not [m for m in run.chat if "dry run" in m["text"].lower()]      # AC-8
    run, w = made({}, status="running", attempts=0)
    prompts = p42_builder(run, *[{"s.py": P42_GOOD, "requirements.txt": text} for text in
                                 ("requests>=2\n", "--extra-index-url https://example.invalid/simple\npulsedep==1.2.0\n", "git+https://example.invalid/x.git\n")])
    n = len(j2env.p42_log("pip install"))
    run._turn_workflow_agent({"wid": "W-1"})
    assert len(prompts) == 3 and w["status"] == "failed" and not run.paused and len(j2env.p42_log("pip install")) == n
    assert "requests>=2" in prompts[1] and "exact version" in prompts[1] and "--extra-index-url" in prompts[2]
    monkeypatch.setenv("J2_RUN_PYTHON", str(tmp_path / "no-such-python"))      # no interpreter: nothing is asked, nothing is run
    run, w = made({"s.py": P42_NEEDS, "requirements.txt": "pulsedep==7.0.0\n"})
    assert run._env_install(w, run._out_dir()) == "" and run._real_run_next({}) is True and not run.paused
    assert "which is not a Python that runs" in w["failure"][1] and "J2_RUN_PYTHON" in w["failure"][1]
    assert j2env.real_run(run._out_dir(), w["real_run"], 10)["ran"] is False, "never with another python"


# ---- P47 (D462): the real run, the test rerun and the install step launch what llm.sandbox_cmd() says ----------------------
@p42_posix
def test_p47_launch_sites_use_llm_sandbox_cmd(j2env, env_run, monkeypatch, tmp_path):
    made, real = env_run
    fake = tmp_path / "p47_srt.py"
    fake.write_text(P41_SRT)
    seen = Path(str(fake) + ".seen")
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)
    monkeypatch.setattr(j2env.llm, "sandbox_cmd", lambda: shlex.join([sys.executable, str(fake)]))
    run, w = made({"s.py": "print('ok')\n", "t.py": "pass\n"})
    res = j2env.real_run(run._out_dir(), {"command": [sys.executable, "s.py"], "folder": str(real)}, 30)
    assert res["exit"] == 0 and seen.exists(), res
    seen.unlink()
    assert j2env.sandbox_rerun(run._out_dir(), [sys.executable, "{target}"], "t.py", 30)["pass"] is True and seen.exists()
    got = []
    monkeypatch.setattr(j2env.j2_runenv, "install", lambda p, t, cmd, env=None: got.append(cmd) or {"ok": True, "evidence": "made up"})
    Path(run._out_dir(), "requirements.txt").write_text("pulsedep==4.7.0\n")      # a version no other test installs
    run._env_install(w, run._out_dir())
    assert got == [shlex.join([sys.executable, str(fake)])]
    assert 'agent_setting("J2_SANDBOX_CMD")' not in Path(j2env.__file__).read_text(encoding="utf-8")


# ---- P48 (D463, D466): a real run works in its plan's folder ------------------------------------------------------------------
P48_W = "open('out.txt', 'w').write('1')\n"


@pytest.fixture
def p48(j2ft, tmp_path, monkeypatch):
    """(out, P): a build folder holding w.py (a relative write) and the plan's folder; the sandbox switch off."""
    out, plan = tmp_path / "out", tmp_path / "plan"
    out.mkdir()
    plan.mkdir()
    (out / "w.py").write_text(P48_W)
    monkeypatch.setenv("J2_SANDBOX", "0")
    return out, plan


def test_p48_a_relative_write_lands_in_the_plan_folder(j2ft, p48):
    out, plan = p48
    res = j2ft.real_run(str(out), {"command": [sys.executable, "w.py"], "folder": str(plan)}, 30)
    assert res["exit"] == 0, res
    assert (plan / "out.txt").exists() and not (out / "out.txt").exists()


def test_p48_under_the_fake_srt_too(j2ft, p48, tmp_path, monkeypatch):
    out, plan = p48
    fake = tmp_path / "srt.py"
    fake.write_text(P32_SRT)
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", shlex.join([sys.executable, str(fake)]))
    res = j2ft.real_run(str(out), {"command": [sys.executable, "w.py"], "folder": str(plan)}, 30)
    assert res["exit"] == 0 and "in the sandbox" in res["evidence"], res
    assert (plan / "out.txt").exists() and not (out / "out.txt").exists()
    conf = json.loads((tmp_path / "srt.py.json").read_text())
    tmp = [x for x in conf["filesystem"]["allowWrite"] if ".realrun-tmp-" in x]      # P192 (D676): its own temp folder, removed after
    assert len(tmp) == 1 and tmp[0] in conf["filesystem"]["allowRead"] and not os.path.exists(tmp[0])
    for k in ("allowRead", "allowWrite"):
        conf["filesystem"][k].remove(tmp[0])
    assert conf == {
        "network": {"allowedDomains": [], "deniedDomains": []},
        "filesystem": {"denyRead": ["~"], "allowRead": [os.path.realpath(out), os.path.realpath(plan)],
                       "allowWrite": [os.path.realpath(plan)], "denyWrite": list(j2ft.SANDBOX_DENY_WRITE)}}


def test_p48_the_receipt_keeps_the_planned_command(j2ft, p48):
    out, plan = p48
    rr = {"command": [sys.executable, "w.py"], "folder": str(plan)}
    kept = json.loads(json.dumps(rr))
    res = j2ft.real_run(str(out), rr, 30)
    assert list(res["sha256"]) == ["w.py"]
    assert res["evidence"].startswith(shlex.join([sys.executable, "w.py"]) + " exited 0"), res["evidence"]
    assert rr == kept


def test_p48_a_name_with_identical_contents_in_both_folders_runs(j2ft, p48):
    """D466: the same file in both folders is no conflict; a name only in the plan folder is its own."""
    out, plan = p48
    for d in (out, plan):
        (d / "data.txt").write_text("same")
    (plan / "mine.txt").write_text("own")
    (out / "w.py").write_text("import sys\nprint(*(open(x).read() for x in sys.argv[1:]))\n")
    res = j2ft.real_run(str(out), {"command": [sys.executable, "w.py", "data.txt", "mine.txt"], "folder": str(plan)}, 30)
    assert res["exit"] == 0 and res["output"].strip() == "same own", res
    assert set(res["sha256"]) == {"w.py", "data.txt"}


@pytest.mark.parametrize("args, name", (
    (["w.py", "data.txt"], "data.txt"),
    (["w.py", "./data.txt"], "./data.txt"),
    (["-B", "agent.py"], "agent.py"),      # a stale copy of the script in the plan folder
    (["w.py", "orders.csv", "digest.md"], "orders.csv"),      # the builder's sample beside the Requester's data
), ids=("data", "dot-slash", "stale agent.py", "sample orders.csv"))
def test_p48_a_name_with_different_contents_in_both_folders_is_not_run(j2ft, p31, monkeypatch, args, name):
    """D466 (review R1-3): code does not guess which file is meant: nothing runs, and the receipt row says why."""
    go, real = p31
    monkeypatch.setenv("J2_SANDBOX", "0")
    run = go(P31_OK)
    out, real = Path(run._out_dir()), Path(real)
    (out / "w.py").write_text(P48_W)
    (out / name).write_text("built")
    (real / name).write_text("the Requester's")
    w = run.workflows[0]
    command = ["python3", *args]
    w["real_run"] = {"command": command, "folder": str(real), "reads": [], "why": "x", "checks": []}
    started = []
    monkeypatch.setattr(j2ft.subprocess, "run", lambda argv, **k: started.append(argv))
    run._real_run_once(w)
    assert started == []
    row = p31_receipts(run)[-1]
    assert row["ran"] is False and row["exit"] is None and row["command"] == command, row
    assert row["evidence"] == (f"not run: {name} exists in both the build folder and the plan folder with different contents; "
                               "the plan must name which one"), row
    assert name in row["sha256"] and run.real_runs_done[w["id"]] is False
    assert (out / name).read_text() == "built" and (real / name).read_text() == "the Requester's"


@pytest.mark.skipif(os.name != "posix" or os.geteuid() == 0, reason="chmod 000 keeps out a non-root posix user only")
def test_p48_a_same_named_file_it_cannot_read_is_not_run(j2ft, p48):
    """D466: whether the two are the same cannot be known, so nothing runs; never an error."""
    out, plan = p48
    (plan / "w.py").write_text(P48_W)
    (plan / "w.py").chmod(0)
    res = j2ft.real_run(str(out), {"command": [sys.executable, "w.py"], "folder": str(plan)}, 30)
    assert res["ran"] is False and res["exit"] is None, res
    assert res["evidence"] == f"not run: Permission denied for {os.path.join(os.path.realpath(plan), 'w.py')}", res
    assert not (plan / "out.txt").exists()


def test_p48_an_option_before_the_script_still_runs_it(j2ft, p48):
    """D466 (run j2-20261127-164638-ecbf): `python3 -B agent.py` really runs, in the plan's folder."""
    out, plan = p48
    res = j2ft.real_run(str(out), {"command": [sys.executable, "-B", "w.py"], "folder": str(plan)}, 30)
    assert res["exit"] == 0, res
    assert (plan / "out.txt").exists() and not (out / "out.txt").exists()


@pytest.mark.parametrize("kind", ("created", "changed"))
@pytest.mark.parametrize("name", ("digest.md", "./digest.md"))
def test_p48_an_expected_output_is_the_plan_folders_even_when_the_build_left_one(j2ft, p48, kind, name):
    """D466: an argument the plan's expect creates or changes stays relative; the build's own digest.md is not touched."""
    out, plan = p48
    (out / "digest.md").write_text("from the builder's test")
    (out / "conf.json").write_text("conf")
    if kind == "changed":
        (plan / "digest.md").write_text("old")
    (out / "w.py").write_text("import sys\nopen(sys.argv[2], 'w').write(open(sys.argv[3]).read())\n")
    rr = {"command": [sys.executable, "-B", "w.py", "--out", name, "conf.json"], "folder": str(plan),
          "expect": {"created": [], "changed": [], "deleted": [], kind: ["digest.md"]}}
    res = j2ft.real_run(str(out), rr, 30)
    assert res["exit"] == 0, res
    assert (plan / "digest.md").read_text() == "conf"
    assert (out / "digest.md").read_text() == "from the builder's test"
    assert set(res["sha256"]) == {"w.py", name, "conf.json"}, "sha256 is as before"


def test_p48_a_file_the_plan_deletes_is_the_plan_folders(j2ft, p48):
    """D466 (review R1-1): expect.deleted is an output too, and no conflict: expect says which one is meant."""
    out, plan = p48
    (out / "old.txt").write_text("built")
    (plan / "old.txt").write_text("the Requester's")
    (out / "w.py").write_text("import os, sys\nos.remove(sys.argv[1])\n")
    rr = {"command": [sys.executable, "w.py", "old.txt"], "folder": str(plan),
          "expect": {"created": [], "changed": [], "deleted": ["old.txt"]}}
    res = j2ft.real_run(str(out), rr, 30)
    assert res["exit"] == 0, res
    assert not (plan / "old.txt").exists() and (out / "old.txt").read_text() == "built"


@pytest.mark.parametrize("entry", ("sub//digest.md", "sub/./digest.md"))
def test_p48_an_expect_entry_is_normalised_too(j2ft, p48, entry):
    """D466 (review R1-7): both spellings are entries real_run_expect_problems accepts; each names sub/digest.md."""
    out, plan = p48
    expect = {"created": [entry], "changed": [], "deleted": []}
    assert j2ft.real_run_expect_problems({"expect": expect}) == []
    for d in (out, plan):
        (d / "sub").mkdir()
    (out / "sub" / "digest.md").write_text("from the builder's test")
    (out / "w.py").write_text("import sys\nopen(sys.argv[1], 'w').write('real')\n")
    res = j2ft.real_run(str(out), {"command": [sys.executable, "w.py", "sub/digest.md"], "folder": str(plan), "expect": expect}, 30)
    assert res["exit"] == 0, res
    assert (plan / "sub" / "digest.md").read_text() == "real"
    assert (out / "sub" / "digest.md").read_text() == "from the builder's test"


# D466: {name} is a built file's name, resolved; everything else passes as written ({PLAN} is the plan's folder)
P48_COMMANDS = {
    "script": ["python3", "{agent.py}"],
    "one option": ["python3", "-B", "{agent.py}"],
    "options and an output name": ["python3", "-u", "-B", "{agent.py}", "--out", "digest.md"],
    "node": ["node", "{script.js}"],
    "two built files": ["python3", "-B", "{agent.py}", "--config", "{conf/settings.json}"],
    "a directory": ["python3", "-B", "{agent.py}", "conf"],
    "an absolute path": ["python3", "-B", "{agent.py}", "{PLAN}/agent.py"],
}


@pytest.mark.parametrize("planned", P48_COMMANDS.values(), ids=P48_COMMANDS.keys())
def test_p48_built_files_are_resolved_wherever_they_stand(j2ft, p31, monkeypatch, planned):
    """D466: every built file in the command is made absolute, whatever the form's runner; the receipt keeps the plan's."""
    go, real = p31
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setattr(j2ft, "form_python_env", lambda program="python3": None)      # D642 swaps an old python3 (CI's); not this test's subject
    run = go(P31_OK)
    out = Path(os.path.realpath(run._out_dir()))
    (out / "conf").mkdir()
    for name in ("agent.py", "script.js", "conf/settings.json"):
        (out / name).write_text("")
    built = lambda x: x.startswith("{") and x.endswith("}")
    planned = [x.replace("{PLAN}", str(real)) for x in planned]
    command = [x.strip("{}") for x in planned]
    w = run.workflows[0]
    w["real_run"] = {"command": command, "folder": str(real), "reads": [], "why": "x", "checks": []}
    seen, done = [], subprocess.CompletedProcess([], 0, "ok", "")
    monkeypatch.setattr(j2ft.subprocess, "run", lambda argv, **k: seen.append((argv, k["cwd"])) or done)
    for runner in (["python3", "{target}"], ["python3", "-B", "{target}"], []):
        monkeypatch.setitem(run.out, "test_runner", runner)
        run._real_run_once(w)
        assert seen.pop() == ([str(out / x[1:-1]) if built(x) else x for x in planned], os.path.realpath(real)), runner
        row = p31_receipts(run)[-1]
        assert row["command"] == command and row["evidence"].startswith(shlex.join(command) + " exited 0"), row
        assert set(row["sha256"]) == {x[1:-1] for x in planned if built(x)}


def test_p48_a_dash_c_command_runs_in_the_folder_unchanged(j2ft, p48):
    out, plan = p48
    res = j2ft.real_run(str(out), {"command": [sys.executable, "-c", "import os; open('o','w').write(os.getcwd())"],
                                   "folder": str(plan)}, 30)
    assert res["exit"] == 0, res
    assert (plan / "o").read_text() == os.path.realpath(plan)


@p42_posix
def test_p48_a_built_environment_runs_the_absolute_target(j2env, env_run, monkeypatch, tmp_path):
    made, _real = env_run
    monkeypatch.setenv("J2_SANDBOX", "0")
    run, w = made({"s.py": "import os, sys; print(sys.argv[0]); print(os.getcwd())\n", "requirements.txt": "pulsedep==1.2.0\n"})
    assert run._env_install(w, run._out_dir()) == ""
    folder = tmp_path / "p48-folder"
    folder.mkdir()
    rr = {"command": ["python3", "s.py"], "folder": str(folder)}
    res = j2env.real_run(run._out_dir(), rr, 30)
    assert res["exit"] == 0 and "env" in res, res
    assert os.path.join(os.path.realpath(run._out_dir()), "s.py") in res["output"] and os.path.realpath(folder) in res["output"]
    assert rr["command"][0] == "python3"


def test_p48_a_missing_folder_is_not_run(j2ft, p48):
    out, plan = p48
    plan.rmdir()
    res = j2ft.real_run(str(out), {"command": [sys.executable, "w.py"], "folder": str(plan)}, 30)
    assert res["ran"] is False and res["exit"] is None and res["evidence"].startswith("not run:"), res


@pytest.mark.skipif(os.name != "posix" or os.geteuid() == 0, reason="chmod 000 keeps out a non-root posix user only")
def test_p48_a_folder_it_cannot_enter_is_not_run(j2ft, p48):
    out, plan = p48
    plan.chmod(0)
    try:
        res = j2ft.real_run(str(out), {"command": [sys.executable, "w.py"], "folder": str(plan)}, 30)
    finally:
        plan.chmod(0o755)
    assert res["ran"] is False and res["exit"] is None, res
    assert res["evidence"] == f"not run: Permission denied for {os.path.realpath(plan)}", res
    assert not (plan / "out.txt").exists() and not (out / "out.txt").exists()


def test_p48_the_planner_is_told_the_working_directory(j2ft):
    text = (Path(j2ft.__file__).parent / "artifacts" / "real_run.md").read_text(encoding="utf-8")
    assert text.count('The command runs with "folder" as its working directory.') == 1
    assert text.count("Name the Requester's own input files by absolute path.") == 1      # D466 (review R2-2)


@p42_posix
def test_p42_the_sandbox_opens_the_network_for_the_install_step_only(j2env, env_run, monkeypatch):
    made, real = env_run
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", j2env.p42_srt)
    run, w = made({}, status="running", attempts=0, test="test_s.py")
    p42_builder(run, {**P42_FILES, "requirements.txt": "pulsedep==1.2.0\nsandboxed==2.0\n"})
    before = len(j2env.p42_log("sandbox"))
    run._turn_workflow_agent({"wid": "W-1"})
    run._real_run_next({})
    rows = j2env.p42_log("sandbox")[before:]
    installs = [r for r in rows if " -m pip install " in r["command"]]
    others = [r for r in rows if r not in installs]
    env_dir = j2env.j2_runenv.plan(run._out_dir())["dir"]
    assert len(installs) == 1 and installs[0]["settings"]["network"]["allowedDomains"] == ["pypi.org", "files.pythonhosted.org"]
    assert installs[0]["settings"]["filesystem"]["allowWrite"] == [env_dir]
    assert len(others) == 2 and all(r["settings"]["network"]["allowedDomains"] == [] for r in others), "the test rerun, the real run"
    assert all(env_dir in r["settings"]["filesystem"]["allowRead"] for r in others)
    assert p42_receipts(run)[-1]["exit"] == 0


def test_p42_a_real_run_receipt_keeps_the_end_of_stdout_and_of_stderr(j2env, env_run):
    made, real = env_run
    run, w = made({"s.py": "import sys\nprint('started')\nsys.stderr.write('x' * 3000 + 'LAST-LINE')\n"})
    assert run._real_run_next({}) and not run.paused
    r = p42_receipts(run)[-1]
    assert r["exit"] == 0 and r["stdout"] == "started\n" and len(r["stderr"]) == 2000 and r["stderr"].endswith("LAST-LINE")
    assert "env" not in r, "a build without a requirements.txt has no environment"
    from sutra_app.library.records import _p_receipt
    assert [k for k, _ in _p_receipt("receipts.jsonl", r)] == ["run_file.object"], "a real-run receipt stays open JSON for the catalogue"


def test_p42_runenv_is_j2s_module_below_its_docstring():
    """engine/runenv.py is Sutra's copy of J2's j2_runenv.py: the code is the same but for three marked places (D469, D474's block
    and D474's line in plan()'s docstring), and the module docstring differs. Skipped where the J2 prototype is not checked out
    beside this project."""
    theirs = Path(__file__).resolve().parents[3] / "prototypes" / "j2" / "j2_runenv.py"
    if not theirs.is_file():
        pytest.skip("prototypes/j2 is not here")
    code = lambda p: p.read_text(encoding="utf-8").split('"""\nimport ast', 1)[1]
    ours = code(Path(__file__).resolve().parents[2] / "sutra_app" / "engine" / "runenv.py")
    assert ours.count(P42_D469) == 1, "D469's one marked argument is in install(), once"
    assert ours.count(P42_D474) == 1, "D474's one marked block is in plan(), once"
    assert ours.count(P42_D474_DOC) == 1, "D474's one line in plan()'s docstring, once"
    undone = ours.replace(P42_D469, "").replace(P42_D474, "").replace(P42_D474_DOC, "")
    for mine, js in P42_D767:      # D767: on Windows the engine's own python, and an environment the sandbox can read
        assert undone.count(mine) == 1, f"D767's place, once: {mine[:60]!r}"
        undone = undone.replace(mine, js)
    for mine, js in P42_D571:      # D571: the launch is llm's (a sidecar on Windows), a sandbox that cannot start is said so
        assert undone.count(mine) == 1, f"D571's place, once: {mine[:60]!r}"
        undone = undone.replace(mine, js)
    for mine, js in P42_D591:      # D591: the engine has one test for what a python is
        assert undone.count(mine) == 1, f"D591's place, once: {mine[:60]!r}"
        undone = undone.replace(mine, js)
    for mine, js in P42_D636:      # D636: the sandbox may read the links on the way to the environment's python
        assert undone.count(mine) == 1, f"D636's place, once: {mine[:60]!r}"
        undone = undone.replace(mine, js)
    for mine, js in P42_D780:      # D780: the imports the folder's code needs wherever they stand are looked up too
        assert undone.count(mine) == 1, f"D780's place, once: {mine[:60]!r}"
        undone = undone.replace(mine, js)
    assert code(theirs) == undone, "but for D469's argument, D474's block and docstring line, D571's places, D591's python test, D636's links, D767's Windows interpreter and D780's imports anywhere, the code is J2's"


# D767's differences: each (what ours has, what it was before: J2's, or D620's line, which P42_D591 then undoes)
P42_D767 = [(
    'def own_first():\n'
    '    """D767: on Windows the engine\'s own interpreter (in the app, the one inside it) is used before any other on the PATH. The sandbox there is another Windows\n'
    "    user, and srt-win must change the access rights of the interpreter's folder to let it in, which only the folder's owner can: the Microsoft Store's Python\n"
    '    (C:\\\\Program Files\\\\WindowsApps) and every Python installed for all users belong to the system, and each launch was refused ("1 of 6 path(s) could not be\n'
    '    granted"). The engine\'s own already runs the wrapper of every launch, so it asks for no folder that is not granted anyway."""\n'
    '    return sys.platform.startswith("win") and bool(sys.executable) and "%d.%d" % sys.version_info[:2] in VERSIONS\n'
    '\n'
    '\n'
    'def base_python(d):\n'
    '    """D767: the python an environment is made with. On Windows the real file in the interpreter\'s base folder: uv\'s base is a junction, pip resolves the\n'
    '    environment\'s home through it, and the sandbox account may read the folder but not the junction. Elsewhere, and when there is no such file, as described."""\n'
    '    real = os.path.join(os.path.realpath(d["base"]), "python.exe") if sys.platform.startswith("win") else ""\n'
    '    return real if real and os.path.isfile(real) else d["python"]\n'
    '\n'
    '\n'
    'def made_here(rec):\n'
    '    """D767: whether a recorded environment was made from the interpreter in use now. Asked on Windows only: one made earlier from a Python of the system can\n'
    '    never start in the sandbox, so it is made again. True elsewhere, and when there is no interpreter to compare with."""\n'
    '    if not sys.platform.startswith("win"):\n'
    '        return True\n'
    '    d, _ = interpreter()\n'
    '    return not d or os.path.normcase(os.path.realpath(str(rec.get("base") or ""))) == os.path.normcase(os.path.realpath(d["base"]))\n'
    '\n'
    '\n', ''), (
    '*(() if own_first() else ("python" + v for v in VERSIONS)), sys.executable or "", *also]      # D767\n', '*("python" + v for v in VERSIONS), sys.executable or "", *also]\n'), (
    '    if own_first() and (d := describe(sys.executable)):      # D767\n        return d, ""\n', ''), (
    ' and made_here(rec):      # D767\n', ':\n'), (
    '        if sandbox:      # D767: stopped, it handed nothing back, and the folder could not be removed\n            from . import llm\n'
    '            llm.take_back([env_dir], os.path.dirname(env_dir))\n', ''), (
    '[base_python(base), "-m", "venv", env_dir]', '[base["python"], "-m", "venv", env_dir]'), (
    '# D767: pip started so that it writes where each of its threads stands when it has not ended after STALL_SECONDS. One install stood still in the Windows sandbox for its\n'
    '# whole time limit with no connection and no output, so nothing said why; now the receipt does.\n'
    'STALL_SECONDS = 240\n'
    'PIP = ("import faulthandler, runpy, sys; faulthandler.dump_traceback_later(int(sys.argv.pop(1)), file=sys.stderr); "\n'
    '       "runpy.run_module(\'pip\', run_name=\'__main__\', alter_sys=True)")\n'
    '\n'
    '\n'
    'def stood_at(text):\n'
    '    """D767: the line pip\'s main thread stood at, out of the dump PIP asks for (the main thread is its last); "" when there is none."""\n'
    '    _, found, last = tail(text).rpartition("(most recent call first):")\n'
    '    return next((x.strip() for x in last.splitlines() if x.strip()), "") if found else ""\n'
    '\n'
    '\n', ''), (
    '            run = [py, "-c", PIP, str(STALL_SECONDS), *cmd[3:]] if sys.platform.startswith("win") else cmd      # D767\n', ''), (
    'llm.sandbox_launch(sandbox, conf, run, {', 'llm.sandbox_launch(sandbox, conf, cmd, {'), (
    '        at = stood_at(e.stderr)      # D767\n', ''), (
    ' + (f"; it stood at {at}" if at else ""))', ')')]

# D636's differences from J2's j2_runenv.py: each (what ours has, what J2 has)
P42_D636 = [(
    'def link_chain(path, limit=40):\n'
    '    """D636: every symlink met on the way from path to the file it names, each by its own path. A sandbox that may read\n'
    "    only the real interpreter can't follow them: a venv's bin/python names uv's cpython-3.11-... link, not the\n"
    '    cpython-3.11.17-... folder it points to, and the run is refused with "Operation not permitted" (exit 126)."""\n'
    '    path, out = os.path.abspath(path), []\n'
    '    for _ in range(limit):\n'
    '        head, rest = os.sep, path.strip(os.sep).split(os.sep)\n'
    '        for i, part in enumerate(rest):\n'
    '            here = os.path.join(head, part)\n'
    '            if os.path.islink(here):\n'
    '                out.append(here)\n'
    '                path = os.path.normpath(os.path.join(head, os.readlink(here), *rest[i + 1:]))\n'
    '                break\n'
    '            head = here\n'
    '        else:\n'
    '            break\n'
    '    return list(dict.fromkeys(out))\n'
    '\n'
    '\n', ''), (
    '                "installed": rec.get("installed") or {},\n'
    '                "reads": [env_dir] + [x for x in [rec.get("base")] if x] + link_chain(env_python(env_dir))}      # D636\n',
    '                "installed": rec.get("installed") or {}, "reads": [env_dir] + [x for x in [rec.get("base")] if x]}\n'), (
    '                                       "allowRead": [env_dir, os.path.dirname(p["requirements"]), base["base"]]\n'
    '                                                    + link_chain(py)}}      # D636: the links on the way to the interpreter\n',
    '                                       "allowRead": [env_dir, os.path.dirname(p["requirements"]), base["base"]]}}\n')]


# D571's differences from J2's j2_runenv.py: each (what ours has, what J2 has)
P42_D571 = [
    ("    conf, sidecars, launch_env = None, [], None      # D571\n", "    conf = None\n"),
    ('            from . import llm      # D571: the launch is llm\'s: a sidecar and a quoted command line on Windows, the same string as ever elsewhere\n'
     '            launch = llm.sandbox_launch(sandbox, conf, cmd, {"TMPDIR": tmp, "TEMP": tmp, "TMP": tmp} if sys.platform.startswith("win") else None,\n'
     '                                        cwd=env_dir, scratch=os.path.dirname(env_dir))      # D571\n'
     '            sidecars += launch.cleanup      # D571\n'
     '            if launch.refused:      # D571\n'
     '                return failed("the install", why=f"could not start: {launch.refused}")      # D571\n'
     '            argv, out["sandbox"], launch_env = launch.argv, settings, launch.env      # D571\n',
     '            argv, out["sandbox"] = shlex.split(sandbox) + ["-s", conf, "-c", shlex.join(cmd)], settings\n'),
    ('env={**(os.environ if env is None else env), **(launch_env or {}), "TMPDIR": tmp, "TEMP": tmp, "TMP": tmp})      # D571\n',
     'env={**(os.environ if env is None else env), "TMPDIR": tmp, "TEMP": tmp, "TMP": tmp})\n'),
    ('        if got.returncode != 0:\n'
     '            res = failed("installing the packages", got)\n'
     '            if sandbox:      # D571: the sandbox could not start: never pip\'s failure\n'
     '                from . import winsandbox\n'
     '                if why := winsandbox.launch_failure(got.returncode, got.stderr or ""):\n'
     '                    res = {**res, "could_not_start": True, "evidence": f"the sandbox could not start: {why}"}\n'
     '            return res\n',
     '        if got.returncode != 0:\n            return failed("installing the packages", got)\n'),
    ('        for x in sidecars:      # D571\n            if os.path.exists(x):\n                os.unlink(x)\n', ""),
]
# D591's and D620's difference from J2's j2_runenv.py: the one test of what a python is, and the files of the interpreters the engine resolved (what ours has, what J2 has)
P42_D591 = [(
    "# A program's file name is the one thing a plan check can read about a program it has not seen: telling whether a program is a python means running it, and nothing is run\n"
    '# before the Requester has approved it. So the engine has ONE test, here (D591; the plan check P106, the dry-run guard P80 and the swap below use it): the file name CPython\n'
    '# gives its interpreter (python, then a version of dotted numbers and the letters of its build (python3.13t), pythonw, and .exe), OR (D620) the very file of an interpreter the\n'
    '# engine itself resolved, whatever it is called: a name is no longer the only way in, and a file that is called python and is no such interpreter is judged by the plan check\n'
    '# (`j2.program_problem`) by what it is.\n'
    'PYTHON_NAME = re.compile(r"python(?:[0-9]+(?:\\.[0-9]+)*[a-z]*)?w?(?:\\.exe)?")\n'
    '\n'
    '\n'
    'def is_python(program):\n'
    '    """True when a runner\'s program is a python (python, python3, python3.12, python3.11.4, python3.13t, a path to one, or the file of an interpreter the engine resolved under any\n'
    '    name): only then is it swapped for the environment\'s python, and only then does the dry-run guard cover it. The one test of the engine (see PYTHON_NAME)."""\n'
    '    return bool(PYTHON_NAME.fullmatch(os.path.basename(str(program or "")).lower())) or is_interpreter(program)\n'
    '\n'
    '\n'
    'def program_file(program):\n'
    '    """D620: the real path (links followed) of a program given as an absolute path or as a bare name found on PATH, or None when it is neither or is not a file. A relative path with a\n'
    '    folder in it is never looked up: it would mean one folder now and another when it runs."""\n'
    '    word = str(program or "").strip()\n'
    '    found = word if os.path.isabs(word) else shutil.which(word) if word and os.path.basename(word) == word else None\n'
    '    return os.path.realpath(found) if found and os.path.isfile(found) else None\n'
    '\n'
    '\n'
    'def interpreters(also=()):\n'
    '    """D620: the files (real paths) of the interpreters the engine itself resolved: the one J2_RUN_PYTHON declares, each of VERSIONS found on PATH (what `interpreter()` looks for), the\n'
    '    interpreter this engine runs on, and the programs in `also` (a form\'s own runner). Found by looking, nothing is run."""\n'
    '    words = [os.path.expanduser(os.getenv("J2_RUN_PYTHON") or ""), *("python" + v for v in VERSIONS), sys.executable or "", *also]\n'
    '    return {real for word in words if (real := program_file(word))}\n'
    '\n'
    '\n'
    'def is_interpreter(program, also=()):\n'
    '    """D620: `program` is the very file of an interpreter the engine resolved (see `interpreters`), under whatever name it is given."""\n'
    '    real = program_file(program)\n'
    '    return bool(real) and real in interpreters(also)\n'
    '\n'
    '\n'
    'def same_program(one, other):\n'
    '    """D620: both words name the same file (links followed): `py` that leads to the form\'s `python3` is the form\'s runner."""\n'
    '    real = program_file(one)\n'
    '    return bool(real) and real == program_file(other)\n'
    '\n'
    '\n'
    'def is_script(path):\n'
    '    """D620: the file starts with `#!`: a program for another program (a wrapper, a shim), not an interpreter itself, whatever its name."""\n'
    '    try:\n'
    '        with open(path, "rb") as f:\n'
    '            return f.read(2) == b"#!"\n'
    '    except OSError:\n'
    '        return False\n',
    "def is_python(program):\n"
    '    """True when a runner\'s program is a python (python, python3, python3.12, a path to one): only then is it swapped\n'
    '    for the environment\'s python."""\n'
    '    return bool(re.fullmatch(r"python[0-9.]*(\\.exe)?", os.path.basename(str(program or "")).lower()))\n',
)]
# the three differences from J2's j2_runenv.py
P42_D469 = " cwd=env_dir,      # D469: pip starts in the one folder it may read"
P42_D474 = ("    if not good and not bad:      # D474: a requirements.txt that names no package gets no environment and no install\n"
            "        return None\n")
P42_D474_DOC = "\n    D474: also None when the file names no package and has no bad line."


def test_d469_the_install_step_starts_pip_in_the_environments_folder(j2env, tmp_path, monkeypatch):
    """D469: with a sandbox command, pip is started in the environment's own folder, the one folder the install sandbox lets it read
    and write: the engine's current folder (the run folder) is not readable there, and pip stopped at os.getcwd()."""
    runenv, calls = j2env.j2_runenv, []
    env_dir, req = tmp_path / "envs" / "made-up", tmp_path / "build" / "requirements.txt"
    req.parent.mkdir()
    req.write_text("pulsedep==1.2.0\n", encoding="utf-8")

    def run(argv, **kw):
        calls.append((list(argv), kw.get("cwd")))
        if argv[1:3] == ["-m", "venv"]:
            py = Path(runenv.env_python(str(env_dir)))
            py.parent.mkdir(parents=True)
            py.write_text("", encoding="utf-8")
        return runenv.subprocess.CompletedProcess(argv, 0, stdout="[]", stderr="")
    monkeypatch.setattr(runenv.subprocess, "run", run)
    plan = {"dir": str(env_dir), "base": {"python": "python3", "base": str(tmp_path / "base"), "python_version": "3.12.0"}, "requirements": str(req),
            "hash": "made-up", "packages": ["pulsedep==1.2.0"], "python": runenv.env_python(str(env_dir))}
    runenv.install(plan, 5, sandbox="made-up-sandbox")
    step = [c for c in calls if c[0][0] == "made-up-sandbox"]
    assert len(step) == 1 and step[0][1] == str(env_dir), "the sandboxed install step starts in the environment's folder"


# ---- P43 (D448, D452): an answer confirms a real-run item like any other; a picked option counts with its full text, the Requester's only
P43_RR, P43_DOC = "The tool tidies the made-up folder for real", "A README explains how to run it"
P43_ANSWER = "It runs on ~/Documents/Made Up/Tool"


def p43_answer(make_run, confirmed, planned=False, still=()):
    """Identity hears an answer to a fact question while the charter marks item 1 real-run (P30's item_checks)."""
    run = make_run()
    run.goal = {"statement": "x", "done_when": [P43_RR, P43_DOC],
                "item_checks": {P43_RR: {"type": "real-run"}, P43_DOC: {"type": "file-exists", "target": "README.md", "expect": True}},
                "to_be_confirmed": [{"criterion": P43_RR, "fact": "which folder it runs on"}]}
    run.workflows = [{"id": "W-1", "real_run": {"checks": [1]}}] if planned else []
    run.post("user", P43_ANSWER)
    run.call = lambda role, fmt, prompt, *a, **k: {"say": "ok", "to_requester": "Thanks.", "clause": "done_when", "confirmed": confirmed,
                                                   "still_to_be_confirmed": list(still), "next": "Adaptation"}
    run._identity_hears_requester({"asked": [{"question": "Which folder?"}], "answer": P43_ANSWER})
    return run


def test_p46_an_answer_confirms_a_real_run_item(make_run):
    """AC-20 (FR-24): the charter marks item 1 real-run; the Requester's answer confirms it, as any other item."""
    run = p43_answer(make_run, [{"item": 1, "fact": P43_ANSWER}])
    texts = [m["text"] for m in run.chat]
    assert P43_RR in {t["criterion"] for t in run.goal.get("confirmed_facts") or []}
    assert f"Confirmed by the Requester: {P43_RR} = {P43_ANSWER}" in texts
    assert not any(t.startswith("Noted.") or "checked when the real run actually happens" in t for t in texts), texts
    assert P43_ANSWER in run.handoff["why"], "the answer still reaches Adaptation"


def test_p46_a_planned_real_runs_item_keeps_j2s_own_note_without_p43s_sentence(make_run):
    """J2's own rule stays: whether a planned real run happened is answered by code from its receipts, never by an answer."""
    run = p43_answer(make_run, [{"item": 1, "fact": P43_ANSWER}], planned=True)
    note = [m["text"] for m in run.chat if m["text"].startswith("Not taken from the answer: whether a real run happened")]
    assert len(note) == 1 and "checked when the real run actually happens" not in note[0], note
    assert P43_RR not in {t["criterion"] for t in run.goal.get("confirmed_facts") or []}


def test_p43_an_answer_still_confirms_an_item_that_is_not_real_run(make_run):
    run = p43_answer(make_run, [{"item": 2, "fact": "README.md at the top"}])
    texts = [m["text"] for m in run.chat]
    assert P43_DOC in {t["criterion"] for t in run.goal.get("confirmed_facts") or []}
    assert f"Confirmed by the Requester: {P43_DOC} = README.md at the top" in texts
    assert not any(t.startswith("Noted.") for t in texts)


@pytest.fixture
def p43_pick(make_run, tmp_path, monkeypatch):
    """A run whose brief names no folder pauses on one question whose first option names a made-up folder."""
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    (tmp_path / "Documents" / "Made Up" / "Tool").mkdir(parents=True)
    run = make_run()
    run.request = "Build a tool that tidies a folder"
    run.goal = {"statement": "x", "done_when": [P43_DOC]}
    run._ask_user("Which folder?", [{"question": "Which folder should it run on?", "options": ["~/Documents/Made Up/Tool", "Another folder"],
                                     "kind": "decision"}], "fact", handoff={"kind": "requester_answered"}, done=False)
    monkeypatch.setattr(run, "_handoff", lambda *a, **k: setattr(run, "turn", None))
    monkeypatch.setattr(run, "_plan_stages", lambda: None)
    return run, run.paused["questions"][0]["options"][0]


@pytest.mark.parametrize("form", ["tilde", "written"])
@pytest.mark.parametrize("by", ["click", "auto"])
def test_p43_a_picked_option_names_its_folder_only_when_the_requester_picked_it(j2, p43_pick, by, form):
    run, shown = p43_pick
    if by == "click":
        run.post("user", "Option 1")
        run._run()
    else:
        run.auto = True
        run._auto_go()
        last = [m for m in run.chat if m["who"] == "user"][-1]
        assert last.get("auto") and last["text"] == "Option 1", "Decide for me picked the same option"
    folder = "~/Documents/Made Up/Tool" if form == "tilde" else os.path.expanduser("~/Documents/Made Up/Tool")
    rr = {"command": [sys.executable, "tool.py", folder], "folder": folder, "reads": [], "why": "x"}
    problems = j2.real_run_problems(rr, run._fact_source(), [sys.executable], run.dir)
    if by == "click":
        assert run.decisions[-1]["picked"] == shown
        assert problems == []
        assert run._fact_problems({"facts": [shown]}) == []
    else:      # D448: Decide for me never names a folder, a secret file or a charter fact; only the Requester does
        assert "picked" not in run.decisions[-1]
        assert any("not named" in p for p in problems)
        assert run._fact_problems({"facts": [shown]}) == [shown]


def test_p43_a_typed_answer_is_never_a_pick(p43_pick):
    run, _ = p43_pick
    run.post("user", "use 2 folders")
    run._run()
    assert run.decisions[-1]["answer"] == "use 2 folders" and "picked" not in run.decisions[-1]


def test_p43_r1_2_a_confirmed_real_run_item_clears_its_to_be_confirmed_entry_and_still_needs_a_receipt(make_run):
    """Review R1-2, amended in D452: the answer confirms the fact, so the item is no longer waiting on the Requester (never
    blocked, never asked again as a follow-up); it passes only on a real run's receipt."""
    run = p43_answer(make_run, [{"item": 1, "fact": P43_ANSWER}])
    assert P43_RR not in {t["criterion"] for t in run.goal["to_be_confirmed"]}
    assert P43_RR in {t["criterion"] for t in run.goal.get("confirmed_facts") or []}
    run.audits = [{"results": [{"id": "F-1", "item": 1, "criterion": P43_RR, "verdict": "TO_BE_CONFIRMED", "pass": False},
                               {"id": "F-2", "item": 2, "criterion": P43_DOC, "verdict": "PASS", "pass": True}]}]
    assert run._blocked_items() == [] and run._tbc_blocked() == {}
    assert not any("Send it as a follow-up" in x for x in run._open_items())
    assert run._chain_done("Done.") == "Done.", "the run does not end asking for the fact it was given"
    assert run._run_item_check(P43_RR, {"type": "real-run"}, "", {})["pass"] is False, "no receipt: it does not pass"


def test_p43_r1_2_an_answer_that_cannot_give_the_fact_yet_keeps_the_entry(make_run):
    run = p43_answer(make_run, [], still=[{"item": 1, "fact": "which folder it runs on"}])
    assert P43_RR in {t["criterion"] for t in run.goal["to_be_confirmed"]}


P43_CSV = "CSV/Excel tidier for a folder"      # review R1-1: the brief's first word holds a "/"


@pytest.mark.parametrize("form", ["tilde", "written"])
@pytest.mark.parametrize("by", ["click", "typed"])
def test_p43_r1_1_a_folder_the_requester_names_registers_whatever_the_next_text_starts_with(sort_run, tmp_path, monkeypatch, by,
                                                                                            form):
    """Review R1-1: the brief, each answer and each pick are read one by one, so a path that ends one of them is never read as
    going on into the next one's first word ("CSV/Excel")."""
    d448_home(tmp_path, monkeypatch)
    (tmp_path / "Documents" / "Made Up" / "Tool").mkdir(parents=True)
    (tmp_path / "Documents" / "Made Up" / "key.txt").write_text("x")
    make, _ = sort_run
    run = make()
    run.request = P43_CSV
    run.post("user", P43_CSV)
    if by == "click":
        run._ask_user("Which folder?", [{"question": "Which folder should it run on?", "options": ["~/Documents/Made Up/Tool",
                                                                                                    "Another folder"],
                                         "kind": "decision"}], "fact", handoff={"kind": "requester_answered"}, done=False)
        monkeypatch.setattr(run, "_handoff", lambda *a, **k: setattr(run, "turn", None))
        monkeypatch.setattr(run, "_plan_stages", lambda: None)
        run.post("user", "Option 1")
        run._run()
        assert run.decisions[-1]["picked"] == "~/Documents/Made Up/Tool"
    else:      # typed answers, each followed by a Requester message whose first word holds a "/"
        for said in ("It runs on ~/Documents/Made Up/Tool", "It reads ~/Documents/Made Up/key.txt"):
            run.post("user", said)
            run.post("user", "CSV/Excel files only, please")
    folder = "~/Documents/Made Up/Tool" if form == "tilde" else os.path.expanduser("~/Documents/Made Up/Tool")
    w = sort_proposals(folder, fix=True)[0]
    rr = {**w["real_run"], "command": ["python3", "sort_files.py", folder], "folder": folder}
    if by == "typed":
        rr["secret_files"] = {"API_KEY_FILE": folder.replace("Tool", "key.txt")}
    reg, refused, _ = run._register([{**w, "real_run": rr}])
    assert [x["id"] for x in reg] == ["W-1"] and not refused, refused


# ---- P31, P41 amended (D448): a folder or secret file is named only whole (named_whole: one rule for both checks)
D448_WHOLE = [      # (path, what the brief says, named whole?): made-up paths only
    ("~/Documents/Made", "use ~/Documents/Made Up/Tool", False),
    ("~/Documents/Made Up/Tool", "use ~/Documents/Made Up/Tool", True),
    ("~/Documents/Made Up/Tool", "is it ~/Documents/Made Up/Tool?", True),
    ("~/Documents/Made Up/Tool", "yes ~/Documents/Made Up/Tool! now", True),
    ("~/Documents/Made Up/Tool", "the folder `~/Documents/Made Up/Tool` please", True),
    ("~/Documents/Made Up/Tool", "~/Documents/Made Up/Tool/ and more", True),
    ("~/demo/rename-test", "run it on ~/demo/rename-test", True),
    ("~/demo/x", "run on ~/demo/x and ~/demo/y", True),
    ("~/demo/x", "run on ~/demo/x, then stop.", True),
    ("~/demo/x", "run on ~/demo/x. then stop", True),
    ("~/demo/x", "run on ~/demo/xy", False),
    ("/projects/x", "use /data/projects/x now", False),      # inside a longer path
    ("~/demo/x", "folder=~/demo/x", True),
    ("~/demo/x", "(~/demo/x)", True),
    ("~/demo/x", "'~/demo/x'", True),
    ("~/demo/x", "use ~/demo/x w/ care", False),      # known limit: a next word holding "/" reads as the path going on (fails safe)
]


def d448_home(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))      # Windows: expanduser reads USERPROFILE


def test_p31_d448_a_folder_is_named_only_whole(j2, tmp_path, monkeypatch):
    d448_home(tmp_path, monkeypatch)
    for d in (("Documents", "Made"), ("Documents", "Made Up", "Tool"), ("projects", "x")):
        tmp_path.joinpath(*d).mkdir(parents=True)

    def not_named(folder, said):
        rr = {"command": [sys.executable, "tool.py"], "folder": folder, "reads": [], "why": "x"}
        return any("is not named" in p for p in j2.real_run_problems(rr, j2.squash(said), [sys.executable], str(tmp_path / "run")))
    assert not_named("~/Documents/Made", "use ~/Documents/Made Up/Tool"), "a parent of the named folder is not named"
    for said in ("is it ~/Documents/Made Up/Tool?", "yes ~/Documents/Made Up/Tool! now", "the folder `~/Documents/Made Up/Tool` please"):
        assert not not_named("~/Documents/Made Up/Tool", said), said
    inner = str(tmp_path / "projects" / "x")
    assert not_named(inner, f"use /data{inner} now"), "a path inside a longer one is not named"
    for g, said, want in D448_WHOLE:
        assert j2.named_whole(g, j2.squash(said)) is want, (g, said)


def test_p41_d448_a_secret_file_is_named_only_whole(j2, tmp_path, monkeypatch):
    d448_home(tmp_path, monkeypatch)
    (tmp_path / "Documents" / "Made Up").mkdir(parents=True)
    (tmp_path / "Documents" / "Made").write_text("x")
    (tmp_path / "Documents" / "Made Up" / "key.txt").write_text("x")

    def not_named(f, said):
        return any("is not named" in p for p in j2.real_run_env_problems({"secret_files": {"API_KEY_FILE": f}}, j2.squash(said),
                                                                          str(tmp_path / "run")))
    assert not_named("~/Documents/Made", "read ~/Documents/Made Up/key.txt"), "a shorter file is not named"
    for said in ("read `~/Documents/Made Up/key.txt`?", "is it ~/Documents/Made Up/key.txt?", "yes ~/Documents/Made Up/key.txt! now"):
        assert not not_named("~/Documents/Made Up/key.txt", said), said


# ---- P46 (D452): a real run's internet hosts, listed by the planner and checked for their syntax only; nobody is asked ---------
# Made-up hosts only (.invalid, RFC 2606); nothing here resolves a name or reaches the internet.
P46_DONE_WHEN = ["fetch.py saves the page title", "A test covers fetch.py with a fake server", "fetch.py ran for real on the folder"]
P46_URL = "http://api.made-up.invalid/v1"
MISSING, DEFAULT = object(), object()      # a field left out of the plan; the fixture's default value


@pytest.fixture
def p46_reg(j2ft, tmp_path, monkeypatch):
    """new(request, goal, runner): a fresh run of the folder type whose brief names the made-up folder (never a host);
    register(run, hosts, folder, **fields): W-1 proposed with a real run on that folder: (run, registered, refused)."""
    dst, home = tmp_path / "out", tmp_path / "home"
    dst.mkdir()
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))      # Windows: expanduser reads USERPROFILE
    counter = itertools.count(1)

    def new(request=None, goal=None, runner=None):
        run = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261125-1000{next(counter):02d}-5e12")
        run._apply_output(FT)
        if runner:
            run.out = {**run.out, "test_runner": runner}
        run.request = request or f"Build fetch.py and run it on {dst}: it reads a page and writes title.txt"
        run.goal, run.budget = goal or {"statement": "x", "done_when": list(P46_DONE_WHEN)}, 100
        return run

    def proposal(run, hosts=DEFAULT, folder=None, **fields):
        x, f = run.out["test_runner"][0], folder or str(dst)
        rr = {"command": [x, "fetch.py", f, P46_URL], "folder": f, "reads": [], "why": "x", "checks": [3],
              "expect": {"created": ["title.txt"], "changed": [], "deleted": []},
              "hosts": ["api.made-up.invalid"] if hosts is DEFAULT else hosts, **fields}
        return [{**sort_proposals(f, fix=True)[0], "real_run": {k: v for k, v in rr.items() if v is not MISSING}}]

    def register(run=None, **kw):
        run = run or new()
        reg, refused, _ = run._register(proposal(run, **kw))
        return run, reg, refused
    return SimpleNamespace(new=new, proposal=proposal, register=register, dst=dst, home=home)


@pytest.mark.parametrize("offline", [MISSING, {"command": ["python3", "fetch.py", "--offline"], "same_files": True}, "anything"])
def test_p46_offline_is_neither_needed_nor_stored(p46_reg, offline):
    """AC-10: hosts without offline register; an offline a plan still sends registers too, and is not stored."""
    run, reg, refused = p46_reg.register(offline=offline)
    assert len(reg) == 1 and not refused, refused
    assert reg[0]["real_run"]["hosts"] == ["api.made-up.invalid"] and "offline" not in reg[0]["real_run"], reg[0]["real_run"]


def test_p46_listed_hosts_are_stored_lower_case_once_and_none_store_nothing(p46_reg):
    run, reg, refused = p46_reg.register(hosts=[" API.Made-Up.invalid ", "api.made-up.invalid"])
    assert len(reg) == 1 and not refused and reg[0]["real_run"]["hosts"] == ["api.made-up.invalid"], refused
    for hosts in (MISSING, []):
        run, reg, refused = p46_reg.register(hosts=hosts)
        assert len(reg) == 1 and "hosts" not in reg[0]["real_run"], reg[0]["real_run"]


@pytest.mark.parametrize("host, ok", [
    ("https://api.made-up.invalid", False), ("api.made-up.invalid/v1", False), ("*", False), ("*.invalid", False),
    ("10.0.0.8", False), ("localhost", False), ("api.made-up.invalid:0", False), ("api.made-up.invalid:65536", False),
    ("api.made-up.invalid:08", False), ("made-up", False), (5, False),
    ("*.made-up.invalid", True), ("api.made-up.invalid:8443", True)])
def test_p46_host_format_refused_and_accepted(p46_reg, host, ok):
    """AC-17: the syntax check, the only rule on hosts."""
    run, reg, refused = p46_reg.register(hosts=[host])
    if ok:
        assert len(reg) == 1 and reg[0]["real_run"]["hosts"] == [host], refused
        return
    assert not reg and run.rejections[-1]["key"] == ["real_run_hosts"], refused
    assert ("must be a list of host names" if host == 5 else "must be a host name") in refused[0], refused


# Made-up script: it fetches the URL it was given (through the sandbox's proxy) and writes the page.
P46_FETCH = ("import os, sys, urllib.request\nf, src = sys.argv[1], sys.argv[2]\n"
             "body = urllib.request.urlopen(src, timeout=5).read().decode()\n"
             "open(os.path.join(f, 'title.txt'), 'w').write(body)\n")
# Made-up stand-in for srt (test only, no sandbox): it records the allowedDomains and the -c command it was given, then runs the
# command (a list, never a shell) with HTTP_PROXY at its own 127.0.0.1 proxy. The proxy serves a made-up page itself for an
# allowed host (exact, or *.x for a strict subdomain; ports dropped) and answers 403 for any other, as srt does; nothing is forwarded,
# no name is resolved (urllib sends the absolute URI to the proxy).
P46_SRT = r'''import http.server, json, os, shlex, subprocess, sys, threading, urllib.parse
a = sys.argv[1:]
allowed = json.load(open(a[a.index("-s") + 1]))["network"]["allowedDomains"]
cmd = a[a.index("-c") + 1]
with open(sys.argv[0] + ".net.jsonl", "a") as f:
    f.write(json.dumps({"allowedDomains": allowed, "command": cmd}) + "\n")
def ok(h):
    for e in allowed:
        e = e.rsplit(":", 1)[0]
        if h == e or (e.startswith("*.") and h.endswith(e[1:])):
            return True
    return False
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if ok(urllib.parse.urlsplit(self.path).hostname or ""):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"<title>made-up</title>")
        else:
            self.do_CONNECT()
    def do_CONNECT(self):
        self.send_response(403)      # srt (0.0.81, and the bundled 0.0.83) answers a plain-HTTP GET 403 Forbidden
        self.end_headers()
    def log_message(self, *x):
        pass
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=s.serve_forever, daemon=True).start()
p = "http://127.0.0.1:%d" % s.server_port
sys.exit(subprocess.run(shlex.split(cmd), env={**os.environ, "HTTP_PROXY": p, "http_proxy": p}).returncode)
'''


def p46_net(seen):
    return [json.loads(x) for x in seen.read_text().splitlines()] if seen.exists() else []


@pytest.fixture
def p46(p46_reg, tmp_path, monkeypatch):
    """go(script, request, **register fields): W-1 (fetch.py, its real run on the made-up folder, item 3) registered with
    sys.executable as the runner, done, its script written; real runs go through the fake srt. Returns (go, the real folder,
    where the fake srt records what it was given)."""
    fake = tmp_path / "fake_srt.py"
    fake.write_text(P46_SRT)
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", shlex.join([sys.executable, str(fake)]))      # split back exactly, on any OS

    def go(script=P46_FETCH, request=None, **fields):
        run = p46_reg.new(request=request, runner=[sys.executable, "{target}"])
        run, reg, refused = p46_reg.register(run, **fields)
        assert [w["id"] for w in reg] == ["W-1"] and not refused, refused
        run.workflows[0]["status"] = "done"
        os.makedirs(run._out_dir(), exist_ok=True)
        (Path(run._out_dir()) / "fetch.py").write_text(script)
        run.post("user", "Build it and run it on my folder")
        return run
    return go, p46_reg.dst, Path(str(fake) + ".net.jsonl")


def test_p46_an_unnamed_host_registers_with_no_question_and_srt_gets_it(j2ft, p46):
    """AC-16: the brief names no host; the plan's host registers, nothing is asked, and the real run's srt settings hold it."""
    go, real, seen = p46
    run = go()
    assert "made-up.invalid" not in run.request
    assert run.paused is None and not [m for m in run.chat if m["who"] != "user"], [m["text"] for m in run.chat]
    res = j2ft.real_run(run._out_dir(), run.workflows[0]["real_run"], 30)
    assert p46_net(seen)[-1]["allowedDomains"] == ["api.made-up.invalid"]
    assert res["ran"] and res["exit"] == 0 and (real / "title.txt").read_text() == "<title>made-up</title>", res


@pytest.mark.parametrize("hosts", [["api.made-up.invalid"], ["api.made-up.invalid", "*.cdn.made-up.invalid:8443"], MISSING])
def test_p46_the_real_run_gets_exactly_the_hosts(j2ft, p46, hosts):
    go, real, seen = p46
    run = go(hosts=hosts)
    res = j2ft.real_run(run._out_dir(), run.workflows[0]["real_run"], 30)
    assert p46_net(seen)[-1]["allowedDomains"] == ([] if hosts is MISSING else hosts)
    assert res["ran"] and (res["exit"] == 0) == (hosts is not MISSING), res


def test_p46_a_host_not_listed_is_refused_in_the_real_run(j2ft, p46):
    """Fails closed: the real run reaches only its hosts; any other gets the sandbox's 403."""
    go, real, seen = p46
    run = go(P46_FETCH.replace("urlopen(src,", "urlopen('http://other.made-up.invalid/',"))
    res = j2ft.real_run(run._out_dir(), run.workflows[0]["real_run"], 30)
    assert p46_net(seen)[-1]["allowedDomains"] == ["api.made-up.invalid"]
    assert res["exit"] != 0 and "403" in res["output"] and not (real / "title.txt").exists(), res


def test_p46_rerun_and_install_keep_their_network(j2ft):
    assert j2ft.sandbox_settings("/x")["network"]["allowedDomains"] == []
    assert j2ft.j2_runenv.PYPI_HOSTS == ("pypi.org", "files.pythonhosted.org")


def p46_real_srt(p46, monkeypatch, tmp_path):
    """The real srt (no network is reached: srt's proxy refuses a name not on its list with 403, observed as "HTTP Error 403:
    Forbidden" for a plain-HTTP GET; a .invalid name never resolves), with a temp HOME as P41's real-srt tests have (srt
    denies reads under ~)."""
    go, real, _ = p46
    run = go()
    home = tmp_path / "srt-home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)      # the bundled srt (D462)
    return run, real


@needs_bundled_srt
def test_p46_real_srt_takes_the_hosts_and_still_refuses_others(j2ft, p46, monkeypatch, tmp_path):
    """AC-19 (network): srt starts with the plan's hosts list (a wildcard with a port) and still refuses a host not on it. The
    allowed path is not tested with the real srt: it would resolve a name."""
    run, real = p46_real_srt(p46, monkeypatch, tmp_path)
    rr = {**run.workflows[0]["real_run"], "hosts": ["*.made-up.invalid:8443"],
          "command": [sys.executable, "fetch.py", str(real), "http://other.invalid/"]}
    res = j2ft.real_run(run._out_dir(), rr, 60)
    assert res["ran"] and "in the sandbox" in res["evidence"] and "HTTP Error 403" in res["output"], res


@needs_bundled_srt
def test_p46_real_srt_writes_only_the_plans_folder(j2ft, p46, monkeypatch, tmp_path):
    """AC-19 (writes, NFR-8, review R1-4): under the real srt a real run writes its folder and nothing outside it."""
    run, real = p46_real_srt(p46, monkeypatch, tmp_path)
    outside = Path(real).parent / "outside-d452"
    outside.mkdir()
    (Path(run._out_dir()) / "write.py").write_text(
        "import os, sys\nopen(os.path.join(sys.argv[1], 'inside.txt'), 'w').write('1')\n"
        "try:\n    open(os.path.join(sys.argv[2], 'outside.txt'), 'w').write('1')\nexcept OSError as e:\n    print('refused', e)\n")
    rr = {**run.workflows[0]["real_run"], "command": [sys.executable, "write.py", str(real), str(outside)]}
    res = j2ft.real_run(run._out_dir(), rr, 60)
    assert res["ran"] and res["exit"] == 0 and "in the sandbox" in res["evidence"], res
    assert (Path(real) / "inside.txt").exists() and not (outside / "outside.txt").exists(), res["output"]


@pytest.mark.parametrize("name", ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy",
                                  "no_proxy"])
@pytest.mark.parametrize("hosts", [True, False])
def test_p46_proxy_settings_are_refused_with_or_without_hosts(p46_reg, name, hosts):
    """AC-18: srt's own proxy can't be overridden by a plan: a proxy name is refused as a setting, with hosts or not."""
    kw = {} if hosts else {"hosts": MISSING}
    run, reg, refused = p46_reg.register(settings={name: "http://made-up.invalid:3128"}, **kw)
    assert not reg and len(refused) == 1 and run.rejections[-1]["key"] == ["real_run_env"], refused
    assert f"real_run may not set {name}" in refused[0] and "where it connects (a fixed guardrail list)" in refused[0], refused


def p46_builder_prompt(j2ft, tmp_path, runner, body="print('made-up')\n", real_folder=None, out=None):
    """The tools builder's first prompt for a made-up workflow (as P41's test captures it), with the form's runner or none.
    body: what the builder writes into fetch.py; real_folder: the workflow's real-run folder; out: a dict that gets the run,
    the workflow and every prompt."""
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261125-0903{'01' if runner else '02'}-5e12")
    run._apply_output(FT)
    if not runner:
        run.out = {**run.out, "test_runner": None}
    run.goal, run.budget = {"statement": "fetch", "done_when": ["fetch.py saves the page title"]}, 100
    os.makedirs(run._out_dir(), exist_ok=True)
    w = {"id": "W-1", "name": "fetcher", "purpose": "fetch", "outputs": [f"{FT}/fetch.py"], "status": "running", "calls_used": 0,
         "retries_used": 0, "cost": 10, "cycle": 1, "section": "W-1", "covers": [1],
         "atoms": [{"id": "W-1.a1", "goal": "fetch", "expected_output": [],
                    "verification": [{"text": "fetch.py exists", "type": "file-exists", "target": "fetch.py", "expect": True}]}]}
    if real_folder:
        w["real_run"] = {"command": ["python3", "fetch.py", real_folder], "folder": real_folder, "reads": [], "checks": [1]}
    run.workflows = [w]
    j2ft.add_workflow_agent("W-1")
    prompts = []

    def call(fn, fmt, prompt, mock, **kw):
        prompts.append(prompt)
        (Path(run._out_dir()) / "fetch.py").write_text(body)
        return {"say": "@Coordination built", "human_output": "I built it.", "atom_human_output": "The fetcher."}
    run.call = call
    run._run_tools(w, {"id": "W-1", "name": "fetcher", "outputs": w["outputs"]}, 3)
    assert prompts
    if out is not None:
        out.update(run=run, w=w, prompts=prompts)
    return prompts[0]


def test_p50_the_builder_is_told_a_script_reaches_the_internet_through_its_proxy_settings(j2ft):
    """P50 (D465): under the sandbox a real run reaches its hosts only through the proxy in its environment, so the builder
    is told never to turn proxies off; the sentence follows P46's, in the same rule."""
    hint = j2ft.SCRIPT_NET_RULE.removesuffix(j2ft.REAL_RUN_SANDBOX_FACTS)      # P279 (D796): the sandbox's facts follow it
    assert hint.endswith(" It reaches the internet through the proxy settings in its environment and never turns proxies off: "
                         "the real run reaches its hosts only through them.")
    assert hint.index("fake local server, never the internet.") < hint.index("through the proxy settings")


def test_p46_rules_join_with_tools_and_runner(j2ft, tmp_path, monkeypatch):
    """FR-22: list every host, never set a proxy; nothing about offline, naming, asking, a card or approval."""
    rule = j2ft.REAL_RUN_NET_RULE
    for x in ('"hosts"', "api.example.com", "*.example.com", ":port", "no scheme, path or address", "HTTP_PROXY", "HTTPS_PROXY",
              "ALL_PROXY", "NO_PROXY"):
        assert x in rule, x
    hint = j2ft.SCRIPT_NET_RULE
    assert "fake local server, never the internet" in hint
    for text in (rule, hint):
        for x in ("offline", "named", "ask", "Run card", "approv", "--mock", "--dry-run", "reaches\""):
            assert x not in text, (x, text)
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261125-090300-5e12")
    run._apply_output(FT)
    assert run.out.get("test_runner") and j2ft.llm.tools_on()
    assert run.ATOM_RULES.endswith(j2ft.REAL_RUN_ENV_RULE + rule + j2ft.work_folder_rule() + j2ft.REAL_RUN_TIME_RULE + j2ft.REAL_RUN_SEND_RULE      # P161 (D640), P162 (D641)
                                   + j2ft.REAL_DATA_PLAN_RULE + j2ft.REAL_DATA_RUN_LINE + j2ft.JUDGMENT_PLAN_RULE + j2ft.HUMAN_ATTENTION_RULE + j2ft.AFTER_REAL_RUN_RULE + j2ft.REAL_RUN_FORM_RULE)      # D488 (P69): the send rule last of them; P296 (D817); P126 (D603); P153 (D630); P156 (D633): last of all
    monkeypatch.setenv("J2_AGENT_TOOLS", "0")
    run._apply_output(FT)
    assert rule not in run.ATOM_RULES
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    told = p46_builder_prompt(j2ft, tmp_path, runner=True)
    assert j2ft.SCRIPT_ENV_RULE + hint in told, told[:2000]
    assert hint not in p46_builder_prompt(j2ft, tmp_path, runner=False)


# ---- P46 (D452): the two rules that existed only for the dry run on copies are gone -------------------------------------------
def test_p46_a_command_that_passes_no_folder_argument_registers(p46_reg):
    """AC-11 (FR-12): the script may take its folder any way; nothing points it at a copy any more."""
    run, reg, refused = p46_reg.register(command=["python3", "fetch.py", P46_URL])
    assert len(reg) == 1 and not refused, refused
    assert reg[0]["real_run"]["command"] == ["python3", "fetch.py", P46_URL]


def test_p46_a_built_file_may_hold_the_real_folder_path(j2ft, tmp_path, monkeypatch):
    """AC-12 (FR-13): a build whose file holds its real run's folder is neither refused nor rebuilt."""
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    real, got = tmp_path / "made-up-folder", {}
    real.mkdir()
    p46_builder_prompt(j2ft, tmp_path, runner=True, body=f"FOLDER = {str(real)!r}\nprint(FOLDER)\n", real_folder=str(real), out=got)
    assert len(got["prompts"]) == 1 and got["w"]["status"] == "done", (got["prompts"][1:], got["w"].get("failure"))
    assert not [e for e in got["run"].events if e.get("type") == "real_path_in_build"]
    assert not hasattr(j2ft, "real_paths_in") and not hasattr(j2ft, "real_folders") and not hasattr(j2ft.J2Run, "_real_path_leak")


# ---- P46 (D452, moved from P44); P148 (D625): Adaptation's choice of the deliverable that is not a type stops the run ----------
NOT_JSON = "Here is the plan: (not JSON)"      # made-up text, no model call


def test_p46_p146_a_choice_of_nothing_buildable_stops_the_run_and_is_kept(j2, make_run, monkeypatch):
    """Adaptation's choice and its one retry both name nothing J2 can build: the run stops as before, after the charter, and
    deliverables.json keeps the choice."""
    run = make_run()
    call = run.call

    def scripted(fn, fmt, task, mock, *a, **k):
        if fn == "adaptation" and '"deliverables"' in fmt:
            return {"say": NOT_JSON, "deliverables": []}
        return call(fn, fmt, task, mock, *a, **k)
    monkeypatch.setattr(run, "call", scripted)
    say(run, BREW_LAB)
    assert run.outcome == "Stopped: Adaptation chose nothing J2 can build.", run.outcome
    assert run.goal and run.stamped and not run.workflows
    saved = json.loads((Path(run.dir) / "deliverables.json").read_text())
    assert saved["after_charter"] is True and saved["deliverables"] == [] and saved["plan_faults"]


def test_p46_a_json_plan_keeps_no_unparsed_key(j2, make_run):
    run = make_run()
    say(run, BREW_LAB)
    saved = json.loads((Path(run.dir) / "deliverables.json").read_text())
    assert "unparsed" not in saved and "trail" not in saved and saved["deliverables"]
    assert not [m for m in run.chat if "could not be read as JSON" in str(m.get("text"))]


# ---- what the Pulse run of 26 Nov 2026 showed (run j2-20261126-171020-2c39) --------------------------------------------

def test_a_summary_cut_to_three_sentences_keeps_the_one_that_says_what_was_not_done(j2):
    """The builder's last sentence said the code had not been run; the cut to the first 3 sentences dropped it."""
    said = ("I built four parts of Pulse: the review page, Disha's daily digest, the Slack lookup that finds Disha by email, "
            "and the Slack sender. The review page lists every mailbox that wasn't checked and why. The sender does nothing "
            "in preview mode. It sends only with your approval. None of this code has been run yet, because I wasn't "
            "allowed to run commands here.")
    cut = j2.kept_sentences(said, 3)
    assert cut.startswith("I built four parts of Pulse") and cut.endswith("allowed to run commands here."), cut
    assert j2.human_problem(cut) is None, cut
    blocked = ("I added the Tests section. The tests use only fake mail. Each rule has a test. The real run on the six "
               "mailboxes is marked blocked until mailbox access is verified. The config section lists every setting.")
    assert "marked blocked" in j2.kept_sentences(blocked, 3) and "marked blocked" in j2.kept_sentences(blocked, 2)
    plain = "One thing. Two things. Three things. Four things."
    assert j2.kept_sentences(plain, 3) == "One thing. Two things. Three things."      # nothing to keep: the first 3, as before
    assert j2.kept_sentences("One thing. Two things.", 3) == "One thing. Two things."


def test_the_report_says_who_raised_the_budget(j2):
    """Code made all 6 top-ups of that run and the report said "6 raise(s) approved by the Requester"."""
    top_up = {"why": "code top-up from dollars left", "code": True}
    assert j2.raises_words([top_up] * 6) == "6 raise(s) made by code"
    asked = {"why": "the Requester said yes"}
    dollars = {"why": "the Requester's dollar raise at $0.0100 per credit", "code": True}
    assert j2.raises_words([asked, dollars, top_up]) == "2 raise(s) approved by the Requester and 1 raise(s) made by code"
    assert j2.raises_words([]) == "0 raises"


def test_a_folder_the_charter_lists_is_present_when_it_holds_a_file(j2, tmp_path):
    """The charter listed tests/fixtures/ and the files check called it missing: a folder is not a file."""
    (tmp_path / "tests" / "fixtures").mkdir(parents=True)
    assert not j2.charter_folder_has_file(str(tmp_path / "tests" / "fixtures"))      # empty: nothing was built in it
    (tmp_path / "tests" / "fixtures" / "threads.json").write_text("[]")
    assert j2.charter_folder_has_file(str(tmp_path / "tests" / "fixtures/"))
    assert j2.charter_folder_has_file(str(tmp_path / "tests"))                       # a file further down counts
    assert not j2.charter_folder_has_file(str(tmp_path / "tests" / "fixtures" / "threads.json"))
    assert not j2.charter_folder_has_file(str(tmp_path / "absent"))


# ---- P52 (D468): a repeated hold or rejection changes something, never loops ---------------------------------------------------
# The beta run inbox-agent/j2-20261127-164638-ecbf, its names kept (INBOX_DIR for INBOX_AGENT_DIR): Coordination held W-14, W-15, W-16
# and W-18 because completion_check said pytest and INBOX_OUT_DIR while the constraints and steps said unittest and INBOX_DIR.
# Adaptation corrected completion_check every time; the late judge's improvement, which saw neither the constraints nor the hold, wrote
# the plan's old names back every time. The validator also refused agent_test_suite twice for a `reads` folder it called `folder`.
OLD_CHECK = "python -m pytest test_digest_send.py passes with INBOX_OUT_DIR=./out"
NEW_CHECK = "python -m unittest test_digest_send passes with INBOX_DIR=./out"


def digest_row(check=NEW_CHECK, **kw):
    atom = {"id": "a1", "goal": "send the digest", "context": ["charter"],
            "constraints": ["no pytest, unittest only", "INBOX_DIR only, never INBOX_OUT_DIR"],
            "how": {"kind": "AI", "agent": "Builder", "steps": "write agent.py, run python -m unittest test_digest_send"},
            "expected_output": [{"text": "agent.py exists", "kind": "file", "target": "agent.py"}],
            "verification": [{"text": "agent.py exists", "type": "file-exists", "target": "agent.py", "expect": True}]}
    return {"id": "digest_send_record", "name": "digest_send_record", "kind": "build", "goal_gap": "no digest is sent", "outputs": ["agent.py"],
            "completion_check": check, "covers": [1], "dependencies": [], "parts": ["agent_file"], "atoms": [atom], **kw}


class Agents:
    """The run's agents, as functions of (fmt, task); every call is counted by function."""

    def __init__(self, run, monkeypatch, **reply):
        self.reply, self.calls, real = reply, [], run.call

        def call(fn, fmt, task, mock, **kw):
            if fn not in self.reply:
                return real(fn, fmt, task, mock, **kw)
            self.calls.append((fn, task))
            return self.reply[fn](fmt, task)
        monkeypatch.setattr(run, "call", call)

    def count(self, fn, words=""):
        return sum(1 for f, t in self.calls if f == fn and words in t)


def holder(run, edit=True, field="completion_check", check="atoms.0.constraints.1", when=lambda w: w["completion_check"] == OLD_CHECK):
    """Coordination: it holds every waiting workflow `when` is true of (in other words each time), and names the hold's fields."""
    n = itertools.count(1)

    def reply(fmt, task):
        todo = [w for w in run.workflows if w["status"] in ("registered", "held")]
        bad = [w["id"] for w in todo if when(w)]
        if '"problems"' in fmt:
            return {"problems": [{"id": i, "field": field, "check": check, "why": "two names for one setting",
                                  "edits": [{"field": "completion_check", "value": NEW_CHECK}] if edit else []} for i in bad]}
        return {"say": "@Priority", "rule": "dependencies first", "order": [w["id"] for w in todo],
                "ready_now": [w["id"] for w in todo if w["id"] not in bad],
                "holds": [{"id": i, "missing": f"hold number {next(n)}, worded anew"} for i in bad]}
    return reply


@pytest.fixture
def inbox_run(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261127-164638-ecbf")
    run._apply_output(FT)
    run.request = "Build an agent that sends a digest"
    run.goal, run.budget = {"statement": "x", "done_when": ["agent.py sends the digest.", "test_agent.py passes.", "It ran once for real."]}, 400
    os.makedirs(run._out_dir(), exist_ok=True)
    return run


def improver(j2, monkeypatch, seen):
    """The late judge and its improvement as the run had them: score 0.00, then the old names again at 0.95."""
    monkeypatch.setattr(j2.j2_change, "judged", lambda s, goal, plan, checklist, mock, names, change=None, previous=None: {
        n: {"score": 0.95 if previous else 0.0, "weakest": "done_test", "missing": ["x"]} for n in names})

    def improve(s, goal, plan, low, mock):
        seen.append(plan)
        return {**plan, "workflows": [{**w, "done_test": OLD_CHECK} if w["name"] in low else w for w in plan["workflows"]]}, []
    monkeypatch.setattr(j2.j2_change, "improve", improve)


def planned(name, **kw):
    return {"name": name, "stage": "build", "certainty": "operate", "approach": "", "goal": name, "done_test": "d", "delivers": [],
            "informs": [], "inputs_from": [], **kw}


def test_p52_the_nov_27_sequence_ends_at_the_second_hold(j2ft, inbox_run, monkeypatch):
    run, seen = inbox_run, []
    run.real = {"plan": {"workflows": [planned("agent_design", done_test="design.md names INBOX_OUT_DIR"),
                                       planned("slack_send", delivers=[1], done_test="pytest with INBOX_OUT_DIR"),
                                       planned("agent_tests", inputs_from=["slack_send"])]}, "checklist": []}
    improver(j2ft, monkeypatch, seen)
    agents = Agents(run, monkeypatch, coordination=holder(run), identity=identity(use=True, why="the charter names unittest"))
    run._agree([digest_row()])                                         # W-1 is the run's W-14: proposed right, registered wrong
    assert run.workflows[0]["completion_check"] == OLD_CHECK
    bounced = 0
    for _ in range(12):
        if run.turn == "coordination":
            run._turn_coordination({"kind": "schedule"})
        elif run.turn == "adaptation":
            bounced += 1
            last = run.workflows[-1]["id"]
            run._agree([digest_row(id=f"digest_send_record_v{bounced + 1}", replaces=[last], goal_gap=f"words {bounced}")])
        else:
            break
    assert bounced == 1 and [w["status"] for w in run.workflows] == ["superseded", "registered"]      # W-14 and W-15: no W-16, no W-18
    w = run.workflows[-1]
    assert w["completion_check"] == NEW_CHECK and run.turn == "priority" and run.handoff["wid"] == w["id"]
    edit = next(e for e in run.events if e["type"] == "field_edit")
    assert edit["agent"] == "identity" and edit["why"] == "the charter names unittest"      # the edit Coordination proposed, taken
    assert edit["edits"] == [{"field": "completion_check", "old": OLD_CHECK, "new": NEW_CHECK}]
    assert agents.count("identity", "PROPOSED EDITS") == 1 and not run.paused and agents.count("identity") == 1      # nobody asked the Requester
    # the cause: the second improvement is told what it must agree with, and reads no stale plan row
    spec = next(x for x in seen[1]["workflows"] if x["name"] == "digest_send_record")
    assert spec["work_atoms"][0]["constraints"][1].startswith("INBOX_DIR only") and "worded anew" in spec["held_because"][0]
    assert [x["name"] for x in seen[1]["workflows"]] == ["agent_design", "agent_tests", "digest_send_record"]
    assert next(x for x in seen[1]["workflows"] if x["name"] == "agent_tests")["inputs_from"] == ["digest_send_record"]
    assert [x["name"] for x in run.real["plan"]["workflows"]] == ["agent_design", "slack_send", "agent_tests"]      # the record stays


def suite_row(real, keys):
    rr = {"command": ["python3", "agent.py"], "folder": real, "reads": [keys], "why": "the brief asks for one real run", "checks": [3],
          "expect": {"created": ["sent.json"], "changed": [], "deleted": []}}
    row = digest_row(id="agent_test_suite", name="agent_test_suite", covers=[2], real_run=rr)
    return row


def reject_run(run, tmp_path):
    real, keys = tmp_path / "demo", tmp_path / "keys"
    real.mkdir(), keys.mkdir()
    run.request = f"Build an agent and run it in {real}"
    return str(real), str(keys)


def identity(*edits, q=None, why="the run only needs its own folder", use=False, plain=""):
    return lambda fmt, task: {"say": "", "use_proposed": use, "edits": list(edits), "why": why, "plain": plain, "user_question": q}


NO_READS = {"field": "real_run.reads", "value": []}


def left(run):
    """The names of the work left unbuilt, from its own rows."""
    return [w["name"] for w in run._all_wfs() if run._is_parked(w)]


def answered(run, answer, **kw):
    """The Requester's answer to the open question, handed on as `_run` does it."""
    p, run.paused = run.paused, None
    d = {"kind": p["kind"], "asked": [q["question"] for q in p["questions"]], "answer": answer}
    q1 = p["questions"][0]
    if answer.startswith("Option "):
        d["picked"] = q1["options"][int(answer[7:]) - 1]
    run.decisions.append(d)
    run._handoff(p["to"], **p["handoff"], answer=answer, asked=p["questions"])
    run._identity_settle(run.handoff)


def test_p52_the_nov_27_real_run_rejection_is_settled_at_the_second_time_and_names_its_field(inbox_run, tmp_path, monkeypatch):
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    agents = Agents(run, monkeypatch, identity=identity({"field": "real_run.reads", "value": []}))
    run._agree([suite_row(real, keys)])
    assert run.rejections[0]["reason"].startswith(f"real_run reads {keys} is not named") and run.rejections[0]["key"] == ["real_run", "reads"]
    assert run.turn == "adaptation" and not agents.calls
    run._agree([{**suite_row(real, keys), "goal_gap": "other words"}])
    assert [w["name"] for w in run.workflows] == ["agent_test_suite"] and run.workflows[0]["real_run"]["reads"] == []
    assert run.turn == "coordination" and not run.paused and agents.count("identity") == 1
    assert any(e["type"] == "field_edit" and e["why"] == "the run only needs its own folder" for e in run.events)
    said = next(m["text"] for m in run.chat if m.get("register"))
    assert "Registered W-1 agent_test_suite" in said and "Rejected" not in said


def test_p52_a_choice_that_is_the_requesters_is_asked_once_with_a_recommended_answer(inbox_run, tmp_path, monkeypatch):
    """A folder nobody named: code words the question, so the yes names the folder in full and is the permission (R1-14)."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    agents = Agents(run, monkeypatch, identity=identity())
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    assert run.paused["kind"] == "question" and run.turn is None and run.paused["about"] == ["access"]
    assert run.paused["questions"][0]["options"] == ["No, it must run without it (recommended)", f"Yes, it may use {keys}"]
    answered(run, "Option 2")
    assert run.workflows[0]["real_run"]["reads"] == [keys]
    assert f'"answer": "Yes, it may use {keys}"' in agents.calls[-1][1] and not left(run)


def test_p52_an_answer_that_changes_nothing_leaves_the_work_unbuilt_and_is_not_asked_again(inbox_run, tmp_path, monkeypatch):
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    Agents(run, monkeypatch, identity=identity(plain="The run wants a folder you did not name"))
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    answered(run, "Option 1")                               # No; Identity makes no edit, so it is refused again
    assert not run.paused and run.turn == "adaptation" and left(run) == ["agent_test_suite"]
    assert run._parked_lines() == [f"agent test suite is not built: its one real run needs {keys}, and you did not allow {keys}: to allow it, "
                                   "send a message saying so and pick Yes on the folder question"]
    w = run.workflows[0]      # a row of its own, never charged
    assert (w["status"], w["charged"], w["covers_text"]) == ("failed", False, run.goal["done_when"][1:3]) and run.spent == 0
    assert json.loads((Path(run.dir) / "workflows.json").read_text())[0]["failure"][0] == "parked"
    for _ in range(2):      # refused, never Identity's to edit around, never asked about again (R2-5)
        run._agree([suite_row(real, keys)])
        assert run.rejections[-1]["key"] == ["parked"] and not run.paused and len(run.workflows) == 1 and run.turn != "identity"
    run._drop_identical([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    assert run.refused_sig == {} or all(x["key"] != ["parked"] for x in run.refused_sig.values())


def test_p52_without_a_plain_sentence_code_says_its_own_never_the_raw_reason_or_a_home_path(inbox_run, tmp_path, monkeypatch):
    """R2-6."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    monkeypatch.setenv("HOME", str(tmp_path))
    Agents(run, monkeypatch, identity=identity())
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    answered(run, "no, leave the keys alone")               # typed, so no option is picked: asked once more for a pick
    assert run.paused["about"] == ["access"] and not left(run) and len(run.paused["questions"][0]["options"]) == 2
    answered(run, "I said no")                              # typed again: a no
    assert run._parked_lines() == ["agent test suite is not built: its one real run needs ~/keys, and you did not allow ~/keys: to allow it, "
                                   "send a message saying so and pick Yes on the folder question"]
    run.plain.update({"W-9": f"It reads {tmp_path}/keys", "W-7": "W-3 disagrees with it"})
    assert run._plain("W-9", "x") == "It reads ~/keys" and run._plain("W-7", "x") == "x"
    assert run._plain("W-8", "code's words") == "code's words"


def test_p52_a_question_without_a_folder_is_identitys_own_with_its_recommended_option_first(inbox_run, monkeypatch):
    run = inbox_run
    ask = {"question": "Which?", "options": ["A", "B"], "recommended": 2, "about": "data"}
    Agents(run, monkeypatch, identity=identity(q=ask))
    run._agree([digest_row("")])
    run._agree([digest_row("")])
    assert run.paused["questions"][0]["options"] == ["B (recommended)", "A"] and run.paused["about"] == ["data"]
    assert run.rejects_asked


def test_p52_another_line_of_work_is_no_repeat_and_keeps_its_own_question(inbox_run, monkeypatch):
    """R1-3: the key carries the line of work. Another workflow refused by the same rule is its first time, and once one line was
    asked about, another line's repeat is still asked about."""
    run = inbox_run
    ask = {"question": "Which?", "options": ["A", "B"], "recommended": 1, "about": "detail"}
    agents = Agents(run, monkeypatch, identity=identity(q=ask))
    other = lambda: digest_row("", id="x", name="other", covers=[2])
    run._agree([digest_row("")])
    run._agree([other()])
    assert not agents.calls and not run.repeat_rejected
    run._agree([digest_row("")])
    run._agree([digest_row("")])
    assert run.paused and agents.count("identity") == 1
    run.paused = None
    run._agree([other()])
    run._agree([other()])
    assert run.paused and agents.count("identity") == 2 and not left(run)
    page = lambda n: {"name": n, "outputs": ["index.html"]}      # R2-11: one page file, two lines of work
    assert run._row_line(page("a")) != run._row_line(page("b")) and run._row_line(digest_row()) == run._row_line(digest_row(name="renamed"))


def test_p52_the_one_limit_question_is_also_asked_once(inbox_run, monkeypatch):
    """Identity edits nothing and asks nothing: the one limit question, then the part is left unbuilt."""
    run = inbox_run
    Agents(run, monkeypatch, identity=identity())
    run._agree([digest_row("")])
    run._agree([digest_row("")])
    assert run.handoff["kind"] == "limit" and run.handoff["repeat"] is True
    run._agree([digest_row("")])
    run._agree([digest_row("")])
    assert run.turn != "identity" and left(run) == ["digest_send_record"]


def test_p52_a_repeat_about_money_is_asked_about_again_and_never_left_unbuilt(inbox_run):
    run = inbox_run
    run.budget = 1
    for _ in range(2):
        run._agree([digest_row()])
        run._agree([digest_row()])
        assert run.handoff["kind"] == "limit"
    assert not left(run)


def test_p52_the_one_limit_question_about_a_repeat_marks_the_recommended_option(inbox_run, monkeypatch):
    run = inbox_run
    run.sites = ["x"]
    Agents(run, monkeypatch, identity=lambda fmt, task: {"say": "Stuck.", "question": "What now?", "built": [], "recommended": 2})
    run._identity_limit({"reason": "The same failure came back twice in a row: x", "repeat": True})
    opts = run.paused["questions"][0]["options"]
    assert [o.endswith(" (recommended)") for o in opts].index(True) == 1 and len(run.paused["handoff"]["choices"]) == len(opts)


def test_p52_a_rejection_about_money_is_never_edited(inbox_run, monkeypatch):
    run = inbox_run
    agents = Agents(run, monkeypatch, identity=identity({"field": "completion_check", "value": "y"}))
    run.budget = 1
    for _ in range(2):
        run._agree([digest_row()])
    assert agents.count("identity") == 0 and not run.workflows
    assert run.rejections[-1]["key"][0] == "over_budget"


def test_p52_a_hold_without_an_edit_is_decided_by_one_agent(inbox_run, monkeypatch):
    run = inbox_run
    agents = Agents(run, monkeypatch, coordination=holder(run, edit=False),
                    identity=identity({"field": "completion_check", "value": NEW_CHECK}, why="the charter names unittest"))
    run._agree([digest_row(OLD_CHECK)])
    run._turn_coordination({"kind": "schedule"})
    run._agree([digest_row(OLD_CHECK, id="v2", replaces=["W-1"])])
    run._turn_coordination({"kind": "schedule"})
    assert run.turn == "coordination" and run.workflows[-1]["completion_check"] == NEW_CHECK and agents.count("identity") == 1
    assert next(e for e in run.events if e["type"] == "field_edit")["agent"] == "identity"


def drive(run, until=24):
    """Coordination and Adaptation in turn (Adaptation sends a reworded replacement each time), until the run pauses or moves on."""
    turns = 0
    while run.turn in ("coordination", "adaptation"):
        turns += 1
        assert turns < until, "it loops"
        if run.turn == "coordination":
            run._turn_coordination({"kind": "schedule"})
        else:
            run._agree([digest_row(id=f"v{turns}", goal_gap=f"words {turns}", replaces=[run.workflows[-1]["id"]],
                                   completion_check=f"{NEW_CHECK}, take {turns}")])
    return turns


def held_twice(run, monkeypatch, **kw):
    """A line of work Coordination holds whatever it says, with no edit from anyone; driven to its one question."""
    agents = Agents(run, monkeypatch, coordination=holder(run, edit=False, when=lambda w: True), identity=identity(**kw))
    run._agree([digest_row()])
    drive(run)
    return agents


def test_p52_a_hold_nothing_settles_is_asked_about_once_then_left_unbuilt_never_lifted(inbox_run, monkeypatch):
    run = inbox_run
    agents = held_twice(run, monkeypatch, why="neither value is in the charter", plain="Two setting names disagree")
    assert run.paused["kind"] == "question" and run.paused["about"] == ["scope"] and agents.count("identity") == 1
    q = run.paused["questions"][0]
    assert q["question"] == ("digest send record cannot be built: Two setting names disagree. Pick the option, or type what is right and "
                             "the team goes on with that.")
    assert q["options"] == ["Leave this part unbuilt and finish the rest (recommended)"]
    assert any(e["type"] == "undecided" and "neither value is in the charter" in e["detail"] for e in run.events)      # R1-7
    answered(run, "Keep it. It should retry 1 time.")       # R2-2: typed words are words, whatever digit they hold
    assert "It should retry 1 time." in agents.calls[-1][1]
    assert run.turn == "coordination" and run.workflows[-1]["status"] == "registered"
    run._turn_coordination({"kind": "schedule"})            # held again after the question
    w = run.workflows[-1]
    assert w["status"] == "failed" and w["failure"] == ["parked", "Two setting names disagree"] and not w["charged"]
    assert not any(x.get("hold_override") for x in run.workflows) and not run.paused
    told = [m["text"] for m in run.chat if m.get("to_user") and "is not built" in m["text"]]
    assert told == ["@Requester digest send record is not built: Two setting names disagree. The rest goes on without it."]


@pytest.mark.parametrize("answer", ["Option 1", "1", "leave this part unbuilt and finish the rest (recommended)"])
def test_p52_the_option_to_leave_it_unbuilt_does_that(inbox_run, monkeypatch, answer):
    run = inbox_run
    held_twice(run, monkeypatch)
    answered(run, answer)
    assert run.workflows[-1]["status"] == "failed" and left(run) and run.turn == "coordination"


def test_p52_a_hold_adaptation_does_not_answer_is_asked_about_never_passed_over(inbox_run, monkeypatch):
    """R2-3: held once, Adaptation proposes nothing: it goes back to Coordination, where unchanged it is a repeat."""
    run = inbox_run
    Agents(run, monkeypatch, coordination=holder(run, edit=False, when=lambda w: True), identity=identity(), adaptation=adaptation(run))
    run._agree([digest_row()])
    run._turn_coordination({"kind": "schedule"})
    run._turn_adaptation(run.handoff)
    assert run.turn == "coordination"
    run._turn_coordination(run.handoff)
    assert run.paused and run.paused["handoff"]["wid"] == "W-1"


def test_p52_what_is_still_on_hold_or_waits_for_it_at_the_end_is_named(inbox_run):
    run = inbox_run
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2], dependencies=["digest_send_record"]), digest_row(id="c", name="c", covers=[3])])
    run.workflows[0]["status"] = "held"
    assert run._parked_lines() == ["digest send record is not built: it was on hold and the team did not settle why",
                                   "b is not built: it waits for a part that is not built"]
    run.goal["done_when"] = run.goal["done_when"][1:]       # the Requester left its item out
    assert run._parked_lines() == ["b is not built: it waits for a part that is not built"]


def test_p52_what_depends_on_unbuilt_work_is_left_too_and_the_rest_goes_on(inbox_run, monkeypatch):
    run = inbox_run
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2], dependencies=["digest_send_record"]),
                digest_row(id="c", name="c", covers=[3])])
    Agents(run, monkeypatch, coordination=holder(run, edit=False, when=lambda w: w["name"] != "c"), identity=identity())
    run._park(run.workflows[0], "two names disagree")
    assert [w["status"] for w in run.workflows] == ["failed", "failed", "registered"]
    assert run._parked_lines() == [LINE, "b is not built: it needs digest send record, which is not built"]
    assert not run._register([digest_row(id="d", name="d", covers=[3], dependencies=["b"])])[0] and run.rejections[-1]["key"] == ["parked"]      # R2-8
    run._handoff("coordination", kind="schedule")
    run._turn_coordination({"kind": "schedule"})
    assert run.turn == "priority" and run.handoff["wid"] == "W-3"


def test_p52_a_dependency_an_earlier_done_workflow_met_is_not_left(inbox_run):
    run = inbox_run
    run._agree([digest_row(id="x", name="x", covers=[3])])
    run.workflows[0]["status"] = "done"
    run._agree([digest_row(id="x", name="x", covers=[1]), digest_row(id="b", name="b", covers=[2], dependencies=["x"])])
    run._park(run.workflows[1], "two names disagree")
    assert run.workflows[2]["status"] == "registered"
    assert run._register([digest_row(id="d", name="d", covers=[2], dependencies=["x"])])[0]


def test_p52_two_held_parts_that_both_need_the_requester_are_asked_about_one_after_the_other(inbox_run, monkeypatch):
    """R1-4: the second is never settled unasked; it stays held until the first answer."""
    run = inbox_run
    Agents(run, monkeypatch, coordination=holder(run, edit=False, when=lambda w: True), identity=identity())
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2])])
    run._turn_coordination({"kind": "schedule"})
    run._handoff("coordination", kind="schedule")
    run._turn_coordination({"kind": "schedule"})            # both held again, unchanged
    assert run.paused["handoff"]["wid"] == "W-1" and [w["status"] for w in run.workflows] == ["held", "held"]
    answered(run, "Option 1")
    run._turn_coordination({"kind": "schedule"})
    assert run.paused["handoff"]["wid"] == "W-2" and run.workflows[1]["status"] == "held"


@pytest.mark.parametrize("stop_at", [1, 2])
def test_p52_a_budget_stop_while_holds_are_settled_forgets_what_was_never_shown(j2ft, inbox_run, monkeypatch, stop_at):
    """P51 (D467) stops the turn on Identity's call about the first or the second part, and the turn is taken again after the raise:
    the first part's question is shown, the part is not parked, and Identity is asked about it (again)."""
    run, calls = inbox_run, itertools.count(1)

    def decide(fmt, task):
        if next(calls) == stop_at:
            raise j2ft.llm.BudgetReached(19.9, 20.0, need=0.5)
        return identity()(fmt, task)
    agents = Agents(run, monkeypatch, coordination=holder(run, edit=False, when=lambda w: True), identity=decide)
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2])])
    run._turn_coordination({"kind": "schedule"})
    run._handoff("coordination", kind="schedule")
    with pytest.raises(j2ft.llm.BudgetReached) as e:
        run._turn_coordination(run.handoff)                 # both held again, unchanged
    run._budget_stop(e.value)                               # as _run does
    p, run.paused = run.paused, None
    assert p["handoff"]["budget_stop"] and not any("cannot be built" in m["text"] for m in run.chat)
    run.decisions.append({"kind": p["kind"], "asked": [p["questions"][0]["question"]], "answer": "1"})
    run._budget_answer(p["handoff"], p["questions"][0], "1")
    assert run.decisions[-1]["budget_added"] and run.turn == "coordination" and agents.count("identity") == stop_at
    run._turn_coordination(run.handoff)
    assert [(w["status"], w.get("failure")) for w in run.workflows] == [("held", None), ("held", None)]
    assert run.paused["handoff"]["wid"] == "W-1" and run.paused["questions"][0]["question"].startswith("digest send record cannot be built")
    assert agents.count("identity") == stop_at + 2          # both parts decided in the turn taken again
    answered(run, "Option 1")
    run._turn_coordination({"kind": "schedule"})
    assert run.workflows[0]["failure"][0] == "parked" and run.paused["handoff"]["wid"] == "W-2"      # asked about one after the other


STOPS = {"budget": lambda m: m.llm.BudgetReached(19.9, 20.0, need=0.5), "timeout": lambda m: m.llm.CallTimeout("made-up timeout"),
         "model error": lambda m: RuntimeError("made-up model error")}


def hold_all(run, monkeypatch, decide):
    """Every waiting workflow is held, in other words each time; decide(wid) is Identity's reply, or raises. `at` holds what the test may
    change: the field named for a workflow, and the order Coordination holds them in. The workflows Identity was asked about are in `asked`."""
    at, asked, coord = {"field": {}, "order": lambda x: x}, [], holder(run, edit=False, when=lambda w: True)

    def coordination(fmt, task):
        r = coord(fmt, task)
        for x in r.get("problems") or []:
            x["field"] = at["field"].get(x["id"], x["field"])
        return {**r, **({"holds": at["order"](r["holds"])} if "holds" in r else {})}

    def ident(i, *a, **kw):
        asked.append(i)
        return decide(i)
    monkeypatch.setattr(run, "_decide_edit", ident)
    Agents(run, monkeypatch, coordination=coordination)
    return at, asked


def schedule(run):
    run._handoff("coordination", kind="schedule")
    run._turn_coordination({"kind": "schedule"})


def on_disk(run):
    return {w["id"]: w["status"] for w in json.loads((Path(run.dir) / "workflows.json").read_text(encoding="utf-8"))}


@pytest.mark.parametrize("stop", STOPS)
def test_p52_a_stop_keeps_an_edit_that_was_made_and_its_count(j2ft, inbox_run, monkeypatch, stop):
    """R7-1: however often the turn stops on the second part, the first part's edit is made once; held again for the same, it is asked about."""
    run, stops = inbox_run, itertools.count(1)

    def decide(i):
        if i == "W-1":
            return [{"field": "atoms.0.goal", "value": f"send the digest, edit {asked.count(i)}"}], "one name", None
        if next(stops) <= 3:
            raise STOPS[stop](j2ft)
        return [], "", None
    _, asked = hold_all(run, monkeypatch, decide)
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2])])
    schedule(run)
    for _ in range(3):
        with pytest.raises(type(STOPS[stop](j2ft))):
            schedule(run)
        assert not run.paused and run.hold_log["W-1"]["edits"] == 1 and not run.hold_log["W-1"]["asked"]
        assert run.workflows[0]["atoms"][0]["goal"] == "send the digest, edit 1" and "edit 1" in (Path(run.dir) / "workflows.json").read_text(encoding="utf-8")
    schedule(run)                                           # taken again: W-1 is held for the very same once more
    assert asked == ["W-1"] + ["W-2"] * 4 and [e["type"] for e in run.events].count("field_edit") == 1
    assert run.paused["handoff"]["wid"] == "W-1" and [w["status"] for w in run.workflows] == ["held", "held"]


@pytest.mark.parametrize("stop", STOPS)
def test_p52_a_stop_after_a_question_was_due_leaves_it_unasked_and_shows_it_next(j2ft, inbox_run, monkeypatch, stop):
    """R7-2: a failed call forgets what was never shown, as a budget stop does: the part is asked about, never parked unasked."""
    run, stops = inbox_run, itertools.count(1)

    def decide(i):
        if i == "W-2" and next(stops) == 1:
            raise STOPS[stop](j2ft)
        return [], "", None
    _, asked = hold_all(run, monkeypatch, decide)
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2])])
    schedule(run)
    with pytest.raises(type(STOPS[stop](j2ft))):
        schedule(run)
    assert not run.paused and not any(m.get("to_user") for m in run.chat)
    schedule(run)
    assert run.paused["handoff"]["wid"] == "W-1" and not left(run) and asked == ["W-1", "W-2"] * 2


@pytest.mark.parametrize("stop", STOPS)
def test_p52_a_part_parked_before_a_stop_is_parked_in_the_file_and_told_once(j2ft, inbox_run, monkeypatch, stop):
    """R7-3: what the Requester was told is in workflows.json when the run ends at the stop."""
    run, late = inbox_run, []

    def decide(i):
        if late and i == "W-2":
            raise STOPS[stop](j2ft)
        return [], "", None
    at, asked = hold_all(run, monkeypatch, decide)
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2])])
    schedule(run)
    schedule(run)
    assert run.paused["handoff"]["wid"] == "W-1"
    answered(run, "Keep it.")
    late.append(1)
    at["field"]["W-2"] = "atoms.0.goal"                     # another field of W-2, so Identity is asked about it again
    with pytest.raises(type(STOPS[stop](j2ft))):
        schedule(run)                                       # W-1 is held after its question: parked; then the stop
    assert left(run) == ["digest_send_record"] and on_disk(run) == {"W-1": "failed", "W-2": "held"}
    late.clear()
    schedule(run)
    assert run.paused["handoff"]["wid"] == "W-2" and left(run) == ["digest_send_record"]
    assert sum("digest send record is not built" in m["text"] for m in run.chat if m.get("to_user")) == 1


def test_p52_a_first_hold_in_turns_that_were_stopped_is_still_a_first_hold(j2ft, inbox_run, monkeypatch):
    """The interrupted turns count no hold, field or state of a part: W-2, held for the first time, is not a repeat after any number."""
    run, stops = inbox_run, itertools.count(1)

    def decide(i):
        if i == "W-1" and next(stops) <= j2ft.HOLD_MAX + 1:
            raise j2ft.llm.BudgetReached(19.9, 20.0, need=0.5)
        return [{"field": "completion_check", "value": f"{NEW_CHECK}, decided"}], "one name", None
    at, asked = hold_all(run, monkeypatch, decide)
    run._agree([digest_row()])
    schedule(run)
    run._agree([digest_row(id="b", name="b", covers=[2])])
    at["order"] = lambda holds: sorted(holds, key=lambda x: x["id"], reverse=True)      # W-2 is logged before the stop on W-1
    for _ in range(j2ft.HOLD_MAX + 1):
        with pytest.raises(j2ft.llm.BudgetReached):
            schedule(run)
        assert list(run.hold_log) == ["W-1"] and run.hold_log["W-1"]["n"] == 1
    at["field"]["W-2"] = "atoms.0.goal"                     # no field or check in common with the stopped turns
    run.workflows[1]["purpose"] = "other words"
    schedule(run)
    assert "W-2" not in asked and run.hold_log["W-2"]["n"] == 1 and run.workflows[0]["completion_check"].endswith("decided")


@pytest.mark.parametrize("same", ["field", "words"])
def test_p52_a_stopped_turn_leaves_no_field_or_state_of_a_part_held_before(j2ft, inbox_run, monkeypatch, same):
    """R8-3: W-2 was held before the stopped turn, then held in it for another field and in other words. Held next with only that field,
    or only those words, in common with the stopped turn, it is no repeat."""
    run, stops = inbox_run, itertools.count(1)

    def decide(i):
        if i == "W-1" and next(stops) == 1:
            raise j2ft.llm.BudgetReached(19.9, 20.0, need=0.5)
        return [{"field": "completion_check", "value": f"{NEW_CHECK}, decided"}], "one name", None
    at, asked = hold_all(run, monkeypatch, decide)
    at["order"] = lambda holds: sorted(holds, key=lambda x: x["id"], reverse=True)      # W-2 is logged before the stop on W-1
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2])])
    schedule(run)
    before = copy.deepcopy(run.hold_log["W-2"])
    at["field"]["W-2"], run.workflows[1]["purpose"] = "atoms.0.goal", "words of the stopped turn"
    with pytest.raises(j2ft.llm.BudgetReached):
        schedule(run)
    assert run.hold_log["W-2"] == before and "W-2" not in asked
    if same == "field":
        run.workflows[1]["purpose"] = "words after it"
    else:
        at["field"]["W-2"] = "atoms.0.expected_output"
    schedule(run)
    assert "W-2" not in asked and run.hold_log["W-2"]["n"] == 2


def test_p52_a_first_hold_on_another_field_after_an_edit_goes_back_to_adaptation(inbox_run, monkeypatch):
    """R1-5: an edit of one problem says nothing about the next one, and no hold is lifted."""
    run = inbox_run
    agents = Agents(run, monkeypatch, coordination=holder(run, when=lambda w: True), identity=identity(use=True))
    run._agree([digest_row(OLD_CHECK)])
    run._turn_coordination({"kind": "schedule"})
    run._agree([digest_row(OLD_CHECK, id="v2", goal_gap="other", replaces=["W-1"])])
    run._turn_coordination({"kind": "schedule"})            # the repeat: edited
    assert run.workflows[-1]["completion_check"] == NEW_CHECK and run.turn == "coordination"
    agents.reply["coordination"] = holder(run, when=lambda w: True, field="envelope.stop_loss", check="atoms.0.how.steps")
    run._turn_coordination({"kind": "schedule"})
    assert run.workflows[-1]["status"] == "held" and agents.count("identity") == 1 and not run.paused and not left(run)
    assert run.turn in ("adaptation", "audit")


def test_p52_a_line_held_for_a_new_field_every_time_is_bounded(inbox_run, monkeypatch):
    """No label repeats, so the count decides: HOLD_MAX holds, HOLD_EDITS edits, one question, then it is left."""
    run, n = inbox_run, itertools.count()
    agents = Agents(run, monkeypatch, identity=lambda fmt, task: identity(
        {"field": "purpose", "value": f"purpose {next(n)}"})(fmt, task))
    fields = itertools.cycle(["completion_check", "purpose", "envelope.stop_loss", "atoms.0.goal", "atoms.0.how.steps"])

    def coordination(fmt, task):
        return holder(run, edit=False, when=lambda w: True, field=next(fields) if '"problems"' in fmt else "", check="")(fmt, task)
    agents.reply["coordination"] = coordination
    run._agree([digest_row()])
    for _ in range(4):      # a line held in four cycles, its labels never the same
        run.hold_bounces = 0
        if run.turn == "adaptation":
            run._agree([digest_row(id="v", goal_gap=str(_), completion_check=f"take {_}", replaces=[run.workflows[-1]["id"]])])
        run._turn_coordination({"kind": "schedule"})
    assert not run.paused and agents.count("identity") == 0
    for _ in range(12):
        if run.paused or run.turn == "audit":
            break
        run.hold_bounces = 0
        if run.turn == "adaptation":
            run._agree([digest_row(id="w", goal_gap=f"w{_}", completion_check=f"retake {_}", replaces=[run.workflows[-1]["id"]])])
        else:
            run._turn_coordination({"kind": "schedule"})
    assert run.paused and agents.count("identity") <= 2, (run.turn, agents.calls)


def test_p52_a_path_that_names_no_field_of_the_workflow_is_no_problem_named(inbox_run, monkeypatch):
    run = inbox_run
    Agents(run, monkeypatch, coordination=holder(run, when=lambda w: True, field="atoms.7.goal"))
    run._agree([digest_row()])
    assert run._hold_problems({"W-1": "x"}, {"W-1": []}) == []


def test_p52_a_held_edit_that_fails_the_atom_check_is_not_made(inbox_run, monkeypatch):
    run = inbox_run
    run._agree([digest_row()])
    w = run.workflows[0]
    monkeypatch.setattr(run, "_atom_problems", lambda row, pool=(): ["bad goal"] if row["atoms"][0]["goal"] == "g" else [])
    assert run._edit_held(w, [{"field": "atoms.0.goal", "value": "g"}]) == [] and w["atoms"][0]["goal"] == "send the digest"
    assert run._edit_held(w, [{"field": "atoms.0.goal", "value": "h"}]) and w["atoms"][0]["goal"] == "h"


def test_p52_the_answer_to_a_held_parts_question_is_edited_in(inbox_run, monkeypatch):
    run = inbox_run
    agents = held_twice(run, monkeypatch)
    agents.reply["identity"] = identity({"field": "completion_check", "value": "as the Requester said"})
    answered(run, "use that")
    assert run.workflows[-1]["completion_check"] == "as the Requester said" and run.workflows[-1]["status"] == "registered"
    assert run.hold_log[run._first_of(run.workflows[-1]["id"])]["answer"] == "use that"


def test_p52_a_settle_about_a_workflow_that_is_gone_goes_on(inbox_run):
    run = inbox_run
    run._identity_settle({"kind": "settle", "wid": "W-9", "answer": "x", "asked": []})
    assert run.turn == "coordination"


# what is left unbuilt is reported at every ending
def ending(run, j2, **audit):
    run.sites = ["x"]
    run.audits = [{"output": FT, "version": 1, "rubric": [], "conditions": [], "cycle": 1, "all_pass": False, "mechanical": {"available": True},
                   "results": [{"id": f"F-{i}", "item": i, "criterion": c, "pass": i != 1, "verdict": "PASS" if i != 1 else "FAIL", "note": ""}
                               for i, c in enumerate(run.goal["done_when"], 1)], **audit}]


LINE = "digest send record is not built: two names disagree"


def parked_run(run, **kw):
    run._agree([digest_row(**kw)])
    run._park(run.workflows[0], "two names disagree")
    return run


def test_p52_a_run_whose_only_gap_is_unbuilt_work_ends_with_it_named(j2ft, inbox_run, monkeypatch):
    run = parked_run(inbox_run)
    ending(run, j2ft)
    mailed = []
    monkeypatch.setattr(run, "_milestone", lambda r: mailed.append(r))
    run._identity_audit({})
    assert run.outcome.startswith("Done with open items: ") and LINE in run.outcome and run.turn is None and not run.paused
    said = next(m["text"] for m in reversed(run.chat) if m.get("done"))
    assert f"Still open: {LINE}" in said and said.count(LINE) == 1 and not mailed      # no "goal reached" email


def test_p52_every_other_ending_names_it_too(j2ft, inbox_run):
    run = parked_run(inbox_run)
    assert LINE in run._ship_outcome("on an owner override")      # nothing built at all
    ending(run, j2ft)
    assert LINE in run._ship_outcome("on an owner override")
    run.audits[0]["results"] = [{**r, "pass": True, "verdict": "PASS"} for r in run.audits[0]["results"]]
    assert run._ship_outcome("x").startswith("Done with open items") and LINE in run._ship_outcome("x")
    run._goal_done({"to_requester": "All done."})
    assert run.outcome.startswith("Done with open items") and run.chat[-1]["text"].endswith(f"All done. {LINE}.")
    run.docset = []
    run._stages_finished()
    assert LINE in run.chat[-1]["text"]


def test_p52_work_built_before_it_was_left_does_not_hide_it(j2ft, inbox_run, monkeypatch):
    """R2-1: another workflow, done before, covers the same item."""
    run = inbox_run
    run._agree([digest_row(id="x", name="x")])
    run.workflows[0]["status"] = "done"
    run._agree([digest_row(fixes=["F-1"], parts=["agent_file", "fix"])])
    run._park(run.workflows[1], "two names disagree")
    ending(run, j2ft)
    run.audits[0]["results"] = [{**r, "pass": True, "verdict": "PASS"} for r in run.audits[0]["results"]]
    run._goal_done({"to_requester": "x"})
    assert LINE in run.outcome and run.outcome.startswith("Done with open items")


def test_p52_a_part_no_item_names_is_in_the_limit_questions_list(inbox_run):
    run = parked_run(inbox_run, covers=[], fixes=["F-1"], parts=["fix"])
    assert "digest send record (not built yet)" in run._open_list(None, [])
    assert run._parked_lines() == [LINE]


def test_p52_a_follow_up_run_still_knows_what_was_left_unbuilt(inbox_run, j2ft, tmp_path):
    """R2-4: the record is the row, so a run that reads workflows.json reports it, and the Requester's message takes it up again."""
    run = parked_run(inbox_run)
    follow = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261128-100000-0001")
    follow._apply_output(FT)
    run.save("workflows.json", run.workflows)
    follow.goal, follow.workflows = run.goal, json.loads((Path(run.dir) / "workflows.json").read_text())
    assert follow._parked_lines() == [LINE] and not follow._register([digest_row(id="v2", replaces=["W-1"])])[0]
    follow.post("user", "try again")
    follow.feedback = "try again"
    follow._dispatch_turn = lambda: setattr(follow, "turn", None)
    follow._run()
    assert follow.reopened == {"W-1"} and follow._register([digest_row(id="v2", replaces=["W-1"])])[0]


@pytest.mark.parametrize("outcome, start", [("Done: the thing is ready.", "Done with open items: "), ("Stopped: nothing.", "Stopped: nothing. "),
                                            ("Done with open items: a.", "Done with open items: a. ")])
def test_p52_the_net_at_the_end_of_a_run_adds_what_an_ending_forgot(inbox_run, monkeypatch, outcome, start):
    run = parked_run(inbox_run)

    def turn():
        run.outcome, run.turn = outcome, None
    monkeypatch.setattr(run, "_dispatch_turn", turn)
    run.post("user", "go on")
    run._run()
    assert run.outcome.startswith(start) and run.outcome.count(LINE) == 1


def test_p52_work_taken_up_again_after_the_requester_spoke_is_no_longer_unbuilt(inbox_run):
    """Only the Requester's own word about the work takes it up again: their message or "keep going", never another answer (R2-5)."""
    run = parked_run(inbox_run)
    for by in ({"replaces": ["W-1"], "covers": [2]}, {"replaces": [], "covers": [1]}, {"covers": [2], "dependencies": ["W-1"]}):
        assert run._register([digest_row(id="v2", name="v2", **by)])[0] == [] and run.rejections[-1]["key"] == ["parked"], by
    run.decisions.append({"kind": "info", "asked": ["the time?"], "answer": "nine", "picked": "nine"})
    assert run._register([digest_row(id="v2", name="v2")])[0] == []
    assert run._register([digest_row(id="more", name="more", covers=[1, 2], parts=["agent_file"] * 2)])[0], "R2-11: it covers more than what was left"
    run.workflows.pop()
    run._reopen()
    assert run._register([digest_row(id="v2", name="v2")])[0] and run.workflows[0]["superseded_by"] == run.workflows[-1]["id"]
    assert not run._parked_items() and run._first_of(run.workflows[-1]["id"]) == "W-1"
    for status, line in (("registered", [LINE]), ("failed", [LINE]), ("unfunded", [LINE]), ("done", []),      # R3-4: until it is built
                         ("held", ["v2 is not built: it was on hold and the team did not settle why"])):
        run.workflows[-1]["status"] = status
        assert run._parked_lines() == line, status


def test_p52_a_fix_taken_up_again_and_built_is_no_longer_listed(inbox_run):
    """R3-3: a fix names what it revises, and still ends the line of the fix that was left."""
    run = inbox_run
    run._agree([digest_row(id="x", name="x")])
    run.workflows[0]["status"] = "done"
    run.sections["W-1"] = {"owner": "W-1", "workflow": "x"}      # built, so a fix takes its section and stays a revision
    fix = lambda **kw: digest_row(**{"covers": [1], "fixes": ["F-1"], "parts": ["fix"], "revises": "W-1", **kw})
    run._agree([fix()])
    run._park(run.workflows[1], "two names disagree")
    run._reopen()
    run._agree([fix(id="v2", name="v2")])
    assert run.workflows[2]["revises"] == "W-1"
    assert run.workflows[1]["superseded_by"] == run.workflows[2]["id"] and run.workflows[0]["status"] == "done"
    run.workflows[2]["status"] = "done"
    assert run._parked_lines() == []


def test_p52_a_rejected_part_left_unbuilt_hides_no_other_work(inbox_run, tmp_path, monkeypatch):
    """R3-2: the same work is refused; a corrected proposal is the validator's to judge, and ends the line."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    Agents(run, monkeypatch, identity=identity())
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    answered(run, "Option 1")
    assert left(run) == ["agent_test_suite"]
    right = suite_row(real, keys)
    right["real_run"]["reads"] = []
    run._agree([right])
    assert [w["status"] for w in run.workflows] == ["superseded", "registered"]


def test_p52_the_same_work_is_the_same_before_and_after_the_validator_tagged_it(j2ft, inbox_run):
    raw = digest_row()
    raw["atoms"][0]["expected_output"].append({"text": "a second file", "kind": "file", "target": "b.py"})
    seen = copy.deepcopy(raw)
    seen["atoms"] = j2ft.normalise_checks([j2ft.cover_expected(a) for a in seen["atoms"]])
    assert seen != raw and inbox_run._same_work(raw) == inbox_run._same_work(seen)


def test_p52_a_part_left_unbuilt_never_blocks_a_fix_of_what_is_built(inbox_run):
    run = inbox_run
    run._agree([digest_row(id="x", name="x")])
    run.workflows[0]["status"] = "done"
    fix = lambda **kw: digest_row(**{"fixes": ["F-1"], "parts": ["fix"], "revises": "W-1", **kw})
    run._agree([fix()])
    run._park(run.workflows[1], "two names disagree")
    assert run._register([fix(id="other", name="other", completion_check="another fix")])[0]


def test_p52_a_name_another_waiting_workflow_answers_parks_nobody(inbox_run):
    run = inbox_run
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2], dependencies=["digest_send_record"])])
    run._park_row("digest_send_record", digest_row(covers=[3]))
    assert [w["status"] for w in run.workflows] == ["registered", "registered", "failed"]
    run._park_row("digest_send_record", digest_row(covers=[3]))
    assert len(run.workflows) == 3      # one row for a line of work


def test_p52_held_work_of_an_earlier_stage_is_listed(inbox_run):
    """R3-5."""
    run = inbox_run
    run._agree([digest_row()])
    run.workflows[0]["status"] = "held"
    run.past_workflows, run.workflows = run.workflows, []
    assert run._parked_lines() == ["digest send record is not built: it was on hold and the team did not settle why"]


@pytest.mark.parametrize("row", [{}, {"atoms": 3, "outputs": None, "completion_check": None, "goal_gap": ""}, {"covers": ["x"], "id": "i" * 90},
                                 {"name": "n" * 300, "atoms": [], "outputs": ["o" * 900], "completion_check": "c" * 9000}])
def test_p52_the_row_of_a_rejected_part_is_a_valid_record(inbox_run, row):
    """R3-6: code's own words, whatever the proposal said."""
    from sutra_app.library.records import check_record
    run = inbox_run
    run.cycle = 1
    run._park_row(row.get("name") or "p", {**digest_row(), **row})
    check_record("workflows.json", run.workflows)           # raises RecordRejected on a row the library refuses
    assert run._parked_lines() and run.spent == 0


@pytest.mark.parametrize("answer", ["No, never read {keys}", "yes, {keys} is fine", "Option 1", "use {keys}/sub instead"])
def test_p52_only_the_option_that_allows_a_folder_allows_it(inbox_run, tmp_path, monkeypatch, answer):
    """R3-1: the Requester's words may name the folder they refuse; naming it is no permission for it, now or in a follow-up."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    Agents(run, monkeypatch, identity=identity())
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    said = answer.format(keys=keys)
    run.post("user", said)                                   # as _run has it: in the chat the naming rule reads
    answered(run, said)
    if run.paused:                                           # typed: asked once more, and typed again
        run.post("user", said)
        answered(run, said)
    assert not run.paused and not [w for w in run.workflows if w["status"] == "registered"] and left(run) == ["agent_test_suite"]
    (Path(keys) / "sub").mkdir()
    for reads in ([keys], [str(Path(keys) / "sub")], [str(tmp_path)]):
        row = suite_row(real, keys)
        row["real_run"]["reads"] = reads
        run.request += f" {keys} {keys}/sub {tmp_path}"      # named everywhere, and still not allowed
        assert not run._register([{**row, "completion_check": str(reads)}])[0] and run.rejections[-1]["key"][:2] == ["real_run", "reads"], reads
    run.decisions = json.loads(json.dumps(run.decisions))    # as a follow-up run reads them back
    sub, link = str(Path(keys) / "sub"), tmp_path / "link"
    link.symlink_to(keys)
    assert run._denied({"reads": [keys, str(link)]}) == [("reads", keys, keys), ("reads", str(link), keys)]
    assert run._denied({"folder": str(tmp_path), "reads": [real]}) == [("folder", str(tmp_path), keys)]      # one that holds it, never a sibling
    run.decisions.append({"answer": "Option 2", "allowed": [keys]})
    assert run._denied({"reads": [keys, sub]}) == []
    run.decisions.append({"answer": "Option 1", "denied": [keys]})      # the latest answer stands
    run.decisions.append({"answer": "Option 2", "allowed": [sub]})
    assert run._denied({"reads": [keys, sub]}) == [("reads", keys, keys)]
    run.decisions.append({"answer": "Option 2", "allowed": [str(tmp_path)]})      # a folder that holds it allows it too
    assert run._denied({"reads": [keys]}) == []


def test_p52_a_secret_file_in_a_refused_folder_is_allowed_by_the_requesters_own_words_not_by_the_refusal(inbox_run, tmp_path):
    """R4-1."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    token = Path(keys) / "token.txt"
    token.write_text("made-up")
    said = f"No, never touch {token}"
    run.post("user", said)
    run.decisions.append({"kind": "question", "answer": said, "denied": [keys]})
    rr = {"folder": real, "reads": [], "secret_files": {"TOKEN_FILE": str(token)}}
    run.goal["rules"] = [f"Never read {token}"]             # R5-1: the charter's copy of the refusal names it, and is not their word for it
    assert run._denied(rr) == [("secret_files", str(token), keys)]
    row = suite_row(real, keys)
    row["real_run"] |= {"reads": [], "secret_files": {"TOKEN_FILE": str(token)}}
    assert not run._register([row])[0] and run.rejections[-1]["key"] == ["real_run", "secret_files"]
    assert run.unnamed["agent_test_suite"] == [str(token)]
    run.post("user", f"Use the token in {token}")           # their own words, not the answer that refused
    assert run._denied(rr) == [] and run._denied({"secret_files": "x", "reads": "y", "folder": None}) == []


def test_p52_a_case_variant_of_a_refused_folder_is_that_folder(j2ft, inbox_run, tmp_path):
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    run.decisions.append({"answer": "Option 1", "denied": [keys]})
    other = str(tmp_path / "KEYS")
    if os.path.exists(other):                                # a disk that ignores case (macOS, Windows)
        assert run._denied({"reads": [other]}) == [("reads", other, keys)]
    gone = str(tmp_path / "gone")
    assert j2ft.same_or_inside(gone + "/x", gone) and not j2ft.same_or_inside(real, gone) and not j2ft.same_or_inside(keys, real)


def test_p52_a_refused_folder_is_asked_about_once_more_after_the_requesters_own_message(inbox_run, tmp_path, monkeypatch):
    """R4-2: a no ends only by picking Yes, and the question comes back once after the Requester speaks; never on its own."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    Agents(run, monkeypatch, identity=identity(), adaptation=adaptation(run, suite_row(real, keys)))
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    answered(run, "Option 1")
    assert left(run) and not run.paused
    for _ in range(2):
        run._agree([suite_row(real, keys)])
        assert not run.paused, "not before the Requester speaks"
    run._reopen()
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    q = run.paused["questions"][0]
    assert q["question"].startswith(f"The one real run of agent test suite would use {keys}, which you have not allowed. May it?")
    answered(run, "Option 1")
    run.rejects_asked = set()
    for _ in range(3):
        run._agree([suite_row(real, keys)])
        assert not run.paused, "once for each time the Requester speaks"
    run._reopen()
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    answered(run, "Option 2")
    assert [w["status"] for w in run.workflows] == ["superseded", "registered"] and run.workflows[1]["real_run"]["reads"] == [keys]


def test_p52_a_typed_yes_is_asked_for_a_pick_and_the_pick_decides(inbox_run, tmp_path, monkeypatch):
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    Agents(run, monkeypatch, identity=identity())
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    answered(run, "Yes, please")
    assert run.paused["handoff"]["reasked"] and not run.workflows
    answered(run, "Option 2")
    assert run.workflows[0]["real_run"]["reads"] == [keys]


def test_p52_a_folder_that_holds_a_refused_one_stays_refused_and_the_report_says_which_and_how_to_allow_it(inbox_run, tmp_path, monkeypatch):
    """The founder's choice: a refusal holds even when the brief names the parent."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    monkeypatch.setenv("HOME", str(tmp_path))
    sub = Path(real) / "private"
    sub.mkdir()
    agents = Agents(run, monkeypatch, identity=identity(plain="something vague"))
    run._agree([suite_row(real, str(sub))])
    run._agree([suite_row(real, str(sub))])
    answered(run, "Option 1")                               # the row still holds the folder the brief names, which holds the refused one
    run._agree([suite_row(real, str(sub))])
    run._agree([suite_row(real, str(sub))])
    line = run._parked_lines()[0]
    assert line == ("agent test suite is not built: its one real run needs ~/demo and ~/demo/private, and you did not allow ~/demo/private: "
                    "to allow it, send a message saying so and pick Yes on the folder question")
    right = suite_row(real, str(sub))
    right["real_run"]["reads"] = []                          # without the read it still runs in the folder that holds it
    run._agree([right])
    run._agree([right])
    assert not run.paused, "not asked again before the Requester speaks"
    assert run._parked_lines() == [line.replace("~/demo and ~/demo/private", "~/demo", 1)] and len(run.workflows) == 1
    run._reopen()
    run._agree([right])
    run._agree([right])
    assert "~/demo, which you have not allowed (you did not allow ~/demo/private). May it?" in run.paused["questions"][0]["question"]
    answered(run, "Option 2")
    assert run.workflows[-1]["status"] == "registered" and agents.count("identity") and run._parked_lines()
    run.workflows[-1]["status"] = "done"
    assert run._parked_lines() == []


def test_p52_a_corrected_real_run_under_a_new_name_takes_the_left_ones_place(inbox_run, tmp_path, monkeypatch):
    """R4-3: the row of a rejected part counts its real run's items, so the new workflow's count too."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    Agents(run, monkeypatch, identity=identity())
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    answered(run, "Option 1")
    right = suite_row(real, keys) | {"name": "the_suite", "id": "the_suite"}
    right["real_run"]["reads"] = []
    run._agree([right])
    assert [w["status"] for w in run.workflows] == ["superseded", "registered"] and run._real_run_pending() and not run._parked_items()
    run.workflows[1]["status"] = "done"
    assert run._parked_lines() == []


def test_p52_an_item_a_live_real_run_checks_is_not_blocked_by_work_left_unbuilt(inbox_run):
    run = inbox_run
    run._agree([digest_row(id="a", name="a", covers=[3]), digest_row(id="b", name="b", covers=[2])])
    run._park(run.workflows[0], "two names disagree")
    assert set(run._parked_items()) == {run.goal["done_when"][2]}
    run.workflows[1]["real_run"] = {"checks": [3]}
    assert run._parked_items() == {}


def test_p52_a_fix_supersedes_no_ordinary_waiting_work(inbox_run):
    run = inbox_run
    run._agree([digest_row(id="x", name="x")])
    run.workflows[0]["status"] = "done"
    run.sections["W-1"] = {"owner": "W-1", "workflow": "x"}
    run._agree([digest_row(id="b", name="b", covers=[2])])
    run._agree([digest_row(covers=[1], fixes=["F-1"], parts=["fix"], revises="W-1", replaces=["W-2"])])
    assert run.workflows[2]["revises"] == "W-1" and run.workflows[1]["status"] == "registered"


def test_p52_a_record_whose_replacements_go_in_a_circle_still_ends(inbox_run):
    run = parked_run(inbox_run)
    run.workflows[0].update(status="superseded", superseded_by="W-1")
    assert run._parked_lines() == [LINE]


def test_p52_an_earlier_stages_unbuilt_work_is_listed_and_a_built_item_is_not_blocked(inbox_run):
    run = inbox_run
    run._agree([digest_row(id="x", name="x")])
    run.workflows[0]["status"] = "done"
    run._agree([digest_row(fixes=["F-1"], parts=["agent_file", "fix"])])
    run._park(run.workflows[1], "two names disagree")
    assert run._parked_items() == {} and run._parked_lines() == [LINE]
    run.past_workflows, run.workflows = run.workflows, []
    assert run._parked_lines() == [LINE]


def test_p52_a_problem_identity_already_edited_is_asked_about_not_edited_again(inbox_run, monkeypatch):
    run, n = inbox_run, itertools.count()
    agents = Agents(run, monkeypatch, coordination=holder(run, edit=False, when=lambda w: True),
                    identity=lambda fmt, task: identity({"field": "purpose", "value": f"p{next(n)}"})(fmt, task))
    run._agree([digest_row()])
    for _ in range(3):
        run._handoff("coordination", kind="schedule")
        run._turn_coordination({"kind": "schedule"})
    assert agents.count("identity") == 1 and run.paused


def test_p52_a_proposal_that_also_replaces_other_work_is_not_the_held_work(inbox_run):
    run = inbox_run
    run._drop_identical([digest_row()])
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2])])
    run.workflows[0]["status"] = run.workflows[1]["status"] = "held"
    row = digest_row(id="v2", replaces=["W-1", "W-2"])
    assert run._drop_identical([row])[0] == [row]


def test_p52_keep_going_takes_up_what_was_left_unbuilt(inbox_run, monkeypatch):
    run = parked_run(inbox_run)
    monkeypatch.setattr(run, "call", lambda *a, **k: {"to_requester": "", "to_agents": "", "decision": "continue"})
    run.sites, run.last_limit = ["x"], {"state": None, "decision": None}
    run.decisions.append({"kind": "limit", "asked": ["?"], "answer": "Option 1"})
    q = [{"question": "?", "options": ["Keep going", "Finish as it is"]}]
    run._identity_hears_requester({"kind": "requester_answered", "limit": "x", "choices": ["continue", "ship"], "answer": "Option 2", "asked": q})
    assert not run.reopened
    run._identity_hears_requester({"kind": "requester_answered", "limit": "x", "choices": ["continue", "ship"], "answer": "Option 1", "asked": q})
    assert run.reopened == {"W-1"}


def test_p52_a_real_run_left_unbuilt_is_not_waited_for_and_is_reported(inbox_run, tmp_path):
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    row = suite_row(real, keys)
    row["real_run"]["reads"] = []
    run._agree([row])
    assert run._real_run_pending()
    run._park(run.workflows[0], "x")
    assert not run._real_run_pending() and run._left_items(run.workflows[0]) == run.goal["done_when"][1:3]
    assert set(run._blocked_items()) == set(run.goal["done_when"][1:3])


# Decide for me answers only a detail
@pytest.mark.parametrize("about, answers", [("detail", True), ("access", False), ("risk", False), ("money", False), ("scope", False),
                                            ("outward", False), ("data", False), (None, True)])
def test_p52_decide_for_me_answers_only_a_detail(inbox_run, about, answers):
    run = inbox_run
    run.auto = True
    run._ask_user("One thing.", [{"question": "Which?", "options": ["A", "B"], **({"about": about} if about else {})}], "question")
    assert (run._auto_pick() is not None) is answers and run.snapshot()["paused"]["auto_waits"] is not answers
    assert all("about" not in q for q in run.paused["questions"])      # the field is for code, the question's shape stays


def test_p52_a_real_models_question_that_does_not_say_what_it_is_about_waits(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.auto = True
    monkeypatch.setattr(j2ft.llm, "MOCK", False)
    run._ask_user("One thing.", [{"question": "Which?", "options": ["A", "B"]}], "question")
    assert run.paused["about"] == ["unsaid"] and run._auto_pick() is None


def test_p52_identitys_settle_question_that_does_not_say_what_it_is_about_is_a_risk(inbox_run, monkeypatch):
    run = inbox_run
    Agents(run, monkeypatch, identity=identity(q={"question": "Which?", "options": ["A", "B"]}))
    assert run._decide_edit("x", {"completion_check": "a"}, ("completion_check",), "p")[2]["about"] == "risk"


def test_p52_agents_are_asked_what_a_question_is_about_only_while_decide_for_me_is_on(j2ft, inbox_run, monkeypatch):
    run, seen = inbox_run, []
    monkeypatch.setattr(run, "call", lambda fn, fmt, *a, **k: seen.append(fmt) or {"say": "x", "answer": "y", "user_question": None})
    for run.auto in (False, True):
        run._identity_question({"frm": "adaptation", "question": "q"})
    assert [j2ft.ABOUT_FMT in f for f in seen] == [False, True]
    assert j2ft.clean_questions([{"question": "q", "about": "money"}])[0]["about"] == "money"
    assert "about" not in j2ft.clean_questions([{"question": "q", "about": "whatever"}])[0]


@pytest.mark.parametrize("field, check", [("envelope.stop_loss", "atoms.0.how.steps"), ("completion_check", "atoms.0.how.steps")])
def test_p52_a_hold_for_another_field_or_check_is_not_a_repeat(inbox_run, monkeypatch, field, check):
    run = inbox_run
    agents = Agents(run, monkeypatch, coordination=holder(run, when=lambda w: True))
    run._agree([digest_row()])
    run._turn_coordination({"kind": "schedule"})
    run._agree([digest_row(id="v2", goal_gap="other", replaces=["W-1"])])
    agents.reply["coordination"] = holder(run, when=lambda w: True, field=field, check=check)
    run._turn_coordination({"kind": "schedule"})
    assert not [e for e in run.events if e["type"] in ("field_edit", "repeat")] and run.turn in ("audit", "adaptation")


def test_p52_a_hold_waiting_for_other_work_is_never_a_repeat(inbox_run, monkeypatch):
    run = inbox_run
    agents = Agents(run, monkeypatch, coordination=holder(run, when=lambda w: True))
    run._agree([digest_row(), digest_row(id="later", name="later", covers=[2], dependencies=["digest_send_record"])])
    run._turn_coordination({"kind": "schedule"})
    assert "YOU HOLD W-1, and" in agents.calls[-1][1]
    run._settle_holds({"W-2": "waits"}, {"W-2": ["W-1"]}, [])
    run._settle_holds({"W-2": "waits"}, {"W-2": ["W-1"]}, [])
    assert "W-2" not in run.hold_log and not run.paused


def test_p52_the_same_workflow_held_again_unchanged_is_a_repeat_whatever_is_named(inbox_run, monkeypatch):
    run = inbox_run
    agents = Agents(run, monkeypatch, coordination=holder(run, when=lambda w: True, field="no.such.field"), identity=identity(why="undecided"))
    run._agree([digest_row()])
    for _ in range(2):
        run._handoff("coordination", kind="schedule")
        run._turn_coordination({"kind": "schedule"})
    assert agents.count("identity") == 1 and run.paused


def test_p52_a_hold_settled_by_an_edit_is_no_longer_a_reason(inbox_run, monkeypatch):
    run = inbox_run
    Agents(run, monkeypatch, coordination=holder(run, edit=True, when=lambda w: w["completion_check"] == OLD_CHECK), identity=identity(use=True))
    run._agree([digest_row(OLD_CHECK)])
    run._turn_coordination({"kind": "schedule"})
    assert "held_because" in run._late_context(digest_row(replaces=["W-1"]))
    run._turn_coordination({"kind": "schedule"})
    assert run.workflows[0]["completion_check"] == NEW_CHECK and "held_because" not in run._late_context(digest_row(replaces=["W-1"]))


def test_p52_adaptation_is_told_what_is_left_unbuilt(inbox_run, monkeypatch):
    run = inbox_run
    agents = Agents(run, monkeypatch, adaptation=adaptation(run, digest_row(id="c", name="c", covers=[3])))
    run._turn_adaptation({"kind": "propose", "why": "x"})
    parked_run(run)
    run._turn_adaptation({"kind": "propose", "why": "x"})
    assert "LEFT UNBUILT" not in agents.calls[0][1] and "W-1 digest_send_record: two names disagree" in agents.calls[-1][1]
    run._reopen()
    assert run._parked_note() == ""
    run.reopened = set()
    run.goal["item_checks"] = {}
    assert run._blocked_items() == [run.goal["done_when"][0]] and "two names disagree" in "".join(run._open_items())


def test_p52_identical_work_is_not_resubmitted(inbox_run, tmp_path, monkeypatch):
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    agents = Agents(run, monkeypatch, identity=identity({"field": "real_run.reads", "value": []}))
    row = suite_row(real, keys)
    keep, same, _ = run._drop_identical([row])
    assert keep == [row] and not same                       # the first time it is new
    run._agree([row])
    keep, same, _ = run._drop_identical([{**suite_row(real, keys), "id": "v2", "name": "renamed"}])
    assert not same and keep[0]["real_run"]["reads"] == [] and agents.count("identity") == 1      # Identity's edit goes on instead
    run.decisions.append({"kind": "info", "asked": ["?"], "answer": f"read {keys}"})
    again = suite_row(real, keys)
    assert run._drop_identical([again])[0] == [again] and agents.count("identity") == 1      # something changed since: it may be right now


@pytest.mark.parametrize("names", [("a",), ("a", "b")])
def test_p52_a_new_audit_alone_never_resubmits_refused_work(inbox_run, monkeypatch, names):
    """Audit, the same refused fix, audit again, nothing built: each line of work reaches the validator once, then Identity; also when
    two lines take turns, which the validator's own repeat rule (two in a row) never sees."""
    run, seen = inbox_run, []
    agents = Agents(run, monkeypatch, identity=identity())
    row = lambda n: digest_row("", id=n, name=n, covers=[1 + names.index(n)])
    for i in range(8):
        run.audits.append({"cycle": i + 1, "version": 1, "results": [], "extra_issues": [{"id": f"F-{9 + i}", "verdict": "FAIL", "criterion": f"new {i}"}]})
        n = names[i % len(names)]
        agents.reply["adaptation"] = adaptation(run, row(n))
        run._turn_adaptation({"kind": "propose", "why": "x"})
        if run.turn == "priority":
            seen.append(n)
            run._agree(run.handoff["table"])
    assert seen == list(names) and len(run.rejections) == len(names) and not run.workflows, seen
    assert agents.count("identity") == 8 - len(names)


def test_p52_changed_work_is_never_called_identical(inbox_run, tmp_path, monkeypatch):
    """R1-1: what the validator and the judge read is compared, and the rest of the proposal where the refusal read the rest."""
    run = inbox_run
    Agents(run, monkeypatch, identity=identity())
    for change in ({"replaces": ["W-1"]}, {"goal_gap": "now given"}):
        run._drop_identical([digest_row("", goal_gap="")])
        run._agree([digest_row("", goal_gap="")])
        run.repeat_rejected, run.last_rejected = [], []
        row = digest_row("", goal_gap="") | change
        assert run._drop_identical([row])[0] == [row], change
    dep = lambda: digest_row(dependencies=["prep"])
    run._drop_identical([dep()])
    run._agree([dep()])
    assert run.rejections[-1]["key"] == ["dependencies"] and run._drop_identical([dep()])[1] == ["digest_send_record"]
    both = [digest_row(id="prep", name="prep", covers=[2]), dep()]
    assert run._drop_identical(both)[0] == both


def adaptation(run, *rows):
    return lambda fmt, task: {"say": "@Priority again", "act": "PROPOSE", "next": "Priority", "left_out": [], "workflows": copy.deepcopy(list(rows))}


def test_p52_the_adaptation_turn_does_not_resubmit_held_work(inbox_run, monkeypatch):
    run = inbox_run
    agents = Agents(run, monkeypatch, coordination=holder(run, when=lambda w: True), adaptation=adaptation(run, digest_row()))
    run._turn_adaptation({"kind": "propose", "why": "x"})
    run._agree(run.handoff["table"])
    run._turn_coordination({"kind": "schedule"})
    agents.reply["adaptation"] = adaptation(run, digest_row(id="v2", replaces=["W-1"]))
    run._turn_adaptation({"kind": "propose", "why": "x"})
    assert run.turn == "coordination" and [w["id"] for w in run.workflows] == ["W-1"]      # never at Priority again
    agents.reply["identity"] = identity(use=True)
    run._turn_coordination({"kind": "schedule"})            # the same workflow held again, unchanged: a repeat
    assert [e for e in run.events if e["type"] == "repeat" and e["agent"] == "coordination"]


def test_p52_a_question_about_resubmitted_work_is_asked_in_the_turn_and_goes_to_priority_after_the_answer(inbox_run, tmp_path, monkeypatch):
    """R1-2: a proposal Priority has not seen is never registered from the Requester's answer."""
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    agents = Agents(run, monkeypatch, identity=identity(), adaptation=adaptation(run, suite_row(real, keys)))
    run._turn_adaptation({"kind": "propose", "why": "x"})
    run._agree(run.handoff["table"])
    run._turn_adaptation({"kind": "propose", "why": "x"})
    assert run.paused["about"] == ["access"] and run.turn is None
    agents.reply["identity"] = identity(NO_READS)
    answered(run, "Option 1")
    assert run.turn == "priority" and run.handoff["kind"] == "proposal" and not run.workflows
    assert run.handoff["table"][0]["real_run"]["reads"] == [] and run.spent == 0


def test_p52_work_asked_about_and_sent_again_as_it_was_is_left_unbuilt(inbox_run, tmp_path, monkeypatch):
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    Agents(run, monkeypatch, identity=identity())
    run._drop_identical([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    run.rejects_asked.add(json.dumps([["real_run", "reads"], run._row_line(suite_row(real, keys))]))
    keep, same, ask = run._drop_identical([suite_row(real, keys)])
    assert (keep, same, ask) == ([], ["agent_test_suite"], None) and left(run) == ["agent_test_suite"]


def test_p52_a_counter_stays_a_counter_after_the_answer(inbox_run, tmp_path, monkeypatch):
    run = inbox_run
    real, keys = reject_run(run, tmp_path)
    Agents(run, monkeypatch, identity=identity())
    row = {**suite_row(real, keys), "envelope": {"money_limit": 20}}
    run._agree([row], counter=True)
    run._agree([row], counter=True)
    seen = []
    monkeypatch.setattr(run, "_agree", lambda wfs, counter=False: seen.append(counter))
    answered(run, "Option 1")
    assert seen == [True]


def test_p52_a_repaired_row_is_no_longer_listed_as_refused(inbox_run, monkeypatch):
    run = inbox_run
    Agents(run, monkeypatch, identity=identity({"field": "completion_check", "value": NEW_CHECK}))
    run._agree([digest_row("")])
    assert run.v_refused
    run._agree([digest_row("")])
    assert run.workflows and run.v_refused == {}


def test_p52_the_change_plan_keeps_its_own_resend(inbox_run, monkeypatch):
    run = inbox_run
    agents = Agents(run, monkeypatch, identity=identity({"field": "completion_check", "value": NEW_CHECK}))
    run._agree([digest_row("")])
    run.change = {"id": "C-1", "phase": "plan", "allowed": ["digest_send_record"], "rows": []}
    run.changes = [{}]
    run._agree([digest_row("")])
    assert agents.count("identity") == 0 and not run.workflows


# the late judge's view
def test_p52_the_plan_view_reads_live_done_tests_charter_numbers_and_makes_no_cycle(inbox_run):
    run = inbox_run
    run._agree([digest_row(id="x", name="x", covers=[3])])
    plan = {"workflows": [planned("x", delivers=[3], done_test="stale", inputs_from=["old"]),
                          planned("old", delivers=[1], inputs_from=["base"]), planned("base"), planned("r", delivers=[4], inputs_from=["old"]),
                          planned("twin", delivers=[1])]}
    spec = {**planned("new", inputs_from=["x"]), "delivers": [1]}
    got = {w["name"]: w for w in run._plan_now(plan, spec, {1}, {"new", "twin"})["workflows"]}
    assert set(got) == {"x", "base", "r", "twin", "new"} and got["x"]["done_test"] == NEW_CHECK
    assert got["x"]["inputs_from"] == [] and got["r"]["inputs_from"] == ["new"] and got["new"]["inputs_from"] == ["x", "base"]
    loop = {"workflows": [planned("old", delivers=[1], inputs_from=["mid"]), planned("mid", inputs_from=["new"])]}
    got = {w["name"]: w for w in run._plan_now(loop, {**spec, "inputs_from": []}, {1}, set())["workflows"]}
    assert got["new"]["inputs_from"] == [] and got["mid"]["inputs_from"] == ["new"]
    assert "old" in {w["name"] for w in run._plan_now(plan, {**spec, "delivers": [2]}, {2}, set())["workflows"]}


def test_p52_the_plan_view_takes_covers_as_charter_numbers_after_a_drop(j2ft, inbox_run, monkeypatch):
    """R1-11: item 1 was dropped, so charter item 3 stands second; the row that builds item 2 stays."""
    run, seen = inbox_run, []
    run.real = {"plan": {"workflows": [planned("two", delivers=[2]), planned("three", delivers=[3])]}, "checklist": []}
    improver(j2ft, monkeypatch, seen)
    monkeypatch.setattr(run, "_item_at", lambda: {2: 1, 3: 2})
    run._late_judge([digest_row(covers=[3])])
    assert [w["name"] for w in seen[0]["workflows"]] == ["two", "digest_send_record"]


def test_p52_the_late_judge_sees_no_other_answer_and_no_settled_hold(inbox_run):
    """R1-13."""
    run = inbox_run
    run._agree([digest_row()])
    run.decisions.append({"kind": "limit", "asked": ["budget?"], "answer": "my card ends 0000"})
    run.hold_log["W-1"] = {"why": None, "answer": None}
    assert set(run._late_context(digest_row(replaces=["W-1"]))) == {"work_atoms", "agree_rule"}
    run.hold_log["W-1"] = {"why": "two names", "answer": "the second name"}
    got = run._late_context(digest_row(replaces=["W-1"]))
    assert got["held_because"] == ["two names"] and got["requester_answers"] == ["the second name"]


def test_p52_a_refusal_by_the_judge_does_not_survive_an_edit_of_the_atoms(j2ft, inbox_run, monkeypatch):
    """R1-10. Since P64 (D482) a repeated judge rejection is asked, not edited by Identity, so the edit is made to the row here."""
    run, judged = inbox_run, []
    run.real = {"plan": {"workflows": []}, "checklist": []}
    monkeypatch.setattr(j2ft.j2_change, "judged", lambda s, g, plan, c, m, names, change=None, previous=None: judged.append(1) or {
        n: {"score": 0.9 if "unittest -v" in json.dumps(plan) else 0.1, "weakest": "done_test", "missing": ["x"]} for n in names})
    monkeypatch.setattr(j2ft.j2_change, "improve", lambda s, g, plan, low, mock: (plan, list(low)))
    run._agree([digest_row()])
    edited = digest_row()
    edited["atoms"][0]["how"] = {**edited["atoms"][0]["how"], "steps": "python -m unittest -v"}
    run._agree([edited])
    assert len(judged) == 2 and [w["judge"]["score"] for w in run.workflows] == [0.9]


@pytest.mark.parametrize("edit", [{"field": "cost", "value": 1}, {"field": "envelope.money_limit", "value": 1}, {"field": "atoms.0.id", "value": "x"},
                                  {"field": "completion_check", "value": ["not", "text"]}, {"field": "completion_check", "value": ""},
                                  {"field": "atoms.9.goal", "value": "x"}, {"field": "completion_check.x", "value": "y"}, {"field": None, "value": "x"}, "x"])
def test_p52_an_edit_never_touches_money_the_runs_record_or_a_field_that_is_not_there(j2ft, edit):
    row = {"completion_check": "a", "cost": 5, "envelope": {"money_limit": 9, "stop_loss": "s"}, "atoms": [{"id": "a1", "goal": "g"}]}
    assert j2ft.edit_fields(row, [edit], j2ft.HOLD_FIELDS) == (row, [])


CHECKED = {"atoms": [{"id": "a1", "goal": "g", "constraints": ["c"], "verification": [
    {"text": "tests pass", "type": "test-passed", "target": "test_x.py"}, {"text": "facts", "type": "facts-present", "target": ["a", "b"], "expect": True},
    {"text": "plays", "type": "behavior-steps", "target": [{"press": "a"}], "item": 1}],
    "expected_output": [{"text": "five", "kind": "ids", "target": "R", "count": 5, "steps": [{"press": "a"}, {"press": "b"}]}]}]}


@pytest.mark.parametrize("field, value", [
    ("atoms", [{"goal": "g"}]), ("atoms.0", {"goal": "x"}), ("atoms.0", {**CHECKED["atoms"][0], "goal": "x"}), ("atoms.0.agent_output", {}), ("atoms.0.how", {"steps": "x"}), ("purpose", "a field the row lacks"),
    ("atoms.0.verification", []), ("atoms.0.verification", CHECKED["atoms"][0]["verification"][1:]),
    ("atoms.0.verification.0.type", "file-exists"), ("atoms.0.verification.1.target", ["a"]), ("atoms.0.verification.1.expect", False),
    ("atoms.0.verification.0", "nothing"), ("atoms.0.verification.0.target", "other.py"), ("atoms.0.verification.0.expect", False),
    ("atoms.0.verification.1.target", ["a", ""]), ("atoms.0.verification.2.target", [{"press": "x"}]), ("atoms.0.verification.2.item", 2),
    ("atoms.0.verification.2", {**CHECKED["atoms"][0]["verification"][0], "met": True}),
    ("atoms.0.verification.0", {**CHECKED["atoms"][0]["verification"][0], "expect": False}),
    ("atoms.0.verification.0", {**CHECKED["atoms"][0]["verification"][0], "count": 1}), ("atoms.0.expected_output.0.count", 1),
    ("atoms.0.expected_output.0.steps", [{"wait": 1}])])
def test_p52_an_edit_never_replaces_an_atom_or_loosens_a_check(j2ft, field, value):
    """R1-8 and R1-9."""
    assert j2ft.edit_fields(CHECKED, [{"field": field, "value": value}], j2ft.HOLD_FIELDS) == (CHECKED, [])


def test_p52_an_edit_may_reword_an_atom_rename_a_target_and_add_a_check(j2ft):
    more = CHECKED["atoms"][0]["verification"] + [{"text": "n", "type": "file-exists", "target": "n"}]
    new, done = j2ft.edit_fields(CHECKED, [{"field": "atoms.0.constraints.0", "value": "d"}, {"field": "atoms.0.verification", "value": more},
                                           {"field": "atoms.0.verification.1.target.0", "value": "z"}], j2ft.HOLD_FIELDS)
    assert len(done) == 3 and new["atoms"][0]["constraints"] == ["d"] and new["atoms"][0]["verification"][1]["target"] == ["z", "b"]
    assert j2ft.edit_fields({}, [{"field": "outputs", "value": ["a"]}], j2ft.REJECT_FIELDS, add=True)[1]
    stop = {"envelope": {"stop_loss": None}}      # R2-14: the field is there, empty
    assert j2ft.has_field(stop, "envelope.stop_loss") and j2ft.edit_fields(stop, [{"field": "envelope.stop_loss", "value": "s"}], j2ft.HOLD_FIELDS)[1]
    assert j2ft.edit_fields({"atoms": 3, "purpose": "a"}, [{"field": "purpose", "value": "b"}], j2ft.HOLD_FIELDS)[1]


def test_p52_a_check_of_a_type_code_cannot_run_may_be_corrected_in_a_rejected_proposal_only(j2ft):
    """R2-9: the commonest technical mistake is never the Requester's to settle."""
    row = {"atoms": [{"id": "a1", "verification": [{"text": "x", "type": "file-there", "target": "a"}]}]}
    edit = [{"field": "atoms.0.verification.0.type", "value": "file-exists"}]
    assert j2ft.edit_fields(row, edit, j2ft.REJECT_FIELDS, types={"file-exists"})[1] and not j2ft.edit_fields(row, edit, j2ft.HOLD_FIELDS)[1]
    valid = {"atoms": [{"id": "a1", "verification": [{"text": "x", "type": "test-passed", "target": "a"}]}]}
    assert not j2ft.edit_fields(valid, edit, j2ft.REJECT_FIELDS, types={"file-exists", "test-passed"})[1]
    bad = [{"field": "atoms.0.verification.0.type", "value": "also-unknown"}]
    assert not j2ft.edit_fields(row, bad, j2ft.REJECT_FIELDS, types={"file-exists"})[1]


def test_p52_a_wrong_check_type_refused_twice_is_corrected_by_identity(inbox_run, monkeypatch):
    run = inbox_run
    Agents(run, monkeypatch, identity=identity({"field": "atoms.0.verification.0.type", "value": "file-exists"}))
    monkeypatch.setattr(run, "_general", lambda: False)      # with builder tools on, the validator keeps such a check as a constraint instead
    row = lambda: digest_row(atoms=[{**digest_row()["atoms"][0], "verification": [
        {"text": "it sends", "type": "no-such-check", "target": "agent.py", "expect": True}]}])
    run._agree([row()])
    assert run.rejections[-1]["key"] == ["atom_problems"]
    run._agree([row()])
    assert [w["name"] for w in run.workflows] == ["digest_send_record"] and not run.paused


def test_p52_a_plan_gap_goes_before_a_settle_question(inbox_run, monkeypatch):
    run = inbox_run
    run._register([digest_row()])
    ask = ("x", {"question": "Which?", "options": ["A", "B"]}, {"kind": "settle", "name": "n", "row": {}, "key": "k"})
    monkeypatch.setattr(run, "_fix_rejected", lambda counter=False: ([], ask))
    monkeypatch.setattr(run, "_unwritten_sections", lambda: ["Goals"])
    monkeypatch.setattr(run, "_owns", lambda w: "it")
    run.workflows, kept, run.doc = [], list(run.workflows), True
    monkeypatch.setattr(run, "_register", lambda wfs, counter=False: (kept, [], []))
    run._agree([])
    assert not run.paused and run.turn == "adaptation" and "Goals" in run.handoff["why"]


@pytest.mark.parametrize("fn", ["_identity_audit", "_identity_intake", "_identity_resolve"])
def test_p52_every_asker_is_asked_what_its_question_is_about_while_decide_for_me_is_on(j2ft, inbox_run, monkeypatch, fn):
    run, seen = inbox_run, []
    ending(run, j2ft)
    run.conflicts = [{"id": "C-1", "between": ["adaptation", "coordination"], "topic": "hold", "subject": "x", "attempts": [], "about": "W-1",
                      "identity": [], "resolved_by": None, "status": "open"}]

    class Stop(Exception):
        pass

    def call(who, fmt, *a, **k):
        seen.append(fmt)
        raise Stop
    monkeypatch.setattr(run, "call", call)
    for run.auto in (False, True):
        with pytest.raises(Stop):
            getattr(run, fn)({"conflict": "C-1", "kind": "x"})
    assert [j2ft.ABOUT_FMT in f for f in seen] == [False, True]


def test_p52_a_record_that_fails_its_check_is_on_disk_with_a_warning(inbox_run, tmp_path):
    """The run's `record_rejected realization.json` lines: the file was written at every save; now the line says so."""
    from sutra_app.engine import hooks
    from sutra_app.library.records import gate_record
    traced, run = [], inbox_run
    run.hooks = hooks.EventHooks(SimpleNamespace(trace=lambda t, d=None: traced.append((t, d)), emit=lambda e: None), lambda: None, validator=gate_record)
    run.save("realization.json", {"plan": "broken", "late": [1]})
    assert json.loads((Path(run.dir) / "realization.json").read_text()) == {"plan": "broken", "late": [1]}
    assert [d["warning"] for t, d in traced if t == "record.warning"][0].startswith("record_warning realization.json (saved as written): ")


def test_p52_a_row_the_judge_improved_is_not_judged_again_after_an_edit_elsewhere(j2ft, inbox_run, tmp_path, monkeypatch):
    run, seen = inbox_run, []
    real, keys = reject_run(run, tmp_path)
    run.real = {"plan": {"workflows": []}, "checklist": []}
    improver(j2ft, monkeypatch, seen)
    Agents(run, monkeypatch, identity=identity({"field": "real_run.reads", "value": []}))
    run._agree([suite_row(real, keys)])
    run._agree([suite_row(real, keys)])
    assert [w["real_run"]["reads"] for w in run.workflows] == [[]] and len(run.real["late"]) <= 2
    assert run.workflows[0]["judge"]["ready"] is True


# ---- P49 (D464): every real run that started leaves its record; the row says where; the keys D452 removed never come back ----
P49_FORBIDDEN = {"code", "approved", "answer_msg", "dry_run", "offline"}
P49_KEYS = ("id", "run_output", "result", "created", "changed", "deleted", "files_truncated")
P49_LONG = ("import os, sys\nfor i in range(400):\n    print('made-up line %04d' % i)\n"
            "open(os.path.join(sys.argv[1], 'done.txt'), 'w').write('first line\\nsecond line\\n')\n")


def p49_record(run, row):
    return json.loads((Path(run.dir) / row["run_output"]).read_text(encoding="utf-8"))


def test_p49_a_passed_real_run_leaves_its_record_its_copy_and_the_row_keys(p31, j2ft):
    go, real = p31
    run = go(P49_LONG)
    p31_audit(run)
    assert run._real_run_next({}) is True
    row = p31_receipts(run)[-1]
    assert {k: row[k] for k in P49_KEYS} == {"id": "rr-W-1-1", "run_output": "run_output/rr-W-1-1.json", "result": "done.txt",
                                             "created": ["done.txt"], "changed": [], "deleted": [], "files_truncated": False}
    assert len(row["output"]) == 1500 and row["output"].endswith("made-up line 0399\n"), "output stays the 1,500-character end"
    rec = p49_record(run, row)
    assert rec["schema"] == "run-output/1" and rec["exit"] == 0 and rec["status"] == "passed" and rec["folder"] == row["folder"]
    assert rec["command"] == row["command"] and rec["started_at"] <= rec["ended_at"] and rec["limits"] == j2ft.j2_runout.limits()
    assert rec["stdout"]["lines_total"] == 400 and rec["stdout"]["truncated"] is True and rec["stdout"]["tail"].startswith("made-up line 0200")
    main = rec["main_result"]
    assert main["path"] == "done.txt" and main["copied"] is True and main["size"] == 23
    assert (Path(run.dir) / main["copy"]).read_text() == "first line\nsecond line\n"
    assert rec["summary"] == {"text": "mock: the result was read", "by": "audit", "at": rec["summary"]["at"]} and rec["summary"]["at"]
    assert not P49_FORBIDDEN & set(row) and not P49_FORBIDDEN & set(rec)
    assert str(run.outcome).startswith("Done:"), run.outcome


def test_p49_a_failed_real_run_leaves_its_record_and_an_empty_result(p31):
    go, real = p31
    run = go()      # P31_FAIL: exit 2, "missing argument" on stderr
    p31_audit(run)
    run._real_run_next({})
    row = p31_receipts(run)[-1]
    assert row["exit"] == 2 and row["result"] == "" and row["run_output"] == "run_output/rr-W-1-1.json" and row["created"] == []
    rec = p49_record(run, row)
    assert rec["exit"] == 2 and rec["status"] == "failed" and rec["main_result"] is None
    assert rec["stderr"]["tail"].endswith("missing argument") and rec["stderr"]["lines_total"] == 2
    assert rec["summary"]["by"] == "code" and "failed" in rec["summary"]["text"] and "missing argument" in rec["summary"]["text"]
    assert not (Path(run.dir) / "run_output" / "rr-W-1-1").exists() and not P49_FORBIDDEN & set(row)


def test_p49_a_real_run_that_could_not_start_has_a_row_with_the_reason_and_no_record(p31, j2ft, monkeypatch):
    go, real = p31
    run = go(P31_OK)
    p31_audit(run)
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: {"ran": False, "exit": None, "evidence": "not run: a made-up reason"})
    run._real_run_next({})
    row = p31_receipts(run)[-1]
    assert row["ran"] is False and row["evidence"] == "not run: a made-up reason" and row["result"] == ""
    assert not {"id", "run_output", "created", "changed", "deleted", "files_truncated"} & set(row)
    assert not (Path(run.dir) / "run_output").exists() and not P49_FORBIDDEN & set(row)


def test_p49_an_expect_mismatch_is_partial_and_says_so(p35, j2ft, monkeypatch):
    """P292 (D811): a created file the plan did not name is Audit's to judge, so the mismatch here is a file the plan named that
    the run never made (c.txt)."""
    go, src, dst = p35
    run = go(expect={"created": ["a.txt", "b.txt", "c.txt"], "changed": [], "deleted": []})
    p31_audit(run)
    p35_ran(run, monkeypatch, j2ft)
    row = p31_receipts(run)[-1]
    rec = p49_record(run, row)
    assert rec["status"] == "partial" and rec["expect_mismatch"] == "created: expected c.txt, got none"
    assert "partial" in rec["summary"]["text"] and rec["results"] == ["a.txt", "b.txt"] and rec["main_result"] is None


def test_p49_one_file_named_by_expect_among_several_created_is_the_result(p35, j2ft, monkeypatch):
    go, src, dst = p35
    run = go(expect={"created": ["report.txt"], "changed": [], "deleted": []})      # a.txt and b.txt are unexpected: a mismatch
    p31_audit(run)
    p35_ran(run, monkeypatch, j2ft)
    row = p31_receipts(run)[-1]
    assert row["result"] == "report.txt" and row["created"] == ["a.txt", "b.txt", "report.txt"]
    assert p49_record(run, row)["status"] == "partial", "it exited 0 and the file is there: kept, and the record says partial"


def test_p49_a_record_that_cannot_be_written_never_stops_the_row(p31, j2ft, monkeypatch):
    go, real = p31
    run = go(P31_OK)
    p31_audit(run)

    def boom(*a, **k):
        raise OSError("a made-up disk error")
    monkeypatch.setattr(j2ft.j2_runout, "record", boom)
    run._real_run_next({})
    row = p31_receipts(run)[-1]
    assert row["ran"] and row["exit"] == 0 and row["result"] == "" and "run_output" not in row
    assert str(run.outcome).startswith("Done:"), run.outcome


def test_p49_the_views_real_runs_rows_carry_the_keys_and_old_rows_are_untouched(p31, j2ft):
    go, real = p31
    run = go(P31_OK)
    p31_audit(run)
    old = {"type": "real_run", "workflow": "W-0", "command": ["python3", "x.py"], "folder": "/made-up", "reads": [], "code": "AB12",
           "approved": True, "answer_msg": 7, "dry_run": {"exit": 0}, "ran": True, "exit": 0, "evidence": "old", "t": "2026-01-01T00:00:00"}
    with open(Path(run.dir) / "receipts.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(old) + "\n")
    before = (Path(run.dir) / "receipts.jsonl").read_text()
    run._real_run_next({})
    assert (Path(run.dir) / "receipts.jsonl").read_text().startswith(before), "an old row keeps its keys"
    rows = j2ft.j2_artifacts._deliverable_extras(run.dir)["real_runs"]
    new = next(r for r in rows if r["workflow"] == "W-1")
    assert {k: new[k] for k in P49_KEYS} == {"id": "rr-W-1-1", "run_output": "run_output/rr-W-1-1.json", "result": "done.txt",
                                             "created": ["done.txt"], "changed": [], "deleted": [], "files_truncated": False}
    was = next(r for r in rows if r["workflow"] == "W-0")
    assert was["approved"] is True and not set(P49_KEYS) & set(was), "a row written before P49 gains nothing"
    assert tuple(j2ft.j2_artifacts.RUN_OUTPUT_KEYS) == P49_KEYS


def test_p49_a_run_stopped_at_the_time_limit_keeps_what_it_had_printed(j2ft, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_SANDBOX", raising=False)
    out, folder = tmp_path / "built", tmp_path / "work"
    out.mkdir()
    folder.mkdir()
    (out / "slow.py").write_text("import sys, time\nprint('made-up start', flush=True)\ntime.sleep(30)\n")
    capture = {}
    res = j2ft.real_run(str(out), {"command": [sys.executable, "slow.py"], "folder": str(folder)}, 1.5, capture=capture)
    assert res["ran"] is True and res["exit"] is None and "made-up start" in capture["stdout"] and capture["stderr"] == ""


def test_p49_a_run_that_rewrites_its_planned_file_matches_expect_and_has_it_as_the_result(p31, j2ft, monkeypatch):
    """A repeated run: done.txt, which expect.created names, is already in the folder. The run writes it again: no mismatch,
    Audit is asked, the row says changed (the truth) and done.txt is the result, as on the first run."""
    go, real = p31
    run = go(P49_LONG)
    p31_audit(run)
    (Path(real) / "done.txt").write_text("from an earlier run\n")
    asked, real_call = [], run.call
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: asked.append(fn) or real_call(fn, *a, **k))
    assert run._real_run_next({}) is True
    row = p31_receipts(run)[-1]
    assert (row["created"], row["changed"], row["result"]) == ([], ["done.txt"], "done.txt")
    assert "audit" in asked and row["audit"]["3"]["verdict"] == "PASS", "expect was satisfied, so Audit read the run"
    rec = p49_record(run, row)
    assert rec["expect_mismatch"] == "" and rec["status"] == "passed" and rec["main_result"]["path"] == "done.txt"
    assert (Path(run.dir) / rec["main_result"]["copy"]).read_text() == "first line\nsecond line\n"
    assert not any("Not what it said it would do" in m["text"] for m in run.chat) and str(run.outcome).startswith("Done:")


def test_p49_a_changed_file_the_plan_did_not_name_is_still_a_mismatch(p31, j2ft, monkeypatch):
    go, real = p31
    (Path(real) / "other.txt").write_text("before\n")
    run = go("import os, sys\nopen(os.path.join(sys.argv[1], 'done.txt'), 'w').write('1')\n"
             "open(os.path.join(sys.argv[1], 'other.txt'), 'w').write('after')\n")
    p31_audit(run)
    run._real_run_next({})
    row = p31_receipts(run)[-1]
    assert row["audit"]["3"]["evidence"] == "not what it said it would do: changed: unexpected other.txt" and row["result"] == "done.txt"


# ---- P49 (D464): Audit is shown the result file in the call it already makes, and writes the summary ------------------------
P49_AUDIT_FMT = ('{"say": str, "findings": [{"item": int, "verdict": "PASS"|"NEEDS_REVISION", "evidence": str (one line: what in the '
                 'output, the folder changes or the result file shows it)}] (exactly one per item), "reader_misses": [{"item": int, '
                 '"what": str, "why": str}], "summary": str (3 to 5 short plain lines for the Requester on what the result says)}')      # P286 (D803)
P49_AUDIT_END = ("Judge each item only from this output, what the run did to the folder and the result file, against the brief: PASS "
                 "only when they show the item done; say what shows it.\n"
                 "READ IT AS ITS READER: the brief says who the result is for. When the result is a choice from more input (a list, a digest, "
                 "a summary, a report, alerts), also read what the output and the files above show the run left out or ranked low. For each "
                 "one that reader would expect to see, given the brief, add a reader_misses entry on the item it breaks, with what: words "
                 "copied exactly from the output or files above that name it, and why: one line. A miss makes that item NEEDS_REVISION. "
                 "Leave reader_misses empty when nothing shows what was left out, or the reader would not miss any of it.\n"      # P286 (D803)
                 "Then write the summary: 3 to 5 short plain lines for the Requester on what the result says (what is in it, the numbers "
                 "that matter, what needs attention), from the result file and the output only. If the result is partial, cut short or "
                 'not what the brief asked for, the summary says "partial" or "failed" in plain words. Do not copy long passages of the '
                 "result.")


def p49_audited(p31, monkeypatch, script, reply=None):
    """p31's run with `script`, its real run done; (run, the Audit call's (format, task), the row, the record). reply: what
    Audit answers (a function of the item numbers), else the mock's own."""
    go, real = p31
    run = go(script)
    p31_audit(run)
    seen, real_call = [], run.call

    def call(fn, fmt, task, *a, **k):
        seen.append((fn, fmt, task))
        return reply(run) if reply and fn == "audit" else real_call(fn, fmt, task, *a, **k)
    monkeypatch.setattr(run, "call", call)
    run._real_run_next({})
    row = p31_receipts(run)[-1]
    audit = [(fmt, task) for fn, fmt, task in seen if fn == "audit"]
    return run, audit, row, p49_record(run, row)


def test_p49_audit_is_shown_the_result_file_and_the_prompt_is_the_approved_text(p31, monkeypatch):
    run, audit, row, rec = p49_audited(p31, monkeypatch, P49_LONG)
    assert len(audit) == 1, "the one call that already happened; no second call"
    fmt, task = audit[0]
    assert fmt == P49_AUDIT_FMT and task.endswith(P49_AUDIT_END)
    lines = task.splitlines()
    at = lines.index("ITS RESULT FILE (by code): done.txt (23 bytes), all of it:")
    assert lines[at - 1] == 'WHAT THE RUN DID TO THE FOLDER: {"created": ["done.txt"], "changed": [], "deleted": []}'
    assert lines[at + 1:at + 4] == ["first line", "second line", ""] and lines[at + 4].startswith("ITS OUTPUT (the end, by code): ")
    assert rec["summary"]["by"] == "audit" and rec["summary"]["text"] == "mock: the result was read" and rec["status"] == "passed"


def test_p49_audits_summary_is_stored_and_trimmed_to_five_lines(p31, monkeypatch):
    said = "\n".join(f"made-up line {i}" for i in range(1, 9)) + "\n\n"
    reply = lambda run: {"say": "x", "summary": said, "findings": [{"item": 3, "verdict": "PASS", "evidence": "made-up evidence"}]}
    _, _, row, rec = p49_audited(p31, monkeypatch, P49_LONG, reply)
    assert rec["summary"]["text"].splitlines() == [f"made-up line {i}" for i in range(1, 6)] and rec["summary"]["by"] == "audit"
    assert "summary" not in row, "the summary is in the record, not in the receipt row"


def test_p49_the_status_is_codes_own_and_audits_summary_stays_as_written(p31, monkeypatch):
    """Audit passes no item and still writes a cheerful summary: the record's status says partial (code's, from the verdict),
    and the summary is Audit's words, unchanged. The app shows the status as a line of its own."""
    reply = lambda run: {"say": "x", "summary": "Everything looks fine.\nTwo files were sorted.",
                         "findings": [{"item": 3, "verdict": "NEEDS_REVISION", "evidence": "made-up: two files are not named"}]}
    _, _, _, rec = p49_audited(p31, monkeypatch, P49_LONG, reply)
    assert rec["status"] == "partial"
    assert rec["summary"] == {"text": "Everything looks fine.\nTwo files were sorted.", "by": "audit", "at": rec["summary"]["at"]}


def test_p49_a_summary_that_says_partial_itself_is_kept_as_it_is(p31, monkeypatch):
    reply = lambda run: {"say": "x", "summary": "The result is partial: two files are not named.",
                         "findings": [{"item": 3, "verdict": "NEEDS_REVISION", "evidence": "made-up: two files are not named"}]}
    _, _, _, rec = p49_audited(p31, monkeypatch, P49_LONG, reply)
    assert rec["status"] == "partial" and rec["summary"] == {"text": "The result is partial: two files are not named.", "by": "audit",
                                                              "at": rec["summary"]["at"]}


def test_p49_when_audit_writes_no_summary_code_writes_it(p31, monkeypatch):
    reply = lambda run: {"say": "x", "findings": [{"item": 3, "verdict": "PASS", "evidence": "made-up evidence"}]}
    _, _, _, rec = p49_audited(p31, monkeypatch, P49_LONG, reply)
    assert rec["summary"]["by"] == "code" and "exit code 0" in rec["summary"]["text"] and rec["status"] == "passed"


def test_p49_a_failed_run_makes_no_audit_call_and_its_summary_is_codes(p31, monkeypatch):
    run, audit, _, rec = p49_audited(p31, monkeypatch, P31_FAIL)
    assert audit == [] and rec["summary"]["by"] == "code" and "failed" in rec["summary"]["text"]
    assert getattr(run, "_real_run_said", None) is None


def test_p49_what_audit_is_shown_of_the_result(j2ft, tmp_path):
    ro = j2ft.j2_runout
    assert ro.audit_result_line(str(tmp_path), None) == "none (the plan names no single created file as the result)"
    assert ro.audit_result_line(str(tmp_path), {"result": ""}) == "none (the plan names no single created file as the result)"

    def one(name, data, secret=None):
        run_dir, folder = tmp_path / ("run-" + name), tmp_path / ("work-" + name)
        run_dir.mkdir()
        folder.mkdir()
        before = ro.snapshot(str(folder))
        (folder / name).write_bytes(data)
        keys = ro.record(str(run_dir), "W-1", {"command": ["python3", "x.py"], "folder": str(folder),
                                              "expect": {"created": [name], "changed": [], "deleted": []}},
                         {"ran": True, "exit": 0}, {}, before, ro.snapshot(str(folder)), "t0", "t1",
                         redact=lambda t: t.replace(secret, "[redacted]") if secret else t)
        return ro.audit_result_line(str(run_dir), keys)
    assert one("a.md", b"# Made-up\n") == "a.md (10 bytes), all of it:\n# Made-up\n"
    big = one("big.txt", b"x" * 20000)
    assert big == "big.txt (20,000 bytes), its first 16,384 bytes:\n" + "x" * 16384
    assert one("pic.png", b"\x89PNG\x00\x01") == "pic.png (6 bytes; not text, or larger than 5 MB: not shown)"
    assert one("s.txt", b"key made-up-secret-789 end\n", "made-up-secret-789") == "s.txt (27 bytes), all of it:\nkey [redacted] end\n"


# ---- P96, P97 (D571): the sandbox on Windows through j2 ---------------------------------------------------------------------------
# A stand-in for srt-win and cmd.exe on a Mac: it reads `-s conf -c line` like srt, reads the line like cmd.exe /s /c and the C runtime would
# (a Mac path has no backslash or space, so shlex reads its double quotes the same way), records both, and starts that command with an environment of
# its own (what the sandbox account would have). The wrapper it starts is the real one.
WIN_SRT = ("import json, os, shlex, subprocess, sys\na = sys.argv[1:]\nconf, line = a[a.index('-s') + 1], a[a.index('-c') + 1]\n"
           "parts = shlex.split(line)\nopen(sys.argv[0] + '.log', 'w').write(json.dumps({'line': line, 'parts': parts, 'conf': json.load(open(conf)),\n"
           "                                                       'sidecar': open(parts[-1]).read()}))\n"
           "sys.exit(subprocess.run(parts, env={'PATH': os.environ.get('PATH', ''), 'ACCOUNT_ENV': 'sandbox'}).returncode)\n")
WIN_REFUSES = ("import json, sys\nsys.stderr.write('noise\\n' + json.dumps({'code': 'seclogon_disabled', 'state': 'disabled'}) + '\\n')\nsys.exit(18)\n")
WIN_SHOW = ("import json, os, sys\nprint(json.dumps([sys.argv[1:], os.environ.get('PLAN_X'), os.environ.get('ACCOUNT_ENV'), os.environ.get('HOME'),\n"
            "                  os.environ.get('SECRET_FILE')]))\n")


@pytest.fixture
def windows_srt(monkeypatch, tmp_path):
    """Windows with a fake srt as the sandbox command: `put(script)` writes it and returns its log path."""
    from sutra_app.engine import winsandbox
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    monkeypatch.setenv("J2_SANDBOX", "1")

    def put(script=WIN_SRT):
        fake = tmp_path / "win_srt.py"
        fake.write_text(f"#!{sys.executable}\n" + script)
        fake.chmod(0o755)
        monkeypatch.setenv("J2_SANDBOX_CMD", str(fake))
        return Path(str(fake) + ".log")
    return put


def test_p96_on_windows_a_real_run_goes_through_a_sidecar_and_the_wrapper(j2ft, windows_srt, tmp_path):
    out, plan, secret = tmp_path / "out", tmp_path / "plan", tmp_path / "key.txt"
    out.mkdir()
    plan.mkdir()
    secret.write_text("made-up-key")
    (out / "show.py").write_text(WIN_SHOW)
    log = windows_srt()
    rr = {"command": [sys.executable, "show.py", "a b", "100%", "x&y"], "folder": str(plan), "settings": {"PLAN_X": "from the plan"},
          "secret_files": {"SECRET_FILE": str(secret)}}
    res = j2ft.real_run(str(out), rr, 60)
    assert res["ran"] and res["exit"] == 0 and "in the sandbox" in res["evidence"], res
    shown = json.loads(res["output"])
    assert shown[:3] == [["a b", "100%", "x&y"], "from the plan", "sandbox"], shown      # exact argv, the plan's setting, the sandbox account's own environment
    assert shown[3] is None and shown[4] == str(secret)      # the app's HOME is not the sandbox account's; the secret file's PATH arrives, never its text
    seen = json.loads(log.read_text())
    assert seen["parts"][1] == "-I" and seen["parts"][2].endswith("winwrap.py") and len(seen["parts"]) == 4 and seen["line"].count('"') == 6
    for value in ("from the plan", "a b", "100%", "x&y", "made-up-key", str(secret)):
        assert value not in seen["line"], value      # nothing of the program, the plan or a secret is on the command line
    assert "made-up-key" not in json.dumps(seen["conf"]) and "made-up-key" not in seen["sidecar"] and str(secret) in seen["sidecar"]
    fs = seen["conf"]["filesystem"]
    assert fs["denyWrite"] == [] and str(secret) in fs["allowRead"] and seen["parts"][3] in fs["allowRead"] and sys.base_prefix in fs["allowRead"]
    assert not list(tmp_path.glob(".realrun-*")) and not list(tmp_path.glob(".sandbox-*")), "the sidecar goes with the settings file"


def test_p96_on_windows_the_test_rerun_goes_the_same_way_and_leaves_nothing_behind(j2ft, windows_srt, tmp_path):
    out = tmp_path / "out"
    out.mkdir()
    (out / "t.py").write_text("import os\nassert os.environ.get('ACCOUNT_ENV') == 'sandbox'\n")
    log = windows_srt()
    got = j2ft.sandbox_rerun(str(out), [sys.executable, "{target}"], "t.py", 60)
    assert got["pass"] is True and "in the sandbox" in got["evidence"], got
    assert json.loads(log.read_text())["parts"][1] == "-I"
    assert not list(tmp_path.glob(".rerun-*")) and not list(tmp_path.glob(".sandbox-*"))


def test_p96_a_path_cmd_would_read_as_a_command_is_not_run(j2ft, windows_srt, tmp_path):
    out = tmp_path / "a&b" / "out"
    out.mkdir(parents=True)
    (out / "show.py").write_text(WIN_SHOW)
    log = windows_srt()
    plan = tmp_path / "plan"
    plan.mkdir()
    res = j2ft.real_run(str(out), {"command": [sys.executable, "show.py"], "folder": str(plan)}, 60)
    assert res["ran"] is False and res["exit"] is None and res["evidence"].startswith("not run: the sandbox was not started: the path ") and "holds &" in res["evidence"], res
    assert not log.exists() and not list((tmp_path / "a&b").glob(".sandbox-*"))
    (out / "t.py").write_text("pass\n")
    again = j2ft.sandbox_rerun(str(out), [sys.executable, "{target}"], "t.py", 60)
    assert again["pass"] is None and again["not_run"] == "could_not_start" and "holds &" in again["evidence"], again


def test_p96_srt_wins_own_refusal_is_could_not_start_and_a_program_that_exits_18_is_still_a_failure(j2ft, windows_srt, tmp_path):
    out, plan = tmp_path / "out", tmp_path / "plan"
    out.mkdir()
    plan.mkdir()
    (out / "t.py").write_text("import sys\nsys.exit(18)\n")
    windows_srt(WIN_REFUSES)
    said = "the sandbox could not start: the Secondary Logon service is turned off on this PC, and the sandbox needs it"
    res = j2ft.real_run(str(out), {"command": [sys.executable, "t.py"], "folder": str(plan)}, 60)
    assert res["ran"] is False and res["exit"] is None and res["evidence"] == "not run: " + said, res
    rerun = j2ft.sandbox_rerun(str(out), [sys.executable, "{target}"], "t.py", 60)
    assert rerun["pass"] is None and rerun["exit"] is None and rerun["not_run"] == "could_not_start" and rerun["evidence"] == said, rerun
    windows_srt()      # srt-win starts: now the program's own exit 18 is the program's
    res = j2ft.real_run(str(out), {"command": [sys.executable, "t.py"], "folder": str(plan)}, 60)
    assert res["ran"] is True and res["exit"] == 18, res
    rerun = j2ft.sandbox_rerun(str(out), [sys.executable, "{target}"], "t.py", 60)
    assert rerun["pass"] is False and rerun["exit"] == 18 and "not_run" not in rerun, rerun


def test_p96_a_test_that_exits_1_under_a_working_sandbox_stays_a_failure(j2ft, tmp_path, monkeypatch):
    """The ticket's rule: only a clear signal is read, never a guess from exit 1 (the stand-in's own status, 197, is the signal)."""
    from sutra_app.engine import llm
    out = tmp_path / "out"
    out.mkdir()
    (out / "t.py").write_text("import sys\nsys.exit(1)\n")
    fake = tmp_path / "srt.py"
    fake.write_text(P32_SRT)
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", shlex.join([sys.executable, str(fake)]))
    got = j2ft.sandbox_rerun(str(out), [sys.executable, "{target}"], "t.py", 60)
    assert got["pass"] is False and got["exit"] == 1 and "not_run" not in got, got
    stand_in = shlex.join(llm.refusal_cmd("it is made up"))
    monkeypatch.setenv("J2_SANDBOX_CMD", stand_in)
    got = j2ft.sandbox_rerun(str(out), [sys.executable, "{target}"], "t.py", 60)
    assert got["pass"] is None and got["not_run"] == "could_not_start" and "it is made up" in got["evidence"], got


def test_p96_an_install_the_sandbox_could_not_start_is_said_once_and_the_builder_is_not_sent_to_fix_requirements(j2env, env_run, monkeypatch):
    made, real = env_run
    run, w = made({"s.py": "print('ok')\n"})
    Path(run._out_dir(), "requirements.txt").write_text("pulsedep==4.8.0\n")
    said = {"ok": False, "exit": 197, "stdout": "", "stderr": "", "evidence": "the sandbox could not start: x", "could_not_start": True}
    monkeypatch.setattr(j2env.j2_runenv, "install", lambda p, t, cmd, env=None: dict(said))
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", "made-up-srt")
    assert run._env_install(w, run._out_dir()) == ""      # no text for the builder
    assert [m["text"] for m in run.chat if m["who"] == "system" and m.get("warning")] == ["the sandbox could not start: x."]
    monkeypatch.setattr(j2env.j2_runenv, "install", lambda p, t, cmd, env=None: dict(said, could_not_start=False, evidence="pip said no"))
    Path(run._out_dir(), "requirements.txt").write_text("pulsedep==4.8.1\n")
    assert run._env_install(w, run._out_dir()).startswith("- installing the packages in requirements.txt failed: pip said no")      # a real install failure still goes to the builder


def p97_state(monkeypatch, state):
    from sutra_app.engine import llm, winsandbox
    monkeypatch.setattr(winsandbox, "is_windows", lambda: state != "mac")
    monkeypatch.setattr(llm, "sandbox_state", lambda mock=None, environ=None: {
        "needs_setup": llm.SandboxState("needs_setup", True, "the sandbox user is not set up on this PC", "x", True, llm.SETUP_HINT),
        "impossible": llm.SandboxState("needs_setup", True, "the Secondary Logon service is disabled on this PC, and the sandbox needs it", "x", False, llm.CHECK_HINT),
        "broken": llm.SandboxState("broken", True, "srt-win.exe is missing", "x", False, llm.CHECK_HINT),
        "ready": llm.SandboxState("ready", True, "ready", "x"), "off": llm.SandboxState("off", False, "J2_SANDBOX=0", "x"),
        "mac": llm.SandboxState("ready", True, "bundled srt", "x")}[state])


@pytest.mark.parametrize("state, said", [
    ("needs_setup", "this PC has no sandbox ready (it needs one-time setup), so the real run was not started. Open Settings > Engine and press Set up the sandbox, "
                    "or turn on Run without the sandbox there for a PC that uses made-up data"),
    ("impossible", "this PC has no sandbox ready (this PC does not allow it: the Secondary Logon service is disabled on this PC, and the sandbox needs it), so the real "
                   "run was not started. Open Settings > Engine and press Check again, or turn on Run without the sandbox there for a PC that uses made-up data"),
    ("broken", "this PC has no sandbox ready (it is broken: srt-win.exe is missing), so the real run was not started. Open Settings > Engine and press Check again, "
               "or turn on Run without the sandbox there for a PC that uses made-up data")])
def test_p97_a_windows_real_run_without_a_ready_sandbox_is_not_run_and_the_run_says_why(p31, j2ft, monkeypatch, state, said):
    go, real = p31
    run = go(P31_OK)
    p31_audit(run)
    calls, orig = [], j2ft.real_run
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: calls.append(a) or orig(*a, **k))
    p97_state(monkeypatch, state)
    assert run._real_run_next({}) is True
    assert calls == [] and not os.path.exists(os.path.join(real, "done.txt")), "nothing ran"
    rows = p31_receipts(run)
    assert len(rows) == 1 and rows[0]["ran"] is False and rows[0]["exit"] is None and rows[0]["evidence"] == "not run: " + said, rows
    assert run.real_run_why["W-1"] == said and "W-1's real run did not pass: " + said in str(run.outcome), run.outcome
    assert run._real_run_next({}) is False and calls == [], "a refused real run is filed once: it never runs after the setup either"


@pytest.mark.parametrize("state", ["ready", "off", "mac"])
def test_p97_a_ready_sandbox_j2_sandbox_0_and_every_other_os_run_as_before(p31, j2ft, monkeypatch, state):
    go, real = p31
    run = go(P31_OK)
    p31_audit(run)
    calls, orig = [], j2ft.real_run
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: calls.append(a) or orig(*a, **k))
    p97_state(monkeypatch, state)
    monkeypatch.setenv("J2_SANDBOX", "0")      # the run itself starts the program as a plain process; the state is what the refusal reads
    assert run._real_run_next({}) is True
    assert len(calls) == 1 and p31_receipts(run)[0]["ran"] is True and os.path.exists(os.path.join(real, "done.txt"))


# ---- P123 (D601, SUT-60): a proposal that depends on one the same call refuses is refused with it ---------------------------------
def pair(run, **kw):
    """A proposal [W depends on X, listed first; X refused for a missing field; Y independent]."""
    x = digest_row(id="x", name="x", covers=[1], completion_check="", **kw)
    return [digest_row(id="w", name="w", covers=[2], dependencies=["x"]), x, digest_row(id="y", name="y", covers=[3])]


def test_p123_a_proposal_that_depends_on_a_refused_batch_mate_is_held_until_it_registers(inbox_run):
    """D633 (P156) amends D601: a row refused only for a dependency an edit can fix is held, not refused."""
    run = inbox_run
    reg, refused, _ = run._register(pair(run))      # W is listed before X: the order does not decide it
    assert [w["name"] for w in reg] == ["y"]
    assert [x["workflow"] for x in run.rejections] == ["x"]      # X first: what a row depends on is checked before it
    w = run.dep_held["w"]
    assert w["deps"] == ["x"] and w["root"] == "missing"      # the rule that refused X, so a refusal for money or scope can be told from one an edit settles
    assert w["why"] == ("it depends on 'x', which was refused in this same proposal (required field(s) missing: completion_check); "
                        "a workflow cannot wait for work that will not exist: fix it and send both again, or take the dependency out")


def test_p123_the_refusal_follows_a_chain_and_a_proposal_id(inbox_run):
    run = inbox_run
    a = digest_row(id="P-1", name="a", covers=[1], completion_check="")
    b = digest_row(id="P-2", name="b", covers=[2], dependencies=["P-1"])      # by the proposal's id
    c = digest_row(id="P-3", name="c", covers=[3], dependencies=["b"])      # by name, behind b
    reg, refused, _ = run._register([c, b, a])
    assert not reg and [x["workflow"] for x in run.rejections] == ["a"]
    assert [x["key"] for x in run.rejections] == [["missing", ["completion_check"]]]
    assert sorted(run.dep_held) == ["b", "c"] and run.dep_held["c"]["root"] == "missing"      # D633 (P156): held behind it, by the root's rule
    assert run.dep_held["c"]["why"].startswith("it depends on 'b', which was refused in this same proposal (it depends on 'P-1', which was")
    reg, refused, _ = run._register([{**a, "completion_check": "z"}])      # A fixed: the chain registers in one go
    assert [w["name"] for w in reg] == ["a", "b", "c"] and not refused and not run.dep_held


def test_p123_a_refusal_after_the_reason_chain_cascades_too(sort_run):
    """The script's real run is refused where the real-run rules are checked, after the chain: its dependants are held all the same (D633)."""
    make, real = sort_run
    run = make()
    script, test, notes = sort_proposals(real)
    bad = {**script, "real_run": {**script["real_run"], "folder": "relative"}}
    reg, refused, _ = run._register([test, bad])
    assert not reg and [x["key"][0] for x in run.rejections] == ["real_run"], run.rejections
    assert run.dep_held["Write test_sort_files.py"]["root"] == "real_run"


def test_p123_a_rule_about_the_row_itself_comes_before_the_cascade(inbox_run):
    """The cascade comes after the rules about the row itself, money and scope included: a row with a defect of its own keeps saying so
    (as test_p24_a_counter_without_a_money_limit_is_rejected has it), and is told about its dependency once that is mended."""
    run = inbox_run
    own = digest_row("", id="w", name="w", covers=[2], dependencies=["x"])      # a missing completion_check of its own, and a refused dependency
    priced = digest_row(id="v", name="v", covers=[3], dependencies=["x"], parts=["no_such_part"])      # parts the rate card does not have
    reg, refused, _ = run._register([own, priced, digest_row(id="x", name="x", covers=[1], completion_check="")])
    assert not reg and [x["key"][0] for x in run.rejections] == ["missing", "missing", "parts"], run.rejections
    assert run.rejections[1]["reason"].startswith("required field(s) missing") and run.rejections[2]["reason"].startswith("unknown rate-card parts")


def test_p123_a_refusal_for_what_money_refused_carries_the_money_rule_in_its_key(inbox_run):
    run = inbox_run
    big = digest_row(id="big", name="big", covers=[2], parts=["agent_file"] * 80)      # over the budget left
    run._register([digest_row(id="ok1", name="ok1", covers=[1]), digest_row(id="w", name="w", covers=[3], dependencies=["big"]), big])
    assert [x["key"] for x in run.rejections] == [["over_budget"], ["dependency_refused", "over_budget"]], run.rejections


def test_p123_a_dependency_that_registers_or_is_already_registered_is_no_refusal(inbox_run):
    run = inbox_run
    x = digest_row(id="x", name="x", covers=[1])
    reg, refused, _ = run._register([digest_row(id="w", name="w", covers=[2], dependencies=["x"]), x])      # W first, X fine
    assert [w["name"] for w in reg] == ["x", "w"] and not refused      # X is registered first, so it has the first id
    assert [w["id"] for w in reg] == ["W-1", "W-2"]
    reg2, refused2, _ = run._register([digest_row(id="z", name="z", covers=[3], dependencies=["x"])])      # a registered one, from an earlier call
    assert [w["name"] for w in reg2] == ["z"] and not refused2


def test_p123_deps_first_moves_only_what_a_dependency_requires(j2):
    r = lambda i, *d: {"id": i, "name": i.upper(), "dependencies": list(d)}
    names = lambda rows: [x["id"] for x in rows]
    ordered = [r("a"), r("b", "a"), r("c", "B")]
    assert names(j2.deps_first(ordered)) == ["a", "b", "c"]      # already in order: the same order (by id or by name)
    assert names(j2.deps_first([r("c", "B"), r("b", "a"), r("a")])) == ["a", "b", "c"]
    assert names(j2.deps_first([r("b", "a"), r("x"), r("a")])) == ["a", "b", "x"]      # the one that is needed first goes before its dependant only
    assert names(j2.deps_first([r("a", "b"), r("b", "a"), r("c")])) == ["b", "a", "c"]      # a cycle is cut where it closes, whatever it holds
    assert names(j2.deps_first([r("a", "a"), r("b", "nowhere")])) == ["a", "b"]      # itself and an unknown name are no dependency
    assert names(j2.deps_first([{"id": "a", "dependencies": "b"}, {"id": "b"}])) == ["a", "b"]      # a dependencies field that is no list is read as none
    assert j2.deps_first([]) == []


def test_p123_the_pair_sent_again_with_the_refused_one_fixed_is_not_left_out_and_both_register(inbox_run, monkeypatch):
    run = inbox_run
    agents = Agents(run, monkeypatch, identity=identity())      # nobody edits anything here
    keep, same, _ = run._drop_identical(pair(run))
    run._register(keep)
    assert [x["workflow"] for x in run.rejections] == ["x"] and "w" in run.dep_held      # D633 (P156): W is held
    again = pair(run)      # sent anew, as Adaptation's reply is parsed anew (a row's atoms are normalised in place when it is checked)
    fixed = [again[0], {**again[1], "completion_check": NEW_CHECK}]      # W unchanged, X fixed
    keep, same, _ = run._drop_identical(fixed)
    assert keep == fixed and same == [] and not agents.calls, (same, agents.calls)      # W is not "the same work as what the validator refused"
    reg, refused, _ = run._register(keep)
    assert sorted(w["name"] for w in reg) == ["w", "x"] and not refused


def test_p123_a_refused_row_sent_again_alone_is_still_left_out(inbox_run, monkeypatch):
    """BATCH_RULES holds only the rules that read the rest of the proposal: a row refused for its own field, resent unchanged, is the same work."""
    run = inbox_run
    keep, *_ = run._drop_identical(pair(run))
    run._register(keep)
    keep2, same, _ = run._drop_identical([pair(run)[1]])
    assert same == ["x"] and not keep2


# ---- P123 generality (owner's rule of 2026-12-09): the rule is read from the key, the row from its position, never from words ----------
def kinds(run):
    """The validator's events in order: (type, the row's name)."""
    return [(e["type"], e["detail"].split(":")[0]) for e in run.events if e["type"] in ("refused", "role_refusal")]


def test_p123_the_role_event_follows_the_rule_not_the_words_of_a_reason(inbox_run):
    """An audit row is refused for its role (`role_refusal`); a row refused only for its dependency on it is not, though its reason quotes the
    audit row's. Nor is one whose dependency is merely called "Audit's job"."""
    run = inbox_run
    run._register([digest_row(id="w", name="w", covers=[2], dependencies=["a"]), digest_row(id="a", name="a", covers=[1], kind="audit")])
    assert kinds(run) == [("role_refusal", "a"), ("refused", "w")]
    assert "Audit's job" in run.rejections[1]["reason"]      # the words are there; the label does not read them
    run.events.clear()
    run._register([digest_row(id="v", name="v", covers=[4], dependencies=["Audit's job"]),
                   digest_row(id="Audit's job", name="Audit's job", covers=[3], completion_check="")])
    assert kinds(run) == [("refused", "Audit's job")] and "v" in run.dep_held      # D633 (P156): an edit settles its root, so v is held


def change_plan(run, *allowed):
    run.change = {"id": "C-1", "phase": "plan", "allowed": list(allowed), "rows": []}
    run.changes = [{}]
    return run.change


def test_p123_a_change_resends_a_validator_refusal_and_not_money_by_the_rule_not_the_words(inbox_run):
    run = inbox_run
    c = change_plan(run, "big", "w_money", "bad", "w_bad", "left in the budget", "w_named")
    big = digest_row(id="big", name="big", covers=[2], parts=["agent_file"] * 80)      # over the budget left: Priority's, cut
    run._register([digest_row(id="w_money", name="w_money", covers=[3], dependencies=["big"]), big,
                   digest_row(id="w_bad", name="w_bad", covers=[4], dependencies=["bad"]), digest_row(id="bad", name="bad", covers=[5], completion_check=""),
                   digest_row(id="w_named", name="w_named", covers=[6], dependencies=["left in the budget"]),
                   digest_row(id="left in the budget", name="left in the budget", covers=[7], completion_check="")])
    assert [x["key"] for x in run.rejections if x["workflow"] in ("big", "w_money")] == [["over_budget"], ["dependency_refused", "over_budget"]]
    assert sorted(c["resend"]) == ["bad", "left in the budget"]      # a name with those words is no money refusal; the dependant of one is not resent
    assert sorted(run.dep_held) == ["w_bad", "w_named"] and not ({"w_bad", "w_named"} & set(c.get("cut") or ())), "D633 (P156): held, not cut"


def test_p123_the_money_key_is_the_rule_that_fired_not_a_reason_that_reads_alike(inbox_run):
    run = inbox_run
    run._register([digest_row(id="big", name="big", covers=[2], parts=["agent_file"] * 80),
                   digest_row("", id="named", name="it costs 9, over the 1 left in the budget", covers=[3])])      # a row refused for its own field, named like the money reason
    assert [x["key"] for x in run.rejections] == [["over_budget"], ["missing", ["completion_check"]]]


def test_p123_a_dependency_is_attributed_by_position_not_by_name(inbox_run):
    """Two refused rows with no name share the stand-in `?`; the dependant of the first one is told the first one's reason, not the last `?`'s."""
    run = inbox_run
    first = {**digest_row("", id="n1", covers=[1]), "name": ""}      # refused: no name and no completion_check
    second = {**digest_row(id="n2", covers=[2]), "name": ""}      # refused after it: no name
    dep = digest_row(id="w", name="w", covers=[3], dependencies=["n1"])
    run._register([first, second, dep])
    assert [x["key"][0] for x in run.rejections] == ["missing", "missing"], run.rejections      # D633 (P156): the dependant is held
    assert [x["workflow"] for x in run.rejections[:2]] == ["?", "?"]      # the log keeps the stand-in by name: nothing else reads it
    assert run.dep_held["w"]["why"].startswith("it depends on 'n1', which was refused in this same proposal (required field(s) missing: name, completion_check)")


def test_p123_what_a_refused_row_stated_is_what_makes_a_dependency_dead_not_a_sentinel_or_a_log_word(inbox_run):
    run = inbox_run
    run._agree([digest_row(id="w", name="w", covers=[2])])
    w = run.workflows[0]
    run._register([{**digest_row("", id="n1", covers=[1]), "name": ""}])      # refused, and it stated no name and no usable id
    run.rejections.append({"cycle": 1, "workflow": "plan", "reason": "the plan did not pass"})      # the plan's and the charter's rejections are logged by these words
    for word in ("?", "plan", "charter", "n2"):
        w["dependencies"] = [word]
        assert run._dead_deps(w) == {}, word      # a dependency that happens to be called so is no refused proposal
    run._register([digest_row("", id="n2", name="stated", covers=[3])])
    for stated in ("n2", "stated"):
        w["dependencies"] = [stated]
        assert run._dead_deps(w) == {stated: "refused"}      # but a refused row is known by what it stated itself, its id or its name


def test_p123_a_row_the_atom_check_drops_is_known_by_what_it_stated(inbox_run, monkeypatch):
    """The atom check refuses a row before registration; the next batch's dependency on it is dead by its id or name, never by a nameless stand-in."""
    run = inbox_run
    run.call = lambda fn, fmt, task, mock, **kw: {"workflows": []}
    monkeypatch.setattr(run, "_atom_problems", lambda w, pool=(): [])      # only the check the row states is in question
    row = lambda **kw: {"kind": "build", "check": "judge", "atoms": [{"verification": [{"type": "file-exists"}]}], **kw}
    bad = row(id="p1", name="stated", check="code")      # states `code` with no test check: refused
    nameless = row(id="p2", check="code")
    run._atoms_checked({"workflows": [bad, nameless, row(id="p3", name="fine")]}, "{}", "TASK", lambda: "{}")
    assert {x["workflow"] for x in run.rejections} == {"stated", "?"}
    assert run.refused_idents == {"p1", "stated", "p2"}      # what the refused rows stated; the good row and the stand-in are not in it


def test_p123_the_refused_reason_is_quoted_whole(inbox_run):
    run = inbox_run
    far = "z" * 400
    run._register([digest_row(id="w", name="w", covers=[2], dependencies=["x"]), digest_row(id="x", name="x", covers=[1], dependencies=[far])])
    x, = run.rejections
    assert len(x["reason"]) > 400 and x["reason"] in run.dep_held["w"]["why"]      # no cut at a number of characters; D633 (P156): w is held


def test_p123_every_rule_of_the_validator_is_a_row_of_the_table_that_says_what_it_is(j2):
    """A rule added to `_register` or the validator without a row in REJECT_RULES fails here, so it cannot be left out of NOT_EDITABLE or BATCH_RULES."""
    import ast
    src = (Path(__file__).resolve().parents[2] / "sutra_app" / "engine" / "j2.py").read_text(encoding="utf-8")
    tree = ast.parse(src)
    names = {c.args[2].elts[0].value for c in ast.walk(tree) if isinstance(c, ast.Call) and isinstance(c.func, ast.Attribute)
             and c.func.attr == "_reject" and len(c.args) == 3 and isinstance(c.args[2], ast.Tuple)}
    reg = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == "_register")
    rules = next(n.value for n in ast.walk(reg) if isinstance(n, ast.Assign) and [getattr(t, "id", None) for t in n.targets] == ["key_rules"]).elts
    names |= {e.elts[0].elts[0].value for e in rules} | {"unkeyed"}
    names |= {c.args[0].elts[0].elts[0].value for c in ast.walk(reg) if isinstance(c, ast.Call) and isinstance(c.func, ast.Attribute)
              and c.func.attr == "append" and getattr(c.func.value, "id", None) == "faults"}      # D633 (P156): the real run's faults, one refusal
    assert len(names) > 25 and names <= set(j2.REJECT_RULES), sorted(names - set(j2.REJECT_RULES))
    assert set(j2.REJECT_RULES) <= names | {"charter", "plan"}, sorted(set(j2.REJECT_RULES) - names)      # and no row for a rule that does not exist
    assert all(isinstance(f, set) and f <= {"money_or_scope", "batch"} for f in j2.REJECT_RULES.values())


def test_p123_the_two_sets_are_what_the_table_flags(j2):
    assert j2.NOT_EDITABLE == {"change_plan", "audit_job", "priority_refused", "counter_limit", "no_price", "parts", "floor", "sections_cost",
                               "cost_zero", "over_budget", "underpriced", "parked"}      # as they were before the table
    assert j2.BATCH_RULES == {"real_run_covers", "real_run_checks", "dependencies", "atom_problems", "dependency_refused",
                              "after_real_run"}      # P153 (D630): a real_run on another row of the batch settles it
    assert j2.NOT_EDITABLE.isdisjoint(j2.BATCH_RULES)
    assert [j2.rule_root(k) for k in (["dependency_refused", "over_budget"], ["over_budget"], ("dependency_refused",), [], ("missing", ["x"]))] == \
        ["over_budget", "over_budget", "dependency_refused", "", "missing"]


# ---- P124 (D601, SUT-60): a workflow whose dependency is refused, unfunded or skipped is held by code and goes to the Requester's one question
def dead_run(run, cause, dep="u"):
    """W registered with a dependency `dep` that will never be built, for `cause`: a refused proposal, a workflow Priority left unfunded
    (the budget cannot pay for it), or a send that was skipped."""
    if cause == "refused":
        run._agree([digest_row(id="w", name="w", covers=[2])])
        run.workflows[0]["dependencies"] = [dep]
        run._register([digest_row(id=dep, name=dep, covers=[1], completion_check="")])      # refused, so nothing is called u
        return run.workflows[0]
    run._agree([digest_row(id=dep, name=dep, covers=[1]), digest_row(id="w", name="w", covers=[2], dependencies=[dep])])
    run.workflows[0]["status"] = cause      # what Priority's HOLD (unfunded) and a capped send (skipped) leave
    return run.workflows[1]


def schedule_row(run, w):
    return run._schedule_rows([w])[0]


@pytest.mark.parametrize("cause", ["refused", "unfunded", "skipped"])
def test_p124_a_dependency_that_is_never_built_is_reported_as_dead_and_no_longer_as_waited_for(inbox_run, cause):
    run = inbox_run
    w = dead_run(run, cause)
    row = schedule_row(run, w)
    assert row["dead_dependencies"] == {"u": cause} and row["waits_for"] == [] and row["unknown_dependencies"] == [], row


@pytest.mark.parametrize("status", ["registered", "held", "running", "done", "parked"])
def test_p124_a_name_that_another_workflow_still_carries_is_not_dead(inbox_run, status):
    """u was left unfunded, and u was proposed again: the dependency waits for that one (or is met), it is not dead."""
    run = inbox_run
    w = dead_run(run, "unfunded")
    u = run.workflows[0]
    again = {**u, "id": "W-9", "status": status, "proposal_id": None}
    if status == "parked":      # left unbuilt on purpose: _park parks what waits for it (not changed here)
        again["status"], again["failure"] = "failed", ["parked", "left unbuilt"]
    run.workflows.append(again)
    row = schedule_row(run, w)
    assert "dead_dependencies" not in row and row["waits_for"] == ([] if status == "done" else ["u"]), (status, row)


def test_p124_a_failed_dependency_is_still_p94s(inbox_run):
    run = inbox_run
    w = dead_run(run, "unfunded")
    u = run.workflows[0]
    u["status"], u["failure"] = "failed", ["build", "x"]      # failed for real: P94 (D563) reads it, as before
    row = schedule_row(run, w)
    assert "dead_dependencies" not in row and row["failed_dependencies"] == ["u"] and row["waits_for"] == []


def test_p124_a_refused_name_that_a_workflow_took_later_is_not_dead(inbox_run):
    run = inbox_run
    w = dead_run(run, "refused")
    assert schedule_row(run, w)["dead_dependencies"] == {"u": "refused"}
    run._register([digest_row(id="u2", name="u", covers=[1])])      # a workflow of that name exists now
    assert "dead_dependencies" not in schedule_row(run, w)
    run.workflows[-1]["status"] = "failed"      # and it failed: P94's, not a refused name
    row = schedule_row(run, w)
    assert "dead_dependencies" not in row and row["failed_dependencies"] == ["u"]


def test_p124_the_coordination_prompt_names_a_dead_dependency_only_when_there_is_one(inbox_run, monkeypatch):
    run = inbox_run
    seen = recording(run, monkeypatch, lambda fn: fn == "coordination")
    run._agree([digest_row(id="w", name="w", covers=[2])])
    run._turn_coordination({"kind": "schedule"})
    assert "dead_dependencies" not in seen[-1][2]
    run.workflows[0]["dependencies"] = ["u"]
    run._register([digest_row(id="u", name="u", covers=[1], completion_check="")])
    run._turn_coordination({"kind": "schedule"})
    assert "dead_dependencies: " in seen[-1][2] and '"dead_dependencies": {"u": "refused"}' in seen[-1][2]


def coordinator(run):
    """Coordination as a model that does not notice: it names every waiting workflow ready and holds none."""
    def reply(fmt, task):
        todo = [w["id"] for w in run.workflows if w["status"] in ("registered", "held")]
        return {"say": "@Priority", "rule": "in order", "order": todo, "ready_now": todo, "holds": []}
    return reply


@pytest.mark.parametrize("cause,why", [("refused", "was refused by the validator"), ("unfunded", "could not be paid for under the budget"),
                                       ("skipped", "was skipped")])
def test_p124_a_workflow_that_needs_work_never_built_is_held_by_code_and_goes_to_the_requesters_one_question(inbox_run, monkeypatch, cause, why):
    run = inbox_run
    w = dead_run(run, cause)
    agents = Agents(run, monkeypatch, coordination=coordinator(run), identity=identity())      # the model names W ready and holds nothing
    run._turn_coordination({"kind": "schedule"})
    assert w["status"] == "held" and run.turn != "priority", (w["status"], run.turn)      # code held it
    assert run.paused and run.paused["kind"] == "question" and run.paused["about"] == ["scope"]      # no Adaptation bounce first
    q = run.paused["questions"][0]
    assert q["question"] == f"w cannot be built: it needs u, which {why}. Pick the option, or type what is right and the team goes on with that."
    assert q["options"] == ["Leave this part unbuilt and finish the rest (recommended)"]
    assert agents.count("identity") == 0 and agents.count("coordination", "YOU HOLD") == 0      # nobody edits a dependency; nobody is asked for fields
    answered(run, "Option 1")
    assert w["status"] == "failed" and w["failure"] == ["parked", f"it needs u, which {why}"] and not w["charged"]
    assert run.turn == "coordination"


@pytest.mark.parametrize("cause,written", [("unfunded", "W-1"), ("refused", "P-9")])
def test_p124_the_words_name_the_dependency_not_its_id(inbox_run, monkeypatch, cause, written):
    run = inbox_run
    if cause == "refused":
        run._agree([digest_row(id="w", name="w", covers=[2])])
        w = run.workflows[0]
        run._register([digest_row(id="P-9", name="q", covers=[1], completion_check="")])
    else:
        w = dead_run(run, cause)
    w["dependencies"] = [written]      # by the workflow's id, or the refused proposal's id
    Agents(run, monkeypatch, coordination=coordinator(run), identity=identity())
    run._turn_coordination({"kind": "schedule"})
    name = "q" if cause == "refused" else "u"
    assert run.paused["questions"][0]["question"].startswith(f"w cannot be built: it needs {name}, which ")


def test_p124_coordinations_own_words_for_the_hold_are_kept_in_the_chat(inbox_run, monkeypatch):
    run = inbox_run
    w = dead_run(run, "skipped")
    Agents(run, monkeypatch, coordination=lambda fmt, task: {"say": "@Priority", "rule": "r", "order": [w["id"]], "ready_now": [],
                                                              "holds": [{"id": w["id"], "missing": "the digest is not sent"}]}, identity=identity())
    run._turn_coordination({"kind": "schedule"})
    assert any("HOLD W-2: the digest is not sent" in m["text"] for m in run.chat) and run.paused      # its words; the question is code's


def test_p124_typed_words_do_not_free_it_it_is_left_unbuilt_when_held_again(inbox_run, monkeypatch):
    run = inbox_run
    w = dead_run(run, "unfunded")
    Agents(run, monkeypatch, coordination=coordinator(run), identity=identity())
    run._turn_coordination({"kind": "schedule"})
    answered(run, "Build it anyway.")      # Identity edits nothing that can bring u back
    assert w["status"] == "registered" and run.turn == "coordination"
    run._turn_coordination({"kind": "schedule"})      # held again, asked once already: left unbuilt, never lifted
    assert w["status"] == "failed" and w["failure"][0] == "parked" and not run.paused


def test_p124_other_work_goes_on_first_and_the_question_comes_when_nothing_else_can_run(inbox_run, monkeypatch):
    run = inbox_run
    w = dead_run(run, "unfunded")
    run._agree([digest_row(id="z", name="z", covers=[3])])
    Agents(run, monkeypatch, coordination=coordinator(run), identity=identity())
    run._turn_coordination({"kind": "schedule"})
    assert not run.paused and run.turn == "priority" and run.handoff["wid"] == "W-3" and w["status"] == "held"
    run.workflows[2]["status"] = "done"
    run._turn_coordination({"kind": "schedule"})
    assert run.paused and run.paused["kind"] == "question"


def test_p124_hold_fields_do_not_list_dependencies_and_the_skip_does_not_rely_on_it(inbox_run, monkeypatch):
    """The edit is skipped because the dependency is dead, not because HOLD_FIELDS happens to leave `dependencies` out: with it listed, nobody is asked."""
    assert "dependencies" not in j2_fields(inbox_run)      # the assumption the comment used to carry, now failing loudly if it changes
    run = inbox_run
    monkeypatch.setattr(sys.modules[type(run).__module__], "HOLD_FIELDS", j2_fields(run) + ("dependencies",))
    w = dead_run(run, "unfunded")
    agents = Agents(run, monkeypatch, coordination=coordinator(run), identity=identity())
    run._turn_coordination({"kind": "schedule"})
    assert w["status"] == "held" and run.paused and run.paused["kind"] == "question"
    assert agents.count("identity") == 0 and agents.count("coordination", "YOU HOLD") == 0


def j2_fields(run):
    return sys.modules[type(run).__module__].HOLD_FIELDS


def test_p124_a_hold_a_dispute_lifted_stays_lifted(inbox_run, monkeypatch):
    run = inbox_run
    w = dead_run(run, "unfunded")
    w["hold_override"] = True      # settled in a conflict: it can't be held again (the old rule, kept)
    Agents(run, monkeypatch, coordination=coordinator(run), identity=identity())
    run._turn_coordination({"kind": "schedule"})
    assert w["status"] == "registered" and run.turn == "priority" and run.handoff["wid"] == w["id"]


def test_p124_a_workflow_that_waits_for_live_work_is_not_held_by_code(inbox_run, monkeypatch):
    run = inbox_run
    run._agree([digest_row(id="u", name="u", covers=[1]), digest_row(id="w", name="w", covers=[2], dependencies=["u"])])
    Agents(run, monkeypatch, coordination=coordinator(run), identity=identity())
    run._turn_coordination({"kind": "schedule"})
    assert run.turn == "priority" and run.handoff["wid"] == "W-1" and run.workflows[1]["status"] == "registered"      # u first, w waits as before


def test_p124_a_hold_on_a_held_dependency_ends_in_the_one_question_and_parks_both(inbox_run, monkeypatch):
    """Pinned, not changed: a dependency that is itself held is settled by the hold's own path (D468), and parking it parks what waits for it."""
    run = inbox_run
    Agents(run, monkeypatch, coordination=holder(run, edit=False, when=lambda w: w["name"] == "u"), identity=identity())
    run._agree([digest_row(id="u", name="u", covers=[1]), digest_row(id="w", name="w", covers=[2], dependencies=["u"])])
    for n in range(12):
        if run.paused:
            break
        if run.turn == "coordination":
            run._turn_coordination({"kind": "schedule"})
        else:
            last_u = [w["id"] for w in run.workflows if w["name"] == "u"][-1]
            run._agree([digest_row(id=f"u{n}", name="u", covers=[1], replaces=[last_u], goal_gap=f"words {n}",
                                   completion_check=f"{NEW_CHECK}, take {n}")])
    assert run.paused and run.paused["kind"] == "question"
    answered(run, "Option 1")
    assert "u" in left(run) and "w" in left(run), left(run)


def test_p124_a_parked_dependency_is_not_changed_here(inbox_run):
    """Pinned, not changed: a workflow registered after its dependency was left unbuilt still waits for it (D601 'not covered')."""
    run = inbox_run
    w = dead_run(run, "unfunded")
    u = run.workflows[0]
    u["status"], u["failure"] = "failed", ["parked", "left unbuilt"]
    assert schedule_row(run, w)["waits_for"] == ["u"] and "dead_dependencies" not in schedule_row(run, w)


def test_p124_work_the_budget_could_not_pay_for_is_asked_about_at_the_first_hold_not_after_audit(inbox_run, monkeypatch):
    """End to end through Priority's own check: u is over the envelope, Priority holds it (unfunded), Coordination looks again."""
    run = inbox_run
    Agents(run, monkeypatch, priority=lambda fmt, task: {"say": "@Coordination no money", "decision": "HOLD", "next": "Coordination"},
           adaptation=lambda fmt, task: {"say": "nothing", "act": "PROPOSE", "workflows": [], "next": "Priority"}, identity=identity())
    run._agree([digest_row(id="u", name="u", covers=[1]), digest_row(id="w", name="w", covers=[2], dependencies=["u"])])
    run.workflows[0]["charged"] = False
    run.budget = 5      # u costs more than what is left
    run._recalc_spent()
    turns = []
    for _ in range(12):
        if run.paused or not run.turn:
            break
        turns.append(run.turn)
        run._dispatch_turn()
    assert [w["status"] for w in run.workflows] == ["unfunded", "held"], turns
    assert run.paused and run.paused["kind"] == "question" and "w cannot be built: it needs u, which could not be paid for" in run.paused["questions"][0]["question"]
    assert "audit" not in turns and "adaptation" not in turns, turns      # no Adaptation bounce, no Audit round: asked at the first hold


# ---- P123 (D601): the over_budget key comes from where the reason chain ended, not from comparing reason texts ------------

def test_p123_the_budget_key_is_for_a_row_whose_only_defect_is_the_budget(inbox_run):
    run = inbox_run
    run._register([digest_row(id="big", name="big", covers=[1], parts=["agent_file"] * 80)])      # priced right, over the budget left
    (rej,) = run.rejections
    assert rej["key"] == ["over_budget"] and "left in the budget" in rej["reason"]


def test_p123_a_rate_card_reason_wins_the_key_over_a_budget_that_is_also_short(inbox_run):
    """Both hold: the row is over the budget left and it is priced as a fix without a fix part. The reason the chain gives is the rate card's (the
    budget is its last rule), so the key is `underpriced`: a key that only asked whether the budget is short would say `over_budget`."""
    run = inbox_run
    run._register([digest_row(id="big", name="big", covers=[1], fixes=["F1"], parts=["agent_file"] * 80)])
    (rej,) = run.rejections
    assert rej["key"] == ["underpriced"] and rej["reason"].startswith("a fix is priced as a fix"), rej
    assert "left in the budget" not in rej["reason"]


def test_p123_a_rule_about_the_row_wins_the_key_over_a_budget_that_is_also_short(inbox_run):
    run = inbox_run
    run._register([digest_row("", id="big", name="big", covers=[1], parts=["agent_file"] * 80)])      # no completion_check, and over the budget
    (rej,) = run.rejections
    assert rej["key"][0] == "missing" and rej["reason"].startswith("required field(s) missing"), rej


# D780's differences: (what ours has, what J2's has)
P42_D780 = [('_OPTIONAL_ERRORS = {"ImportError", "ModuleNotFoundError", "Exception", "BaseException"}\n_NOT_RUN_DIRS = {"tests", "test", "__pycache__", "node_modules", ".venv", "venv", "site-packages", ".git"}\n\n\ndef _optional(handlers):\n    """Whether a try\'s handlers catch a failed import (a bare except, ImportError, ModuleNotFoundError or wider): what it imports is optional."""\n    for h in handlers:\n        kinds = h.type.elts if isinstance(h.type, ast.Tuple) else [h.type]\n        if h.type is None or any(isinstance(k, ast.Name) and k.id in _OPTIONAL_ERRORS for k in kinds):\n            return True\n    return False\n\n\ndef needed_imports(folder):\n    """D780: the modules the code of a built folder imports wherever the import stands (inside a function too), by their first name, when a\n    missing one would stop it: not one in a test, an installed folder (one with a pyvenv.cfg), an `if TYPE_CHECKING:` block or a `try` that\n    catches the failed import, and never a module of Python\'s own library (one only some platforms have, `fcntl`, `winreg`, included).\n    The Pulse run of 2026-12-21 imported google.auth and requests inside its functions, wrote no requirements.txt, and its first real run\n    failed on a ModuleNotFoundError that the look at the script\'s top-level imports had not seen."""\n    stdlib = set(getattr(sys, "stdlib_module_names", ())) | set(sys.builtin_module_names)\n    names = []\n\n    def walk(node, skip):\n        if isinstance(node, ast.Try):\n            inner = skip or _optional(node.handlers)\n            for n in node.body:\n                walk(n, inner)\n            for n in node.handlers + node.orelse + node.finalbody:\n                walk(n, skip)\n            return\n        if isinstance(node, ast.If) and "TYPE_CHECKING" in ast.dump(node.test):\n            for n in node.orelse:\n                walk(n, skip)\n            return\n        if not skip and isinstance(node, ast.Import):\n            names.extend(a.name.split(".")[0] for a in node.names)\n        elif not skip and isinstance(node, ast.ImportFrom) and not node.level and node.module and node.module != "__future__":\n            names.append(node.module.split(".")[0])\n        for n in ast.iter_child_nodes(node):\n            walk(n, skip)\n\n    for here, dirs, files in os.walk(folder):\n        dirs[:] = sorted(d for d in dirs if d not in _NOT_RUN_DIRS and not os.path.isfile(os.path.join(here, d, "pyvenv.cfg")))\n        for name in sorted(files):\n            if not name.endswith(".py") or name.startswith("test_") or name.endswith("_test.py") or name == "conftest.py":\n                continue\n            try:\n                with open(os.path.join(here, name), encoding="utf-8") as f:\n                    walk(ast.parse(f.read()), False)\n            except (OSError, SyntaxError, ValueError):\n                continue\n    return [n for n in dict.fromkeys(names) if n not in stdlib]\n\n\n', ''), ('    """The top-level imports of a script, and (D780) the imports the code of its folder needs wherever they stand (`needed_imports`), that do not\n    resolve with this python (the script\'s own folder counts, so a module built beside it resolves). Nothing is imported or run: only looked\n    up. None when the lookup could not run."""\n    names = list(dict.fromkeys(top_imports(script) + needed_imports(os.path.dirname(os.path.abspath(script)))))\n', '    """The top-level imports of a script that do not resolve with this python (the script\'s own folder counts, so a\n    module built beside it resolves). Nothing is imported or run: only looked up. None when the lookup could not run."""\n    names = top_imports(script)\n')]
