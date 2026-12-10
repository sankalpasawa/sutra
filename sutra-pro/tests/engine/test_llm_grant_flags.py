"""What the engine puts on a builder grant for a shell (D612): the private paths, only when the sandbox is READY, and the step's byte limit. No model is called: a capture port records the grant `llm.ask` builds.

`ToolGrant.sandbox` and `sandbox_ready` come from one read of the sandbox state (`llm.grant_sandbox_flags`); their table and the single read are held by `test_llm_builder_grant_sandbox.py` (D604).
"""
from __future__ import annotations

import os

import pytest

from sutra_app.engine import llm


def state(name, on):
    return llm.SandboxState(name, on, "why", "reason")


@pytest.fixture
def capture(monkeypatch, tmp_path):
    seen = []

    class Port:
        def describe(self):
            return llm.PortInfo(provider="claude", model="m", mock=False)

        def complete(self, req, on_progress=None):
            seen.append(req.run_tools)
            return llm.CompletionResult(text="x", model="m", provider="claude")
    for name in ("J2_SANDBOX", "J2_SANDBOX_CMD"):
        monkeypatch.delenv(name, raising=False)
    llm.configure(Port(), mock=False)
    folder = tmp_path / "run" / "out"
    folder.mkdir(parents=True)
    tools = {"tools": ["Read", "Bash"], "allow": ["Read", "Bash"], "cwd": str(folder), "root": str(tmp_path / "run"), "usd": 1.0, "log_chars": 10}
    yield seen, tools
    llm.configure()


def test_ask_builds_the_grant_with_ready_and_the_private_paths_from_one_state(capture, monkeypatch, tmp_path):
    seen, tools = capture
    outside = tmp_path / "elsewhere"
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(outside / "claude"))
    monkeypatch.setenv("SUTRA_DATA_DIR", str(outside / "data"))
    monkeypatch.setenv("SUTRA_ENV_FILE", str(outside / "env-file"))
    monkeypatch.setattr(llm, "sandbox_state", lambda *a, **k: state("ready", True))
    monkeypatch.setattr(llm.winsandbox, "is_windows", lambda: False)
    llm.ask("s", "u", None, tools=tools)
    grant = seen[-1]
    assert (grant.sandbox, grant.sandbox_ready) == (True, True)
    for place in (outside / "claude", outside / "data", outside / "env-file"):          # a sign-in folder or data folder OUTSIDE the home folder is named too, so the shell's denyRead of `~/` is not the only lock
        assert os.path.expanduser(str(place)) in grant.private_paths
    assert any(p.endswith(".claude") for p in grant.private_paths) and any(p.endswith(".sutra-pro") for p in grant.private_paths)


@pytest.mark.parametrize("name, on", [("needs_setup", True), ("broken", True), ("off", False)])
def test_ask_marks_not_ready_states_not_ready_and_names_no_private_paths(capture, monkeypatch, name, on):
    seen, tools = capture
    monkeypatch.setattr(llm, "sandbox_state", lambda *a, **k: state(name, on))
    monkeypatch.setattr(llm.winsandbox, "is_windows", lambda: False)
    llm.ask("s", "u", None, tools=tools)
    grant = seen[-1]
    assert (grant.sandbox, grant.sandbox_ready, grant.private_paths, grant.confined_shell) == (on, False, (), False)


def test_ask_on_windows_is_never_ready_even_when_the_state_is(capture, monkeypatch):
    seen, tools = capture
    monkeypatch.setattr(llm, "sandbox_state", lambda *a, **k: state("ready", True))
    monkeypatch.setattr(llm.winsandbox, "is_windows", lambda: True)
    llm.ask("s", "u", None, tools=tools)
    assert (seen[-1].sandbox, seen[-1].sandbox_ready) == (False, False)


def test_ask_carries_the_steps_byte_limit_into_the_grant_for_the_sweep(capture, monkeypatch):
    """The sweep after a call that had a shell removes a file over the step's own byte limit (J2_AGENT_MAX_BYTES); the grant is how that number reaches it. Unknown is 0, which removes nothing."""
    seen, tools = capture
    monkeypatch.setattr(llm, "sandbox_state", lambda *a, **k: state("ready", True))
    monkeypatch.setattr(llm.winsandbox, "is_windows", lambda: False)
    llm.ask("s", "u", None, tools={**tools, "max_bytes": 4321})
    assert seen[-1].max_bytes == 4321
    llm.ask("s", "u", None, tools={k: v for k, v in tools.items() if k != "max_bytes"})
    assert seen[-1].max_bytes == 0


def test_mock_mode_builds_no_grant(monkeypatch, tmp_path):
    seen = []

    class Port:
        def describe(self):
            return llm.PortInfo(provider="stub", model="m", mock=True)

        def complete(self, req, on_progress=None):
            seen.append(req.run_tools)
            return llm.CompletionResult(text="x", model="m", provider="stub")
    llm.configure(Port(), mock=True)
    try:
        folder = tmp_path / "f"
        folder.mkdir()
        llm.ask("s", "u", lambda *a, **k: "x", tools={"tools": ["Read"], "allow": ["Read"], "cwd": str(folder), "root": str(tmp_path), "usd": 1.0, "log_chars": 10})
    finally:
        llm.configure()
    assert all(grant is None for grant in seen)
