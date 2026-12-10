"""The SHARE half of the central library (D501): one library item of this computer becomes a pull request on the shared repository.
Sutra's own module, not a vendored file.

Nothing is ever merged from here. A share packs ONE item into the shared repository's layout (shared_library.py), runs the cleaning
check on exactly what would be sent (shared_clean.py), and only when that finds nothing pushes a branch and opens a pull request with
the person's own GitHub login (`gh`). A person reviews and merges it on GitHub; every other computer gets it at its next pull.

    what(kind, ref, ...)    the item as it would be sent, and nothing sent:
                            {"ok", "kind", "key", "name", "version", "digest", "files": [{"path", "bytes"}], "left_out": [paths],
                             "findings": [...], "refusal": "<plain words>", "already": <version> | None, "branch"}
    send(kind, ref, digest, ...)   the same check again, then the branch and the pull request:
                            {"ok", "branch", "pr": "<url>" | None, "note": "<plain words>", ...the fields above}

`kind` and `ref` name the item:
    "template"       {"artifact", "section", "slug", "version"}    a section template of the app's library (section and slug as the library spells them)
    "run-template"   {"id"}                                         a run template of the app's library
    "program"        {"run", "type"}                                the program a run of the asking team built: its code and tests only

What is refused, in plain words, before anything leaves this computer:
    no shared library is set, or it cannot be pulled now (the version number comes from the shared repository as it is now)
    `gh` is not installed or not signed in (the login is who made the item, and whose pull request it is)
    the item is not there, or J2's own check refuses it
    a run template that names a section template the shared repository does not hold yet (share that template first)
    ANY finding of the cleaning check: a secret, a home path, an email, a name this computer knows, a link, run data, size, a kind of
    file the item may not carry
    the same content is already shared (`already`): there is nothing to send
    `digest` is not the digest of what would be sent now: the item changed since the person looked

Versions never change: the version of a share is the next free number of that item in the shared repository, and its branch is
`share/<kind>-<name>-v<N>`. The commit adds the item's own folder and nothing else. A program's files that are not code or tests
(by extension) are left out and listed, never sent.
"""
import getpass
import json
import os
import re
import shutil
import tempfile

from . import j2_template_lib as L
from . import shared_clean, shared_library, shared_repo

__all__ = ["KINDS", "what", "send", "login", "open_pr", "known_names", "github_repo", "Refused"]

KINDS = shared_library.ORDER
RUN_NAME = re.compile(r"j2-[A-Za-z0-9_-]{1,120}")
PART = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,119}")
GITHUB = re.compile(r"^(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$")
GH_TIMEOUT_S = 60

NOT_SET = "No shared library is set."
NO_GH = "To share, GitHub's command line tool must be installed and signed in. Run: gh auth login"
NOT_THERE = "This item is not in this library."
ALREADY = "This is already in the shared library, as version {n}."
CHANGED = "The item changed since you looked. Look at what will be shared again."
NO_PUSH = "The branch could not be pushed. Your GitHub login may have no write access to the shared library."
NO_PR = "The branch was pushed, but the pull request could not be opened. Open it on GitHub from branch {branch}."
NOT_GITHUB = "The branch was pushed. The shared library is not on GitHub, so there is no pull request to open: branch {branch}."


class Refused(Exception):
    """A share that will not happen; str() is what the person reads."""


# ---------------------------------------------------------------------------------------------------------------- who is sharing
def _run(argv, timeout=GH_TIMEOUT_S):
    """(exit code, stdout) of a command, (None, "") when it is missing or too slow. A test replaces this."""
    import subprocess
    exe = shutil.which(argv[0])
    if exe is None:
        return None, ""
    try:
        done = subprocess.run([exe, *argv[1:]], capture_output=True, timeout=timeout, stdin=subprocess.DEVNULL,
                              env={**os.environ, "GH_PROMPT_DISABLED": "1", "NO_COLOR": "1"})
    except (OSError, subprocess.SubprocessError):
        return None, ""
    return done.returncode, done.stdout.decode("utf-8", "replace").strip()


def login():
    """The GitHub login `gh` is signed in as, or None."""
    code, out = _run(["gh", "api", "user", "--jq", ".login"])
    return out if code == 0 and shared_library.AUTHOR.fullmatch(out) else None


def github_repo(address):
    """"owner/name" of a GitHub address, or None."""
    m = GITHUB.match(str(address or "").strip())
    return f"{m.group(1)}/{m.group(2)}" if m else None


def open_pr(address, branch, title, body):
    """Open the pull request with `gh`: its URL, or None when it could not be opened (the branch is pushed either way)."""
    repo = github_repo(address)
    if repo is None:
        return None
    code, out = _run(["gh", "pr", "create", "--repo", repo, "--head", branch, "--title", title, "--body", body])
    url = out.splitlines()[-1].strip() if code == 0 and out else ""
    return url if url.startswith("https://github.com/") else None


def known_names():
    """The people this computer knows by name: the account that runs the app and git's own user name. The cleaning check refuses them."""
    names = []
    try:
        names.append(getpass.getuser())
    except Exception:  # noqa: BLE001  no account name on this system: nothing to add
        pass
    code, out, _ = shared_repo.git(["config", "--global", "--get", "user.name"])
    if code == 0 and out:
        names.append(out)
    return [n for n in names if n and n.lower() not in ("root", "user", "admin")]


# ---------------------------------------------------------------------------------------------------------------- packing one item
def _write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data if isinstance(data, bytes) else (json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8"))


def _shared_versions(copy, kind, parts):
    """{version: folder} of one item in the copy of the shared repository."""
    base = os.path.join(copy, shared_library.LAYOUT[kind][0], *parts)
    out = {}
    try:
        names = os.listdir(base)
    except OSError:
        return out
    for n in names:
        m = shared_library.VERSION.fullmatch(n)
        if m and os.path.isdir(os.path.join(base, n)) and not os.path.islink(os.path.join(base, n)):
            out[int(m.group(1))] = os.path.join(base, n)
    return out


def _json(path):
    try:
        with open(path, encoding="utf-8") as f:
            got = json.load(f)
    except (OSError, ValueError):
        return None
    return got if isinstance(got, dict) else None


def _template_sha(folder):
    spec = _json(os.path.join(folder, "spec.json"))
    try:
        return L.SpecialisedTemplate.model_validate({**spec, "used_by": []}).compute_sha() if spec else None
    except Exception:  # noqa: BLE001
        return None


def _pack_template(ref, copy, **_):
    parts = [ref.get("artifact"), ref.get("section"), ref.get("slug")]
    version = ref.get("version")
    if not all(isinstance(p, str) and shared_library.NAME.fullmatch(p) for p in parts) or not isinstance(version, int) or isinstance(version, bool):
        raise Refused(NOT_THERE)
    got = L.load(*parts, version)
    if not got:
        raise Refused(NOT_THERE)
    try:
        t = L.SpecialisedTemplate.model_validate({**got[0], "used_by": []})
    except Exception:  # noqa: BLE001
        raise Refused("The template library's own check refuses this template, so it is not shared.") from None
    parts = [t.artifact, L.slug(t.section), L.slug(t.name)]
    there = _shared_versions(copy, "template", parts)
    sha = t.compute_sha()
    already = next((n for n, folder in sorted(there.items()) if _template_sha(folder) == sha), None)
    n = max(there, default=0) + 1
    spec = t.model_dump(exclude={"used_by"})
    spec["version"], spec["sha"] = n, sha
    return parts, t.name, n, already, {"spec.json": spec}, []


def _same_run_template(a, b):
    drop = {"created", "used_by"}
    return a.model_dump(by_alias=True, exclude=drop) == b.model_dump(by_alias=True, exclude=drop)


def _pack_run_template(ref, copy, **_):
    rt = L.get_run_template(ref.get("id")) if isinstance(ref.get("id"), str) and shared_library.NAME.fullmatch(ref["id"]) else None
    if rt is None:
        raise Refused(NOT_THERE)
    data = rt.model_dump(by_alias=True)
    data["used_by"] = []
    missing = []
    for w in data["workflows"]:                                  # each section template by its number in the SHARED repository
        if w.get("section_template_kind") != "specialised":
            continue
        name, _, num = str(w.get("section_template") or "").rpartition("@")
        got = L.load(w["artifact"], L.slug(w["section"]), L.slug(name), int(num)) if name and num.isdigit() else None
        sha = None
        if got:
            try:
                sha = L.SpecialisedTemplate.model_validate({**got[0], "used_by": []}).compute_sha()
            except Exception:  # noqa: BLE001
                sha = None
        there = _shared_versions(copy, "template", [w["artifact"], L.slug(w["section"]), L.slug(name)])
        shared_n = next((n for n, folder in sorted(there.items()) if sha and _template_sha(folder) == sha), None)
        if shared_n is None:
            missing.append(name or str(w.get("section_template")))
        else:
            w["section_template"] = f"{name}@{shared_n}"
    if missing:
        raise Refused("This run template uses section templates that are not in the shared library yet. Share them first: " + ", ".join(sorted(set(missing))) + ".")
    try:
        out = L.RunTemplate.model_validate(data)
    except Exception:  # noqa: BLE001
        raise Refused("The template library's own check refuses this run template, so it is not shared.") from None
    there = _shared_versions(copy, "run-template", [out.id])
    already = None
    for n, folder in sorted(there.items()):
        old = _json(os.path.join(folder, "template.json"))
        try:
            if old and _same_run_template(L.RunTemplate.model_validate(old), out):
                already = n
        except Exception:  # noqa: BLE001
            pass
    return [out.id], out.name, max(there, default=0) + 1, already, {"template.json": out.model_dump(by_alias=True)}, []


NOT_A_PROGRAM = "This is not a program a run built, so it has no code to share."


def _pack_program(ref, copy, runs_dir=None, **_):
    from . import views
    run, kind = ref.get("run"), ref.get("type")
    d = os.path.join(runs_dir, run) if runs_dir and isinstance(run, str) and RUN_NAME.fullmatch(run) else None
    if not d or not os.path.isdir(d) or not isinstance(kind, str):
        raise Refused(NOT_THERE)
    if not views.is_program_form(views.run_forms(d).get(kind)):      # a program only (D475, D500): a website or a folder of notes is no program
        raise Refused(NOT_A_PROGRAM)
    try:
        row = next((x for x in L.run_artifacts(d) if x.get("type") == kind), None)
    except Exception:  # noqa: BLE001
        row = None
    listing = row.get("listing") if isinstance(row, dict) else None
    folder = str(listing.get("folder") or "").strip("/") if isinstance(listing, dict) else ""
    if not folder or not PART.fullmatch(folder):
        raise Refused(NOT_A_PROGRAM)
    files, left = {}, []
    for f in listing.get("files") or []:
        rel = f.get("path") if isinstance(f, dict) else None
        if not isinstance(rel, str) or not rel:
            continue
        path = views.served_inside(d, f"{folder}/{rel}")           # the run's own list, and never a file whose real place is outside the run folder
        if not path or os.path.splitext(rel)[1].lower() not in shared_clean.PROGRAM_EXT:
            left.append(rel)                                        # data, pictures, logs, anything that is not code or a test
            continue
        data = views.read_served(d, path)      # (D612, P143): through linksafe: a name swapped for a link after `served_inside` said yes is not read (it would go into a pull request)
        if data is None:
            left.append(rel)
            continue
        files["files/" + rel] = data
    if not files:
        raise Refused("This program has no code or test files to share.")
    parts = [L.slug(folder)]
    there = _shared_versions(copy, "program", parts)
    import hashlib
    digest = shared_library.item_digest({k: hashlib.sha256(v).hexdigest() for k, v in files.items()})
    already = next((n for n, old in sorted(there.items())
                    if shared_library.item_digest((_json(os.path.join(old, shared_clean.ITEM_FILE)) or {}).get("files") or {"": ""}) == digest), None)
    return parts, folder, max(there, default=0) + 1, already, files, sorted(left)


PACKERS = {"template": _pack_template, "run-template": _pack_run_template, "program": _pack_program}


def _pack(kind, ref, data_dir, library, runs_dir, author, made_with, out):
    """Write the item into `out` as the shared repository would hold it; -> the fields of `what`."""
    import hashlib
    if kind not in PACKERS or not isinstance(ref, dict):
        raise Refused(NOT_THERE)
    copy = shared_library.repo_dir(data_dir)
    with shared_library._library(library):
        parts, name, version, already, files, left = PACKERS[kind](ref, copy, runs_dir=runs_dir)
    rel = "/".join([shared_library.LAYOUT[kind][0], *parts, f"v{version}"])
    folder = os.path.join(out, *rel.split("/"))
    table = {}
    for path, data in files.items():
        _write(os.path.join(folder, *path.split("/")), data)
        with open(os.path.join(folder, *path.split("/")), "rb") as f:
            table[path] = hashlib.sha256(f.read()).hexdigest()
    _write(os.path.join(folder, shared_clean.ITEM_FILE), {"schema": shared_library.ITEM_SCHEMA, "kind": kind, "name": name, "version": version,
                                                          "author": author, "made_with": str(made_with or ""), "files": table})
    return {"kind": kind, "key": "/".join([kind, *parts]), "name": name, "version": version, "digest": shared_library.item_digest(table),
            "already": already, "path": rel, "folder": folder, "left_out": left,
            "files": [{"path": p, "bytes": os.path.getsize(os.path.join(folder, *p.split("/")))} for p in sorted(table)],
            "branch": f"share/{kind}-{parts[-1]}-v{version}"}


def _checked(kind, ref, data_dir, library, runs_dir, redact, made_with, names, pull, who, out):
    where = shared_library.address(data_dir)
    if not where:
        raise Refused(NOT_SET)
    got = (pull or shared_repo.sync)(where, shared_library.repo_dir(data_dir))      # the next free version is the shared repository's, as it is now
    if not got["ok"]:
        raise Refused(got["error"] or "The shared library could not be pulled.")
    author = (who or login)()
    if not author:
        raise Refused(NO_GH)
    item = _pack(kind, ref, data_dir, library, runs_dir, author, made_with, out)
    found = shared_clean.check(item["folder"], kind, names=known_names() if names is None else names, redact=redact)
    item["findings"], item["refusal"] = found, shared_clean.refusal(found)
    if not found and item["already"] is not None:
        item["refusal"] = ALREADY.format(n=item["already"])
    item["ok"] = item["refusal"] == ""
    return where, author, item


def _public(item):
    return {k: v for k, v in item.items() if k not in ("folder", "path")}


def _outbox(data_dir):
    base = os.path.join(shared_library.shared_dir(data_dir), "outbox")
    os.makedirs(base, exist_ok=True)
    return tempfile.mkdtemp(dir=base, prefix="share-")


def what(kind, ref, data_dir, library, runs_dir=None, redact=None, made_with="", names=None, pull=None, who=None):
    """What a share of this item would send, with the cleaning check's findings. Nothing leaves this computer. Never raises:
    a share that cannot be prepared answers {"ok": False, "refusal": "<plain words>"}."""
    out = _outbox(data_dir)
    try:
        return _public(_checked(kind, ref, data_dir, library, runs_dir, redact, made_with, names, pull, who, out)[2])
    except Refused as e:
        return {"ok": False, "refusal": str(e), "findings": []}
    except Exception:  # noqa: BLE001  a share must never take the app down
        return {"ok": False, "refusal": "This item could not be prepared for sharing.", "findings": []}
    finally:
        shutil.rmtree(out, ignore_errors=True)


def _git(args, cwd):
    code, _, err = shared_repo.git(args, cwd=cwd)
    return code == 0, err


def send(kind, ref, digest, data_dir, library, runs_dir=None, redact=None, made_with="", names=None, pull=None, who=None, pr=None):
    """Check again, then push the item's branch and open the pull request. `digest` is the digest `what` answered: what is sent is
    what the person saw. Never raises; nothing is pushed unless every check passed."""
    out = _outbox(data_dir)
    try:
        where, author, item = _checked(kind, ref, data_dir, library, runs_dir, redact, made_with, names, pull, who, out)
        if not item["ok"]:
            return {**_public(item), "branch": None, "pr": None, "note": ""}
        if digest != item["digest"]:
            return {**_public(item), "ok": False, "refusal": CHANGED, "branch": None, "pr": None, "note": ""}
        work = os.path.join(out, "work")
        ok, _ = _git(["clone", "--quiet", "--no-tags", "--single-branch", "--no-recurse-submodules", "--", where, work], None)
        if not ok:
            return {**_public(item), "ok": False, "refusal": "The shared library could not be reached to send the item.", "branch": None, "pr": None, "note": ""}
        branch, target = item["branch"], os.path.join(work, *item["path"].split("/"))
        if os.path.exists(target):
            return {**_public(item), "ok": False, "refusal": CHANGED, "branch": None, "pr": None, "note": ""}
        shutil.copytree(item["folder"], target)
        title = f"Share {kind.replace('-', ' ')}: {item['name']} v{item['version']}"
        steps = (["checkout", "--quiet", "-b", branch], ["add", "--", item["path"]],
                 ["-c", f"user.name={author}", "-c", f"user.email={author}@users.noreply.github.com", "-c", "commit.gpgsign=false",
                  "commit", "--quiet", "-m", title + "\n\nShared from Sutra. The cleaning check found nothing in it."])
        for step in steps:
            ok, _ = _git(step, work)
            if not ok:
                return {**_public(item), "ok": False, "refusal": "The item could not be prepared as a branch.", "branch": None, "pr": None, "note": ""}
        code, names_only, _ = shared_repo.git(["show", "--name-only", "--format=", "HEAD"], cwd=work)
        sent = sorted(n for n in names_only.splitlines() if n.strip())
        if code != 0 or not sent or any(not n.startswith(item["path"] + "/") for n in sent):          # the commit holds the item's own folder and nothing else
            return {**_public(item), "ok": False, "refusal": "The item could not be prepared as a branch.", "branch": None, "pr": None, "note": ""}
        ok, _ = _git(["push", "--quiet", "origin", f"HEAD:refs/heads/{branch}"], work)
        if not ok:
            return {**_public(item), "ok": False, "refusal": NO_PUSH, "branch": None, "pr": None, "note": ""}
        body = (f"Shared from Sutra by {author}.\n\n- Kind: {kind}\n- Name: {item['name']}\n- Version: {item['version']}\n- Files: {len(item['files'])}\n\n"
                "The cleaning check found no secret, home path, email address, run data or link in it. Please review before merging: "
                "a personal name or a business fact written in prose cannot be found by code.")
        url = (pr or open_pr)(where, branch, title, body)
        note = "" if url else (NO_PR if github_repo(where) else NOT_GITHUB).format(branch=branch)
        return {**_public(item), "ok": True, "branch": branch, "pr": url, "note": note}
    except Refused as e:
        return {"ok": False, "refusal": str(e), "findings": [], "branch": None, "pr": None, "note": ""}
    except Exception:  # noqa: BLE001
        return {"ok": False, "refusal": "This item could not be shared.", "findings": [], "branch": None, "pr": None, "note": ""}
    finally:
        shutil.rmtree(out, ignore_errors=True)
