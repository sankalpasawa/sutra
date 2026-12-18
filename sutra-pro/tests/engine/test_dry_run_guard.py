"""The in-process guard of a real-data dry run (D502, P80): engine/dry_run_guard/sitecustomize.py and engine/dry_run_writes.json.

A made-up program runs in a child Python with the guard on its path; a local HTTP server stands in for every service (the program reaches it as a
proxy, the way the sandbox's proxy carries a real run's requests), so the program asks for slack.com and gmail.googleapis.com by name and nothing
leaves this computer. No network, no real service, made-up data only."""
import http.server
import json
import os
import subprocess
import sys
import threading
from pathlib import Path

import pytest

ENGINE = Path(__file__).resolve().parents[2] / "sutra_app" / "engine"
GUARD = ENGINE / "dry_run_guard"
WRITES = ENGINE / "dry_run_writes.json"


@pytest.fixture
def proxy():
    """A local server that answers every request 200 and records (method, url): it stands in for a proxy and every host behind it."""
    seen = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def _any(self):
            seen.append((self.command, self.path))
            body = b'{"ok": true, "messages": [{"text": "made-up"}]}'
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        do_GET = do_POST = do_PUT = do_DELETE = _any

        def log_message(self, *a):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}", seen
    server.shutdown()


def run(tmp_path, code, proxy_url, guard=True, writes=WRITES):
    script = tmp_path / "made_up_program.py"
    script.write_text(code, encoding="utf-8")
    log = tmp_path / "blocked.jsonl"
    env = {"PATH": os.environ.get("PATH", ""), "HTTP_PROXY": proxy_url, "http_proxy": proxy_url, "NO_PROXY": "", "no_proxy": ""}
    if guard:
        env.update(PYTHONPATH=str(GUARD), SUTRA_DRY_RUN_WRITES=str(writes), SUTRA_DRY_RUN_BLOCKED=str(log))
    done = subprocess.run([sys.executable, str(script)], cwd=tmp_path, env=env, capture_output=True, text=True, timeout=60)
    rows = [json.loads(x) for x in log.read_text(encoding="utf-8").splitlines()] if log.exists() else []
    return done, rows


READ_AND_POST = """
import json, urllib.request
def call(url, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, method="POST" if body is not None else "GET")
    try:
        return urllib.request.urlopen(req, timeout=10).status
    except Exception as e:      # urllib hands the refusal on as URLError(reason=PermissionError(...))
        return "refused: " + str(getattr(e, "reason", e))
print(call("http://slack.com/api/conversations.history?channel=C-MADE-UP", {"channel": "C-MADE-UP"}))
print(call("http://slack.com/api/chat.postMessage", {"channel": "C-MADE-UP", "text": "made-up secret body"}))
print(call("http://gmail.googleapis.com/gmail/v1/users/me/messages?q=made-up"))
print(call("http://gmail.googleapis.com/gmail/v1/users/me/messages/send", {"raw": "made-up"}))
print(call("http://hooks.slack.com/services/T0/B0/made-up", {"text": "made-up"}))
"""


def test_a_read_passes_and_every_send_is_refused_before_it_leaves(tmp_path, proxy):
    url, seen = proxy
    done, rows = run(tmp_path, READ_AND_POST, url)
    lines = done.stdout.splitlines()
    assert done.returncode == 0, done.stderr
    assert lines[0] == "200" and lines[2] == "200", "a read reaches the service, even one made by POST (Slack reads by POST)"
    assert lines[1].startswith("refused: dry run: POST slack.com/api/chat.postMessage") and lines[3].startswith("refused:") and lines[4].startswith("refused:")
    assert [m for m, _ in seen] == ["POST", "GET"], "the refused calls never reached the server"
    assert [(r["host"], r["method"], r["path"]) for r in rows] == [("slack.com", "POST", "/api/chat.postMessage"),
                                                                    ("gmail.googleapis.com", "POST", "/gmail/v1/users/me/messages/send"),
                                                                    ("hooks.slack.com", "POST", "/services/T0/B0/made-up")]
    assert "made-up secret body" not in (tmp_path / "blocked.jsonl").read_text(), "the log never holds a body"


def test_without_the_guard_the_same_program_reaches_every_call(tmp_path, proxy):
    """The control: the stand-in server does receive the posts when the guard is not loaded, so the test above proves the guard stopped them."""
    url, seen = proxy
    done, rows = run(tmp_path, READ_AND_POST, url, guard=False)
    assert done.stdout.splitlines() == ["200"] * 5 and len(seen) == 5 and rows == []


def test_smtp_is_refused(tmp_path, proxy):
    url, _ = proxy
    code = "import smtplib\ntry:\n    smtplib.SMTP('smtp.made-up.example', 25)\nexcept PermissionError as e:\n    print('refused:', e)\n"
    done, rows = run(tmp_path, code, url)
    assert done.stdout.startswith("refused: dry run: an SMTP connection") and rows == [{"host": "smtp.made-up.example", "method": "SMTP", "path": "/"}]


def test_a_tunnelled_https_request_is_judged_by_the_host_behind_the_tunnel():
    """Through the sandbox's proxy an https request is a CONNECT to the proxy, then the request inside the tunnel: the host it asks is the tunnel's."""
    # by its file path, never `import sitecustomize`: a Homebrew Python (the owner's .venv) preloads its own `sitecustomize`, which `import` returns
    # from sys.modules, so the guard was never reached; the file loaded under its own name is the guard on every interpreter
    import importlib.util
    spec = importlib.util.spec_from_file_location("dry_run_guard_sitecustomize", GUARD / "sitecustomize.py")
    site = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(site)
    guard = site.Guard(json.loads(WRITES.read_text(encoding="utf-8")))
    assert guard.blocked("slack.com", "/api/chat.postMessage") and guard.blocked("SLACK.COM:443", "/api/chat.update?x=1")
    assert guard.blocked("gmail.googleapis.com", "/gmail/v1/users/me/messages/send") and guard.blocked("gmail.googleapis.com", "/gmail/v1/users/x/messages/m1/modify")
    assert guard.blocked("hooks.slack.com", "/anything") and guard.blocked("eu.discord.com", "/api/webhooks/1/made-up")
    for host, path in (("slack.com", "/api/conversations.history"), ("slack.com", "/api/users.info"), ("slack.com", "/api/conversations.replies"),
                       ("gmail.googleapis.com", "/gmail/v1/users/me/messages"), ("gmail.googleapis.com", "/gmail/v1/users/me/messages/m1"),
                       ("api.made-up.example", "/v1/send"), ("notslack.com", "/api/chat.postMessage")):
        assert not guard.blocked(host, path), (host, path)
    # D757 (R-98): pulse-slack-25's dry run read thread links (chat.getPermalink) and the family prefix /api/chat. refused it as a send
    for path in ("/api/chat.getPermalink", "/api/chat.scheduledMessages.list", "/api/reactions.get", "/api/reactions.list", "/api/pins.list",
                 "/api/dnd.info", "/api/dnd.teamInfo"):
        assert not guard.blocked("slack.com", path), path
    for path in ("/api/chat.postEphemeral", "/api/chat.delete", "/api/chat.deleteScheduledMessage", "/api/chat.scheduleMessage", "/api/reactions.add",
                 "/api/pins.add", "/api/dnd.setSnooze"):
        assert guard.blocked("slack.com", path), path


def test_the_guard_does_nothing_unless_it_is_asked_and_refuses_to_run_with_a_list_it_cannot_read(tmp_path, proxy):
    url, seen = proxy
    plain = {"PATH": os.environ.get("PATH", ""), "PYTHONPATH": str(GUARD), "HTTP_PROXY": url, "http_proxy": url}
    code = "import urllib.request\nprint(urllib.request.urlopen(urllib.request.Request('http://slack.com/api/chat.postMessage', data=b'x'), timeout=10).status)\n"
    script = tmp_path / "p.py"
    script.write_text(code, encoding="utf-8")
    assert subprocess.run([sys.executable, str(script)], env=plain, capture_output=True, text=True, timeout=60).stdout.strip() == "200", "not a dry run: untouched"
    done, _ = run(tmp_path, code, url, writes=tmp_path / "no-such-list.json")
    assert done.returncode != 0 and "could not be read, so nothing was run" in done.stderr and len(seen) == 1


def test_the_list_is_one_file_with_its_shape():
    data = json.loads(WRITES.read_text(encoding="utf-8"))
    assert data["schema"] == "dry-run-writes/1" and set(data) == {"_note", "schema", "hosts", "calls", "modules"}
    assert all(isinstance(h, str) and h == h.lower() for h in data["hosts"]) and data["modules"] == ["smtplib"]
    assert all(set(c) == {"host", "paths"} and all(p.startswith("/") for p in c["paths"]) for c in data["calls"])
