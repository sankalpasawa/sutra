"""The in-process guard of a real-data dry run (D502, patch P80). Sutra's own file, not vendored.

A dry run starts the built program with this folder first on PYTHONPATH, so Python loads this module before the program's
own code. It does nothing at all unless SUTRA_DRY_RUN_WRITES names the list of write calls (engine/dry_run_writes.json):
a program run any other way is never touched.

While it is on, every HTTP request made through http.client (urllib, urllib3, requests, the Slack and Google SDKs) is
checked before it leaves: a request to a host that only sends, or to a path that writes on a host that also reads, is
refused with PermissionError, and so is an SMTP connection. Each refusal is one line in SUTRA_DRY_RUN_BLOCKED (host,
method and path, never a body or a header), which the engine reads after the run: one line fails the dry run.

What it cannot see: a program that is not Python, a request made through a library that does not use http.client
(httpx, aiohttp), or a raw socket. The sandbox's host list and the program's own --dry-run stand behind it there.
"""
import json
import os
import re

_LIST = os.environ.get("SUTRA_DRY_RUN_WRITES")
_LOG = os.environ.get("SUTRA_DRY_RUN_BLOCKED")


def _load(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _pattern(prefix):
    """A path prefix of the list as a regular expression: '*' stands for one path part."""
    return re.compile("^" + "[^/]+".join(re.escape(part) for part in str(prefix).split("*")))


class Guard:
    """The list, ready to ask: blocked(host, path) -> True for a call a dry run may not make."""

    def __init__(self, data):
        self.hosts = {str(h).lower() for h in data.get("hosts") or []}
        self.calls = [(str(c.get("host") or "").lower(), [_pattern(p) for p in c.get("paths") or []])
                      for c in data.get("calls") or [] if isinstance(c, dict)]
        self.modules = [str(m) for m in data.get("modules") or []]

    def blocked(self, host, path):
        host = str(host or "").lower().rstrip(".").split(":")[0]
        path = "/" + str(path or "/").split("?")[0].split("#")[0].lstrip("/")
        if host in self.hosts or any(host.endswith("." + h) for h in self.hosts):
            return True
        return any((host == h or host.endswith("." + h)) and any(p.match(path) for p in ps) for h, ps in self.calls)


def _note(host, method, path):
    if not _LOG:
        return
    try:
        with open(_LOG, "a", encoding="utf-8") as f:
            f.write(json.dumps({"host": str(host)[:200], "method": str(method)[:20], "path": str(path).split("?")[0][:300]}) + "\n")
    except OSError:
        pass


def _split(url):
    """(host, path) of an absolute URL, or (None, url) for a path."""
    m = re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://([^/?#]*)([^?#]*)", str(url))
    if not m:
        return None, str(url)
    return m.group(1).rsplit("@", 1)[-1], m.group(2) or "/"


def install(guard):
    import http.client

    real_putrequest = http.client.HTTPConnection.putrequest

    def putrequest(self, method, url, *args, **kwargs):
        host, path = _split(url)
        if method != "CONNECT":
            host = host or getattr(self, "_tunnel_host", None) or self.host
            if guard.blocked(host, path):
                _note(host, method, path)
                raise PermissionError(f"dry run: {method} {host}{path.split('?')[0]} is a call that sends or changes something, and a dry run sends nothing")
        return real_putrequest(self, method, url, *args, **kwargs)

    http.client.HTTPConnection.putrequest = putrequest
    if "smtplib" in guard.modules:
        import smtplib

        def refused(self, host="", port=0, *args, **kwargs):
            _note(host or "smtp", "SMTP", "/")
            raise PermissionError("dry run: an SMTP connection sends mail, and a dry run sends nothing")
        smtplib.SMTP.connect = refused


if _LIST:
    _data = _load(_LIST)
    if _data is not None:
        install(Guard(_data))
    else:      # a guard that cannot read its list must not let the program run unguarded
        raise SystemExit("dry run: the list of write calls could not be read, so nothing was run")
