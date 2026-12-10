"""P152 (D628): a builder with no shell is never told to run, test or look anything up; one with a shell gets J2's texts as before. And what the engine asks to decide it (`llm.builder_shell`).

Mock J2 with builder tools on; no network, no model, no program is started.
"""
import json

import pytest

from sutra_app.engine import llm, winsandbox
from test_engine_patches import fresh_j2, mock_mode  # noqa: F401

OK = json.dumps({"say": "@Coordination wrote the files", "human_output": "I wrote it.", "atom_human_output": "The files.", "blocked": False,
                 "blocked_reason": None, "next": "Coordination"})
# what a builder (or the planner of its steps) must not be told when it has no shell: each is an ability it does not have
TOLD_TO_RUN = ("run commands", "runs commands", "Run a test with", "write it and run it", "test it, and use it", "test it on files you make",
               "search and fetch the web", "You may use the network", "commands that download", "a test you didn't run has not passed")


FT = "adding_tool"


@pytest.fixture(scope="module")
def j2(tmp_path_factory):
    """J2 with a type of the agent form (a folder with a test) made in its own type store, as Adaptation makes one."""
    base = tmp_path_factory.mktemp("j2-shell")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod:
        mod.j2_types.create(FT, "Adding tool", None, form="agent")
        mod._data_type.cache_clear()
        yield mod


def built(j2, tmp_path, monkeypatch, shell):
    """(the builder's system prompt, its task, the planner's atom rules) of one workflow of the agent form."""
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    monkeypatch.setattr(j2.llm, "builder_shell", lambda: shell)
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261210-100000-d628")
    run._apply_output(FT)
    run.goal, run.budget = {"statement": "a tool that adds two numbers", "done_when": ["add.py adds"]}, 100
    w = {"id": "W-1", "name": "Write the tool", "purpose": "the tool", "outputs": [f"{FT}/add.py"], "status": "registered", "calls_used": 0, "retries_used": 0,
         "cost": 5, "charged": True, "cycle": 1, "section": "W-1", "covers": [1], "covers_text": ["add.py adds"], "dependencies": [], "kind": "build",
         "envelope": {"model_call_limit": 1, "retry_limit": 0},
         "atoms": [{"id": "W-1.a1", "goal": "the tool", "expected_output": [], "verification": [{"text": "add.py exists", "type": "file-exists", "target": "add.py", "expect": True}]}]}
    run.workflows = [w]
    j2.add_workflow_agent("W-1")
    seen = {}

    def call(fn, fmt, prompt, mock, **kw):
        if kw.get("tools"):
            seen.setdefault("system", j2.system_prompt(fn, fmt, run._builder_for(fn)))
            seen.setdefault("task", prompt)
            (tmp_path / "runs" / "j2-20261210-100000-d628" / FT / "add.py").write_text("print(1)\n", encoding="utf-8")
        return json.loads(OK)
    run.call = call
    run._build_workflow({"wid": "W-1"})
    return seen["system"], seen["task"], run.ATOM_RULES


def test_a_builder_with_no_shell_is_told_so_and_asked_to_run_nothing(j2, tmp_path, monkeypatch):
    system, task, rules = built(j2, tmp_path, monkeypatch, False)
    for text in (system, task, rules):
        assert not [words for words in TOLD_TO_RUN if words in text]
    assert "You have no command line" in system and "web search or fetch" in system
    assert "Code runs your test after your call, with: python3 {target}" in task and "You cannot run it" in task
    assert "BUILDERS WORK WITH FILE TOOLS ONLY" in rules and "No builder in this run can run a command" in rules


def test_a_builder_with_a_shell_gets_j2s_texts_as_before(j2, tmp_path, monkeypatch):
    system, task, rules = built(j2, tmp_path, monkeypatch, True)
    assert "run commands, search and fetch the web" in system and "no command line" not in system
    assert "Run a test with: python3 {target}" in task and "write it and run it with exactly: python3 {target}" in task
    assert "BUILDERS WORK WITH TOOLS" in rules and "FILE TOOLS ONLY" not in rules


def test_the_workflow_still_completes_code_runs_the_test_the_builder_could_not(j2, tmp_path, monkeypatch):
    """A builder with file tools only writes the program and its test; code runs the test and the workflow is done."""
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    monkeypatch.setattr(j2.llm, "builder_shell", lambda: False)
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261210-100000-d629")
    run._apply_output(FT)
    run.goal, run.budget = {"statement": "a tool that adds two numbers", "done_when": ["add.py adds"]}, 100
    w = {"id": "W-1", "name": "Write the tool", "purpose": "the tool", "outputs": [f"{FT}/add.py"], "status": "registered", "calls_used": 0, "retries_used": 0,
         "cost": 5, "charged": True, "cycle": 1, "section": "W-1", "covers": [1], "covers_text": ["add.py adds"], "dependencies": [], "kind": "build",
         "envelope": {"model_call_limit": 1, "retry_limit": 0},
         "atoms": [{"id": "W-1.a1", "goal": "the tool", "expected_output": [], "verification": [{"text": "its test passes", "type": "test-passed", "target": "test_add.py", "expect": True}]}]}
    run.workflows = [w]
    j2.add_workflow_agent("W-1")
    out = tmp_path / "runs" / "j2-20261210-100000-d629" / FT

    def call(fn, fmt, prompt, mock, **kw):
        if kw.get("tools"):
            (out / "add.py").write_text("def add(a, b):\n    return a + b\n", encoding="utf-8")
            (out / "test_add.py").write_text("from add import add\nassert add(2, 3) == 5\nprint('ok')\n", encoding="utf-8")
        return json.loads(OK)
    run.call = call
    run._build_workflow({"wid": "W-1"})
    assert w["status"] == "done" and not w.get("checks_failed"), [m.get("text") for m in run.chat if m.get("who") == "system"]


def test_every_tools_prompt_file_has_its_twin(j2):
    """The files the data names for builders with tools, and the guide of each form that gives tools and tests, have a no-shell twin: a new one without it would tell a shell-less builder to run things."""
    from sutra_app.engine import j2_types
    raw = j2_types._read_types().get("builder_tools") or {}
    assert all(j2_types.no_shell_twin(raw[key]) for key in ("builder", "atom_rules"))
    for name, form in j2_types.forms().items():
        if form.get("test_runner") and form.get("builder"):
            assert j2_types.no_shell_twin(form["builder"]), name


# ---- the question the engine asks ------------------------------------------------------------------------------------------------

class Port:
    def __init__(self, says=True, provider="claude"):
        self.says, self.provider = says, provider

    def tools_provider(self):
        return self.provider

    def builder_shell(self, tag):
        if isinstance(self.says, Exception):
            raise self.says
        return self.says


def asked(monkeypatch, port, *, state="ready", windows=False):
    monkeypatch.setattr(llm, "MOCK", False)
    monkeypatch.setattr(llm, "_PORT", port)
    monkeypatch.delenv("J2_AGENT_TOOLS", raising=False)
    monkeypatch.setattr(llm, "sandbox_state", lambda *a, **k: llm.SandboxState(state, state != "off", "why", "reason"))
    monkeypatch.setattr(winsandbox, "is_windows", lambda: windows)
    return llm.builder_shell()


@pytest.mark.parametrize("says, state, windows, provider, want", [
    (True, "ready", False, "claude", True),
    (False, "ready", False, "claude", False),              # the gate says no
    (True, "broken", False, "claude", False),              # D604: the grant would be narrowed
    (True, "off", False, "claude", False),
    (True, "ready", True, "claude", False),                # D571: the program has no sandbox on Windows
    (True, "off", False, None, True),                      # no tools path: only the port's own word (a provider with its own sandbox)
    (False, "ready", False, None, False),
    (RuntimeError("cannot tell"), "ready", False, "claude", False),
])
def test_the_engine_asks_the_grant_it_would_send_and_the_port(monkeypatch, says, state, windows, provider, want):
    assert asked(monkeypatch, Port(says, provider), state=state, windows=windows) is want


def test_offline_or_with_a_port_that_has_no_word_for_it_the_texts_stay_j2s(monkeypatch):
    assert asked(monkeypatch, object()) is True
    monkeypatch.setattr(llm, "_PORT", Port(False))
    monkeypatch.setattr(llm, "MOCK", True)
    assert llm.builder_shell() is True
