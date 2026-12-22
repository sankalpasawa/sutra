"""Builders for the Vault tests: a data folder with departments, runs, documents, workflow skills and transcripts, and the SQLite rows that go with
them, written through the real schema (foreign keys on) so a test never stands on a mock of the store. Fixtures only (the tests that use it import it, as they
import `projects_rig`)."""
import json
import os
from pathlib import Path

__all__ = ["seed_org", "add_task", "make_run", "make_library_version", "make_workflow_skill", "set_owner_notes", "set_team_pack", "hide_dept", "make_transcript", "encode_cwd", "routes_under", "NOW"]

NOW = 1_793_786_404                         # a fixed clock, as the J2 fixtures use


def seed_org(db, depts: list[tuple[str, str]], *, ts: int = NOW) -> None:
    """The root and one department per `(id, name)`, in chart order, each with its `departments` row (`home_dir` is `departments/<id>`)."""
    with db.tx() as tx:
        c = tx.conn
        c.execute("INSERT OR IGNORE INTO org_nodes(id, kind, name, purpose, state, created_rev, ts) VALUES ('root', 'root', 'Org', '', 'active', 1, ?)", (ts,))
        for position, (dept, name) in enumerate(depts):
            c.execute("INSERT INTO org_nodes(id, kind, name, purpose, state, created_rev, ts) VALUES (?, 'department', ?, 'p', 'active', 1, ?)", (dept, name, ts))
            c.execute("INSERT INTO org_edges(parent_id, child_id, position) VALUES ('root', ?, ?)", (dept, position))
            c.execute("INSERT INTO departments(id, home_dir, body, sha256, ts) VALUES (?, ?, '{}', 'x', ?)", (dept, f"departments/{dept}", ts))


def add_task(db, task_id: str, dept: str, run_id: str | None, title: str = "A task", status: str = "done", created_at: int = NOW) -> None:
    with db.tx() as tx:
        tx.conn.execute("INSERT INTO tasks(id, dept_id, title, user_text, status, run_id, created_at, ended_at) VALUES (?, ?, ?, 'ask', ?, ?, ?, ?)",
                        (task_id, dept, title, status, run_id, created_at, created_at + 60 if status in ("done", "done_with_open_items", "stopped", "crashed", "cancelled") else None))


def hide_dept(db, dept: str) -> None:
    with db.tx() as tx:
        tx.conn.execute("UPDATE departments SET hidden_at = ? WHERE id = ?", (NOW, dept))


def make_run(data_dir, dept: str, run_id: str, docs: dict[str, str] | None = None, *, files: dict[str, str] | None = None, artifacts: list[dict] | None = None,
             templates: list[dict] | None = None, mtime: int | None = None) -> Path:
    """A run folder `<data>/departments/<dept>/runs/<run id>/` with its `.md` documents (`docs`: path inside the run -> text), other files (`files`), the engine's
    `artifacts.json` rows and `templates.json` decisions. Returns the run folder."""
    run = Path(data_dir) / "departments" / dept / "runs" / run_id
    run.mkdir(parents=True, exist_ok=True)
    for rel, text in {**(docs or {}), **(files or {})}.items():
        target = run / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        if mtime is not None:
            os.utime(target, (mtime, mtime))
    if artifacts is not None:
        (run / "artifacts.json").write_text(json.dumps({"schema": "artifacts/1", "rows": artifacts}), encoding="utf-8")
    if templates is not None:
        (run / "templates.json").write_text(json.dumps({"library": "library", "decisions": templates}), encoding="utf-8")
    for host in ("task.json", "inbox.jsonl", "events.jsonl"):                     # the run's own internals: never notes
        (run / host).write_text("{}\n", encoding="utf-8")
    return run


_DEFAULT_MADE_BY = {"run": "j2-made", "workflow": "W-3", "date": "2026-11-03 16:11:11"}


def make_library_version(data_dir, artifact: str, section_slug: str, slug: str, version: int, *, name: str, section: str, fields: list[dict] | None = None,
                         extends: str | None = None, kind: str = "specialised", used_by: int = 0, sha: str | None = None, made_by: dict | None = _DEFAULT_MADE_BY,
                         mock: bool | None = None) -> Path:
    """A template version `<data>/library/<artifact>/<section slug>/<slug>/v<N>/{spec,meta}.json`, as an install that saved templates before D785 still holds one.
    D785: the Vault no longer shows such a version; the tests make one to prove it stays out. By default it is made by a run here (`made_by`), carries no content stamp
    and is not mock: pass `sha=` to stamp it, `made_by=None` for a version no run claims, `mock=True` for a demo one."""
    vdir = Path(data_dir) / "library" / artifact / section_slug / slug / f"v{version}"
    vdir.mkdir(parents=True, exist_ok=True)
    spec = {"schema": "template-library/1", "name": name, "artifact": artifact, "section": section, "version": version, "description": f"{name} for {section}.",
            "kind": kind, "fields": fields or [{"name": "statement", "type": "string", "required": True, "description": "the point"}], "objects": [], "rules": []}
    if extends:
        spec["extends"] = extends
    (vdir / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    meta: dict = {"name": name, "version": version, "created": "2026-11-03T16:11:11", "used_by": [{"run": "j2-x"}] * used_by}
    if made_by is not None:
        meta["made_by"] = made_by
    if sha is not None:
        meta["sha"] = sha
    if mock is not None:
        meta["mock"] = mock
    (vdir / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
    return vdir


def make_workflow_skill(data_dir, name: str, *, made_by: dict | None = None) -> str:
    """A workflow skill (D679) an agent made, saved through the engine's own store under `<data>/library/skills/`. Returns its Vault note id."""
    from sutra_app.engine import wf_skills
    got = wf_skills.save(name, "How to read every page of a paged web service. Use when a builder lists more items than one reply holds.",
                         "## Steps\n\n1. Read the service's own page on paging before you write the loop.\n2. Ask for the next page with the token the last reply gave, until "
                         "a reply gives none.\n\n## Gotchas\n\n- A page may come back empty while a token is still given: go on.\n",
                         source={"kind": "written", "need": "paging"}, made_by=made_by or {"run": "j2-20261201-100000-1", "workflow": "W-2"},
                         lib=str(Path(data_dir) / "library"), now=1796119200)
    assert got.get("ok"), got
    return f"library/workflow-skills/{got['name']}.md"


def set_owner_notes(db, notes: list[dict]) -> None:
    with db.tx() as tx:
        tx.conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('owner_notes', ?)", (json.dumps({"v": 1, "next": len(notes) + 1, "notes": notes, "history": [{"at": NOW}]}),))


def set_team_pack(db, dept: str, pack: str) -> None:
    with db.tx() as tx:
        tx.conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)", (f"rules:{dept}", json.dumps({"rules": [], "pack": pack, "declined": []})))


def encode_cwd(path) -> str:
    """The folder name Claude gives a working folder under `projects/`."""
    return "".join(ch if ch.isalnum() and ch.isascii() else "-" for ch in str(path))


def make_transcript(projects: Path, cwd, session: str, *, agent: str | None = None, prompt: str = "Write the plan.", reply: str = "Done.", mtime: int | None = None) -> Path:
    """A Claude transcript for a session that worked in `cwd`: `<projects>/<encoded cwd>/<session>.jsonl`, or for a subagent
    `<projects>/<encoded cwd>/<session>/subagents/<agent>.jsonl`."""
    project = projects / encode_cwd(cwd)
    path = (project / session / "subagents" / f"{agent}.jsonl") if agent else (project / f"{session}.jsonl")
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = [{"type": "user", "cwd": str(cwd), "gitBranch": "main", "timestamp": "2026-12-03T10:00:00Z", "message": {"role": "user", "content": prompt}},
             {"type": "assistant", "timestamp": "2026-12-03T10:00:05Z", "message": {"role": "assistant", "content": [
                 {"type": "text", "text": reply}, {"type": "tool_use", "id": "tu1", "name": "Bash", "input": {"command": "ls -la"}}]}},
             {"type": "user", "timestamp": "2026-12-03T10:00:06Z", "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "tu1", "content": "total 0"}]}}]
    path.write_text("\n".join(json.dumps(x) for x in lines) + "\n", encoding="utf-8")
    if mtime is not None:
        os.utime(path, (mtime, mtime))
    return path


def routes_under(app, prefix: str) -> list:
    """Every route of `app` whose path starts with `prefix`. FastAPI 0.162 keeps an included router as one `_IncludedRouter` with no `path` of its own, so a scan of
    `app.routes` by `.path` finds nothing and a test built on it passes whether the routes exist or not; this walks into them."""
    found = []
    for route in app.routes:
        inner = getattr(route, "original_router", None)
        for each in (inner.routes if inner is not None else [route]):
            if str(getattr(each, "path", "")).startswith(prefix):
                found.append(each)
    return found
