"""The shapes of the Vault corpus: plain data, no I/O. A `Corpus` is what `sources.build_corpus` derives from SQLite and the folders in one pass."""
from dataclasses import dataclass, field
from typing import Any

__all__ = ["Note", "Run", "Dept", "Relation", "TranscriptGroup", "Corpus", "run_ref", "agent_ref", "split_ref", "REF_RUN", "REF_AGENT"]

REF_RUN = "run:"
REF_AGENT = "agent:"


def run_ref(dept: str, run_id: str) -> str:
    """The typed ref of a run (V5: a record is its ref, never a path)."""
    return f"{REF_RUN}{dept}/{run_id}"


def agent_ref(dept: str, run_id: str, name: str) -> str:
    return f"{REF_AGENT}{dept}/{run_id}/{name}"


def split_ref(ref: str) -> tuple[str, list[str]] | None:
    """('run', [dept, run id]) or ('agent', [dept, run id, name]); None for anything else."""
    for prefix, kind, size in ((REF_RUN, "run", 2), (REF_AGENT, "agent", 3)):
        if isinstance(ref, str) and ref.startswith(prefix):
            parts = ref[len(prefix):].split("/")
            if len(parts) == size and all(parts):
                return kind, parts
    return None


@dataclass
class Note:
    """One note. `id` is its vault path (V5), `key` the lower-cased join key (the old module's M2: a case-insensitive disk). `source` says how the text is
    made: `file` (a listed file), `template` (a library version), `generic` (a packaged generic template), `pack` (a practice pack), `owner` (the owner's
    notes of one group) or `transcript`. `handle` is what that source needs to make the text (an absolute path or a record) and is never serialised."""

    id: str
    kind: str                                   # artifact | template | skill | note | transcript | file
    title: str
    mtime: int | None = None                    # None: listed but gone from disk (a struck row, never readable)
    size: int = 0
    dept: str | None = None
    run: str | None = None
    rel: str = ""                               # a run document: its path inside the run folder ("prd.md", "artifacts/plan.md")
    type: str | None = None                     # the artifact type (prd, hld, ...)
    agent: str | None = None                    # the latest writer ("W-3"), when the run recorded one
    agents: tuple[str, ...] = ()
    version: int | None = None
    artifact: str | None = None                 # template: the artifact type it is for
    section: str | None = None                  # template: the section it is for
    template_kind: str | None = None            # template: generic | specialised
    missing: bool = False
    source: str = "file"
    root: str = ""                              # the real folder a file note was listed from (V4: its real path must lie inside)
    handle: Any = field(default=None, repr=False)
    label: str = ""                             # what to SHOW: the title, plus `· <file name>` when another note of its run has the same title (the engine's documents all open with the product's name)
    type_label: str | None = None               # the artifact type's own name ("Website product requirements")
    origin: str | None = None                   # a library note's provenance (`library.py`): base | starter | agent are listed, mock | unverified | pack are hidden; None for every other note
    made_by: dict[str, str] | None = None       # a library note: the run (and workflow, date) that made it, as its meta.json says
    business: str | None = None                 # a template: the name of the business it was made for
    mock: bool = False                          # a template whose meta.json says `mock: true`
    fields: int | None = None                   # a template: how many fields its record lists (a generic: across its sections); None when the record lists none
    extends: str | None = None                  # a template: the id of the template it extends (`prd/goals@generic/1`), as its record says; None for a generic or a record without one
    reused: int = 0                             # a template: how many runs other than its maker used it (`library.reuse_counts`); 0 for a skill: no run records which skill it used
    used_runs: frozenset[str] = frozenset()      # a template: those runs' ids (`library.reuse_runs`), so a template's versions are counted once per run (D805)

    def __post_init__(self) -> None:
        if not self.label:
            self.label = self.title

    @property
    def key(self) -> str:
        return self.id.lower()

    @property
    def stem(self) -> str:
        base = self.id.rsplit("/", 1)[-1]
        return base[:-3] if base.lower().endswith(".md") else base


@dataclass
class Run:
    dept: str
    id: str
    title: str
    status: str = ""
    task_id: str | None = None
    created_at: int | None = None
    mtime: int | None = None
    dir: str = ""                               # the real run folder
    docs: list[Note] = field(default_factory=list)
    agents: list[str] = field(default_factory=list)       # the builders that wrote something ("W-2")
    on_disk: bool = True

    @property
    def ref(self) -> str:
        return run_ref(self.dept, self.id)


@dataclass
class Dept:
    ref: str
    name: str
    position: int = 0
    runs: list[Run] = field(default_factory=list)
    unfiled: list[Note] = field(default_factory=list)
    pack: str | None = None                     # the practice pack the team follows (a skill note id's pack id), when it picked one


@dataclass
class Relation:
    """One typed relation the data already holds (an edge nobody wrote in a body). `target_type` says what `target` is: `note` (a note id) or a typed ref
    (`run`, `agent`). `detail` carries what makes it specific (the sections a template served, the basis of a pack)."""

    source: str
    target: str
    target_type: str
    relation: str                               # produced_by | made_by | refs | extends | followed | transcript_of
    detail: dict[str, Any] = field(default_factory=dict)


@dataclass
class TranscriptGroup:
    dept: str
    run: str
    notes: list[Note] = field(default_factory=list)


@dataclass
class Corpus:
    depts: list[Dept] = field(default_factory=list)
    notes: dict[str, Note] = field(default_factory=dict)             # key (lower-cased id) -> note; the whole universe
    relations: list[Relation] = field(default_factory=list)
    templates: list[Note] = field(default_factory=list)
    skills: list[Note] = field(default_factory=list)
    owner: list[Note] = field(default_factory=list)
    transcripts: list[TranscriptGroup] = field(default_factory=list)
    truncated: bool = False                                          # documents or template versions were left out (a cap): what the tree's `truncated` says
    library_truncated: bool = False                                  # template versions were left out: the part of `truncated` the Library's own `truncated` says
    generated_at: int = 0

    def run(self, dept: str, run_id: str) -> Run | None:
        for d in self.depts:
            if d.ref == dept:
                for r in d.runs:
                    if r.id == run_id:
                        return r
        return None

    def dept(self, ref: str) -> Dept | None:
        return next((d for d in self.depts if d.ref == ref), None)

    def note(self, path: str) -> Note | None:
        return self.notes.get((path or "").lower())
