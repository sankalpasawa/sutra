"""The Vault tree and the rows it is made of (the old `_build_tree`, `WA:422-530`, re-keyed from department > charter > document to department > run > document).

Groups: every live department with its runs (a run with nothing to show is left out; a department is never), `unfiled` (a department's own `.md` files that
belong to no run), `library` (the templates and skills an agent made: the built-ins, the shipped examples, the mock and unproven ones are not listed, `library.py`), `notes` (the owner's) and `transcripts` (Claude's, grouped by run, DV5). The corpus is already bounded to
`TREE_MAX_DOC_ROWS` file-backed notes, the newest kept, so a tree never exceeds it; `truncated` says it was folded. A struck row (`missing`) is listed and
is never counted.

A run folder can also be read a page at a time (`run_page`, `GET /api/vault/tree?run=<ref>&offset=&limit=`): the run's own block of the tree (`id`, `title`, `status`,
`task_id`, `mtime`, `count`, `docs`) with `docs` cut to the page, so a client that reads one run block of the tree reads a page of it; the tree itself is unchanged.
"""
from typing import Any

from sutra_app.orchestrator.vault.library import PAGE_DEFAULT, in_vault
from sutra_app.orchestrator.vault.model import Corpus, Note, Run

__all__ = ["row_of", "filing_of", "build_tree", "run_page"]


def row_of(n: Note) -> dict[str, Any]:
    """One row of any list: the old contract's `{path, title, mtime, missing}` plus what the Vault knows of the note. `title` is the document's own first heading;
    `label` is what to show (the title, told apart by `name`, the file name, when another document of the run opens the same way)."""
    row: dict[str, Any] = {"path": n.id, "title": n.title, "label": n.label, "name": n.stem, "mtime": n.mtime, "missing": n.missing, "kind": n.kind}
    for key, value in (("type", n.type), ("type_label", n.type_label), ("agent", n.agent), ("version", n.version), ("artifact", n.artifact), ("section", n.section),
                       ("template_kind", n.template_kind), ("dept", n.dept), ("run", n.run), ("origin", n.origin)):
        if value:
            row[key] = value
    return row


def filing_of(corpus: Corpus, n: Note) -> dict[str, Any]:
    """Where a note is filed: its department, its run and the builder that wrote it. The charter lane of the old module, re-pointed (DV2). A note of the
    library, a skill or the owner's has none of the three."""
    dept = corpus.dept(n.dept) if n.dept else None
    run = corpus.run(n.dept, n.run) if n.dept and n.run else None
    return {
        "department": {"ref": dept.ref, "name": dept.name} if dept else None,
        "run": {"id": run.id, "title": run.title, "status": run.status, "task_id": run.task_id} if run else None,
        "agent": {"name": n.agent, "agents": list(n.agents)} if n.agent else None,
    }


def run_block(r: Run, docs: list[Note]) -> dict[str, Any]:
    """A run's block of the tree: its facts, the number of its notes (`count`: a struck row is never counted) and the rows of `docs`."""
    live = sum(1 for n in r.docs if not n.missing)
    return {"id": r.id, "title": r.title, "status": r.status, "task_id": r.task_id, "mtime": r.mtime, "count": live, "docs": [row_of(n) for n in docs]}


def run_page(corpus: Corpus, r: Run, offset: int = 0, limit: int = PAGE_DEFAULT) -> dict[str, Any]:
    """One page of one run's notes, in the tree's own order (newest first, a struck row last), as the run's block of the tree plus `ref`, `dept`, `total` (every row of
    the run, struck ones too), `offset`, `limit` and `truncated` (the corpus was folded by its cap, so the run may hold more than its folder says). Pages are slices of
    one list: they never overlap and never skip."""
    return {**run_block(r, r.docs[offset:offset + limit]), "ref": r.ref, "dept": r.dept, "total": len(r.docs), "offset": offset, "limit": limit, "truncated": corpus.truncated,
            "generated_at": corpus.generated_at}


def build_tree(corpus: Corpus) -> dict[str, Any]:
    rows = 0
    departments = []
    for d in corpus.depts:
        runs = []
        count = 0
        for r in d.runs:
            if not r.docs:
                continue
            block = run_block(r, r.docs)
            count += block["count"]
            rows += len(r.docs)
            runs.append(block)
        departments.append({"ref": d.ref, "name": d.name, "count": count, "runs": runs})
    unfiled = [{**row_of(n), "department": n.dept} for d in corpus.depts for n in d.unfiled]
    transcripts = []
    for g in corpus.transcripts:
        run = corpus.run(g.dept, g.run)
        transcripts.append({"run": g.run, "dept": g.dept, "title": run.title if run else g.run, "count": len(g.notes), "docs": [row_of(n) for n in g.notes]})
    library = {"templates": [row_of(n) for n in corpus.templates if in_vault(n)], "skills": [row_of(n) for n in corpus.skills if in_vault(n)]}
    notes = [row_of(n) for n in corpus.owner]
    rows += len(unfiled) + len(library["templates"]) + len(library["skills"]) + len(notes) + sum(t["count"] for t in transcripts)
    return {"departments": departments, "unfiled": unfiled, "library": library, "notes": notes, "transcripts": transcripts,
            "doc_rows": rows, "truncated": corpus.truncated, "generated_at": corpus.generated_at}
