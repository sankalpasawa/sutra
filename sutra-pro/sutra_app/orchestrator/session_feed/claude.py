"""Finding the Claude session file of a chat session, and what is known about it without reading all of it (F11, design 7).

Guards (copied from the Vault, D512 V4; read only throughout):

| # | Rule |
|---|---|
| G1 | the caller names only the chat session id, never a path, a uuid or a folder |
| G2 | the uuid and the S1 slug come from the `chat_sessions` row (a SELECT); the uuid must match `SESSION_ID` |
| G3 | candidate folders are the S1 slug first, else the direct children of the projects folder, listed without following links; each real path must lie inside the real projects folder |
| G4 | the file is `<uuid>.jsonl`: a regular file by `lstat` (a link is refused), its real path inside the project folder |
| G5 | a name that is a credential file (`is_secret_name`) is refused |
| G9 | a session with nothing to read is `source:"none"` with a reason, never an error |
"""
import os
import stat
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from sutra_app.orchestrator.db import Database
from sutra_app.orchestrator.errors import NotFound
from sutra_app.orchestrator.session_feed.clean import parse_line, scrub_value
from sutra_app.orchestrator.session_feed.cursor import HEAD_BYTES, FileSource, split_lines
from sutra_app.orchestrator.vault.guards import inside, is_secret_name
from sutra_app.orchestrator.vault.transcripts import SESSION_ID, default_projects_dir

__all__ = ["Resolved", "resolve", "meta_of", "locate"]


@dataclass(frozen=True)
class Resolved:
    session_id: str
    provider_session_id: str | None
    resume: dict | None
    path: str | None             # the real path of the file to read, or None
    reason: str                  # why there is no file: no_turn_yet | not_claude | file_missing ("" when there is one)


def _row(db: Database, session_id: str) -> Any:
    row = db.conn().execute(
        "SELECT id, connector, provider_session_id, claude_uuid, cwd_path, claude_project_slug FROM chat_sessions WHERE id = ?", (session_id,)).fetchone()
    if row is None:
        raise NotFound("that chat")
    return row


def _slug_ok(slug: str) -> bool:
    return bool(slug) and slug not in (".", "..") and "/" not in slug and "\\" not in slug and "\x00" not in slug


def _file_in(folder_real: str, uuid: str) -> str | None:
    name = f"{uuid}.jsonl"
    if is_secret_name(name):
        return None
    path = os.path.join(folder_real, name)
    try:
        if not stat.S_ISREG(os.lstat(path).st_mode):             # `lstat`: a link is not a regular file, so it is refused whatever it points at
            return None
        real = os.path.realpath(path)
    except (OSError, ValueError):
        return None
    return real if inside(real, folder_real) else None


def _locate(projects_dir: str | os.PathLike, uuid: str, slug: str) -> str | None:
    try:
        root = os.path.realpath(projects_dir)
    except (OSError, ValueError):
        return None
    if not os.path.isdir(root):
        return None
    candidates: list[str] = []
    if _slug_ok(slug):                                           # the S1 slug names a folder directly, so a link there must be refused here (a listing never shows one)
        named = os.path.join(root, slug)
        if os.path.isdir(named) and not os.path.islink(named):
            candidates.append(named)
    try:
        with os.scandir(root) as it:
            candidates += sorted(os.path.join(root, e.name) for e in it if e.is_dir(follow_symlinks=False) and e.name != slug)
    except OSError:
        pass
    for candidate in candidates:
        try:
            folder_real = os.path.realpath(candidate)
        except (OSError, ValueError):
            continue
        if folder_real == root or not inside(folder_real, root):
            continue
        hit = _file_in(folder_real, uuid)
        if hit is not None:
            return hit
    return None


def locate(projects_dir: str | os.PathLike, uuid: str, slug: str) -> str | None:
    """The real path of `<uuid>.jsonl` under `projects_dir` (G3, G4, G5): the folder named `slug` first, else the direct children; None when there is none."""
    return _locate(projects_dir, uuid, slug)


def resolve(db: Database, session_id: str, projects_dir: str | os.PathLike | None = None) -> Resolved:
    """The file of chat session `session_id`. Raises NotFound for a session that does not exist; everything else is a `Resolved` with a `reason`."""
    row = _row(db, session_id)
    uuid = row["provider_session_id"] or None
    claude_uuid, cwd = row["claude_uuid"], row["cwd_path"]
    resume = {"cwd": cwd, "session_id": claude_uuid} if claude_uuid and cwd else None
    if row["connector"] in ("codex", "stub"):
        return Resolved(session_id, uuid, resume, None, "not_claude")
    if not uuid:
        return Resolved(session_id, None, resume, None, "no_turn_yet")
    if not SESSION_ID.match(uuid):
        return Resolved(session_id, uuid, resume, None, "file_missing")
    where = Path(projects_dir) if projects_dir is not None else default_projects_dir()
    path = _locate(where, uuid, row["claude_project_slug"] or "")
    return Resolved(session_id, uuid, resume, path, "" if path else "file_missing")


# ---- meta -------------------------------------------------------------------------------------------------------------------------------------

def _cost_of(obj: dict) -> float | int | None:
    value = obj.get("totalCostUSD")
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def meta_of(source: FileSource, tail: tuple[int, bytes] | None, scrub: Callable[[Any], Any] | None) -> dict:
    """`{model, version, cwd, started_at, last_at, usd}` from the first 64 KB and the tail window already read: never a scan of the file. A figure that is not
    in those bytes is None; the cost is shown only when a `cost-state` record carries it."""
    meta: dict[str, Any] = {"model": None, "version": None, "cwd": None, "started_at": None, "last_at": None, "usd": None}
    head, _ = split_lines(source.read(0, HEAD_BYTES), 0, drop_first_partial=False)
    for line in head:
        obj = parse_line(line.data).obj
        if not isinstance(obj, dict):
            continue
        meta["started_at"] = meta["started_at"] or (obj["timestamp"] if isinstance(obj.get("timestamp"), str) else None)
        meta["version"] = meta["version"] or (obj["version"] if isinstance(obj.get("version"), str) else None)
        meta["cwd"] = meta["cwd"] or (obj["cwd"] if isinstance(obj.get("cwd"), str) else None)
        message = obj.get("message")
        if meta["model"] is None and obj.get("type") == "assistant" and isinstance(message, dict) and isinstance(message.get("model"), str):
            meta["model"] = message["model"]
    if tail is not None:
        base, buf = tail
        lines, _ = split_lines(buf, base, drop_first_partial=base > 0)
        for line in reversed(lines):
            if meta["last_at"] is not None and meta["usd"] is not None:
                break
            wants_cost = meta["usd"] is None and b'"cost-state"' in line.data
            if meta["last_at"] is not None and not wants_cost:
                continue
            obj = parse_line(line.data).obj
            if not isinstance(obj, dict):
                continue
            if meta["last_at"] is None and isinstance(obj.get("timestamp"), str):
                meta["last_at"] = obj["timestamp"]
            if wants_cost and obj.get("type") == "cost-state":
                meta["usd"] = _cost_of(obj)
    return scrub_value(meta, scrub)

