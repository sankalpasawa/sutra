"""D799 (P282, R-135): a real run's key files were readable in its sandbox. A secret the plan gives a kind (secret_kinds) now stays outside:
the program reads a stand-in, and the run's own proxy puts the real secret in on the way out, only to that secret's hosts. Checked live on
macOS (21 Dec) with made-up secrets: the program saw only the stand-ins; httpbin echoed the real token; the placeholder sent to another
allowed host was refused; the service account's signed token came out signed with the real key."""
import json
import os
import shlex
import sys

import pytest

from test_engine_patches import j2ft  # noqa: F401

from sutra_app.engine import egress, winsandbox

pytestmark = pytest.mark.skipif(os.name == "nt", reason="not yet on Windows: srt-win's httpProxyPort is unchecked (D798)")


def _rr(tmp_path, kinds):
    key = tmp_path / "keys" / "tok"
    key.parent.mkdir(exist_ok=True)
    key.write_text("real")
    return {"command": ["python3", "run.py"], "folder": str(tmp_path / "folder"), "hosts": ["slack.com", "example.com"],
            "secret_files": {"TOK": str(key)}, **({"secret_kinds": kinds} if kinds is not None else {})}


def test_secret_kinds_are_checked(j2ft, tmp_path):
    ok = {"TOK": {"kind": "token", "hosts": ["slack.com"]}}
    assert j2ft.secret_kind_problems(_rr(tmp_path, ok)) == [] and j2ft.secret_kinds(_rr(tmp_path, ok)) == ok
    for bad, why in (({"NOPE": {"kind": "token", "hosts": ["slack.com"]}}, "not one of its secret_files"),
                     ({"TOK": {"kind": "password", "hosts": ["slack.com"]}}, "kind must be one of"),
                     ({"TOK": {"kind": "token", "hosts": ["evil.example"]}}, "real run's own hosts"),
                     ({"TOK": {"kind": "token", "hosts": []}}, "real run's own hosts"),
                     ([], "must be an object")):
        assert any(why in p for p in j2ft.secret_kind_problems(_rr(tmp_path, bad)))
        assert j2ft.secret_kinds(_rr(tmp_path, bad)) == {}
    assert j2ft.secret_kind_problems(_rr(tmp_path, None)) == []


def _run(j2ft, tmp_path, monkeypatch, proxy, kinds):
    seen = {}

    def capture(cmd, conf, run, extra=None, *, cwd, scratch):
        seen["conf"], seen["extra"] = json.load(open(conf)), dict(extra or {})
        return winsandbox.Launch([], refused="captured")

    def start(hosts, writes, log, scratch, sandbox=None, secrets=()):
        seen.update(writes=writes, secrets=list(secrets))
        return proxy

    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", shlex.join([sys.executable, "-c", "pass"]))
    monkeypatch.setattr(j2ft.llm, "sandbox_launch", capture)
    monkeypatch.setattr(j2ft.egress, "start", start)
    out = tmp_path / "out"
    out.mkdir()
    (tmp_path / "folder").mkdir()
    (out / "run.py").write_text("print(1)\n")
    rr = _rr(tmp_path, kinds)
    j2ft.real_run(str(out), rr, 30)
    return seen, os.path.realpath(rr["secret_files"]["TOK"])


def test_a_kept_secret_never_enters_the_sandbox(j2ft, tmp_path, monkeypatch):
    px = egress.Proxy(port=4321, ca=str(tmp_path / "ca.pem"), env={"SSL_CERT_FILE": str(tmp_path / "ca.pem")})
    seen, real = _run(j2ft, tmp_path, monkeypatch, px, {"TOK": {"kind": "token", "hosts": ["slack.com"]}})
    assert seen["writes"] is None      # a real run: no write list, only the secrets
    [s] = seen["secrets"]
    assert (s["name"], s["kind"], s["file"], s["hosts"]) == ("TOK", "token", real, ["slack.com"])
    assert real not in seen["conf"]["filesystem"]["allowRead"]
    assert seen["extra"]["TOK"] == s["stand_in"] and s["stand_in"].startswith(seen["extra"]["TMPDIR"])


def test_without_its_proxy_the_secret_is_read_as_before(j2ft, tmp_path, monkeypatch):
    seen, real = _run(j2ft, tmp_path, monkeypatch, egress.Proxy(why="its own proxy did not start: x"),
                      {"TOK": {"kind": "token", "hosts": ["slack.com"]}})
    assert real in seen["conf"]["filesystem"]["allowRead"] and seen["extra"]["TOK"] == real


def test_a_secret_without_a_kind_starts_no_proxy(j2ft, tmp_path, monkeypatch):
    seen, real = _run(j2ft, tmp_path, monkeypatch, None, None)
    assert "secrets" not in seen and seen["extra"]["TOK"] == real
