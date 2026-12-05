"""The Vault tree (tree.py): department > run > document, the Unfiled and Transcripts groups, the struck row that is listed and never counted, the cap that folds
the oldest (V6), and the filing of a note."""
import os
import time

import pytest
from orchestrator.vault_rig import NOW, add_task, make_library_version, make_run, make_transcript, seed_org, set_owner_notes

from sutra_app.orchestrator.vault import sources
from sutra_app.orchestrator.vault.service import VaultService
from sutra_app.orchestrator.vault.tree import filing_of, row_of

RUN = "j2-20261201-100000-1"
RUN2 = "j2-20261202-100000-2"
RUN3 = "j2-20261203-100000-3"


@pytest.fixture
def world(db, settings):
    seed_org(db, [("web", "Web"), ("sales", "Sales"), ("empty", "Empty team")])
    add_task(db, "t-1", "web", RUN, "Build it", created_at=NOW)
    add_task(db, "t-2", "web", RUN2, "Polish it", created_at=NOW + 10, status="running")
    add_task(db, "t-3", "sales", RUN3, "Quote it", created_at=NOW + 20)
    return db, settings


def svc(world, **kw):
    db, settings = world
    return VaultService(db, settings.data_dir, cache_ttl=0.0, **kw)


def test_the_tree_groups_by_department_then_run_then_document_newest_first(world):
    db, settings = world
    base = int(time.time())
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# PRD\n", "hld.md": "# HLD\n"}, mtime=base - 900)
    make_run(settings.data_dir, "web", RUN2, {"prd.md": "# PRD two\n", "artifacts/plan.md": "# Plan\n"}, mtime=base - 100)
    make_run(settings.data_dir, "sales", RUN3, {"quote.md": "# Quote\n"}, mtime=base - 50)
    tree = svc(world).tree()
    assert [(d["ref"], d["name"], d["count"]) for d in tree["departments"]] == [("web", "Web", 4), ("sales", "Sales", 1), ("empty", "Empty team", 0)], "chart order; a team with no runs stays"
    web = tree["departments"][0]
    assert [r["id"] for r in web["runs"]] == [RUN2, RUN] and [r["status"] for r in web["runs"]] == ["running", "done"] and [r["count"] for r in web["runs"]] == [2, 2]
    run2 = web["runs"][0]
    assert [d["title"] for d in run2["docs"]] == ["PRD two", "Plan"] or [d["title"] for d in run2["docs"]] == ["Plan", "PRD two"], "documents are newest first, a tie broken by path"
    assert sorted(d["path"] for d in run2["docs"]) == sorted([f"departments/web/runs/{RUN2}/prd.md", f"departments/web/runs/{RUN2}/artifacts/plan.md"])
    assert all(isinstance(d["mtime"], int) and d["missing"] is False and d["kind"] == "artifact" for d in run2["docs"])
    assert tree["departments"][2]["runs"] == [] and tree["truncated"] is False and isinstance(tree["generated_at"], int)
    mtimes = [d["mtime"] for d in run2["docs"]]
    assert mtimes == sorted(mtimes, reverse=True)


def test_a_run_with_nothing_to_show_is_left_out_of_the_tree_but_a_department_never_is(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# PRD\n"})                   # RUN2 has no folder, RUN3 neither
    tree = svc(world).tree()
    assert [r["id"] for r in tree["departments"][0]["runs"]] == [RUN] and [d["ref"] for d in tree["departments"]] == ["web", "sales", "empty"]
    assert svc(world).search("Polish")["records"] == [{"kind": "run", "ref": f"run:web/{RUN2}", "title": "Polish it", "matched_on": ["title"]}], "the run is still known to resolve and to search"


def test_a_row_the_engine_listed_and_the_disk_lacks_is_listed_struck_last_and_never_counted(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# PRD\n"}, artifacts=[{"file": "prd.md", "type": "prd", "kind": "type"}, {"file": "hld.md", "type": "hld", "kind": "type"}])
    run = svc(world).tree()["departments"][0]["runs"][0]
    assert [(d["path"].rsplit("/", 1)[-1], d["missing"], d["mtime"] is None) for d in run["docs"]] == [("prd.md", False, False), ("hld.md", True, True)]
    assert run["count"] == 1 and svc(world).tree()["departments"][0]["count"] == 1 and svc(world).tree()["doc_rows"] >= 2, "a struck row is a row (the old doc_rows counted it) and not a document"


def test_unfiled_holds_a_departments_own_markdown_that_belongs_to_no_run(world):
    db, settings = world
    (settings.data_dir / "departments" / "web").mkdir(parents=True, exist_ok=True)
    (settings.data_dir / "departments" / "web" / "handbook.md").write_text("# Team handbook\n")
    (settings.data_dir / "departments" / "web" / "department.json").write_text("{}")
    (settings.data_dir / "departments" / "web" / ".secret.md").write_text("# no\n")
    tree = svc(world).tree()
    assert [(r["path"], r["title"], r["department"]) for r in tree["unfiled"]] == [("departments/web/handbook.md", "Team handbook", "web")]
    assert svc(world).doc("departments/web/handbook.md")["filing"] == {"department": {"ref": "web", "name": "Web"}, "run": None, "agent": None}


def test_the_library_the_owners_notes_and_the_transcripts_are_groups_of_their_own(world, tmp_path):
    db, settings = world
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": "# PRD\n"})
    make_library_version(settings.data_dir, "prd", "problem", "x", 1, name="X template", section="Problem")
    set_owner_notes(db, [{"id": 1, "group": "work", "text": "Orders ship Fridays."}])
    projects = tmp_path / "projects"
    make_transcript(projects, os.path.realpath(run), "sess-1")
    tree = svc(world, projects_dir=projects).tree()
    assert [(r["path"], r["origin"]) for r in tree["library"]["templates"]] == [("library/prd/problem/x/v1.md", "agent")] and tree["library"]["skills"] == [], \
        "only what an agent made is listed: not the 9 generics, not the packaged packs"
    assert [r["path"] for r in tree["notes"]] == ["notes/work.md"]
    assert tree["transcripts"] == [{"run": RUN, "dept": "web", "title": "Build it", "count": 1, "docs": [tree["transcripts"][0]["docs"][0]]}]
    assert tree["transcripts"][0]["docs"][0]["path"] == f"transcripts/{RUN}/sess-1.md" and tree["transcripts"][0]["docs"][0]["kind"] == "transcript"
    assert "sess-1" not in str(tree["departments"]), "a transcript is never in the main tree (DV5)"


def test_more_documents_than_the_cap_fold_the_oldest_and_say_so(world):
    db, settings = world
    base = int(time.time())
    make_run(settings.data_dir, "web", RUN, {f"d{i}.md": f"# D{i}\n" for i in range(8)})
    for i in range(8):
        os.utime(settings.data_dir / "departments" / "web" / "runs" / RUN / f"d{i}.md", (base - 100 + i, base - 100 + i))
    tree = svc(world, cap=5).tree()
    docs = tree["departments"][0]["runs"][0]["docs"]
    assert tree["truncated"] is True and [d["title"] for d in docs] == ["D7", "D6", "D5", "D4", "D3"], "the newest five are kept"
    assert svc(world, cap=5).search("D0")["documents"] == [] and svc(world, cap=8).tree()["truncated"] is False
    with pytest.raises(Exception):
        svc(world, cap=5).doc(f"departments/web/runs/{RUN}/d0.md")


def test_filing_names_the_department_the_run_and_the_builder_and_row_of_carries_what_the_vault_knows(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# PRD\n"}, artifacts=[{"file": "prd.md", "type": "prd", "kind": "type", "workflows": ["W-1", "W-2"], "workflow": "W-2", "version": 4}])
    s = svc(world)
    corpus = s.corpus()
    note = corpus.note(f"departments/web/runs/{RUN}/prd.md")
    assert filing_of(corpus, note) == {"department": {"ref": "web", "name": "Web"}, "run": {"id": RUN, "title": "Build it", "status": "done", "task_id": "t-1"},
                                       "agent": {"name": "W-2", "agents": ["W-1", "W-2"]}}
    row = row_of(note)
    assert {"path", "title", "mtime", "missing", "kind"} <= set(row) and row["type"] == "prd" and row["agent"] == "W-2" and row["version"] == 4 and row["run"] == RUN
    assert "artifact" not in row and "template_kind" not in row, "a key with no value is not sent"
    assert sources.read_note(note)[0] == "# PRD\n"


# ---- a run with more than five hundred documents is never cut silently (review 2) -----------------------------------------------------------------
def test_a_run_with_six_hundred_and_thirty_documents_lists_every_one_opens_it_and_finds_it(world):
    db, settings = world
    docs = {f"top{i:02d}.md": f"# Top {i:02d}\n" for i in range(30)} | {f"artifacts/a{i:03d}.md": f"# Art {i:03d}\n" for i in range(600)}
    make_run(settings.data_dir, "web", RUN, docs)
    s = svc(world)
    tree = s.tree()
    run = tree["departments"][0]["runs"][0]
    assert len(run["docs"]) == 630 and run["count"] == 630 and tree["departments"][0]["count"] == 630 and tree["truncated"] is False
    last = f"departments/web/runs/{RUN}/artifacts/a599.md"
    assert last in {d["path"] for d in run["docs"]} and s.doc(last)["content"] == "# Art 599\n"
    found = s.search("Art 599")
    assert [d["path"] for d in found["documents"]] == [last] and found["counts"]["documents"] == 1


def test_a_run_folder_cut_by_the_cap_keeps_the_newest_and_says_so_whichever_step_cut_it(world, monkeypatch):
    db, settings = world
    base = int(time.time())
    make_run(settings.data_dir, "web", RUN, {f"artifacts/a{i:02d}.md": f"# Art {i:02d}\n" for i in range(25)})
    for i in range(25):
        os.utime(settings.data_dir / "departments" / "web" / "runs" / RUN / "artifacts" / f"a{i:02d}.md", (base - 500 + i, base - 500 + i))
    opened: list[str] = []
    real = sources.note_title_text
    monkeypatch.setattr(sources, "note_title_text", lambda path, stem, root: (opened.append(stem), real(path, stem, root))[1])
    tree = svc(world, cap=10).tree()                                     # 25 files, cap 10: the walk (limit 40) lists all of them, the newest ten are kept
    assert sorted(opened) == [f"a{i:02d}" for i in range(15, 25)], "and only those ten are opened to read a title: a run of thousands costs the cap, not its size"
    assert tree["truncated"] is True and [d["title"] for d in tree["departments"][0]["runs"][0]["docs"]] == [f"Art {i:02d}" for i in range(24, 14, -1)]
    assert svc(world, cap=25).tree()["truncated"] is False, "a run of exactly the cap is whole"
    walked = svc(world, cap=5).tree()                                    # 25 files, cap 5: the walk stops at 20 files, which is a cut too
    assert walked["truncated"] is True and len(walked["departments"][0]["runs"][0]["docs"]) == 5


def test_a_struck_row_past_the_cap_is_a_cut_that_is_said(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {f"d{i}.md": f"# D{i}\n" for i in range(3)}, artifacts=[{"file": "gone.md", "type": "prd", "kind": "type"}])
    assert svc(world, cap=4).tree()["truncated"] is False and len(svc(world, cap=4).tree()["departments"][0]["runs"][0]["docs"]) == 4, "three files and the struck row fit"
    tree = svc(world, cap=3).tree()
    assert tree["truncated"] is True and len(tree["departments"][0]["runs"][0]["docs"]) == 3, "the struck row would be a fourth: left out, and said"


def test_template_versions_past_the_listing_cap_are_a_cut_that_the_tree_and_the_library_say(world, monkeypatch):
    db, settings = world
    monkeypatch.setattr(sources, "LIBRARY_VERSIONS_CAP", 3)
    for i in range(3):
        make_library_version(settings.data_dir, "prd", "problem", f"t{i}", 1, name=f"Template {i}", section="Problem")
    s = svc(world)
    assert s.tree()["truncated"] is False and s.library(limit=100)["truncated"] is False and s.library(limit=100)["counts"]["agent"] == 3, "exactly the cap is whole"
    make_library_version(settings.data_dir, "prd", "problem", "t3", 1, name="Template 3", section="Problem")
    assert s.tree()["truncated"] is True and s.library(limit=100)["truncated"] is True and s.library(limit=100)["counts"]["agent"] == 3
