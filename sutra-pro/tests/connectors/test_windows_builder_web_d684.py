"""D684 (the owner, 15 Dec 2026): on native Windows a builder keeps the web tools J2 asked for. The Claude program has no sandbox there (D571), so
the router narrows every builder grant (D604, D649); before this the web went with the shell, and a research workflow could open no page (D683).
The shell stays out on Windows, and a macOS or Linux sandbox that is not ready still gives the file tools only."""
from __future__ import annotations

import pytest

from sutra_app.connectors import node_tools
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.engine import winsandbox
from sutra_app.engine.port import CallTag, ToolGrant

FULL_TOOLS = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")
FULL_ALLOW = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)")
PLAIN_TAG = CallTag(function="W-1", role="builder", purpose="agent_turn")
NODE_TAG = CallTag(function="W-1", role="builder", purpose="agent_turn", node_id="nd_0123456789ab")


def windows_grant(tmp_path, tools=FULL_TOOLS, allow=FULL_ALLOW):
    out = tmp_path / "out"
    out.mkdir(exist_ok=True)
    return ToolGrant(tools=tools, allow=allow, cwd=str(out), root=str(tmp_path), usd=0.5, log_chars=10, sandbox=False, sandbox_ready=False)


@pytest.fixture
def router():
    return Router({}, parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4}},
                                    "defaults": {"order": ["claude"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2,
                                                 "retry_delays_s": [2, 5], "repair_rounds": 2, "max_calls_per_request": 6,
                                                 "fallback_on_invalid_json": False, "tool_profile": "none", "idle_timeout_s": 120},
                                    "rules": [], "rates": {}}), sleep=lambda s: None)


@pytest.mark.parametrize("tag", [PLAIN_TAG, NODE_TAG])
def test_a_windows_builder_keeps_the_web_and_never_the_shell(router, tmp_path, monkeypatch, tag):
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    got = router.tools_for(tag, windows_grant(tmp_path))
    assert "WebSearch" in got.tools and "WebFetch" in got.tools and "Bash" not in got.tools
    assert "WebFetch(domain:*)" in got.allow and "WebSearch" in got.allow and not any(r.startswith("Bash") for r in got.allow)
    assert got.confined is False, "it holds more than the file tools (D619)"
    assert {"Read", "Write", "Edit"} <= set(got.tools)


def test_a_grant_without_web_tools_gets_none_added(router, tmp_path, monkeypatch):
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    got = router.tools_for(PLAIN_TAG, windows_grant(tmp_path, tools=("Read", "Write"), allow=("Read", "Write")))
    assert not set(got.tools) & set(node_tools.WEB_TOOLS) and got.confined is True


def test_off_windows_a_sandbox_that_is_not_ready_still_gives_the_file_tools_only(router, tmp_path, monkeypatch):
    monkeypatch.setattr(winsandbox, "is_windows", lambda: False)
    unready = windows_grant(tmp_path).model_copy(update={"sandbox": True})
    got = router.tools_for(PLAIN_TAG, unready)
    assert not set(got.tools) & {"Bash", "WebSearch", "WebFetch"} and got.confined is True
