"""D604: what `llm.ask` tells the router about the sandbox, and a record of the call that is the call's own.

The router decides a builder call's tools from two facts the engine puts on the `ToolGrant`: `sandbox` (on, and not native Windows) and `sandbox_ready` (the state is `ready`). The
Windows clause and the readiness clause live in `llm.grant_sandbox_flags`, called from `llm.ask`; the router tests build grants by hand, so these tests drive `llm.ask` itself with a
recording port and feed what it built to the router. `LAST_META`, the record of the call that just ended, is one for each thread: two runs in one process cannot write into each other's.
No model is called.
"""
from __future__ import annotations

import itertools
import threading

import pytest

from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.engine import llm
from sutra_app.engine.port import CallTag, CompletionResult

FULL_TOOLS = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")


def policy():
    return parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4}},
                         "defaults": {"order": ["claude"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2,
                                      "retry_delays_s": [2, 5], "repair_rounds": 2, "max_calls_per_request": 6, "fallback_on_invalid_json": False,
                                      "tool_profile": "none", "idle_timeout_s": 120}, "rules": [], "rates": {}})


def state(name, on):
    return llm.SandboxState(name, on, "why", "reason")


@pytest.mark.parametrize("name, on, windows, expected", [
    ("ready", True, False, (True, True)),
    ("needs_setup", True, False, (True, False)),
    ("broken", True, False, (True, False)),
    ("off", False, False, (False, False)),
    ("ready", True, True, (False, False)),               # native Windows: the Claude CLI has no sandbox J2 can vouch for (D571), whatever the state says
    ("needs_setup", True, True, (False, False)),
    ("broken", True, True, (False, False)),
    ("off", False, True, (False, False)),
])
def test_grant_sandbox_flags_table(name, on, windows, expected):
    assert llm.grant_sandbox_flags(state(name, on), windows) == expected


@pytest.mark.parametrize("pair, windows", list(itertools.product((("ready", True), ("needs_setup", True), ("broken", True), ("off", False)), (True, False))))
def test_the_old_flag_keeps_its_old_meaning_and_ready_implies_on(pair, windows):
    name, on = pair
    got_on, ready = llm.grant_sandbox_flags(state(name, on), windows)
    assert got_on == (on and not windows)
    assert not ready or got_on


@pytest.fixture
def capture(llm_reset, monkeypatch, tmp_path):
    seen = []

    class Port:
        def describe(self):
            return llm.PortInfo(provider="claude", model="m", mock=False)

        def complete(self, req, on_progress=None):
            seen.append(req.run_tools)
            return CompletionResult(text="x", model="m", provider="claude", tool_record={"allowed": list(req.run_tools.allow)})

    for name in ("J2_SANDBOX", "J2_SANDBOX_CMD"):
        monkeypatch.delenv(name, raising=False)
    llm.configure(Port(), mock=False)
    folder = tmp_path / "run" / "out"
    folder.mkdir(parents=True)
    tools = {"tools": list(FULL_TOOLS), "allow": [*FULL_TOOLS, "WebFetch(domain:*)"], "cwd": str(folder), "root": str(tmp_path / "run"), "usd": 1.0, "log_chars": 10}
    yield seen, tools
    llm.configure()


def set_world(monkeypatch, name, on, windows):
    monkeypatch.setattr(llm, "sandbox_state", lambda *a, **k: state(name, on))
    monkeypatch.setattr(llm.winsandbox, "is_windows", lambda: windows)


def routed(grant):
    """What the router starts an ordinary (not a step) call with, given the grant `llm.ask` built."""
    return Router({}, policy(), sleep=lambda s: None).tools_for(CallTag(function="W-1", role="builder"), grant)


def test_on_windows_the_grant_says_no_sandbox_and_the_router_takes_the_shell_and_web_away(capture, monkeypatch):
    """F2: the whole Windows guarantee is this clause in `llm.ask`. A sandbox state that says ready changes nothing there."""
    seen, tools = capture
    set_world(monkeypatch, "ready", True, windows=True)
    llm.ask("s", "u", None, tools=tools)
    grant = seen[-1]
    assert (grant.sandbox, grant.sandbox_ready) == (False, False)
    assert "Bash" not in routed(grant).tools and "WebFetch" not in routed(grant).tools


def test_a_sandbox_that_is_on_but_broken_gets_the_same_list_as_no_sandbox(capture, monkeypatch):
    """F1: `sandbox` is true for a broken sandbox (J2's own launches then fail closed); the shell is not stopped by that, so the router does not trust it."""
    seen, tools = capture
    set_world(monkeypatch, "broken", True, windows=False)
    llm.ask("s", "u", None, tools=tools)
    grant = seen[-1]
    assert (grant.sandbox, grant.sandbox_ready) == (True, False)
    assert "Bash" not in routed(grant).tools and "WebFetch" not in routed(grant).tools


def test_a_ready_sandbox_off_windows_keeps_the_whole_list_untouched(capture, monkeypatch):
    seen, tools = capture
    set_world(monkeypatch, "ready", True, windows=False)
    llm.ask("s", "u", None, tools=tools)
    grant = seen[-1]
    assert (grant.sandbox, grant.sandbox_ready) == (True, True)
    assert routed(grant) is grant and "Bash" in grant.tools


def test_the_state_is_read_once_for_each_grant(capture, monkeypatch):
    """One read: `sandbox` and `sandbox_ready` cannot come from two moments."""
    seen, tools = capture
    reads = []
    monkeypatch.setattr(llm, "sandbox_state", lambda *a, **k: reads.append(1) or state("ready", True))
    monkeypatch.setattr(llm.winsandbox, "is_windows", lambda: False)
    llm.ask("s", "u", None, tools=tools)
    assert len(reads) == 1


# ---- LAST_META is the record of the calling thread's call ----------------------------------------------------------------------

def test_last_meta_keeps_the_mapping_the_engine_and_its_tests_use():
    meta = llm.LAST_META
    meta.clear()
    meta.update(a=1)
    meta["b"] = 2
    assert dict(meta) == {"a": 1, "b": 2} and meta == {"a": 1, "b": 2} and meta.get("a") == 1 and "b" in meta and len(meta) == 2
    assert isinstance(meta, dict) and {**meta} == {"a": 1, "b": 2} and meta.copy() == {"a": 1, "b": 2} and list(meta.items()) == [("a", 1), ("b", 2)]      # still a dict, as J2 and the shim tests have it
    del meta["a"]
    assert list(meta) == ["b"]
    meta.clear()
    assert meta == {} and not meta


def test_each_thread_has_its_own_record():
    llm.LAST_META.clear()
    llm.LAST_META["mine"] = 1
    seen = {}

    def other():
        seen["start"] = dict(llm.LAST_META)
        llm.LAST_META["theirs"] = 2
        llm.LAST_META.clear()

    t = threading.Thread(target=other)
    t.start()
    t.join()
    assert seen["start"] == {} and dict(llm.LAST_META) == {"mine": 1}, "the other thread neither saw nor cleared this thread's record"
    llm.LAST_META.clear()


def test_a_call_that_ends_in_another_thread_does_not_overwrite_the_record_of_this_one(capture):
    """F4(b): a call A has ended and its caller has not yet read the record; a call B in another thread ends meanwhile. A reads its own grant, not B's."""
    seen, tools = capture
    a_done, b_done, a_read = threading.Event(), threading.Event(), {}

    def call_a():
        llm.ask("s", "u", None, tools={**tools, "allow": ["Read", "Write"], "tools": ["Read", "Write"]})
        a_done.set()
        assert b_done.wait(10)
        a_read["allowed"] = llm.LAST_META.get("allowed")

    thread = threading.Thread(target=call_a)
    thread.start()
    assert a_done.wait(10)
    llm.ask("s", "u", None, tools={**tools, "allow": ["Bash"], "tools": ["Bash"]})        # B, from this thread, ends after A has and before A reads
    assert llm.LAST_META.get("allowed") == ["Bash"]
    b_done.set()
    thread.join(10)
    assert a_read["allowed"] == ["Read", "Write"]
