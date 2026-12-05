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
from sutra_app.orchestrator.chats import ChatStore
from sutra_app.orchestrator.errors import AppError, NotFound
from sutra_app.orchestrator.redact import Redactor
from sutra_app.orchestrator.session_feed import cursor, jsonl_of_claude, page_of_claude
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
    assert kinds[-1] == "user" and after == rig.path.stat().st_size and "unparsed" in kinds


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
    for bad in ("../u-bbbb", "u-bbbb/../u-bbbb", "a b", ".env"):   # a uuid the row holds but that is not a plain id, or names a credential file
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
    assert found == [] and len(list(folder.glob("*.py"))) == 4
