"""The live send path of the engine (J2_SEND_MODE=live) and the milestone email, on a website run and against a fake local SMTP server.

These two paths ran in J2's flow script (`live_sends`, `milestone_emails`) on a PRD run; the document chain went with D591, and the script's
blocks went with it while `j2_send.py` did not change, so nothing tested the send any more. Here the run is a website's (the one thing a
send follows now, D591): the Requester is asked once per run before a first real email, STARTTLS and login, one message to the test address
only, a key is never sent twice, the cap, and a failure (login, recipient, no server, missing settings) leaves the atom open with an error
class while the run goes on; no password, full address or server text reaches a run file. No real network: the server is on 127.0.0.1 and
its certificate is made here by openssl (the tests skip where there is none). Made-up data only."""
import base64
import json
import os
import shutil
import socket
import socketserver
import ssl
import subprocess
import threading
from email import message_from_string, policy
from pathlib import Path

import pytest
from test_engine_patches import BREW_LAB, j2, make_run, mock_mode, no_dry_run, say  # noqa: F401  (the fixtures of the engine tests)

pytestmark = pytest.mark.skipif(shutil.which("openssl") is None, reason="the fake SMTP server makes its certificate with openssl")

ADDR, FROM, PW = "me@example.invalid", "j2-from@example.invalid", "pw-never-in-a-file-123"
SECRET_TEXT = ("server-secret-text", "bad credentials")


def fake_smtp(tmp_path, behave="ok"):
    """A local SMTP server: EHLO, STARTTLS with its own certificate, AUTH PLAIN, MAIL, RCPT, DATA. behave: "ok", "auth" (535 to the login) or
    "refuse" (550 to RCPT); its error replies carry server text that must never reach a run file. Returns (server, port, got, cert)."""
    cert, key = tmp_path / "c.pem", tmp_path / "k.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key), "-out", str(cert), "-days", "1",
                    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], check=True, capture_output=True)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(str(cert), str(key))
    got = []

    class Handler(socketserver.StreamRequestHandler):
        def handle(self):
            sock, tls = self.request, False
            f = sock.makefile("rb")
            w = lambda t: sock.sendall((t + "\r\n").encode())
            w("220 fake ESMTP")
            while True:
                line = f.readline()
                if not line:
                    return
                cmd = line.decode().strip()
                up = cmd.upper()
                if up.startswith(("EHLO", "HELO")):
                    ext = ["fake", "AUTH PLAIN" if tls else "STARTTLS", "OK"]
                    for i, e in enumerate(ext):
                        w(f"250{' ' if i == len(ext) - 1 else '-'}{e}")
                elif up == "STARTTLS":
                    w("220 go ahead")
                    sock = ctx.wrap_socket(sock, server_side=True)
                    f, tls = sock.makefile("rb"), True
                elif up.startswith("AUTH PLAIN"):
                    parts = cmd.split()
                    pw = base64.b64decode(parts[2]).split(b"\0")[-1].decode() if len(parts) > 2 else ""
                    w("535 5.7.8 server-secret-text bad credentials" if behave == "auth" or pw != PW else "235 ok")
                elif up.startswith("MAIL"):
                    w("250 ok")
                elif up.startswith("RCPT"):
                    w("550 5.1.1 server-secret-text no such user" if behave == "refuse" else "250 ok")
                elif up == "DATA":
                    w("354 go ahead")
                    data = []
                    while (ln := f.readline()) not in (b".\r\n", b""):
                        data.append(ln)
                    got.append({"data": b"".join(data).decode(), "tls": tls})
                    w("250 2.0.0 queued")
                elif up == "QUIT":
                    w("221 bye")
                    return
                else:
                    w("502 not here")

    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, server.server_address[1], got, cert


@pytest.fixture
def smtp(tmp_path, j2, monkeypatch):
    """smtp(behave) starts a fake server, points the SMTP settings at it and trusts its certificate only; returns (port, got)."""
    servers = []

    def start(behave="ok", port=None):
        server, real, got, cert = fake_smtp(tmp_path, behave)
        servers.append(server)
        monkeypatch.setattr(j2.j2_send, "tls_context", lambda: ssl.create_default_context(cafile=str(cert)))      # the fake server's own certificate
        use = port or real
        for k, v in {"J2_SEND_MODE": "live", "J2_TEST_EMAIL": ADDR, "J2_MILESTONE_EMAILS": "1", "J2_SMTP_HOST": "127.0.0.1", "J2_SMTP_PORT": str(use),
                     "J2_SMTP_USER": "j2-user", "J2_SMTP_PASSWORD": PW, "J2_SMTP_FROM": FROM}.items():
            monkeypatch.setenv(k, v)
        monkeypatch.delenv("J2_SEND_CAP", raising=False)
        return real, got
    yield start
    for s in servers:
        s.shutdown()
        s.server_close()


def asks(run):
    return [m for m in run.chat if m.get("pause") == "send_confirm"]


def site_with_email(make_run, answer):
    """A website run with milestone emails on: it stops with the one question before the first real email, and `answer` is the Requester's."""
    run = make_run()
    say(run, BREW_LAB)
    assert run.paused and run.paused["kind"] == "send_confirm", (run.outcome, run.paused)
    assert "Send real emails to your test address during this run?" in json.dumps(run.paused["questions"]) and not run.milestone_log
    say(run, answer)
    return run


def only_record(j2, run):
    rows = j2.j2_send.records(run.dir)
    assert len(rows) == 1 and rows[0]["deed"] == "milestone_email", rows
    return rows[0]


def run_text(run):
    """Everything the run wrote, its chat and its state: where a password, a full address or the server's own words must never be."""
    files = "".join(Path(dp, f).read_text(encoding="utf-8", errors="ignore") for dp, _, fs in os.walk(run.dir) for f in fs)
    return files + json.dumps(run.chat) + json.dumps(run.snapshot(), default=str)


def assert_clean(run):
    text = run_text(run)
    for bad in (PW, ADDR, FROM, *SECRET_TEXT):
        assert bad not in text, f"{bad!r} is in a run file, the chat or the state"


def test_a_yes_sends_one_email_by_starttls_and_login_to_the_test_address(j2, make_run, smtp):
    port, got = smtp()
    run = site_with_email(make_run, "Yes")
    rec = only_record(j2, run)
    assert (rec["mode"], rec["sent"], rec["smtp_code"], rec["result"], rec["error"]) == ("live", True, 250, "sent", None), rec
    assert rec["to_masked"] == "m***@example.invalid" and rec["to_hash"] == j2.j2_send.digest(ADDR)[:16] and rec["key"].endswith("/Email: Product done")      # D794: the mock team names the deliverable "product"
    assert len(got) == 1 and got[0]["tls"], "one message, over STARTTLS"
    msg = message_from_string(got[0]["data"], policy=policy.default)
    assert (msg["To"], msg["From"], msg["Subject"]) == (ADDR, FROM, "J2 · Brew Lab · Product done"), dict(msg)
    assert run.outcome.startswith("Done") and len(asks(run)) == 1
    atom = next(a for a in json.loads((Path(run.dir) / "atoms.json").read_text())["atoms"] if a["id"] == rec["atom"])
    assert atom["status"] == "closed" and atom["notes"] == "Sent to your test address (m***@example.invalid)." and atom["details"]["mode"] == "live", atom
    assert_clean(run)


def test_a_no_keeps_every_send_a_dry_run_and_nothing_reaches_the_server(j2, make_run, smtp):
    port, got = smtp()
    run = site_with_email(make_run, "No")
    rec = only_record(j2, run)
    assert (rec["mode"], rec["sent"]) == ("dry-run", False) and not got and len(asks(run)) == 1 and run.outcome.startswith("Done"), rec
    assert_clean(run)


def test_the_same_key_is_never_sent_twice(j2, make_run, smtp):
    port, got = smtp()
    run = site_with_email(make_run, "Yes")
    rec = only_record(j2, run)
    again = j2.j2_send.send("milestone_email", "site/index.html", "", None, built={"subject": "s", "body": "b"}, run_dir=run.dir, key=rec["key"], confirmed=True)
    assert again["sent"] is False and again["error"] == "duplicate" and again["result"] == "skipped" and len(got) == 1, again


def test_the_cap_skips_and_records_a_send_beyond_it(j2, make_run, smtp, monkeypatch, tmp_path):
    port, got = smtp()
    monkeypatch.setenv("J2_SEND_CAP", "1")
    run_dir = tmp_path / "cap"
    run_dir.mkdir()
    first = j2.j2_send.send("milestone_email", "a", "", None, built={"subject": "one", "body": "b"}, run_dir=str(run_dir), key="k1", confirmed=True)
    (run_dir / "receipts.jsonl").write_text(json.dumps({"type": "deed-send-record", **first}) + "\n")      # what the run writes after each send
    second = j2.j2_send.send("milestone_email", "b", "", None, built={"subject": "two", "body": "b"}, run_dir=str(run_dir), key="k2", confirmed=True)
    assert first["sent"] is True and (second["sent"], second["error"], second["result"]) == (False, "cap", "skipped") and len(got) == 1, (first, second)
    assert "J2_SEND_CAP" in second["why"]
    monkeypatch.setenv("J2_SEND_CAP", "0")
    run = site_with_email(make_run, "Yes")
    rec = only_record(j2, run)
    assert (rec["sent"], rec["error"]) == (False, "cap") and len(got) == 1 and run.outcome.startswith("Done"), rec
    wf = next(w for w in run.past_workflows + run.workflows if w["id"] == rec["atom"].split(".")[0])
    assert (wf["status"], wf.get("send_error")) == ("skipped", "cap"), "a skipped send is never done"


@pytest.mark.parametrize("behave, error, code", [("auth", "auth", 535), ("refuse", "refused", 550)])
def test_a_server_that_says_no_leaves_the_atom_open_and_keeps_its_words_out_of_the_run(j2, make_run, smtp, behave, error, code):
    port, got = smtp(behave)
    run = site_with_email(make_run, "Yes")
    rec = only_record(j2, run)
    assert (rec["sent"], rec["error"], rec["smtp_code"], rec["result"]) == (False, error, code, "failed") and not got, rec
    atom = next(a for a in json.loads((Path(run.dir) / "atoms.json").read_text())["atoms"] if a["id"] == rec["atom"])
    assert atom["status"] == "open" and atom["notes"].startswith(f"Failed ({error}): "), atom
    assert run.outcome.startswith("Done"), "an email never stops the run"
    assert_clean(run)


def test_no_server_on_the_port_is_a_connection_failure(j2, make_run, smtp):
    with socket.socket() as sk:
        sk.bind(("127.0.0.1", 0))
        dead = sk.getsockname()[1]
    smtp(port=dead)
    run = site_with_email(make_run, "Yes")
    rec = only_record(j2, run)
    assert (rec["sent"], rec["error"], rec["smtp_code"]) == (False, "connection", None) and run.outcome.startswith("Done"), rec
    assert_clean(run)


def test_a_missing_setting_is_refused_by_name_never_by_value(j2, make_run, smtp, monkeypatch):
    smtp()
    monkeypatch.delenv("J2_SMTP_HOST")
    monkeypatch.setenv("J2_SMTP_PASSWORD", "")
    run = site_with_email(make_run, "Yes")
    rec = only_record(j2, run)
    assert (rec["sent"], rec["error"]) == (False, "settings") and rec["why"] == "J2_SMTP_HOST, J2_SMTP_PASSWORD not set, so nothing is sent", rec
    assert run.outcome.startswith("Done")
    assert_clean(run)


def test_without_a_yes_a_live_mode_sends_nothing(j2, smtp, tmp_path):
    port, got = smtp()
    rec = j2.j2_send.send("milestone_email", "a", "", None, built={"subject": "s", "body": "b"}, run_dir=str(tmp_path), key="k", confirmed=False)
    assert (rec["mode"], rec["sent"], rec["result"]) == ("dry-run", False, "dry-run") and not got, rec
