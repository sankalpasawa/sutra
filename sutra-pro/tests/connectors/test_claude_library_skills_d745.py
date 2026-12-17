"""D745: with SUTRA_CLAUDE_SKILLS a tools call (a builder, Audit, Adaptation) gets the workflow library's skills through `--plugin-dir`, so Claude's Skill
tool loads one when it needs it. Checked live on CLI 2.1 (scratch run, 17 Dec): `--setting-sources ""` leaves out a project's `.claude/skills`, a
`--plugin-dir` folder still loads, and `--safe-mode` turns that plugin off too, so only such a call runs without `--safe-mode`. Off (the default), or
with no skill in the library, or a call without tools: the argv is what it was.
"""
from __future__ import annotations

import json
import os

import pytest

from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.discover import connector_config
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.policy import parse_policy
from sutra_app.connectors.router import Router
from sutra_app.engine import wf_skills_read
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant


def put_skill(lib, name, status="provisional", body="## Steps\n\n1. Do the thing.\n"):
    text = f"---\nname: {name}\ndescription: Use it for {name}.\n---\n{body}"
    folder = lib / "skills" / name
    (folder / "v1").mkdir(parents=True)
    (folder / "v1" / "SKILL.md").write_text(text, encoding="utf-8")
    (folder / "skill.json").write_text(json.dumps({"schema": "workflow-skill/1", "name": name, "status": status, "version": 1,
                                                   "versions": [{"version": 1, "sha": wf_skills_read.sha_of(text)}]}), encoding="utf-8")


@pytest.fixture
def library(tmp_path, monkeypatch):
    lib = tmp_path / "library"
    monkeypatch.setenv("J2_LIBRARY_DIR", str(lib))
    return lib


def builder_argv(fake, tmp_path, skills):
    fake.sequence("ok_plain").reply(text="built")
    cfg = ConnectorConfig(**{**fake.config_kwargs(tmp_path), "claude_skills": skills})
    router = Router({"claude": ClaudeConnector(cfg)}, parse_policy({"version": 1, "providers": {"claude": {"model": "sonnet", "max_concurrency": 4}},
                    "defaults": {"order": ["claude"], "effort_json": "low", "effort_text": "high", "timeout_s": 900, "max_attempts": 2, "retry_delays_s": [2, 5],
                                 "repair_rounds": 2, "max_calls_per_request": 6, "fallback_on_invalid_json": False, "tool_profile": "none", "idle_timeout_s": 120},
                    "rules": [], "rates": {}}), sleep=lambda s: None)
    folder = tmp_path / "run" / "out"
    folder.mkdir(parents=True)
    grant = ToolGrant(tools=("Read", "Write"), allow=("Read",), cwd=os.path.realpath(folder), root=os.path.realpath(folder.parent), usd=0.5, log_chars=10)
    try:
        router.complete(CompletionRequest(system="s", user="build it", tag=CallTag(function="W-1", role="builder"), run_tools=grant))
    finally:
        router.close()
    call, = fake.model_calls("claude")
    return call["argv"]


def test_the_flag_is_read_from_the_environment(tmp_path):
    assert connector_config(tmp_path, environ={"SUTRA_CLAUDE_SKILLS": "1", "PATH": ""}).claude_skills is True
    assert connector_config(tmp_path, environ={"PATH": ""}).claude_skills is False


def test_off_a_builder_call_is_as_before(fake, tmp_path, library):
    put_skill(library, "deck-writing")
    argv = builder_argv(fake, tmp_path, skills=False)
    assert "--plugin-dir" not in argv and "--disable-slash-commands" in argv and "--safe-mode" in argv
    assert "Skill" not in argv[argv.index("--tools") + 1].split(",")


def test_on_a_builder_call_gets_the_library_as_a_plugin_and_the_skill_tool(fake, tmp_path, library):
    put_skill(library, "deck-writing")
    argv = builder_argv(fake, tmp_path, skills=True)
    assert "--plugin-dir" in argv
    assert "Skill" in argv[argv.index("--tools") + 1].split(",") and "Skill" in argv[argv.index("--allowedTools") + 1].split(" ")
    assert "--disable-slash-commands" not in argv and "--safe-mode" not in argv
    assert argv[argv.index("--setting-sources") + 1] == "" and "--restricted" in argv      # the owner's settings, plugins and hooks stay out


def test_on_with_an_empty_library_nothing_changes(fake, tmp_path, library):
    argv = builder_argv(fake, tmp_path, skills=True)
    assert "--plugin-dir" not in argv and "--safe-mode" in argv and "--disable-slash-commands" in argv


def test_the_plugin_holds_only_what_the_library_hands_out(fake, tmp_path, library):
    put_skill(library, "deck-writing")
    put_skill(library, "old-way", status="dropped")
    put_skill(library, "changed-text")
    (library / "skills" / "changed-text" / "v1" / "SKILL.md").write_text("tampered", encoding="utf-8")
    conn = ClaudeConnector(ConnectorConfig(**{**fake.config_kwargs(tmp_path), "claude_skills": True}))
    cleanup: list[str] = []
    folder = conn._library_plugin(cleanup)
    assert cleanup == [folder]
    assert json.loads(open(os.path.join(folder, ".claude-plugin", "plugin.json")).read())["name"] == "sutra-library"
    assert sorted(os.listdir(os.path.join(folder, "skills"))) == ["deck-writing"]
    text = open(os.path.join(folder, "skills", "deck-writing", "SKILL.md")).read()
    assert text.startswith("---\nname: deck-writing\ndescription: ") and "1. Do the thing." in text
