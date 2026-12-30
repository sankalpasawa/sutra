"""The engine source of the session feed (S-BE2, design 7): the calls of one engine agent, read from its run folder's `calls.jsonl` and `agent_live.json`.

Every test names the line of `session_feed/engine.py` that, broken, turns it red. Content is sanitised (`/work/x`, `model-x`); credentials are built at run time
(`"ghp_" + "a" * 36`), so no file of the repository holds a string that looks like a real one.
"""
import calendar
import json
import os
import shutil
import time
from pathlib import Path

import pytest
from orchestrator.test_agent_sessions import active, go
from orchestrator.test_tasks import TEnv, ev, tenv  # noqa: F401  (tenv is a fixture)

from sutra_app.orchestrator.api.deps import RedactedJSONResponse
from sutra_app.orchestrator.redact import Redactor
from sutra_app.orchestrator.session_feed import cursor, engine
from sutra_app.orchestrator.session_feed.clean import STRING_CAP, SURROGATE
from sutra_app.orchestrator.session_feed.cursor import PAGE_EVENTS_MAX

FIXTURES = Path(__file__).parent / "fixtures" / "session_feed"
CALLS = FIXTURES / "calls-engine.jsonl"
LIVE = FIXTURES / "agent_live.json"
GOLDEN = Path(__file__).resolve().parents[2] / "webui" / "src" / "__tests__" / "fixtures" / "session" / "page-engine.json"
ENV_SECRET = "fixture-env-secret-value-0001"
WRITTEN = calendar.timegm((2026, 12, 1, 10, 30, 0))        # the moment `calls.jsonl` was last written in the tests that read the time of a row: 2026-12-01 10:30:00 UTC


@pytest.fixture
def utc(monkeypatch):
    """The engine writes `t` in the machine's local time; the tests run in UTC so a row's time is the same on every machine."""
    monkeypatch.setenv("TZ", "UTC")
    time.tzset()
    yield
    monkeypatch.undo()
    time.tzset()


@pytest.fixture
def scrub():
    return Redactor(environ={"FIXTURE_API_TOKEN": ENV_SECRET}).scrub


def call(i: int, fn: str = "W-3", **over) -> bytes:
    rec = {"id": i, "fn": fn, "step": 3, "cycle": 0, "t": f"10:00:{i % 60:02d}", "seconds": 1.5, "model": "model-x", "provider": "prov-x", "usd": 0.01, "tokens": None,
           "chars": {"prompt": 5, "reply": 5}, "inputs": [], "reply": None, "reason": None, "system": "sys", "prompt": f"prompt {i}", "raw": f"reply {i}", **over}
    return (json.dumps(rec, ensure_ascii=False) + "\n").encode()


def offsets(lines: list[bytes]) -> list[tuple[int, int]]:
    out, pos = [], 0
    for data in lines:
        out.append((pos, pos + len(data)))
        pos += len(data)
    return out


def ids(page: dict) -> list[int]:
    return [e["raw"]["id"] for e in page["events"]]


class Rig:
    """One live run of the demo team with a step session `W-3` and the function session `identity`, and a `calls.jsonl` in its run folder."""

    def __init__(self, t: TEnv, scrub) -> None:
        self.t, self.scrub = t, scrub
        self.task = t.started(title="Cafe page")
        self.run_dir = t.run_dir(self.task)
        go(t, self.task, ev("step", step="W-3", name="Footer", status="running"), ev("step", step="W-4", name="Menu", status="running"),
           ev("node", fn="identity", status="running", detail="reading", calls=1, seconds=0.1), ev("say", id=1, who="identity", text="Reading the brief", next="adaptation"))
        node = lambda ref: t.one("SELECT id FROM graph_nodes WHERE task_id = ? AND step_ref = ?", self.task, ref)         # noqa: E731
        self.w3, self.w4, self.identity = active(t, node("W-3")), active(t, node("W-4")), active(t, "web.identity")
        self.calls = self.run_dir / "calls.jsonl"

    def page(self, sid: str, **kw) -> dict:
        return engine.page_of_engine(self.t.db, self.t.store, sid, scrub=self.scrub, **kw)

    def write(self, data: bytes) -> None:
        self.calls.write_bytes(data)

    def stamp(self, when: float = WRITTEN) -> None:
        os.utime(self.calls, (when, when))

    def append(self, data: bytes) -> None:
        with open(self.calls, "ab") as fh:
            fh.write(data)

    def live(self, agents: dict | None) -> None:
        body = {"schema": "agent-live/1", "at": 1796463000.5, "agents": agents or {}}
        (self.run_dir / "agent_live.json").write_text(json.dumps(body), encoding="utf-8")


@pytest.fixture
def rig(tenv, scrub):  # noqa: F811
    return Rig(tenv, scrub)


# ---- which rows ------------------------------------------------------------------------------------------------------------------------

def test_only_the_agents_own_rows_are_returned(rig):
    shutil.copy(CALLS, rig.calls)
    assert ids(rig.page(rig.w3)) == [3, 6]            # row 5 is the auditor's and carries `{"fn": "W-3"}` inside its `inputs`: the line passes the cheap test, the parsed row does not
    assert ids(rig.page(rig.w4)) == [2]
    assert ids(rig.page(rig.identity)) == [1, 4]
    page = rig.page(rig.w3)
    assert (page["source"], page["reason"], page["skipped"], page["provider_session_id"], page["resume"]) == ("engine", "", {}, None, None)
    assert {e["kind"] for e in page["events"]} == {"call"}


def test_a_step_session_maps_to_its_W_n_rows_and_a_function_session_to_its_function(rig):
    shutil.copy(CALLS, rig.calls)
    step, function = rig.page(rig.w3), rig.page(rig.identity)
    assert step["agent"] == {"name": "W-3", "kind": "step", "run_id": rig.t.row(rig.task).run_id, "task_id": rig.task}
    assert function["agent"] == {"name": "identity", "kind": "function", "run_id": rig.t.row(rig.task).run_id, "task_id": rig.task}
    assert ids(step) == [3, 6] and ids(function) == [1, 4]


def test_a_function_session_of_an_older_run_reads_that_runs_folder(rig):
    shutil.copy(CALLS, rig.calls)
    old_identity = rig.identity
    rig.t.projector.mark_ended(rig.task, "done", "ok")
    second = rig.t.new(text="Now the menu page", title="Menu page").id
    rig.t.run(rig.t.service.start_ready())
    go(rig.t, second, ev("run.started", pid=rig.t.row(second).pid, schema="events/1", mock=True, seed="none"), ev("node", fn="identity", status="running", detail="again", calls=1, seconds=0.1))
    (rig.t.run_dir(second) / "calls.jsonl").write_bytes(call(77, "identity"))
    new_identity = active(rig.t, "web.identity")
    assert new_identity != old_identity
    assert ids(rig.page(old_identity)) == [1, 4]                      # the archived session of the first run reads the first run's folder
    assert ids(rig.page(new_identity)) == [77]
    assert rig.page(old_identity)["agent"]["run_id"] == rig.t.row(rig.task).run_id


def test_a_run_that_went_on_from_another_does_not_show_the_calls_of_that_one(rig):
    """`_AgentRows._look`: the row's number against `_first_own`. The copies would stand there with the date of this run."""
    rig.write(call(3) + call(7) + call(8) + call(9, "W-4"))
    used = lambda n: ev("usage", fn="W-3", call_ref=f"{rig.run_dir.name}:{n}")                 # noqa: E731
    write = lambda *events: (rig.run_dir / "events.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events), encoding="utf-8")       # noqa: E731
    write(ev("run.started", seed="rehydrated"), used(8), used(7))
    assert ids(rig.page(rig.w3)) == [7, 8]
    data = engine.jsonl_of_engine(rig.t.db, rig.t.store, rig.w3, scrub=rig.scrub).data
    assert [json.loads(line)["id"] for line in data.splitlines()] == [7, 8]
    write(ev("run.started", seed="fresh"), used(8), used(7))
    assert ids(rig.page(rig.w3)) == [3, 7, 8]


def test_no_run_and_no_calls_are_pages_with_a_reason_not_errors(rig, tenv):  # noqa: F811
    waiting = tenv.new(text="queued only", title="Not started").id           # a step node of a task that has no run folder yet
    node = tenv.one("SELECT id FROM graph_nodes WHERE task_id = ?", waiting)
    sid = tenv.one("SELECT chat_session_id FROM graph_nodes WHERE id = ?", node)
    page = rig.page(sid)
    assert (page["source"], page["reason"], page["events"], page["live_call"], page["live"]) == ("none", "no_run", [], None, False)
    assert rig.page("cs_000000000fff")["reason"] == "no_run"                  # not an agent's session at all: nothing to read (the route has already refused an unknown id)
    page = rig.page(rig.w3)                                                   # a run with no calls.jsonl yet
    assert (page["source"], page["reason"], page["events"]) == ("none", "no_calls", [])
    rig.write(call(1, "identity"))                                            # the file exists, but W-3 has no row in it
    page = rig.page(rig.w3)
    assert (page["source"], page["reason"], page["events"], page["prev_before"]) == ("engine", "no_calls", [], None)
    assert rig.page(rig.w3, q="anything")["reason"] == ""                    # a search that finds nothing is not "no calls"
    rig.write(b"")
    assert rig.page(rig.w3)["reason"] == "no_calls"


# ---- cleaned like a Claude record --------------------------------------------------------------------------------------------------------

def test_rows_are_cleaned_like_claude_records(rig, utc):
    token = "ghp_" + "a" * 36
    rig.write(call(1, prompt=f"use {token} and {ENV_SECRET}", raw="r" * (STRING_CAP + 5000), system="s", tools={"calls": [{"n": 1, "name": "Bash", "input": {"command": f"echo {ENV_SECRET}"}, "ok": True}]})
              + call(2, prompt="short"))
    rig.stamp()
    page = rig.page(rig.w3)
    wire = json.dumps(page, ensure_ascii=False)
    assert token not in wire and ENV_SECRET not in wire and "aaaa" not in wire
    first, second = page["events"]
    assert first["raw"]["prompt"] == "use [redacted] and [redacted]" and first["raw"]["tools"]["calls"][0]["input"]["command"] == "echo [redacted]"
    assert first["raw"]["raw"] == "r" * STRING_CAP + "…[cut 5000 chars]" and first["cut"] is True
    assert second["cut"] is False and first["ts"] == "2026-12-01T10:00:01.000Z" and first["kind"] == "call"


def test_q_matches_the_redacted_text(rig):
    rig.write(call(1, prompt=f"holds {ENV_SECRET}") + call(2, prompt="A Needle here") + call(3))
    assert ids(rig.page(rig.w3, q=ENV_SECRET)) == []
    assert ids(rig.page(rig.w3, q="[redacted]")) == [1]
    assert ids(rig.page(rig.w3, q="needle")) == [2]
    assert ids(rig.page(rig.w3, q="needle", after=0)) == [2]


# ---- the live call -----------------------------------------------------------------------------------------------------------------------

def test_live_call_only_while_listed_in_agent_live(rig):
    shutil.copy(CALLS, rig.calls)
    assert rig.page(rig.w3)["live_call"] is None and rig.page(rig.w3)["live"] is False
    shutil.copy(LIVE, rig.run_dir / "agent_live.json")
    page = rig.page(rig.w3)
    assert page["live"] is True and page["live_call"] == {"call": 7, "since": 1796462999.1, "step": 3, "text": "Drafting the footer with the opening hours", "tool": "Read", "tools": 2, "session": None}
    other = rig.page(rig.w4)                                                  # another agent of the same run is not listed: it is not working now
    assert other["live"] is False and other["live_call"] is None
    rig.live({"W-3": {"call": 8, "since": 1.0, "step": 3, "text": f"secret {ENV_SECRET}", "tool": "", "tools": 0}, "W-4": {"call": 9, "since": 2.0, "step": 4, "text": "menu", "tool": "", "tools": 0}})
    assert rig.page(rig.w3)["live_call"]["text"] == "secret [redacted]" and rig.page(rig.w4)["live_call"]["text"] == "menu"
    rig.live({})                                                              # the call ended: its row is in calls.jsonl, the entry is gone
    assert rig.page(rig.w3)["live_call"] is None and rig.page(rig.w3)["live"] is False
    rig.live({"W-3": {"call": 8, "text": "left behind", "tools": 1}})
    rig.t.projector.mark_ended(rig.task, "crashed", "killed")                  # a killed run leaves its last entries behind: the run is over, so nothing is live
    assert rig.page(rig.w3)["live_call"] is None and rig.page(rig.w3)["live"] is False
    assert rig.page(rig.w3)["run_live"] is False
    (rig.run_dir / "agent_live.json").write_text("not json", encoding="utf-8")
    assert rig.page(rig.w3)["live_call"] is None


def test_a_live_call_names_its_session_and_the_run_goes_on_between_calls(rig):
    """D891: the id only (never the folder), and only a plain one; `run_live` stays true when no call runs, so a page keeps looking for the next."""
    rig.live({"W-3": {"call": 8, "since": 1.0, "step": 3, "text": "", "tool": "", "tools": 0, "session": "s-1", "cwd": "out"},
              "W-4": {"call": 9, "since": 1.0, "step": 4, "text": "", "tool": "", "tools": 0, "session": "../s-1", "cwd": "out"}})
    assert rig.page(rig.w3)["live_call"] == {"call": 8, "since": 1.0, "step": 3, "text": "", "tool": "", "tools": 0, "session": "s-1"}
    assert rig.page(rig.w4)["live_call"]["session"] is None
    rig.live({})
    assert rig.page(rig.w3)["live"] is False and rig.page(rig.w3)["run_live"] is True


def test_a_live_call_is_shown_before_the_first_row_is_written(rig):
    rig.live({"W-3": {"call": 1, "since": 1.0, "step": 3, "text": "first words", "tool": "", "tools": 0}})
    page = rig.page(rig.w3)                                                   # calls.jsonl does not exist: the row is written when the call ENDS
    assert (page["source"], page["reason"], page["events"], page["live"], page["live_call"]["text"]) == ("engine", "no_calls", [], True, "first words")


def _say(i: int, who: str, text: str, **over) -> str:
    return json.dumps({"id": i, "t": f"10:00:{i % 60:02d}", "who": who, "text": text, "step": 1, **over}) + "\n"


def test_a_page_carries_what_the_agent_was_told_and_what_it_said(rig, monkeypatch):
    """D892: only the agent's own talk, with who it is from and for as the chat recorded it; the owner speaks to Identity; redacted, then cut."""
    chat = rig.run_dir / "chat.jsonl"
    assert rig.page(rig.w3)["messages"] == []                                  # no chat yet
    chat.write_text(json.dumps({"meta": True, "run": "r"}) + "\n" + _say(1, "user", f"Build it, key {ENV_SECRET}") + _say(2, "priority", "@W-3 Builder go", next="W-3")
                    + "not json\n" + _say(3, "system", "Paused") + _say(4, "W-3", "@Coordination built", next="coordination") + _say(5, "user", "@W-3 make it blue")
                    + '{"id": 6, "who": "W-3", "text": "torn', encoding="utf-8")
    got = rig.page(rig.w3)["messages"]
    assert [(m["id"], m["who"], m["to"], m["text"]) for m in got] == [(2, "priority", ["W-3"], "@W-3 Builder go"), (4, "W-3", ["coordination"], "@Coordination built"),
                                                                      (5, "user", ["W-3"], "@W-3 make it blue")]
    assert set(got[0]) == {"id", "ts", "who", "to", "text"} and got[0]["ts"].endswith("Z")
    assert [(m["id"], m["to"], m["text"]) for m in rig.page(rig.identity)["messages"]] == [(1, ["identity"], "Build it, key [redacted]")]
    with open(chat, "a", encoding="utf-8") as fh:
        fh.write('"}\n' + _say(7, "W-3", "x" * (engine.TALK_CHARS + 5)))
    monkeypatch.setattr(engine, "TALK_NEWER", 2)
    assert [m["id"] for m in rig.page(rig.w3)["messages"]] == [2, 4, 5, 6, 7]  # the chat grew: it is read again
    rig.write(call(1))
    newer = rig.page(rig.w3, after=0)["messages"]
    assert [m["id"] for m in newer] == [6, 7] and newer[1]["text"] == "x" * engine.TALK_CHARS + "…"
    assert rig.page(rig.w3, before=5)["messages"] == []


def test_who_a_message_was_for_is_read_as_the_engine_reads_it():
    """D892: the feed imports nothing of the engine (test_session_feed_readonly), so its own reading is held to the engine's here."""
    from sutra_app.engine.j2_agent import recipients
    texts = ["plain", "@Requester hi", "@user hi", "@Identity: x", "@AUDIT x", "@W-12 Builder go", "@w-3 go", "@Validator x", "@Nobody x", "see @Audit", "", " @Audit x"]
    extras = [{}, {"next": "priority"}, {"next": "user", "to_user": True}, {"audience": "adaptation", "next": "adaptation"}, {"next": "identity"}, {"next": None, "audience": ""}]
    for text in texts:
        for extra in extras:
            for who in ("identity", "W-3", "user"):
                m = {"id": 1, "who": who, "text": text, **extra}
                assert engine._recipients(m) == recipients(m), m


# ---- the guards --------------------------------------------------------------------------------------------------------------------------

def test_symlinked_calls_jsonl_is_refused(rig, tmp_path):
    outside = tmp_path / "outside.jsonl"
    outside.write_bytes(call(1))
    rig.calls.symlink_to(outside)
    page = rig.page(rig.w3)
    assert (page["source"], page["reason"], page["events"]) == ("none", "file_missing", [])
    rig.calls.unlink()
    (rig.run_dir / "decoy.jsonl").write_bytes(call(2))
    rig.calls.symlink_to(rig.run_dir / "decoy.jsonl")                        # a link to a file inside the folder is refused too: only a regular file is read
    page = rig.page(rig.w3)
    assert (page["source"], page["reason"], page["events"]) == ("none", "file_missing", [])
    assert engine.jsonl_of_engine(rig.t.db, rig.t.store, rig.w3, scrub=rig.scrub).source == "none"
    rig.calls.unlink()
    rig.write(call(3))
    (rig.run_dir / "agent_live.json").symlink_to(LIVE)                       # a linked live file shows nothing
    page = rig.page(rig.w3)
    assert ids(page) == [3] and page["live_call"] is None


# ---- the byte cursor ---------------------------------------------------------------------------------------------------------------------

def test_cursor_is_a_byte_offset_into_calls_jsonl_and_paging_matches_claude_semantics(rig):
    lines = [call(i, "W-3" if i % 2 else "W-4") for i in range(1, 31)]
    rig.write(b"".join(lines))
    mine = [i for i in range(1, 31) if i % 2]                                  # the agent's rows: 1, 3, ..., 29
    page = rig.page(rig.w3, limit=4)
    assert ids(page) == [23, 25, 27, 29]
    assert [(e["off"], e["end"]) for e in page["events"]] == [offsets(lines)[i - 1] for i in (23, 25, 27, 29)]       # offsets are those of the whole file, other agents' lines included
    size = sum(map(len, lines))
    assert (page["size"], page["next_after"], page["prev_before"], page["reset"]) == (size, size, offsets(lines)[22][0], False)
    older = rig.page(rig.w3, before=page["prev_before"], limit=4)
    assert ids(older) == [15, 17, 19, 21] and older["next_after"] == page["prev_before"] and older["meta"] is None
    rig.append(call(31) + call(32, "W-4") + call(33))
    newer = rig.page(rig.w3, after=page["next_after"])
    assert ids(newer) == [31, 33] and newer["meta"] is None and newer["next_after"] == size + len(call(31)) * 3
    assert rig.page(rig.w3, after=newer["next_after"])["events"] == [] and rig.page(rig.w3, after=newer["next_after"])["next_after"] == newer["next_after"]
    seen, cursor_ = [], 0                                                      # tailing from the start in pages of 3 yields each row exactly once
    for _ in range(20):
        step = rig.page(rig.w3, after=cursor_, limit=3)
        seen += ids(step)
        cursor_ = step["next_after"]
    assert seen == mine + [31, 33]
    oldest = page
    for _ in range(10):                                                        # paging back reaches the start and says so
        if oldest["prev_before"] is None:
            break
        oldest = rig.page(rig.w3, before=oldest["prev_before"], limit=4)
    assert ids(oldest) == [1, 3, 5] and oldest["prev_before"] is None
    gone = rig.page(rig.w3, after=size + 10_000, limit=2)
    assert gone["reset"] is True and ids(gone) == [31, 33] and gone["next_after"] == rig.calls.stat().st_size


def test_a_partial_last_line_is_withheld_until_it_has_its_newline(rig):
    done = [call(1), call(2)]
    torn = call(3)
    rig.write(b"".join(done) + torn[:30])
    page = rig.page(rig.w3)
    assert ids(page) == [1, 2] and page["next_after"] == sum(map(len, done))
    assert rig.page(rig.w3, after=page["next_after"])["events"] == []
    rig.append(torn[30:])
    assert ids(rig.page(rig.w3, after=page["next_after"])) == [3]


def test_meta_comes_from_the_rows_read_and_never_adds_a_cost_up(rig, utc):
    shutil.copy(CALLS, rig.calls)
    rig.stamp()
    assert rig.page(rig.identity)["meta"] == {"model": "model-x", "version": None, "cwd": None, "started_at": "2026-12-01T10:00:01.000Z",
                                              "last_at": "2026-12-01T10:00:07.000Z", "usd": None}
    assert rig.page(rig.w3)["meta"]["started_at"] is None and rig.page(rig.w3)["meta"]["last_at"] == "2026-12-01T10:00:11.000Z"      # the page does not start at byte 0: the first time is not known
    assert rig.page(rig.identity, after=0)["meta"] is None


def test_a_page_is_bounded(rig, monkeypatch):
    rig.write(b"".join(call(i, prompt="p" * 1000) for i in range(1, 11)))
    monkeypatch.setattr(engine.cursor, "PAGE_BYTES", 2600)
    tail = rig.page(rig.w3, limit=10)
    assert 1 <= len(tail["events"]) < 10 and tail["truncated"] is True
    monkeypatch.undo()
    rig.write(b"".join(call(i) for i in range(1, PAGE_EVENTS_MAX + 6)))
    assert len(rig.page(rig.w3, limit=500)["events"]) == PAGE_EVENTS_MAX


# ---- the whole page ----------------------------------------------------------------------------------------------------------------------

def test_the_download_is_one_redacted_row_per_line_of_the_agent(rig, monkeypatch):
    shutil.copy(CALLS, rig.calls)
    whole = engine.jsonl_of_engine(rig.t.db, rig.t.store, rig.identity, scrub=rig.scrub)
    rows = [json.loads(r) for r in whole.data.decode().splitlines()]
    assert whole.source == "engine" and not whole.truncated and [r["id"] for r in rows] == [1, 4] and ENV_SECRET not in whole.data.decode()
    monkeypatch.setattr(engine.session_feed, "JSONL_BYTES", 600)
    cut = engine.jsonl_of_engine(rig.t.db, rig.t.store, rig.identity, scrub=rig.scrub)
    assert cut.truncated is True and 0 < len(cut.data) <= 600 and cut.data.endswith(b"\n")
    assert engine.jsonl_of_engine(rig.t.db, rig.t.store, "cs_000000000fff", scrub=rig.scrub).reason == "no_run"


# ---- the time of a row (F-SEC 5) ---------------------------------------------------------------------------------------------------------

def test_a_row_time_is_a_real_iso_stamp_made_from_the_clock_of_the_row_and_the_date_of_the_file(rig, utc):
    rig.write(call(1) + call(2, t="23:59:58"))
    rig.stamp()                                                                  # 2026-12-01 10:30:00 UTC
    page = rig.page(rig.w3)
    assert [(e["ts"], e["raw"]["t"]) for e in page["events"]] == [("2026-12-01T10:00:01.000Z", "10:00:01"), ("2026-11-30T23:59:58.000Z", "23:59:58")]
    # a time later than the file's last write is the day before: a row cannot be newer than its file
    assert page["meta"]["started_at"] == "2026-12-01T10:00:01.000Z" and page["meta"]["last_at"] == "2026-11-30T23:59:58.000Z"


def test_the_clock_of_a_row_is_the_machines_local_time(rig, monkeypatch):
    monkeypatch.setenv("TZ", "Asia/Kolkata")                                     # UTC+5:30, no daylight saving
    time.tzset()
    try:
        rig.write(call(1))
        rig.stamp()                                                              # 10:30 UTC is 16:00 there
        assert rig.page(rig.w3)["events"][0]["ts"] == "2026-12-01T04:30:01.000Z"
    finally:
        monkeypatch.undo()
        time.tzset()


def test_a_row_across_midnight_is_dated_by_the_file_and_a_date_field_wins(rig, utc):
    rig.write(call(1, t="23:59:50") + call(2, t="00:00:10") + call(3, date="2026-10-02", t="08:00:00"))
    rig.stamp(calendar.timegm((2026, 12, 2, 0, 0, 30)))
    assert [e["ts"] for e in rig.page(rig.w3)["events"]] == ["2026-12-01T23:59:50.000Z", "2026-12-02T00:00:10.000Z", "2026-10-02T08:00:00.000Z"]


def test_a_row_whose_time_cannot_be_read_has_no_time_rather_than_a_wrong_one(rig, utc):
    rig.write(call(1, t="soon") + call(2, t=None) + call(3, t="24:61:00") + call(4, date="2026-02-30", t="10:00:00") + call(5, t="10:00:05"))
    rig.stamp()
    page = rig.page(rig.w3)
    assert [e["ts"] for e in page["events"]] == [None, None, None, None, "2026-12-01T10:00:05.000Z"]          # an impossible `date` is no time either
    assert page["meta"]["last_at"] == "2026-12-01T10:00:05.000Z"
    rig.write(call(1, t="soon"))
    rig.stamp()
    only = rig.page(rig.w3)
    assert only["events"][0]["ts"] is None and only["meta"]["started_at"] is None and only["meta"]["last_at"] is None


# ---- a row that cannot be served (F-SEC 2, 3, 4) -------------------------------------------------------------------------------------------

SURROGATE_ROW = (json.dumps({"id": 9, "fn": "W-3", "step": 3, "t": "10:00:09", "prompt": "abc\ud83d tail"}) + "\n").encode("ascii")       # json.dumps escapes it: `\ud83d`


def test_an_engine_row_with_a_lone_surrogate_is_one_unreadable_row(rig, utc):
    assert b"\\ud83d" in SURROGATE_ROW
    rig.write(call(1) + SURROGATE_ROW + call(2, "identity") + call(3))
    rig.stamp()
    page = rig.page(rig.w3)
    assert [(e["kind"], e["raw"].get("id", e["raw"].get("type"))) for e in page["events"]] == [("call", 1), ("unreadable", "unreadable"), ("call", 3)]
    assert page["events"][1]["raw"]["reason"] == SURROGATE and page["events"][1]["ts"] is None
    RedactedJSONResponse(content=page).render(page)
    rows = [json.loads(r) for r in engine.jsonl_of_engine(rig.t.db, rig.t.store, rig.w3, scrub=rig.scrub).data.decode().splitlines()]
    assert [r.get("id", r.get("type")) for r in rows] == [1, "unreadable", 3]
    assert ids(rig.page(rig.identity)) == [2]                                    # another agent's rows do not show it


def test_an_engine_row_longer_than_the_reader_can_hold_is_one_unreadable_row_in_the_download_and_a_forward_page(rig, utc):
    huge = call(5, prompt="p" * (cursor.FORWARD_BYTES + 5000))
    other = call(6, "identity", prompt="q" * (cursor.FORWARD_BYTES + 5000))
    rig.write(call(1) + huge + other + call(7))
    rig.stamp()
    rows = [json.loads(r) for r in engine.jsonl_of_engine(rig.t.db, rig.t.store, rig.w3, scrub=rig.scrub).data.decode().splitlines()]
    assert [r.get("id", r.get("type")) for r in rows] == [1, "unreadable", 7]                # the other agent's long row is not this agent's
    after, seen = 0, []
    for _ in range(10):                                                          # tailing from the start: a window never holds the whole long row, so it takes steps
        forward = rig.page(rig.w3, after=after, limit=10)
        seen += [(e["kind"], e["raw"].get("id")) for e in forward["events"]]
        if forward["next_after"] == after:
            break
        after = forward["next_after"]
    assert seen == [("call", 1), ("unreadable", None), ("call", 7)] and after == rig.calls.stat().st_size


def test_a_call_row_after_a_row_longer_than_four_megabytes_is_still_found(rig):
    rig.write(call(1, prompt="p" * 4_500_000) + call(2, tools={"session": "s-1", "cwd": "work"}))
    path = str(rig.calls)
    row, whole = engine._row_of_call(path, "W-3", 2)
    assert whole is True and row["id"] == 2 and row["tools"]["cwd"] == "work"
    assert engine._row_of_call(path, "W-3", 1)[0]["id"] == 1                      # 4.5 MB is under the 8 MB a row may have
