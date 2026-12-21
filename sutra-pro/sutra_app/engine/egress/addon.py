"""D798, D799: the mitmproxy addon of a real run's own proxy (engine/egress.py). Sutra's own file, not vendored.

It runs in the proxy's process, outside the sandbox, so it sees every request of the program, whatever its language or library
(the in-process guard sees only Python's http.client). It refuses, before anything leaves: a host the plan does not name, and in a
dry run a call the one list of write calls names (engine/dry_run_writes.json, through the guard's own matcher). Each refusal is one
line in the guard's log (host, method, path: never a body or a header), which already fails the dry run.

D799: it also keeps the run's secrets out of the sandbox. For each secret the plan gives a kind, it writes a stand-in the program reads
instead of the real file, and puts the real secret in only on the way out, only to that secret's hosts:
  token: the stand-in holds a placeholder; the proxy swaps it for the token in a request's headers (never its body, which a program
    could echo to an allowed host); the placeholder in a header to another host is refused.
  google_service_account: the stand-in is the key file with a private key of its own; the proxy re-signs, with the real key, each
    signed token of that account the program sends (the token exchange at oauth2.googleapis.com, or a self-signed token in a header)."""
import base64
import importlib.util
import json
import os
import secrets
import time

from mitmproxy import http

CONF = json.loads(os.environ["SUTRA_EGRESS"])      # {"hosts", "writes" (or null), "guard", "log", "secrets": [{name, kind, file, stand_in, hosts}]}
HOSTS = [h.lower() for h in CONF["hosts"]]
GUARD = None
if CONF.get("writes"):
    _spec = importlib.util.spec_from_file_location("sutra_dry_run_guard", CONF["guard"])
    _guard_mod = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(_guard_mod)      # SUTRA_DRY_RUN_WRITES is not set here: loading it defines Guard and hooks nothing
    GUARD = _guard_mod.Guard(_guard_mod._load(CONF["writes"]) or {})


def match(host, port, entries):
    """srt's host entries: a name, a *.name for its subdomains, a name:port for that port only."""
    host = (host or "").lower().rstrip(".")
    for h in entries:
        name, _, want = h.lower().partition(":")
        if want and str(port) != want:
            continue
        if host == name or (name.startswith("*.") and host.endswith(name[1:])):
            return True
    return False


def _b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _unb64(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


TOKENS, ACCOUNTS = {}, {}      # placeholder -> (token, hosts); client_email -> (private key, key id, hosts)


def _stand_ins():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    for s in CONF.get("secrets") or []:
        with open(s["file"], encoding="utf-8") as f:
            real = f.read()
        if s["kind"] == "token":
            ph = f"sutra-stand-in-{s['name']}-{secrets.token_hex(16)}"
            TOKENS[ph] = (real.strip(), s["hosts"])
            body = ph
        else:      # google_service_account
            key = json.loads(real)
            ACCOUNTS[key["client_email"]] = (serialization.load_pem_private_key(key["private_key"].encode(), None), key.get("private_key_id"), s["hosts"])
            own = rsa.generate_private_key(public_exponent=65537, key_size=2048)
            body = json.dumps({**key, "private_key_id": "sutra-stand-in", "private_key": own.private_bytes(
                serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()})
        fd = os.open(s["stand_in"], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(body)


def resign(jwt, host, port):
    """A signed token of a stand-in account, signed again with its real key (fresh times); None when it is not one, or not for this host."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding
    try:
        head, payload, _ = jwt.split(".")
        claims, header = json.loads(_unb64(payload)), json.loads(_unb64(head))
    except ValueError:
        return None
    acct = ACCOUNTS.get(claims.get("iss")) if isinstance(claims, dict) else None
    if not acct or not match(host, port, acct[2]):
        return None
    now = int(time.time())
    claims = {**claims, "iat": now, "exp": now + min(3600, max(60, int(claims.get("exp", now + 3600)) - int(claims.get("iat", now))))}
    header = {**header, "alg": "RS256", **({"kid": acct[1]} if acct[1] else {})}
    signing = _b64(json.dumps(header, separators=(",", ":")).encode()) + "." + _b64(json.dumps(claims, separators=(",", ":")).encode())
    return signing + "." + _b64(acct[0].sign(signing.encode(), padding.PKCS1v15(), hashes.SHA256()))


def refuse(flow, why, log=True):
    r = flow.request
    if log and CONF.get("log"):
        with open(CONF["log"], "a", encoding="utf-8") as f:
            f.write(json.dumps({"host": r.pretty_host[:200], "method": r.method[:20], "path": r.path.split("?")[0][:300]}) + "\n")
    flow.response = http.Response.make(403, why.encode(), {"Content-Type": "text/plain"})


class Gate:
    def http_connect(self, flow):
        if not match(flow.request.host, flow.request.port, HOSTS):
            flow.response = http.Response.make(403, b"host is not on the allow list")

    def request(self, flow):
        r = flow.request
        host, port = r.pretty_host, r.port
        if not match(host, port, HOSTS):
            return refuse(flow, "host is not on the allow list", log=False)
        if GUARD is not None and GUARD.blocked(host, r.path):
            return refuse(flow, f"a dry run sends nothing: {r.method} {host}{r.path.split('?')[0]} writes")
        for k, v in list(r.headers.items(multi=True)):
            new = v
            for ph, (token, hosts) in TOKENS.items():
                if ph in new:
                    if not match(host, port, hosts):
                        return refuse(flow, f"a stand-in secret was sent to {host}, a host it is not for", log=False)
                    new = new.replace(ph, token)
            if k.lower() == "authorization" and new.lower().startswith("bearer ") and (jwt := resign(new[7:].strip(), host, port)):
                new = "Bearer " + jwt
            if new != v:
                r.headers[k] = new
        if ACCOUNTS and r.method == "POST" and "assertion" in (form := r.urlencoded_form):
            if jwt := resign(form["assertion"], host, port):
                form["assertion"] = jwt


_stand_ins()
addons = [Gate()]
