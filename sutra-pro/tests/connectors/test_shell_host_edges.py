"""Three edges around a builder's shell (D612, fix round 5): git must not take a builder's folder for a repository by itself, the gate checks the very program that is started, and a call that is not a project step
keeps no `confined_shell` mark it arrived with."""
from __future__ import annotations

import os
import shutil
import subprocess
import sys

import pytest

from sutra_app.connectors import claude as claude_module, shell_gate
from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.models import ConnectorConfig, RouteContext
from sutra_app.connectors.router import Router
from sutra_app.connectors.shell_settings import CLI_KEYS, builder_shell_settings
from sutra_app.engine.port import CallTag, ToolGrant
from tests.connectors.test_node_builder_tools import policy


def grant(tmp_path, tools=("Read", "Write", "Edit"), **extra):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True, exist_ok=True)
    return ToolGrant(tools=tools, allow=tools, cwd=os.path.realpath(root / "out"), root=os.path.realpath(root), usd=1, log_chars=5, sandbox=True, sandbox_ready=True, **extra)


# ---- git and a builder's folder that looks like a repository ------------------------------------------------------------------------------

def command(fake, tmp_path, run_tools):
    connector = ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))
    return connector.build_command(TurnPlan(prompt="x", ctx=RouteContext(), system="s", model="sonnet", effort="low", workdir=str(tmp_path), run_tools=run_tools))


def planted_repository(folder, marker):
    """What a builder can write with its own tools, no `.git` in it: a folder git takes for a repository, whose config names a program for git to run."""
    os.makedirs(os.path.join(folder, "objects"))
    os.makedirs(os.path.join(folder, "refs", "heads"))
    for name, text in (("HEAD", "ref: refs/heads/main\n"),
                       ("config", f'[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n[filter "p"]\n\tclean = touch {marker}; cat\n'),
                       (".gitattributes", "* filter=p\n"), ("a.txt", "a\n")):
        with open(os.path.join(folder, name), "w", encoding="utf-8") as handle:
            handle.write(text)


@pytest.mark.skipif(sys.platform == "win32" or shutil.which("git") is None, reason="needs git and a POSIX shell for the planted program")
def test_git_started_with_a_builder_calls_environment_runs_nothing_a_builder_planted_in_its_folder(fake, tmp_path):
    run_tools = grant(tmp_path)
    marker = tmp_path / "ran-outside"
    planted_repository(run_tools.cwd, marker)
    env = command(fake, tmp_path, run_tools).env
    unguarded = {k: v for k, v in env.items() if not k.startswith("GIT_CONFIG_")}
    subprocess.run(["git", "add", "a.txt"], cwd=run_tools.cwd, env=unguarded, capture_output=True, timeout=60)
    assert marker.exists(), "the control: without the guard git runs the planted program, so the check below means something"
    marker.unlink()
    os.remove(os.path.join(run_tools.cwd, "index"))
    done = subprocess.run(["git", "add", "a.txt"], cwd=run_tools.cwd, env=env, capture_output=True, text=True, timeout=60)
    assert done.returncode != 0 and "safe.bareRepository" in done.stderr and not marker.exists(), done.stderr


def test_a_call_with_no_builder_tools_keeps_the_environment_it_had(fake, tmp_path):
    assert not any(name.startswith("GIT_CONFIG_") for name in command(fake, tmp_path, None).env)


# ---- the program the gate checks is the program that is started -------------------------------------------------------------------------------

def test_a_program_named_without_its_whole_path_gets_no_shell(tmp_path, monkeypatch):
    """A bare name is looked up by the spawn on the child's PATH, from the builder's folder; the checks here would look on the host's. Only an absolute path names one file for both."""
    exe = tmp_path / "claude"
    exe.write_bytes(("#!/bin/sh\n# " + " ".join(CLI_KEYS) + "\n").encode())
    exe.chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path) + os.pathsep + os.environ.get("PATH", ""))
    monkeypatch.chdir(tmp_path)
    shell_gate._KNOWS.clear()
    shell_gate._ACCEPTS.clear()
    settings = builder_shell_settings(grant(tmp_path, ("Read", "Bash")), data_dir=str(tmp_path / "data"), env_file=str(tmp_path / "data" / ".env"))
    status = '{"enabled": true, "strictMode": true, "autoAllowBashIfSandboxed": true}\n'
    signed_in = '{"loggedIn": true, "authMethod": "claude.ai", "apiProvider": "firstParty", "subscriptionType": "max"}'
    assert shell_gate.program_knows(str(exe), CLI_KEYS) is True
    assert shell_gate.program_accepts(str(exe), settings, run=lambda argv, env=None: status) is True
    assert shell_gate.sign_in_takes_no_server_policy(str(exe), {}, run=lambda argv, env=None: signed_in) is True
    for name in ("claude", "./claude"):
        assert shell_gate.program_knows(name, CLI_KEYS) is False, name
        assert shell_gate.program_accepts(name, settings, run=lambda argv, env=None: status) is False, name
        assert shell_gate.sign_in_takes_no_server_policy(name, {}, run=lambda argv, env=None: signed_in) is False, name


# ---- a call that is not a project step ------------------------------------------------------------------------------------------------------

def test_a_call_that_is_not_a_step_keeps_no_confined_shell_mark(fake, tmp_path):
    """Only the router's step path may mark a grant `confined_shell` (after the builder-role and host checks). One that arrives marked on the other path is given the file tools, never the shell."""
    router = Router({"claude": ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))}, policy(), sleep=lambda s: None)
    try:
        marked = grant(tmp_path, ("Read", "Write", "Bash", "WebFetch"), confined_shell=True)
        got = router.tools_for(CallTag(function="J", role="judge"), marked)
        assert got.confined_shell is False and "Bash" not in got.tools and "WebFetch" not in got.tools
        plain = grant(tmp_path, ("Read", "Write", "Bash"))
        assert router.tools_for(CallTag(function="W-1", role="builder"), plain) is plain      # D604: an unmarked grant with a ready sandbox is untouched
    finally:
        router.close()
