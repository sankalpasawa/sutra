"""Library provenance: which template or skill the Vault may show, and the paged list behind `GET /api/vault/library`. Pure functions of the data they are given: no I/O.

The owner's rule: an item is shown only if the server can PROVE an agent wrote it, or it is a built-in. Every library note is classified once, when the corpus is built, into
an `origin`:

    base         a packaged generic template (`engine/templates/<artifact>/generic.json`)                                  listed, "Built-in"
    starter      a data-dir version that EQUALS a shipped seed version: same `artifact/section_slug/slug/vN` AND the same
                 `meta.sha` (a version with no stamp cannot be shown to equal it: it is judged by its maker)               listed, "Built-in example"
    agent        a version that is not the seed's and whose `meta.made_by.run` names the run that made it, and not mock       listed, "Made by agents"
    mock         `meta.mock` is true (the seed's demo versions)                                                              hidden, counted
    unverified   not the seed's and no `made_by.run`: nothing proves an agent wrote it                                       hidden, counted
    pack         a packaged practice pack: a pick for a team's standing rules, not agent output                              hidden

Only an `agent` item names its maker (`made_by`): a built-in example is made by nobody on this machine, so its seed's `made_by` is dropped (None), as a mock's and an unverified one's never show.

Hidden notes stay in the corpus: they are still readable by path and `[[name]]` still resolves to them (the over-filtering guard). The LISTS (the Vault tree, the Vault search, the
Library page) and the Vault GRAPH (and the typed relations of `links`) leave them out, all through `in_vault`. Anything that cannot be proven is `unverified`, never guessed visible.
"""
from collections.abc import Callable, Iterable, Mapping
from typing import Any

from sutra_app.orchestrator.errors import AppError
from sutra_app.orchestrator.vault.model import Corpus, Note

__all__ = ["BASE", "STARTER", "AGENT", "MOCK", "UNVERIFIED", "PACK", "VERSION", "LISTED", "RULES_SHOWN", "PAGE_DEFAULT", "PAGE_MAX", "SeedKey", "seed_rows", "classify_version", "in_vault",
           "STANDINGS", "standing_of", "parse_origins", "library_page", "skill_item", "field_count", "extends_of", "recorded_runs", "reuse_counts", "reuse_runs", "family_of", "run_date"]

BASE, STARTER, AGENT = "base", "starter", "agent"
MOCK, UNVERIFIED, PACK = "mock", "unverified", "pack"
VERSION = "version"                                              # D679: an earlier version of a workflow skill: opened by its path, never listed or counted
LISTED = (BASE, STARTER, AGENT)                                  # what the Library may show; the others are counted, never listed
_RANK = {BASE: 0, AGENT: 1, STARTER: 2}                          # built-ins first, then what an agent made here, then the shipped examples
RULES_SHOWN = 12                                                 # the rules of a skill an item carries; `rule_count` is the whole number
STANDINGS = ("proven", "provisional", "dropped")
PAGE_DEFAULT = 24
PAGE_MAX = 100
_TEXT_MAX = 200
_NEED_MAX = 400
_SKILL_TEXT_MAX = 1024                                           # a workflow skill's description says when to use it: shown whole (the engine's lint holds it to this length)

SeedKey = tuple[str, str, str, int]                              # (artifact, section slug, slug, version)


def _text(value: Any) -> str | None:
    return value.strip()[:_TEXT_MAX] if isinstance(value, str) and value.strip() else None


def _need(value: Any) -> str | None:
    """The need a skill was written for. The engine keeps its first 400 letters (`wf_skills.py`), so one of that length ends at a word, with "…"."""
    said = value.strip()[:_NEED_MAX] if isinstance(value, str) else ""
    return (said if len(said) < _NEED_MAX else said[:said.rfind(" ")] + "…") or None


def seed_rows(doc: Any) -> dict[SeedKey, tuple[str | None, bool]]:
    """`{(artifact, section_slug, slug, version): (sha, mock)}` of the shipped seed library's `index.json`. A row that is not a plain record is skipped."""
    out: dict[SeedKey, tuple[str | None, bool]] = {}
    for entry in (doc.get("templates") if isinstance(doc, dict) and isinstance(doc.get("templates"), list) else []):
        if not isinstance(entry, dict):
            continue
        artifact, section, slug = (_text(entry.get(k)) for k in ("artifact", "section_slug", "slug"))
        for row in (entry.get("versions") if isinstance(entry.get("versions"), list) else []):
            version = row.get("version") if isinstance(row, dict) else None
            if artifact and section and slug and isinstance(version, int) and not isinstance(version, bool):
                sha = row.get("sha")
                out[(artifact, section, slug, version)] = (sha if isinstance(sha, str) and sha else None, row.get("mock") is True)
    return out


def made_by_of(meta: Any) -> dict[str, str] | None:
    """`{run, workflow?, date?}` from a meta.json's `made_by`; None unless it names the run (a record with no run proves nothing)."""
    raw = meta.get("made_by") if isinstance(meta, dict) else None
    run = _text(raw.get("run")) if isinstance(raw, dict) else None
    if run is None:
        return None
    out = {"run": run}
    for key in ("workflow", "date"):
        value = _text(raw.get(key))
        if value:
            out[key] = value
    return out


def classify_version(key: SeedKey, meta: Any, seed: Mapping[SeedKey, tuple[str | None, bool]]) -> tuple[str, dict[str, str] | None, bool]:
    """`(origin, made_by, mock)` of one library version: `key` is its folder (`artifact, section slug, slug, version`), `meta` its parsed meta.json (None when it has none)
    and `seed` the shipped rows. The checks run in this order and the first that holds decides: mock, equals the seed, made by a run here, otherwise unverified."""
    made_by = made_by_of(meta)
    seeded = seed.get(key)
    sha = meta.get("sha") if isinstance(meta, dict) else None
    equals_seed = seeded is not None and sha is not None and sha == seeded[0]       # the same key AND the same stamped content (D538); no stamp proves nothing, so it falls to its maker
    if (isinstance(meta, dict) and meta.get("mock") is True) or (equals_seed and seeded is not None and seeded[1]):
        return MOCK, made_by, True
    if equals_seed:
        return STARTER, None, False                                                     # the seed's own `made_by` names a run on the author's machine: nobody made a built-in example here
    return (AGENT if made_by is not None else UNVERIFIED), made_by, False


def business_of(meta: Any) -> str | None:
    raw = meta.get("business") if isinstance(meta, dict) else None
    return _text(raw.get("name")) if isinstance(raw, dict) else None


def in_vault(note: Note) -> bool:
    """Whether the Vault's lists (tree, search) show a note. A library note is shown only when an agent made it; every other note has no origin and is shown."""
    return note.origin is None or note.origin == AGENT


def parse_origins(raw: str | None) -> tuple[str, ...]:
    """The `origin` query: a comma list of `base,starter,agent`; empty is all three. An unknown or empty token is a 422, never ignored."""
    text = (raw or "").strip()
    if not text:
        return LISTED
    tokens = [t.strip().lower() for t in text.split(",")]
    bad = [t for t in tokens if t not in LISTED]
    if bad:
        raise AppError("validation", "origin must be a comma list of base, starter, agent",
                       {"violations": [{"path": "origin", "code": "enum", "message": f"{(bad[0] or '(empty)')[:40]!r} is not one of base, starter, agent"}]})
    return tuple(o for o in LISTED if o in tokens)


def field_count(spec: Any) -> int | None:
    """How many fields a template's record lists: its own `fields` for a version, the sum over its `templates` (the sections) for a packaged generic. None when the record
    has neither list: an unknown count is not a zero."""
    if not isinstance(spec, dict):
        return None
    own = spec.get("fields")
    if isinstance(own, list):
        return sum(1 for f in own if isinstance(f, dict))
    sections = spec.get("templates")
    if isinstance(sections, list):
        return sum(sum(1 for f in t["fields"] if isinstance(f, dict)) for t in sections if isinstance(t, dict) and isinstance(t.get("fields"), list))
    return None


def extends_of(spec: Any) -> str | None:
    """The id of the template a version extends (`prd/goals@generic/1`), exactly as its record writes it; None when it names none."""
    return _text(spec.get("extends")) if isinstance(spec, dict) else None


def recorded_runs(meta: Any, origin: str | None) -> frozenset[str]:
    """The runs the library's own record (`meta.used_by`) says used a version, other than the one that created it. Only a version made here keeps a record that is about this
    machine: a built-in example's list names runs of the machine that shipped it, so it counts none."""
    used = meta.get("used_by") if isinstance(meta, dict) and origin == AGENT else None
    out: set[str] = set()
    for entry in (used if isinstance(used, list) else []):
        run = _text(entry.get("run")) if isinstance(entry, dict) else None
        if run and _text(entry.get("action")) != "created":
            out.add(run)
    return frozenset(out)


def reuse_counts(corpus: Corpus, recorded: Mapping[str, Iterable[str]] | None = None) -> dict[str, int]:
    """`{note id: how many distinct runs used it}`: the sizes of `reuse_runs`."""
    return {nid: len(runs) for nid, runs in reuse_runs(corpus, recorded).items()}


def reuse_runs(corpus: Corpus, recorded: Mapping[str, Iterable[str]] | None = None) -> dict[str, frozenset[str]]:
    """`{note id: the distinct runs that used it}` for every template a run points at. A run counts once however many of its documents followed the template, and
    the run that made a template never counts as reusing it. Two records are read and joined by run id: the typed `extends` relations of the corpus (a document of a run
    followed the template: its `templates.json`) and `recorded`, the runs each version's own `meta.used_by` names (`recorded_runs`). `followed` is not read: it is the
    practice pack a team follows NOW, and no run records which pack it used. The corpus's relations are already bounded by its cap, so this is one pass over them: it
    is made once, when the corpus is built, never per request."""
    runs: dict[str, set[str]] = {nid: set(r) for nid, r in (recorded or {}).items()}
    for rel in corpus.relations:
        if rel.relation != "extends" or rel.target_type != "note":
            continue
        source, target = corpus.notes.get(rel.source.lower()), corpus.notes.get(rel.target.lower())
        if source is None or target is None or not source.run or target.kind != "template":
            continue                                                                      # a template that extends its generic has no run: that is lineage, not use
        runs.setdefault(target.id, set()).add(source.run)
    out: dict[str, frozenset[str]] = {}
    for nid, used in runs.items():
        note = corpus.notes.get(nid.lower())
        maker = note.made_by.get("run") if note is not None and note.made_by else None
        out[nid] = frozenset(used - {maker} if maker else used)
    return out


def _rules(note: Note) -> list[dict[str, str]]:
    return [{"function": str(getattr(r, "function", "")), "tag": str(getattr(r, "tag", "")), "text": str(getattr(r, "text", ""))} for r in (getattr(note.handle, "lines", ()) or ())]


def _item(note: Note, kind: str) -> dict[str, Any]:
    base: dict[str, Any] = {"path": note.id, "title": note.title, "name": note.stem, "kind": kind, "origin": note.origin, "made_by": note.made_by, "mtime": note.mtime,
                            "reused": note.reused}
    if kind == "skill":
        rules = _rules(note)
        return {**base, "version": note.version, "rules": rules[:RULES_SHOWN], "rule_count": len(rules), "functions": sorted({r["function"] for r in rules if r["function"]}),
                **_workflow_skill(note)}
    return {**base, "artifact": note.artifact, "type_label": note.type_label, "section": note.section, "version": note.version, "template_kind": note.template_kind,
            "business": note.business, "fields": note.fields, "extends": note.extends}


def skill_item(note: Note) -> dict[str, Any]:
    """One skill as a list shows it."""
    return _item(note, "skill")


def _workflow_skill(note: Note) -> dict[str, Any]:
    """What a workflow skill (D679, `engine/wf_skills.py`) adds to its item: when to use it, whether it is on trial or proven, and its record. {} for any other skill."""
    view = note.handle[1] if note.source == "skill" and isinstance(note.handle, tuple) and len(note.handle) == 2 and isinstance(note.handle[1], dict) else None
    if view is None:
        return {}
    source = view.get("source") if isinstance(view.get("source"), dict) else {}
    return {"description": str(view.get("description") or "").strip()[:_SKILL_TEXT_MAX], "status": view.get("status"), "used": int(view.get("used") or 0), "passed": int(view.get("passed") or 0),
            "ready": view.get("ready") is True, "from": source.get("kind") if source.get("kind") in ("written", "internet", "rewrite") else None,
            "from_source": _text(source.get("source")) if source.get("kind") == "internet" else None,
            "need": _need(source.get("need")) if source.get("kind") == "written" else None,      # the need it was written for, in the planner's own words
            "test_command": str(view["test_command"])[:_SKILL_TEXT_MAX] if view.get("ready") is True and isinstance(view.get("test_command"), str) else None,
            "waiting": str(view["waiting"])[:_SKILL_TEXT_MAX] if view.get("status") == "provisional" and isinstance(view.get("waiting"), str) else None,
            "last_used": view.get("last_used"), "version_used": int(view.get("version_used") or 0), "version_passed": int(view.get("version_passed") or 0),
            "replay_version": view.get("replay_version") if view.get("ready") is True else None,
            "replay_workflow": view.get("replay_workflow") if view.get("ready") is True else None,
            "test_shell": _text(view.get("test_shell")) if view.get("ready") is True else None,
            "why": _text(view.get("why")) if view.get("status") == "dropped" else None}


def standing_of(note: Note) -> str:
    """Where a skill stands: `provisional`, `proven` or `dropped`; `rules` for the practice an agent wrote as rules, which has no trial."""
    status = _workflow_skill(note).get("status")
    return status if status in STANDINGS else "rules"


def _sort_key(note: Note) -> tuple[int, str, str, str]:
    return (_RANK.get(note.origin or "", len(_RANK)), (note.type_label or note.artifact or "").lower(), note.title.lower(), note.id)


def _matches(note: Note, needle: str, kind: str) -> bool:
    fields: Iterable[str] = (note.title, note.artifact or "", note.type_label or "", note.section or "")
    if kind == "skill":
        made = note.made_by or {}      # a workflow skill is also found by the run and the workflow that made it
        fields = [*fields, *(r["text"] for r in _rules(note)), str(_workflow_skill(note).get("description") or ""), str(made.get("run") or ""), str(made.get("workflow") or "")]
    return any(needle in f.lower() for f in fields)


def family_of(note: Note) -> str:
    """The template a library version belongs to: its folder without the version (`library/goal/work/<slug>`). A packaged generic is a family of its own."""
    head, _, last = note.id.rpartition("/")
    return head if note.source == "template" and head and last.startswith("v") else note.id


def run_date(run_id: str) -> str | None:
    """The day a run started, from its id (`j2-20261221-083022-ca1f` -> `2026-12-21`); None for an id of another shape."""
    parts = str(run_id or "").split("-")
    day = parts[1] if len(parts) > 2 and parts[0] == "j2" else ""
    return f"{day[:4]}-{day[4:6]}-{day[6:8]}" if len(day) == 8 and day.isdigit() else None


def _families(shown: list[Note]) -> list[list[Note]]:
    """D805: the versions shown, one list per template (newest version first): the template used last stands first, one that no run used after them, in the order of its
    newest version (`_sort_key`)."""
    groups: dict[str, list[Note]] = {}
    for n in shown:
        groups.setdefault(family_of(n), []).append(n)
    out = [sorted(g, key=lambda n: (-(n.version or 0), n.id)) for g in groups.values()]
    return sorted(sorted(out, key=lambda g: _sort_key(g[0])), key=_last_used, reverse=True)


def _last_used(group: list[Note]) -> str:
    """The newest run that used any of its versions, by the time in the run's id; '' when none did."""
    return max((r for n in group for r in n.used_runs if run_date(r)), default="")


def _card(group: list[Note]) -> dict[str, Any]:
    """D805: one card for a template: its newest version shown, every version shown under it, and its use counted once per run across all of them."""
    top = group[0]
    runs = frozenset().union(*(n.used_runs for n in group))
    days = [d for d in (run_date(r) for r in runs) if d]
    return {**_item(top, "template"), "family": family_of(top), "version_count": len(group), "used_runs": len(runs), "last_used": max(days) if days else None,
            "versions": [{"version": n.version, "path": n.id, "origin": n.origin, "made_by": n.made_by, "mtime": n.mtime, "reused": n.reused} for n in group]}


def library_page(corpus: Corpus, kind: str, origins: Iterable[str] = LISTED, q: str = "", offset: int = 0, limit: int = PAGE_DEFAULT,
                 card: Callable[[list[Note]], dict[str, Any]] | None = None, standing: str | None = None) -> dict[str, Any]:
    """One page of the Library. `kind` is `template` or `skill`; `origins` narrows templates (a skill is listed only when an agent made it, so it has no choice to make),
    `standing` narrows skills. `card` adds what has to be read from disk to the templates of the asked page, and to no other.
    `total` is after `origins` and `q`; `counts` ignore both and say what the whole library holds, hidden items included; `truncated` says template versions beyond the
    listing cap were left out (so `counts` and `total` are short of what is on disk). The order is total and stable: the templates used last come first (`_last_used`), then
    origin rank (`base`, `agent`, `starter`), artifact label, title, path, so pages never overlap or skip.
    D805: templates are one item per TEMPLATE, not per version (`_card`: its newest version shown, `versions` lists every one shown), and `total` and `counts` count
    templates: a template with versions of two origins (a built-in example an agent extended) counts once in each origin's count and once in `all`."""
    pool = corpus.skills if kind == "skill" else corpus.templates
    slots = {BASE: "base", STARTER: "starter", AGENT: "agent", MOCK: "hidden_mock", UNVERIFIED: "unverified"}
    counts = {"base": 0, "starter": 0, "agent": 0, "hidden_mock": 0, "unverified": 0}
    if kind == "skill":
        for n in pool:
            if slots.get(n.origin or ""):
                counts[slots[n.origin or ""]] += 1
        counts.update({s: sum(1 for n in pool if n.origin == AGENT and standing_of(n) == s) for s in STANDINGS})
    else:
        seen: dict[str, set[str]] = {s: set() for s in counts}
        for n in pool:
            if slots.get(n.origin or ""):
                seen[slots[n.origin or ""]].add(family_of(n))
        counts = {s: len(f) for s, f in seen.items()}
        counts["all"] = len({family_of(n) for n in pool if n.origin in LISTED})
    wanted = {AGENT} if kind == "skill" else set(origins)
    needle = (q or "").strip().lower()
    shown = sorted((n for n in pool if n.origin in wanted and (not needle or _matches(n, needle, kind)) and (kind != "skill" or not standing or standing_of(n) == standing)), key=_sort_key)
    if kind == "template":
        cards = _families(shown)
        return {"kind": kind, "items": [{**_card(g), **(card(g) if card else {})} for g in cards[offset:offset + limit]], "total": len(cards), "offset": offset, "limit": limit, "counts": counts,
                "truncated": corpus.library_truncated}
    return {"kind": kind, "items": [_item(n, kind) for n in shown[offset:offset + limit]], "total": len(shown), "offset": offset, "limit": limit, "counts": counts,
            "truncated": corpus.library_truncated}
