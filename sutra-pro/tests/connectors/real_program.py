"""The REAL `claude` program, driven by a stand-in for its API on the loopback address (D612, review round 9): a command goes through the program's own Bash tool, under the argv, the settings and the
environment the app itself builds, and what the program sends back as the tool's result is returned. No model is called, no key is used (the key is a made-up string), the program's configuration folder is
an empty one of the test (so it holds no sign-in of anybody), and nothing leaves the machine.

This exists because no other check saw that the confined shell did not work (`claude sandbox status`, the bundled-runtime canary and the page check all passed while every command failed): the program's
own temp files, its output capture and its sandbox profile are only exercised by the program.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from sutra_app.connectors import shell_gate
from sutra_app.connectors.base import TurnPlan
from sutra_app.connectors.claude import ClaudeConnector
from sutra_app.connectors.models import ConnectorConfig, RouteContext
from sutra_app.connectors.process import remove_path
from sutra_app.connectors.shell_settings import CLI_KEYS

FAKE_KEY = "sk-ant-stand-in-for-a-test-not-a-key"
_NOT_FORWARDED = ("ANTHROPIC_", "AWS_", "GOOGLE_", "AZURE_", "CLAUDE_CODE_USE_", "CLAUDE_CODE_OAUTH")      # a test never hands the program a credential or another provider of the machine it runs on


def starts_here() -> bool:
    """Whether a confined call can be started on this machine at all: the program is installed, it knows the keys and the platform's sandbox backend runs."""
    platform = "linux" if sys.platform.startswith("linux") else sys.platform
    return bool(program()) and shell_gate.backend_starts(platform) and shell_gate.program_knows(program(), CLI_KEYS)


class _Api(BaseHTTPRequestHandler):
    """Asks for one Bash command, keeps the tool's result, then ends the turn. Every other request of the program gets a short text."""

    def log_message(self, *args):      # noqa: D102  (quiet)
        pass

    def _send(self, status: int, body: bytes, kind: str) -> None:
        self.send_response(status)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):      # noqa: N802
        self._send(200, b"{}", "application/json")

    do_HEAD = do_GET

    def do_POST(self):      # noqa: N802
        raw = self.rfile.read(int(self.headers.get("content-length") or 0))
        if "count_tokens" in self.path:
            return self._send(200, b'{"input_tokens":1}', "application/json")
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            return self._send(200, b"{}", "application/json")
        results = [b for m in body.get("messages") or [] if isinstance(m.get("content"), list) for b in m["content"]
                   if isinstance(b, dict) and b.get("type") == "tool_result"]      # anywhere: the program adds its own messages after a result
        offered = [t.get("name") for t in body.get("tools") or []]
        if results:
            self.server.results.extend(results)
            block, stop = {"type": "text", "text": "done"}, "end_turn"
        elif "Bash" in offered:
            block, stop = {"type": "tool_use", "id": "toolu_standin0001", "name": "Bash", "input": {"command": self.server.command}}, "tool_use"
        else:
            block, stop = {"type": "text", "text": "ok"}, "end_turn"
        message = {"id": "msg_standin", "type": "message", "role": "assistant", "model": body.get("model") or "m", "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}}
        if not body.get("stream"):
            return self._send(200, json.dumps({**message, "content": [block], "stop_reason": stop}).encode(), "application/json")
        if block["type"] == "tool_use":
            start = {**block, "input": {}}
            delta = {"type": "input_json_delta", "partial_json": json.dumps(block["input"])}
        else:
            start = {"type": "text", "text": ""}
            delta = {"type": "text_delta", "text": block["text"]}
        events = [("message_start", {"message": {**message, "content": [], "stop_reason": None}}),
                  ("content_block_start", {"index": 0, "content_block": start}),
                  ("content_block_delta", {"index": 0, "delta": delta}),
                  ("content_block_stop", {"index": 0}),
                  ("message_delta", {"delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {"output_tokens": 1}}),
                  ("message_stop", {})]
        text = "".join(f"event: {name}\ndata: {json.dumps({'type': name, **data})}\n\n" for name, data in events)
        self._send(200, text.encode(), "text/event-stream")


def program() -> str:
    return shutil.which("claude") or ""


def bash_through_the_program(command: str, grant, tmp_path, data_dir, *, work_root=None, timeout: float = 180) -> tuple[str, bool]:
    """(what the program sent to its API as the Bash tool's result, whether it called that an error) for one command of a call with `grant`, built by `ClaudeConnector.build_command`."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Api)
    server.command, server.results = command, []
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    built = None
    try:
        cfg = ConnectorConfig(data_dir=data_dir, claude_exe=program(), work_root=work_root)
        connector = ClaudeConnector(cfg)
        plan = TurnPlan(prompt="run the command", ctx=RouteContext(), system="You are a test.", model="sonnet", effort="low", workdir=str(tmp_path), run_tools=grant)
        built = connector.build_command(plan)
        config = os.path.join(str(tmp_path), "program-config")
        os.makedirs(config, exist_ok=True)
        env = {k: v for k, v in built.env.items() if not k.lower().endswith("_proxy") and not k.upper().startswith(_NOT_FORWARDED)}
        env.update(ANTHROPIC_BASE_URL=f"http://127.0.0.1:{server.server_address[1]}", ANTHROPIC_API_KEY=FAKE_KEY, CLAUDE_CONFIG_DIR=config,
                   CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1", DISABLE_AUTOUPDATER="1", NO_PROXY="127.0.0.1,localhost")
        done = subprocess.run(list(built.argv), cwd=built.cwd, env=env, input=built.stdin_text, capture_output=True, text=True, timeout=timeout)
        assert server.results, f"the program never ran the command (exit {done.returncode}): {done.stdout[-1500:]!r} {done.stderr[-800:]!r}"
        result = server.results[0]
        content = result.get("content")
        if isinstance(content, list):
            content = "".join(b.get("text", "") for b in content if isinstance(b, dict))
        return str(content), bool(result.get("is_error"))
    finally:
        for path in (built.cleanup if built is not None else ()):
            remove_path(path)
        server.shutdown()
        server.server_close()
