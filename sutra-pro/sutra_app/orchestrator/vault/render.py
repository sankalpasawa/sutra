"""Markdown of the notes the Vault makes itself: a practice pack (a skill) and the owner's notes (D785: the template cards went with the template library).

Pure functions of the data they are given. The words are the data's own: nothing is invented, nothing is written back. A table cell never carries a `|` or a
line break (the cell is the one place model-made text could break the table), and every cell is bounded.
"""
from collections.abc import Mapping, Sequence
from typing import Any

__all__ = ["render_pack", "render_owner", "cell", "prose"]

CELL_MAX = 240
FUNCTION_ORDER = ("identity", "adaptation", "priority", "coordination", "audit")


def cell(value: Any) -> str:
    """One table cell: text on one line, `|` escaped, bounded."""
    text = " ".join(str(value if value is not None else "").split()).replace("|", "\\|")
    return text if len(text) <= CELL_MAX else text[:CELL_MAX - 1] + "…"


def prose(value: Any) -> str:
    """Running text on one line, white space collapsed and nothing cut: only a table cell is bounded."""
    return " ".join(str(value if value is not None else "").split())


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
