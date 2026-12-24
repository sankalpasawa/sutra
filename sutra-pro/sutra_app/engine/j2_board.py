"""board/1: the questions a builder asks the one that knows (P243, D748), and their answers. The target is a workflow
(including a done one from an earlier cycle) or a function; asked_by_role says which kind asked, answered_from where the
answer came from (docs/j2-handoff.md). D841: the J2_BOARD switch (the five functions asking too, board.json and
board.jsonl) went; nothing here touches the disk. D874: the run saves its board to board.json again on every change (j2.py
_save_board), and an answered question is reused when it is asked again (same_answered).
"""
import re

SCHEMA = "board/1"
ROUTED = "routed to Identity"      # a question for the Requester: only Identity talks to them
STATUSES = ("open", "answered", "unanswered", "refused", ROUTED)
ROLES = ("function", "builder")


def new_board():
    """An empty board/1 object."""
    return {"schema": SCHEMA, "entries": []}


def new_entry(entry_id, asked_by, atom, to, about, question, cycle, attempt, asked_by_role="builder"):
    """A board entry as it is first asked: status open, nothing answered yet, used_by empty. asked_by_role is
    "function" (one of the five) or "builder"; answered_from is filled in when the answer comes back."""
    return {"id": entry_id, "asked_by": asked_by, "atom": atom, "to": to, "about": about, "question": question,
            "answer": None, "answered_by": None, "status": "open", "artifact_update": None, "used_by": [],
            "cycle": cycle, "attempt": attempt, "asked_by_role": asked_by_role, "answered_from": None,
            # a change to a document: every atom the content edges reach, with what its re-check found
            "impact": []}


# D841: write() and log_event() (board.json, board.jsonl) went with the J2_BOARD switch: a run keeps its board in memory only
# (D874: j2.py saves board.json itself; board.jsonl stays gone)


def norm(text):
    """D874: a question or target as it is compared: lower case, punctuation as spaces, one space between words."""
    return " ".join(re.sub(r"[^\w\s]", " ", str(text or "").lower()).split())


def same_answered(board, to, question):
    """D874: the answered entry that asked the same target the same question (both as norm() reads them), else None. Nothing
    else is compared: a question in other words is a new question."""
    key = (norm(to), norm(question))
    return next((e for e in board["entries"] if e.get("status") == "answered" and e.get("answer")
                 and (norm(e.get("to")), norm(e.get("question"))) == key), None)
