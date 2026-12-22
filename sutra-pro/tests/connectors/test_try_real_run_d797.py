"""D797 (P280, R-133): pulse-slack-30 learned how the real run's sandbox treats its program only from failed real dry runs (a flag `claude
--help` hides; a Gmail client that went around the proxy). A builder whose workflow has a real run is now offered `try_real_run`: its
program run by `j2.real_run` in the real run's sandbox, with the plan's hosts, no key file, no sign-in and a short time limit."""
from __future__ import annotations

import json
import os

import pytest

from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.tools import page_tools, trial_tools
from sutra_app.connectors.tools.mcp_server import McpServer
from sutra_app.engine import j2


def test_the_page_server_offers_the_trial_only_with_the_real_runs_hosts(fake, tmp_path):
    conn = ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))
    out = str(tmp_path / "run" / "out")
    plain = conn._page_server(out)
    assert "--trial-hosts" not in plain["args"] and "J2_DATA_DIR" not in plain["env"]
    tried = conn._page_server(out, None, ("gmail.googleapis.com", "slack.com"))
    assert json.loads(tried["args"][tried["args"].index("--trial-hosts") + 1]) == ["gmail.googleapis.com", "slack.com"]
    assert "J2_DATA_DIR" in tried["env"]      # the program's own environment is found where code keeps it


def test_the_trial_is_a_real_run_with_no_key_file_and_a_short_limit(tmp_path, monkeypatch):
    seen = {}

    def fake_real_run(out_dir, rr, timeout, *a, **k):
        seen.update(out=out_dir, rr=rr, timeout=timeout, sandbox=os.environ.get("J2_SANDBOX"), scratch=os.path.isdir(rr["folder"]))
        return {"ran": True, "exit": 0, "evidence": "ok", "stdout": "hi", "stderr": "", "seconds": 0.1, "sha256": {}}

    monkeypatch.delenv("J2_SANDBOX", raising=False)
    monkeypatch.setattr(j2, "real_run", fake_real_run)
    root = tmp_path / "out"
    root.mkdir()
    server = McpServer(trial_tools.tool_specs(str(root), ["slack.com"]))
    r = server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                       "params": {"name": trial_tools.NAME, "arguments": {"command": ["python3", "pulse.py", "--dry-run"]}}})["result"]
    assert not r.get("isError")
    assert json.loads(r["content"][0]["text"]) == {"ran": True, "exit": 0, "evidence": "ok", "stdout": "hi", "stderr": "", "seconds": 0.1}
    assert seen["rr"]["hosts"] == ["slack.com"] and seen["rr"]["secret_files"] == {} and "sign_ins" not in seen["rr"]
    assert seen["timeout"] == trial_tools.SECONDS and seen["sandbox"] == "1" and seen["scratch"]
    assert not os.path.exists(seen["rr"]["folder"])      # the scratch folder is gone afterwards


@pytest.mark.parametrize("bad", [None, [], "python3 x.py", [1]])
def test_a_command_that_is_not_a_list_of_words_is_refused(tmp_path, bad):
    server = McpServer(trial_tools.tool_specs(str(tmp_path), []))
    r = server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                       "params": {"name": trial_tools.NAME, "arguments": {"command": bad}}})["result"]
    assert r["isError"]


def test_the_tool_name_the_cli_allows_is_the_servers():
    assert page_tools.TRIAL_TOOL == f"mcp__{page_tools.SERVER_NAME}__{trial_tools.NAME}"
