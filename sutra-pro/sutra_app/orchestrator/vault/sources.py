"""The Vault corpus: every note and every typed relation, derived from SQLite and the folders in one read-only pass (design sections 3 and 4).

Sources, each a view of something that already exists (nothing is authored for the Vault):

    run documents   the `.md` files of a run folder `<data>/<home>/runs/<run id>/`: the top level (prd.md, hld.md, lld.md, report.md ...), `artifacts/**`, and
                    every other one that the run's `artifacts.json` lists, wherever a builder put it (`product/notes.md`, `site/texts/home.md`).
                    The run's own internals (task.json, inbox.jsonl, events.jsonl, the other records) are never notes. A listed file that is gone from disk
                    stays as a struck row (`missing`), as the old module kept a placed document that vanished.
    templates       `<data>/library/<artifact>/<section>/<slug>/v<N>/{spec,meta}.json` as a readable card, and the packaged generic template of each artifact type
    skills          the practice packs of `library/specs/practice_packs.json` (the design's "skill (practice pack)")
                    Every template and skill carries an `origin` (`library.py`): what the server can prove about who made it. The corpus holds them all; the lists leave out the unproven.
    owner notes     the owner's notes (About you, Your work, How you like things done), one note per group that has a line
    transcripts     Claude's saved transcripts of a run (`transcripts.py`)

Typed relations the data already holds, turned into links with no body edit (design 4.2): a document `produced_by` its run, `made_by` the builder that wrote
it, `refs` the document it depends on (the PRD to HLD to LLD chain of `engine/artifacts/types.json`, the same `depends_on` the run's `artifacts.json` records),
`extends` the template its section followed (the run's `templates.json`), and `followed` the practice pack its team follows; a template `extends` its generic;
a transcript is `transcript_of` a run.

A department the owner hid (D426) is not listed, as `DepartmentStore.listing` does not list it. A run folder, a record or a file that cannot be read is
skipped, never fatal. Hand-written `[[wikilinks]]` are `links.py`'s; this module reads no body but a title.
"""
import json
import os
import re
import time
from pathlib import Path
from typing import Any

from sutra_app.engine.spec import is_dept_id, is_run_id
from sutra_app.library import practice
from sutra_app.orchestrator.vault import library as LIB
from sutra_app.orchestrator.vault import render as R
from sutra_app.orchestrator.vault import transcripts as T
from sutra_app.orchestrator.vault.guards import MAX_NOTE_BYTES, inside, is_secret_name, open_text, read_head, safe_child, valid_note_id
from sutra_app.orchestrator.vault.model import Corpus, Dept, Note, Relation, Run, TranscriptGroup, agent_ref
from sutra_app.orchestrator.vault.stats import StatCache
from sutra_app.orchestrator.vault.text import title_of

__all__ = ["TREE_MAX_DOC_ROWS", "build_corpus", "read_note", "note_title_text", "LINKABLE_KINDS", "SKILL_PREFIX", "GENERIC_SUFFIX", "OWNER_GROUPS"]

TREE_MAX_DOC_ROWS = 4000              # the old module's cap, mirrored: more file-backed notes than this are folded (the newest are kept)
RUN_WALK_FACTOR = 4                   # one run folder is listed (stat only) up to this many times the cap; the newest `cap` of those are kept
LIBRARY_VERSIONS_CAP = 2000           # template versions listed; more are left out and the corpus says so (`truncated`)
RUN_DEPTH = 4                         # folders below `artifacts/` that are walked
SKILL_PREFIX = "library/skills/"
WF_SKILL_PREFIX = "library/workflow-skills/"      # D679: a workflow skill's note; its earlier versions are `<name>/v<N>.md` under it, never listed
GENERIC_SUFFIX = "/generic.md"
LINKABLE_KINDS = ("artifact", "file", "template", "skill", "note")      # what a bare `[[name]]` or a search may reach; a transcript is reached by path or by its run
OWNER_GROUPS = {"about-you": "About you", "work": "Your work", "preferences": "How you like things done"}

PACKAGE = Path(__file__).resolve().parents[2]                 # .../sutra_app
GENERIC_DIR = PACKAGE / "engine" / "templates"
SEED_INDEX = PACKAGE / "orchestrator" / "vault" / "former_seed.json"      # D841: the versions of the seed library the app shipped until D841 (the seed went): what a data-dir version is compared with to tell a built-in example from agent work
RESERVED_LIBRARY = frozenset({"artifacts", "run-templates", "skills", "workflow-templates", "index.json"})   # folders of the library that are not `<artifact>/<section>/<slug>/v<N>`
_AGENT_NAME = re.compile(r"^[A-Za-z0-9._-]{1,40}$")
_VERSION_DIR = re.compile(r"^v(\d{1,6})$")
_ARTIFACT_NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,60}$")

_JSON = StatCache(4096)                                                                                  # parsed JSON records, keyed by file stat
_TITLES = StatCache(16384)                                                                               # note titles (the head of the file)
_TEXT = StatCache(4096, max_cost=48_000_000, cost=lambda v: len(v[0]) if isinstance(v, tuple) and v else 1)  # the text of a note, by characters
_RENDERED = StatCache(128, max_cost=24_000_000, cost=lambda v: len(v[1]) if isinstance(v, tuple) else 1)     # transcripts, rendered


# ---- small readers --------------------------------------------------------------------------------------------------------------------------

def _load_json(path: str) -> Any:
    raw = read_head(path, 4_000_000)
    if raw is None:
        return None
    try:
        return json.loads(raw.decode("utf-8", errors="replace"))
    except ValueError:
        return None


def read_json(path: str, root: str) -> Any:
    """A JSON record of the folder `root` (a real path), parsed once per version of the file; None when it is missing, binary or not JSON. A link is not read,
    and neither is a file whose real path is outside `root`: an agent that can write its run folder can make a link, and a record is shown (V4)."""
    try:
        if os.path.islink(path) or not inside(os.path.realpath(path), root):
            return None
    except (OSError, ValueError):
        return None
    return _JSON.get(path, _load_json)


def _head_title(path: str, stem: str, root: str) -> str:
    got = open_text(path, root, 65536)                 # the same containment as the note's own text: a title is the first thing a link would leak
    return title_of(got[0], stem) if got is not None else stem


def note_title_text(path: str, stem: str, root: str) -> str:
    return _TITLES.get(path, lambda p: _head_title(p, stem, root), stem)


def _int(value: Any, default: int | None = None) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else default


def _types(data_root: str) -> dict[str, dict]:
    """`{name: {file, depends_on, label, kind}}` of the records every run keeps (D840: there is no types.json and no store of the owner's own
    types; a run's deliverable is in its own artifacts.json). `data_root` is kept for the callers."""
    from sutra_app.engine import j2_types      # reads no file and imports nothing of J2's flow
    return {t["name"]: {"file": t["file"], "label": t["label"], "kind": t["kind"], "depends_on": []} for t in j2_types.records()}


def _rel_ok(rel: str) -> bool:
    return bool(rel) and not rel.startswith(("/", "~")) and all(seg not in ("", ".", "..") for seg in rel.split("/")) and ":" not in rel and "\\" not in rel


# ---- the builder ----------------------------------------------------------------------------------------------------------------------------

class _Builder:
    def __init__(self, db: Any, data_dir: str | os.PathLike, projects_dir: str | os.PathLike | None, cap: int, today: str) -> None:
        self.db = db
        self.data_root = os.path.realpath(os.fspath(data_dir))
        self.projects_dir = projects_dir
        self.cap = cap
        self.today = today
        self.types = _types(self.data_root)
        self.types_by_file = {t["file"]: name for name, t in self.types.items() if t["file"].endswith(".md") and "*" not in t["file"] and t["kind"] == "type"}
        self.corpus = Corpus(generated_at=int(time.time()))
        self.lib_index: dict[tuple[str, str, str], dict[int, str]] = {}      # (artifact, section, name) lower-cased -> {version: note id}
        self.generic_ids: dict[str, str] = {}                                # artifact -> the id of its generic template note
        self.recorded: dict[str, frozenset[str]] = {}                        # template note id -> the runs its own meta.json says used it (`LIB.recorded_runs`)
        self.keys: set[str] = set()                                          # lower-cased ids listed so far: on a case-sensitive disk `Plan.md` and `plan.md` are two files and one key

    # ---- the whole pass
    def build(self) -> Corpus:
        c = self.corpus
        with self.db.read() as conn:
            dept_rows = conn.execute(
                "SELECT d.id AS id, o.name AS name, d.home_dir AS home, COALESCE(e.position, 1000000) AS pos FROM departments d JOIN org_nodes o ON o.id = d.id"
                " LEFT JOIN org_edges e ON e.child_id = d.id AND e.parent_id = 'root' WHERE o.state = 'active' AND d.hidden_at IS NULL ORDER BY pos, d.id").fetchall()
            task_rows = conn.execute("SELECT id, dept_id, title, status, run_id, created_at FROM tasks WHERE run_id IS NOT NULL").fetchall()
            pack_rows = conn.execute("SELECT key, value FROM meta WHERE key LIKE 'rules:%'").fetchall()
            owner_row = conn.execute("SELECT value FROM meta WHERE key = 'owner_notes'").fetchone()
        self._skills()                                        # skills and templates first: a run's relations point at them
        self._library()
        team_pack = self._team_packs(pack_rows)
        by_dept: dict[str, list[Any]] = {}
        for t in task_rows:
            by_dept.setdefault(t["dept_id"], []).append(t)
        for row in dept_rows:
            if not is_dept_id(row["id"]):
                continue
            dept = Dept(ref=row["id"], name=row["name"] or row["id"], position=int(row["pos"]), pack=team_pack.get(row["id"]))
            c.depts.append(dept)
            self._dept(dept, str(row["home"] or ""), by_dept.get(dept.ref, []))
        self._owner(owner_row)
        self._transcripts()
        self._apply_cap()
        for note in self._all_notes():
            c.notes[note.key] = note
        for nid, used in LIB.reuse_runs(c, self.recorded).items():       # once per build, from the relations the corpus holds: a request never counts
            found = c.notes.get(nid.lower())
            if found is not None:
                found.reused, found.used_runs = len(used), used
        return c

    def _all_notes(self) -> list[Note]:
        c = self.corpus
        out: list[Note] = []
        for d in c.depts:
            out += d.unfiled
            for r in d.runs:
                out += r.docs
        for g in c.transcripts:
            out += g.notes
        return [*out, *c.templates, *c.skills, *c.owner]

    # ---- skills, templates, owner notes
    def _skills(self) -> None:
        try:
            packs = practice.load_packs()
        except Exception:                                    # noqa: BLE001  (a damaged spec must not take the Vault down)
            return
        stamp = int(os.stat(practice.PACKS_PATH).st_mtime) if os.path.isfile(practice.PACKS_PATH) else 0
        for pack in packs:
            self.corpus.skills.append(Note(id=f"{SKILL_PREFIX}{pack.id}.md", kind="skill", title=pack.name, mtime=stamp, dept=None, source="pack", handle=pack,
                                           origin=LIB.PACK))          # a packaged pick, not agent output: readable and linkable, never listed as a skill
        self._workflow_skills()

    def _workflow_skills(self) -> None:
        """D679: the workflow skills the engine keeps under `library/skills/` (`engine/wf_skills.py`), each on trial, proven or dropped, with its record. One is an agent's
        when its first version names the run that wrote or took it; a dropped one is listed with why it was dropped (no builder is given it any more); a name a practice
        pack never shares its path (they live under their own prefix), and a skill whose text is no longer the recorded version is not listed. Each
        earlier version is a note too, opened by its own path (a part's Runs on names the version its builder read) and never listed."""
        from sutra_app.engine import wf_skills_read as wf_skills
        lib = safe_child(self.data_root, "library")
        if lib is None or not os.path.isdir(lib):
            return
        try:
            names = wf_skills.names(lib)
        except Exception:                                    # noqa: BLE001  (a damaged library must not take the Vault down)
            return
        for name in names:
            note_id = f"{WF_SKILL_PREFIX}{name}.md"
            try:
                view = wf_skills.view(name, lib)
                path = os.path.join(lib, "skills", name, f"v{(view or {}).get('version')}", wf_skills.FILE)
                if view is None or not valid_note_id(note_id) or os.path.islink(path) or wf_skills.text(name, None, lib) is None:
                    continue
                made = view.get("made_by") if isinstance(view.get("made_by"), dict) else {}
                run = made.get("run") if isinstance(made.get("run"), str) and made.get("run") else None
                made_by = None
                if run:
                    made_by = {"run": run, **({"workflow": str(made["workflow"])} if made.get("workflow") else {})}
                    if isinstance(view.get("made_at"), int):
                        made_by["date"] = time.strftime("%Y-%m-%d", time.gmtime(view["made_at"]))
                others = {u.get("run") for u in wf_skills.uses(name, lib) if isinstance(u.get("run"), str) and u.get("run")} - {run}
                if view.get("ready"):                        # the command that starts its promotion test here: the person runs it, for it spends model calls
                    view["test_command"] = test_command(name, self.data_root, view.get("version"), view.get("replay_id"))
                    view["test_shell"] = "PowerShell" if os.name == "nt" else "a terminal"
                st = os.stat(path)
            except Exception:                                # noqa: BLE001  (one damaged skill must not take the listing down)
                continue
            self.corpus.skills.append(Note(id=note_id, kind="skill", title=name, mtime=int(st.st_mtime), size=st.st_size, version=view["version"], source="skill",
                                           root=os.path.realpath(os.path.dirname(path)), handle=(path, view), origin=LIB.AGENT if made_by else LIB.UNVERIFIED,
                                           made_by=made_by, reused=len(others)))
            for v in range(1, int(view["version"])):          # the earlier versions: each opens by its own path, none is listed (origin VERSION)
                old = wf_skills.version_view(name, v, lib)
                vpath = os.path.join(lib, "skills", name, f"v{v}", wf_skills.FILE)
                if old is None or os.path.islink(vpath):
                    continue
                vst = os.stat(vpath)
                self.corpus.skills.append(Note(id=f"{WF_SKILL_PREFIX}{name}/v{v}.md", kind="skill", title=f"{name} v{v}", mtime=int(vst.st_mtime), size=vst.st_size,
                                               version=v, source="skill", root=os.path.realpath(os.path.dirname(vpath)), handle=(vpath, old), origin=LIB.VERSION,
                                               made_by=made_by))

    def _team_packs(self, rows: list[Any]) -> dict[str, str]:
        known = {n.id for n in self.corpus.skills}
        out: dict[str, str] = {}
        for r in rows:
            dept = str(r["key"])[len("rules:"):]
            try:
                doc = json.loads(r["value"])
            except (TypeError, ValueError):
                continue
            pack = doc.get("pack") if isinstance(doc, dict) else None
            if isinstance(pack, str) and f"{SKILL_PREFIX}{pack}.md" in known:
                out[dept] = pack
        return out

    def _library(self) -> None:
        c = self.corpus
        lib = safe_child(self.data_root, "library")
        count = 0
        seed = LIB.seed_rows(read_json(str(SEED_INDEX), str(SEED_INDEX.parent)))
        if lib is not None and os.path.isdir(lib):
            for artifact in self._subdirs(lib):
                if artifact in RESERVED_LIBRARY or not _ARTIFACT_NAME.match(artifact):
                    continue
                for section in self._subdirs(os.path.join(lib, artifact)):
                    for slug in self._subdirs(os.path.join(lib, artifact, section)):
                        for version in self._subdirs(os.path.join(lib, artifact, section, slug)):
                            match = _VERSION_DIR.match(version)
                            vdir = os.path.join(lib, artifact, section, slug, version)
                            spec_path = os.path.join(vdir, "spec.json")
                            note_id = f"library/{artifact}/{section}/{slug}/{version}.md"
                            if not match or not valid_note_id(note_id) or not os.path.isfile(spec_path) or os.path.islink(spec_path):
                                continue
                            if count >= LIBRARY_VERSIONS_CAP:                    # a version that would be listed but for the cap: the left-out is said, never silent
                                c.truncated = c.library_truncated = True
                                continue
                            spec = read_json(spec_path, lib)
                            if not isinstance(spec, dict):
                                continue
                            count += 1
                            number = _int(spec.get("version"), int(match.group(1))) or int(match.group(1))
                            name = str(spec.get("name") or f"{artifact} {section}")
                            meta_path = os.path.join(vdir, "meta.json")
                            meta = read_json(meta_path, lib) if os.path.isfile(meta_path) else None
                            origin, made_by, mock = LIB.classify_version((artifact, section, slug, int(match.group(1))), meta, seed)
                            note = Note(id=note_id, kind="template", title=name,
                                        mtime=int(os.stat(spec_path).st_mtime), size=os.stat(spec_path).st_size, version=number, artifact=artifact,
                                        section=str(spec.get("section") or section), template_kind=str(spec.get("kind") or "specialised"), source="template",
                                        root=os.path.realpath(vdir), handle=(spec_path, meta_path), type_label=self._template_label(artifact),
                                        origin=origin, made_by=made_by, business=LIB.business_of(meta), mock=mock, fields=LIB.field_count(spec), extends=LIB.extends_of(spec))
                            c.templates.append(note)
                            self.recorded[note_id] = LIB.recorded_runs(meta, origin)
                            self.lib_index.setdefault((artifact.lower(), note.section.lower(), name.lower()), {})[number] = note.id
        self._workflow_templates(lib)
        self._generics()
        for note in list(c.templates):                       # a specialised template extends its generic
            spec = read_json(note.handle[0], note.root) if isinstance(note.handle, tuple) else None
            target = self.generic_ids.get(note.artifact or "")
            if target and isinstance(spec, dict) and isinstance(spec.get("extends"), str):
                c.relations.append(Relation(note.id, target, "note", "extends", {"section": note.section, "extends": spec["extends"][:200]}))
        c.templates.sort(key=lambda n: (-(n.mtime or 0), n.id))

    def _workflow_templates(self, lib: str | None) -> None:
        """D861: the templates the engine kept because the files built to them passed (`engine/wf_template_lib.py`), newest version each."""
        base = os.path.join(lib, "workflow-templates") if lib else ""
        for name in self._subdirs(base) if os.path.isdir(base) else []:
            rec = read_json(os.path.join(base, name, "template.json"), lib)
            versions = [v for v in (rec.get("versions") if isinstance(rec, dict) else None) or [] if isinstance(v, dict)]
            number = _int(versions[-1].get("version"), 0) if versions else 0
            path, note_id = os.path.join(base, name, f"v{number}.md"), f"library/workflow-templates/{name}.md"
            if not number or not valid_note_id(note_id) or os.path.islink(path) or not os.path.isfile(path):
                continue
            made = versions[0].get("made_by") if isinstance(versions[0].get("made_by"), dict) else {}
            made_by = {k: str(made[k]) for k in ("run", "workflow") if made.get(k)} or None
            st = os.stat(path)
            self.corpus.templates.append(Note(id=note_id, kind="template", title=name, mtime=int(st.st_mtime), size=st.st_size, version=number, template_kind="workflow",
                                              root=os.path.realpath(os.path.dirname(path)), handle=path, type_label="Workflow", origin=LIB.AGENT if made_by else LIB.UNVERIFIED,
                                              made_by=made_by))
            self.recorded[note_id] = {str(u["run"]) for u in rec.get("uses") or [] if isinstance(u, dict) and u.get("run")}

    def _template_label(self, artifact: str) -> str | None:
        """A library template's type label: the label of the registry TYPE it is named after, never of a record. D782's goal generic
        shares its name with the charter record `goal` ("Charter"), so a record's label would mislabel every goal template; with no
        type the page shows the artifact's own name, as for design, prd, hld and lld."""
        t = self.types.get(artifact) or {}
        return (t.get("label") or None) if t.get("kind") == "type" else None

    def _generics(self) -> None:
        try:
            names = sorted(os.listdir(GENERIC_DIR))
        except OSError:
            return
        gen_root = os.path.realpath(GENERIC_DIR)
        for artifact in names:
            path = os.path.join(gen_root, artifact, "generic.json")
            if not _ARTIFACT_NAME.match(artifact) or not os.path.isfile(path):
                continue
            doc = read_json(path, gen_root)
            if not isinstance(doc, dict):
                continue
            note = Note(id=f"library/{artifact}{GENERIC_SUFFIX}", kind="template", title=f"{artifact.upper()} generic template", mtime=int(os.stat(path).st_mtime),
                        version=_int(doc.get("version"), 1), artifact=artifact, template_kind="generic", source="generic", root=gen_root, handle=path,
                        type_label=self._template_label(artifact), origin=LIB.BASE, fields=LIB.field_count(doc))
            self.corpus.templates.append(note)
            self.generic_ids[artifact] = note.id

    def _owner(self, row: Any) -> None:
        if row is None:
            return
        try:
            doc = json.loads(row["value"])
        except (TypeError, ValueError):
            return
        notes = [n for n in (doc.get("notes") if isinstance(doc, dict) and isinstance(doc.get("notes"), list) else []) if isinstance(n, dict) and isinstance(n.get("text"), str)]
        stamps = [h["at"] for h in (doc.get("history") if isinstance(doc.get("history"), list) else []) if isinstance(h, dict) and isinstance(h.get("at"), int)]
        for group, title in OWNER_GROUPS.items():
            mine = [n for n in notes if n.get("group") == group]
            if mine:
                self.corpus.owner.append(Note(id=f"notes/{group}.md", kind="note", title=title, mtime=max(stamps, default=0), source="owner", handle=(title, mine)))

    @staticmethod
    def _subdirs(path: str) -> list[str]:
        try:
            with os.scandir(path) as it:
                return sorted(e.name for e in it if e.is_dir(follow_symlinks=False) and not e.name.startswith(".") and not is_secret_name(e.name))
        except OSError:
            return []

    # ---- departments and runs
    def _dept(self, dept: Dept, home: str, tasks: list[Any]) -> None:
        home_rel = home.replace("\\", "/").strip("/")
        home_real = safe_child(self.data_root, home_rel) if _rel_ok(home_rel) else None
        known = {t["run_id"]: t for t in tasks if is_run_id(t["run_id"])}
        on_disk: set[str] = set()
        runs_real = os.path.join(home_real, "runs") if home_real else None
        if runs_real and os.path.isdir(runs_real) and not os.path.islink(runs_real):
            try:
                with os.scandir(runs_real) as it:
                    on_disk = {e.name for e in it if e.is_dir(follow_symlinks=False) and is_run_id(e.name)}
            except OSError:
                on_disk = set()
        for run_id in sorted(set(known) | on_disk):
            task = known.get(run_id)
            run = Run(dept=dept.ref, id=run_id, title=(task["title"] if task is not None and task["title"] else run_id), status=(task["status"] if task is not None else ""),
                      task_id=(task["id"] if task is not None else None), created_at=(_int(task["created_at"]) if task is not None else None), on_disk=run_id in on_disk)
            dept.runs.append(run)
            real = safe_child(home_real, "runs", run_id) if home_real and run_id in on_disk else None
            if real is None or not os.path.isdir(real):
                run.on_disk = False
                continue
            run.dir = real
            self._run(dept, run, f"{home_rel}/runs/{run_id}")
        dept.runs.sort(key=lambda r: (r.created_at is None and r.mtime is None, -(r.created_at or r.mtime or 0), r.id))      # newest first
        if home_real:
            self._unfiled(dept, home_real, home_rel)

    def _unfiled(self, dept: Dept, home_real: str, home_rel: str) -> None:
        """Notes of a department that belong to no run: the `.md` files directly in its folder."""
        try:
            with os.scandir(home_real) as it:
                entries = sorted((e for e in it if e.is_file(follow_symlinks=False)), key=lambda e: e.name)
        except OSError:
            return
        for e in entries:
            if e.name.startswith(".") or is_secret_name(e.name) or not e.name.lower().endswith(".md") or not valid_note_id(f"{home_rel}/{e.name}") or f"{home_rel}/{e.name}".lower() in self.keys:
                continue
            self.keys.add(f"{home_rel}/{e.name}".lower())
            st = e.stat(follow_symlinks=False)
            dept.unfiled.append(Note(id=f"{home_rel}/{e.name}", kind="file", title=note_title_text(e.path, e.name[:-3], home_real), mtime=int(st.st_mtime), size=st.st_size, dept=dept.ref,
                                     source="file", root=home_real, handle=e.path))
        dept.unfiled.sort(key=lambda n: (-(n.mtime or 0), n.id))

    def _run_files(self, run_real: str, named: list[str]) -> list[tuple[str, str, int, int]]:
        """`(rel, absolute, mtime, size)` of the run's `.md` documents: the top level, those of `named` (what its record lists) in any folder, then `artifacts/**`. No link
        is followed and no dot-name or credential name is listed (the old module's prune: machine state is not a document). A run is never cut silently: it is listed up to
        `RUN_WALK_FACTOR` times the corpus cap (a stat each, nothing read), then the newest `self.cap` are kept, as the whole corpus keeps them, and `corpus.truncated` says
        so whenever either step left a file out."""
        out: list[tuple[str, str, int, int]] = []
        seen: set[str] = set()
        limit = self.cap * RUN_WALK_FACTOR

        def add(rel: str, full: str) -> bool:
            """False once the walk must stop: the limit is reached and one more file exists (`newest` then says it, for `limit` is more than `cap`)."""
            if rel in seen:
                return True
            if len(out) >= limit:
                return False
            try:
                st = os.stat(full, follow_symlinks=False)
            except OSError:
                return True
            seen.add(rel)
            out.append((rel, full, int(st.st_mtime), st.st_size))
            return True

        def newest() -> list[tuple[str, str, int, int]]:
            if len(out) > self.cap:
                self.corpus.truncated = True
                out.sort(key=lambda f: (-f[2], f[0]))
                del out[self.cap:]
            return out

        try:
            with os.scandir(run_real) as it:
                top = sorted(it, key=lambda e: e.name)
        except OSError:
            return out
        for e in top:
            if e.is_file(follow_symlinks=False) and not e.name.startswith(".") and not is_secret_name(e.name) and e.name.lower().endswith(".md"):
                if not add(e.name, e.path):
                    return newest()
        for rel in named:
            full = os.path.join(run_real, *rel.split("/"))
            if any(seg.startswith(".") for seg in rel.split("/")) or not os.path.isfile(full) or os.path.normcase(os.path.realpath(full)) != os.path.normcase(full):
                continue                                                # a link anywhere on its way
            if not add(rel, full):
                return newest()
        art = os.path.join(run_real, "artifacts")
        if os.path.isdir(art) and not os.path.islink(art):
            for dirpath, dirnames, filenames in os.walk(art, followlinks=False):
                depth = 0 if dirpath == art else os.path.relpath(dirpath, art).count(os.sep) + 1
                dirnames[:] = sorted(d for d in dirnames if not d.startswith(".") and not is_secret_name(d) and not os.path.islink(os.path.join(dirpath, d))) if depth < RUN_DEPTH else []
                for name in sorted(filenames):
                    full = os.path.join(dirpath, name)
                    if name.startswith(".") or is_secret_name(name) or not name.lower().endswith(".md") or os.path.islink(full):
                        continue
                    if not add(os.path.relpath(full, run_real).replace(os.sep, "/"), full):
                        return newest()
        return newest()

    def _run(self, dept: Dept, run: Run, run_rel: str) -> None:
        rows_doc = read_json(os.path.join(run.dir, "artifacts.json"), run.dir)
        rows: dict[str, dict] = {}
        for r in (rows_doc.get("rows") if isinstance(rows_doc, dict) and isinstance(rows_doc.get("rows"), list) else []):
            if isinstance(r, dict) and isinstance(r.get("file"), str):
                rows[r["file"].replace("\\", "/")] = r
        listed: set[str] = set()
        named = [rel for rel in rows if _rel_ok(rel) and valid_note_id(f"{run_rel}/{rel}")]
        for rel, full, mtime, size in self._run_files(run.dir, named):
            if not valid_note_id(f"{run_rel}/{rel}") or f"{run_rel}/{rel}".lower() in self.keys:      # a name no path could open (`a:b.md`) is not listed either, nor a second spelling of one
                continue
            self.keys.add(f"{run_rel}/{rel}".lower())
            row = rows.get(rel) or {}
            typed = row.get("kind") == "type" and row.get("form") != "file" and isinstance(row.get("type"), str)      # a file a workflow wrote is a row of form `file`, not a document type
            artifact_type = row["type"] if typed else (self.types_by_file.get(rel) if rel in self.types_by_file else None)
            writers = tuple(w for w in (row.get("workflows") if isinstance(row.get("workflows"), list) else []) if isinstance(w, str) and _AGENT_NAME.match(w))
            latest = row.get("workflow") if isinstance(row.get("workflow"), str) and _AGENT_NAME.match(row["workflow"]) else (writers[-1] if writers else None)
            if latest and latest not in writers:
                writers = (*writers, latest)
            note = Note(id=f"{run_rel}/{rel}", kind="artifact", title=note_title_text(full, rel.rsplit("/", 1)[-1][:-3], run.dir), mtime=mtime, size=size, dept=dept.ref, run=run.id,
                        rel=rel, type=artifact_type, agent=latest, agents=writers,
                        # D840: the label the run recorded for its own deliverable (its artifacts.json row's name); there is no list of types to ask
                        type_label=((row.get("name") if typed and isinstance(row.get("name"), str) and row.get("name").strip() else None)
                                    or self.types.get(artifact_type or "", {}).get("label") or None),
                        version=_int(row.get("version")), source="file", root=run.dir, handle=full)
            run.docs.append(note)
            listed.add(rel)
        for rel in named:                                               # the engine listed it, the disk lacks it: a struck row, never readable
            row = rows[rel]
            if rel not in listed and f"{run_rel}/{rel}".lower() not in self.keys and not os.path.lexists(os.path.join(run.dir, rel)):
                if len(run.docs) >= self.cap:
                    self.corpus.truncated = True
                    break
                run.docs.append(Note(id=f"{run_rel}/{rel}", kind="artifact", title=rel.rsplit("/", 1)[-1][:-3], mtime=None, dept=dept.ref, run=run.id, rel=rel, missing=True,
                                     type=row.get("type") if row.get("kind") == "type" and isinstance(row.get("type"), str) else None, source="file", root=run.dir))
        titles: dict[str, int] = {}
        for n in run.docs:
            if not n.missing:
                titles[n.title.lower()] = titles.get(n.title.lower(), 0) + 1
        for n in run.docs:                                              # the engine's PRD, HLD and LLD all open with the product's name: tell them apart by file name
            if titles.get(n.title.lower(), 0) > 1 and not n.missing:
                n.label = f"{n.title} · {n.stem}"
        run.docs.sort(key=lambda n: (n.mtime is None, -(n.mtime or 0), n.id))
        run.mtime = max((n.mtime or 0 for n in run.docs), default=None) or int(os.stat(run.dir).st_mtime)
        run.agents = sorted({a for n in run.docs for a in n.agents})
        self._relations(dept, run, rows)

    # ---- typed relations
    def _relations(self, dept: Dept, run: Run, rows: dict[str, dict]) -> None:
        rels = self.corpus.relations
        here = [n for n in run.docs if not n.missing]
        by_type: dict[str, list[Note]] = {}
        for n in here:
            if n.type:
                by_type.setdefault(n.type, []).append(n)
        decisions = []
        tpl_doc = read_json(os.path.join(run.dir, "templates.json"), run.dir)
        if isinstance(tpl_doc, dict) and isinstance(tpl_doc.get("decisions"), list):
            decisions = [d for d in tpl_doc["decisions"] if isinstance(d, dict)]
        skill_id = f"{SKILL_PREFIX}{dept.pack}.md" if dept.pack else None
        for n in here:
            rels.append(Relation(n.id, run.ref, "run", "produced_by", {"dept": run.dept, "run": run.id}))
            for agent in n.agents:
                rels.append(Relation(n.id, agent_ref(run.dept, run.id, agent), "agent", "made_by", {"dept": run.dept, "run": run.id, "agent": agent}))
            if n.type:
                for dep_type in self._depends_on(n, rows):
                    for target in sorted(by_type.get(dep_type, []), key=lambda x: x.id)[:1]:
                        if target.id != n.id:
                            rels.append(Relation(n.id, target.id, "note", "refs", {"via": "depends_on", "type": dep_type}))
                served: dict[str, dict[str, Any]] = {}
                for d in decisions:
                    if str(d.get("artifact") or "").lower() != n.type.lower():
                        continue
                    target_id = self._template_target(n.type, d)
                    if target_id:
                        slot = served.setdefault(target_id, {"sections": [], "actions": []})
                        section = str(d.get("section") or "")[:80]
                        action = str(d.get("action") or "")[:20]
                        if section and section not in slot["sections"]:
                            slot["sections"].append(section)
                        if action and action not in slot["actions"]:
                            slot["actions"].append(action)
                for target_id, detail in served.items():
                    rels.append(Relation(n.id, target_id, "note", "extends", detail))
            if skill_id:
                rels.append(Relation(n.id, skill_id, "note", "followed", {"basis": "team_pack", "pack": dept.pack}))

    def _depends_on(self, note: Note, rows: dict[str, dict]) -> list[str]:
        """The artifact types a document depends on: what the run recorded for it (`artifacts.json`: only the types built in that run), else what
        `types.json` says of its type. This is the PRD to HLD to LLD chain."""
        row = rows.get(note.rel)
        if isinstance(row, dict) and isinstance(row.get("depends_on"), list):
            return [x for x in row["depends_on"] if isinstance(x, str)]
        return list(self.types.get(note.type or "", {}).get("depends_on", []))

    def _template_target(self, artifact: str, d: dict) -> str | None:
        if d.get("kind") == "specialised":
            versions = self.lib_index.get((artifact.lower(), str(d.get("section") or "").lower(), str(d.get("template") or "").lower()))
            if versions:
                number = _int(d.get("version"))
                return versions.get(number) if number in versions else versions[max(versions)]
            return None                                    # it followed a specialised template the library does not hold: no edge, and above all not one to the generic
        return self.generic_ids.get(artifact.lower())

    # ---- transcripts
    def _transcripts(self) -> None:
        if self.projects_dir is None:
            return
        index = T.project_index(str(self.projects_dir))
        if not index:
            return
        dirs = tuple(run.dir for dept in self.corpus.depts for run in dept.runs if run.dir)
        for dept in self.corpus.depts:
            for run in dept.runs:
                if not run.dir:
                    continue
                found = T.discover(self.projects_dir, run.dir, index, other_runs=tuple(d for d in dirs if d != run.dir))
                if not found:
                    continue
                group = TranscriptGroup(dept=dept.ref, run=run.id)
                for t in found:
                    label = f"Agent {t.agent[6:12]}" if t.agent else f"Session {t.session[:8]}"
                    group.notes.append(Note(id=f"transcripts/{run.id}/{t.tail}", kind="transcript", title=label, mtime=t.mtime, size=t.size, dept=dept.ref, run=run.id,
                                            type="subagent" if t.agent else "session", source="transcript", root=t.root, handle=t))
                    self.corpus.relations.append(Relation(f"transcripts/{run.id}/{t.tail}", run.ref, "run", "transcript_of", {"dept": dept.ref, "run": run.id}))
                self.corpus.transcripts.append(group)

    # ---- the cap
    def _apply_cap(self) -> None:
        c = self.corpus
        files = [n for d in c.depts for n in (*d.unfiled, *(x for r in d.runs for x in r.docs)) if not n.missing]
        if len(files) <= self.cap:
            return
        files.sort(key=lambda n: (-(n.mtime or 0), n.id))
        keep = {n.id for n in files[:self.cap]}
        c.truncated = True
        for d in c.depts:
            d.unfiled = [n for n in d.unfiled if n.id in keep]
            for r in d.runs:
                r.docs = [n for n in r.docs if n.missing or n.id in keep]            # a struck row is never counted, so it is never folded
        gone = {n.id for n in files[self.cap:]}
        c.relations = [r for r in c.relations if r.source not in gone and (r.target_type != "note" or r.target not in gone)]


# ---- the public pass ------------------------------------------------------------------------------------------------------------------------

def build_corpus(db: Any, data_dir: str | os.PathLike, projects_dir: str | os.PathLike | None = None, *, cap: int | None = None, today: str | None = None) -> Corpus:
    """The Vault corpus: read-only over `db` (SELECT only) and the folders under `data_dir`. `projects_dir` is Claude's projects folder; None leaves
    transcripts out. `cap` is the most file-backed notes kept (default `TREE_MAX_DOC_ROWS`); `today` the owner's local date, for expired notes."""
    return _Builder(db, data_dir, projects_dir, cap if cap is not None else TREE_MAX_DOC_ROWS, today or time.strftime("%Y-%m-%d")).build()


_STANDING = {"provisional": "On trial", "proven": "Proven", "dropped": "Dropped"}


def _skill_note(text: str, view: dict[str, Any]) -> str:
    """A workflow skill as a note: when to use it, where it stands and its record, then the text a builder gets. The file's own front matter (its name and
    description as raw fields) is not printed twice."""
    from sutra_app.engine import wf_skills_read as wf_skills
    meta, body = wf_skills.parse(text)
    used, passed = int(view.get("used") or 0), int(view.get("passed") or 0)
    vu, vp = int(view.get("version_used") or 0), int(view.get("version_passed") or 0)
    trial = "No build has used it yet." if used == 0 else f"{used} build{'s' if used != 1 else ''} used it, and {passed} passed {'its' if used == 1 else 'their'} checks."
    record = trial if vu == used else (("This version: no build has used it yet." if vu == 0 else
                                        f"This version: {vu} build{'s' if vu != 1 else ''} used it, and {vp} passed.") + f" Across its trial: {trial[0].lower()}{trial[1:]}")
    stand = _STANDING.get(str(view.get("status")), "")
    if view.get("old"):      # an earlier version: what a builder read then, and where the skill is now
        return "\n\n".join([str(meta.get("description") or "").strip(), f"**Version {view.get('version')}**, an earlier version of this skill. The newest is "
                             f"version {view.get('newest')}, {stand.lower() or view.get('status')}.", "---", body])
    head = [str(meta.get("description") or view.get("description") or "").strip(), f"**{stand}**, version {view.get('version')}. {record}" if stand else ""]
    if view.get("status") == "dropped" and view.get("why"):
        head.append(f"No builder gets it any more: {view['why']}.")
    return "\n\n".join([x for x in head if x] + ["---", body])


def test_command(name: str, data_root: str, version: Any = None, replay: Any = None) -> str:
    """The command that starts a skill's test on this computer: this server's own Python (the app's bundled one in the desktop app), and the
    data folder, each quoted for the shell this computer has (PowerShell on Windows)."""
    import shlex
    import sys
    exe, data = sys.executable, _shown_dir(data_root).strip('"')
    v = f" --version {int(version)}" if isinstance(version, int) else ""      # the version it tests: a newer one makes the command stop before it spends
    from sutra_app.engine.wf_skills_read import slug
    rid = slug(replay) if replay else None
    v += f" --replay {rid}" if rid else ""      # and the kept build it replays: when another is kept, it stops too
    if os.name == "nt":
        q = lambda s: '"' + s.replace('"', '`"') + '"'      # noqa: E731  (PowerShell: a quoted program is run with &)
        return f"& {q(exe)} -m sutra_app.engine.wf_skills_promote {name}{v} --data-dir {q(data)}"
    return f"{shlex.quote(exe)} -m sutra_app.engine.wf_skills_promote {name}{v} --data-dir {shlex.quote(data)}"


def _shown_dir(path: str) -> str:
    """A folder as a command line shows it: with `/`, the home folder as `~` (the command expands it), and quoted when it holds a space."""
    shown, home = path.replace(os.sep, "/"), os.path.expanduser("~").replace(os.sep, "/")
    if home not in ("", "~") and (shown == home or shown.startswith(home.rstrip("/") + "/")):
        shown = "~" + shown[len(home.rstrip("/")):]
    return f'"{shown}"' if " " in shown else shown


def read_note(note: Note, today: str = "") -> tuple[str, bool] | None:
    """`(text, truncated)` of a note, or None when it is missing or cannot be read. A file note is read from the absolute path the listing built, after its real
    path is checked against the folder it was listed from (V4); a generated note is rendered from its record."""
    if note.missing:
        return None
    src = note.source
    if src == "file":
        return _TEXT.get(note.handle, lambda p: open_text(p, note.root, MAX_NOTE_BYTES))
    if src == "template":
        spec_path, meta_path = note.handle
        spec = read_json(spec_path, note.root)
        if not isinstance(spec, dict):
            return None
        meta = read_json(meta_path, note.root)
        return R.render_template(spec, meta if isinstance(meta, dict) else {}, artifact=note.artifact or "", section=note.section or "", version=note.version or 1,
                                  origin=note.origin), False
    if src == "generic":
        doc = read_json(note.handle, note.root)
        return (R.render_generic(doc, artifact=note.artifact or ""), False) if isinstance(doc, dict) else None
    if src == "pack":
        return R.render_pack(note.handle), False
    if src == "skill":                                       # D679: a workflow skill's own text, read like a file, inside its version folder
        got = _TEXT.get(note.handle[0], lambda p: open_text(p, note.root, MAX_NOTE_BYTES))
        return (_skill_note(got[0], note.handle[1]), got[1]) if got else None
    if src == "owner":
        title, items = note.handle
        return R.render_owner(title, items, today or time.strftime("%Y-%m-%d")), False
    if src == "transcript":
        tfile: T.TFile = note.handle
        rendered = _RENDERED.get(tfile.path, lambda p: T.render(tfile))
        return (rendered[1], bool(rendered[2].get("truncated"))) if rendered else None
    return None


def rendered_title(note: Note) -> str:
    """The display title of a transcript (its first prompt) once it is opened; every other note's title is its listing title."""
    if note.source == "transcript" and not note.missing:
        rendered = _RENDERED.get(note.handle.path, lambda p: T.render(note.handle))
        if rendered:
            return rendered[0]
    return note.title
