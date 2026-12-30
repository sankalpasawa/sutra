"""Chat sessions and messages (orchestrator 3.4, 4.1, 6.2; S1-contracts-08, S2-models-11, S4-fnodes-06).

    chats = ChatStore(db)
    chats.post(tx, "cs_org", checked_message)       # ChatMessageOut, or None when its `src_ref` is stored already
    chats.messages("cs_a1", after=0, limit=200)     # oldest first; a division session shows its own notes plus the department lines of its tasks
    chats.mark_answered(tx, question_id, by_id)     # a question is answered once; a second call changes nothing
    chats.needs_you()                               # open department questions and pending approval cards
    chats.set_provider(sid, "claude", "sonnet", "provider-session")    # the connector router's `session_hook`; opens its own transaction
    chats.note_provider(tx, sid, "claude", "sonnet")                   # connector and model only (UsageStore.record calls it)
    chats.apply_links(tx, plan, names)              # executes the library's `carry_links` plan after a merge
    ChatTranscripts(chats).messages(sid, 20)        # the router's `TranscriptSource`

One session per node; `chat_sessions` rows are made by `ensure_node` (ORCH-5), never here. Messages are written only through
`post`, from a message the gate has checked (`Checked[ChatMessage]`). This store emits `chat.message` for every stored message
and `needs_you.changed` whenever the number of open questions and pending approvals can have changed; the Projector and the
chart store need not emit it.
"""
import json
import logging
import re
import sqlite3
from collections.abc import Mapping, Sequence

from sutra_app.connectors.attachments import AttachmentStore, carry_block
from sutra_app.connectors.models import Message
from sutra_app.library.gate import GATE, Checked
from sutra_app.library.org_chart import LinkPlan
from sutra_app.orchestrator import direct_running
from sutra_app.orchestrator.chat_v2 import DIRECT_ASK, ChatSegments
from sutra_app.orchestrator.db import Database, Tx
from sutra_app.orchestrator.errors import NotFound
from sutra_app.orchestrator.ids import iso_z
from sutra_app.orchestrator.models import (
    ChatMessageOut,
    ChatSessionOut,
    NeedsYouApproval,
    NeedsYouOut,
    ResumeInfo,
)
from sutra_app.orchestrator.nodes_store import project_of_task
from sutra_app.orchestrator.records import ChatMessage, ChatSession
from sutra_app.orchestrator.waiting import ask_state

__all__ = ["ChatStore", "ChatTranscripts", "RESUME_MESSAGES", "TURN_PHASES", "PROVIDERS", "STEER_REF", "ASK_REF", "STILL_ASKED", "UNPLANNED", "parse_options"]

log = logging.getLogger(__name__)
RESUME_MESSAGES = 20
MAX_LIMIT = 500
TURN_PHASES = ("reading", "planning", "building")
PROVIDERS = ("claude", "codex", "stub", "")
STEER_REF = "steer:"            # the src_ref prefix of the owner's note to an agent (api/agent_chats.py): the one marker, since MessageMeta is J2's closed key set
# A message in a session of a project the owner deleted (`departments.hidden_at`, D426): it waits for nobody, so it is not Needs you.
_NOT_DELETED = " AND m.session_id NOT IN (SELECT id FROM chat_sessions WHERE node_id IN (SELECT id FROM departments WHERE hidden_at IS NOT NULL))"
# A question waits for the owner while the run that asked it does. When that run is over nobody waits, and an answer would be a new run (D896).
# a yes or no to a change of the chart that waits for its turn in the company's chat is an answer; when that turn fails the question is there again (D896)
_NO_ANSWER_WAITS = " AND NOT EXISTS (SELECT 1 FROM chat_messages c WHERE c.session_id = m.session_id AND c.src_ref = 'choice:' || m.id AND c.state = 'pending')"
STILL_ASKED = " AND (m.task_id IS NULL OR m.task_id IN (SELECT id FROM tasks WHERE status IN ('starting','running','waiting_user')))"
# The changes that a yes made and whose request got no work: the call that plans it failed, or the app closed in the middle of it. They wait for the owner again (D896).
UNPLANNED = ("SELECT x.id FROM chart_changes x WHERE x.status = 'applied' AND json_extract(x.plan_json, '$.work') = 'failed' AND NOT EXISTS"
             " (SELECT 1 FROM json_each(x.result_json, '$.added') a JOIN departments d ON d.id = a.value WHERE d.hidden_at IS NOT NULL)")
_OPEN_CHANGES = "(SELECT id FROM chart_changes WHERE status = 'pending_approval' UNION ALL " + UNPLANNED + ")"
ASK_REF = "ask:"                # the src_ref prefix of the owner's question to a function and of its answer (agent_ask.py); the tail says which: `ask:<id>`, `ask:<id>:records`, `ask:<id>:model`
# A question is answered by the owner line stored in its `answered_by`. An approval or choice card has no stored value: pressing one of its buttons
# stores the owner's line as `choice:<card id>` (TurnRunner._store_user_line), and that line answered the card. Both are read here, from the rows,
# so a page that loads the chat again (and an app that was restarted) draws the card closed. An approval whose change is no longer pending was
# answered without a button (a typed yes or no, the decision route): it says so by pointing at itself, since no line is its answer.
_PRESSED = ("(SELECT min(u.id) FROM chat_messages u WHERE u.session_id = chat_messages.session_id"
            " AND u.src_ref = 'choice:' || chat_messages.id)")
_ANSWERED_BY = ("CASE WHEN kind = 'card' AND json_extract(card_json, '$.type') IN ('approval', 'choice') THEN COALESCE(" + _PRESSED +
                ", CASE WHEN json_extract(card_json, '$.type') = 'approval' AND json_extract(card_json, '$.change_id') NOT IN"
                " (SELECT id FROM chart_changes WHERE status = 'pending_approval') THEN id END)"
                # "<a team> has a question for you" in the org chat is over when the question in the team's own chat is (D896)
                " WHEN kind = 'card' AND json_extract(card_json, '$.question_message_id') IS NOT NULL THEN"
                " (SELECT q.answered_by FROM chat_messages q WHERE q.id = json_extract(chat_messages.card_json, '$.question_message_id')) ELSE answered_by END AS answered_by")
_MESSAGE_COLUMNS = f"id, session_id, role, who, kind, text, card_json, meta_json, pause, {_ANSWERED_BY}, task_id, src_ref, state, at"
_SESSION_COLUMNS = ("id, node_id, kind, title, writable, status, filed_under, connector, model, provider_session_id, "
                    "last_message_id, note, created_at, updated_at, pinned, pinned_model, pinned_effort, run_id")
_OPEN_TASKS = ("blocked", "queued", "starting", "running", "waiting_user")
_OPTION_LINE = re.compile(r"^[ \t]*Option[ \t]+[0-9]+:[ \t]*(.+?)[ \t]*$", re.MULTILINE)
CARRY_FILE_CHARS = 30_000          # D440: the most file text a carry-over repeats in all (newest files first; a file past it is named as omitted)
_TRANSCRIPT_ROLES = {"user": "user", "agent": "assistant", "system": "system"}


_OPTION_NUMBERED = re.compile(r"^[ \t]*Option[ \t]+([0-9]+):[ \t]*(.+?)[ \t]*$")


def trailing_options(text: str) -> tuple[str, list[str]]:
    """`(the question, its options)` for a question whose options are the LAST lines of the text, numbered 1, 2, 3 ... in order, as J2 writes them. Only that closing run counts: an `Option N:` line in the
    middle of the text, or a run that does not start at 1 and count up, is just text (the model's words are not to be trusted to shape the buttons, D401, r-2). The question is everything before the run, so
    the owner always reads the real text. Option i of the list is the one that is called `Option i`."""
    lines = (text or "").rstrip().split("\n")
    run: list[tuple[int, str]] = []
    k = len(lines)
    while k > 0:
        found = _OPTION_NUMBERED.match(lines[k - 1])
        if found is None:
            break
        run.insert(0, (int(found.group(1)), found.group(2)[:500]))
        k -= 1
    start = None
    for i in range(len(run)):                                    # the last place from which the numbers read 1, 2, 3 ... to the end
        if [n for n, _ in run[i:]] == list(range(1, len(run) - i + 1)):
            start = i
    if start is None:
        return (text or "").rstrip(), []
    options = [label for _, label in run[start:]][:20]
    return "\n".join(lines[: len(lines) - (len(run) - start)]).rstrip(), options


def parse_options(text: str) -> list[str]:
    """The answer options in a question's text: the `Option N: ...` lines J2 writes (`j2.numbered`), in order, at most 20,
    each cut to 500 characters."""
    return [found[:500] for found in _OPTION_LINE.findall(text)][:20]


def _session_out(row: sqlite3.Row, phase: str | None = None) -> ChatSessionOut:
    return ChatSessionOut(
        id=row["id"], node_id=row["node_id"], kind=row["kind"], title=row["title"], writable=bool(row["writable"]), status=row["status"],
        filed_under=row["filed_under"], connector=row["connector"], model=row["model"], provider_session_id=row["provider_session_id"],
        last_message_id=row["last_message_id"], note=row["note"], phase=phase, direct_turn=direct_running.turn_of(row["id"]), live=_live_of(row["id"]),
        pinned=row["pinned"], pinned_model=row["pinned_model"], pinned_effort=row["pinned_effort"], run_id=row["run_id"])


def _live_of(session_id: str) -> dict | None:
    """Where the live turn of this chat is ({generation_id, seq, state, attempt_no}), else None."""
    turn = direct_running.live_of(session_id)
    try:
        return turn.brief() if turn is not None else None
    except Exception:                                              # noqa: BLE001  a label for the page must not fail a read
        return None


def _session_record(row: sqlite3.Row) -> ChatSession:
    return ChatSession(
        kind=row["kind"], id=row["id"], node_id=row["node_id"], title=row["title"], writable=bool(row["writable"]), status=row["status"],
        filed_under=row["filed_under"], connector=row["connector"], model=row["model"], provider_session_id=row["provider_session_id"],
        last_message_id=row["last_message_id"], note=row["note"], created_at=row["created_at"], updated_at=row["updated_at"],
        pinned=row["pinned"], pinned_model=row["pinned_model"], pinned_effort=row["pinned_effort"], run_id=row["run_id"])


def _message_out(row: sqlite3.Row, newest: Mapping[tuple[str, int], int] | None = None) -> ChatMessageOut:
    """`newest` maps (session id, owner's line id) to the highest attempt stored for that line; a row of a lower attempt is `superseded`."""
    owner, attempt = _turn_of(row["src_ref"]), _attempt_of(row["src_ref"])
    client = _client_of(row["src_ref"])
    return ChatMessageOut(
        id=row["id"], session_id=row["session_id"], role=row["role"], who=row["who"], kind=row["kind"], text=row["text"],
        card=json.loads(row["card_json"]) if row["card_json"] else None, pause=row["pause"], answered_by=row["answered_by"],
        task_id=row["task_id"], state=row["state"], at=iso_z(row["at"]), blocks=_blocks_of(row["meta_json"]),
        turn=_turn_of(row["src_ref"]), passed_on=_passed_on_of(row["session_id"], row["src_ref"]), steer=(row["src_ref"] or "").startswith(STEER_REF),
        ask=_ask_of(row["src_ref"]), client_id=client, attempt=attempt, ordered=_ordered_of(row["meta_json"]), via=_via_of(row["meta_json"]), mode=mode_of(row["meta_json"]),
        attachments=attachments_of(row["meta_json"]),
        superseded=bool(owner is not None and attempt is not None and newest is not None and newest.get((row["session_id"], owner), 1) > attempt))


def _ask_of(src_ref: str | None) -> str | None:
    """The part a line plays in a question to a function (D148), read from its `src_ref` like `steer`: None for any other line; `records` or `model` for an
    answer (`ask:<id>:records`, `ask:<id>:model`: what the answer was made from); `q` for the owner's question (`ask:<id>`)."""
    ref = src_ref or ""
    if not ref.startswith(ASK_REF):
        return None
    if ref.endswith(":records"):
        return "records"
    if ref.endswith(":model"):
        return "model"
    return "q"


def _passed_on_of(session_id: str, src_ref: str | None) -> int | None:
    """The org chat's line a team's first message is a copy of: the turn runner stores it in the team's session with the `src_ref`
    `req:<org message id>:<task id>` (agent/runner.py `_create_tasks`). In the org chat itself that shape is not a copy."""
    if session_id == "cs_org":
        return None
    found = re.fullmatch(r"req:([1-9][0-9]{0,15}):tsk_[0-9a-f]{12}", src_ref or "")
    return int(found.group(1)) if found else None


def _turn_of(src_ref: str | None) -> int | None:
    """The owner's line a direct-chat reply answers (`src_ref` is `direct:<message id>`, or `direct-note:`, `direct-error:`, `direct-switch:`, `direct-sources:`
    for the other messages that end the same turn: orchestrator/direct_turns.py), else None."""
    found = _DIRECT_REF.fullmatch(src_ref or "")
    return int(found.group(1)) if found else None


_DIRECT_REF = re.compile(r"direct(?:-(?:note|error|switch|sources))?:([1-9][0-9]{0,15})(?:\.([2-9]|[1-9][0-9]))?")


def _attempt_of(src_ref: str | None) -> int | None:
    """Which try of the owner's line a direct-chat row ends: 1 for the historical shape (`direct:<id>`), N for `direct:<id>.N` (D216); None for any other row."""
    found = _DIRECT_REF.fullmatch(src_ref or "")
    return None if found is None else int(found.group(2) or 1)


def _client_of(src_ref: str | None) -> str | None:
    """The id the page sent with the owner's line (`direct-ask:<client id>`), else None."""
    ref = src_ref or ""
    if not ref.startswith(DIRECT_ASK):
        return None
    tail = ref[len(DIRECT_ASK):]
    return tail if tail and len(tail) <= 64 else None


def _via_of(meta_json: str | None) -> dict | None:
    """{provider, model} of a direct reply, from the sibling key `via` (strings only; anything else reads as not recorded)."""
    try:
        via = json.loads(meta_json or "{}").get("via")
    except ValueError:
        return None
    if not isinstance(via, dict) or not isinstance(via.get("provider"), str) or not via["provider"]:
        return None
    model = via.get("model")
    return {"provider": via["provider"], "model": model if isinstance(model, str) and model else None}


def mode_of(meta_json: str | None) -> str | None:
    """`ask` for the owner's line of an Ask turn (the sibling key `mode`, DV-1), else None."""
    try:
        return "ask" if json.loads(meta_json or "{}").get("mode") == "ask" else None
    except ValueError:
        return None


def attachments_of(meta_json: str | None) -> list[dict]:
    """The files recorded with an owner's line (the sibling key `attachments`, D440): the entries that have an id and a name, at most ten; [] for any other message."""
    try:
        found = json.loads(meta_json or "{}").get("attachments", [])
    except ValueError:
        return []
    if not isinstance(found, list):
        return []
    return [a for a in found if isinstance(a, dict) and isinstance(a.get("id"), str) and isinstance(a.get("name"), str)][:10]


def _ordered_of(meta_json: str | None) -> bool:
    try:
        return json.loads(meta_json or "{}").get("ordered") is True
    except ValueError:
        return False


def newest_attempts(conn: sqlite3.Connection, rows: Sequence[sqlite3.Row]) -> dict[tuple[str, int], int]:
    """The highest attempt stored for each owner line the rows answer, read once per session of the rows (one indexed prefix scan on `src_ref`)."""
    sessions = {r["session_id"] for r in rows if _turn_of(r["src_ref"]) is not None}
    out: dict[tuple[str, int], int] = {}
    for sid in sessions:
        for ref in conn.execute("SELECT src_ref FROM chat_messages WHERE session_id = ? AND src_ref LIKE 'direct%:%'", (sid,)):
            owner, attempt = _turn_of(ref[0]), _attempt_of(ref[0])
            if owner is not None and attempt is not None and attempt > out.get((sid, owner), 0):
                out[(sid, owner)] = attempt
    return out


def _outs(conn: sqlite3.Connection, rows: Sequence[sqlite3.Row]) -> list[ChatMessageOut]:
    newest = newest_attempts(conn, rows)
    return [_message_out(r, newest) for r in rows]


def _blocks_of(meta_json: str | None) -> list[dict]:
    try:
        found = json.loads(meta_json or "{}").get("blocks", [])
    except ValueError:
        return []
    return found if isinstance(found, list) else []


def _clamp(limit: int) -> int:
    return max(1, min(int(limit), MAX_LIMIT))


class ChatStore:
    """Sessions and messages. Reads use this thread's connection; writes take the `Tx` of the caller (except `set_provider`,
    which is the router's hook and opens its own)."""

    def __init__(self, db: Database) -> None:
        self.db = db
        self._turn_phase: str | None = None

    # ---- sessions --------------------------------------------------------------------------------------------------

    def sessions(self, *, node_id: str | None = None, include_archived: bool = False, own: bool = False, limit: int = MAX_LIMIT) -> list[ChatSessionOut]:
        """The newest `limit` sessions, in creation order. Only the active ones unless `include_archived`; `node_id` limits to one node (for
        a merged-away division its archived session is listed under the node it was filed under as well as under its own). `own`: only the chats the owner
        writes in. Every run adds chats of its agents (a function's, a step's), which soon fill the list; `GET /api/teams/{dept}/agents` has those (D896)."""
        where, args = ["1"], []
        if node_id is not None:
            where.append("(node_id = ? OR filed_under = ?)")
            args += [node_id, node_id]
        if own:
            where.append("kind NOT IN ('function', 'step')")
        if not include_archived:
            where.append("status = 'active'")
        newest = f"SELECT rowid AS made, {_SESSION_COLUMNS} FROM chat_sessions WHERE {' AND '.join(where)} ORDER BY created_at DESC, rowid DESC LIMIT ?"
        rows = self.db.conn().execute(f"SELECT {_SESSION_COLUMNS} FROM ({newest}) ORDER BY created_at, made", (*args, _clamp(limit))).fetchall()
        return [_session_out(r, self.phase(r["id"])) for r in rows]

    def session(self, session_id: str) -> ChatSessionOut:
        row = self.db.conn().execute(f"SELECT {_SESSION_COLUMNS} FROM chat_sessions WHERE id = ?", (session_id,)).fetchone()
        if row is None:
            raise NotFound("that chat")
        return _session_out(row, self.phase(session_id))

    def phase(self, session_id: str) -> str | None:
        """The org chat's progress word: `reading`, `planning` or `building` while a turn is in that part (set by the turn
        runner), else `working` while any task is not finished, else `ready`. Every other session has none."""
        if session_id != "cs_org":
            return None
        if self._turn_phase is not None:
            return self._turn_phase
        marks = ",".join("?" * len(_OPEN_TASKS))
        busy = self.db.conn().execute(f"SELECT 1 FROM tasks WHERE status IN ({marks}) LIMIT 1", _OPEN_TASKS).fetchone()
        return "working" if busy is not None else "ready"

    def set_turn_phase(self, phase: str | None) -> None:
        """The turn runner says which part of a request it is in (None when no turn runs). Kept in memory only."""
        if phase is not None and phase not in TURN_PHASES:
            raise ValueError(f"a turn phase is one of {', '.join(TURN_PHASES)}, not {phase!r}")
        self._turn_phase = phase

    # ---- messages --------------------------------------------------------------------------------------------------

    def messages(self, session_id: str, *, after: int = 0, limit: int = 200) -> list[ChatMessageOut]:
        """Messages with an id above `after`, oldest first. A division session is a lens: its own notes plus the lines the
        department session holds for the tasks scoped to that division (by `tasks.scope_node_id`, so a division that moved
        or was merged away keeps showing them). The lines keep the department session's id in `session_id`."""
        conn = self.db.conn()
        session = conn.execute("SELECT id, kind, node_id FROM chat_sessions WHERE id = ?", (session_id,)).fetchone()
        if session is None:
            raise NotFound("that chat")
        if session["kind"] == "division":
            rows = conn.execute(
                f"SELECT {_MESSAGE_COLUMNS} FROM chat_messages WHERE id > ? AND (session_id = ? OR (task_id IN"
                " (SELECT id FROM tasks WHERE scope_node_id = ?) AND session_id IN (SELECT id FROM chat_sessions WHERE kind = 'department')))"
                " ORDER BY id LIMIT ?", (int(after), session_id, session["node_id"], _clamp(limit))).fetchall()
        else:
            rows = conn.execute(
                f"SELECT {_MESSAGE_COLUMNS} FROM chat_messages WHERE session_id = ? AND id > ? ORDER BY id LIMIT ?",
                (session_id, int(after), _clamp(limit))).fetchall()
        return _outs(conn, rows)

    def message(self, message_id: int) -> ChatMessageOut | None:
        conn = self.db.conn()
        row = conn.execute(f"SELECT {_MESSAGE_COLUMNS} FROM chat_messages WHERE id = ?", (message_id,)).fetchone()
        return _outs(conn, [row])[0] if row is not None else None

    def blocks(self, message_id: int) -> list[dict]:
        """The typed blocks stored with a message, in order (empty for a message without any)."""
        row = self.db.conn().execute("SELECT meta_json FROM chat_messages WHERE id = ?", (message_id,)).fetchone()
        return list(json.loads(row["meta_json"]).get("blocks", [])) if row is not None else []

    def last_messages(self, session_id: str, limit: int = RESUME_MESSAGES, *, kinds: Sequence[str] | None = None,
                      ok_only: bool = False, exclude_superseded: bool = False) -> list[ChatMessageOut]:
        """The newest `limit` messages of one session (its own rows only), oldest first; `kinds` and `ok_only` filter first. `exclude_superseded` leaves out
        the replies of a try that a later try of the same owner line replaced (the model is not told about an answer the owner discarded, D216)."""
        where, args = ["session_id = ?"], [session_id]
        if kinds is not None:
            where.append(f"kind IN ({','.join('?' * len(kinds))})")
            args += list(kinds)
        if ok_only:
            where.append("state = 'ok'")
        conn = self.db.conn()
        rows = conn.execute(
            f"SELECT {_MESSAGE_COLUMNS} FROM chat_messages WHERE {' AND '.join(where)} ORDER BY id DESC LIMIT ?",
            (*args, max(0, int(limit)))).fetchall()
        out = _outs(conn, list(reversed(rows)))
        return [m for m in out if not m.superseded] if exclude_superseded else out

    def post(self, tx: Tx, session_id: str, rec: Checked[ChatMessage]) -> ChatMessageOut | None:
        """Store a checked message in `session_id` and emit `chat.message`. Returns None, storing nothing, when a message with
        the same `src_ref` is already in the session (a replayed line). A question or an approval card also emits
        `needs_you.changed`."""
        if not isinstance(rec, Checked) or rec.family != "chat_message":
            raise TypeError("ChatStore.post takes a Checked chat_message from GATE.check")
        msg: ChatMessage = rec.model
        if msg.session_id != session_id:
            raise ValueError(f"the message belongs to session {msg.session_id}, not {session_id}")
        conn = tx.conn
        if conn.execute("SELECT 1 FROM chat_sessions WHERE id = ?", (session_id,)).fetchone() is None:
            raise NotFound("that chat")
        if msg.src_ref is not None and conn.execute(
                "SELECT 1 FROM chat_messages WHERE session_id = ? AND src_ref = ?", (session_id, msg.src_ref)).fetchone() is not None:
            return None
        card_json = json.dumps(msg.card, separators=(",", ":"), ensure_ascii=False, sort_keys=True) if msg.card is not None else None
        meta_json = msg.meta.model_dump_json()
        if msg.blocks:                              # typed provider blocks ride in meta_json (absorb D108); MessageMeta itself is J2's and unchanged
            sibling: dict = {"blocks": [b.model_dump(mode="json", exclude_defaults=True) for b in msg.blocks]}
            if msg.ordered:
                sibling["ordered"] = True           # the blocks are the whole turn in order, text included (D212): a second sibling key, never a meta key
            meta_json = json.dumps({**json.loads(meta_json), **sibling}, separators=(",", ":"), ensure_ascii=False)
        if msg.via:
            meta_json = json.dumps({**json.loads(meta_json), "via": msg.via}, separators=(",", ":"), ensure_ascii=False)
        if msg.mode:
            meta_json = json.dumps({**json.loads(meta_json), "mode": msg.mode}, separators=(",", ":"), ensure_ascii=False)
        if msg.attachments:                         # D440: the files that went with the owner's line (ids for a later carry-over, the receipt for the page), a sibling key like `mode`
            meta_json = json.dumps({**json.loads(meta_json), "attachments": msg.attachments}, separators=(",", ":"), ensure_ascii=False)
        cursor = conn.execute(
            "INSERT INTO chat_messages(session_id, role, who, kind, text, card_json, meta_json, pause, answered_by, task_id, src_ref, state, at)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (session_id, msg.role, msg.who, msg.kind, msg.text, card_json, meta_json, msg.pause, msg.answered_by, msg.task_id,
             msg.src_ref, msg.state, msg.at))
        message_id = int(cursor.lastrowid)
        conn.execute("UPDATE chat_sessions SET last_message_id = ?, updated_at = max(updated_at, ?) WHERE id = ?", (message_id, msg.at, session_id))
        out = self.message_in(conn, message_id)
        tx.emit("chat.message", {"session_id": session_id, "message": out.model_dump(mode="json")})
        if msg.kind == "question" or (msg.kind == "card" and (msg.card or {}).get("type") in ("approval", "node_approval")):
            self.emit_needs_you(tx)
        return out

    @staticmethod
    def message_in(conn: sqlite3.Connection, message_id: int) -> ChatMessageOut:
        return _outs(conn, [conn.execute(f"SELECT {_MESSAGE_COLUMNS} FROM chat_messages WHERE id = ?", (message_id,)).fetchone()])[0]

    def mark_answered(self, tx: Tx, question_id: int, by_message_id: int) -> None:
        """Say that message `by_message_id` answered the question `question_id`. A question is answered once: a second call
        (the same answer replayed, or another one) changes nothing. Emits `needs_you.changed` when it did change."""
        conn = tx.conn
        row = conn.execute("SELECT kind, answered_by FROM chat_messages WHERE id = ?", (question_id,)).fetchone()
        if row is None or row["kind"] != "question":
            raise ValueError(f"message {question_id} is not a question")
        if conn.execute("SELECT 1 FROM chat_messages WHERE id = ?", (by_message_id,)).fetchone() is None:
            raise ValueError(f"message {by_message_id} does not exist")
        if row["answered_by"] is not None:
            return
        conn.execute("UPDATE chat_messages SET answered_by = ? WHERE id = ?", (by_message_id, question_id))
        self.emit_needs_you(tx)

    # ---- needs you -------------------------------------------------------------------------------------------------

    def needs_you(self, *, now: int | None = None) -> list[NeedsYouOut]:
        """What waits for the owner, oldest first: every unanswered question in a department session whose run is not over (Identity's
        text, verbatim, with its `Option N:` lines as options) and every approval card whose chart change is still pending, or is made and got no work (`UNPLANNED`). With `now`
        (epoch seconds, the server's clock) each item also says how long it has waited and whether that is past 24 h (`stale`)."""
        conn = self.db.conn()
        out: list[NeedsYouOut] = []

        def age(at: int) -> dict:
            if now is None:
                return {}
            waited, stale = ask_state(at, now)
            return {"waiting_s": waited, "stale": stale}

        for r in conn.execute(
                "SELECT m.id, m.session_id, m.task_id, m.text, m.at, s.node_id, o.name FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id"
                " LEFT JOIN org_nodes o ON o.id = s.node_id WHERE m.kind = 'question' AND m.answered_by IS NULL AND s.kind = 'department'"
                + STILL_ASKED + _NOT_DELETED + " ORDER BY m.id"):
            out.append(NeedsYouOut(
                message_id=r["id"], session_id=r["session_id"], kind="question", dept_id=r["node_id"], dept_name=r["name"] or r["node_id"],
                text=r["text"], options=parse_options(r["text"]), asked_at=iso_z(r["at"]), project_id=project_of_task(conn, r["task_id"]) if r["task_id"] else None, **age(r["at"])))
        for r in conn.execute(
                "SELECT m.id, m.session_id, m.card_json, m.at, c.status, (SELECT group_concat(o.name, ', ') FROM json_each(c.result_json, '$.added') a JOIN org_nodes o ON o.id = a.value"
                " WHERE o.kind = 'department') AS made FROM chat_messages m JOIN chart_changes c ON c.id = json_extract(m.card_json, '$.change_id') WHERE m.kind = 'card'"
                " AND json_extract(m.card_json, '$.type') = 'approval' AND c.id IN " + _OPEN_CHANGES + _NO_ANSWER_WAITS + " ORDER BY m.id"):
            card = json.loads(r["card_json"])
            if r["status"] == "applied":            # what the card asked is done: what is left to say yes to is the work, and no change is behind it
                out.append(NeedsYouOut(
                    message_id=r["id"], session_id=r["session_id"], kind="approval", options=[o["label"] for o in card["options"]], asked_at=iso_z(r["at"]),
                    text=(f"{r['made']} is made, but no work has begun there yet." if r["made"] else "The change is made, but no work has begun yet.") + " Plan your request now?", **age(r["at"])))
                continue
            out.append(NeedsYouOut(
                message_id=r["id"], session_id=r["session_id"], kind="approval", text=card["question"],
                options=[o["label"] for o in card["options"]], asked_at=iso_z(r["at"]), change_id=card["change_id"],
                adds=card.get("adds") or [], **age(r["at"])))
        for r in conn.execute("SELECT m.id, m.session_id, m.card_json, m.at, p.title, o.name AS step, json_extract(a.request_json, '$.late') AS late,"
                              " (SELECT json_group_array(DISTINCT w.dept_id) FROM agent_nodes s JOIN tasks w ON w.id = s.task_id WHERE s.id = json_extract(m.card_json, '$.node_id')"
                              " OR s.id IN (SELECT value FROM json_each(a.request_json, '$.nodes'))) AS depts FROM chat_messages m"      # a permission of the computer can hold several steps
                              " LEFT JOIN projects p ON p.id = json_extract(m.card_json, '$.project_id') LEFT JOIN approvals a ON a.id = json_extract(m.card_json, '$.approval_id')"
                              " LEFT JOIN agent_nodes n ON n.id = json_extract(m.card_json, '$.node_id') LEFT JOIN tasks t ON t.id = n.task_id LEFT JOIN org_nodes o ON o.id = t.dept_id"
                              " WHERE m.kind = 'card' AND json_extract(m.card_json, '$.type') = 'node_approval' AND m.answered_by IS NULL" + _NOT_DELETED + " ORDER BY m.id"):                     # the open questions of a multi-agent project (D317); no such row exists while SUTRA_NODES_V1 is off
            card = json.loads(r["card_json"])
            out.append(NeedsYouOut(message_id=r["id"], session_id=r["session_id"], kind="node_approval", text=card["question"], options=[str(o) for o in card["options"]],
                                   approval=NeedsYouApproval(project_id=card["project_id"], title=(r["title"] or "")[:200], approval_id=card["approval_id"], about=card["kind"], item=card.get("item", ""),
                                                             step=r["step"] or "", depts=json.loads(r["depts"]), until=card["expires_at"], late=bool(r["late"])),
                                   asked_at=iso_z(r["at"]), **age(r["at"])))
        return sorted(out, key=lambda item: item.message_id)

    def needs_you_count(self) -> int:
        return self._count_in(self.db.conn())

    def emit_needs_you(self, tx: Tx) -> None:
        """Emit `needs_you.changed {count}` from inside a transaction (the count is read through that transaction)."""
        tx.emit("needs_you.changed", {"count": self._count_in(tx.conn)})

    @staticmethod
    def _count_in(conn: sqlite3.Connection) -> int:
        questions = conn.execute(
            "SELECT count(*) FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id"
            " WHERE m.kind = 'question' AND m.answered_by IS NULL AND s.kind = 'department'" + STILL_ASKED + _NOT_DELETED).fetchone()[0]
        approvals = conn.execute(
            "SELECT count(*) FROM chat_messages m WHERE m.kind = 'card' AND json_extract(m.card_json, '$.type') = 'approval'"
            " AND json_extract(m.card_json, '$.change_id') IN " + _OPEN_CHANGES + _NO_ANSWER_WAITS).fetchone()[0]
        projects = conn.execute("SELECT count(*) FROM chat_messages m WHERE m.kind = 'card' AND json_extract(m.card_json, '$.type') = 'node_approval' AND m.answered_by IS NULL"
                                + _NOT_DELETED).fetchone()[0]
        return int(questions + approvals + projects)

    # ---- the provider chip -----------------------------------------------------------------------------------------

    def set_provider(self, session_id: str, connector: str, model: str, provider_session_id: str | None,
                     work_folder: str = "") -> None:
        """The connector router's `session_hook`, called positionally as (session_id, provider, model, provider_session_id,
        work_folder). Opens its own transaction. A session this store does not know is ignored (the router also runs for sessions
        of its own); a provider name outside claude, codex, stub is a ValueError. `work_folder` is the cwd the turn ran in; it
        drives the S1 session-parity columns and defaults to "" so the four-argument callers keep working unchanged."""
        if connector not in PROVIDERS:
            raise ValueError(f"a connector is one of claude, codex, stub or empty, not {connector!r}")
        with self.db.tx() as tx:
            row = tx.conn.execute(f"SELECT {_SESSION_COLUMNS} FROM chat_sessions WHERE id = ?", (session_id,)).fetchone()
            if row is None:
                log.debug("set_provider: no chat session %s", session_id)
                return
            self._update_provider(tx, row, connector=connector, model=model, provider_session_id=provider_session_id or None)
            ChatSegments.record(tx, session_id, connector, provider_session_id or None, row["last_message_id"])
            self._update_parity(tx, session_id, connector, provider_session_id or None, work_folder)

    def note_provider(self, tx: Tx, session_id: str, connector: str, model: str) -> None:
        """Keep the session's chip current from a usage row: connector and model only, `provider_session_id` is never touched.
        An empty model leaves the stored model as it is. An unknown session is ignored."""
        if connector not in PROVIDERS:
            raise ValueError(f"a connector is one of claude, codex, stub or empty, not {connector!r}")
        row = tx.conn.execute(f"SELECT {_SESSION_COLUMNS} FROM chat_sessions WHERE id = ?", (session_id,)).fetchone()
        if row is None:
            return
        self._update_provider(tx, row, connector=connector, model=model or row["model"], provider_session_id=row["provider_session_id"])

    def _update_provider(self, tx: Tx, row: sqlite3.Row, *, connector: str, model: str, provider_session_id: str | None) -> None:
        if (row["connector"], row["model"], row["provider_session_id"]) == (connector, model, provider_session_id):
            return
        checked = GATE.check("chat_session", _session_record(row).evolve(
            connector=connector, model=model, provider_session_id=provider_session_id, updated_at=max(row["updated_at"], tx.now())), ctx=tx.ctx)
        s: ChatSession = checked.model
        tx.conn.execute("UPDATE chat_sessions SET connector = ?, model = ?, provider_session_id = ?, updated_at = ? WHERE id = ?",
                        (s.connector, s.model, s.provider_session_id, s.updated_at, s.id))

    def _update_parity(self, tx: Tx, session_id: str, connector: str, provider_session_id: str | None, work_folder: str) -> None:
        """S1 session parity: for a claude turn anchored in a real folder, record the Claude Code session it maps to on disk, so
        the same session is visible and resumable in the user's own Claude. claude_uuid is the id Claude keys its
        ~/.claude/projects transcript by (the uuid we pass as --session-id); cwd_path is that folder; claude_project_slug is the
        ~/.claude/projects/<slug> directory name -- the cwd with every non-alphanumeric character turned into '-', matching
        Claude Code's own per-character encoding (so `/.foo` -> `--foo`, not a collapsed single dash). A no-op for non-claude
        turns, a missing uuid, or a folderless turn (whose temp-cwd transcript the user's own Claude never surfaces). Writes only
        the three additive parity columns; provider_session_id, cs_id and the ChatSessionOut wire shape are untouched."""
        if connector != "claude" or not provider_session_id or not work_folder:
            return
        slug = re.sub(r"[^A-Za-z0-9]", "-", work_folder)
        tx.conn.execute("UPDATE chat_sessions SET claude_uuid = ?, cwd_path = ?, claude_project_slug = ? WHERE id = ?",
                        (provider_session_id, work_folder, slug, session_id))

    def resume_info(self, session_id: str) -> ResumeInfo:
        """Diagnostics: the session's provider, its provider session id and its last 20 messages."""
        out = self.session(session_id)
        return ResumeInfo(connector=out.connector, provider_session_id=out.provider_session_id,
                          messages=self.last_messages(session_id, RESUME_MESSAGES))

    # ---- merges ----------------------------------------------------------------------------------------------------

    def apply_links(self, tx: Tx, plan: LinkPlan, names: Mapping[str, str]) -> None:
        """Execute the library's `carry_links` plan for a merge. `keep`: nothing. `archive` (session -> survivor): the session
        becomes archived and read-only, its note says "Merged into <name>", `filed_under` is the survivor and `node_id` stays
        (a division's filtered view keeps working); sessions archived earlier under the node that was just merged away are
        re-filed under the survivor. `move` (session -> node): `node_id` is re-pointed. `names` maps node ids to names."""
        conn = tx.conn
        for session_id, target in plan.archive.items():
            row = self._need(conn, session_id)
            note = f"Merged into {names.get(target, target)}"[:500]
            checked = GATE.check("chat_session", _session_record(row).evolve(
                status="archived", writable=False, filed_under=target, note=note, updated_at=max(row["updated_at"], tx.now())), ctx=tx.ctx)
            s: ChatSession = checked.model
            conn.execute("UPDATE chat_sessions SET status = 'archived', writable = 0, note = ?, filed_under = ?, updated_at = ? WHERE id = ?",
                         (s.note, s.filed_under, s.updated_at, session_id))
            conn.execute("UPDATE chat_sessions SET filed_under = ? WHERE status = 'archived' AND filed_under = ? AND id != ?",
                         (target, row["node_id"], session_id))
        for session_id, target in plan.move.items():
            row = self._need(conn, session_id)
            checked = GATE.check("chat_session", _session_record(row).evolve(node_id=target, updated_at=max(row["updated_at"], tx.now())), ctx=tx.ctx)
            conn.execute("UPDATE chat_sessions SET node_id = ?, updated_at = ? WHERE id = ?", (target, checked.model.updated_at, session_id))

    @staticmethod
    def _need(conn: sqlite3.Connection, session_id: str) -> sqlite3.Row:
        row = conn.execute(f"SELECT {_SESSION_COLUMNS} FROM chat_sessions WHERE id = ?", (session_id,)).fetchone()
        if row is None:
            raise ValueError(f"the link plan names the chat session {session_id}, which does not exist")
        return row


class ChatTranscripts:
    """The connector router's `TranscriptSource`: the recent conversation of a session, so a new provider session can be
    primed. Only messages of kind text and question with state ok; role `agent` becomes `assistant`."""

    def __init__(self, chats: ChatStore, attachments: AttachmentStore | None = None) -> None:
        self._chats = chats
        self._attachments = attachments          # D440: with a store, an owner's line that carried files is given its files' text again (a new model session is built from this)

    def messages(self, session_id: str, limit: int = 20) -> list[Message]:
        found = self._chats.last_messages(session_id, limit, kinds=("text", "question"), ok_only=True, exclude_superseded=True)
        store = self._attachments
        if store is None or not any(m.attachments for m in found):
            return [Message(role=_TRANSCRIPT_ROLES[m.role], text=m.text) for m in found]
        out: list[Message] = []
        left = CARRY_FILE_CHARS
        for m in reversed(found):                # newest first: when the budget runs out it is the oldest files that are named and not repeated
            text = m.text
            if m.role == "user" and m.attachments:
                block, left = carry_block(store, [(a["id"], a["name"], str(a.get("kind") or "text")) for a in m.attachments], left)
                text += block
            out.append(Message(role=_TRANSCRIPT_ROLES[m.role], text=text))
        out.reverse()
        return out
