"""What a run builds, with no type registry (D840, P310): every brief is built on ONE generic path.

Until D840 this module read artifacts/types.json (four forms: page, document, agent, notes; two named types: website and documents) and a
local store of the types runs made (types.local.json). Neither file exists any more and nothing is read from one:

  * the path: a builder with tools writes a folder of files and runs the test it writes; code runs every check type it has a runner for
    on that folder (a web page is an HTML file in the folder, a written plan a .md file, a program its code and its test). Its prompts are
    the prompt files named in GENERIC below, its necessary conditions conditions/generic.json, its rubric GENERIC_RUBRIC;
  * what is built: Adaptation declares it in the run, a name and a label (`declare`), kept in this process and in the run's own
    deliverables.json, never in a store; an old run folder names its own (`recorded`);
  * presets: a section template in templates/<name>/generic.json is a preset the template library offers; no rule of the run reads it;
  * records: the files a run keeps (goal.json, chat.jsonl, ...) and how the Artifacts tab labels them, RECORDS below.

The functions keep the names the engine calls; a "form" argument is accepted and ignored: there is one path.
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
AGENTS_DIR = os.getenv("J2_AGENTS_DIR") or os.path.join(HERE, "agents", "j2")     # P2
CONDITIONS_DIR = os.path.join(HERE, "conditions")
TEMPLATES_DIR = os.path.join(HERE, "templates")
DOCUMENT = "Document"      # generic.json's document-level template, not a section
NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,40}$")
_STORE = os.getenv("J2_TYPES_DIR")      # P17: the host's per-user folder; only templates a run made live there now
LOCAL_LIBRARY_DIR = os.path.join(_STORE, "templates") if _STORE else os.path.join(HERE, "library", "types")
LOCAL_LIBRARY_REL = "library/types"
FORM = "folder"      # the one path's name, where a record still asks for a form
LEGACY_SITE = re.compile(r"(index|v\d+)\.html")      # D841: what a page run saved before D840 kept in its site/ folder (pre_d840); no new run writes one

# The one path. Its prompt files are Sutra's own (templates/generic/*, D841: the agent form's files, made neutral); {lower}, {label},
# {name}, {runner} and {practice} are filled per run.
GENERIC = {
    "about": "a folder of files a builder writes with its tools and code checks, whatever the deliverable is made of",
    "output": "folder", "min_done_when": 1, "folder": "{name}", "file": "{name}/*",
    "builder": "templates/generic/builder.md", "atom_rules": "templates/generic/atom_rules.md",
    "intake": "templates/generic/intake.md", "charter_format": "templates/generic/charter.txt",
    "conditions": "generic.json", "preview": "folder", "export": None,
    "test_runner": ["python3", "{target}"], "tests": True,
    # every check type code has a runner for on a folder (j2.CHECK_READS: what each reads; j2.file_check, run_check, doc_check, sandbox_rerun):
    # what may be checked is what can be run. A check of one file names it ("file").
    "check_types": ["file-exists", "test-passed", "inside-folder", "facts-present", "grep-count", "heading-present", "section-not-empty",
                    "ids-unique", "named-test", "element-count", "behavior-steps", "tap-targets"],
    # a failure of these is a warning on the result, never a gate: what they read is the plan's own guess at the file's shape
    "advisory_checks": ["grep-count", "heading-present", "section-not-empty", "ids-unique", "element-count", "behavior-steps",
                        "tap-targets"],
    "browser_checks": ["tap-targets", "behavior-steps"],
    "done": "Done: the {label} is workable. Every done-when item, rubric item and necessary condition passes, and every test it has "
            "passed when code reran it.",
    "ready": "Your {lower} is ready.",
    "workflow": {"template": "folder-files", "refs": "^{name}/"},
    "practice_rule": "; a line labelled \"Recommended practice:\" may give general good practice the brief does not state and is not an "
                     "invented fact, but every number, name, price, date, law and claim about the business in it must still come from "
                     "the charter or the Requester's answers",
}
# Judged by Audit on every result; an item that does not apply to what was built (a test for a folder of documents) is met by saying so.
GENERIC_RUBRIC = (      # D841: the charter's own fields (statement, standards, rules), not the agent form's job, may-touch and never-do
    ("A-1", "The {lower} is what the charter's statement names, for its audience, and nothing else"),
    ("A-2", "It keeps every rule the charter states"),
    ("A-3", "It meets every standard the charter states, and every must-never-do item is kept in the {lower}'s own code or text"),
    ("A-4", "Where it holds code, its test exercises the main job, and it passed when the builder ran it"),
    ("D-2", "Specific and checkable: names, numbers and rules are stated, not implied"),
    ("D-3", "No invented facts: every fact comes from the brief or the Requester's answers, or is labelled \"Assumption:\"{practice}"),
)
# P248 (D754): every output's rubric ends with one quality item, judged on the result in use.
QUALITY_ID = "U-1"
QUALITY_ITEM = ("Judged in use, not by its form: it does what the Requester's own words ask, as a careful expert would deliver it. Audit "
                "looks at it working (opens it in a browser, runs the program, or reads what it produced and compares a sample with its source "
                "and with the brief's own test) and names its worst flaw; a flaw that breaks what the Requester asked for fails this item.")
# {expected-output kind: the check type that verifies it}
EXPECT_KINDS = {"section": "element-count", "element": "element-count", "facts": "facts-present", "file": "file-exists",
                "test": "named-test", "tap": "tap-targets", "heading": "heading-present", "ids": "ids-unique", "behavior": "behavior-steps"}
# Claude's built-in tools, given to every builder in its own folder; builder, atom_rules and real_run are prompt files (their text is read).
BUILDER_TOOLS = {"tools": ["Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch"],
                 "allow": ["Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)"],
                 "builder": "templates/builder.md", "atom_rules": "templates/atom_rules.md", "real_run": "artifacts/real_run.md",
                 "folder": "out"}
# The evidence a run keeps, as the Artifacts tab lists it (kind "record"): name, label, the form its viewer opens it as, its file.
# D841: the screenshots and the requirement chain of runs saved before D840 went (such a run lists them as plain files).
RECORDS = (("atoms", "Work atoms", "data", "atoms.json"),
           ("audits", "Audits", "data", "audits.json"), ("receipts", "Receipts", "data", "receipts.jsonl"),
           ("conditions", "Necessary conditions", "data", "conditions.json"),
           ("goal", "Charter", "data", "goal.json"), ("workflows", "Workflows", "data", "workflows.json"),
           ("summary", "Run summary", "data", "summary.json"), ("report", "Run report", "document", "report.md"),
           ("chat", "Chat log", "data", "chat.jsonl"), ("board", "Message board", "data", "board.json"),
           ("realization", "Realization plan", "data", "realization.json"), ("deliverables", "Deliverables", "data", "deliverables.json"),
           ("workflow_files", "Workflow file", "data", "artifacts/*.*"),
           ("workflow_files_in_folders", "Workflow file", "data", "artifacts/*/*.*"))

# A host output that brings its own sections (a capability's report, such as project work) is written section by section into one
# markdown file; what its spec leaves out is this. It is the host's own output, read by no validator rule; no brief can ask for it.
HOST_DOCUMENT = {"output": "file", "min_done_when": 3, "preview": "markdown", "ready": "Your document is ready.",
                 "advisory_checks": ("heading-present", "section-not-empty", "ids-unique")}

# What this process's runs declared they build ({name: entry}); a run declares its own when Adaptation names it (j2.J2Run._choose_output).
_DECLARED = {}
# P18: output types the host registers in its own process (capabilities: the project output): name -> {"entry", "extras"}.
HOST = {}


def _entry(name, label=None, practice=False, extra=None):
    label = str(label or "").strip() or str(name).replace("_", " ").capitalize()
    extra = {k: v for k, v in (extra or {}).items() if k != "quality" or v}      # D841: no points, no key
    return {"name": name, "kind": "type", "label": label, "tag": label, "color": "--other", "form": FORM, "deliverable": True,
            "depends_on": [], "file": f"{name}/*", "workflow": {k: v.replace("{name}", name) for k, v in GENERIC["workflow"].items()},
            **({"recommended_practice": True} if practice is True else {}), **(extra or {})}


def declare(name, label=None, practice=False, quality=None):
    """A deliverable this run builds: a name NAME_RE accepts and a label. Kept in this process only; the run saves it in its own
    deliverables.json. Declaring a name again replaces its label. ValueError on a bad name or a host type's name. D841 (Stage A):
    quality, the points Adaptation wrote for THIS deliverable (texts, already checked by j2_realization.quality_points), become rubric
    items Q-1..Q-n between GENERIC_RUBRIC and the quality item U-1 (`load`)."""
    name = str(name or "").strip()
    if not NAME_RE.match(name):
        raise ValueError(f"deliverable {name!r}: the name must be lower case letters, digits and _ (2 to 41 characters)")
    if name in HOST:
        raise ValueError(f"deliverable {name}: the host already has an output of that name")
    _DECLARED[name] = _entry(name, label, practice, {"quality": quality_rows(quality)})
    return dict(_DECLARED[name])


def quality_rows(texts):
    """D841 (Stage A): [{"id": "Q-1", "text"}, ...] of the quality points' texts, as deliverables.json saves them ("rubric")."""
    return [{"id": f"Q-{i}", "text": str(t).strip()} for i, t in enumerate(texts or [], 1)]


def quality_of(name):
    """D841 (Stage A): the texts of the quality points declared for this deliverable in this process ([] for none or a host output)."""
    return [r["text"] for r in (_DECLARED.get(name) or {}).get("quality") or []]


def forget(name=None):
    """Tests and a new run: drop one declared deliverable, or all of them."""
    if name is None:
        _DECLARED.clear()
    else:
        _DECLARED.pop(name, None)


def register(entry, extras=None):
    """P18: add a host output (a capability's). `entry` is a JSON-safe `kind: "type"` entry whose name NAME_RE accepts and that names its
    owner in entry["host"]; the same owner registering again replaces it; another owner is refused (ValueError)."""
    try:
        entry = json.loads(json.dumps(entry))
    except (TypeError, ValueError) as e:
        raise ValueError(f"host type: the entry is not JSON-safe ({e})") from None
    if not isinstance(entry, dict) or entry.get("kind") != "type":
        raise ValueError("host type: the entry must be an object with kind: type")
    name, owner = entry.get("name"), entry.get("host")
    if not NAME_RE.match(str(name or "")):
        raise ValueError(f"host type {name!r}: the name must match {NAME_RE.pattern}")
    if not isinstance(owner, str) or not owner:
        raise ValueError(f"host type {name}: the entry must name its owner in \"host\"")
    if name in HOST and HOST[name]["entry"].get("host") != owner:
        raise ValueError(f"host type {name}: already registered by {HOST[name]['entry'].get('host')}")
    HOST[name] = {"entry": entry, "extras": dict(extras or {})}


def generic_text(key):
    """D841: one of the one path's prompt files (GENERIC[key]: "atom_rules", "builder", "intake", "charter_format"), unfilled."""
    return _text(GENERIC[key])


def _text(rel):
    """A prompt file, its text exactly (the one newline that ends the file is not part of it)."""
    with open(os.path.join(HERE, rel), encoding="utf-8") as f:
        t = f.read()
    return t[:-1] if t.endswith("\n") else t


# ---- the run's deliverables -------------------------------------------------------------------------------------------------

def names(path=None):
    """Every deliverable declared in this process, then the host's outputs."""
    return list(_DECLARED) + [n for n in HOST if n not in _DECLARED]


def _find(name):
    """A deliverable's entry: as declared, a host's, else (a run saved or resumed in another process) the name alone, its label from its
    words. Any name NAME_RE accepts is a deliverable: there is no list it must be on."""
    if name in _DECLARED:
        return _DECLARED[name]
    if name in HOST:
        h = HOST[name]["entry"]
        doc = bool(h.get("template"))      # a host output with its own sections is written into its one file
        wf = {"template": "doc-sections", "refs": f"^{re.escape(str(h.get('file') or name))}(#|$)"} if doc else \
            {k: v.replace("{name}", name) for k, v in GENERIC["workflow"].items()}
        return {**_entry(name, h.get("label")), "workflow": wf, **h, "form": "document" if doc else FORM}
    if NAME_RE.match(str(name or "")):
        return _entry(name)
    raise ValueError(f"{name!r}: a deliverable's name is lower case letters, digits and _ (2 to 41 characters)")


def pre_d840(d):
    """D841: True for a run folder saved before D840 in a shape the one path no longer reads: a page run (its site/ folder holds index.html
    or a page version v<n>.html) or a chain of documents made before D472 (documents.json, or a design_documents record in its summary).
    Such a run opens read-only as its files and its report (j2_artifacts.listing) and is not continued (rehydrate). The saved files are
    the mark, never a name: a run that declares "website" builds its folder like any other. A run whose deliverables.json carries
    ONE_PATH (every run of the one path writes it) is never read as a page run, whatever an html file in its site/ folder is called;
    deliverables.json alone is no mark, since page runs wrote it from 0.17.0 on (fixtures/run_0_17_0)."""
    if not d or not os.path.isdir(str(d)):
        return False
    site = os.path.join(str(d), "site")
    if not one_path(d) and os.path.isdir(site) and any(LEGACY_SITE.fullmatch(f) for f in os.listdir(site)):
        return True
    if os.path.isfile(os.path.join(str(d), "documents.json")):
        return True
    try:
        with open(os.path.join(str(d), "summary.json"), encoding="utf-8") as fh:
            return isinstance((json.load(fh) or {}).get("design_documents"), dict)
    except (OSError, ValueError, AttributeError):
        return False


ONE_PATH = "one_path"      # D841: the key every run of the one path writes into deliverables.json (pre_d840 reads it first)


def one_path(d):
    """D841: True when the run folder's deliverables.json was written by the one path (it carries ONE_PATH)."""
    try:
        with open(os.path.join(str(d), "deliverables.json"), encoding="utf-8") as fh:
            return (json.load(fh) or {}).get(ONE_PATH) is True
    except (OSError, ValueError, AttributeError):
        return False


TITLE_KEYS = ("title", "site_name", "product_name")      # D841: the charter's name, then what older charters held it in


def title_of(goal, default=""):
    """D841: the one reader of a charter's title: "title" (what Identity's charter asks for), else what an older charter held
    ("site_name", "product_name"), else the first sentence of its statement, else default."""
    g = goal if isinstance(goal, dict) else {}
    name = next((g[k].strip() for k in TITLE_KEYS if isinstance(g.get(k), str) and g[k].strip()), "")
    return name or re.split(r"(?<=[.!?])\s", str(g.get("statement") or "").strip())[0] or default


def business_of(goal, default=""):
    """P312 (D871): who a charter's work is for ("business", Identity's own field), which the template library keys on: a
    title is worded anew each run ("X one-page site", "X (Pune) one-page website") and names what is delivered. A charter
    without one (an older run, or none named) falls back to title_of, the match it had before."""
    g = goal if isinstance(goal, dict) else {}
    name = g.get("business").strip() if isinstance(g.get("business"), str) else ""
    return name or title_of(g, default)


def pinnable():
    """What a team may pin before a run (D840): a host's own outputs, by name. Every other deliverable is named by its run."""
    return list(HOST)


def entry(name):
    """A deliverable's entry by its name (declared, a host's, else from the name alone): any well-formed name is a deliverable (D840)."""
    return dict(_find(name))


def entries(path=None):
    """The declared deliverables and the host's outputs (kind "type"), then the records (kind "record")."""
    return [dict(_find(n)) for n in names()] + records()


def records(path=None):
    return [{"name": n, "kind": "record", "label": label, "tag": label, "color": "--record", "form": form, "file": file,
             "deliverable": False} for n, label, form, file in RECORDS]


def refused(path=None):
    return []


def take_repairs():
    return []


def default(path=None):
    """The output chosen before the first message: J2_OUTPUT when it names a host's own output (the only thing a team can pin, D840), else
    None: Adaptation declares the deliverable after the charter."""
    t = str(os.getenv("J2_OUTPUT") or "").strip().lower()
    return t if t in HOST else None


def page_type(path=None):
    """The mock planner's deliverable for a brief that names none (offline runs only)."""
    return "product"


def named(text, path=None, alone=False):
    """Offline only, the mock planner: no word of a brief names a deliverable any more."""
    return []


def practice_rule(entry, form=None):
    """What the prompts add at "{practice}": the practice rule when the deliverable says recommended_practice true, else ""."""
    return GENERIC["practice_rule"] if (entry or {}).get("recommended_practice") is True else ""


def _fill(name, entry):
    label, noun = str(entry.get("label") or name), str(entry.get("noun") or entry.get("label") or name)
    rule = practice_rule(entry)
    runner = " ".join(map(str, entry.get("test_runner") or GENERIC["test_runner"]))

    def fill(v):
        if isinstance(v, list):
            return [fill(x) for x in v]
        if isinstance(v, dict):
            return {k: fill(x) for k, x in v.items()}
        return (v.replace("{name}", name).replace("{label}", label).replace("{lower}", label.lower()).replace("{noun}", noun)
                .replace("{sections}", "").replace("{practice}", rule).replace("{runner}", runner) if isinstance(v, str) else v)
    return fill


def _host_doc(name):
    """The host output's entry when it brings its own sections (a template), else None."""
    e = (HOST.get(name) or {}).get("entry")
    return e if e and sections(name) else None


def info(name, path=None):
    """What the views and messages need of a deliverable: its label, file, preview, ready message and folder."""
    if (h := _host_doc(name)) is not None:
        return {"name": name, "form": "document", "label": h.get("label"), "noun": h.get("noun") or h.get("label"), "file": h.get("file"),
                "preview": HOST_DOCUMENT["preview"], "ready": HOST_DOCUMENT["ready"], "output": HOST_DOCUMENT["output"], "folder": None}
    e = _find(name)
    fill = _fill(name, e)
    return {"name": name, "form": FORM, "label": e.get("label"), "noun": e.get("noun") or e.get("label"), "file": fill(GENERIC["file"]),
            "preview": GENERIC["preview"], "ready": fill(GENERIC["ready"]), "output": GENERIC["output"], "folder": fill(GENERIC["folder"])}


def load(name, path=None):
    """The output definition a run builds from (j2.output_def): the one path, filled with the deliverable's name and label, and a host
    output's own extras (single, workspace, mocks)."""
    if (h := _host_doc(name)) is not None:
        return _load_host_doc(name, h)
    e = _find(name)
    fill = _fill(name, e)
    out = {"label": e.get("output_label") or e["label"], "noun": e.get("noun") or e["label"], "sections": (),
           "conditions": GENERIC["conditions"],
           "rubric": tuple((i, fill(t)) for i, t in GENERIC_RUBRIC) + tuple((r["id"], r["text"]) for r in e.get("quality") or ())
           + ((QUALITY_ID, QUALITY_ITEM),),      # D841 (Stage A): this deliverable's own points, Q-1..Q-n, before U-1
           "measures": {}, "gate": None, "plan_rules": None,
           "recommended_practice": e.get("recommended_practice") is True,
           "practice": fill("{practice}"), "check_types": tuple(GENERIC["check_types"]),
           "builder": fill(_text(GENERIC["builder"])), "export": None, "done": fill(GENERIC["done"]), "output": GENERIC["output"],
           "min_done_when": GENERIC["min_done_when"],
           "intake": fill(_text(GENERIC["intake"])), "charter_fmt": fill(_text(GENERIC["charter_format"])),
           "atom_rules": fill(_text(GENERIC["atom_rules"])),
           "entry_file": fill(GENERIC["file"]),
           "tools": tuple(BUILDER_TOOLS["tools"]), "allow": tuple(BUILDER_TOOLS["allow"]),
           "advisory_checks": tuple(GENERIC["advisory_checks"]),
           "folder": fill(GENERIC["folder"]), "test_runner": tuple(GENERIC["test_runner"]),
           "mock": {}}      # offline: J2's own mock Identity and the one path's scripted plan (j2.py)
    out.update(HOST.get(name, {}).get("extras") or {})      # P18: the keys a host output carries (single, workspace, mocks)
    return out


def _load_host_doc(name, h):
    """A host output with its own sections: its spec's own texts, rubric, checks and conditions, written section by section."""
    fill = _fill(name, {**h, "recommended_practice": False})
    out = {"label": h.get("output_label") or h["label"], "noun": h.get("noun") or h["label"], "sections": sections(name),
           "conditions": h["conditions"],
           "rubric": tuple((r["id"], fill(r["text"])) for r in h.get("rubric") or ())
           + ((QUALITY_ID, QUALITY_ITEM),) * (QUALITY_ID not in {r["id"] for r in h.get("rubric") or ()}),
           "measures": {}, "gate": None, "plan_rules": None, "recommended_practice": False,
           "practice": "", "check_types": tuple(h.get("check_types") or ()), "builder": fill(_text(h["builder"])), "export": None,
           "done": h.get("done") or "", "output": HOST_DOCUMENT["output"], "min_done_when": HOST_DOCUMENT["min_done_when"],
           "intake": fill(_text(h["intake"])), "charter_fmt": fill(_text(h["charter_format"])), "atom_rules": fill(_text(h["atom_rules"])),
           "entry_file": h["file"], "file": h["file"], "tools": tuple(BUILDER_TOOLS["tools"]), "allow": tuple(BUILDER_TOOLS["allow"]),
           "advisory_checks": HOST_DOCUMENT["advisory_checks"]}
    out.update(HOST[name].get("extras") or {})
    return out


def template_for(name, label, secs):
    """A template library entry for a host output's sections (D840: no run makes a type; a host output and a test may) (templates/<name>/generic.json), complete enough to build each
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


def create(name, label, secs=None, file=None, path=None, practice=None, form=None, rules=None):
    """What Adaptation's new deliverable becomes: a declared one (sections, file, form and rules are no longer part of it)."""
    return declare(name, label, practice is True)


def create_problems(name, label, secs=None, file=None, path=None, practice=False, form=None, rules=None):
    out = []
    if not NAME_RE.match(str(name or "")):
        out.append(f"name {name!r} must be lower case letters, digits and _ (2 to 41 characters)")
    if not str(label or "").strip():
        out.append("it needs a label")
    if practice is not None and not isinstance(practice, bool):
        out.append(f"recommended_practice {practice!r} must be true or false")
    return out


def recorded(d, path=None):
    """The deliverables a run folder names that this process has not declared (an older run): {name: entry}, with the label the run
    recorded (artifacts.json's row, else deliverables.json's new type, else the name in words), so the run still opens."""
    if not d or not os.path.isdir(d):
        return {}

    def rd(n):
        try:
            with open(os.path.join(d, n), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None
    known, out = set(names()), {}
    arts = {r.get("type"): r for r in (rd("artifacts.json") or {}).get("rows") or [] if isinstance(r, dict) and r.get("kind") == "type"}
    plan = (rd("deliverables.json") or {}).get("plan") or {}
    new = {x.get("type"): x.get("new") or {} for x in plan.get("deliverables") or [] if isinstance(x, dict)}
    for k in list(arts) + [x for x in (rd("deliverables.json") or {}).get("deliverables") or [] if isinstance(x, str)] \
            + [x for x in [(rd("summary.json") or {}).get("output_type")] if isinstance(x, str)]:      # D840: the name the run ended with
        if k in known or k in out or not NAME_RE.match(str(k)):
            continue
        a, n = arts.get(k) or {}, new.get(k) or {}
        label = str(a.get("name") or (n.get("label") if isinstance(n, dict) else "") or k.replace("_", " ").capitalize())
        out[k] = {**_entry(k, label), "file": f"{k}/*", "recorded": True}
    return out


# ---- the one path, where the engine still asks about a form --------------------------------------------------------------------

def forms(path=None):
    """{FORM: the one path}."""
    return {FORM: dict(GENERIC)}


def form(name=None, path=None):
    return dict(GENERIC)


def runs(form=None, path=None):
    """P147 (D616): the path has a test runner, so a run can run a program and read the Requester's own accounts."""
    return bool(GENERIC.get("test_runner"))


def form_check_types(name=None, path=None):
    return tuple(GENERIC["check_types"])


def expect_kinds(path=None):
    return dict(EXPECT_KINDS)


def builder_tools(path=None):
    """Every builder's tools, rules, guidance text and default output folder."""
    d = dict(BUILDER_TOOLS)
    for k in ("builder", "atom_rules", "real_run"):
        d[k] = _text(d[k])
    return d


# ---- presets: the section templates of the template library (templates/<name>/generic.json) and of a host output (its spec's template)
# D841: a preset is library data: no run's deliverable reads one by its name; the template library reads them, and a host output its own

def template_path(name, path=None):
    """Where a preset's template file is: a host output's own (its spec's template), else templates/<name>/generic.json, else the local
    library's."""
    own_host = ((HOST.get(str(name)) or {}).get("entry") or {}).get("template")
    if own_host:
        return own_host if os.path.isabs(own_host) else os.path.join(HERE, own_host)
    own = os.path.join(TEMPLATES_DIR, str(name), "generic.json")
    local = os.path.join(LOCAL_LIBRARY_DIR, str(name), "generic.json")
    return own if os.path.isfile(own) or not os.path.isfile(local) else local


_TEMPLATES = {}


def template_file(name):
    """Every template of a preset's generic.json, in file order, the document-level one included; () when there is none."""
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
        except (ValueError, KeyError, TypeError) as e:
            raise ValueError(f"{p} is not a readable generic.json ({type(e).__name__}: {e})") from None
    return _TEMPLATES[key]


def preset(name):
    """A preset's section templates (a host output's own, templates/<name>/generic.json or the local library's), by name."""
    return tuple(t for t in template_file(name) if t.get("section") != DOCUMENT)


preset.cache_clear = _TEMPLATES.clear


def preset_section(name, section):
    return next((t for t in preset(name) if t.get("section") == section), None)


def preset_document(name):
    return next((t for t in template_file(name) if t.get("section") == DOCUMENT), None)


def preset_sections(name):
    return tuple(t["section"] for t in preset(name))


def template(name):
    """D841: the section templates a run's output is written by: only a host output brings them. A deliverable a run declares has none,
    whatever its name (a preset file of the same name is never the run's)."""
    return preset(name) if str(name or "") in HOST else ()


template.cache_clear = _TEMPLATES.clear


def section_template(name, section):
    return next((t for t in template(name) if t.get("section") == section), None)


def document(name):
    return preset_document(name) if str(name or "") in HOST else None


def asks_assumptions(name, path=None):
    try:
        with open(template_path(name, path), encoding="utf-8") as f:
            return json.load(f).get("assumptions_section") is True
    except (OSError, ValueError):
        return False


def style_guide(path=None):
    """The design preset (templates/design/generic.json): the template library's data, read by the library only."""
    return "design" if os.path.isfile(template_path("design")) else None


def templated(path=None):
    """Every preset with a template file: templates/<name>/generic.json and the local library's, by name (the template library's
    artifacts)."""
    out = []
    for root in (TEMPLATES_DIR, LOCAL_LIBRARY_DIR):
        if os.path.isdir(root):
            out += [n for n in sorted(os.listdir(root)) if os.path.isfile(os.path.join(root, n, "generic.json")) and n not in out]
    return out


GOAL = "goal"      # P270 (D782): the artifact of templates/goal/generic.json, the generic of last resort; no output type is called so


def template_artifact(name, path=None, goal=False):
    """P144 (D624), P270 (D782): the template-library artifact a run's builders fill, and why. No name is mapped to a template: only a
    host output brings its own; any other output, with builder tools (`goal`, the tools path), takes the goal generic (GOAL), from which
    the router reuses or extends a goal template of the library or the generator writes one from the workflow's goal; without tools
    there is none. A deliverable's name never picks a preset (D840). (artifact or None, reason)."""
    name = str(name or "")
    if name in HOST and os.path.isfile(template_path(name, path)):
        return name, f"{name} has its own template"
    if not goal:
        return None, f"{name or 'the output'} has no template of its own; a builder without tools keeps its plain reply (a goal template needs builder tools)"
    if not os.path.isfile(template_path(GOAL, path)):
        return None, f"{name or 'the output'} has no template of its own and there is no goal template ({template_path(GOAL, path)})"
    return GOAL, f"{name or 'the output'} has no template of its own; its template comes from the library or from the workflow's goal"


def sections(name):
    """A host output's sections, from its template; a run's deliverable has none (a document is a file of its folder), whatever its name."""
    return tuple(t["section"] for t in template(name))


def id_prefixes(name):
    return {r["path"]: r["prefix"] for t in template(name) for r in t.get("rules") or [] if r.get("rule") == "ids_sequential"}


if __name__ == "__main__":
    sys.exit("j2_types has no command: there is no type registry to promote into (D840)")
