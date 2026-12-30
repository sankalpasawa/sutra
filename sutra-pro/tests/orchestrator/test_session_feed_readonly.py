"""The session feed never writes (S-BE2, guard G8): the source of `orchestrator/session_feed/` and of its route is read by the Vault's AST scanner
(`test_vault_readonly.violations`), and every read of the feed is run against a world whose files and tables are compared before and after.

The scanner allows the Vault's own short list of pure imports; this feed imports a few more modules, and each is listed here, in THIS test only, with the reason it is
safe: it is used for a SELECT or a constant, never to change anything.
"""
import ast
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
    "sutra_app.orchestrator.session_feed.own_calls",   # reads one file of the run folder; it is scanned here as well
    "sutra_app.orchestrator.api.deps",               # the response class and `services_of`
    "sutra_app.orchestrator.session_feed",
    "sutra_app.orchestrator.session_feed.claude",
    "sutra_app.orchestrator.session_feed.clean",
    "sutra_app.orchestrator.session_feed.cursor",
    "sutra_app.orchestrator.session_feed.engine",
}


#: the flags of `os.open` that write (or create, or empty) a file; reading is `O_RDONLY` and the flags that only change HOW it is read (`O_NOFOLLOW`, `O_CLOEXEC`)
WRITE_FLAGS = {"O_RDWR", "O_WRONLY", "O_CREAT", "O_TRUNC", "O_APPEND", "O_EXCL", "O_TMPFILE"}
#: calls that change a file or a folder that the Vault's list (`rename`, `unlink`, `remove`, `move`, `rmtree`, `write_*`, `truncate`, `copy*`, ...) does not name
MORE_WRITERS = {"removedirs", "ftruncate", "fchmod", "fchown", "lchown", "lchmod", "lutime", "futimes"}


def stricter(source: str) -> list[str]:
    """What the Vault's scanner does not see: a file opened for writing through `os.open` (a flag by name, imported by name, named by string or given as a bare
    number), or through `Path.open`/`os.fdopen`/`io.open` with a writing mode, and the less common ways of moving or removing a file."""
    found: list[str] = []
    for node in ast.walk(ast.parse(source)):
        name = node.attr if isinstance(node, ast.Attribute) else node.id if isinstance(node, ast.Name) else node.value if isinstance(node, ast.Constant) else None
        if name in WRITE_FLAGS:
            found.append(f"names the write flag {name}")
        if isinstance(node, ast.ImportFrom) and any(a.name in WRITE_FLAGS for a in node.names):
            found.append("imports a write flag")
        if not isinstance(node, ast.Call):
            continue
        func = node.func
        called = func.attr if isinstance(func, ast.Attribute) else func.id if isinstance(func, ast.Name) else ""
        if called in MORE_WRITERS:
            found.append(f"calls {called}")
        owner = func.value.id if isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name) else ""
        if called == "open" and owner == "os":
            flags = node.args[1] if len(node.args) > 1 else next((k.value for k in node.keywords if k.arg == "flags"), None)
            if isinstance(flags, ast.Constant) and flags.value != 0:
                found.append("os.open with a number for its flags")
        elif called in ("open", "fdopen") and isinstance(func, ast.Attribute):          # `p.open(mode)`, `os.fdopen(fd, mode)`, `io.open(p, mode)`
            at = 1 if called == "fdopen" or owner == "io" else 0
            mode = node.args[at] if len(node.args) > at else next((k.value for k in node.keywords if k.arg == "mode"), None)
            if mode is not None and not (isinstance(mode, ast.Constant) and isinstance(mode.value, str) and not set(mode.value) & set("wax+")):
                found.append(f"{called} with a mode that is not a plain read")
    return found


@pytest.fixture
def feed_scanner(monkeypatch):
    """The Vault's scanner with the allow-list of this test, and the stricter checks above: nothing is changed for any other test."""
    monkeypatch.setattr(vro, "PURE", vro.PURE | FEED_IMPORTS)
    return lambda source, routes=False: violations(source, routes=routes) + stricter(source)


def test_no_source_of_the_session_feed_can_write(feed_scanner, monkeypatch):
    assert [p.name for p in SOURCES] == ["__init__.py", "claude.py", "clean.py", "cursor.py", "engine.py", "own_calls.py", "session_feed.py"]
    for path in SOURCES:
        assert feed_scanner(path.read_text(encoding="utf-8"), routes=path.parent.name == "api") == [], path.name
    monkeypatch.undo()
    assert violations(SOURCES[-1].read_text(encoding="utf-8"), routes=True) != []          # without the extended list the scanner does not know these imports: the list is doing the work


def test_the_scanner_flags_a_planted_open_for_write_and_each_other_kind_of_write(feed_scanner):
    planted = {
        "open for write": "def f(p):\n    with open(p, 'w') as fh:\n        fh.write('x')\n", "write_text": "def f(p):\n    p.write_text('x')\n", "unlink": "def f(p):\n    p.unlink()\n",
        "an insert": "def f(c):\n    c.execute('INSERT INTO t VALUES (1)')\n", "a store import": "from sutra_app.orchestrator.tasks import TaskStore\n",
        "a transaction": "def f(db):\n    with db.tx() as t:\n        pass\n",
        "os.open read-write": "import os\ndef f(p):\n    return os.open(p, os.O_RDWR)\n",
        "os.open write-only and create": "import os\ndef f(p):\n    return os.open(p, os.O_WRONLY | os.O_CREAT, 0o600)\n",
        "os.open truncate": "import os\ndef f(p):\n    return os.open(p, os.O_RDONLY | os.O_TRUNC)\n",
        "a flag imported by name": "from os import O_APPEND\n",
        "a flag named by a string": "import os\ndef f(p):\n    return os.open(p, getattr(os, 'O_RDWR'))\n",
        "os.open with a number": "import os\ndef f(p):\n    return os.open(p, 65)\n",
        "Path.open for write": "def f(p):\n    return p.open('w')\n",
        "Path.open mode keyword": "def f(p):\n    return p.open(mode='ab')\n",
        "os.fdopen for write": "import os\ndef f(fd):\n    return os.fdopen(fd, 'wb')\n",
        "write_bytes": "def f(p):\n    p.write_bytes(b'x')\n", "os.rename": "import os\ndef f(a, b):\n    os.rename(a, b)\n", "os.remove": "import os\ndef f(a):\n    os.remove(a)\n",
        "os.unlink": "import os\ndef f(a):\n    os.unlink(a)\n", "shutil.move": "import shutil\ndef f(a, b):\n    shutil.move(a, b)\n", "os.truncate": "import os\ndef f(a):\n    os.truncate(a, 0)\n",
        "os.ftruncate": "import os\ndef f(fd):\n    os.ftruncate(fd, 0)\n", "os.fchmod": "import os\ndef f(fd):\n    os.fchmod(fd, 0o777)\n", "os.removedirs": "import os\ndef f(a):\n    os.removedirs(a)\n",
    }
    for name, source in planted.items():
        assert feed_scanner(source), f"the scanner missed: {name}"
    assert feed_scanner("def f(p):\n    with open(p, 'rb') as fh:\n        return fh.read()\n") == []
    assert feed_scanner("from sutra_app.orchestrator.session_feed import cursor\n") == []
    assert feed_scanner("import os\ndef f(p):\n    return os.open(p, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0))\n") == []        # the way the feed opens a file
    assert feed_scanner("import os\ndef f(fd):\n    return os.fdopen(fd, 'rb')\n") == [] and feed_scanner("def f(p):\n    return p.open('r')\n") == []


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
