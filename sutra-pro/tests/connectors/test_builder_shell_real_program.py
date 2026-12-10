"""What the REAL `claude` and `codex` programs offer the model for a builder call, with the command line, settings and environment the app builds (D628). A stand-in for each API listens on the loopback
address: no model is called, the key is a made-up string, each program's configuration folder is an empty one of the test (so it holds nobody's sign-in), and any other address is sent to a closed port. The one
command ever asked for writes an empty file in the test's own folder. Skipped where the program is not installed (so also in CI): what runs is the program installed on the machine.

Every check has its control: with the probe faked open the same harness SEES the shell, so "no shell" is not a harness that cannot see one.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from sutra_app.connectors import builder_shell, shell_gate
from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.codex import CodexConnector
from sutra_app.connectors.models import ConnectorConfig, RouteContext
from sutra_app.connectors.process import remove_path
from sutra_app.engine.port import CallTag, ToolGrant

FAKE_KEY = "sk-stand-in-for-a-test-not-a-key"
_NOT_FORWARDED = ("ANTHROPIC_", "OPENAI_", "CODEX_", "AWS_", "GOOGLE_", "AZURE_", "CLAUDE_CODE_USE_", "CLAUDE_CODE_OAUTH")      # a test never hands a program a credential of the machine it runs on
_NOWHERE = "http://127.0.0.1:9"
J2_TOOLS = ("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch")
BUILDER = RouteContext(tag=CallTag(function="W-1", role="builder"))


class _Api(BaseHTTPRequestHandler):
    """Keeps the tools of every model request and the results of tool calls, and answers with one short text. With `server.ask` set, the first model answer asks for the shell by name instead, offered or not."""

    def log_message(self, *args):      # noqa: D102  (quiet; headers are never read or kept)
        pass

    def _send(self, body: bytes, kind: str = "application/json") -> None:
        self.send_response(200)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):      # noqa: N802
        self._send(b'{"data":[],"models":[]}')

    do_HEAD = do_GET

    def do_POST(self):      # noqa: N802
        raw = self.rfile.read(int(self.headers.get("content-length") or 0))
        if "count_tokens" in self.path:
            return self._send(b'{"input_tokens":1}')
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            return self._send(b"{}")
        if "responses" in self.path:
            return self._responses(body)
        offered = [t.get("name") for t in body.get("tools") or []]
        if offered:
            self.server.offered.append(offered)
        self.server.results += [b for m in body.get("messages") or [] if isinstance(m.get("content"), list) for b in m["content"] if isinstance(b, dict) and b.get("type") == "tool_result"]
        message = {"id": "msg_standin", "type": "message", "role": "assistant", "model": body.get("model") or "m", "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}}
        command, self.server.ask = (self.server.ask, None) if offered else (None, self.server.ask)
        if command and body.get("stream"):
            return self._events([("message_start", {"message": {**message, "content": [], "stop_reason": None}}),
                                 ("content_block_start", {"index": 0, "content_block": {"type": "tool_use", "id": "toolu_standin0001", "name": "Bash", "input": {}}}),
                                 ("content_block_delta", {"index": 0, "delta": {"type": "input_json_delta", "partial_json": json.dumps({"command": command})}}),
                                 ("content_block_stop", {"index": 0}),
                                 ("message_delta", {"delta": {"stop_reason": "tool_use", "stop_sequence": None}, "usage": {"output_tokens": 1}}),
                                 ("message_stop", {})])
        if not body.get("stream"):
            return self._send(json.dumps({**message, "content": [{"type": "text", "text": "ok"}], "stop_reason": "end_turn"}).encode())
        return self._events([("message_start", {"message": {**message, "content": [], "stop_reason": None}}),
                             ("content_block_start", {"index": 0, "content_block": {"type": "text", "text": ""}}),
                             ("content_block_delta", {"index": 0, "delta": {"type": "text_delta", "text": "ok"}}),
                             ("content_block_stop", {"index": 0}),
                             ("message_delta", {"delta": {"stop_reason": "end_turn", "stop_sequence": None}, "usage": {"output_tokens": 1}}),
                             ("message_stop", {})])

    def _responses(self, body):
        """Codex's API. The tools may be listed beside the request or inside it, in namespaces, and a code tool lists the tools it can call in its own description: all of them are what the model can reach."""
        tools = list(body.get("tools") or [])
        for item in body.get("input") or []:
            if isinstance(item, dict) and item.get("type") == "additional_tools":
                tools += item.get("tools") or []
        names: list[str] = []

        def walk(listed, prefix=""):
            for tool in listed:
                if tool.get("type") == "namespace":
                    walk(tool.get("tools") or [], f"{tool.get('name')}.")
                    continue
                names.append(prefix + str(tool.get("name") or tool.get("type")))
                names.extend(re.findall(r"^### `([^`]+)`", str(tool.get("description") or ""), re.M))
        walk(tools)
        self.server.offered.append(names)
        usage = {"input_tokens": 1, "input_tokens_details": None, "output_tokens": 1, "output_tokens_details": None, "total_tokens": 2}
        return self._events([("response.created", {"response": {"id": "resp_standin"}}),
                             ("response.output_item.done", {"item": {"type": "message", "role": "assistant", "id": "m1", "content": [{"type": "output_text", "text": "ok"}]}}),
                             ("response.completed", {"response": {"id": "resp_standin", "usage": usage}})])

    def _events(self, events):
        self._send("".join(f"event: {name}\ndata: {json.dumps({'type': name, **data})}\n\n" for name, data in events).encode(), "text/event-stream")


@pytest.fixture
def api():
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Api)
    server.offered, server.results, server.ask = [], [], None
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture(autouse=True)
def forget():
    shell_gate._PEERS.clear()
    yield
    shell_gate._PEERS.clear()


def _clean_env(built_env, home):
    env = {k: v for k, v in built_env.items() if not k.lower().endswith("_proxy") and not k.upper().startswith(_NOT_FORWARDED)}
    env.update(HOME=home, HTTPS_PROXY=_NOWHERE, HTTP_PROXY=_NOWHERE, ALL_PROXY=_NOWHERE, NO_PROXY="127.0.0.1,localhost")
    return env


def _run(argv, built, env):
    try:
        done = subprocess.run(argv, cwd=built.cwd, env=env, input=built.stdin_text, capture_output=True, text=True, timeout=120)
    finally:
        for path in built.cleanup:
            remove_path(path)
    return done


def claude_offers(api, tmp_path) -> set:
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True, exist_ok=True)
    grant = ToolGrant(tools=J2_TOOLS, allow=(*J2_TOOLS, "WebFetch(domain:*)"), cwd=os.path.realpath(root / "out"), root=os.path.realpath(root), usd=1, log_chars=100,
                      sandbox=True, sandbox_ready=True)      # J2's whole list, as the engine sends it on a computer whose sandbox is ready
    connector = ClaudeConnector(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work", claude_exe=shutil.which("claude")))
    built = connector.build_command(TurnPlan(prompt="say ok", ctx=BUILDER, system="You are a test.", model="sonnet", effort="low", run_tools=grant))
    config = tmp_path / "claude-config"
    config.mkdir(exist_ok=True)
    env = _clean_env(built.env, str(config))
    env.update(ANTHROPIC_BASE_URL=f"http://127.0.0.1:{api.server_address[1]}", ANTHROPIC_API_KEY=FAKE_KEY, CLAUDE_CONFIG_DIR=str(config),
               CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1", DISABLE_AUTOUPDATER="1")
    done = _run(list(built.argv), built, env)
    assert api.offered, f"the program asked for no model (exit {done.returncode}): {done.stdout[-800:]!r} {done.stderr[-800:]!r}"
    return set(api.offered[0])


@pytest.mark.skipif(not shutil.which("claude"), reason="the claude program is not installed")
def test_the_real_claude_program_offers_a_builder_a_shell_only_where_the_probe_allows_it(api, tmp_path):
    off = builder_shell.closed()                      # what THIS computer shows (on a Mac: closed)
    offered = claude_offers(api, tmp_path)
    assert {"Read", "Write", "Edit"} <= offered, offered
    if off:
        assert not offered & {"Bash", "WebFetch", "WebSearch"}, offered
    else:
        assert "Bash" in offered, offered


@pytest.mark.skipif(not shutil.which("claude"), reason="the claude program is not installed")
def test_the_same_harness_sees_the_shell_where_the_probe_is_faked_open(api, tmp_path, builder_shell_open):
    assert "Bash" in claude_offers(api, tmp_path)


@pytest.mark.skipif(not shutil.which("claude"), reason="the claude program is not installed")
@pytest.mark.parametrize("fake_open", [False, True])
def test_a_model_that_asks_the_real_claude_program_for_the_shell_anyway_runs_nothing(api, tmp_path, monkeypatch, fake_open):
    """Not being listed is not enough: the call is also made. With the probe faked open the same call runs (the control), so the empty folder means a refusal."""
    monkeypatch.setattr(shell_gate, "peers_hidden", lambda platform, *a, **k: fake_open)
    api.ask = "touch ran.txt"
    claude_offers(api, tmp_path)
    assert api.results, "the program answered the tool call"
    assert (tmp_path / "run" / "out" / "ran.txt").exists() is fake_open, api.results
    assert bool(api.results[0].get("is_error")) is not fake_open, api.results


def codex_offers(api, tmp_path, model) -> set:
    home = tmp_path / "codex-home"
    home.mkdir(exist_ok=True)
    connector = CodexConnector(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work", codex_exe=shutil.which("codex"), extra_env={"CODEX_HOME": str(home)}))
    connector._precheck = lambda: None                # the sign-in check: this home holds nobody's, and the stand-in asks for none
    connector.effective_effort = lambda m, effort: effort
    built = connector.build_command(TurnPlan(prompt="say ok", ctx=BUILDER, model=model, effort="low", workdir=str(home)))
    base = f"http://127.0.0.1:{api.server_address[1]}/v1"
    argv = list(built.argv)
    assert argv[-1] == "-"
    argv[-1:] = ["-c", 'model_provider="standin"', "-c", f'model_providers.standin={{name="standin",base_url="{base}",wire_api="responses",env_key="STANDIN_KEY"}}', "-"]
    env = _clean_env(built.env, str(home))
    env.update(CODEX_HOME=str(home), STANDIN_KEY=FAKE_KEY)
    done = _run(argv, built, env)
    assert api.offered, f"the program asked for no model (exit {done.returncode}): {done.stdout[-800:]!r} {done.stderr[-800:]!r}"
    return set(api.offered[0])


SHELLS = {"exec_command", "write_stdin", "shell", "shell_command", "local_shell"}      # the names codex has given its command tools: what the control shows must be gone


@pytest.mark.skipif(not shutil.which("codex"), reason="the codex program is not installed")
@pytest.mark.parametrize("model", ["gpt-5.6-luna", "gpt-5.5"])
def test_the_real_codex_program_offers_a_builder_no_command_where_the_probe_is_closed(api, tmp_path, monkeypatch, model):
    """gpt-5.6 models reach their tools through a code tool of their own: what it lists as callable is looked at too."""
    monkeypatch.setattr(shell_gate, "peers_hidden", lambda platform, *a, **k: False)
    offered = codex_offers(api, tmp_path, model)
    assert not offered & (SHELLS | {"web_search"}), offered


@pytest.mark.skipif(not shutil.which("codex"), reason="the codex program is not installed")
@pytest.mark.parametrize("model", ["gpt-5.6-luna", "gpt-5.5"])
def test_the_same_harness_sees_codexs_shell_where_the_probe_is_faked_open(api, tmp_path, builder_shell_open, model):
    assert codex_offers(api, tmp_path, model) & SHELLS
