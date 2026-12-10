"""The router's side of a builder's shell (D612): a call that was given a shell is swept after it, whether it ended well or not, and a call that was not given one is left alone."""
from __future__ import annotations

import os

import pytest

from sutra_app.connectors import claude as claude_module
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.node_tools import NodeRights
from sutra_app.connectors.router import Router
from sutra_app.connectors.shell_gate import ShellFacts
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant
from tests.connectors.test_node_builder_tools import policy

pytestmark = pytest.mark.usefixtures("peers_unreadable")      # these test the other conditions of the shell (D612); the key probe has its own tests

TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")
YES = ShellFacts(platform="darwin", killed=False, j2_sandbox=None, backend=True, program=True, managed_policy=False, peers_hidden=True)
FULL = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")


@pytest.fixture
def folders(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    (tmp_path / "secret.txt").write_text("canary", encoding="utf-8")
    return os.path.realpath(root / "out"), os.path.realpath(root)


def grant_for(folders):
    return ToolGrant(tools=FULL, allow=(*FULL, "WebFetch(domain:*)"), cwd=folders[0], root=folders[1], usd=0.5, log_chars=10, sandbox=True, sandbox_ready=True)


@pytest.fixture
def router(fake, tmp_path, monkeypatch):
    monkeypatch.setattr(claude_module, "program_knows", lambda exe, keys: True)
    monkeypatch.setattr(claude_module, "program_accepts", lambda exe, settings, env=None: True)
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    router.node_rights = NodeRights((0, 1), "none")
    router.shell_facts = lambda: YES
    router.shell_accepts = lambda grant: True
    yield router
    router.close()


def test_a_call_with_a_shell_is_swept_after_it_and_a_call_without_one_is_not(fake, tmp_path, router, folders):
    fake.sequence("ok_plain").reply(text="built").reply(text="built")
    os.symlink(tmp_path / "secret.txt", os.path.join(folders[0], "index.html"))
    os.mkfifo(os.path.join(folders[0], "pipe"))
    result = router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    assert os.listdir(folders[0]) == [] and sorted(result.tool_record["swept"]) == ["index.html", "pipe"]
    os.symlink(tmp_path / "secret.txt", os.path.join(folders[0], "index.html"))
    router.shell_facts = lambda: ShellFacts()                          # the gate says no: no shell was given, so nothing is swept
    router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    assert os.listdir(folders[0]) == ["index.html"]


def test_a_call_that_fails_is_swept_too(tmp_path, router, folders, monkeypatch):
    monkeypatch.setattr(router, "_ask", lambda ask, on_progress=None: (_ for _ in ()).throw(RuntimeError("the call failed")))
    os.symlink(tmp_path / "secret.txt", os.path.join(folders[0], "index.html"))
    with pytest.raises(RuntimeError, match="the call failed"):
        router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant_for(folders)))
    assert os.listdir(folders[0]) == []


def test_the_tool_record_says_whether_the_call_had_a_shell_and_why_not(fake, tmp_path, router, folders):
    """The grant line can only say 'shell if verified'; what happened to THIS call is in its record: `offered`, or the named reason."""
    fake.sequence("ok_plain").reply(text="built").reply(text="built").reply(text="built").reply(text="built")
    asked = lambda grant=None: router.complete(CompletionRequest(system="s", user="u", tag=TAG, run_tools=grant or grant_for(folders))).tool_record
    assert asked()["shell"] == "offered"
    router.shell_facts = lambda: ShellFacts()
    assert asked()["shell"] == "kill_switch"
    router.shell_facts = lambda: ShellFacts(platform="darwin", killed=False, j2_sandbox="0", backend=True, program=True, managed_policy=False, peers_hidden=True)
    assert asked()["shell"] == "sandbox_bypassed"
    no_shell = grant_for(folders).model_copy(update={"tools": ("Read", "Write", "Edit"), "allow": ("Read", "Write", "Edit")})
    router.shell_facts = lambda: YES
    assert "shell" not in asked(no_shell)                                  # the gate was not asked: nothing to say
