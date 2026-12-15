"""D649 (R-1): a step of a project is fenced as any other run is. With the Claude program's own sandbox on AND ready, its builder keeps J2's
whole list (a shell and the web), and the call's settings turn the sandbox on (writes only in its folder, reads fenced, a start that fails
closed). Without a ready sandbox it gets the rights table's file tools, as before."""
from __future__ import annotations

import json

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


def test_the_grant_line_says_so():
    assert words(NARROWEST) == "own folder; shell and web sandboxed"
