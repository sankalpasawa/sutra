"""Output types defined by data (docs/remove-hardcoding-plan.md, step 1).

load(name) reads one output type from artifacts/types.json and the files its entry points to (the intake prompt, the
charter format, the builder guidance, the plan and atom rules of a document, the necessary conditions), checks them, and
returns the type in the shape j2.output_def gives every run.
A type that fails a check is refused with the reason (ValueError): a run never half-uses it.
"""
import json
import os
import re
import shutil
import sys
import time
from sutra_app import oslayer      # P17: the lock and the atomic replace

HERE = os.path.dirname(os.path.abspath(__file__))
TYPES_PATH = os.path.join(HERE, "artifacts", "types.json")
AGENTS_DIR = os.getenv("J2_AGENTS_DIR") or os.path.join(HERE, "agents", "j2")     # P2: a page type's builder is a role file
CONDITIONS_DIR = os.path.join(HERE, "conditions")
NEEDED = ("label", "noun", "form", "output", "min_done_when", "conditions", "rubric", "check_types", "done", "intake", "charter_format", "workflow", "cost")
DOC_NEEDED = ("file", "builder", "atom_rules")
# What a form makes (its "output" in types.json) and what a form of that kind must declare. A form's name is never read.
OUTPUTS = {"file": (), "folder": ("folder", "builder", "atom_rules", "tools", "allow")}      # P56: test_runner when "tests" (load)
EXPORTS = (None, "docx")
TEXTS = {"intake": "intake", "charter_format": "charter_fmt", "atom_rules": "atom_rules"}      # field -> OUTPUTS key
# P98 (D572): the parts a type must carry to load. A form may give them (document, agent, notes) or leave them to the type (page:
# only website carries them). A new type of a form that leaves them is given a copy of each from a complete type of that form in
# types.json, and a saved one that lacks them is mended the same way, once (`_mend`). None, "", [] and {} are a missing part.
BORROW = ("workflow", "cost", "conditions", "rubric", "done", "intake", "charter_format")
EMPTY = (None, "", [], {})
REPAIR_LOCK_WAIT_S = 2.0      # P98: the most a read that mends the store waits for its lock; busy, it serves the mended types unsaved


DOCUMENT = "Document"      # generic.json's document-level template, not a section
TEMPLATES_DIR = os.path.join(HERE, "templates")
# Types a run makes (j2_types.create) are local and git-ignored: their entries and their templates; --promote moves one
# into types.json and templates/ for a pull request.
_STORE = os.getenv("J2_TYPES_DIR")      # P17: the host's per-user folder for the types runs make; unset: J2's own places
LOCAL_TYPES_PATH = os.path.join(_STORE, "types.local.json") if _STORE else os.path.join(HERE, "artifacts", "types.local.json")
LOCAL_LIBRARY_DIR = os.path.join(_STORE, "templates") if _STORE else os.path.join(HERE, "library", "types")
TYPES_LOCK_WAIT_S = 30.0      # P17: the most `create` waits for the store lock
LOCAL_LIBRARY_REL = "library/types"      # how a local entry's "template" names LOCAL_LIBRARY_DIR
NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,40}$")

# P18: output types the host registers in its own process (the project output): name -> {"entry": json-safe entry,
# "extras": what data cannot carry (callables, flags), handed to output_def unchanged}. Never written to a file.
HOST = {}


def register(entry, extras=None):
    """P18: add a host type. `entry` is a JSON-safe `kind: "type"` entry whose name NAME_RE accepts and that names its owner
    in entry["host"]. A name types.json or the local store already has is refused (ValueError); the same owner registering
    the same name again replaces its entry; another owner is refused. `extras` (callables, flags) ride beside the entry."""
    try:
        entry = json.loads(json.dumps(entry))      # a copy, and the proof that it is JSON-safe
    except (TypeError, ValueError) as e:
        raise ValueError(f"host type: the entry is not JSON-safe ({e})") from None
    if not isinstance(entry, dict) or entry.get("kind") != "type":
        raise ValueError("host type: the entry must be an object with kind: type")
    name, owner = entry.get("name"), entry.get("host")
    if not NAME_RE.match(str(name or "")):
        raise ValueError(f"host type {name!r}: the name must match {NAME_RE.pattern}")
    if not isinstance(owner, str) or not owner:
        raise ValueError(f"host type {name}: the entry must name its owner in \"host\"")
    with open(TYPES_PATH, encoding="utf-8") as f:
        taken = {t.get("name") for t in json.load(f)["types"]} | {t.get("name") for t in _read_local()}
    if name in taken:
        raise ValueError(f"host type {name}: the name is already a type of {os.path.basename(TYPES_PATH)} or of the local store")
    if name in HOST and HOST[name]["entry"].get("host") != owner:
        raise ValueError(f"host type {name}: already registered by {HOST[name]['entry'].get('host')}")
    HOST[name] = {"entry": entry, "extras": dict(extras or {})}
    _CACHE.clear()


def template_path(name, path=None):
    """Where a type's template file is: its entry points to it (templates/<name>/generic.json when it doesn't); a type a
    run made (library/types/...) has it in the local library."""
    e = next((t for t in _read_types(path)["types"] if t.get("name") == name), {})
    return _template_file_of(e.get("template") or f"templates/{name}/generic.json")


def _template_file_of(rel):
    """P144 (D624): a template file named in types.json (a type's or a form's "template"), as a path."""
    if os.path.isabs(rel):      # P18: a host type's template is a file of the host
        return rel
    if rel.startswith(LOCAL_LIBRARY_REL + "/"):
        return os.path.join(LOCAL_LIBRARY_DIR, os.path.relpath(rel, LOCAL_LIBRARY_REL))
    return os.path.join(TEMPLATES_DIR, os.path.relpath(rel, "templates"))


_TEMPLATES = {}


def asks_assumptions(name, path=None):
    """True when a type's template asks for the closing "Assumptions to confirm" section (generic.json
    "assumptions_section": true); a document without it ends with its own sections."""
    try:
        with open(template_path(name, path), encoding="utf-8") as f:
            return json.load(f).get("assumptions_section") is True
    except (OSError, ValueError):
        return False


def template_file(name):
    """Every template of a type's generic.json, in file order, the document-level one included; () when the type has no
    generic.json. The file is the hand-edited source of the type's sections, fields, rules and rendering: it is read
    again only when it changed, so the entries stay the same objects until then (what is built from them is kept by them)."""
    p = template_path(str(name or ""))
    try:
        st = os.stat(p)
    except OSError:
        return ()
    key = (p, st.st_mtime_ns, st.st_size)
    if key not in _TEMPLATES:
        for k in [k for k in _TEMPLATES if k[0] == p]:
            del _TEMPLATES[k]
        try:
            with open(p, encoding="utf-8") as f:
                _TEMPLATES[key] = tuple(json.load(f)["templates"])
        except (ValueError, KeyError, TypeError) as e:      # a hand edit that broke the file is named, with the file
            raise ValueError(f"{p} is not a readable generic.json ({type(e).__name__}: {e})") from None
    return _TEMPLATES[key]


def template(name):
    """The section templates of a type's template library entry (templates/<name>/generic.json), in document order;
    the document-level template left out. () when the type has no generic.json."""
    return tuple(t for t in template_file(name) if t.get("section") != DOCUMENT)


template.cache_clear = _TEMPLATES.clear      # what a test calls after it points TEMPLATES_DIR at a copy


def section_template(name, section):
    """One section's template, by its exact name (None when the type has no such section)."""
    return next((t for t in template(name) if t.get("section") == section), None)


def document(name):
    """The document-level template of a type (the whole document as one object), or None when its file has none."""
    return next((t for t in template_file(name) if t.get("section") == DOCUMENT), None)


def style_guide(path=None):
    """The template a page's first builder fills for the style guide (the page form's "style_guide" in types.json)."""
    return (_read_types(path).get("forms") or {}).get("page", {}).get("style_guide")


def templated(path=None):
    """Every name with a template file, in types.json order: each output type, and before the first type of a form the
    style guide that form names. These are the artifacts the template library knows."""
    d, out = _read_types(path), []
    for t in d["types"]:
        if t.get("kind") != "type" or t.get("name") in HOST:      # P18: a host type is not a template-library artifact
            continue
        guide = ((d.get("forms") or {}).get(t.get("form")) or {}).get("style_guide")
        for n in ([guide] if guide else []) + [t["name"]]:
            if n not in out and os.path.isfile(template_path(n, path)):
                out.append(n)
    return out


def sections(name):
    """A type's section names, from its template (the source for section names)."""
    return tuple(t["section"] for t in template(name))


def section_parts(name, path=None):
    """{section: the rate-card part one section costs at least} (cost.section_parts, else cost.section_part)."""
    cost = _merged(name, path)["cost"]
    return {s: (cost.get("section_parts") or {}).get(s, cost.get("section_part")) for s in sections(name)}


def id_prefixes(name):
    """{list field: id prefix} from the template's ids_sequential rules ("requirements": "R")."""
    return {r["path"]: r["prefix"] for t in template(name) for r in t.get("rules") or [] if r.get("rule") == "ids_sequential"}


def _text(rel):
    """A prompt file, its text exactly (the one newline that ends the file is not part of it)."""
    with open(os.path.join(HERE, rel), encoding="utf-8") as f:
        t = f.read()
    return t[:-1] if t.endswith("\n") else t


_CACHE = {}


def _stamp(p):
    return (p, os.path.getmtime(p), os.path.getsize(p)) if os.path.isfile(p) else (p, None, None)


def _read_local():
    """The types runs made (LOCAL_TYPES_PATH, git-ignored): [] when there are none."""
    if not os.path.isfile(LOCAL_TYPES_PATH):
        return []
    with open(LOCAL_TYPES_PATH, encoding="utf-8") as f:
        return json.load(f).get("types") or []


def _read_types(path=None):
    """types.json with the local types (types.local.json) after its own types, before its records; read again only
    when a file changed (a new type is saved during a run). A local type whose name is already taken is left out, with
    the reason in "refused"."""
    p = path or TYPES_PATH
    key = _stamp(p) + _stamp(LOCAL_TYPES_PATH)
    if key not in _CACHE:
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        mended, refused = _mend(d)      # P98 (D572): a local type that lacks parts is filled in (the store saved once); one that cannot be is refused
        key = _stamp(p) + _stamp(LOCAL_TYPES_PATH)      # the mend may have saved the store
        taken, local = {t.get("name") for t in d["types"]}, []
        for t in mended:
            if t.get("name") in taken:
                refused.append(f"local type {t.get('name')} refused: {os.path.basename(p)} already has a type of that "
                               f"name (rename it in {os.path.basename(LOCAL_TYPES_PATH)})")
                continue
            taken.add(t.get("name"))
            local.append({**t, "local": True})
        at = next((i for i, t in enumerate(d["types"]) if t.get("kind") != "type"), len(d["types"]))
        d["types"][at:at] = local + [e["entry"] for e in HOST.values()]      # P18
        d["refused"] = refused
        for r in refused:
            print(f"j2_types: {r}", file=sys.stderr)
        _CACHE.clear()
        _CACHE[key] = d
    return _CACHE[key]


import threading      # P98: here, beside what uses it (P17's imports are one edit)

REPAIRED = []      # P98: what `_mend` filled in that no run has said yet ({"text", "event"}); `take_repairs` hands each out once
_SAID = set()      # P98: the types already said in this process
_NOTES = threading.Lock()


class _Lock:
    """P98 (D572): the exclusive lock on <store>/.lock that P17's `create` takes (oslayer.try_lock), as a `with`, for the mend that
    saves the store. Not got in `wait` seconds: ValueError (the mend then serves the types unsaved and tries again at the next read)."""

    def __init__(self, wait):
        self.wait, self.fd = wait, None

    def __enter__(self):
        os.makedirs(os.path.dirname(LOCAL_TYPES_PATH), exist_ok=True)
        fd = os.open(os.path.join(os.path.dirname(LOCAL_TYPES_PATH), ".lock"), os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
        deadline = time.monotonic() + self.wait
        while not oslayer.try_lock(fd):
            if time.monotonic() >= deadline:
                os.close(fd)
                raise ValueError(f"the local type store is locked by another run (waited {self.wait:g} s)") from None
            time.sleep(0.05)
        self.fd = fd
        return self

    def __exit__(self, *exc):
        try:
            oslayer.unlock(self.fd)
        finally:
            os.close(self.fd)


def _copy(v):
    return json.loads(json.dumps(v))


def _combine(entry, form, d):
    """P98 (D572): `entry` with its form's data under it, as `_merged` makes it before any placeholder is filled. No file is read
    and `_read_types` is not asked, so a mend can use it while the types are still being read."""
    bt = {k: v for k, v in (d.get("builder_tools") or {}).items() if k in ("tools", "allow")}
    out = {**bt, **{k: v for k, v in form.items() if k not in ("workflow", "cost")}, **entry}
    for k in ("workflow", "cost"):
        own = entry.get(k)
        out[k] = {**(form.get(k) or {}), **(own if isinstance(own, dict) else {})}
    return out


def _gaps(m):
    """P98 (D572): what the combined entry `m` lacks of the parts a type must carry, by name: each of BORROW that is empty, and the
    keys inside cost and workflow that the engine reads without a default ("cost.card"; "cost.parts", whole numbers, unless the
    form is a document's; "cost.item_parts", each with a part; "workflow.template"; "workflow.refs", a valid pattern)."""
    out = [k for k in BORROW if m.get(k) in EMPTY]
    cost, wf = m.get("cost"), m.get("workflow")
    if cost not in EMPTY:
        text = lambda v: isinstance(v, str) and bool(v)
        if not (isinstance(cost, dict) and text(cost.get("card"))):
            out.append("cost.card")
        parts = cost.get("parts") if isinstance(cost, dict) else None
        if m.get("form") != "document" and not (isinstance(parts, dict) and all(
                isinstance(n, int) and not isinstance(n, bool) and n >= 0 for n in parts.values())):
            out.append("cost.parts")
        items = cost.get("item_parts") if isinstance(cost, dict) else None
        if items not in EMPTY and not (isinstance(items, list) and all(isinstance(x, dict) and text(x.get("part")) for x in items)):
            out.append("cost.item_parts")
    if wf not in EMPTY:
        out += [f"workflow.{k}" for k in ("template", "refs") if not (isinstance(wf, dict) and isinstance(wf.get(k), str) and wf[k])]
        if "workflow.refs" not in out:
            try:
                re.compile(wf["refs"])
            except re.error:
                out.append("workflow.refs")
    return out


def _donor(d, form):
    """P98 (D572): (name, combined entry) of the first type of types.json itself (not a local or a host type) of this form that
    lacks none of the parts (website, for the page form); (None, None) when there is none."""
    fs = d.get("forms") or {}
    for t in d["types"]:
        if t.get("kind") == "type" and t.get("form") == form and not t.get("local") and not t.get("host") and isinstance(fs.get(form), dict):
            m = _combine(t, fs[form], d)
            if not _gaps(m):
                return t["name"], m
    return None, None


def _fill(entry, m, d):
    """P98 (D572): (entry with each part `m` lacks copied in from the donor of its form, those parts, the donor's name). A part that
    is only partly there keeps the keys that are sound and takes the rest. ValueError, the plain reason, when no type of the form
    is complete to copy from."""
    gaps = _gaps(m)
    parts = [k for k in BORROW if k in {g.split(".")[0] for g in gaps}]
    if not parts:
        return entry, [], None
    src, donor = _donor(d, m.get("form"))
    if donor is None:
        raise ValueError(f"it lacks {', '.join(gaps)}, and no type of the {m.get('form')} form in {os.path.basename(TYPES_PATH)} has them all, "
                         "so there is nothing to fill them in from")
    out = dict(entry)
    for k in parts:
        if k in ("workflow", "cost"):
            kept = {a: b for a, b in m[k].items() if f"{k}.{a}" not in gaps} if isinstance(m.get(k), dict) else {}
            out[k] = {**_copy(donor[k]), **_copy(kept)}
        else:
            out[k] = _copy(donor[k])
    return out, parts, src


def _plain(name, label, form, practice, rules=None, path=None):
    """P98: the entry of a new type of a form without a section template (its form gives the rest): what `_create` saves. P226 (D729):
    for a form that offers conditions (conditions_offered), the rubric and the checks the model wrote for this type (rules)."""
    offered = (forms(path).get(form) or {}).get("conditions_offered")
    own = {"rubric": [{"id": f"Q-{i}", "text": str(t).strip()} for i, t in enumerate(rules.get("rubric") or [], 1)],
           "conditions": {"file": offered, "ids": [str(x) for x in rules.get("checks") or []]}} if offered and rules else {}
    return {"name": name, "kind": "type", "label": str(label).strip(), "tag": str(label).strip(), "color": "--other",
            "form": form, "deliverable": True, "triggers": [], "groups": [], "depends_on": [], "made_by": "adaptation",
            **({"recommended_practice": True} if practice else {}), **own}


def offered_checks(form, path=None):
    """P226 (D729): [(id, text)] of the checks a new type of this form may pick from (its form's conditions_offered), [] when none."""
    f = (forms(path).get(form) or {}).get("conditions_offered")
    if not f:
        return []
    with open(os.path.join(CONDITIONS_DIR, f), encoding="utf-8") as fh:
        return [(c["id"], c["text"]) for c in json.load(fh)["conditions"]]


def rules_problems(form, rules, path=None):
    """P226 (D729): what the rubric and checks of a new type of a form that offers conditions lack ([] when the form offers none)."""
    ids = [i for i, _ in offered_checks(form, path)]
    if not ids:
        return []
    r = rules if isinstance(rules, dict) else {}
    rub, chk = r.get("rubric"), r.get("checks")
    out = [] if isinstance(rub, list) and 1 <= len(rub) <= 9 and all(isinstance(x, str) and x.strip() for x in rub) else \
        ["it needs its rubric: 1 to 9 qualities, each a sentence, that a reviewer judges this type on, for what it is"]
    if not (isinstance(chk, list) and all(x in ids for x in chk)):
        out.append(f"it needs its checks: the ids of the checks it must pass, from {', '.join(ids)} ([] when none applies)")
    return out


def _complete(entry, path=None):
    """P98 (D572): (a new type's entry with every part it and its form lack copied in from a complete type of its form, those
    parts, the type they came from), proved by a throwaway `load` of the finished entry before anything is written. ValueError,
    with the plain reason, when it cannot be made complete."""
    d = _read_types(path)
    name = entry["name"]
    entry, parts, src = _fill(entry, _combine(entry, d["forms"][entry["form"]], d), d)
    try:
        _check(name, _merged(name, path, entry))
    except ValueError as e:
        why, head = str(e), f"{name}: "
        raise ValueError(why[len(head):] if why.startswith(head) else why) from None
    return entry, parts, src


def _mending(raw, d):
    """P98 (D572): the saved local types `raw` against types.json `d`: ([the types to use], [why some are refused], {index: (the
    entry filled in, its parts, the donor)}). Nothing is written and no file is read. A type whose form types.json does not have,
    or that has no complete type of its form to copy from, is refused; a complete one is used as it is."""
    fs = d.get("forms") or {}
    use, refused, mended = [], [], {}
    for i, t in enumerate(raw):
        if not isinstance(t, dict):
            refused.append(f"local type {i + 1} refused: it is not an object (in {os.path.basename(LOCAL_TYPES_PATH)})")
            continue
        form = fs.get(t.get("form")) if isinstance(t.get("form"), str) and not t["form"].startswith("_") else None
        if not isinstance(form, dict):
            refused.append(f"local type {t.get('name')} refused: its form {t.get('form')!r} is not one of the forms of "
                           f"{os.path.basename(TYPES_PATH)} ({', '.join(k for k, v in fs.items() if isinstance(v, dict) and not k.startswith('_'))}), "
                           "so nothing can be filled in for it")
            continue
        try:
            fixed, parts, src = _fill(t, _combine(t, form, d), d)
        except ValueError as e:
            refused.append(f"local type {t.get('name')} refused: {e}")
            continue
        if parts:
            mended[i] = (fixed, parts, src)
        use.append(fixed)
    return use, refused, mended


def _mend(d):
    """P98 (D572): (the local types to use, why some were refused). A local type that lacks parts is filled in from website's (a
    complete type of its form) and the store is rewritten once, under its lock, as `create` writes it (a temp file, a replace), so
    the next read, here or in another process, finds nothing to do; each is a note for the run that meets it (`take_repairs`). The
    store is not touched when every type is whole, and types.json never. A store that cannot be locked or written is used as it
    is, the mended types unsaved."""
    use, refused, mended = _mending(_read_local(), d)
    if mended:
        try:
            with _Lock(REPAIR_LOCK_WAIT_S):
                raw = _read_local()      # what another run left meanwhile
                use, refused, mended = _mending(raw, d)
                if mended:
                    _write_local([mended[i][0] if i in mended else t for i, t in enumerate(raw)])
        except (OSError, ValueError) as e:
            print(f"j2_types: the mended local types could not be saved ({type(e).__name__}: {e})", file=sys.stderr)
        with _NOTES:
            for fixed, parts, src in mended.values():
                if fixed.get("name") not in _SAID:
                    _SAID.add(fixed.get("name"))
                    REPAIRED.append({"text": f"The type {fixed.get('name')} was missing parts; they were filled in from {src}.",
                                     "event": f"{fixed.get('name')}: {', '.join(parts)} filled in from {src}"})
    return use, refused


def take_repairs():
    """P98 (D572): the notes of what `_mend` filled in that no run has said yet, [{"text", "event"}], each handed out once: the run
    that meets one says it in the chat and records the event."""
    with _NOTES:
        out, REPAIRED[:] = list(REPAIRED), []
    return out


def _recorded_workflow(form, path=None):
    """P98 (D572): the workflow of a type a run recorded whose form gives none (a page): that of the first complete type of its
    form (website's), else one that lists no workflow of the run, so its artifact views open instead of failing on a missing key."""
    _, donor = _donor(_read_types(path), form)
    return _copy(donor["workflow"]) if donor else {"template": form, "refs": "(?!)"}


def refused(path=None):
    """Why each refused local type was left out ([] when none)."""
    return list(_read_types(path)["refused"])


def entries(path=None):
    """Every entry of types.json, output types and records, in file order."""
    return list(_read_types(path)["types"])


def names(path=None):
    """Every output type's name, in file order."""
    return [t["name"] for t in _read_types(path)["types"] if t.get("kind") == "type"]


def _merged(name, path=None, entry=None):
    """A type's entry with its form's defaults filled in ({name}, {label}, {noun} and {sections} from the type). P98: `entry` is a
    candidate that is not saved yet (what `_complete` proves)."""
    d = _read_types(path)
    entry = entry or next((t for t in d["types"] if t.get("name") == name and t.get("kind") == "type"), None)
    if entry is None:
        raise ValueError(f"{name}: no such output type in {os.path.basename(path or TYPES_PATH)}")
    form = (d.get("forms") or {}).get(entry.get("form"))
    if not isinstance(form, dict) or str(entry.get("form")).startswith("_"):      # the forms in types.json, its data only
        raise ValueError(f"{name}: unknown form {entry.get('form')!r}")
    noun = entry.get("noun") or entry.get("label") or name
    label = str(entry.get("label") or name)
    rule = practice_rule(entry, form)
    runner = " ".join(map(str, entry.get("test_runner") or form.get("test_runner") or []))
    def fill(v):      # P245 (D751): strings inside lists and dicts too (a rubric is a list of [id, text] pairs)
        if isinstance(v, list):
            return [fill(x) for x in v]
        if isinstance(v, dict):
            return {k: fill(x) for k, x in v.items()}
        return (v.replace("{name}", name).replace("{label}", label).replace("{lower}", label.lower())
                .replace("{noun}", noun).replace("{sections}", ", ".join(sections(name)))
                .replace("{practice}", rule).replace("{runner}", runner) if isinstance(v, str) else v)
    bt = {k: v for k, v in (d.get("builder_tools") or {}).items() if k in ("tools", "allow")}      # every builder's default
    out = {**bt, **{k: fill(v) for k, v in form.items() if k not in ("workflow", "cost")}, **entry, "noun": noun}
    out["workflow"] = {**{k: fill(v) for k, v in (form.get("workflow") or {}).items()}, **(entry.get("workflow") or {})}
    out["cost"] = {**(form.get("cost") or {}), **(entry.get("cost") or {})}
    out["_fill"] = fill
    return out


def forms(path=None):
    """The forms in types.json ({name: form data}), its data only."""
    return {k: v for k, v in (_read_types(path).get("forms") or {}).items() if not k.startswith("_") and isinstance(v, dict)}


def runs(form, path=None):
    """P147 (D616): True when the form has a test runner (types.json `test_runner`): a run of it can run a program, so it can read
    the Requester's own accounts."""
    return isinstance(form, str) and bool((forms(path).get(form) or {}).get("test_runner"))


def templated_form(form, path=None):
    """P56 (D472): True for a form built from a section template (the document form). Such a form is never offered to
    the planner, the start page or a new type: a written document is a file a workflow writes inside the product."""
    return bool((forms(path).get(form) or {}).get("template"))


def template_artifact(name, path=None):
    """P144 (D624): the template-library artifact an output type's builders fill, and why, from types.json only (no type is
    named in code): the type's own template file; else the template its form names (the form's "template", "{name}" being the
    type's name, then P145 its "section_template", the template its types without one of their own fill), when that file is
    the template of an artifact the library knows; else none. (artifact or None, reason)."""
    name = str(name or "")
    if os.path.isfile(template_path(name, path)):
        return name, f"{name} has its own template"
    e = next((t for t in _read_types(path)["types"] if t.get("name") == name), None)
    if e is None:
        return None, f"{name or 'the output'} is not a type of the registry"
    form = e.get("form")
    f = forms(path).get(form) or {}
    named = [str(f[k]) for k in ("template", "section_template") if f.get(k)]      # P145 (D624): "section_template"
    if not named:
        return None, f"{name} has no template file and its form {form!r} names no template"
    arts = templated(path)
    for rel in named:
        want = os.path.normpath(_template_file_of(rel.replace("{name}", name)))
        for art in arts:
            if os.path.normpath(template_path(art, path)) == want:
                return art, f"{name} has no template file; its form {form!r} names the template of {art}"
    return None, f"{name} has no template file and its form {form!r} names {', '.join(named)}, which is no template file"


def builder_tools(path=None):
    """types.json "builder_tools": every builder's tools, rules, guidance text and default output folder."""
    d = dict(_read_types(path).get("builder_tools") or {})
    for k in ("builder", "atom_rules", "real_run"):      # prompt files: their text
        if d.get(k):
            d[k] = _text(d[k])
    return d


def practice_rule(entry, form):
    """What a type's prompts add at "{practice}" (the builder's Assumption rule, the no-invented-facts condition and
    rubric item): its form's practice_rule when the type's data says "recommended_practice": true (a policy, guide,
    plan or SOP), else "" (a strict type: its prompts unchanged)."""
    return form.get("practice_rule") or "" if entry.get("recommended_practice") is True else ""


def named(text, path=None, alone=False):
    """The document types a text names by their own words (each type's triggers, or a group's pattern for all its
    members), in types.json order, and then the page types it names: by their own triggers, else (none of those) the
    page types that take the site words (also_when: site-words). The pages only when a document is named too, unless
    alone. Offline only: the planner's answer in mock runs."""
    d, text = _read_types(path), str(text or "")
    hit = lambda t: (any(re.search(x, text, re.I) for x in t.get("triggers") or [])
                     or any(re.search((d.get("groups") or {}).get(g, {}).get("pattern", "$^"), text, re.I) for g in t.get("groups") or []))
    ts = [t for t in d["types"] if t.get("kind") == "type"]
    docs = [t["name"] for t in ts if t.get("form") == "document" and hit(t)]
    pages = [t["name"] for t in ts if t.get("form") == "page" and hit(t)] or \
            [t["name"] for t in ts if t.get("also_when") == "site-words" and re.search(d.get("site_words") or "$^", text, re.I)]
    return docs + pages if docs or alone else []


def page_type(path=None):
    """The first page type in types.json (the mock planner's answer for a brief that names no type)."""
    return next(x["name"] for x in _read_types(path)["types"] if x.get("kind") == "type" and x.get("form") == "page")


def default(path=None):
    """The type chosen before the first message: J2_OUTPUT, else None (not chosen yet: the planner chooses)."""
    t = str(os.getenv("J2_OUTPUT") or "").strip().lower()
    return t if t in names(path) else None


def form(name, path=None):
    """A form's own entry in types.json ("page", "document")."""
    return _read_types(path)["forms"][name]


def form_check_types(name, path=None):
    """Every check type a form's outputs run: the form's own, then each of its types' own, in file order, once each."""
    d = _read_types(path)
    lists = [form(name, path).get("check_types") or []] + [t.get("check_types") or [] for t in d["types"]
                                                         if t.get("kind") == "type" and t.get("form") == name]
    return tuple(dict.fromkeys(x for xs in lists for x in xs))


def expect_kinds(path=None):
    """{expected-output kind: the check type that verifies it} (types.json "expect_kinds")."""
    return dict(_read_types(path)["expect_kinds"])


def info(name, path=None):
    """What the views and messages need of a type: its form, label, file, preview and ready message."""
    e = _merged(name, path)
    return {"name": name, "form": e["form"], "label": e.get("label"), "noun": e["noun"], "file": e.get("file"),
            "preview": e.get("preview"), "ready": e.get("ready"), "output": e.get("output"),
            "folder": e["_fill"](e["folder"]) if e.get("folder") else None}


def _recorded_deps(row):
    """P137 (D591): the types a recorded type depended on, as the run's own artifacts.json row says (names only): the registry no longer holds the
    document types, so their lists are not there to read."""
    return [x for x in (row.get("depends_on") if isinstance(row, dict) and isinstance(row.get("depends_on"), list) else []) if isinstance(x, str) and NAME_RE.match(x)]


def recorded(d, path=None):
    """The document types a run folder names that types.json and the local store no longer have (a local type deleted
    after the run): {name: entry}, with the label and file the run recorded, so the run still opens. The label is
    artifacts.json's row name (written when the run ends), else the planner's new type (deliverables.json), else
    the name in words; the file is documents.json's, else artifacts.json's, else <name>.md. Nothing new is recorded:
    runs already record both, so old runs open the same way."""
    if not d or not os.path.isdir(d):
        return {}

    def rd(n):
        try:
            with open(os.path.join(d, n), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None
    docs, known, out = rd("documents.json"), set(names(path)), {}
    arts = {r.get("type"): r for r in (rd("artifacts.json") or {}).get("rows") or [] if isinstance(r, dict) and r.get("kind") == "type"}
    docs = docs if isinstance(docs, dict) else {}
    if not (set(docs) | set(arts)) - known:
        return {}
    new = {x.get("type"): x.get("new") or {} for x in ((rd("deliverables.json") or {}).get("plan") or {}).get("deliverables") or []
           if isinstance(x, dict) and isinstance(x.get("new"), dict)}
    for k, v in docs.items():
        if k in known or not NAME_RE.match(str(k)) or not isinstance(v, dict):
            continue
        a, n = arts.get(k) or {}, new.get(k) or {}
        label = str(a.get("name") or n.get("label") or k.replace("_", " ").capitalize())
        file = next((f for f in (v.get("file"), a.get("file"), n.get("file")) if isinstance(f, str) and re.fullmatch(r"[\w.-]+\.md", f)), f"{k}.md")
        out[k] = {"name": k, "kind": "type", "label": label, "tag": label, "color": "--other", "form": "document", "file": file,
                  "deliverable": True, "triggers": [], "groups": [], "depends_on": _recorded_deps(a), "recorded": True}
    fs = forms(path)
    for k, a in arts.items():      # a type of any other form the run built (artifacts.json): its form's own file
        if k in known or k in out or not NAME_RE.match(str(k)) or a.get("form") not in fs:
            continue
        label = str(a.get("name") or k.replace("_", " ").capitalize())
        out[k] = {"name": k, "kind": "type", "label": label, "tag": label, "color": "--other", "form": a["form"],
                  "file": str(fs[a["form"]].get("file") or "").replace("{name}", k), "deliverable": True, "triggers": [],
                  "groups": [], "depends_on": _recorded_deps(a), "recorded": True,
                  **({} if fs[a["form"]].get("workflow") else {"workflow": _recorded_workflow(a["form"], path)})}      # P98 (D572)
    return out


def load(name, path=None):
    return _check(name, _merged(name, path))      # P98 (D572): the checks are `_check`, so a candidate that is not saved yet can be proved


# P248 (D754): every output's rubric ends with one quality item. The checklist and the code's checks see the form (a file is there, a string
# appears, a test the builder wrote passes); this item is judged on the result in use, against the Requester's own words, as a person would.
QUALITY_ID = "U-1"      # U: judged in use (Q- is taken: a type made from the model's rules numbers its own Q-1.., and the board its questions)
QUALITY_ITEM = ("Judged in use, not by its form: it does what the Requester's own words ask, as a careful expert would deliver it. Audit "
                "looks at it working (opens the page, runs the program, or reads what it produced and compares a sample with its source "
                "and with the brief's own test) and names its worst flaw; a flaw that breaks what the Requester asked for fails this item.")


def _check(name, entry):
    fill = entry.pop("_fill")
    doc = entry["form"] == "document"
    kind = entry.get("output")
    if kind is not None and kind not in OUTPUTS:
        raise ValueError(f"{name}: unknown output {kind!r} (one of {', '.join(OUTPUTS)})")
    tests = kind == "folder" and bool(entry.get("tests"))      # P56 (D472): only a form whose builds run a test needs a runner
    bad = [k for k in NEEDED + (DOC_NEEDED if doc else ()) + OUTPUTS.get(kind, ()) + (("test_runner",) if tests else ())
           if entry.get(k) in (None, "", [])]
    bad += [k for k in NEEDED + (() if doc else ("file",)) if k not in bad and entry.get(k) in EMPTY]      # P98 (D572): an empty object is a
    bad += [g for g in _gaps(entry) if "." in g]      # missing part too, and so is a key inside cost or workflow that is read later without a default
    if bad:
        raise ValueError(f"{name}: missing {', '.join(bad)}")
    folder = kind == "folder"
    if folder and not (isinstance(entry["tools"], list) and isinstance(entry["allow"], list)
                       and all(isinstance(x, str) and x for x in entry["tools"] + entry["allow"])):
        raise ValueError(f"{name}: tools and allow must be lists of names")
    if tests and not any("{target}" in str(x) for x in entry["test_runner"]):
        raise ValueError(f"{name}: test_runner must name {{target}}, the test file")
    if not (isinstance(entry["min_done_when"], int) and entry["min_done_when"] >= 1):
        raise ValueError(f"{name}: min_done_when must be a whole number, at least 1")
    if entry.get("export") not in EXPORTS:
        raise ValueError(f"{name}: unknown export {entry['export']!r}")
    # a page's builder is a role file in agents/j2 (workflow.builder); a document's or a folder's is its own text
    own = doc or folder
    cf = entry["conditions"]["file"] if isinstance(entry["conditions"], dict) else entry["conditions"]      # P226 (D729): {"file", "ids"}
    files = {"conditions": os.path.join(CONDITIONS_DIR, str(cf)),
             "builder": os.path.join(HERE if own else AGENTS_DIR, entry.get("builder") or ""),
             **{k: os.path.join(HERE, entry[k]) for k in TEXTS if entry.get(k)}}
    missing = [k for k, p in files.items() if not os.path.isfile(p)]
    if missing:
        raise ValueError(f"{name}: file not found for {', '.join(missing)}")
    if any(not (isinstance(r, dict) and r.get("id") and r.get("text")) for r in entry["rubric"]):
        raise ValueError(f"{name}: every rubric item needs an id and a text")
    out = {"label": entry.get("output_label") or entry["label"], "noun": entry["noun"],
           "sections": sections(name) if doc else (), "conditions": entry["conditions"],
           "rubric": tuple((r["id"], r["text"].replace("{practice}", fill("{practice}"))) for r in entry["rubric"])
           + ((QUALITY_ID, QUALITY_ITEM),) * (QUALITY_ID not in {r["id"] for r in entry["rubric"]}),      # P248 (D754)
           "measures": {r["measure"]: r["id"] for r in entry["rubric"] if r.get("measure")},      # P226 (D729)
           "gate": entry.get("gate"),      # P227 (D730)
           "plan_rules": entry.get("plan_rules"),      # P228 (D731)
           "rates": entry["cost"]["card"], "recommended_practice": entry.get("recommended_practice") is True,
           "practice": fill("{practice}"),
           "check_types": tuple(entry["check_types"]),
           "builder": fill(_text(entry["builder"])) if own else entry["builder"],
           "export": entry.get("export"), "done": entry["done"], "output": kind,
           "min_done_when": entry["min_done_when"]}
    out.update({key: fill(_text(entry[k])) for k, key in TEXTS.items() if entry.get(k)})
    # the kinds of done-when item Identity tags at J2.a (cost.item_parts): part -> what it is about; the default kind
    # for an untagged item; mock_words only for the mock Identity's tags
    parts = entry["cost"].get("item_parts") or ()
    out["item_kinds"] = tuple((x["part"], x.get("about") or "") for x in parts)
    out["default_kind"] = next((x["part"] for x in parts if x.get("default")), parts[-1]["part"] if parts else None)
    out["mock_item_parts"] = tuple((x["part"], x.get("mock_words") or "") for x in parts)
    out["entry_file"] = entry["file"]      # the output's main file (a page form's site/index.html; a folder's <name>/*)
    if doc:      # a page's file is the page form's own (site/index.html); a document names its own
        out["file"] = entry["file"]
    else:      # the parts a page or a folder needs first, in order: its minimum cost (J2Run._stage_cost)
        out["essentials"] = tuple(p for p, n in entry["cost"]["parts"].items() for _ in range(n))
    if entry.get("tools"):      # every builder's tools and rules (types.json builder_tools, or the form's own)
        out.update(tools=tuple(entry["tools"]), allow=tuple(entry["allow"] or ()))
    # the checks that only advise: a failure is a warning on the result, never a gate (the form's data)
    out["advisory_checks"] = tuple(entry.get("advisory_checks") or ())
    if folder:      # the builder's folder in the run folder, and the runner its test is run with (data only)
        out.update(folder=fill(entry["folder"]), test_runner=tuple(entry.get("test_runner") or ()))      # P56: none for notes
    if entry.get("mock"):      # migration only: names of the mock functions in j2.py, which j2 resolves (j2.output_def)
        out["mock"] = dict(entry["mock"])
    out.update(HOST.get(name, {}).get("extras") or {})      # P18: the keys J2 cannot read from data (single, workspace, mocks)
    return out


def template_for(name, label, secs):
    """A new document type's template library entry (templates/<name>/generic.json), complete enough to build each
    section's model and checks from: one generic template per section, its text required and its assumptions optional,
    the rule that the text is written, and the lines the data is rendered as. It is the type's source from then on: a
    person may edit its fields, rules and render lines."""
    return {"schema": "template-library/1", "artifact": name, "kind": "generic", "version": 1,
            "from": "made by J2 for a new document type (j2_types.create); hand-edit it like any generic.json",
            "templates": [{"name": f"{label} · {x}", "artifact": name, "section": x, "version": 1, "kind": "generic",
                           "description": f"The generic {label} {x} section", "conditions": ["C1"],
                           "fields": [{"name": "text", "type": "string", "required": True, "nullable": False,
                                       "description": f"the {x} section, in the charter's own facts"},
                                      {"name": "assumptions", "type": "list[string]", "required": False, "nullable": False,
                                       "description": "facts you had to assume, each one line"}],
                           "objects": [], "rules": [{"rule": "not_empty", "path": "text", "name": "the section is written",
                                                     "from": "C1"}],
                           "render": [{"text": "{text}"},
                                      {"each": "assumptions", "line": "Assumption: {_}", "after_body": True}]} for x in secs]}


def create_problems(name, label, secs, file, path=None, practice=False, form=None, rules=None):
    """What a proposed new type lacks ([] when it can be made): a name, its form from types.json (the planner names
    it; code never picks one), for a form with a section template a section and a .md file name, and
    recommended_practice true or false when given."""
    out, fs = [], forms(path)
    if not form:
        return [f"it needs its form: one of FORMS ({', '.join(fs)})"]
    if form not in fs:
        return [f"form {form!r} is not one of {', '.join(fs)}"]
    if fs[form].get("template"):      # P56 (D472)
        return [f"form {form!r} is not offered: a written document is a file a workflow writes inside the product"]
    if not NAME_RE.match(str(name or "")):
        out.append(f"name {name!r} must be lower case letters, digits and _ (2 to 41 characters)")
    elif name in names(path) or name in {t.get("name") for t in _read_local()}:
        out.append(f"type {name} already exists")
    if not str(label or "").strip():
        out.append("it needs a label")
    if not fs[form].get("template"):      # a form without sections: its file and folder come from the form
        out += ([f"recommended_practice {practice!r} must be true or false"]
                if practice is not None and not isinstance(practice, bool) else [])
        out += rules_problems(form, rules, path)      # P226 (D729): the model writes the type's rubric and checks
        if not out:      # P98 (D572): the parts the form leaves out are copied in and the finished type loaded, or it is not made
            try:
                _complete(_plain(name, label, form, practice, rules, path), path)
            except ValueError as e:
                out.append(str(e))
        return out
    if not isinstance(secs, list) or not [x for x in secs if str(x or "").strip()]:
        out.append("it needs at least one section")
    elif len(set(map(str, secs))) != len(secs) or any(not str(x).strip() or x == DOCUMENT for x in secs):
        out.append("its sections must be unique, named, and not 'Document'")
    if not re.fullmatch(r"[a-z0-9_-]+\.md", str(file or "")):
        out.append(f"file {file!r} must be a .md file name")
    if practice is not None and not isinstance(practice, bool):
        out.append(f"recommended_practice {practice!r} must be true or false")
    return out


def _write_local(types):
    os.makedirs(os.path.dirname(LOCAL_TYPES_PATH), exist_ok=True)
    tmp = LOCAL_TYPES_PATH + ".tmp"      # P17: a temp file and a replace, so a reader never sees half a file
    with open(tmp, "w", encoding="utf-8") as f:
        f.write('{\n  "types": [\n' + ",\n".join("    " + json.dumps(t, ensure_ascii=False) for t in types) + "\n  ]\n}\n")
    oslayer.replace(tmp, LOCAL_TYPES_PATH)


def _write_template(p, tpl):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(tpl, f, indent=1, ensure_ascii=False)
        f.write("\n")


def create(name, label, secs, file=None, path=None, practice=None, form=None, rules=None):
    """P17: `_create` inside an exclusive lock on <store>/.lock (oslayer.try_lock, as P10): the whole read-modify-write is one
    step across runs and processes. Waits TYPES_LOCK_WAIT_S; a busy lock is a ValueError, which J2 already turns into the
    event new_type_refused."""
    store = os.path.dirname(LOCAL_TYPES_PATH)
    os.makedirs(store, exist_ok=True)
    fd = os.open(os.path.join(store, ".lock"), os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
    try:
        deadline = time.monotonic() + TYPES_LOCK_WAIT_S
        while not oslayer.try_lock(fd):
            if time.monotonic() >= deadline:
                raise ValueError(f"new type {name}: the local type store is locked by another run "
                                 f"(waited {TYPES_LOCK_WAIT_S:g} s)") from None
            time.sleep(0.05)
        try:
            return _create(name, label, secs, file, path, practice, form, rules)
        finally:
            oslayer.unlock(fd)
    finally:
        os.close(fd)


def _create(name, label, secs, file=None, path=None, practice=None, form=None, rules=None):
    """Save a new document type, locally: its entry in types.local.json (the document form fills the rest) and its
    template in the local library (library/types/<name>/generic.json), so the next run reuses it; --promote moves it
    into types.json. practice: the type's recommended_practice (kept only when true). ValueError with the reasons
    when it can't be made."""
    bad = create_problems(name, label, secs, file or f"{name}.md", path, practice, form, rules)
    if bad:
        raise ValueError(f"new type {name}: " + "; ".join(bad))
    if not forms(path)[form].get("template"):      # no section template: the form gives the rest
        entry = _complete(_plain(name, label, form, practice, rules, path), path)[0]      # P98 (D572): the parts the form leaves out, copied in and proved
        _write_local(_read_local() + [entry])
        template.cache_clear()
        return entry
    file = file or f"{name}.md"
    entry = {"name": name, "kind": "type", "label": str(label).strip(), "tag": str(label).strip(), "color": "--other",
             "form": form, "template": f"{LOCAL_LIBRARY_REL}/{name}/generic.json", "file": file, "deliverable": True,
             "triggers": [], "groups": [], "depends_on": [], "made_by": "adaptation",
             **({"recommended_practice": True} if practice else {})}
    local, d = _read_local(), os.path.join(LOCAL_LIBRARY_DIR, name)
    _write_template(os.path.join(d, "generic.json"), template_for(name, entry["label"], [str(x).strip() for x in secs]))
    _write_local(local + [entry])
    template.cache_clear()
    from . import j2_template_lib      # here, not at the top: the template library reads this module
    bad = j2_template_lib.generic_problems([name])
    if bad:      # a template that doesn't check is never left behind: the type is taken back
        _write_local(local)
        shutil.rmtree(d, ignore_errors=True)
        template.cache_clear()
        raise ValueError(f"new type {name}: its template is not valid: " + "; ".join(bad))
    return entry


def promote(name, path=None):
    """Move a local type into types.json (before the first record, one line, as create() wrote it) and its template
    into templates/<name>/generic.json, and out of the local store: the change a pull request carries."""
    local = _read_local()
    entry = next((t for t in local if t.get("name") == name), None)
    if entry is None:
        raise ValueError(f"{name}: no local type of that name in {os.path.basename(LOCAL_TYPES_PATH)}")
    p = path or TYPES_PATH
    from . import j2_template_lib      # here, not at the top: the template library reads this module
    bad = j2_template_lib.generic_problems([name])      # checked while still local: a bad one is never promoted
    if bad:
        raise ValueError(f"{name}: its template is not valid: " + "; ".join(bad))
    text = open(p, encoding="utf-8").read()
    if name in {t.get("name") for t in json.loads(text)["types"]}:
        raise ValueError(f"{name}: {os.path.basename(p)} already has a type of that name")
    src = os.path.join(LOCAL_LIBRARY_DIR, name, "generic.json")
    with open(src, encoding="utf-8") as f:
        tpl = json.load(f)
    entry = {**entry, "template": f"templates/{name}/generic.json"}
    first_record = text.index('    {\n      "name": "screenshots"')
    text = text[:first_record] + "    " + json.dumps(entry, ensure_ascii=False) + ",\n" + text[first_record:]
    json.loads(text)
    _write_template(os.path.join(TEMPLATES_DIR, name, "generic.json"), tpl)
    with open(p, "w", encoding="utf-8") as f:
        f.write(text)
    _write_local([t for t in local if t.get("name") != name])
    shutil.rmtree(os.path.dirname(src), ignore_errors=True)
    template.cache_clear()
    return entry


if __name__ == "__main__":      # python3 j2_types.py --promote <name>
    if len(sys.argv) != 3 or sys.argv[1] != "--promote":
        sys.exit("usage: python3 j2_types.py --promote <name>")
    try:
        e = promote(sys.argv[2])
    except ValueError as err:
        sys.exit(str(err))
    print(f"promoted {e['name']}: artifacts/types.json and templates/{e['name']}/generic.json (commit them for a PR)")
