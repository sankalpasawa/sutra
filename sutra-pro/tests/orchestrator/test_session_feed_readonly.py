"""The session feed never writes (S-BE2, guard G8): the source of `orchestrator/session_feed/` and of its route is read by the Vault's AST scanner
(`test_vault_readonly.violations`), and every read of the feed is run against a world whose files and tables are compared before and after.

The scanner allows the Vault's own short list of pure imports; this feed imports a few more modules, and each is listed here, in THIS test only, with the reason it is
safe: it is used for a SELECT or a constant, never to change anything.
"""
import shutil
from pathlib import Path

import pytest
from orchestrator import test_vault_readonly as vro
from orchestrator.test_session_feed_api import CLAUDE_FIXTURE, CLAUDE_UUID, claude_home, env, url  # noqa: F401  (env and claude_home are fixtures)
from orchestrator.test_session_feed_engine import FIXTURES
from orchestrator.test_tasks import tenv  # noqa: F401  (a fixture that `env` needs)
from orchestrator.test_vault_readonly import snapshot, violations

import sutra_app.orchestrator.api.session_feed as route
import sutra_app.orchestrator.session_feed as package

PACKAGE = Path(package.__file__).parent
SOURCES = sorted(PACKAGE.glob("*.py")) + [Path(route.__file__)]
#: modules the feed imports besides the Vault's `PURE` set, and why each cannot write
FEED_IMPORTS = {
    "sutra_app.library.types",                       # `violation`: a record of a refusal
    "sutra_app.orchestrator.db",                     # the `Database` type and `run_blocking`; the feed only calls `conn().execute("SELECT ...")`
    "sutra_app.orchestrator.agent_sessions",         # `agent_of`: one SELECT
    "sutra_app.orchestrator.runs",                   # `LIVE_FILE` and `LIVE_SCHEMA`: two names, read inside the function that needs them
    "sutra_app.orchestrator.direct_running",         # `answering`: whether a turn is in flight
    "sutra_app.orchestrator.api.chat",               # `ID_PATTERN`: the pattern of every id in a URL
    "sutra_app.orchestrator.api.deps",               # the response class and `services_of`
    "sutra_app.orchestrator.session_feed",
    "sutra_app.orchestrator.session_feed.claude",
    "sutra_app.orchestrator.session_feed.clean",
    "sutra_app.orchestrator.session_feed.cursor",
    "sutra_app.orchestrator.session_feed.engine",
}


@pytest.fixture
def feed_scanner(monkeypatch):
    """The Vault's scanner with the allow-list of this test: nothing is changed for any other test."""
    monkeypatch.setattr(vro, "PURE", vro.PURE | FEED_IMPORTS)
    return violations


def test_no_source_of_the_session_feed_can_write(feed_scanner, monkeypatch):
    assert [p.name for p in SOURCES] == ["__init__.py", "claude.py", "clean.py", "cursor.py", "engine.py", "session_feed.py"]
    for path in SOURCES:
        assert feed_scanner(path.read_text(encoding="utf-8"), routes=path.parent.name == "api") == [], path.name
    monkeypatch.undo()
    assert violations(SOURCES[-1].read_text(encoding="utf-8"), routes=True) != []          # without the extended list the scanner does not know these imports: the list is doing the work


def test_the_scanner_flags_a_planted_open_for_write_and_each_other_kind_of_write(feed_scanner):
    planted = {
        "open for write": "def f(p):\n    with open(p, 'w') as fh:\n        fh.write('x')\n", "write_text": "def f(p):\n    p.write_text('x')\n", "unlink": "def f(p):\n    p.unlink()\n",
        "an insert": "def f(c):\n    c.execute('INSERT INTO t VALUES (1)')\n", "a store import": "from sutra_app.orchestrator.tasks import TaskStore\n",
        "a transaction": "def f(db):\n    with db.tx() as t:\n        pass\n",
    }
    for name, source in planted.items():
        assert feed_scanner(source), f"the scanner missed: {name}"
    assert feed_scanner("def f(p):\n    with open(p, 'rb') as fh:\n        return fh.read()\n") == []
    assert feed_scanner("from sutra_app.orchestrator.session_feed import cursor\n") == []


def test_reading_every_page_leaves_every_file_and_every_table_exactly_as_it_was(env, tmp_path):  # noqa: F811
    shutil.copy(FIXTURES / "calls-engine.jsonl", env.calls)
    shutil.copy(FIXTURES / "agent_live.json", env.run_dir / "agent_live.json")
    env.t.chats.set_provider(env.chat, "claude", "sonnet", CLAUDE_UUID, work_folder="/work/x")
    shutil.copy(CLAUDE_FIXTURE, env.claude_dir / f"{CLAUDE_UUID}.jsonl")
    before = snapshot(tmp_path, env.t.db)
    for sid in (env.w3, env.w4, env.identity, env.chat):
        first = env.client.get(url(sid, "limit=1")).json()
        env.client.get(url(sid, f"before={first['prev_before'] or 0}"))
        env.client.get(url(sid, f"after={first['next_after']}"))
        env.client.get(url(sid, "q=footer"))
        env.client.get(url(sid, "format=jsonl"))
    env.client.get(url("cs_000000000fff"))
    assert snapshot(tmp_path, env.t.db) == before and before["files"] and before["tables"]
    assert not list(tmp_path.rglob("*.tmp"))
