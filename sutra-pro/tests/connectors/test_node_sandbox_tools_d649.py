"""D649 (R-1): a step of a project is fenced as any other run is. With the Claude program's own sandbox on AND ready, its builder keeps J2's
whole list (a shell and the web), and the call's settings turn the sandbox on (writes only in its folder, reads fenced, a start that fails
closed). Without a ready sandbox it gets the rights table's file tools, as before."""
from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from test_node_builder_tools import FULL_TOOLS, NODE_TAG, builder_grant, command_of, folders, rig, run, value  # noqa: F401

from sutra_app.connectors.node_tools import NodeRights
from sutra_app.orchestrator.builder_rights import NARROWEST, words


def _argv(fake, tmp_path, grant):
    fake.sequence("ok_plain").reply(text="built")
    router = rig(fake, tmp_path, NodeRights((0, 1), "none"))
    try:
        run(router, grant, NODE_TAG)
        return command_of(fake)
    finally:
        router.close()


def test_a_step_with_a_ready_sandbox_keeps_the_shell_and_the_web_inside_the_sandbox(fake, tmp_path, folders):
    argv = _argv(fake, tmp_path, builder_grant(folders, sandbox=True))
    assert value(argv, "--tools") == ",".join(FULL_TOOLS)
    fence = json.loads(value(argv, "--settings"))["sandbox"]
    assert fence["enabled"] is True and fence["allowUnsandboxedCommands"] is False and fence["failIfUnavailable"] is True
    assert fence["filesystem"]["allowWrite"] == [folders[0]] and "~/" in fence["filesystem"]["denyRead"]


def test_a_step_whose_sandbox_is_on_but_not_ready_gets_the_file_tools_only(fake, tmp_path, folders):
    grant = builder_grant(folders, sandbox=True).model_copy(update={"sandbox_ready": False})
    argv = _argv(fake, tmp_path, grant)
    assert value(argv, "--tools") == "Read,Write,Edit,Glob,Grep"


@pytest.mark.parametrize("ready,windows", [(True, False), (False, False), (False, True), (True, True)])
def test_the_grant_line_names_the_tools_the_router_really_gives_d792(fake, tmp_path, folders, monkeypatch, ready, windows):
    """D792: the line was one sentence for every step; on native Windows and with the sandbox not ready the router drops the shell
    (and, off Windows, the web), and the record still said "shell and web sandboxed". On Windows with the app's own sandbox ready
    the builder gets its command line in that sandbox (D768)."""
    from sutra_app.connectors.router import Router
    from sutra_app.engine import winsandbox
    monkeypatch.setattr(winsandbox, "is_windows", lambda: windows)
    grant = builder_grant(folders, sandbox=ready and not windows).model_copy(update={"sandbox_ready": ready and not windows, "own_sandbox": ready and windows})
    tools = value(_argv(fake, tmp_path, grant), "--tools").split(",")
    line = words(NARROWEST, ready=ready, windows=windows)
    assert ("Bash" in tools) == ("shell and" in line), (tools, line)
    assert ("WebSearch" in tools) == ("web" in line), (tools, line)
    assert ("shell and web sandboxed" in line) == (ready and not windows), line
    assert len(line) <= 35, "no longer than the old line, so the longest grant line still fits in 200 (D387)"
    got = Router.tools_for(SimpleNamespace(node_rights=None, live_cap=None), NODE_TAG, grant)
    assert bool(got.commands) == ("sandboxed commands" in line), (got.commands, line)


def test_the_grant_line_says_so():
    assert words(NARROWEST, ready=True, windows=False) == "own folder; shell and web sandboxed"
    assert words(NARROWEST, ready=False, windows=False) == "own folder; file tools only"      # D792
