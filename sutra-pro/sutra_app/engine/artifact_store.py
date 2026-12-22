"""The shared library of artifacts (P56, D472): every workflow output whose checks passed, kept by version in the app's one
library folder, for every team to see. Sutra's own module (not vendored); the engine calls `store` from `J2Run._store_artifact`.

    <library>/artifacts/<slug>/v<N>/<file name>     the output as it passed (no content when over MAX_BYTES)
    <library>/artifacts/<slug>/v<N>/meta.json       team, run, workflow, stage, zone, done-test, checks, sha256, size, time
    <library>/index.json                            gains "artifacts": [{slug, name, product, file, versions: [...]}]

slug = "<product>--<file>", each part lower case with every other character run as "-". Versions are immutable: the same
sha256 is the same version (nothing written), any change is v<N+1>. The index is written under the library's lock
(<library>/.lock, at most LOCK_WAIT_S; D785: this module's own since the template library went). A secret (by its file name, or text the connector layer's secret patterns match) is never
copied. `store` never raises: a skipped output says why ("secret", "busy", "error: <type>")."""
import contextlib
import fnmatch
import hashlib
import json
import os
import re
import tempfile
import time

from sutra_app import oslayer

__all__ = ["MAX_BYTES", "SECRET_NAMES", "NAMED_DOC_KEY", "slug", "is_secret", "store", "listing", "item"]

NAMED_DOC_KEY = "document"      # the key of a workflow_artifacts.jsonl line that marks a document the brief named (j2.py writes it)

MAX_BYTES = 1024 * 1024
SECRET_NAMES = (".env*", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore", "id_rsa*", "id_ed25519*", "id_ecdsa*",
                ".npmrc", ".netrc", ".pypirc", "credentials*", "secrets*", "*token*")
LOCK_WAIT_S = 30.0      # the most a run waits for the library lock (P10's wait, kept when the template library went, D785)
INDEX_SCHEMA = "template-library/1"      # index.json's schema as the template library wrote it: an old index keeps reading the same
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*(?:--[a-z0-9]+(?:-[a-z0-9]+)*){1,2}$")


def _part(x):
    return re.sub(r"[^a-z0-9]+", "-", str(x or "").lower()).strip("-") or "x"


def slug(product, rel, run=None):
    """The library's name of an output: its product, its path inside the product's folder and, when known, the run that
    made it (two runs of a stock type, two businesses' PRDs, are two artifacts; a run's rewrites are its versions)."""
    rel = str(rel or "").replace("\\", "/")
    if product and rel.startswith(f"{product}/"):
        rel = rel[len(product) + 1:]
    return f"{_part(product)}--{_part(rel)}" + (f"--{_part(run)}" if run else "")


def is_secret(name, text):
    """True for a key, token or credentials file, by name, or a text that holds a secret's shape."""
    base = os.path.basename(str(name or "")).lower()
    if any(fnmatch.fnmatch(base, p) for p in SECRET_NAMES):
        return True
    if text is None:
        return False
    from sutra_app.connectors.egress import scan
    return bool(scan(text)[1])


class LibraryBusy(RuntimeError):
    """Another run held the library lock for LOCK_WAIT_S seconds."""


@contextlib.contextmanager
def _lock(lib):
    """The library's lock (P10's, on <library>/.lock): one writer of index.json at a time, across processes."""
    os.makedirs(lib, exist_ok=True)
    fd = os.open(os.path.join(lib, ".lock"), os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
    try:
        deadline = time.monotonic() + LOCK_WAIT_S
        while not oslayer.try_lock(fd):
            if time.monotonic() >= deadline:
                raise LibraryBusy(f"the library is locked by another run (waited {LOCK_WAIT_S:g} s)") from None
            time.sleep(0.05)
        try:
            yield
        finally:
            oslayer.unlock(fd)
    finally:
        os.close(fd)


def _write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    oslayer.replace(tmp, path)


def _index(lib):
    try:
        with open(os.path.join(lib, "index.json"), encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        d = {}
    d = d if isinstance(d, dict) else {}
    d.setdefault("schema", INDEX_SCHEMA)      # D785: no "templates" list is started; an old index keeps its own
    d.setdefault("artifacts", [])
    return d


def store(lib, src, product, rel, meta):
    """Keep the file at src (the run's rel, from the run folder) as a version of its artifact. {"slug", "version", "created"}
    or {"skipped": why}."""
    try:
        with open(src, "rb") as f:
            data = f.read()
        text = None
        if len(data) <= MAX_BYTES:
            try:
                text = data.decode("utf-8")
            except UnicodeDecodeError:
                text = None
        if is_secret(rel, text):
            return {"skipped": "secret"}
        s, sha = slug(product, rel, (meta or {}).get("run")), hashlib.sha256(data).hexdigest()
        inner = str(rel).replace("\\", "/")
        inner = inner[len(product) + 1:] if product and inner.startswith(f"{product}/") else inner
        with _lock(lib):
            idx = _index(lib)
            entry = next((e for e in idx["artifacts"] if e.get("slug") == s), None)
            if entry and (same := next((v for v in entry["versions"] if v.get("sha256") == sha), None)):
                return {"slug": s, "version": same["version"], "created": False}
            if entry is None:
                entry = {"slug": s, "name": os.path.basename(inner), "product": product, "file": inner, "versions": []}
                idx["artifacts"].append(entry)
            version = max([v["version"] for v in entry["versions"]] or [0]) + 1
            d = os.path.join(lib, "artifacts", s, f"v{version}")
            content = len(data) <= MAX_BYTES and text is not None      # not text: never copied, kept as a record
            if content:
                _write(os.path.join(d, os.path.basename(inner)), data)
            m = {**{k: v for k, v in (meta or {}).items() if isinstance(k, str)}, "slug": s, "version": version,
                 "product": product, "file": inner, "sha256": sha, "size": len(data), "content": content,
                 "stored": time.strftime("%Y-%m-%dT%H:%M:%S")}
            _write(os.path.join(d, "meta.json"), (json.dumps(m, indent=2, ensure_ascii=False) + "\n").encode("utf-8"))
            entry["versions"].append({k: m.get(k) for k in ("version", "sha256", "time", "stored", "team", "run", "mock", "workflow",
                                                             "workflow_name", "stage", "zone")})
            idx["artifacts"].sort(key=lambda e: e["slug"])
            _write(os.path.join(lib, "index.json"), (json.dumps(idx, indent=2, ensure_ascii=False) + "\n").encode("utf-8"))
        return {"slug": s, "version": version, "created": True}
    except LibraryBusy:
        return {"skipped": "busy"}
    except Exception as e:  # noqa: BLE001  the library never stops a run
        return {"skipped": f"error: {type(e).__name__}"}


def listing(lib):
    """Every stored artifact, by slug, each with its versions (newest last)."""
    return list(_index(lib)["artifacts"])


def item(lib, s, version):
    """{meta, text} of one version (text None when the content was not kept or is not text), or None."""
    if not isinstance(s, str) or not SLUG_RE.match(s):
        return None
    try:
        version = int(version)
        d = os.path.join(lib, "artifacts", s, f"v{version}")
        with open(os.path.join(d, "meta.json"), encoding="utf-8") as f:
            meta = json.load(f)
    except (OSError, ValueError, TypeError):
        return None
    text = None
    p = os.path.join(d, os.path.basename(str(meta.get("file") or "")))
    if meta.get("content") and os.path.isfile(p):
        try:
            with open(p, encoding="utf-8") as f:
                text = f.read()
        except (OSError, UnicodeDecodeError):
            text = None
    return {"meta": meta, "text": text}
