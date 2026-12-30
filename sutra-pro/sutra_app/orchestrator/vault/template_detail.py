"""One template, whole, for the Library's detail page (`GET /api/vault/template`, template-detail/1; D805). Read only.

Built from what is on disk already: each version's `spec.json` and `meta.json` in the library, and, for every run its `meta.used_by` names, that
run's `templates.json` (the routing decision: action, reason, version) and `workflows.json` (the workflow's name, its output file names and whether it
passed its checks). A workflow template (D861) has a record of its own kind: `workflow_template.py` reads it. Nothing else of a run is read, and nothing a run wrote is returned but names, ids, reasons, file names and check results.

Only listed versions (built in, or proven made by an agent: `library.LISTED`) are shown, as on the Library page. The page asks lazily, one template at
a time; the grid never asks for this."""
import json
import os
import re
from typing import Any

from sutra_app.orchestrator.vault import library as LIB
from sutra_app.orchestrator.vault import workflow_template as WT
from sutra_app.orchestrator.vault.model import Corpus, Note

__all__ = ["SCHEMA", "USES_MAX", "Runs", "card_facts", "parse_entry", "template_detail"]

SCHEMA = "template-detail/1"
USES_MAX = 300                       # the newest uses shown; `uses_total` says how many there are
_TEXT = 600
_FIELDS_MAX = 400
_ACTION = {"created": "created", "reused": "reused", "extended": "extended", "generic": "generic"}


def parse_entry(raw: str) -> tuple[str, int | None]:
    """`name@3` -> ("name", 3); a bare name or any other `@` -> (name, None), as the page's address writes it."""
    text = (raw or "").strip()[:300]
    head, sep, tail = text.rpartition("@")
    return (head, int(tail)) if sep and head and tail.isdigit() else (text, None)


def _read(path: str) -> Any:
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _clip(value: Any, n: int = _TEXT) -> str | None:
    return str(value).strip()[:n] if isinstance(value, (str, int, float)) and str(value).strip() else None


def _spec_meta(note: Note) -> tuple[dict, dict]:
    """(spec, meta) of a version; a packaged generic's note holds its generic.json path alone, and has no meta."""
    handle = note.handle if isinstance(note.handle, tuple) else (note.handle, None) if isinstance(note.handle, str) else ()
    spec = _read(handle[0]) if len(handle) > 0 and handle[0] else None
    meta = _read(handle[1]) if len(handle) > 1 and handle[1] and os.path.isfile(handle[1]) else None
    return (spec if isinstance(spec, dict) else {}), (meta if isinstance(meta, dict) else {})


def _sections(spec: dict) -> list[dict]:
    """A specialised version is one section; a packaged generic holds its sections in `templates`."""
    parts = spec.get("templates")
    return [p for p in parts if isinstance(p, dict)] if isinstance(parts, list) else [spec]


def _purpose(spec: dict, n: int) -> str | None:
    """What it is for in its own words; a packaged generic says it in its section."""
    return next((words for s in (spec, *_sections(spec)) if (words := _clip(s.get("description"), n))), None)


def _field_rows(section: dict) -> list[dict]:
    """The fields in order, an object's fields under the field that holds it (depth + 1), each object opened once per branch."""
    objects = {o.get("name"): o for o in section.get("objects") or [] if isinstance(o, dict)}
    out: list[dict] = []

    def walk(fields: list, depth: int, seen: frozenset) -> None:
        for f in fields or []:
            if not isinstance(f, dict) or len(out) >= _FIELDS_MAX:
                continue
            ftype = str(f.get("type") or "string")
            out.append({"name": _clip(f.get("name"), 80) or "field", "type": ftype[:80], "required": f.get("required") is True,
                        "description": _clip(f.get("description")), "allowed": [str(v)[:200] for v in f["enum"]][:100] if isinstance(f.get("enum"), list) else None,
                        "depth": depth})
            inner = ftype[5:-1] if ftype.startswith("list[") and ftype.endswith("]") else ftype
            obj = objects.get(inner)
            if obj is not None and inner not in seen:
                walk(obj.get("fields") or [], depth + 1, seen | {inner})
    walk(section.get("fields") or [], 0, frozenset())
    return out


def _rule_paths(r: dict) -> list[str]:
    out: list[str] = []
    for key in ("path", "anchor_path", "html_path"):
        v = r.get(key)
        out += [str(p)[:120] for p in (v if isinstance(v, list) else [v] if v else [])]
    return out


def _rules(spec: dict, generic_rules: list[dict]) -> list[dict]:
    """The rules the template's builder is held to: its generic's, then its own that the generic does not have (the engine joins them so). A rule's
    text is its name: the engine refuses a rule without "a name a reader can read" (`j2_template_lib.rule_problems`)."""
    out, seen = [], set()
    for origin, rules in (("generic", generic_rules), ("this template", [r for s in _sections(spec) for r in s.get("rules") or []])):
        for r in rules:
            if not isinstance(r, dict):
                continue
            key = _rule_key(r)
            if key in seen:
                continue
            seen.add(key)
            out.append({"text": _clip(r.get("name"), 400) or _clip(r.get("rule"), 80) or "a rule", "type": _clip(r.get("rule"), 40),
                        "fields": _rule_paths(r), "from": origin})
    return out


def _rule_key(r: dict) -> str:
    return str(r.get("name") or r.get("rule") or json.dumps(r, sort_keys=True))


def _generic(artifact: str | None, section: str | None) -> tuple[str | None, list[dict]]:
    """(the generic's name, its rules), read from the packaged generic.json of the artifact (the file the Library's built-in notes are made of); (None, [])
    when it has no section of that name. The vault imports no engine code that can write (test_vault_readonly), so the file is read, not the engine's model."""
    from sutra_app.orchestrator.vault.sources import GENERIC_DIR
    ok = bool(artifact) and "/" not in str(artifact) and ".." not in str(artifact)
    doc = _read(os.path.join(str(GENERIC_DIR), str(artifact), "generic.json")) if ok else None
    for t in (doc.get("templates") or []) if isinstance(doc, dict) else []:
        if isinstance(t, dict) and str(t.get("section") or "").lower() == str(section or "").lower():
            return _clip(t.get("name"), 200), [r for r in t.get("rules") or [] if isinstance(r, dict)]
    return None, []


def _shape(spec: dict) -> tuple[dict[str, tuple], set[str]]:
    """The fields of a version ({name: its allowed values, or ()}; an object's field as `Object.field`) and its rule names: what a version's
    changes are counted in."""
    fields: dict[str, tuple] = {}
    rules: set[str] = set()
    for s in _sections(spec):
        for f in s.get("fields") or []:
            if isinstance(f, dict):
                fields[str(f.get("name"))] = tuple(map(str, f.get("enum") or ()))
        for o in s.get("objects") or []:
            if isinstance(o, dict):
                for f in o.get("fields") or []:
                    if isinstance(f, dict):
                        fields[f"{o.get('name')}.{f.get('name')}"] = tuple(map(str, f.get("enum") or ()))
        rules |= {_rule_key(r) for r in s.get("rules") or [] if isinstance(r, dict)}
    return fields, rules


def _changes(prev: dict | None, cur: dict) -> dict | None:
    """What a version changed against the one before it: fields and rules added and removed, by name (as `j2_template_lib.additions` counts
    them), and the fields whose allowed values changed. All empty: the new version changed only its wording."""
    if prev is None:
        return None
    (pf, pr), (cf, cr) = _shape(prev), _shape(cur)
    return {"fields_added": sorted(set(cf) - set(pf)), "fields_removed": sorted(set(pf) - set(cf)), "rules_added": sorted(cr - pr),
            "rules_removed": sorted(pr - cr), "values_changed": sorted(k for k in set(cf) & set(pf) if cf[k] != pf[k])}


class Runs:
    """The runs the uses name, read once each per request: the run's team, and the two files a use row needs."""

    def __init__(self, corpus: Corpus) -> None:
        self.by_id = {r.id: (d.ref, r) for d in corpus.depts for r in d.runs}
        self.names = {r.id: d.name for d in corpus.depts for r in d.runs}
        self.cache: dict[str, tuple[list, list]] = {}

    def files(self, run_id: str) -> tuple[list, list]:
        if run_id not in self.cache:
            got = self.by_id.get(run_id)
            folder = got[1].dir if got and got[1].dir and os.path.isdir(got[1].dir) else None
            tj = _read(os.path.join(folder, "templates.json")) if folder else None
            wj = _read(os.path.join(folder, "workflows.json")) if folder else None
            self.cache[run_id] = ([d for d in (tj or {}).get("decisions") or [] if isinstance(d, dict)] if isinstance(tj, dict) else [],
                                  [w for w in wj if isinstance(w, dict)] if isinstance(wj, list) else [])
        return self.cache[run_id]

    def output(self, run_id: str, name: str) -> dict:
        got = self.by_id.get(run_id)
        folder = os.path.realpath(got[1].dir) if got and got[1].dir else ""
        exists = False
        for rel in (name, os.path.join("out", name), os.path.join("site", name)):
            path = os.path.realpath(os.path.join(folder, rel)) if folder else ""
            if path.startswith(folder + os.sep) and os.path.isfile(path):
                exists = True
                break
        return {"name": name[:300], "exists": exists}


def _checks(w: dict | None) -> str:
    if not w:
        return "not recorded"
    if w.get("status") == "failed" or w.get("checks_failed"):
        return "failed"
    return "passed" if w.get("status") == "done" else "not finished"


def _choice(dec: dict | None) -> dict:
    """D819 (P298): who chose the template for this use (Adaptation, or code when the library had no card), the picks code refused and
    why, and how each required field of the picked template fit (a need field, or the fact words that let it through). {} for a use
    from before D819, so its row is as it was."""
    by = (dec or {}).get("chosen_by")
    if by not in ("adaptation", "code"):
        return {}
    refused = [{"template": _clip(r.get("template"), 300), "why": _clip(r.get("why"), 600)}
               for r in (dec.get("pick_rejected") or [])[:10] if isinstance(r, dict)]
    fits = [{"field": _clip(f.get("field"), 80), "by": f.get("by") if f.get("by") in ("need field", "cited fact", "declared output") else "fact word",
             "words": [str(w)[:80] for w in f.get("words") or []][:10],
             **({"fact": _clip(f.get("fact"), 300)} if f.get("by") == "cited fact" else {}),
             **({"output": _clip(f.get("output"), 300)} if f.get("by") == "declared output" else {})}
            for f in (dec.get("shape_fit") or [])[:25] if isinstance(f, dict)]
    return {"chosen_by": by, "pick_rejected": refused, "shape_fit": fits}


def _use_rows(name: str, family: list[Note], runs: Runs) -> list[dict]:
    rows = []
    for note in family:
        _, meta = _spec_meta(note)
        for use in meta.get("used_by") or []:
            if not isinstance(use, dict) or not _clip(use.get("run"), 200):
                continue
            rid, wid = str(use["run"])[:200], _clip(use.get("workflow"), 80)
            decisions, workflows = runs.files(rid)
            dec = next((d for d in reversed(decisions) if d.get("workflow") == wid and str(d.get("template") or "").lower() == name.lower()
                        and d.get("version") == note.version), None) \
                or next((d for d in reversed(decisions) if d.get("workflow") == wid and str(d.get("template") or "").lower() == name.lower()), None)
            w = next((x for x in workflows if x.get("id") == wid), None)
            team = runs.by_id.get(rid, (None, None))[0]
            maker = str((note.made_by or {}).get("run") or "")
            rows.append({"run": rid, "team": team, "made_here": bool(maker) and rid == maker, "date": _clip((dec or {}).get("t"), 40) or LIB.run_date(rid), "workflow": wid,
                         "workflow_name": _clip((w or {}).get("name"), 200), "action": _ACTION.get(str((dec or use).get("action") or ""), "not recorded"),
                         "reason": _clip((dec or {}).get("reason"), 2000), "version": note.version,
                         "too_few_facts": (dec or {}).get("too_few_facts") if isinstance((dec or {}).get("too_few_facts"), dict) else None,
                         "outputs": [runs.output(rid, str(o)) for o in ((w or {}).get("outputs") or [])[:20] if isinstance(o, str)] if team else [],
                         "checks": _checks(w), **_choice(dec)})
    rows.sort(key=lambda r: (r["date"] or "", r["run"], r["workflow"] or ""), reverse=True)
    return rows


_BY_CODE = re.compile(r"\bthe generic\b", re.I)      # a description that code put together from the names of its types


def card_facts(group: list[Note], runs: Runs) -> dict:
    """What a card says beyond its own record: what the template is for, and how the workflows that used it went (the runs that made it left out, as in
    `summary.uses`). `checked` counts those that ended: one that was never finished says nothing about the template. `group` is newest first.
    `about` is a sentence that somebody wrote about it, or None; `made_in` is the project whose run made it, which a row can say in its place."""
    made_in = runs.names.get(str((group[0].made_by or {}).get("run") or ""))
    if group[0].template_kind == WT.KIND:
        return {**WT.facts(group[0]), "made_in": made_in}
    spec, meta = _spec_meta(group[0])
    ended = []
    for note in group:
        maker = str((note.made_by or {}).get("run") or "")
        for use in (_spec_meta(note)[1] if note is not group[0] else meta).get("used_by") or []:
            if not isinstance(use, dict) or not _clip(use.get("run"), 200) or str(use["run"]) == maker:
                continue
            _, workflows = runs.files(str(use["run"])[:200])
            ended.append(_checks(next((w for w in workflows if w.get("id") == use.get("workflow")), None)))
    passed = ended.count("passed")
    purpose = _purpose(spec, 300)
    about = _clip(meta.get("use_when"), 300) or (None if purpose and _BY_CODE.search(purpose) else purpose)
    return {"about": about, "made_in": made_in, "uses": len(ended), "passed": passed, "checked": passed + ended.count("failed")}


def template_detail(corpus: Corpus, entry: str, family: str | None = None) -> dict | None:
    """The template `entry` names (`name@N`, or the bare name for its newest version), whole; None when no listed template has that name or version.
    `family` (a card's `family`, `library/<artifact>/<section>/<slug>`) picks one template when two templates of other sections share a name; without
    it the one with the newest version is taken, and `same_name` lists the others."""
    name, version = parse_entry(entry)
    if not name:
        return None
    listed = [n for n in corpus.templates if n.origin in LIB.LISTED and n.title.lower() == name.lower()]
    families: dict[str, list[Note]] = {}
    for n in listed:
        families.setdefault(LIB.family_of(n), []).append(n)
    if not families:
        return None
    if family and family in families:
        key = family
    else:
        key = max(families, key=lambda k: (max(n.mtime or 0 for n in families[k]), k))
    group = sorted(families[key], key=lambda n: n.version or 0)
    runs = Runs(corpus)
    same_name = sorted(k for k in families if k != key)
    if group[-1].template_kind == WT.KIND:                     # one note for all of its versions
        note, got = group[-1], WT.whole(group[-1], version, runs)
        return {"schema": SCHEMA, "name": note.title, "path": note.id, "family": key, "artifact": note.artifact, "type_label": note.type_label, "section": note.section,
                "kind": WT.KIND, "origin": note.origin, "business": None, "role": None, "built_on": None, **got, "uses": got["uses"][:USES_MAX],
                "uses_total": len(got["uses"]), "same_name": same_name} if got else None
    note = next((n for n in group if n.version == version), None) if version is not None else group[-1]
    if note is None:
        return None
    spec, meta = _spec_meta(note)
    sections = _sections(spec)
    gname, grules = _generic(note.artifact, note.section) if note.template_kind == "specialised" else (None, [])
    generic_note = next((g for g in corpus.templates if g.origin == LIB.BASE and g.artifact == note.artifact), None) if note.template_kind == "specialised" else None
    fields = [dict(r, section=_clip(s.get("section"), 80)) for s in sections for r in _field_rows(s)]
    rules = _rules(spec, grules)
    versions, prev = [], None
    for v in group:
        vs, vm = _spec_meta(v)
        versions.append({"version": v.version, "path": v.id, "origin": v.origin, "created": _clip(vm.get("created"), 40) or (v.made_by or {}).get("date"),
                         "made_by": v.made_by, "changes": _changes(prev, vs)})
        prev = vs
    uses = _use_rows(note.title, group, runs)
    # "used" means what the Library's card counts (reuse_runs): a run other than the one that made the version it used
    other = [u for u in uses if not u["made_here"]]
    days = [u["date"][:10] for u in other if u["date"]]
    maker = note.made_by
    return {"schema": SCHEMA, "name": note.title, "path": note.id, "family": key, "artifact": note.artifact, "type_label": note.type_label,
            "section": note.section, "kind": note.template_kind, "origin": note.origin, "version": note.version, "latest": group[-1].version,
            "business": note.business, "description": _purpose(spec, 1000),
            "use_when": _clip(meta.get("use_when"), 300), "role": _clip(meta.get("role"), 300),      # D819 (P298): the card Adaptation reads
            "built_on": ({"id": note.extends, "name": gname, "entry": generic_note.title if generic_note else None} if note.extends else None),
            "maker": ({"run": maker.get("run"), "workflow": maker.get("workflow"), "date": maker.get("date") or _clip(meta.get("created"), 40),
                       "team": runs.by_id.get(maker.get("run") or "", (None, None))[0]} if maker else None),
            "summary": {"fields": sum(1 for f in fields if f["depth"] == 0), "rules": len(rules), "uses": len(other),
                        "runs": len({u["run"] for u in other}), "last_used": max(days) if days else None},
            "fields": fields, "rules": rules, "versions": versions[::-1], "uses": uses[:USES_MAX], "uses_total": len(uses),
            "same_name": same_name}
