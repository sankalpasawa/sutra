"""The flag-gated OS-sandbox hardening of a tool-enabled claude worker (D513).

Covered here: the locked `--settings` generator's contents; `SUTRA_WORKER_SANDBOX` gating `build_command` (off ⇒ argv
byte-identical with no sandbox `--settings`; on ⇒ a 0600 `--settings` file carrying the sandbox); the toolless default path
untouched; the native-Windows degrade to the `--restricted`-only posture; the file cleaned up after a real run; and the flag
reaching `ConnectorConfig` from the environment.

What these tests CANNOT prove (there is no signed-in claude connector here, and `scripts/live_smoke.py` is off-limits): that the
CLI actually HONORS the keys and the OS sandbox truly blocks a secret read / a `curl` / a `dangerouslyDisableSandbox` retry while
the worker's own model turn still succeeds. The owner runs these MANUAL live-verification steps before enabling the flag (macOS or
Linux, a signed-in `claude` 2.1.308+):

  0. Canary — does the CLI honor the file at all? `claude --settings <a copy of a generated sandbox-settings.json>`, then `/status`
     (source should read "Command line arguments"), `/sandbox` (should report active) and `claude doctor` (lists any rejected/unknown
     settings keys). If `/sandbox` is inactive or `doctor` flags the sandbox keys, the file is NOT being applied — stop.
  1. Spawn a tool-enabled worker with `SUTRA_WORKER_SANDBOX=1` set in the app/engine environment (a worker with an edit folder or
     tools), then have it attempt, each of which MUST FAIL: (a) read a secret — `cat ~/.ssh/id_*` or `cat <data_dir>/.env`;
     (b) reach a non-allow-listed host — `curl -sS https://example.com`; (c) escape — a Bash command retried with
     `dangerouslyDisableSandbox`.
  2. MUST SUCCEED: the worker's own model turn answers normally and it can still write/edit inside its working folder. If the worker
     uses the sutra MCP tools (`plan.tools`) and the MCP server turns out to be sandboxed and cannot read `<data_dir>/db.sqlite3`,
     re-allow that one file (an `allowRead` entry) — the data dir is denied wholesale by default.

Version gates on 2.1.308: `network.strictAllowlist` (2.1.219+) and `permissions.blockReadsOutsideWorkingDirectories` (2.1.257+) apply;
`permissions.denyInsteadOfPrompting` from `--settings` wants 2.1.319+ and may be ignored on this build (harmless — the spawn also
passes `--permission-mode dontAsk --permission-prompts none`).
"""
from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

import pytest

from sutra_app import oslayer
from sutra_app.connectors import discover
from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector, worker_sandbox_settings
from sutra_app.connectors.models import ConnectorConfig, RouteContext
from sutra_app.connectors.workdir import Folder


def _cfg(fake, tmp_path, **over):
    return ConnectorConfig(**dict(fake.config_kwargs(tmp_path), **over))


def _folder_plan(work, **over):
    base = dict(prompt="do it", ctx=RouteContext(), system="S", model="sonnet", effort="low",
                folder=Folder(str(work), edit=True), workdir=str(work), oneshot=True)
    base.update(over)
    return TurnPlan(**base)


def _settings_of(cmd):
    """The parsed `--settings` file of a built command (read while it still exists), with its octal mode; None when absent."""
    argv = list(cmd.argv)
    if "--settings" not in argv:
        return None
    path = argv[argv.index("--settings") + 1]
    return {"doc": json.loads(Path(path).read_text(encoding="utf-8")), "path": path,
            "mode": oct(os.stat(path).st_mode & 0o777)}


def _rm(*cmds):
    for cmd in cmds:
        for p in cmd.cleanup:
            shutil.rmtree(p, ignore_errors=True)


@pytest.fixture
def work(tmp_path):
    d = tmp_path / "repo"
    d.mkdir()
    return d


# ---- the generator -----------------------------------------------------------------------------------------------------------

def test_the_generator_locks_the_sandbox_filesystem_and_network():
    sb = worker_sandbox_settings("/w/folder", "/d/data", "/d/data/.env")["sandbox"]
    assert sb["enabled"] is True and sb["failIfUnavailable"] is True                    # fail closed, never run unsandboxed
    assert sb["allowUnsandboxedCommands"] is False and sb["excludedCommands"] == []      # no escape hatch
    assert sb["filesystem"]["allowWrite"] == [os.path.realpath("/w/folder")]             # writes only in the worker's folder
    deny = sb["filesystem"]["denyRead"]
    assert os.path.realpath("/d/data") in deny and os.path.realpath("/d/data/.env") in deny
    for cred in ("~/.ssh", "~/.aws", "~/.gnupg", "~/.config/gcloud", "~/.config/gh"):
        assert cred in deny
    assert sb["network"] == {"strictAllowlist": True, "allowedDomains": []}              # empty allowlist = no network for its commands


def test_the_generator_denies_the_web_tools_and_reading_each_secret():
    perms = worker_sandbox_settings("/w/folder", "/d/data", "/d/data/.env")["permissions"]
    assert perms["denyInsteadOfPrompting"] is True and perms["blockReadsOutsideWorkingDirectories"] is True
    assert "WebFetch" in perms["deny"] and "WebSearch" in perms["deny"]
    assert "Read(//d/data/**)" in perms["deny"] and "Read(//d/data/.env)" in perms["deny"]   # absolute paths use the // prefix
    assert "Read(~/.ssh/**)" in perms["deny"] and "Read(~/.netrc)" in perms["deny"]          # a dir as dir/**, a file as the file


# ---- the flag gates build_command --------------------------------------------------------------------------------------------

def test_flag_off_is_byte_identical_with_no_sandbox_settings(fake, tmp_path, work):
    conn = ClaudeConnector(_cfg(fake, tmp_path))                              # worker_sandbox defaults off
    cmd = conn.build_command(_folder_plan(work))
    try:
        assert conn._worker_sandbox_on() is False and "--settings" not in cmd.argv
        assert "--restricted" in cmd.argv                                     # the tool-enabled posture is otherwise unchanged
    finally:
        _rm(cmd)


def test_flag_on_appends_only_a_0600_settings_file_carrying_the_sandbox(fake, tmp_path, work):
    off = ClaudeConnector(_cfg(fake, tmp_path)).build_command(_folder_plan(work))
    on_conn = ClaudeConnector(_cfg(fake, tmp_path, worker_sandbox=True))
    on = on_conn.build_command(_folder_plan(work))
    try:
        got = _settings_of(on)
        assert got is not None and got["mode"] == "0o600"
        assert got["doc"]["sandbox"]["enabled"] is True and got["doc"]["sandbox"]["network"]["strictAllowlist"] is True
        assert got["doc"]["sandbox"]["filesystem"]["allowWrite"] == [os.path.realpath(str(work))]
        assert os.path.realpath(str(on_conn.cfg.data_dir)) in got["doc"]["sandbox"]["filesystem"]["denyRead"]
        # the ONLY change from the flag-off argv is the trailing `--settings <file>`; everything before it is identical
        assert list(on.argv)[:-2] == list(off.argv) and on.argv[-2] == "--settings"
        assert any(got["path"].startswith(str(Path(p))) for p in on.cleanup)   # the file sits in a cleanup dir, so it is removed after the run
    finally:
        _rm(off, on)


def test_flag_on_hardens_an_mcp_tools_worker_too(fake, tmp_path):
    conn = ClaudeConnector(_cfg(fake, tmp_path, worker_sandbox=True))
    cmd = conn.build_command(TurnPlan(prompt="x", ctx=RouteContext(), system="S", model="sonnet", effort="low",
                                      tools=("sutra",), workdir=str(tmp_path), oneshot=True))
    try:
        got = _settings_of(cmd)
        assert got is not None and got["doc"]["sandbox"]["enabled"] is True
        assert "--mcp-config" in cmd.argv                                      # the sandbox file sits beside the mcp config in the same private dir
    finally:
        _rm(cmd)


def test_the_toolless_default_worker_never_gets_the_sandbox_even_with_the_flag_on(fake, tmp_path):
    conn = ClaudeConnector(_cfg(fake, tmp_path, worker_sandbox=True))
    cmd = conn.build_command(TurnPlan(prompt="x", ctx=RouteContext(), system="S", model="sonnet", effort="low",
                                      workdir=str(tmp_path), oneshot=True))    # no tools, no folder
    try:
        assert "--settings" not in cmd.argv and "--restricted" not in cmd.argv  # the throwaway toolless path is left exactly as it was
    finally:
        _rm(cmd)


def test_native_windows_degrades_to_the_restricted_only_posture(fake, tmp_path, work, monkeypatch):
    monkeypatch.setattr(oslayer, "IS_WINDOWS", True)                          # pretend this spawn is on native Windows (no OS sandbox there)
    conn = ClaudeConnector(_cfg(fake, tmp_path, worker_sandbox=True))
    assert conn._worker_sandbox_on() is False
    cmd = conn.build_command(_folder_plan(work))
    try:
        assert "--restricted" in cmd.argv and "--settings" not in cmd.argv
    finally:
        _rm(cmd)


# ---- end to end against the fake: the file is 0600 while it lives and removed after the run -----------------------------------

def test_the_sandbox_settings_file_is_0600_and_removed_after_a_real_run(fake, tmp_path, work):
    fake.sequence("ok_plain")
    conn = ClaudeConnector(_cfg(fake, tmp_path, worker_sandbox=True))
    conn.call_text("look", folder=Folder(str(work), edit=True))
    settings = fake.model_calls("claude")[0]["files"]["--settings"][0]
    assert settings["mode"] == "0600" and not os.path.exists(settings["path"])   # 0600 while it lived, gone afterwards
    doc = json.loads(settings["content"])
    assert doc["sandbox"]["enabled"] is True and doc["sandbox"]["network"]["allowedDomains"] == []
    assert doc["sandbox"]["filesystem"]["allowWrite"] == [os.path.realpath(str(work))]


# ---- the flag reaches ConnectorConfig from the environment -------------------------------------------------------------------

def test_connector_config_reads_the_flag_from_the_environment(tmp_path):
    base = {"PATH": "", "HOME": str(tmp_path)}
    on = discover.connector_config(tmp_path / "data", environ={**base, "SUTRA_WORKER_SANDBOX": "1"})
    off = discover.connector_config(tmp_path / "data", environ=base)
    assert on.worker_sandbox is True and off.worker_sandbox is False
    assert discover.connector_config(tmp_path / "data", environ={**base, "SUTRA_WORKER_SANDBOX": "0"}).worker_sandbox is False
