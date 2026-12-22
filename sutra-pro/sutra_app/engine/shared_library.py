"""The central library on this computer: the Shared layer (D501). Sutra's own module, not a vendored file.

Program artifacts made on one computer reach the others through one shared git repository. This module is the PULL half: it
brings that repository in as a read-only copy, checks every item of it and lists what passes. D785: the template library went, its
read side too, so the "template" and "run-template" kinds went with it; a shared repository's templates/ and run-templates/ folders
are not read any more.

    <data>/shared-library.json           {"repo": "<address>"}: where the shared repository is. SUTRA_SHARED_LIBRARY in the
                                         environment wins. No address: nothing here does anything.
    <data>/library-shared/repo/          the read-only copy (shared_repo.py); the app never writes in it
    <data>/library-shared/state.json     what this computer knows: when it last synced and how that went, and every shared
                                         item it has seen with its digest

The shared repository (layout "shared-library/1"; an item is one folder, and it describes itself, so two people who share at
the same time touch no common file):

    library.json                                             {"schema": "shared-library/1"}
    programs/<name>/v<N>/item.json                           + files/...      a program artifact: code and tests only

    item.json   {"schema": "shared-item/1", "kind", "name", "version", "author", "made_with", "files": {"<path>": "<sha256>"}}

What is refused, each with plain words in the status (the rest of the pull goes on):
    a folder that is not where its item says it is, a file the item does not list or whose sha256 differs, anything the
    cleaning check finds (shared_clean.py: a secret, a home path, an email, a link, run data, size), and a version that CHANGED
    after this computer first saw it: versions never change, a change is a new one.

A program artifact stays in the Shared layer in phase 1: it is listed, to view and to copy, and no run starts from it.

    address(data_dir)                     the shared repository's address, or ""
    status(data_dir)                      {"schema", "connected", "repo", "last_synced", "last_ok", "commit", "error", "items", "counts"}
    sync(data_dir, library, pull=...)     pull and check; -> status. Never raises.
    read_items(repo_dir)                  the items of a copy, each {"kind", "key", "name", "version", "author", "path", "digest", "problem"}
"""
import hashlib
import json
import os
import re
import tempfile
import threading
import time

from sutra_app import oslayer

from . import shared_clean, shared_repo

__all__ = ["SCHEMA", "ITEM_SCHEMA", "STATUS_SCHEMA", "ENV_NAME", "SETTINGS_FILE", "address", "shared_dir", "repo_dir", "status", "sync",
           "read_items", "item_digest", "sync_soon"]

SCHEMA = "shared-library/1"
ITEM_SCHEMA = "shared-item/1"
STATUS_SCHEMA = "shared-library-status/1"
ENV_NAME = "SUTRA_SHARED_LIBRARY"
SETTINGS_FILE = "shared-library.json"
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
VERSION = re.compile(r"v([1-9][0-9]{0,5})")
AUTHOR = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?")      # a GitHub login
SHA = re.compile(r"[0-9a-f]{64}")
# kind -> (top folder, name parts between it and v<N>, the item's one content file or None for a folder of files)
LAYOUT = {"program": ("programs", 1, None)}      # D785: "template" and "run-template" went with the template library
MAX_ITEMS = 2000
_SYNC = threading.Lock()                # one sync at a time in this process


def shared_dir(data_dir):
    return os.path.join(str(data_dir), "library-shared")


def repo_dir(data_dir):
    return os.path.join(shared_dir(data_dir), "repo")


def _state_path(data_dir):
    return os.path.join(shared_dir(data_dir), "state.json")


def _read(path):
    try:
        with open(path, encoding="utf-8") as f:
            got = json.load(f)
    except (OSError, ValueError):
        return None
    return got if isinstance(got, dict) else None


def _write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(json.dumps(obj, indent=2, ensure_ascii=False, sort_keys=True) + "\n")
    oslayer.replace(tmp, path)


def address(data_dir):
    """Where the shared repository is: the environment's SUTRA_SHARED_LIBRARY, else `repo` of <data>/shared-library.json, else ""."""
    env = os.environ.get(ENV_NAME)
    if env is not None and env.strip():
        return env.strip()
    got = _read(os.path.join(str(data_dir), SETTINGS_FILE)) or {}
    return got["repo"].strip() if isinstance(got.get("repo"), str) else ""


def _state(data_dir):
    got = _read(_state_path(data_dir)) or {}
    return {"last_synced": got.get("last_synced"), "last_ok": got.get("last_ok"), "commit": got.get("commit"), "error": str(got.get("error") or ""),
            "seen": got["seen"] if isinstance(got.get("seen"), dict) else {}, "taken": got["taken"] if isinstance(got.get("taken"), dict) else {},
            "items": got["items"] if isinstance(got.get("items"), list) else []}


# ---------------------------------------------------------------------------------------------------------------- reading a copy
def _sha_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 16), b""):
            h.update(block)
    return h.hexdigest()


def item_digest(files):
    """One sha256 over an item's table of files ({path: sha256}): what "this version" means. The same files are the same digest."""
    return hashlib.sha256(json.dumps(sorted(files.items()), separators=(",", ":")).encode("utf-8")).hexdigest()


def _item(repo, kind, parts, vname):
    """One item folder -> its row. `problem` is "" for an item that may be taken."""
    top, _, content = LAYOUT[kind]
    rel = "/".join([top, *parts, vname])
    folder = os.path.join(repo, top, *parts, vname)
    version = int(VERSION.fullmatch(vname).group(1))
    row = {"kind": kind, "key": "/".join([kind, *parts]), "name": parts[-1], "version": version, "author": "", "path": rel, "digest": "", "problem": ""}

    def refused(why):
        row["problem"] = why
        return row
    meta = _read(os.path.join(folder, shared_clean.ITEM_FILE))
    if meta is None or meta.get("schema") != ITEM_SCHEMA:
        return refused("It has no item record this app can read.")
    files = meta.get("files")
    if meta.get("kind") != kind or meta.get("version") != version or not isinstance(meta.get("name"), str) or not meta["name"].strip():
        return refused("Its record does not match the folder it is in.")
    if not isinstance(files, dict) or not files or not all(isinstance(k, str) and isinstance(v, str) and SHA.fullmatch(v) for k, v in files.items()):
        return refused("Its record lists no files this app can check.")
    author = meta.get("author")
    if not (isinstance(author, str) and AUTHOR.fullmatch(author)):
        return refused("Its record does not say who made it.")
    row["name"], row["author"] = meta["name"].strip()[:200], author
    row["digest"] = item_digest(files)
    found = shared_clean.check(folder, kind)
    if found:
        return refused("The cleaning check refused it: " + shared_clean.refusal(found))
    on_disk = [f for f in shared_clean.files_of(folder) if f != shared_clean.ITEM_FILE]
    if sorted(files) != on_disk:
        return refused("Its files are not the ones its record lists.")
    if content is not None and on_disk != [content]:
        return refused("It does not hold the one file this kind of item has.")
    for name, sha in files.items():
        if _sha_file(os.path.join(folder, *name.split("/"))) != sha:
            return refused("A file of it is not the one its record lists (the sha256 differs).")
    return row


def read_items(repo):
    """Every item of a copy of the shared repository, by its fixed layout, sorted. A copy that is not a shared library has none."""
    if (_read(os.path.join(repo, "library.json")) or {}).get("schema") != SCHEMA:
        return []
    rows = []

    def walk(kind, base, parts, depth):
        try:
            names = sorted(n for n in os.listdir(base) if not n.startswith("."))
        except OSError:
            return
        for n in names:
            path = os.path.join(base, n)
            if len(rows) >= MAX_ITEMS or os.path.islink(path) or not os.path.isdir(path):
                continue
            if depth == 0:
                if VERSION.fullmatch(n):
                    rows.append(_item(repo, kind, parts, n))
            elif NAME.fullmatch(n):
                walk(kind, path, [*parts, n], depth - 1)

    for kind, (top, depth, _) in LAYOUT.items():
        walk(kind, os.path.join(repo, top), [], depth)
    return sorted(rows, key=lambda r: (r["kind"], r["key"], r["version"]))


ORDER = ("program",)          # the kinds of item, in the order a pull reads them


def _apply(data_dir, library, state):
    """Check the copy's items against what this computer has seen and write the rows the status shows (D785: nothing is taken into the
    library any more; every item that passes is listed, to view and to copy)."""
    repo = repo_dir(data_dir)
    seen, rows = state["seen"], []
    for item in sorted(read_items(repo), key=lambda r: (ORDER.index(r["kind"]), r["key"], r["version"])):
        ident = f"{item['key']}@{item['version']}"
        row = {k: item[k] for k in ("kind", "key", "name", "version", "author")}
        if not item["problem"] and ident in seen and seen[ident] != item["digest"]:
            item["problem"] = "This version changed after it was shared. Versions never change; the copy taken before is kept."
        if item["problem"]:
            rows.append({**row, "state": "refused", "why": item["problem"], "local": None})
            continue
        seen[ident] = item["digest"]
        rows.append({**row, "state": "shared", "why": "", "local": None})      # a program artifact: listed in the Shared layer, to view and to copy
    state["items"] = rows
    return state


def _stamp():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def sync(data_dir, library, pull=None):
    """Pull the shared repository, check it and take what passes. Never raises; the status says how it went. Offline, without git or
    without access, the last copy and everything taken from it stay as they are."""
    where = address(data_dir)
    if not where:
        return status(data_dir)
    with _SYNC:
        state = _state(data_dir)
        try:
            got = (pull or shared_repo.sync)(where, repo_dir(data_dir))
        except Exception:  # noqa: BLE001  a pull must never take the app down
            got = shared_repo.Result(False, commit=state.get("commit"), error="The shared library could not be pulled.")
        state["last_synced"], state["error"] = _stamp(), got["error"]
        if got["ok"]:
            state["last_ok"], state["commit"] = state["last_synced"], got["commit"]
            try:
                state = _apply(data_dir, library, state)
            except Exception:  # noqa: BLE001
                state["error"] = "The shared library was pulled, but its items could not be read."
        try:
            _write(_state_path(data_dir), state)
        except OSError:
            pass
    return status(data_dir)


def status(data_dir):
    where = address(data_dir)
    problem = shared_repo.address_problem(where) if where else ""
    state = _state(data_dir)
    items = state["items"] if where else []
    counts = {s: sum(1 for r in items if r.get("state") == s) for s in ("taken", "shared", "refused")}
    return {"schema": STATUS_SCHEMA, "connected": bool(where) and not problem, "repo": shared_repo.shown(where),
            "last_synced": state["last_synced"] if where else None, "last_ok": state["last_ok"] if where else None,
            "commit": state["commit"] if where else None, "error": problem or (state["error"] if where else ""), "items": items, "counts": counts}


def sync_soon(data_dir, library):
    """Start one sync in the background (app start): returns at once, and does nothing when no shared library is set."""
    if not address(data_dir):
        return None
    t = threading.Thread(target=sync, args=(str(data_dir), str(library)), name="shared-library-sync", daemon=True)
    t.start()
    return t
