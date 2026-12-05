"""The session feed reader (F11, design 7): the byte cursor, the redaction and the Claude source of `sutra_app/orchestrator/session_feed`.

Every test names the line of the code that, broken, turns it red. Content is sanitised: paths `/work/x`, ids `u-0001`, no private text. Credentials are built at
run time (`"ghp_" + "a" * 36`), so no file of the repository holds a string that looks like a real one.
"""
import ast
import inspect
import json
import os
from pathlib import Path

import pytest
from orchestrator.test_graph_store import World

from sutra_app.orchestrator import session_feed
from sutra_app.orchestrator.api.deps import RedactedJSONResponse
from sutra_app.orchestrator.chats import ChatStore
from sutra_app.orchestrator.errors import AppError, NotFound
from sutra_app.orchestrator.redact import Redactor
from sutra_app.orchestrator.session_feed import clean, cursor, jsonl_of_claude, page_of_claude
from sutra_app.orchestrator.session_feed.clean import STRING_CAP, WITHHELD

FIXTURE = Path(__file__).parent / "fixtures" / "session_feed" / "chat-claude.jsonl"
GOLDEN = Path(__file__).resolve().parents[2] / "webui" / "src" / "__tests__" / "fixtures" / "session" / "page-claude.json"
UUID = "u-0001"
ENV_SECRET = "fixture-env-secret-value-0001"
FOLDER = "/work/x"
SLUG = "-work-x"


@pytest.fixture
def world(db, clock):
    return World(db, clock)


@pytest.fixture
def chats(db):
    return ChatStore(db)


@pytest.fixture
def projects(tmp_path):
    root = tmp_path / "projects"
    root.mkdir()
    return root


@pytest.fixture
def scrub():
    return Redactor(environ={"FIXTURE_API_TOKEN": ENV_SECRET}).scrub


def line(i: int, text: str | None = None, **over) -> bytes:
    rec = {"type": "user", "timestamp": f"2026-12-01T10:00:{i % 60:02d}.000Z", "message": {"role": "user", "content": text if text is not None else f"msg {i}"}, **over}
    return (json.dumps(rec, separators=(",", ":")) + "\n").encode()


def offsets(lines: list[bytes]) -> list[tuple[int, int]]:
    out, pos = [], 0
    for data in lines:
        out.append((pos, pos + len(data)))
        pos += len(data)
    return out


def texts(page: dict) -> list[str]:
    return [e["raw"]["message"]["content"] for e in page["events"]]


class Rig:
    """One chat session of the demo world whose Claude file sits under a temp projects folder."""

    def __init__(self, world, chats, projects, scrub, node="web", folder=FOLDER, uuid=UUID):
        self.db, self.projects, self.scrub = world.db, projects, scrub
        self.sid = world.session_of[node]
        chats.set_provider(self.sid, "claude", "sonnet", uuid, work_folder=folder)
        self.dir = projects / (SLUG if folder == FOLDER else "-other")
        self.dir.mkdir(exist_ok=True)
        self.path = self.dir / f"{uuid}.jsonl"

    def write(self, data: bytes) -> None:
        self.path.write_bytes(data)

    def append(self, data: bytes) -> None:
        with open(self.path, "ab") as fh:
            fh.write(data)

    def page(self, **kw) -> dict:
        return page_of_claude(self.db, self.sid, projects_dir=self.projects, scrub=self.scrub, **kw)


@pytest.fixture
def rig(world, chats, projects, scrub):
    return Rig(world, chats, projects, scrub)


# ---- the byte cursor ---------------------------------------------------------------------------------------------------------------------

def test_tail_returns_newest_limit_in_order_with_exact_offsets(rig):
    lines = [line(i) for i in range(30)]
    rig.write(b"".join(lines))
    page = rig.page(limit=5)
    assert texts(page) == [f"msg {i}" for i in range(25, 30)]
    assert [(e["off"], e["end"]) for e in page["events"]] == offsets(lines)[25:]
    assert (page["source"], page["size"], page["next_after"], page["prev_before"]) == ("claude", sum(map(len, lines)), sum(map(len, lines)), offsets(lines)[25][0])


def test_after_cursor_returns_only_newer_and_never_repeats(rig):
    lines = [line(i) for i in range(10)]
    rig.write(b"".join(lines))
    first = rig.page(limit=4)
    assert texts(first) == ["msg 6", "msg 7", "msg 8", "msg 9"]
    rig.append(line(10) + line(11) + line(12))
    newer = rig.page(after=first["next_after"])
    assert texts(newer) == ["msg 10", "msg 11", "msg 12"]
    assert rig.page(after=newer["next_after"])["events"] == []
    assert rig.page(after=newer["next_after"])["next_after"] == newer["next_after"]
    seen, cursor_ = [], 0                                          # tailing from the start in pages of 3 yields each record exactly once
    for _ in range(10):
        page = rig.page(after=cursor_, limit=3)
        seen += texts(page)
        cursor_ = page["next_after"]
    assert seen == [f"msg {i}" for i in range(13)]


def test_a_partial_last_line_is_withheld_until_it_has_its_newline(rig):
    done = [line(i) for i in range(3)]
    torn = line(3)
    rig.write(b"".join(done) + torn[:20])
    page = rig.page()
    assert texts(page) == ["msg 0", "msg 1", "msg 2"] and page["next_after"] == sum(map(len, done))
    assert rig.page(after=page["next_after"])["events"] == []
    rig.append(torn[20:])
    completed = rig.page(after=page["next_after"])
    assert texts(completed) == ["msg 3"] and completed["next_after"] == sum(map(len, done)) + len(torn)


def test_skipped_lines_still_advance_the_cursor(rig):
    blob = (json.dumps({"type": "api-request-blob", "blob": "z" * 50}) + "\n").encode()
    lines = [line(0), blob, blob]
    rig.write(b"".join(lines))
    tail = rig.page()
    assert texts(tail) == ["msg 0"] and tail["skipped"] == {"api-request-blob": 2} and tail["next_after"] == sum(map(len, lines))
    forward = rig.page(after=len(lines[0]))
    assert forward["events"] == [] and forward["skipped"] == {"api-request-blob": 2} and forward["next_after"] == sum(map(len, lines))


def test_before_pages_back_to_the_start_and_reports_null(rig):
    lines = [line(i) for i in range(25)]
    rig.write(b"".join(lines))
    page = rig.page(limit=10)
    assert texts(page)[0] == "msg 15" and page["prev_before"] == offsets(lines)[15][0]
    older = rig.page(before=page["prev_before"], limit=10)
    assert texts(older) == [f"msg {i}" for i in range(5, 15)] and older["prev_before"] == offsets(lines)[5][0]
    assert older["next_after"] == page["prev_before"]
    oldest = rig.page(before=older["prev_before"], limit=10)
    assert texts(oldest) == [f"msg {i}" for i in range(5)] and oldest["prev_before"] is None
    assert [(e["off"], e["end"]) for e in oldest["events"]] == offsets(lines)[:5]


def test_reset_when_after_is_past_the_end(rig):
    lines = [line(i) for i in range(6)]
    rig.write(b"".join(lines))
    size = sum(map(len, lines))
    page = rig.page(after=size + 10, limit=3)
    assert page["reset"] is True and texts(page) == ["msg 3", "msg 4", "msg 5"] and page["next_after"] == size
    assert rig.page(after=size)["reset"] is False


def test_an_earlier_page_widens_its_window_over_withheld_records(rig):
    blob = (json.dumps({"type": "api-request-blob", "blob": "z" * 1_000_000}) + "\n").encode()
    rig.write(line(0) + line(1) + line(2) + blob * 5)
    size = rig.path.stat().st_size
    tail = rig.page(limit=5)
    assert tail["events"] == [] and tail["prev_before"] is not None        # the 4 MB tail holds nothing to show
    whole = rig.page(before=size, limit=5)                                 # the window is widened (4 MB at a time, three times at most) until it reaches the records
    assert texts(whole) == ["msg 0", "msg 1", "msg 2"] and whole["prev_before"] is None and whole["skipped"] == {"api-request-blob": 5}


def test_a_page_stops_at_its_byte_budget(rig, monkeypatch):
    rig.write(b"".join(line(i, "y" * 1000) for i in range(10)))
    monkeypatch.setattr(cursor, "PAGE_BYTES", 2600)
    tail = rig.page(limit=10)
    assert 1 <= len(tail["events"]) < 10 and tail["truncated"] is True
    forward = rig.page(after=0, limit=10)
    assert 1 <= len(forward["events"]) < 10 and forward["truncated"] is True
    assert forward["next_after"] == forward["events"][-1]["end"]


def test_a_line_longer_than_the_window_is_passed_not_stuck_on(rig, monkeypatch):
    monkeypatch.setattr(cursor, "FORWARD_BYTES", 500)
    rig.write(b"x" * 1800 + b"\n" + line(1))
    after, kinds = 0, []
    for _ in range(20):
        page = rig.page(after=after)
        kinds += [e["kind"] for e in page["events"]]
        if page["next_after"] == after:
            break
        after = page["next_after"]
    assert kinds == ["unreadable", "user"] and after == rig.path.stat().st_size               # the long line is one visible row, then the next record; none of its text


def test_tail_read_is_bounded(rig, monkeypatch):
    lines = [line(i, "p" * 10_000) for i in range(700)]
    rig.write(b"".join(lines))
    assert rig.path.stat().st_size > 7_000_000
    reads: list[int] = []
    real = cursor.FileSource.read

    def counting(self, start, length):
        data = real(self, start, length)
        reads.append(len(data))
        return data

    monkeypatch.setattr(cursor.FileSource, "read", counting)
    page = rig.page(limit=20)
    assert texts(page)[-1].startswith("p") and len(page["events"]) == 20
    assert 0 < sum(reads) <= 4 * 1024 * 1024
    assert page["meta"]["started_at"] is not None            # the head is read too, and it is inside that bound


# ---- what is withheld, kept, cut and hidden ----------------------------------------------------------------------------------------------

def test_withheld_types_are_counted_and_not_served(rig):
    rows = [(json.dumps({"type": t, "blob": "z"}) + "\n").encode() for t in sorted(WITHHELD)]
    rig.write(line(0) + b"".join(rows) + line(1))
    page = rig.page()
    assert texts(page) == ["msg 0", "msg 1"]
    assert page["skipped"] == {t: 1 for t in WITHHELD} and set(WITHHELD) == {
        "api-request", "api-request-blob", "api-request-shape", "file-history-snapshot", "file-history-delta", "atis-latch"}


def test_env_secret_is_redacted_in_every_string_and_key(rig):
    secret = ENV_SECRET
    rec = {"type": "assistant", "timestamp": "2026-12-01T10:00:00.000Z", "message": {"role": "assistant", "content": [
        {"type": "tool_use", "id": "toolu_0001", "name": "Bash", "input": {"command": f"echo {secret}", secret: "key holds it", "nested": [[f"deep {secret} deep"]]}}]}}
    rig.write(json.dumps(rec).encode() + b"\n" + f"not json but holds {secret}\n".encode())
    page = rig.page()
    wire = json.dumps(page, ensure_ascii=False)
    assert secret not in wire and "[redacted]" in wire
    first, second = page["events"]
    assert first["raw"]["message"]["content"][0]["input"]["command"] == "echo [redacted]"
    assert "[redacted]" in first["raw"]["message"]["content"][0]["input"] and second["raw"] == {"text": "not json but holds [redacted]"}


def test_credential_shapes_are_scrubbed(rig):
    shapes = ["sk-ant-" + "a1" * 15, "ghp_" + "b" * 36, "AKIA" + "C" * 16, "Bearer " + "d" * 30, "api_key=" + "e" * 12, "-----BEGIN PRIVATE KEY-----\nxyz\n-----END PRIVATE KEY-----"]
    rig.write(line(0, " | ".join(shapes)))
    event = rig.page()["events"][0]
    shown = event["raw"]["message"]["content"]
    assert shown.count("[redacted]") == len(shapes) and not any(token in shown for token in ("a1a1", "bbbb", "CCCC", "dddd", "eeee", "xyz"))
    assert "api_key=[redacted]" in shown


def test_a_long_string_is_cut_and_marked(rig):
    rig.write(line(0, "a" * (STRING_CAP + 5000)) + line(1, "short"))
    long, short = rig.page()["events"]
    shown = long["raw"]["message"]["content"]
    assert long["cut"] is True and shown == "a" * STRING_CAP + "…[cut 5000 chars]" and STRING_CAP == 20_000
    assert short["cut"] is False and short["raw"]["message"]["content"] == "short"


def test_a_credential_that_straddles_the_cut_leaves_no_fragment(rig):
    token = "sk-ant-" + "q" * 40
    rig.write(line(0, "a" * (STRING_CAP - 10) + " " + token))
    shown = rig.page()["events"][0]["raw"]["message"]["content"]
    assert "q" not in shown and "sk-" not in shown and "[redacted" in shown


def test_original_file_is_omitted(rig):
    secret_file = "def private_function(): pass\n" * 50
    rec = {"type": "user", "timestamp": "2026-12-01T10:00:00.000Z", "message": {"role": "user", "content": []},
           "toolUseResult": {"filePath": "/work/x/a.py", "originalFile": secret_file, "structuredPatch": [1]}}
    rig.write(json.dumps(rec).encode() + b"\n")
    result = rig.page()["events"][0]["raw"]["toolUseResult"]
    assert result["originalFile"] == f"[omitted: {len(secret_file)} chars]" and result["filePath"] == "/work/x/a.py"


def test_an_unknown_record_type_and_a_complete_non_json_line_are_kept_as_events(rig):
    rig.write(b'{"type":"future-thing","note":"x"}\nthis is not json\n\n[1,2]\n')
    page = rig.page()
    assert [e["kind"] for e in page["events"]] == ["future-thing", "unparsed", "unparsed"]
    assert page["events"][1]["raw"] == {"text": "this is not json"} and page["events"][2]["raw"] == {"text": "[1,2]"}
    assert page["events"][1]["ts"] is None


def test_q_filters_on_redacted_text(rig):
    rig.write(line(0, f"holds {ENV_SECRET} inside") + line(1, "A Needle in the text") + line(2, "nothing"))
    assert texts(rig.page(q=ENV_SECRET)) == []
    assert texts(rig.page(q="[redacted]")) == ["holds [redacted] inside"]
    assert texts(rig.page(q="needle")) == ["A Needle in the text"]
    assert texts(rig.page(q="needle", after=0)) == ["A Needle in the text"]


# ---- finding the file ----------------------------------------------------------------------------------------------------------------------

def test_a_symlinked_transcript_pointing_outside_is_not_served(rig, tmp_path):
    outside = tmp_path / "outside.jsonl"
    outside.write_bytes(line(0, "not yours"))
    rig.path.symlink_to(outside)
    page = rig.page()
    assert (page["source"], page["reason"], page["events"]) == ("none", "file_missing", [])
    rig.path.unlink()
    (rig.dir / "decoy.jsonl").write_bytes(line(0, "a decoy in the same folder"))
    rig.path.symlink_to(rig.dir / "decoy.jsonl")                    # a link to a file inside the folder is refused too: only a regular file is read
    assert rig.page()["source"] == "none"


def test_a_symlinked_project_folder_is_not_followed(world, chats, projects, scrub, tmp_path):
    (projects / "-real" / "sub").mkdir(parents=True)
    (projects / "-real" / "sub" / f"{UUID}.jsonl").write_bytes(line(0, "only reachable through a link"))
    (projects / "-link").symlink_to(projects / "-real" / "sub", target_is_directory=True)
    folderless = world.session_of["web"]
    chats.set_provider(folderless, "claude", "sonnet", UUID)       # no folder: found by listing the projects folder
    assert page_of_claude(world.db, folderless, projects_dir=projects, scrub=scrub)["source"] == "none"
    chats.set_provider(world.session_of["sales"], "claude", "sonnet", UUID, work_folder="/link")
    assert page_of_claude(world.db, world.session_of["sales"], projects_dir=projects, scrub=scrub)["source"] == "none"   # the slug itself is a link


def test_the_uuid_comes_from_the_row_never_the_request(world, chats, projects, scrub):
    assert set(inspect.signature(page_of_claude).parameters) == {"db", "session_id", "projects_dir", "scrub", "after", "before", "limit", "q", "live"}
    a, b = Rig(world, chats, projects, scrub, "web", uuid="u-aaaa"), Rig(world, chats, projects, scrub, "sales", uuid="u-bbbb")
    a.write(line(0, "of a"))
    b.write(line(0, "of b"))
    assert texts(a.page()) == ["of a"] and texts(b.page()) == ["of b"]
    assert a.page()["provider_session_id"] == "u-aaaa"
    (a.dir / "sub").mkdir()
    (a.dir / "sub" / "u-bbbb.jsonl").write_bytes(line(0, "a file the traversal reaches"))      # REAL files at the targets: without the shape guard (claude.py G2) these are served
    (a.dir / "u-bbbb.jsonl").write_bytes(line(0, "a file next to it"))
    (a.dir / ".env.jsonl").write_bytes(line(0, "a credential file name"))
    for bad in ("../u-bbbb", "u-bbbb/../u-bbbb", "sub/u-bbbb", "./u-bbbb", "a b", ".env"):   # a uuid the row holds but that is not a plain id, or names a credential file
        world.db.conn().execute("UPDATE chat_sessions SET provider_session_id = ? WHERE id = ?", (bad, a.sid))
        assert (a.page()["source"], a.page()["reason"]) == ("none", "file_missing")


def test_a_folderless_chat_is_found_by_its_uuid_and_has_no_resume(world, chats, projects, scrub):
    chats.set_provider(world.session_of["web"], "claude", "sonnet", UUID)
    (projects / "-tmp-some-work-dir").mkdir()
    (projects / "-tmp-some-work-dir" / f"{UUID}.jsonl").write_bytes(line(0, "found by listing"))
    page = page_of_claude(world.db, world.session_of["web"], projects_dir=projects, scrub=scrub)
    assert texts(page) == ["found by listing"] and page["resume"] is None


def test_a_session_with_nothing_to_read_is_a_page_not_an_error(world, chats, projects, scrub):
    def get(sid, **kw):
        return page_of_claude(world.db, sid, projects_dir=projects, scrub=scrub, **kw)
    new = get(world.session_of["web"])
    assert (new["source"], new["reason"], new["events"], new["provider_session_id"]) == ("none", "no_turn_yet", [], None)
    chats.set_provider(world.session_of["sales"], "codex", "gpt", "u-cccc")
    assert (get(world.session_of["sales"])["source"], get(world.session_of["sales"])["reason"]) == ("none", "not_claude")
    chats.set_provider(world.session_of["leads"], "claude", "sonnet", "u-dddd", work_folder=FOLDER)
    missing = get(world.session_of["leads"])
    assert (missing["source"], missing["reason"], missing["resume"]) == ("none", "file_missing", {"cwd": FOLDER, "session_id": "u-dddd"})
    (projects / SLUG).mkdir()
    (projects / SLUG / "u-dddd.jsonl").write_bytes(b"")
    assert (get(world.session_of["leads"])["source"], get(world.session_of["leads"])["reason"]) == ("claude", "no_turn_yet")
    with pytest.raises(NotFound):
        get("cs_000000000fff")
    for bad in ({"after": 1, "before": 2}, {"after": -1}, {"limit": 0}, {"limit": 201}, {"q": "x" * 201}):
        with pytest.raises(AppError) as err:
            get(world.session_of["web"], **bad)
        assert err.value.code == "validation"


def test_meta_comes_from_the_head_and_the_tail_and_never_invents_a_cost(world, chats, projects, scrub):
    rig = Rig(world, chats, projects, scrub)
    rig.write(FIXTURE.read_bytes())
    meta = rig.page()["meta"]
    assert meta == {"model": "claude-fixture-1", "version": "2.1.0", "cwd": FOLDER, "started_at": "2026-12-01T10:00:00.000Z",
                    "last_at": "2026-12-01T10:00:12.000Z", "usd": 0.4321}
    assert rig.page(after=0)["meta"] is None and rig.page(before=10)["meta"] is None      # only the first page carries it
    rig.write(line(0) + line(1))
    assert rig.page()["meta"]["usd"] is None


# ---- the whole page, and the download ------------------------------------------------------------------------------------------------------

def test_golden_claude_page_matches_the_checked_in_json(world, chats, projects, scrub):
    rig = Rig(world, chats, projects, scrub)
    rig.write(FIXTURE.read_bytes())
    wire = json.dumps(rig.page(), indent=2, ensure_ascii=False) + "\n"
    if os.environ.get("UPDATE_GOLDEN") == "1":
        GOLDEN.parent.mkdir(parents=True, exist_ok=True)
        GOLDEN.write_text(wire, encoding="utf-8")
    assert GOLDEN.read_text(encoding="utf-8") == wire
    page = json.loads(wire)
    assert ENV_SECRET not in wire and "sk-ant-fixture" not in wire
    assert [e["kind"] for e in page["events"]][:3] == ["queue-operation", "user", "attachment"] and page["skipped"] == {"api-request-blob": 1}
    assert any(e["cut"] for e in page["events"]) and "[omitted: 600 chars]" in wire and page["resume"] == {"cwd": FOLDER, "session_id": UUID}


def test_the_download_is_one_redacted_record_per_line_and_says_when_it_is_cut(world, chats, projects, scrub, monkeypatch):
    rig = Rig(world, chats, projects, scrub)
    rig.write(FIXTURE.read_bytes())
    whole = jsonl_of_claude(world.db, rig.sid, projects_dir=projects, scrub=scrub)
    rows = whole.data.decode().splitlines()
    assert whole.source == "claude" and not whole.truncated and len(rows) == 16          # 17 lines, one `api-request-blob` withheld
    assert all(json.loads(r) for r in rows[:-1]) and ENV_SECRET not in whole.data.decode() and "api-request-blob" not in whole.data.decode()
    monkeypatch.setattr(session_feed, "JSONL_BYTES", 3000)
    cut = jsonl_of_claude(world.db, rig.sid, projects_dir=projects, scrub=scrub)
    assert cut.truncated is True and 0 < len(cut.data) <= 3000 and cut.data.endswith(b"\n")
    none = jsonl_of_claude(world.db, world.session_of["sales"], projects_dir=projects, scrub=scrub)
    assert (none.source, none.reason, none.data) == ("none", "no_turn_yet", b"")


# ---- credentials the app does not know (F-SEC 1) ----------------------------------------------------------------------------------------------

def test_credentials_the_app_does_not_know_never_reach_the_page_the_raw_view_or_the_download(rig):
    """A session that ran `Read .env` and `cat config.json`: every secret shape of the transcript, none of them known to the `Redactor`."""
    secrets = ["Zq7vK2mPx9Rt", "wJalr" + "XUtnFEMI-K7MDENG", "live_51Habcdefgh", "Zq7vK2mPx9RtLmN4", "s3cr3tpassw0rd", "hunter2hunter2", "abcdefgh12345678"]
    env_text = "DATABASE_PASSWORD=Zq7vK2mPx9Rt\nAWS_SECRET_ACCESS_KEY=" + secrets[1] + "\nSTRIPE_SECRET_KEY=live_51Habcdefgh\nDEBUG=1\n"
    tool_use = {"type": "assistant", "timestamp": "2026-12-01T10:00:00.000Z", "message": {"role": "assistant", "content": [
        {"type": "tool_use", "id": "toolu_0001", "name": "mcp__db__query",
         "input": {"password": "hunter2hunter2", "api_key": "abcdefgh12345678", "dsn": "postgres://admin:s3cr3tpassw0rd@db/app", "limit": 5,
                   "env": {"GITHUB_TOKEN": "abcdefgh12345678", "max_tokens": 1000}}}]}}
    result = {"type": "user", "timestamp": "2026-12-01T10:00:01.000Z", "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": "toolu_0001", "content": env_text + json.dumps({"client_secret": "Zq7vK2mPx9RtLmN4"}) + "\ncurl -u admin:s3cr3tpassw0rd x"}]}}
    rig.write(json.dumps(tool_use).encode() + b"\n" + json.dumps(result).encode() + b"\n")
    page = rig.page()
    wire = json.dumps(page, ensure_ascii=False)
    download = jsonl_of_claude(rig.db, rig.sid, projects_dir=rig.projects, scrub=rig.scrub).data.decode()
    for secret in secrets:
        assert secret not in wire and secret not in download, secret
    shown = page["events"][0]["raw"]["message"]["content"][0]["input"]
    assert shown == {"password": "[redacted]", "api_key": "[redacted]", "dsn": "postgres://[redacted]@db/app", "limit": 5,
                     "env": {"GITHUB_TOKEN": "[redacted]", "max_tokens": 1000}}                    # by key: a dict under a credential's name; a count stays a count
    assert page["events"][1]["raw"]["message"]["content"][0]["content"].startswith("DATABASE_PASSWORD=[redacted]\nAWS_SECRET_ACCESS_KEY=[redacted]\nSTRIPE_SECRET_KEY=[redacted]\nDEBUG=1\n")


def test_what_has_no_credential_in_it_is_served_as_it_was(rig):
    ordinary = {"type": "assistant", "timestamp": "2026-12-01T10:00:00.000Z", "message": {
        "role": "assistant", "model": "m-1", "content": [{"type": "text", "text": "the token was refreshed"}], "usage": {"input_tokens": 12, "output_tokens": 7, "cache_read_input_tokens": 0}}}
    rig.write(json.dumps(ordinary).encode() + b"\n")
    assert rig.page()["events"][0]["raw"] == ordinary


# ---- a record that cannot be served is a visible row, not a 500 (F-SEC 2, 4) -------------------------------------------------------------------

LONE_SURROGATE = b'{"type":"user","timestamp":"2026-12-01T10:00:09.000Z","message":{"role":"user","content":"abc\\ud83d tail"}}\n'     # what a JSON writer emits for a string cut inside an emoji


def test_a_record_holding_a_lone_surrogate_is_one_unreadable_row_and_the_rest_is_served(rig):
    rig.write(line(0) + LONE_SURROGATE + line(2))
    page = rig.page()
    assert [e["kind"] for e in page["events"]] == ["user", "unreadable", "user"] and [page["events"][0]["raw"]["message"]["content"], page["events"][2]["raw"]["message"]["content"]] == ["msg 0", "msg 2"]
    bad = page["events"][1]
    assert bad["raw"] == {"type": "unreadable", "reason": clean.SURROGATE} and (bad["off"], bad["end"]) == offsets([line(0), LONE_SURROGATE])[1]
    assert bad["ts"] is None and bad["cut"] is False
    RedactedJSONResponse(content=page).render(page)                                          # the route's own renderer: a lone surrogate used to raise here
    again = rig.page(after=page["events"][0]["end"])                                          # a tailing client just before it moves past it
    assert [e["kind"] for e in again["events"]] == ["unreadable", "user"] and again["next_after"] == rig.path.stat().st_size
    rows = jsonl_of_claude(rig.db, rig.sid, projects_dir=rig.projects, scrub=rig.scrub).data.decode().splitlines()
    assert [json.loads(r).get("type") for r in rows] == ["user", "unreadable", "user"]
    assert rig.page(before=page["events"][2]["off"])["events"][-1]["kind"] == "unreadable"


def test_a_surrogate_pair_is_a_character_and_stays(rig):
    rig.write(b'{"type":"user","message":{"content":"ok \\ud83d\\ude00 done"}}\n')
    assert rig.page()["events"][0]["raw"]["message"]["content"] == "ok \U0001F600 done"


def test_a_record_longer_than_the_reader_can_hold_is_one_unreadable_row_and_the_cursor_moves_past_it(rig, monkeypatch):
    monkeypatch.setattr(cursor, "FORWARD_BYTES", 500)
    rig.write(b"x" * 1800 + b"\n" + line(1) + b"y" * 900 + b"\n" + line(3))
    after, got = 0, []
    for _ in range(20):
        page = rig.page(after=after)
        got += [(e["kind"], e["raw"].get("reason")) for e in page["events"]]
        if page["next_after"] == after:
            break
        after = page["next_after"]
    assert got == [("unreadable", clean.TOO_LONG), ("user", None), ("unreadable", clean.TOO_LONG), ("user", None)] and after == rig.path.stat().st_size


def test_the_download_keeps_a_record_over_four_megabytes_and_marks_one_it_cannot_hold(rig):
    rig.write(line(0, "hi") + line(1, "B" * 4_500_000) + line(2, "bye"))
    rows = [json.loads(r) for r in jsonl_of_claude(rig.db, rig.sid, projects_dir=rig.projects, scrub=rig.scrub).data.decode().splitlines()]
    assert [r["type"] for r in rows] == ["user", "user", "user"] and rows[0]["message"]["content"] == "hi" and rows[2]["message"]["content"] == "bye"
    assert rows[1]["message"]["content"].startswith("B" * STRING_CAP + "…[cut ")                       # the real record, cut like a page's, not a fragment of it
    rig.write(line(0, "hi") + b"Z" * (cursor.FORWARD_BYTES + 100_000) + b"\n" + line(2, "bye"))
    rows = [json.loads(r) for r in jsonl_of_claude(rig.db, rig.sid, projects_dir=rig.projects, scrub=rig.scrub).data.decode().splitlines()]
    assert rows == [{"type": "user", "timestamp": "2026-12-01T10:00:00.000Z", "message": {"role": "user", "content": "hi"}},
                    {"type": "unreadable", "reason": clean.TOO_LONG},
                    {"type": "user", "timestamp": "2026-12-01T10:00:02.000Z", "message": {"role": "user", "content": "bye"}}]


def test_reading_every_line_never_holds_a_whole_record_longer_than_the_limit(tmp_path):
    import tracemalloc
    path = tmp_path / "long.jsonl"
    path.write_bytes(line(0, "a") + b"w" * 30_000_000 + b"\n" + line(2, "c") + b"torn")
    source = cursor.FileSource(str(path))
    tracemalloc.start()
    try:
        lines = [(found.off, found.end, found.oversize, len(found.data)) for found in cursor.iter_lines(source, chunk=1_000_000, longest=1_000_000)]
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    first, second = len(line(0, "a")), len(line(2, "c"))
    assert lines == [(0, first, False, first - 1), (first, first + 30_000_001, True, 4_000), (first + 30_000_001, first + 30_000_001 + second, False, second - 1)]
    assert peak < 8_000_000                                                  # the 30 MB record was never held: its front only


def test_a_page_that_lies_inside_one_long_record_shows_it_as_unreadable_not_as_nothing(rig, monkeypatch):
    monkeypatch.setattr(cursor, "TAIL_BYTES", 1000)
    rig.write(line(0, "hi") + b"q" * 5000 + b"\n" + line(2, "bye"))
    tail = rig.page()
    assert texts(tail) == ["bye"]
    earlier = rig.page(before=tail["prev_before"])
    assert [e["kind"] for e in earlier["events"]] == ["unreadable"] and earlier["events"][0]["raw"]["reason"] == clean.TOO_LONG
    before_it = rig.page(before=earlier["prev_before"])
    assert texts(before_it) == ["hi"]


# ---- a cursor inside a line (F-SEC 3) ----------------------------------------------------------------------------------------------------------

def test_a_cursor_inside_a_line_moves_forward_to_the_next_line_and_serves_no_tail_of_a_record(rig):
    leak = 'password="hunter2hunter2" and token ab"cd\\ef12345'
    lines = [line(0, "first"), line(1, leak), line(2, "last")]
    rig.write(b"".join(lines))
    _, second, third = offsets(lines)
    for mid in (second[0] + 1, second[0] + 20, second[1] - 2):
        page = rig.page(after=mid)
        assert texts(page) == ["last"] and [e["off"] for e in page["events"]] == [third[0]] and page["next_after"] == third[1]
        assert "hunter2" not in json.dumps(page) and "unparsed" not in json.dumps(page)
    # a line start is a cursor of ours: that line is served whole
    assert [e["off"] for e in rig.page(after=second[0])["events"]] == [second[0], third[0]]
    assert rig.page(after=second[1])["events"][0]["off"] == third[0]


def test_a_cursor_inside_a_withheld_record_does_not_serve_its_text(rig):
    blob = (json.dumps({"type": "api-request-blob", "content": "SYSTEM PROMPT: you are the operator. file body: " + "x" * 200}) + "\n").encode()
    rig.write(line(0, "a") + blob + line(2, "c"))
    start = len(line(0, "a"))
    page = rig.page(after=start + 20)
    assert texts(page) == ["c"] and "SYSTEM PROMPT" not in json.dumps(page) and page["skipped"] == {}
    assert rig.page(after=start)["skipped"] == {"api-request-blob": 1}                              # at its true start it is counted, as in a normal read


def test_a_cursor_inside_a_line_that_is_still_being_written_waits(rig):
    rig.write(line(0, "a") + line(1, "b")[:30])
    mid = len(line(0, "a")) + 5
    page = rig.page(after=mid)
    assert page["events"] == [] and page["next_after"] == mid
    rig.append(line(1, "b")[30:] + line(2, "c"))
    assert texts(rig.page(after=page["next_after"])) == ["c"]


def test_a_cursor_inside_a_line_longer_than_the_window_skips_the_window_and_comes_out(rig, monkeypatch):
    monkeypatch.setattr(cursor, "FORWARD_BYTES", 500)
    rig.write(line(0, "a") + b"x" * 1800 + b"\n" + line(2, "c"))
    after, seen = len(line(0, "a")) + 10, []
    for _ in range(20):
        page = rig.page(after=after)
        seen += [e["kind"] for e in page["events"]]
        if page["next_after"] == after:
            break
        after = page["next_after"]
    assert seen == ["user"] and after == rig.path.stat().st_size


# ---- no writes -----------------------------------------------------------------------------------------------------------------------------

_WRITERS = {"write", "writelines", "unlink", "remove", "rename", "replace", "rmdir", "mkdir", "makedirs", "truncate", "symlink", "chmod", "write_text", "write_bytes",
            "touch", "tx", "executemany", "executescript", "rmtree", "copy", "copyfile", "move", "utime"}


def test_the_package_never_writes():
    folder = Path(session_feed.__file__).parent
    found = []
    for path in sorted(folder.glob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Call):
                name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
                if name in _WRITERS:
                    found.append((path.name, name))
                if name == "open" and len(node.args) > 1 and isinstance(node.args[1], ast.Constant) and set(str(node.args[1].value)) & set("wax+"):
                    found.append((path.name, "open-for-write"))
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE")):
                found.append((path.name, node.value[:20]))
    assert found == [] and len(list(folder.glob("*.py"))) == 5
