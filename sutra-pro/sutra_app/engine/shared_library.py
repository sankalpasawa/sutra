"""The central library on this computer: the Shared layer (D501). Sutra's own module, not a vendored file.

Templates and program artifacts made on one computer reach the others through one shared git repository. This module is the
PULL half: it brings that repository in as a read-only copy, checks every item of it, and takes the templates that pass into
the app's one library, so J2's own router finds a shared template exactly as it finds a local one. No vendored file changes:
a template goes in through J2's own `store`, a run template through J2's own `save_run_template`.

    <data>/shared-library.json           {"repo": "<address>"}: where the shared repository is. SUTRA_SHARED_LIBRARY in the
                                         environment wins. No address: nothing here does anything.
                                         D881 adds "folder": the shared library is that one folder of the repository
                                         (`"repo": "https://github.com/sankalpasawa/sutra.git", "folder": "shared-library"`:
                                         the Sutra repository itself). The layout below then starts in that folder, the copy
                                         holds that folder only, and a share touches nothing outside it.
    <data>/library-shared/repo/          the read-only copy (shared_repo.py); the app never writes in it
    <data>/library-shared/state.json     what this computer knows: when it last synced and how that went, every shared item
                                         it has seen with its digest, and where each one it took went in the library

The shared repository (layout "shared-library/1"; an item is one folder, and it describes itself, so two people who share at
the same time touch no common file):

    library.json                                             {"schema": "shared-library/1"}
    templates/<type>/<section>/<name>/v<N>/item.json         + spec.json      a section template
    run-templates/<id>/v<N>/item.json                        + template.json  a run template
    programs/<name>/v<N>/item.json                           + files/...      a program artifact: code and tests only

    item.json   {"schema": "shared-item/1", "kind", "name", "version", "author", "made_with", "files": {"<path>": "<sha256>"}}

What is refused, each with plain words in the status (the rest of the pull goes on):
    a folder that is not where its item says it is, a file the item does not list or whose sha256 differs, anything the
    cleaning check finds (shared_clean.py: a secret, a home path, an email, a link, run data, size), a template J2's own
    check refuses, and a version that CHANGED after this computer first saw it: versions never change, a change is a new one.

A template that is taken keeps its own name; J2 gives it the next free version number of its family here, which can differ
from its number in the shared repository. state.json keeps both, and who made it. A local item is never replaced: J2's store
adds, and a run template whose name a local one already has is skipped and named. A program artifact stays in the Shared
layer in phase 1: it is listed, to view and to copy, and no run starts from it.

    address(data_dir)                     the shared repository's address, or ""
    status(data_dir)                      {"schema", "connected", "repo", "folder", "last_synced", "last_ok", "commit", "error", "items", "counts"}
    sync(data_dir, library, pull=...)     pull, check, take; -> status. Never raises.
    origins(data_dir)                     {"<type>/<section slug>/<name slug>@<local version>": {"author", "version", "kind"}} and
                                          {"run-template/<id>": {...}}: which library items came from the shared repository
    mark_shelf(shelf, data_dir)           the catalog's template shelf with `shared` {"author", "version"} on the rows that came from it
    read_items(repo_dir)                  the items of a copy, each {"kind", "key", "name", "version", "author", "path", "digest", "problem"}
"""
import contextlib
import hashlib
import json
import os
import re
import tempfile
import threading
import time

from sutra_app import oslayer

from . import j2_template_lib as L
from . import shared_clean, shared_repo

__all__ = ["SCHEMA", "ITEM_SCHEMA", "STATUS_SCHEMA", "ENV_NAME", "SETTINGS_FILE", "address", "folder", "shared_dir", "repo_dir", "items_dir", "pull_copy",
           "is_library", "status", "sync", "origins", "read_items", "item_digest", "mark_shelf", "sync_soon"]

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
LAYOUT = {"template": ("templates", 3, "spec.json"), "run-template": ("run-templates", 1, "template.json"), "program": ("programs", 1, None)}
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


def folder(data_dir):
    """The one folder of the repository that is the shared library (D881): `folder` of <data>/shared-library.json without its outer
    slashes, or "" when the repository itself is the library."""
    got = _read(os.path.join(str(data_dir), SETTINGS_FILE)) or {}
    return got["folder"].strip().strip("/") if isinstance(got.get("folder"), str) else ""


def items_dir(data_dir):
    """Where the items are in the copy: the copy itself, or its one folder (D881). A folder name that is refused is never joined."""
    f = folder(data_dir)
    return os.path.join(repo_dir(data_dir), *f.split("/")) if f and not shared_repo.folder_problem(f) else repo_dir(data_dir)


def pull_copy(data_dir, pull=None):
    """Bring the copy up to date: `shared_repo.sync`'s answer. `pull` stands in for it in a test."""
    f, do = folder(data_dir), pull or shared_repo.sync
    problem = shared_repo.folder_problem(f)
    if problem:
        return shared_repo.Result(False, commit=shared_repo.head(repo_dir(data_dir)), error=problem)
    return do(address(data_dir), repo_dir(data_dir), f) if f else do(address(data_dir), repo_dir(data_dir))


def is_library(root):
    """Does `root` hold a shared library: its library.json names this layout."""
    return (_read(os.path.join(root, "library.json")) or {}).get("schema") == SCHEMA


NO_FOLDER = "The shared library's folder is not in the repository yet, or it holds no library.json."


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
    if not is_library(repo):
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


# ---------------------------------------------------------------------------------------------------------------- taking an item
@contextlib.contextmanager
def _library(library):
    """J2 reads J2_LIBRARY_DIR on every call (views._library does the same for a view): point it at the app's library for one write."""
    from . import views
    with views._LIBRARY_LOCK:
        old = os.environ.get("J2_LIBRARY_DIR")
        os.environ["J2_LIBRARY_DIR"] = str(library)
        try:
            yield
        finally:
            if old is None:
                os.environ.pop("J2_LIBRARY_DIR", None)
            else:
                os.environ["J2_LIBRARY_DIR"] = old


def _take_template(folder, item, taken):
    """A shared section template into the library by J2's own store: (where it is now, "") or (None, why not)."""
    spec = _read(os.path.join(folder, "spec.json"))
    if spec is None:
        return None, "Its template could not be read."
    try:
        t = L.SpecialisedTemplate.model_validate({**spec, "used_by": []})
        if item["key"] != "/".join(["template", t.artifact, L.slug(t.section), L.slug(t.name)]) or item["version"] != t.version:
            return None, "Its template is not the one its folder names."
        stored, version, _created = L.store(t)
    except L.LibraryBusy:
        return None, BUSY
    except Exception:  # noqa: BLE001  J2's own check refused it (pydantic's error, or a ValueError): never taken, never a crash
        return None, "The template library's own check refused it."
    return {"artifact": stored.artifact, "section_slug": L.slug(stored.section), "slug": L.slug(stored.name), "version": version}, ""


def _local_refs(data, taken):
    """A run template names each section template as "name@version", by the number the template had where the run template was made.
    A shared template that was taken here can have another number in this library: name it by the number it has here."""
    for w in data.get("workflows") if isinstance(data.get("workflows"), list) else []:
        if not isinstance(w, dict) or w.get("section_template_kind") != "specialised":
            continue
        name, _, n = str(w.get("section_template") or "").rpartition("@")
        ident = "/".join(["template", str(w.get("artifact")), L.slug(str(w.get("section"))), L.slug(name)]) + "@" + n
        local = (taken.get(ident) or {}).get("local") if name and n.isdigit() else None
        if isinstance(local, dict) and isinstance(local.get("version"), int):
            w["section_template"] = f"{name}@{local['version']}"
    return data


def _take_run_template(folder, item, taken):
    data = _read(os.path.join(folder, "template.json"))
    if data is None:
        return None, "Its run template could not be read."
    same = lambda a, b: a.model_dump(by_alias=True, exclude={"created", "used_by"}) == b.model_dump(by_alias=True, exclude={"created", "used_by"})  # noqa: E731
    try:
        with L._library_lock():
            rt = L.RunTemplate.model_validate(_local_refs(data, taken))
            if item["key"] != "run-template/" + rt.id:
                return None, "Its run template is not the one its folder names."
            old = L.get_run_template(rt.id)
            if old is not None and not same(old, rt):
                return None, "A run template of this name is already in this library. The local one is kept."
            saved = old if old is not None else L.save_run_template(rt)
    except L.LibraryBusy:
        return None, BUSY
    except Exception:  # noqa: BLE001
        return None, "The template library's own check refused it."
    return {"id": saved.id}, ""


BUSY = "The library is busy with a run. It will be taken at the next sync."
TAKERS = {"template": _take_template, "run-template": _take_run_template}
ORDER = ("template", "run-template", "program")          # a run template names section templates: those are taken first


def _apply(data_dir, library, state):
    """Check the copy's items against what this computer has seen, take the new ones, and write the rows the status shows."""
    repo = items_dir(data_dir)
    seen, taken, rows = state["seen"], state["taken"], []
    for item in sorted(read_items(repo), key=lambda r: (ORDER.index(r["kind"]), r["key"], r["version"])):
        ident = f"{item['key']}@{item['version']}"
        row = {k: item[k] for k in ("kind", "key", "name", "version", "author")}
        if not item["problem"] and ident in seen and seen[ident] != item["digest"]:
            item["problem"] = "This version changed after it was shared. Versions never change; the copy taken before is kept."
        if item["problem"]:
            rows.append({**row, "state": "refused", "why": item["problem"], "local": taken.get(ident, {}).get("local")})
            continue
        seen[ident] = item["digest"]
        if item["kind"] not in TAKERS:                                    # a program artifact: listed in the Shared layer, to view and to copy
            rows.append({**row, "state": "shared", "why": "", "local": None})
            continue
        if ident in taken and taken[ident].get("digest") == item["digest"]:
            rows.append({**row, "state": "taken", "why": "", "local": taken[ident].get("local")})
            continue
        with _library(library):
            local, why = TAKERS[item["kind"]](os.path.join(repo, *item["path"].split("/")), item, taken)
        if local is None:
            rows.append({**row, "state": "refused", "why": why, "local": None})
            continue
        taken[ident] = {"local": local, "digest": item["digest"], "author": item["author"], "kind": item["kind"], "name": item["name"],
                        "version": item["version"], "commit": state.get("commit")}
        rows.append({**row, "state": "taken", "why": "", "local": local})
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
            got = pull_copy(data_dir, pull)
        except Exception:  # noqa: BLE001  a pull must never take the app down
            got = shared_repo.Result(False, commit=state.get("commit"), error="The shared library could not be pulled.")
        state["last_synced"], state["error"] = _stamp(), got["error"]
        if got["ok"]:
            state["last_ok"], state["commit"] = state["last_synced"], got["commit"]
            try:
                state = _apply(data_dir, library, state)
                if folder(data_dir) and not is_library(items_dir(data_dir)):
                    state["error"] = NO_FOLDER
            except Exception:  # noqa: BLE001
                state["error"] = "The shared library was pulled, but its items could not be read."
        try:
            _write(_state_path(data_dir), state)
        except OSError:
            pass
    return status(data_dir)


def status(data_dir):
    where = address(data_dir)
    problem = (shared_repo.address_problem(where) or shared_repo.folder_problem(folder(data_dir))) if where else ""
    state = _state(data_dir)
    items = state["items"] if where else []
    counts = {s: sum(1 for r in items if r.get("state") == s) for s in ("taken", "shared", "refused")}
    return {"schema": STATUS_SCHEMA, "connected": bool(where) and not problem, "repo": shared_repo.shown(where), "folder": folder(data_dir) if where and not problem else "",
            "last_synced": state["last_synced"] if where else None, "last_ok": state["last_ok"] if where else None,
            "commit": state["commit"] if where else None, "error": problem or (state["error"] if where else ""), "items": items, "counts": counts}


def origins(data_dir):
    """Which items of the app's library came from the shared repository, by the library's own key."""
    out = {}
    for row in _state(data_dir)["taken"].values():
        local = row.get("local") if isinstance(row, dict) else None
        if not isinstance(local, dict):
            continue
        about = {"author": row.get("author"), "version": row.get("version"), "kind": row.get("kind")}
        if row.get("kind") == "run-template" and isinstance(local.get("id"), str):
            out["run-template/" + local["id"]] = about
        elif all(isinstance(local.get(k), str) for k in ("artifact", "section_slug", "slug")):
            out[f"{local['artifact']}/{local['section_slug']}/{local['slug']}@{local.get('version')}"] = about
    return out


def mark_shelf(shelf, data_dir):
    """The template shelf of the catalog (J2's shelf/1) with `shared` on every row that came from the shared repository:
    {"author", "version"} (who made it, and its number there) on a section template's version row and on a run template's row.
    A copy; rows that are this computer's own are returned as they are. Never raises: a shelf it cannot read comes back unchanged."""
    try:
        marks = origins(data_dir)
        if not marks or not isinstance(shelf, dict):
            return shelf

        def about(key):
            got = marks.get(key)
            return {"author": got.get("author"), "version": got.get("version")} if got else None
        types = []
        for t in shelf.get("types") or []:
            secs = []
            for sec in t.get("sections") or []:
                rows = []
                for v in sec.get("variants") or []:
                    parts = str(v.get("key") or "").split("/")          # <type>/<section slug>/<name slug>/v<N>
                    mark = about(f"{parts[0]}/{parts[1]}/{parts[2]}@{v.get('version')}") if len(parts) == 4 else None
                    rows.append({**v, "shared": mark} if mark else v)
                secs.append({**sec, "variants": rows})
            types.append({**t, "sections": secs})
        rts = [({**r, "shared": about("run-template/" + str(r.get("id")))} if about("run-template/" + str(r.get("id"))) else r) for r in shelf.get("run_templates") or []]
        return {**shelf, "types": types, "run_templates": rts}
    except Exception:  # noqa: BLE001  a mark is never worth a failed catalog
        return shelf


def sync_soon(data_dir, library):
    """Start one sync in the background (app start): returns at once, and does nothing when no shared library is set."""
    if not address(data_dir):
        return None
    t = threading.Thread(target=sync, args=(str(data_dir), str(library)), name="shared-library-sync", daemon=True)
    t.start()
    return t
