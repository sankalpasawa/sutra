"""`VaultService`: the reads behind `/api/vault/*`, the facade the routes call (design section 5). Read-only: it reads SQLite and the folders and writes nothing.

    tree      the department > run > document tree, with `unfiled`, `library`, `notes` and `transcripts`            (the old `/tree`)
    doc       one note: its text, its filing, its frontmatter and the first of its backlinks                         (the old `/doc`, now with the content)
    search    notes by title, then by body, newest first, with server-built plain-text snippets, paged             (the old `/search`)
    library   the templates or skills an agent made or that are built in, with their `origin`, paged; `template` and `skill` are one of them, whole
    resolve   a path, a `[[name]]`, a department or a run id to a TYPED target, collisions listed                    (the old `/resolve`)
    filing    where a note is filed: department, run, builder                                                        (the old `/charter`, re-pointed, DV2)
    links     a note's outgoing links and its backlinks, with the typed relations                                    (NEW)
    graph     the local graph of a note or the global graph                                                          (NEW)

The corpus and the link index are derived per request and kept for `cache_ttl` seconds as a read-through cache (DV4: a cache, never storage). Every refusal is the app's `AppError`: a missing, malformed or escaping path is the same plain `not_found` (the old module's rule: an escape attempt
learns nothing), and `details.kind` carries the old module's closed kinds (`not_found`, `mismatch` for a row the engine listed and the disk lacks).
"""
import os
import threading
import time
from collections.abc import Callable
from typing import Any

from sutra_app.engine.spec import is_run_id
from sutra_app.orchestrator.errors import AppError
from sutra_app.orchestrator.vault import graph as G
from sutra_app.orchestrator.vault import library as LIB
from sutra_app.orchestrator.vault import links as L
from sutra_app.orchestrator.vault import skill_detail as SD
from sutra_app.orchestrator.vault import sources
from sutra_app.orchestrator.vault import template_detail as TD
from sutra_app.orchestrator.vault.guards import valid_note_id
from sutra_app.orchestrator.vault.model import Corpus, Note, agent_ref, run_ref, split_ref
from sutra_app.orchestrator.vault.stats import StatCache
from sutra_app.orchestrator.vault.text import plain, quote_around, snippet, word_count
from sutra_app.orchestrator.vault.tree import build_tree, filing_of

__all__ = ["VaultService", "Snapshot", "SEARCH_DOC_CAP", "LINKED_FROM_CAP", "CACHE_TTL_S", "TRANSCRIPTS_SHOWN"]

SEARCH_DOC_CAP = 20
LINKED_FROM_CAP = 10                  # `doc.linked_from`; the whole list is `links.backlinks`
TRANSCRIPTS_SHOWN = 20                # the transcripts a run block of `links` lists
CACHE_TTL_S = 5.0                     # the old tree cache's backstop: an edit nobody signalled shows within this long

_FOLDED = StatCache(4096, max_cost=48_000_000, cost=len)          # `plain(text).lower()` of a file note, by its stat (the old text cache, one step further)


def _refuse(message: str, kind: str = "not_found", **details: Any) -> AppError:
    return AppError("not_found", message, {"kind": kind, **details})


def _violation(path: str, message: str) -> AppError:
    return AppError("validation", message, {"violations": [{"path": path, "code": "invalid", "message": message}]})


class Snapshot:
    """One derived state: a corpus, and the link index made from it the first time something asks for it. A request takes ONE snapshot and reads everything
    from it, so a cache that expires in the middle of a request cannot make its parts disagree."""

    def __init__(self, corpus: Corpus, today: str) -> None:
        self.corpus = corpus
        self.today = today
        self._index: L.LinkIndex | None = None
        self._resolver: L.Resolver | None = None
        self._lock = threading.Lock()

    @property
    def resolver(self) -> L.Resolver:
        """The names of the corpus, with no note body read: all `resolve` needs."""
        with self._lock:
            if self._resolver is None:
                self._resolver = L.Resolver(self.corpus)
            return self._resolver

    @property
    def index(self) -> L.LinkIndex:
        resolver = self.resolver
        with self._lock:
            if self._index is None:
                self._index = L.build_index(self.corpus, self.today, resolver)
            return self._index


class VaultService:
    def __init__(self, db: Any, data_dir: str | os.PathLike, *, projects_dir: str | os.PathLike | None = None, cache_ttl: float = CACHE_TTL_S, cap: int | None = None,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.db = db
        self.data_dir = data_dir
        self.projects_dir = projects_dir
        self.cap = cap
        self.cache_ttl = cache_ttl                                    # seconds a derived corpus is reused; 0 derives it on every call
        self._clock = clock
        self._lock = threading.Lock()
        self._built_at = -1e18
        self._snap: Snapshot | None = None

    # ---- the derived state
    @staticmethod
    def _today() -> str:
        return time.strftime("%Y-%m-%d")

    def snapshot(self) -> Snapshot:
        """The derived state, made afresh when the last one is older than `cache_ttl` (one build at a time: a second request waits for it, it does not repeat it)."""
        with self._lock:
            if self._snap is None or self._clock() - self._built_at > self.cache_ttl:
                today = self._today()
                self._snap = Snapshot(sources.build_corpus(self.db, self.data_dir, self.projects_dir, cap=self.cap, today=today), today)
                self._built_at = self._clock()
            return self._snap

    def corpus(self) -> Corpus:
        return self.snapshot().corpus

    def index(self) -> L.LinkIndex:
        return self.snapshot().index

    @staticmethod
    def _note(snap: Snapshot, path: Any) -> Note:
        """The note a client path names. Anything but a plain vault path, and any path the corpus does not hold, is the same plain refusal."""
        if not isinstance(path, str) or not path.strip():
            raise _refuse("path is required")
        rel = path.strip()
        if not valid_note_id(rel):
            raise _refuse(f"{rel[:200]} is not a document (.md only)")
        note = snap.corpus.note(rel)
        if note is None:
            raise _refuse(f"no document at {rel[:200]}")
        if note.missing:
            raise _refuse(f"This document is no longer there: {rel[:200]}", "mismatch", path=note.id)
        return note

    # ---- tree
    def tree(self) -> dict[str, Any]:
        """The whole tree (`tree.build_tree`)."""
        return build_tree(self.snapshot().corpus)

    # ---- doc
    def doc(self, path: Any) -> dict[str, Any]:
        snap = self.snapshot()
        note = self._note(snap, path)
        got = sources.read_note(note, snap.today)
        if got is None:
            raise _refuse(f"This document is no longer there: {note.id}", "mismatch", path=note.id)
        text, truncated = got
        corpus = snap.corpus
        size = note.size if note.source == "file" and note.size else len(text.encode("utf-8"))      # a generated note's size is its text's, not its source file's
        words = word_count(text)
        title = sources.rendered_title(note)
        frontmatter = {"kind": note.kind, "title": title, "department": note.dept, "run": note.run, "type": note.type, "agent": note.agent, "version": note.version,
                       "mtime": note.mtime, "bytes": size, "words": words, "artifact": note.artifact, "section": note.section, "template_kind": note.template_kind,
                       "label": note.label, "name": note.stem, "type_label": note.type_label}
        seen: dict[str, Note] = {}
        for edge in snap.index.into(note.id):
            src = corpus.note(edge.source)
            if src is not None and not src.missing:
                seen.setdefault(src.key, src)
        linked = sorted(seen.values(), key=lambda n: (-(n.mtime or 0), n.id))[:LINKED_FROM_CAP]
        return {"path": note.id, "title": title, "kind": note.kind, "filing": filing_of(corpus, note), "frontmatter": {k: v for k, v in frontmatter.items() if v is not None},
                "meta": {"mtime": note.mtime, "bytes": size, "words": words}, "content": text, "truncated": truncated,
                "linked_from": [{"path": n.id, "title": n.title, "label": n.label} for n in linked]}

    # ---- search
    @staticmethod
    def _folded(note: Note, today: str) -> str:
        def load(_path: str) -> str:
            got = sources.read_note(note, today)
            return plain(got[0]).lower() if got else ""
        return _FOLDED.get(note.handle, load, "") if note.source == "file" and note.handle else load("")

    def search(self, q: Any, offset: int = 0, limit: int = SEARCH_DOC_CAP) -> dict[str, Any]:
        """`documents` and `records` are each one page (the same `offset`, `limit`) of their ordered hits; `counts` are the whole numbers and `truncated` says more of either follow this page."""
        term = (q or "").strip() if isinstance(q, str) else ""
        if not term:
            return {"query": "", "documents": [], "records": [], "counts": {}, "truncated": False}
        snap = self.snapshot()
        corpus = snap.corpus
        tl = term.lower()
        body_term = plain(term).lower()                                  # the body is matched as plain text, so the words are too (`snake_case`, `C#`)
        title_hits: list[tuple[int, str, Note]] = []
        body_hits: list[tuple[int, str, Note]] = []
        for n in corpus.notes.values():
            if n.missing or n.kind not in sources.LINKABLE_KINDS or not LIB.in_vault(n):          # a built-in, a mock or an unproven library note is not a hit (it still opens by path)
                continue
            if tl in n.title.lower():
                title_hits.append((n.mtime or 0, n.id, n))
            elif body_term and body_term in self._folded(n, snap.today):
                body_hits.append((n.mtime or 0, n.id, n))
        ordered = [n for _, _, n in sorted(title_hits, key=lambda t: (-t[0], t[1]))] + [n for _, _, n in sorted(body_hits, key=lambda t: (-t[0], t[1]))]
        documents = []
        for n in ordered[offset:offset + limit]:
            got = sources.read_note(n, snap.today)
            in_title = tl in n.title.lower()
            filing = filing_of(corpus, n)
            documents.append({"path": n.id, "title": n.title, "label": n.label, "name": n.stem, "kind": n.kind, "mtime": n.mtime,
                              "filing": {"department": (filing["department"] or {}).get("name"), "run": (filing["run"] or {}).get("title")},
                              "snippet": snippet(n.title if in_title else (got[0] if got else ""), term if in_title else plain(term))})
        records: list[dict[str, Any]] = []
        for d in corpus.depts:
            matched = [w for w, v in (("name", d.name), ("ref", d.ref)) if tl in v.lower()]
            if matched:
                records.append({"kind": "department", "ref": d.ref, "title": d.name, "matched_on": matched})
            for r in d.runs:
                matched = [w for w, v in (("title", r.title), ("id", r.id)) if tl in v.lower()]
                if matched:
                    records.append({"kind": "run", "ref": r.ref, "title": r.title, "matched_on": matched})
        page = records[offset:offset + limit]
        return {"query": term, "documents": documents, "records": page, "counts": {"documents": len(ordered), "records": len(records)},
                "truncated": offset + len(documents) < len(ordered) or offset + len(page) < len(records)}

    # ---- library
    def library(self, kind: str = "template", origin: str | None = None, q: str = "", offset: int = 0, limit: int = LIB.PAGE_DEFAULT,
                standing: str | None = None) -> dict[str, Any]:
        """One page of the Library: the templates or the skills the server can prove an agent made, or that are built in (`library.py`). `origin` is the raw comma list, `standing` one of
        `library.STANDINGS`. A template's item also says what it is for and how its uses went (`template_detail.card_facts`)."""
        corpus = self.corpus()
        runs = TD.Runs(corpus)
        return LIB.library_page(corpus, kind, LIB.parse_origins(origin), q, offset, limit, lambda group: TD.card_facts(group, runs), standing)

    def template(self, entry: str, family: str | None = None) -> dict[str, Any]:
        """One template whole, for the Library's detail page (`template_detail.py`, D805). No listed template of that name and version: a 404."""
        got = TD.template_detail(self.corpus(), entry, family)
        if got is None:
            raise AppError("not_found", f"no template {(entry or '').strip()[:200]}")
        return got

    def skill(self, name: str) -> dict[str, Any]:
        """One workflow skill whole (`skill_detail.py`): its versions, its uses and its last test. No listed skill of that name: a 404."""
        got = SD.skill_detail(self.corpus(), (name or "").strip())
        if got is None:
            raise AppError("not_found", f"no skill {(name or '').strip()[:200]}")
        return got

    # ---- resolve
    def resolve(self, ref: Any, source: Any = None) -> dict[str, Any]:
        raw = (ref or "").strip() if isinstance(ref, str) else ""
        if not raw:
            raise _refuse("ref is required")
        snap = self.snapshot()
        corpus = snap.corpus
        typed = split_ref(raw)
        if typed is not None:                                           # a record is its typed ref (V5)
            kind, args = typed
            run = corpus.run(args[0], args[1])
            if run is None or (kind == "agent" and args[2] not in run.agents):
                raise _refuse(f"no {kind} {raw[:200]}")
            return {"target": {"type": "run", "dept": args[0], "id": args[1], "ref": run_ref(args[0], args[1])} if kind == "run"
                    else {"type": "agent", "dept": args[0], "run": args[1], "name": args[2], "ref": agent_ref(*args)}}
        text = L.bare_ref(raw).replace("\\", "/")
        src = corpus.note(source) if isinstance(source, str) else None
        if "/" in text or text.lower().endswith(".md"):
            want = (text if text.lower().endswith(".md") else text + ".md").lstrip("/")
            if not valid_note_id(want):
                raise _refuse("invalid document link")
            got = snap.resolver.resolve(raw, src)
            if got.target is not None:
                return {"target": {"type": "doc", "path": got.target.id}, **({"also": [{"type": "doc", "path": n.id} for n in got.also]} if got.also else {})}
            struck = corpus.note(want)
            if struck is not None and struck.missing:                   # the engine lists it and the disk lacks it: disk and index disagree
                raise _refuse(f"the run lists {want[:200]} but it is not on disk", "mismatch", path=struck.id)
            raise _refuse(f"no document at {want[:200]}")
        low = text.lower()
        for d in corpus.depts:
            if d.ref == low:
                return {"target": {"type": "department", "ref": d.ref, "name": d.name}}
        if is_run_id(text):
            for d in corpus.depts:
                for r in d.runs:
                    if r.id == text:
                        return {"target": {"type": "run", "dept": d.ref, "id": r.id, "ref": r.ref}}
        got = snap.resolver.resolve(raw, src)
        if got.target is None:
            raise _refuse(f"nothing named {text[:200]!r}")
        return {"target": {"type": "doc", "path": got.target.id}, **({"also": [{"type": "doc", "path": n.id} for n in got.also]} if got.also else {})}

    # ---- filing
    def filing(self, path: Any) -> dict[str, Any]:
        snap = self.snapshot()
        note = self._note(snap, path)
        return {"path": note.id, "title": note.title, "label": note.label, "name": note.stem, "kind": note.kind, "filing": filing_of(snap.corpus, note)}

    # ---- links
    @staticmethod
    def _hidden_relation(corpus: Corpus, edge: L.Edge, other: str) -> bool:
        """Whether a typed relation (`followed`, `extends`, `refs`) has a hidden note (`LIB.in_vault`) at its other end: it is no row of `links`, as it is no edge of the graph. A
        `[[wikilink]]` someone wrote is not a relation the data made up, and it still resolves to a hidden note, so it stays."""
        if edge.kind != "typed" or edge.target_type != "note":
            return False
        far = corpus.note(other)
        return far is not None and not LIB.in_vault(far)

    def links(self, path: Any) -> dict[str, Any]:
        snap = self.snapshot()
        note = self._note(snap, path)
        corpus, index = snap.corpus, snap.index
        out_edges = [e for e in index.out_of(note.id) if not self._hidden_relation(corpus, e, e.target)]
        in_edges = [e for e in index.into(note.id) if not self._hidden_relation(corpus, e, e.source)]
        outgoing = []
        for e in out_edges[:L.LINKS_CAP]:
            target = corpus.note(e.target) if e.target_type == "note" and e.resolved else None
            node = G.ref_node(corpus, e.target) if e.target_type != "note" else None
            row: dict[str, Any] = {"target": e.target, "type": e.target_type, "title": target.label if target is not None else (node["label"] if node else e.target),
                                   "kind": e.kind, "relation": e.relation, "resolved": e.resolved}
            if e.kind == "wikilink":
                row.update({"label": e.label, "heading": e.heading, "embed": e.embed})
                if e.also:
                    row["also"] = [{"type": "doc", "path": p} for p in e.also]
            if e.detail:
                row["detail"] = e.detail
            outgoing.append(row)
        backs = []
        for e in in_edges:
            src = corpus.note(e.source)
            if src is None or src.missing:
                continue
            quote = None
            if e.kind == "wikilink" and e.span is not None:
                got = sources.read_note(src, snap.today)
                if got:
                    quote = quote_around(got[0], e.span[0], e.span[1], e.label)
            backs.append((-(src.mtime or 0), src.id, {"source": src.id, "title": src.label, "kind": e.kind, "relation": e.relation, "dept": src.dept, "run": src.run,
                                                      "quote": quote, **({"detail": e.detail} if e.detail else {})}))
        backlinks = [row for _, _, row in sorted(backs, key=lambda t: (t[0], t[1]))][:L.LINKS_CAP]
        run = corpus.run(note.dept, note.run) if note.dept and note.run else None
        run_block = None
        if run is not None:
            transcripts = next((g.notes for g in corpus.transcripts if g.dept == run.dept and g.run == run.id), [])
            run_block = {"dept": run.dept, "id": run.id, "ref": run.ref, "title": run.title, "status": run.status, "task_id": run.task_id, "agents": list(run.agents),
                         "transcripts": [{"path": t.id, "title": t.title, "mtime": t.mtime} for t in transcripts[:TRANSCRIPTS_SHOWN]]}
        return {"path": note.id, "title": note.label, "outgoing": outgoing, "backlinks": backlinks, "run": run_block,
                "counts": {"outgoing": len(outgoing), "backlinks": len(backlinks)}, "truncated": len(out_edges) > L.LINKS_CAP or len(in_edges) > L.LINKS_CAP}

    # ---- graph
    def graph(self, path: Any = None, scope: str = "local", depth: int = 1, expand: str | None = None) -> dict[str, Any]:
        snap = self.snapshot()
        if scope == "global":
            return G.global_graph(snap.corpus, snap.index, expand or None)
        if scope != "local":
            raise AppError("validation", "scope must be local or global", {"violations": [{"path": "scope", "code": "enum", "message": "scope must be local or global"}]})
        note = self._note(snap, path)
        return G.local_graph(snap.corpus, snap.index, note.id, depth)
