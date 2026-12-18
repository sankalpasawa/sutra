"""D750: every tools call (a builder, Audit) gets `page_check`, a browser that Sutra's own MCP server runs outside the CLI's sandbox (Chrome
does not start inside it), limited to the call's own folder. Checked live on CLI 2.1 (18 Dec): a sandboxed haiku call connected to the server,
ran two clicks and a text check, and got the screenshot back as an image.
"""
from __future__ import annotations

import base64
import json
import os

import pytest

from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.tools import page_tools
from sutra_app.connectors.tools.mcp_server import McpServer
from sutra_app.engine import j2_check
from test_claude_library_skills_d745 import builder_argv, library      # noqa: F401  (library is a fixture)


def call(root, arguments):
    server = McpServer(page_tools.tool_specs(str(root)))
    return server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "page_check", "arguments": arguments}})["result"]


def test_a_builder_call_is_given_the_page_tool_for_its_own_folder(fake, tmp_path, library):
    argv = builder_argv(fake, tmp_path)
    assert "--mcp-config" in argv and "--strict-mcp-config" in argv
    assert page_tools.TOOL in argv[argv.index("--allowedTools") + 1].split(" ")
    entry = ClaudeConnector(ConnectorConfig(**fake.config_kwargs(tmp_path)))._page_server(str(tmp_path / "run" / "out"))
    assert entry["args"][-2:] == ["--root", os.path.realpath(tmp_path / "run" / "out")]
    assert set(entry["env"]) == {"PYTHONPATH"}      # a path, never a secret


def test_a_page_outside_the_folder_is_refused(tmp_path):
    (tmp_path / "site").mkdir()
    (tmp_path / "secret.html").write_text("<p>no</p>")
    os.symlink(tmp_path / "secret.html", tmp_path / "site" / "link.html")
    for name in ("../secret.html", "link.html", str(tmp_path / "secret.html")):
        r = call(tmp_path / "site", {"file": name})
        assert r["isError"] and json.loads(r["content"][0]["text"])["error"]["code"] == "outside"
    r = call(tmp_path / "site", {"steps": "click #a"})
    assert r["isError"] and "list of strings" in r["content"][0]["text"]


@pytest.mark.skipif(not j2_check.find_chrome(), reason="needs Chrome")
def test_the_page_runs_with_its_own_files_and_comes_back_with_steps_and_a_picture(tmp_path):
    (tmp_path / "app.js").write_text("document.getElementById('go').onclick=()=>{const n=document.getElementById('n');n.textContent=+n.textContent+1}")
    (tmp_path / "index.html").write_text('<!doctype html><html><head><script src="app.js" defer></script></head>'
                                         '<body><button id="go">add</button><p id="n">0</p></body></html>')
    r = call(tmp_path, {"steps": ["click #go", "click #go", "expect-text #n 2"]})
    assert not r["isError"]
    body = json.loads(r["content"][0]["text"])
    assert body["steps"]["pass"] is True and body["file"] == "index.html" and "_png" not in body
    image, = [c for c in r["content"] if c["type"] == "image"]
    assert image["mimeType"] == "image/png" and base64.b64decode(image["data"]).startswith(b"\x89PNG")
