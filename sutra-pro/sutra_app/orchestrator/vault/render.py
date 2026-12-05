"""Markdown of the notes the Vault makes itself: a template as a readable card, a generic template, a practice pack (a skill) and the owner's notes.

Pure functions of the data they are given. The words are the data's own: nothing is invented, nothing is written back. A table cell never carries a `|` or a
line break (the cell is the one place model-made text could break the table), and every cell is bounded.
"""
from collections.abc import Mapping, Sequence
from typing import Any

from sutra_app.orchestrator.vault.library import STARTER

__all__ = ["render_template", "render_generic", "render_pack", "render_owner", "cell", "prose"]

CELL_MAX = 240
FUNCTION_ORDER = ("identity", "adaptation", "priority", "coordination", "audit")


def cell(value: Any) -> str:
    """One table cell: text on one line, `|` escaped, bounded."""
    text = " ".join(str(value if value is not None else "").split()).replace("|", "\\|")
    return text if len(text) <= CELL_MAX else text[:CELL_MAX - 1] + "…"


def prose(value: Any) -> str:
    """Running text on one line, white space collapsed and nothing cut: only a table cell is bounded."""
    return " ".join(str(value if value is not None else "").split())


def _fields_table(fields: Any) -> list[str]:
    rows = [f for f in (fields or []) if isinstance(f, Mapping)]
    if not rows:
        return ["_No fields._", ""]
    out = ["| Field | Type | Required | What it holds |", "|---|---|---|---|"]
    for f in rows:
        what = cell(f.get("description"))
        if isinstance(f.get("enum"), list) and f["enum"]:
            what = (what + " " if what else "") + "One of: " + ", ".join(cell(x) for x in f["enum"][:12]) + ("…" if len(f["enum"]) > 12 else "")
        out.append(f"| `{cell(f.get('name'))}` | {cell(f.get('type'))} | {'yes' if f.get('required') else 'no'} | {what} |")
    return out + [""]


def _rules(rules: Any) -> list[str]:
    rows = [r for r in (rules or []) if isinstance(r, Mapping)]
    if not rows:
        return []
    out = ["## Rules", ""]
    for r in rows[:60]:
        out.append(f"- {cell(r.get('name') or r.get('rule'))} (`{cell(r.get('rule'))}` on `{cell(r.get('path') or r.get('target') or '')}`)")
    return out + [""]


def render_template(spec: Mapping[str, Any], meta: Mapping[str, Any], *, artifact: str, section: str, version: int, origin: str | None = None) -> str:
    """A library version (`spec.json` and `meta.json`) as a note: what it is for, its fields, objects, rules and where it came from. A built-in example (`origin`
    `starter`) names no maker: its seed's `made_by` is a run on the author's machine, and nobody made the example here (`library.py`)."""
    name = str(spec.get("name") or meta.get("name") or f"{artifact} {section}")
    kind = str(spec.get("kind") or meta.get("kind") or "specialised")
    head = f"> A {cell(artifact)} template for the {cell(section)} section · version {version} · {kind}"
    if spec.get("extends"):
        head += f" · extends `{cell(spec['extends'])}`"
    out = [f"# {name}", "", head, ""]
    if spec.get("description"):
        out += [prose(spec["description"]), ""]
    out += ["## Fields", ""] + _fields_table(spec.get("fields"))
    for obj in [o for o in (spec.get("objects") or []) if isinstance(o, Mapping)][:40]:
        out += [f"### {cell(obj.get('name'))}", ""] + _fields_table(obj.get("fields"))
    out += _rules(spec.get("rules"))
    lineage: list[str] = []
    made = meta.get("made_by") if origin != STARTER and isinstance(meta.get("made_by"), Mapping) else {}
    if made.get("run"):
        lineage.append(f"- Made by run `{cell(made.get('run'))}`" + (f", workflow {cell(made.get('workflow'))}" if made.get("workflow") else "")
                       + (f", on {cell(made.get('date'))}" if made.get("date") else ""))
    elif meta.get("created"):
        lineage.append(f"- Created {cell(meta.get('created'))}")
    used = meta.get("used_by")
    if isinstance(used, Sequence) and not isinstance(used, str):
        lineage.append(f"- Used by {len(used)} workflow{'s' if len(used) != 1 else ''}")
    if meta.get("adapted_from"):
        lineage.append(f"- Adapted from `{cell(meta['adapted_from'])}`")
    if lineage:
        out += ["## Lineage", ""] + lineage + [""]
    return "\n".join(out).rstrip() + "\n"


def render_generic(doc: Mapping[str, Any], *, artifact: str) -> str:
    """A packaged generic template (`engine/templates/<type>/generic.json`): the fixed layout of every section of one artifact type."""
    sections = [t for t in (doc.get("templates") or []) if isinstance(t, Mapping)]
    out = [f"# {artifact.upper()} generic template", "",
           f"> The fixed layout of every {cell(artifact)} section, whatever the business · version {doc.get('version', 1)} · generic. "
           "A workflow's own template extends one of these.", ""]
    for t in sections[:60]:
        out += [f"## {cell(t.get('section') or t.get('name'))}", ""]
        if t.get("description"):
            out += [prose(t["description"]), ""]
        out += _fields_table(t.get("fields"))
    if not sections:
        out += ["_This template has no sections._", ""]
    return "\n".join(out).rstrip() + "\n"


def render_pack(pack: Any) -> str:
    """A practice pack (a skill): the lines it adds for each of the five functions, as the team reads them. Guidance, not enforcement."""
    lines = [ln for ln in getattr(pack, "lines", ()) or ()]
    out = [f"# {getattr(pack, 'name', getattr(pack, 'id', 'Skill'))}", "",
           f"> A skill (a practice pack): {prose(getattr(pack, 'use_case', ''))} It adds guidance to a team's defaults and never enforces anything.", ""]
    if getattr(pack, "fits", ""):
        out += [f"Fits a team that {prose(pack.fits)}.", ""]
    by_function: dict[str, list[Any]] = {}
    for ln in lines:
        by_function.setdefault(str(getattr(ln, "function", "")), []).append(ln)
    for fn in [*FUNCTION_ORDER, *sorted(set(by_function) - set(FUNCTION_ORDER))]:
        if fn in by_function:
            out += [f"## {fn.capitalize()}", ""]
            out += [f"- **{cell(getattr(ln, 'tag', ''))}**: {cell(getattr(ln, 'text', ''))}" for ln in by_function[fn]] + [""]
    return "\n".join(out).rstrip() + "\n"


def render_owner(title: str, notes: Sequence[Mapping[str, Any]], today: str = "") -> str:
    """The owner's notes of one group, each on one line; one whose date has passed is marked as expired (it is shown, never dropped)."""
    out = [f"# {title}", "", "> The owner's own notes, shown read only.", ""]
    for n in notes:
        expires = n.get("expires") if isinstance(n.get("expires"), str) else ""
        mark = ""
        if expires:
            mark = f" _(expired {expires})_" if today and expires < today else f" _(until {expires})_"
        out.append(f"- {prose(n.get('text'))}{mark}")
    return "\n".join(out) + "\n"
