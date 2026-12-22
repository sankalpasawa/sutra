"""D798 (P281, R-134): a real-data dry run was guarded only inside Python's http.client; curl, Node, httpx, aiohttp or a raw socket went past
it. A dry run in the sandbox now sends every request through its own proxy (engine/egress.py, mitmproxy), which refuses the write list's
calls in any language. Checked live on macOS (21 Dec): curl's GET to slack.com got 200, its POST to chat.postMessage 403, logged as the guard logs."""
import json
import os
import shlex
import sys

import pytest

from test_engine_patches import j2ft  # noqa: F401

from sutra_app.engine import egress, winsandbox

pytestmark = pytest.mark.skipif(os.name == "nt", reason="not yet on Windows: srt-win's httpProxyPort is unchecked (D798)")


def _dry_run(j2ft, tmp_path, monkeypatch, proxy):
    seen = {}

    def capture(cmd, conf, run, extra=None, *, cwd, scratch):
        seen["conf"], seen["extra"] = json.load(open(conf)), dict(extra or {})
        return winsandbox.Launch([], refused="captured")

    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", shlex.join([sys.executable, "-c", "pass"]))
    monkeypatch.setattr(j2ft.llm, "sandbox_launch", capture)
    monkeypatch.setattr(j2ft.egress, "start", lambda hosts, writes, log, scratch, sandbox=None, secrets=(): seen.update(hosts=hosts) or proxy)
    out, folder = tmp_path / "out", tmp_path / "folder"
    out.mkdir()
    folder.mkdir()
    (out / "run.py").write_text("print(1)\n")
    guard = {"dir": j2ft.DRY_RUN_GUARD, "writes": j2ft.DRY_RUN_WRITES, "log": str(tmp_path / "g" / "blocked.jsonl")}
    j2ft.real_run(str(out), {"command": ["python3", "run.py"], "folder": str(folder), "hosts": ["slack.com"]}, 30, guard=guard)
    return seen


def test_a_dry_run_goes_through_its_own_proxy_and_trusts_its_certificate(j2ft, tmp_path, monkeypatch):
    ca = str(tmp_path / "ca.pem")
    px = egress.Proxy(port=4321, ca=ca, env={n: ca for n in egress.CA_NAMES})
    seen = _dry_run(j2ft, tmp_path, monkeypatch, px)
    assert seen["hosts"] == ["slack.com"]
    assert seen["conf"]["network"]["httpProxyPort"] == 4321
    assert ca in seen["conf"]["filesystem"]["allowRead"]      # the certificate, never the folder with its key
    assert all(seen["extra"][n] == ca for n in egress.CA_NAMES)


def test_without_its_proxy_the_dry_run_goes_on_as_before(j2ft, tmp_path, monkeypatch):
    seen = _dry_run(j2ft, tmp_path, monkeypatch, egress.Proxy(why="its own proxy could not be installed: offline"))
    assert "httpProxyPort" not in seen["conf"]["network"]
    assert "SSL_CERT_FILE" not in seen["extra"] and seen["extra"]["SUTRA_DRY_RUN_WRITES"]      # the in-process guard still stands


def test_no_environment_is_said_never_raised(monkeypatch, tmp_path):
    monkeypatch.setattr(egress.runenv, "plan", lambda folder: {"ready": False, "problem": "no Python 3.10+ found"})
    px = egress.start(["slack.com"], "w.json", str(tmp_path / "log"), str(tmp_path))
    assert not px.port and "no Python 3.10+ found" in px.why


def test_mitmproxy_is_pinned_and_shipped():
    with open(os.path.join(egress.HERE, "requirements.txt")) as f:
        assert f.read().strip().startswith("mitmproxy==")
    assert os.path.isfile(os.path.join(egress.HERE, "addon.py"))
