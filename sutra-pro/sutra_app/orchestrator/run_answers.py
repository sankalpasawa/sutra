"""What was answered to a question of a run when the answer did not go through the chat ("Decide for me": the team answers itself): it stands only in the
record of that run, `chat.jsonl`, as the next line of the owner after the pause.

    with_answers(conn, folder_of, page)    # the messages, each such question with `said`
    answered(src_ref, folder_of)           # whether the record has an answer to this one question; `by_itself`: one that the team gave

The question of a run is stored with the `src_ref` `<run id>#chat:<line>` (projector.py). A record that is missing or cut off leaves the question as it is.
"""
from __future__ import annotations

import json
import re
import sqlite3
from collections.abc import Callable, Sequence
from pathlib import Path

from sutra_app.library.types import clip
from sutra_app.orchestrator.models import ChatMessageOut

__all__ = ["answered", "answers_in", "with_answers"]

SAID_CHARS = 20_000
_REF = re.compile(r"([A-Za-z0-9_.\-]{1,120})#chat:(\d{1,12})")


def answers_in(folder: Path, *, by_itself: bool = False) -> dict[int, str]:
    """The answer to each question of a run, by the number of the question's line: the owner's first line after it and before the next question.
    `by_itself`: only those that the team wrote in the owner's place (`auto` in the record)."""
    try:
        lines = (folder / "chat.jsonl").read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return {}
    out: dict[int, str] = {}
    waits: int | None = None
    for line in lines:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not isinstance(row, dict):
            continue
        if row.get("pause"):
            waits = row["id"] if isinstance(row.get("id"), int) else None
        elif waits is not None and row.get("who") == "user" and isinstance(row.get("text"), str) and row["text"].strip():
            if row.get("auto") or not by_itself:
                out[waits] = clip(row["text"], SAID_CHARS)
            waits = None
    return out


def answered(src_ref: str | None, folder_of: Callable[[str], Path | None], *, by_itself: bool = False) -> bool:
    ref = _REF.fullmatch(src_ref or "")
    folder = folder_of(ref[1]) if ref else None
    return folder is not None and int(ref[2]) in answers_in(folder, by_itself=by_itself)


def with_answers(conn: sqlite3.Connection, folder_of: Callable[[str], Path | None], page: Sequence[ChatMessageOut]) -> list[ChatMessageOut]:
    """`page` with `said` on each question that no line of this chat answers, and that the record of its run has an answer for. `folder_of` gives the folder
    of a run by its id. Each record is read once."""
    silent = [m.id for m in page if m.kind == "question" and m.answered_by in (None, m.id)]      # its own number: the team answered it (projector.py)
    if not silent:
        return list(page)
    refs = {r["id"]: _REF.fullmatch(r["src_ref"] or "") for r in conn.execute(f"SELECT id, src_ref FROM chat_messages WHERE id IN ({','.join('?' * len(silent))})", silent)}
    read: dict[str, dict[int, str]] = {}
    out = []
    for m in page:
        if ref := refs.get(m.id):
            run = ref[1]
            if run not in read:
                folder = folder_of(run)
                read[run] = answers_in(folder) if folder is not None else {}
            if said := read[run].get(int(ref[2])):
                m = m.model_copy(update={"said": said})
        out.append(m)
    return out
