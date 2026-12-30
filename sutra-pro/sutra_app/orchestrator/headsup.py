"""The Heads up lane beside Needs you: what happened to the teams lately (gap package attention; docs/notes/GAP-attention.md).

    HeadsUp(db).items(now)      # HeadsUpOut[]: problems (newest first), then quiet teams, then finished work (newest first)

Three kinds of row, all derived at read time from the `tasks` table (nothing is stored, nothing is scheduled):

    problem    a task that crashed, or stopped without the owner asking, in the last 24 h, and that nothing newer has replaced: no
               retry of it (`parent_task_id`) and no later task of that team (a follow-up the owner wrote supersedes it). It offers
               Try again (the existing POST /api/tasks/{id}/retry) and it counts on the badge. A run that the
               closed app ended over a question of its team is no news that gets old: it is listed for 14 days, so that no weekend takes
               the question away. A project that ended because its question had no answer in time is one too (D896): its steps were cancelled, not stopped, so no task tells it. Its row bears the
               project's title in the place of a team, and the first of its steps.
    quiet      a task starting or running whose last sign of life (`last_event_at`) is 10 minutes old or more. Computed, so it clears
               itself the moment the team writes again. Never counted.
    finished   a task done, or done with open items, in the last 24 h: a quiet FYI row. Done with open items offers Try again while
               nothing newer replaced it. Never counted.

Nothing of a project that the owner deleted is listed (D896).

The owner's own stop is never listed. The engine ends a stopped run with the same words whoever asked ('Stopped: stopped on request'),
so `TaskService` writes who asked into the reserved settings key `_stopped_by` ("owner" or "app", beside `_seed_from`) before it
starts the stop ladder; the owner's words of the server's own ending ('stopped by you', 'reset by you') are recognised too.
"""
import json
import sqlite3
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import StringConstraints, model_serializer

from sutra_app.library.base import Value
from sutra_app.library.types import clip
from sutra_app.orchestrator.chats import trailing_options
from sutra_app.orchestrator.db import Database
from sutra_app.orchestrator.ids import iso_z
from sutra_app.orchestrator.nodes_store import GATE_REFUSED_CLOSED, GATE_REFUSED_SLEEP, GATE_REFUSED_TIME, is_node_task, project_of_task
from sutra_app.orchestrator.models import Count, Iso, Name, NodeId, TaskId, TaskStatus
from sutra_app.orchestrator.run_answers import answered
from sutra_app.orchestrator.waiting import age_words

__all__ = ["HeadsUp", "HeadsUpOut", "WINDOW_S", "ASKED_WINDOW_S", "QUIET_AFTER_S", "STOP_KEY", "OWNER_STOP_WORDS", "MAX_FINISHED"]

WINDOW_S = 24 * 3600               # a crash or a finish is news for this long after it ended
ASKED_WINDOW_S = 14 * 24 * 3600    # a question that the closed app cut off waits this long
QUIET_AFTER_S = 600                # a working team with no event for this long "went quiet"
MAX_FINISHED = 50                  # FYI rows sent at most (the page shows three and "+N more")
STOP_KEY = "_stopped_by"           # who asked a live task to stop: "owner" or "app"
OWNER_STOP_WORDS = frozenset({"stopped by you", "reset by you"})
_ENDED = ("crashed", "stopped", "done", "done_with_open_items")
_WORKING = ("starting", "running")
_KEPT = " AND t.dept_id NOT IN (SELECT id FROM departments WHERE hidden_at IS NOT NULL)"       # not of a project that the owner deleted


class HeadsUpOut(Value):
    kind: Literal["problem", "quiet", "finished"]
    tone: Literal["err", "stop", "warn", "ok"]
    task_id: TaskId
    dept_id: NodeId
    dept_name: Name
    title: Name
    status: TaskStatus
    text: Annotated[str, StringConstraints(max_length=600)]            # the row's sentence, from a fixed template
    outcome: Annotated[str, StringConstraints(max_length=300)] = ""     # the task's own ending words, clipped
    at: Iso                                                             # when it ended (quiet: its last sign of life)
    since_s: Count
    retry: bool = False                                                 # Try again is offered
    project_id: Annotated[str, StringConstraints(pattern=r"^prj_[0-9a-f]{12}$")] | None = None     # the project this task is a step of (nodes on): the row opens the project's page (D412)
    asked: Annotated[str, StringConstraints(max_length=600)] | None = None                         # a problem that ended with a question nobody answered: the question (D896)

    @model_serializer(mode="wrap")
    def _project_only_when_there_is_one(self, handler: Any) -> dict[str, Any]:
        """A row of an ordinary task keeps the wire shape it always had: no `project_id` key, and no `asked` where nothing was asked."""
        data = handler(self)
        for key in ("project_id", "asked"):
            if data.get(key) is None:
                data.pop(key, None)
        return data


def _one_line(value: str | None, limit: int) -> str:
    return clip(" ".join((value or "").split()), limit)


def _stopped_by(settings_json: str | None) -> str:
    try:
        found = json.loads(settings_json or "{}").get(STOP_KEY, "")
    except (ValueError, AttributeError):
        return ""
    return found if isinstance(found, str) else ""


def closed_by_app(settings_json: str | None, outcome: str) -> bool:
    """A task that ended because the app was closed: the app asked it to stop, or found it at the next start without its process."""
    return _stopped_by(settings_json) == "app" or outcome.lower().startswith("the app was closed")


class HeadsUp:
    """Reads only; one call is one consistent read of `tasks` (a `db.read()` block)."""

    def __init__(self, db: Database, *, nodes: bool = False, folder_of: Callable[[str], Path | None] = lambda run_id: None) -> None:
        self.db = db
        self.folder_of = folder_of          # the folder of a run by its id: its record knows the answers that a team gave itself
        self.nodes = nodes                  # SUTRA_NODES_V1 is on (D383): only then is a step of a stopped project looked for; off, no node table is read

    def items(self, now: int) -> list[HeadsUpOut]:
        with self.db.read() as conn:
            rows = conn.execute(
                "SELECT t.rowid AS seq, t.id, t.dept_id, t.title, t.user_text, t.status, t.outcome, t.created_at, t.started_at, t.ended_at,"
                " t.last_event_at, t.settings_json, o.name FROM tasks t LEFT JOIN org_nodes o ON o.id = t.dept_id"
                f" WHERE ((t.status IN ({','.join('?' * len(_ENDED))}) AND t.ended_at >= ?) OR t.status IN ({','.join('?' * len(_WORKING))})"
                " OR (t.status IN ('stopped','crashed') AND t.ended_at >= ? AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.task_id = t.id"
                f" AND m.kind = 'question' AND m.answered_by IS NULL))){_KEPT}"
                " ORDER BY coalesce(t.ended_at, t.last_event_at, t.started_at, t.created_at) DESC, t.rowid DESC",
                (*_ENDED, int(now) - WINDOW_S, *_WORKING, int(now) - ASKED_WINDOW_S)).fetchall()
            problems, quiet, finished = [], [], []
            for r in rows:
                item = self._item(conn, r, int(now))
                if item is None or (item.kind == "problem" and item.since_s > WINDOW_S and not (item.asked and closed_by_app(r["settings_json"], item.outcome))):
                    continue
                {"problem": problems, "quiet": quiet, "finished": finished}[item.kind].append(item)
            if self.nodes:
                problems = sorted([*problems, *self._unanswered(conn, int(now))], key=lambda item: item.since_s)
        return problems + quiet + finished[:MAX_FINISHED]

    @staticmethod
    def _unanswered(conn: sqlite3.Connection, now: int) -> list[HeadsUpOut]:
        rows = conn.execute(
            "SELECT p.id, p.title, p.ended_at, p.stop_reason, t.id AS task, t.dept_id, t.status, min(n.rowid) FROM projects p JOIN agent_nodes n ON n.project_id = p.id"
            f" JOIN tasks t ON t.id = n.task_id WHERE p.status = 'stopped' AND p.ended_at >= ? AND p.stop_reason IN (?,?,?){_KEPT} GROUP BY p.id",
            (now - WINDOW_S, GATE_REFUSED_SLEEP, GATE_REFUSED_CLOSED, GATE_REFUSED_TIME)).fetchall()
        out = []
        for r in rows:
            title, why = _one_line(r["title"], 200) or "A project", _one_line(r["stop_reason"], 300)
            out.append(HeadsUpOut(kind="problem", tone="stop", task_id=r["task"], dept_id=r["dept_id"], dept_name=title, title=title, status=r["status"],
                                  text=f'"{title}" was stopped: {why.removeprefix("not approved: ")}', outcome=why, at=iso_z(r["ended_at"]),
                                  since_s=max(0, now - int(r["ended_at"])), project_id=r["id"]))
        return out

    @staticmethod
    def _replaced(conn: sqlite3.Connection, r: sqlite3.Row) -> bool:
        """A retry of the task, or any task of the same team made after it ended, replaces it."""
        return conn.execute(
            "SELECT 1 FROM tasks WHERE dept_id = ? AND id != ? AND (parent_task_id = ? OR (created_at >= ? AND rowid > ?)) LIMIT 1",
            (r["dept_id"], r["id"], r["id"], r["ended_at"], r["seq"])).fetchone() is not None

    @staticmethod
    def _of_a_project_that_did_not_finish(conn: sqlite3.Connection, task_id: str) -> bool:
        return conn.execute("SELECT 1 FROM agent_nodes n JOIN projects p ON p.id = n.project_id WHERE n.task_id = ? AND p.status IN ('stopped','failed') LIMIT 1", (task_id,)).fetchone() is not None

    @staticmethod
    def _of_an_ended_project(conn: sqlite3.Connection, task_id: str) -> bool:
        """The task is a step of a project that is over: stopped (by the owner, the kill switch or a limit), could not finish, or done."""
        return conn.execute("SELECT 1 FROM agent_nodes n JOIN projects p ON p.id = n.project_id WHERE n.task_id = ? AND p.status IN ('stopped','failed','done','done_with_open_items') LIMIT 1",
                            (task_id,)).fetchone() is not None

    @staticmethod
    def _of_a_step(conn: sqlite3.Connection, task_id: str) -> bool:
        return is_node_task(conn, task_id)

    def _asked(self, conn: sqlite3.Connection, task_id: str) -> str | None:
        """The newest question of the task that nobody answered, without its options and in its own lines: several questions in one are a list. One that the team answered itself ("Decide for me") has no line in the chat."""
        row = conn.execute("SELECT text, src_ref FROM chat_messages WHERE task_id = ? AND kind = 'question' AND answered_by IS NULL ORDER BY id DESC LIMIT 1", (task_id,)).fetchone()
        if row is None or answered(row["src_ref"], self.folder_of, by_itself=True):
            return None
        return clip(trailing_options(row["text"])[0].strip(), 600) or None

    def _item(self, conn: sqlite3.Connection, r: sqlite3.Row, now: int) -> HeadsUpOut | None:
        status = r["status"]
        team = _one_line(r["name"] or r["dept_id"], 200)
        title = _one_line(r["title"], 200)
        if title and len(" ".join(r["user_text"].split())) > len(title) and " ".join(r["user_text"].split()).startswith(title):
            title = title[:199] + "…"                                           # the title is the request, cut at a word: a sentence that goes on says so
        outcome = _one_line(r["outcome"], 300)
        base = dict(task_id=r["id"], dept_id=r["dept_id"], dept_name=team, title=title, status=status, outcome=outcome)
        if self.nodes:
            base["project_id"] = project_of_task(conn, r["id"])
        if status in _WORKING:
            seen = r["last_event_at"] or r["started_at"] or r["created_at"]
            since = max(0, now - int(seen))
            if since < QUIET_AFTER_S:
                return None
            return HeadsUpOut(kind="quiet", tone="warn", text=f'{team} has gone quiet on "{title}": no sign of work for {age_words(since)}',
                              at=iso_z(seen), since_s=since, **base)
        if self.nodes and status in ("done", "done_with_open_items") and self._of_a_project_that_did_not_finish(conn, r["id"]):
            return None                                                          # D403: a step finished, but its project was stopped or could not finish: Home does not say "just finished"
        ended_project = self.nodes and status in ("stopped", "crashed", "done_with_open_items") and self._of_an_ended_project(conn, r["id"])
        if ended_project and status != "done_with_open_items":
            return None                                                          # D383, D390: the project is over (stopped, failed or done); its page says how. Not a problem to try again
        step = bool(self.nodes) and status in ("stopped", "crashed", "done_with_open_items") and self._of_a_step(conn, r["id"])    # D398: a step is tried again by its project, never from here
        since = max(0, now - int(r["ended_at"]))
        ended = dict(at=iso_z(r["ended_at"]), since_s=since)
        app_closed = closed_by_app(r["settings_json"], outcome)
        if status == "done":
            return HeadsUpOut(kind="finished", tone="ok", text=f'{team} finished "{title}"', **ended, **base)
        if status == "done_with_open_items":
            return HeadsUpOut(kind="finished", tone="warn", text=f'{team} finished "{title}" with some things left open',
                              retry=not step and not self._replaced(conn, r), **ended, **base)
        if status == "stopped":
            by = _stopped_by(r["settings_json"])
            if by == "owner" or (by != "app" and outcome.lower().rstrip(".") in OWNER_STOP_WORDS):
                return None                                                   # the owner knows: they pressed Stop
            if self._replaced(conn, r):
                return None
            text = f'{team} was working on "{title}" when the app closed' if app_closed else f'{team} stopped before it finished "{title}"'
            return HeadsUpOut(kind="problem", tone="stop", text=text, retry=not step, asked=self._asked(conn, r["id"]), **ended, **base)
        if self._replaced(conn, r):                                            # crashed
            return None
        text = f'{team} was working on "{title}" when the app closed' if app_closed else f'{team} was interrupted on "{title}"'      # D788: plain, not alarming
        return HeadsUpOut(kind="problem", tone="stop", text=text, retry=not step, asked=self._asked(conn, r["id"]), **ended, **base)
