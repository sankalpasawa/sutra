"""D798, D799: a real run's own proxy (D798: a dry run's write calls; D799: the run's secrets, kept outside the sandbox). Sutra's own file, not vendored.

A real run's sandbox (srt) sends every request of the program to a proxy (`network.httpProxyPort`). This module starts that
proxy, mitmproxy, outside the sandbox, with a certificate authority made for this one run: the program trusts it (SSL_CERT_FILE
and its kin), so the proxy reads each request, and its addon (egress/addon.py) refuses a host the plan does not name and every
call of the write list, whatever the program's language or library. mitmproxy is not part of the app: it is installed once, the
first time a dry run needs it, into an environment of its own made the way a program's environment is (runenv: PyPI only, in
the sandbox), the same on macOS and Windows. When it cannot be had, the dry run goes on as before (the guard and the host
list), and says so."""
from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field

from . import runenv

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "egress")      # its requirements.txt and addon.py
INSTALL_SECONDS = 900
READY_SECONDS = 30
# the names a program's TLS library reads its trusted certificates from: OpenSSL (Python, curl), requests, httplib2, Node
CA_NAMES = ("SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE", "HTTPLIB2_CA_CERTS", "NODE_EXTRA_CA_CERTS")


@dataclass
class Proxy:
    port: int = 0
    ca: str = ""                      # the run's certificate, the only file of the proxy the sandbox may read
    env: dict = field(default_factory=dict)
    why: str = ""                     # why there is no proxy ("" when there is one)
    proc: subprocess.Popen | None = None
    conf: str = ""

    def stop(self):
        if self.proc is not None and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        if self.conf:
            import shutil
            shutil.rmtree(self.conf, ignore_errors=True)      # the run's certificate authority, its key with it


def environment(sandbox=None):
    """mitmproxy's environment, installed on first use: (plan, "") or (None, why not)."""
    p = runenv.plan(HERE)
    if p and not p["ready"] and not p["problem"]:
        got = runenv.install(p, INSTALL_SECONDS, sandbox)
        p = runenv.plan(HERE) if got.get("ok") else {**p, "problem": got.get("evidence") or "its install failed"}
    if not p or not p.get("ready"):
        return None, (p or {}).get("problem") or "it has no environment"
    return p, ""


def _free_port():
    with socket.socket() as s:      # ponytail: the port could be taken between close and mitmproxy's bind; then the start fails and the run goes on as before
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start(hosts, writes, log, scratch, sandbox=None, secrets=()):
    """A started Proxy for the plan's hosts, refusing the write list's calls into `log` when `writes` is given (a dry run);
    Proxy(why=...) when it cannot start. D799: `secrets` [{name, kind, file, stand_in, hosts}]: the addon writes each stand-in
    (the file the program reads instead of the real one) before the proxy is ready, and puts the real secret in on the way out."""
    p, why = environment(sandbox)
    if p is None:
        return Proxy(why=f"its own proxy could not be installed: {why}")
    conf = tempfile.mkdtemp(prefix=".egress-", dir=scratch)
    port = _free_port()
    cfg = {"hosts": list(hosts), "writes": writes, "log": log, "secrets": list(secrets),
           "guard": os.path.join(os.path.dirname(HERE), "dry_run_guard", "sitecustomize.py")}
    argv = [p["python"], "-c", "import sys; from mitmproxy.tools.main import mitmdump; sys.argv[0] = 'mitmdump'; mitmdump()",
            "--listen-host", "127.0.0.1", "--listen-port", str(port), "--set", f"confdir={conf}", "-s", os.path.join(HERE, "addon.py"),
            "-q", "--set", "connection_strategy=lazy"]
    env = {**{k: v for k, v in os.environ.items() if k in ("PATH", "SYSTEMROOT", "SystemRoot", "TEMP", "TMP", "HOME", "USERPROFILE")},
           "SUTRA_EGRESS": json.dumps(cfg)}
    proc = subprocess.Popen(argv, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    out = Proxy(port=port, proc=proc, conf=conf)
    ca = os.path.join(conf, "mitmproxy-ca-cert.pem")
    end = time.time() + READY_SECONDS
    while time.time() < end and proc.poll() is None:
        if os.path.isfile(ca) and all(os.path.isfile(x["stand_in"]) for x in secrets):
            try:
                socket.create_connection(("127.0.0.1", port), 1).close()
                out.ca, out.env = ca, {n: ca for n in CA_NAMES}
                return out
            except OSError:
                pass
        time.sleep(0.2)
    err = proc.stderr.read().decode("utf-8", "replace")[-300:] if proc.poll() is not None else "it did not start in time"
    out.stop()
    return Proxy(why=f"its own proxy did not start: {err.strip() or 'no output'}")


if __name__ == "__main__":      # a check by hand: python -m sutra_app.engine.egress example.com
    px = start(sys.argv[1:], os.path.join(os.path.dirname(HERE), "dry_run_writes.json"), os.devnull, tempfile.gettempdir())
    print(px.why or f"port {px.port}, ca {px.ca}")
    px.stop()
