"""V1, the Vault never writes: the source of `orchestrator/vault/` and of its routes is read by an AST scanner that finds any call that could write (a file opened for
writing, a delete, a rename, a make-folder, a non-SELECT statement, a store transaction) and any import of a store, engine or orchestrator module that is not on a short
list of pure ones; and every read of the service is run against a world whose files and tables are compared before and after. The scanner is itself tested against code
that DOES write, so that it cannot pass by finding nothing."""
import ast
import hashlib
import os
import re
from pathlib import Path

import pytest
from orchestrator.vault_rig import NOW, add_task, make_library_version, make_run, make_transcript, seed_org, set_owner_notes, set_team_pack

import sutra_app.orchestrator.api.vault as vault_api
import sutra_app.orchestrator.vault as vault_pkg
from sutra_app.orchestrator.vault.service import VaultService

PACKAGE = Path(vault_pkg.__file__).parent
SOURCES = sorted(PACKAGE.glob("*.py")) + [Path(vault_api.__file__)]
PURE = {"sutra_app.engine.spec", "sutra_app.library.practice", "sutra_app.orchestrator.errors",          # ids, the practice packs, the error types
        "sutra_app.engine.wf_skills_read",                                                                    # D679: the workflow skills, read only (scanned below)
        "sutra_app.engine.wf_template",                                                                       # a rule of a workflow template in words (scanned below)
        "sutra_app.engine.j2_types"}                                                                          # D840: the run records' labels; it reads no store and writes nothing
ROUTES_ONLY = {"sutra_app.orchestrator.api.deps", "sutra_app.orchestrator.db"}                            # the response class and `run_blocking`
WRITERS = {"write_text", "write_bytes", "mkdir", "makedirs", "unlink", "remove", "rmdir", "rmtree", "rename", "renames", "symlink", "link", "chmod", "chown", "utime", "truncate",
           "touch", "copy", "copy2", "copyfile", "copytree", "move", "mkstemp", "mkdtemp", "executescript", "tx", "checkpoint", "commit", "rollback", "executemany"}
WRITING_MODULES = {"shutil", "tempfile"}
SQL_WRITE = re.compile(r"^\s*(INSERT|UPDATE|DELETE|REPLACE|DROP|CREATE|ALTER|VACUUM|REINDEX|ATTACH|DETACH|PRAGMA|BEGIN IMMEDIATE)\b")


def violations(source: str, *, routes: bool = False) -> list[str]:
    """What in `source` could write or mutate; empty means the code only reads."""
    found: list[str] = []
    allowed = PURE | (ROUTES_ONLY if routes else set())
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.ImportFrom) and node.level >= 2:
            found.append("a relative import that leaves the package")
        elif isinstance(node, ast.ImportFrom) and node.module and node.module.split(".")[0] == "sutra_app" and not node.module.startswith("sutra_app.orchestrator.vault"):
            if node.module not in allowed and not all(f"{node.module}.{a.name}" in allowed for a in node.names):         # `from sutra_app.library import practice` is the module `...library.practice`
                found.append(f"imports {node.module} ({', '.join(a.name for a in node.names)})")
        elif isinstance(node, ast.Import):
            found += [f"imports {a.name}" for a in node.names if a.name.split(".")[0] == "sutra_app" and not a.name.startswith("sutra_app.orchestrator.vault") and a.name not in allowed]
        elif isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Name) and func.id == "open":
                mode = node.args[1] if len(node.args) > 1 else next((k.value for k in node.keywords if k.arg == "mode"), None)
                if mode is not None and not (isinstance(mode, ast.Constant) and isinstance(mode.value, str) and not set(mode.value) & set("wax+")):
                    found.append("opens a file for writing (or with a mode that is not a plain read)")
            elif isinstance(func, ast.Attribute):
                owner = func.value.id if isinstance(func.value, ast.Name) else ""
                if func.attr in WRITERS or owner in WRITING_MODULES or (func.attr == "replace" and owner in ("os", "oslayer", "shutil")):
                    found.append(f"calls {owner + '.' if owner else ''}{func.attr}")
                if func.attr == "execute":
                    first = node.args[0] if node.args else None
                    if not (isinstance(first, ast.Constant) and isinstance(first.value, str) and re.match(r"^\s*(SELECT|WITH)\b", first.value)):
                        found.append("executes a statement that is not a literal SELECT")
        elif isinstance(node, ast.Constant) and isinstance(node.value, str) and SQL_WRITE.match(node.value):
            found.append(f"holds a write statement: {node.value[:40]!r}")
    return found


@pytest.mark.parametrize("path", SOURCES, ids=lambda p: p.name)
def test_no_source_of_the_vault_can_write_or_imports_anything_that_does(path):
    assert violations(path.read_text(encoding="utf-8"), routes=path.name == "vault.py" and path.parent.name == "api") == []


def test_the_scanner_catches_each_kind_of_write_so_finding_nothing_means_something():
    bad = {
        "open w": "open('x', 'w')", "open a": "open('x', mode='a')", "open r+": "open('x', 'r+b')", "open dynamic mode": "m='w'\nopen('x', m)",
        "write_text": "p.write_text('x')", "unlink": "p.unlink()", "os.remove": "os.remove('x')", "os.replace": "os.replace('a', 'b')", "mkdir": "p.mkdir()", "makedirs": "os.makedirs('x')",
        "rmtree": "shutil.rmtree('x')", "shutil copy": "shutil.copy('a', 'b')", "tempfile": "tempfile.mkdtemp()", "rename": "p.rename('x')", "symlink": "os.symlink('a', 'b')",
        "utime": "os.utime('x', None)", "insert": "conn.execute('INSERT INTO t VALUES (1)')", "update": "x = \"UPDATE t SET a = 1\"", "delete": "c.execute('DELETE FROM t')",
        "dynamic sql": "c.execute(sql)", "fstring sql": "c.execute(f'SELECT {x}')", "pragma": "c.execute('PRAGMA journal_mode=WAL')", "tx": "with db.tx() as t: pass", "commit": "conn.commit()",
        "mutator import": "from sutra_app.orchestrator.tasks import TaskStore", "engine import": "from sutra_app.engine import j2", "plain import": "import sutra_app.orchestrator.chats",
        "routes-only import in the package": "from sutra_app.orchestrator.db import run_blocking",
        "a mutator named in a from-import": "from sutra_app.library import registry", "a relative import out of the package": "from ..tasks import TaskStore",
    }
    for name, source in bad.items():
        assert violations(source), f"the scanner missed: {name}"
    good = "import os\nfrom sutra_app.engine.spec import is_run_id\nfrom sutra_app.library import practice\nfrom . import links\nfrom sutra_app.orchestrator.vault import links\nx = open('f')\ny = open('f', 'rb')\nz = open('f', mode='r')\nconn.execute('SELECT 1')\nw = 'abc'.replace('a', 'b')\nq = os.path.join('a')\n"
    assert violations(good) == []
    assert violations("from sutra_app.orchestrator.db import run_blocking", routes=True) == [], "the routes may use run_blocking"


def snapshot(root: Path, db) -> dict:
    files = {}
    for p in sorted(root.rglob("*")):
        if p.is_file() and not p.name.startswith("db.sqlite3"):
            st = p.stat()
            files[str(p.relative_to(root))] = (st.st_size, st.st_mtime_ns, hashlib.sha256(p.read_bytes()).hexdigest())
    tables = {}
    for (name,) in db.conn().execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'chat_search%'").fetchall():
        tables[name] = hashlib.sha256(repr([tuple(r) for r in db.conn().execute(f"SELECT * FROM {name}").fetchall()]).encode()).hexdigest()
    return {"files": files, "tables": tables}


def test_running_every_read_leaves_every_file_and_every_table_exactly_as_it_was(db, settings, tmp_path):
    seed_org(db, [("web", "Web")])
    add_task(db, "t-1", "web", "j2-20261201-100000-1", "Build it", created_at=NOW)
    set_team_pack(db, "web", "product-build")
    set_owner_notes(db, [{"id": 1, "group": "work", "text": "Orders ship Fridays."}])
    run = make_run(settings.data_dir, "web", "j2-20261201-100000-1", {"pages.md": "# Pages\n\nSee [[copy]] and [[nowhere]].\n", "copy.md": "# Copy\n\n[[pages]]\n"},
                   artifacts=[{"file": "pages.md", "type": "website", "kind": "type", "workflows": ["W-1"]}, {"file": "copy.md", "type": "website", "kind": "type", "depends_on": []},
                              {"file": "gone.md", "kind": "type", "type": "documents"}],
                   templates=[{"artifact": "website", "section": "Contact", "kind": "generic", "template": "WEBSITE/1 · Contact", "version": 1}])
    make_library_version(settings.data_dir, "website", "pages", "x", 1, name="X template", section="Pages")
    projects = tmp_path / "projects"
    make_transcript(projects, os.path.realpath(run), "sess-1")
    before = snapshot(tmp_path, db)
    s = VaultService(db, settings.data_dir, projects_dir=projects, cache_ttl=0.0)
    base = "departments/web/runs/j2-20261201-100000-1"
    s.tree()
    for path in (f"{base}/pages.md", f"{base}/copy.md", "library/skills/product-build.md", "library/website/pages/x/v1.md", "library/website/generic.md", "notes/work.md",
                 "transcripts/j2-20261201-100000-1/sess-1.md"):
        s.doc(path)
        s.filing(path)
        s.links(path)
        s.graph(path, "local", 3)
    s.search("Pages")
    s.search("Orders")
    for ref in ("pages", "web", "j2-20261201-100000-1", f"{base}/pages.md", "[[copy|x]]", f"run:web/j2-20261201-100000-1"):
        s.resolve(ref)
    s.graph(None, "global")
    for bad in ("../x.md", "gone", "", f"{base}/gone.md"):
        for call in (s.doc, s.filing, s.links):
            with pytest.raises(Exception):
                call(bad)
    assert snapshot(tmp_path, db) == before and before["files"] and before["tables"]
    assert not list(tmp_path.rglob("*.tmp")) and not [p for p in tmp_path.rglob("*") if p.name.endswith(("-journal", ".lock"))]


def test_the_snapshot_itself_notices_a_change(db, settings, tmp_path):
    seed_org(db, [("web", "Web")])
    run = make_run(settings.data_dir, "web", "j2-20261201-100000-1", {"prd.md": "# PRD\n"})
    before = snapshot(tmp_path, db)
    (run / "prd.md").write_text("# PRD changed\n")
    assert snapshot(tmp_path, db) != before
    before = snapshot(tmp_path, db)
    with db.tx() as tx:
        tx.conn.execute("INSERT INTO meta(key, value) VALUES ('k', 'v')")
    assert snapshot(tmp_path, db) != before


def test_the_workflow_skills_the_vault_reads_come_from_a_module_that_only_reads():
    """D679: `sutra_app.engine.wf_skills_read` is on the allowed list because it writes nothing: the same scanner says so."""
    from sutra_app.engine import wf_skills_read
    assert violations(Path(wf_skills_read.__file__).read_text(encoding="utf-8")) == []


def test_the_words_of_a_workflow_templates_rules_come_from_a_module_that_only_reads():
    from sutra_app.engine import wf_template
    assert violations(Path(wf_template.__file__).read_text(encoding="utf-8")) == []
