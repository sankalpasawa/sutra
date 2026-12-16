"""D698 (P206): the Requester writes while the team works. The engine host hands the inbox line `aside` to the run at once, ahead of the
queue; Identity, the one agent that talks to the Requester, answers it on its own thread while the run goes on. An aside that finds the run
waiting is the Requester's next message, as a user line is."""
import json
import threading
from types import SimpleNamespace

from sutra_app.engine.host.inbox import Inbox
from test_engine_patches import FT, inbox_run, j2ft  # noqa: F401  (fixtures used by name)


class Run:
    def __init__(self, status):
        self.status, self.asides, self.said = status, [], []

    def owner_aside(self, text):
        self.asides.append(text)
        return True

    def user_says(self, text):
        self.said.append(text)
        return True


def test_an_aside_goes_to_the_working_run_at_once_ahead_of_a_waiting_line(tmp_path):
    path = tmp_path / "inbox.jsonl"
    path.write_text("".join(json.dumps(x) + "\n" for x in ({"n": 1, "kind": "user", "text": "a"}, {"n": 2, "kind": "aside", "text": "how far?"})))
    inbox = Inbox(path, lambda type, data: None)
    inbox.poll()
    run = Run("running")
    assert inbox.deliver(run) is True and run.asides == ["how far?"] and run.said == []
    assert inbox.deliver(run) is False and len(inbox) == 1, "the user line still waits for the run to stop"


def test_an_aside_that_finds_the_run_waiting_is_its_next_message(tmp_path):
    path = tmp_path / "inbox.jsonl"
    path.write_text(json.dumps({"n": 1, "kind": "aside", "text": "keep going"}) + "\n")
    inbox = Inbox(path, lambda type, data: None)
    inbox.poll()
    run = Run("waiting")
    assert inbox.deliver(run) is True and run.said == ["keep going"] and run.asides == []


def test_identity_answers_the_aside_in_its_own_words_and_the_run_is_not_touched(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.status = "running"
    asked = []

    def ask(tag, system, user, mock, **kw):
        asked.append((tag["function"], tag["purpose"], user))
        return '{"say": "We are building the part that reads Slack. I passed your note to the team."}'
    monkeypatch.setattr(j2ft, "_ask", ask)
    started = []
    monkeypatch.setattr(j2ft.threading, "Thread", lambda target, args, **kw: SimpleNamespace(start=lambda: started.append(target(*args))))
    assert run.owner_aside("how far is it?") is True
    assert [(m["who"], m.get("aside")) for m in run.chat[-2:]] == [("user", True), ("identity", True)]
    assert run.chat[-2]["text"] == "how far is it?" and "reads Slack" in run.chat[-1]["text"]
    assert asked[0][:2] == ("identity", "aside") and "THE REQUESTER WROTE:\nhow far is it?" in asked[0][2]
    assert run.status == "running"


def test_a_failed_answer_says_so_plainly_and_the_run_goes_on(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.status = "running"

    def broken(*a, **k):
        raise RuntimeError("no model")
    monkeypatch.setattr(j2ft, "_ask", broken)
    monkeypatch.setattr(j2ft.threading, "Thread", lambda target, args, **kw: SimpleNamespace(start=lambda: target(*args)))
    run.owner_aside("hello")
    last = run.chat[-1]      # D714 (R-67): said by Identity, to the owner, so it shows in the owner's chat
    assert last["who"] == "identity" and last.get("to_user") and "I couldn't answer just now." in last["text"]
    assert run.status == "running"


def test_every_agent_reads_what_the_owner_wrote_from_its_next_call(tmp_path):
    from sutra_app.engine.hooks import OWNER_NOTES_KEY, EventHooks
    (tmp_path / "node_context.json").write_text(json.dumps({"*": "project", OWNER_NOTES_KEY: "Owner's note: skip akash@"}))
    hooks = EventHooks(SimpleNamespace(trace=lambda *a, **k: None), lambda: None, None, tmp_path / "node_context.json")
    for fn in ("adaptation", "W-18"):      # a function and a builder
        text = hooks.system_addendum(fn)
        assert "## The owner wrote this while the team works" in text and "skip akash@" in text and "project" in text


def test_lines_post_one_at_a_time():
    from sutra_app.engine import j2
    assert isinstance(j2.ASIDE_POST_LOCK, type(threading.RLock()))
