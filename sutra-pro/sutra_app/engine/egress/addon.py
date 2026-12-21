"""D798: the mitmproxy addon of a real-data dry run's own proxy (engine/egress.py). Sutra's own file, not vendored.

It runs in the proxy's process, outside the sandbox, so it sees every request of the program, whatever its language or library
(the in-process guard sees only Python's http.client). It refuses, before anything leaves: a host the plan does not name, and a
call the one list of write calls names (engine/dry_run_writes.json, through the guard's own matcher). Each refusal is one line in
the guard's log (host, method, path: never a body or a header), which already fails the dry run."""
import importlib.util
import json
import os

from mitmproxy import http

CONF = json.loads(os.environ["SUTRA_EGRESS"])      # {"hosts", "writes" (the list's path), "guard" (sitecustomize.py's path), "log"}
_spec = importlib.util.spec_from_file_location("sutra_dry_run_guard", CONF["guard"])
_guard_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_guard_mod)      # SUTRA_DRY_RUN_WRITES is not set here: loading it defines Guard and hooks nothing
GUARD = _guard_mod.Guard(_guard_mod._load(CONF["writes"]) or {})
HOSTS = [h.lower() for h in CONF["hosts"]]


def allowed(host, port):
    """The plan's hosts as srt reads them: a name, a *.name for its subdomains, a name:port for that port only."""
    host = (host or "").lower().rstrip(".")
    for h in HOSTS:
        name, _, want = h.partition(":")
        if want and str(port) != want:
            continue
        if host == name or (name.startswith("*.") and host.endswith(name[1:])):
            return True
    return False


def refuse(flow, why):
    r = flow.request
    with open(CONF["log"], "a", encoding="utf-8") as f:
        f.write(json.dumps({"host": r.pretty_host[:200], "method": r.method[:20], "path": r.path.split("?")[0][:300]}) + "\n")
    flow.response = http.Response.make(403, why.encode(), {"Content-Type": "text/plain"})


class Gate:
    def http_connect(self, flow):
        if not allowed(flow.request.host, flow.request.port):
            flow.response = http.Response.make(403, b"host is not on the allow list")

    def request(self, flow):
        r = flow.request
        if not allowed(r.pretty_host, r.port):
            flow.response = http.Response.make(403, b"host is not on the allow list")
        elif GUARD.blocked(r.pretty_host, r.path):
            refuse(flow, f"a dry run sends nothing: {r.method} {r.pretty_host}{r.path.split('?')[0]} writes")


addons = [Gate()]
