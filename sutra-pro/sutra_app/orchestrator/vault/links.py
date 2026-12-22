"""`[[wikilinks]]`, the resolver and the link index with its backlinks: the only genuinely new logic of the Vault (design 4.2).

A note's OUTGOING links are the union of two things, and nothing is stored for either:

    explicit   `[[name]]`, `[[name|alias]]`, `[[name#heading]]` and `![[name]]` parsed from the body (a link inside a code fence or a code span is not one),
               each resolved by `Resolver` (the old `/resolve`, `WA:758-820`): a path resolves directly, a bare name resolves over the notes, newest wins
    typed      the relations `sources.py` found in the data (`produced_by`, `made_by`, `refs`, `extends`, `followed`, `transcript_of`)

A note's BACKLINKS are the exact inverse: every note whose outgoing links, of either kind, name it, with the words around the reference as a plain-text quote.
A reference that resolves to nothing is kept as an unresolved outgoing link (shown dimmed, as Obsidian shows it) and is in no backlink list and no graph.
"""
import posixpath
import re
from dataclasses import dataclass, field
from typing import Any

from sutra_app.orchestrator.vault import sources
from sutra_app.orchestrator.vault.model import Corpus, Note
from sutra_app.orchestrator.vault.stats import StatCache

__all__ = ["WikiLink", "Edge", "Resolution", "Resolver", "LinkIndex", "parse_wikilinks", "build_index", "RESOLVE_ALSO_CAP", "LINKS_CAP", "WIKILINKS_PER_NOTE"]

RESOLVE_ALSO_CAP = 5                  # bare-name collision losers listed (the old module's cap)
LINKS_CAP = 200                       # outgoing links or backlinks returned for one note
WIKILINKS_PER_NOTE = 500              # links read from one body

_LINK = re.compile(r"(!?)\[\[([^\[\]\n|#]{1,200}?)(?:#([^\[\]\n|]{0,200}))?(?:\|([^\[\]\n]{0,200}))?\]\]")
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
_INLINE_CODE = re.compile(r"(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)")
_NON_NEWLINE = re.compile(r"[^\n]")


@dataclass(frozen=True)
class WikiLink:
    """One `[[...]]` in a body: the target text as written (trimmed), its heading and alias, and where the whole link sits (offsets into the body)."""

    raw: str
    heading: str
    alias: str
    start: int
    end: int
    embed: bool = False
    whole: str = ""                    # the target and heading as written, `C# guide`: a title may hold a '#'

    @property
    def label(self) -> str:
        return self.alias or self.raw


def _blank(text: str) -> str:
    return _NON_NEWLINE.sub(" ", text)


def _mask_code(text: str) -> str:
    """The body with fenced blocks and inline code spans turned into spaces, offsets unchanged, so a `[[x]]` in code is not found."""
    out: list[str] = []
    fence: tuple[str, int] | None = None
    for line in text.splitlines(keepends=True):
        body = line.rstrip("\r\n")
        marker = _FENCE.match(body)
        if fence is None:
            if marker:
                fence = (marker.group(1)[0], len(marker.group(1)))
                out.append(_blank(line))
                continue
            out.append(line)
        else:
            if marker and marker.group(1)[0] == fence[0] and len(marker.group(1)) >= fence[1] and not body.strip()[len(marker.group(1)):].strip():
                fence = None
            out.append(_blank(line))
    return _INLINE_CODE.sub(lambda m: _blank(m.group(0)), "".join(out))


def parse_wikilinks(text: str) -> list[WikiLink]:
    """Every wikilink of a body, in order, outside code. An empty target is no link; at most `WIKILINKS_PER_NOTE` are read."""
    found: list[WikiLink] = []
    masked = _mask_code(text or "")
    for m in _LINK.finditer(masked):
        raw = m.group(2).strip()
        if not raw:
            continue
        found.append(WikiLink(raw=raw, heading=(m.group(3) or "").strip(), alias=(m.group(4) or "").strip(), start=m.start(), end=m.end(), embed=m.group(1) == "!",
                              whole=(m.group(2) + ("#" + m.group(3) if m.group(3) is not None else "")).strip()))
        if len(found) >= WIKILINKS_PER_NOTE:
            break
    return found


# ---- resolving ------------------------------------------------------------------------------------------------------------------------------

@dataclass
class Resolution:
    target: Note | None = None
    also: list[Note] = field(default_factory=list)


def bare_ref(ref: str) -> str:
    """`[[name|alias]]`, `name#heading` and `name|alias` all mean `name`."""
    text = (ref or "").strip()
    if text.startswith("![["):
        text = text[1:]
    if text.startswith("[[") and text.endswith("]]"):
        text = text[2:-2]
    return text.split("|", 1)[0].split("#", 1)[0].strip()


class Resolver:
    """Resolves a reference to a note over a corpus. A path (it has a '/' or ends `.md`) resolves exactly, then relative to the note it is written in, then by
    its trailing folders; a bare name resolves over file names, titles and display labels. Ties are broken the old way, the newest note first, with one addition that
    only matters inside a run: a note in the same run as the one that links, then the same department, comes before a newer one elsewhere."""

    def __init__(self, corpus: Corpus) -> None:
        self.notes = corpus.notes
        self.names: dict[str, dict[str, Note]] = {}
        self.suffixes: dict[str, dict[str, Note]] = {}
        for n in corpus.notes.values():
            if n.missing or n.kind not in sources.LINKABLE_KINDS:
                continue
            for name in {n.stem.lower(), n.title.lower(), n.label.lower()}:                 # the label too: a link written from what the reader sees (`Brew Lab · prd`) must resolve
                self.names.setdefault(name, {})[n.key] = n
            parts = n.key.split("/")
            for i in range(len(parts)):
                self.suffixes.setdefault("/".join(parts[i:]), {})[n.key] = n

    @staticmethod
    def _rank(found: dict[str, Note], source: Note | None) -> list[Note]:
        def key(n: Note) -> tuple:
            return (-(1 if source is not None and n.run and n.run == source.run else 0), -(1 if source is not None and n.dept and n.dept == source.dept else 0),
                    -(n.mtime or 0), n.id)
        return sorted(found.values(), key=key)

    def resolve(self, ref: str, source: Note | None = None) -> Resolution:
        whole = (ref or "").strip()
        whole = whole[2:-2] if whole.startswith("[[") and whole.endswith("]]") else whole
        whole = whole.split("|", 1)[0].strip()
        if "#" in whole:                                                 # a title may hold a '#' (`C# guide`): the whole text is tried as a name before it is split into name and heading
            got = self.by_name(whole, source)
            if got.target is not None:
                return got
        return self._resolve(bare_ref(ref), source)

    def by_name(self, text: str, source: Note | None) -> Resolution:
        found = self.names.get(text.lower())
        if not found:
            return Resolution()
        ranked = self._rank(found, source)
        return Resolution(ranked[0], ranked[1:1 + RESOLVE_ALSO_CAP])

    def _resolve(self, text: str, source: Note | None) -> Resolution:
        text = text.replace("\\", "/")
        while text.startswith("./"):
            text = text[2:]
        if not text or len(text) > 400:
            return Resolution()
        if "/" in text or text.lower().endswith(".md"):
            want = (text if text.lower().endswith(".md") else text + ".md").lstrip("/").lower()
            exact = self.notes.get(want)
            if exact is not None and not exact.missing:
                return Resolution(exact)
            if source is not None:
                near = self.notes.get(posixpath.normpath(posixpath.join(posixpath.dirname(source.id), want)).lower())
                if near is not None and not near.missing:
                    return Resolution(near)
            found = self.suffixes.get(want)
            if not found:
                return self.by_name(text, source)                        # `Q3/Q4 plan` is a title with a slash in it, not a path
        else:
            found = self.names.get(text.lower())
        if not found:
            return Resolution()
        ranked = self._rank(found, source)
        return Resolution(ranked[0], ranked[1:1 + RESOLVE_ALSO_CAP])


# ---- the index ------------------------------------------------------------------------------------------------------------------------------

@dataclass
class Edge:
    """One outgoing link. `target` is a note id (resolved), a typed ref (`run:...`, `agent:...`) or, unresolved, the text as written."""

    source: str
    target: str
    target_type: str                   # note | run | agent
    kind: str                          # wikilink | typed
    relation: str                      # wikilink | produced_by | made_by | refs | extends | followed | transcript_of
    resolved: bool = True
    label: str = ""                    # the alias, or the text as written
    heading: str = ""
    embed: bool = False
    span: tuple[int, int] | None = None
    also: tuple[str, ...] = ()
    detail: dict[str, Any] = field(default_factory=dict)


_PARSED = StatCache(16384)             # the wikilinks of a file, by its stat: an unchanged file is never parsed again


class LinkIndex:
    """Outgoing and incoming links of a corpus, derived in one pass. Notes whose text cannot be read contribute their typed links only."""

    def __init__(self, corpus: Corpus, today: str = "", resolver: Resolver | None = None) -> None:
        self.corpus = corpus
        self.resolver = resolver or Resolver(corpus)
        self.outgoing: dict[str, list[Edge]] = {}
        self.incoming: dict[str, list[Edge]] = {}          # note targets, by lower-cased id
        self.into_ref: dict[str, list[Edge]] = {}          # run and agent targets, by typed ref
        notes = corpus.notes
        for rel in corpus.relations:
            src = notes.get(rel.source.lower())
            if src is None or src.missing:
                continue
            if rel.target_type == "note":
                dst = notes.get(rel.target.lower())
                if dst is None or dst.missing or dst.key == src.key:
                    continue
                self._add(Edge(src.id, dst.id, "note", "typed", rel.relation, detail=dict(rel.detail)))
            else:
                self._add(Edge(src.id, rel.target, rel.target_type, "typed", rel.relation, detail=dict(rel.detail)))
        for note in notes.values():
            if note.missing or note.kind not in sources.LINKABLE_KINDS:
                continue
            for link in self._links_of(note, today):
                got = self.resolver.by_name(link.whole, note) if link.heading else Resolution()      # `[[C# guide]]` is a title with a '#', before it is `C` and a heading
                if got.target is None:
                    got = self.resolver.resolve(link.raw, note)
                if got.target is None:
                    self._add(Edge(note.id, link.raw, "note", "wikilink", "wikilink", resolved=False, label=link.label, heading=link.heading, embed=link.embed, span=(link.start, link.end)))
                elif got.target.key != note.key:
                    self._add(Edge(note.id, got.target.id, "note", "wikilink", "wikilink", label=link.label, heading=link.heading, embed=link.embed, span=(link.start, link.end),
                                   also=tuple(n.id for n in got.also)))

    @staticmethod
    def _links_of(note: Note, today: str) -> list[WikiLink]:
        if note.source == "file" and note.handle:
            def load(path: str) -> list[WikiLink]:
                text = sources.read_note(note, today)
                return parse_wikilinks(text[0]) if text else []
            return _PARSED.get(note.handle, load, [])
        text = sources.read_note(note, today)
        return parse_wikilinks(text[0]) if text else []

    def _add(self, edge: Edge) -> None:
        self.outgoing.setdefault(edge.source.lower(), []).append(edge)
        if edge.resolved:
            if edge.target_type == "note":
                self.incoming.setdefault(edge.target.lower(), []).append(edge)
            else:
                self.into_ref.setdefault(edge.target, []).append(edge)

    def out_of(self, path: str) -> list[Edge]:
        return self.outgoing.get((path or "").lower(), [])

    def into(self, path: str) -> list[Edge]:
        return self.incoming.get((path or "").lower(), [])


def build_index(corpus: Corpus, today: str = "", resolver: Resolver | None = None) -> LinkIndex:
    return LinkIndex(corpus, today, resolver)
