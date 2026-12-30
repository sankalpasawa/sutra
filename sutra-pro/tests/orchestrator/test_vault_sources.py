"""The Vault corpus (sources.py): which files are notes and which are not, how departments and runs are ordered, the struck row of a document the engine listed
and the disk lacks, the files that are never listed, the typed relations the data already holds, the notes the Vault makes itself, and a broken record that
must never be fatal (the old module's orphan corpus)."""
import json
import os

import pytest
from orchestrator.vault_rig import NOW, add_task, hide_dept, make_library_version, make_run, make_transcript, seed_org, set_owner_notes, set_team_pack

from sutra_app.orchestrator.vault import sources
from sutra_app.orchestrator.vault.model import agent_ref, run_ref

RUN = "j2-20261201-100000-1"
RUN2 = "j2-20261202-100000-2"
PRD = "# Product requirements\n\nThe problem is slow checkout.\n"
HLD = "# High level design\n\nTraces to [[prd]].\n"


def corpus(db, settings, projects=None, **kw):
    return sources.build_corpus(db, settings.data_dir, projects, **kw)


def ids(c):
    return sorted(n.id for n in c.notes.values())


@pytest.fixture
def world(db, settings):
    seed_org(db, [("web", "Web"), ("sales", "Sales")])
    add_task(db, "t-1", "web", RUN, "Build the checkout page", created_at=NOW)
    add_task(db, "t-2", "web", RUN2, "Polish the page", created_at=NOW + 100)
    return db, settings


# ---- what is a note --------------------------------------------------------------------------------------------------------------------------
def test_the_markdown_of_a_run_folder_are_notes_and_the_runs_own_internals_are_not(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"prd.md": PRD, "hld.md": HLD, "artifacts/plan.md": "# Plan\n", "artifacts/deep/er/x.md": "# Deep\n"},
             files={"notes.txt": "x", ".hidden.md": "# no", "artifacts/data.json": "{}", "site/index.html": "<p>", "site/hld-v1.md": "# old version\n"})
    c = corpus(db, settings)
    docs = sorted(n.id for n in c.notes.values() if n.kind == "artifact")
    base = f"departments/web/runs/{RUN}"
    assert docs == [f"{base}/artifacts/deep/er/x.md", f"{base}/artifacts/plan.md", f"{base}/hld.md", f"{base}/prd.md"], "task.json, inbox.jsonl, events.jsonl, site/ versions and dot names are not notes"
    prd = c.note(f"{base}/prd.md")
    assert prd.title == "Product requirements" and prd.dept == "web" and prd.run == RUN and prd.rel == "prd.md"
    assert prd.type is None and prd.type_label is None, "no row and no type names this file: the engine's types.json lists no markdown file now (D591), so a file name types nothing"
    assert c.note(f"{base}/artifacts/plan.md").type is None, "a file of no document type has no type"
    assert c.note(f"{base}/PRD.MD") is not None, "join keys are lower-cased (a case-insensitive disk)"


def test_a_title_is_the_first_heading_outside_a_code_fence_else_the_file_name(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"a.md": "```\n# not a title\n```\n# Real title\n", "b.md": "no heading here\n", "c.md": "# \n", "d.md": "~~~sh\n# comment\n~~~\n"})
    c = corpus(db, settings)
    got = {n.rel: n.title for n in c.notes.values() if n.run == RUN}
    assert got == {"a.md": "Real title", "b.md": "b", "c.md": "c", "d.md": "d"}


def test_departments_come_in_chart_order_runs_newest_first_with_the_task_title_and_an_orphan_folder_is_kept(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"prd.md": PRD})
    make_run(settings.data_dir, "web", RUN2, {"prd.md": PRD})
    make_run(settings.data_dir, "web", "j2-orphan-3", {"prd.md": PRD}, mtime=NOW - 1000)       # a folder no task row names, last touched before the tasks
    (settings.data_dir / "departments" / "web" / "runs" / "not-a-run").mkdir()          # not a run id: ignored
    c = corpus(db, settings)
    assert [d.ref for d in c.depts] == ["web", "sales"] and c.depts[0].name == "Web"
    runs = c.depts[0].runs
    assert [r.id for r in runs] == [RUN2, RUN, "j2-orphan-3"], "newest first; a run with no task row is placed by its folder's time"
    assert [r.title for r in runs] == ["Polish the page", "Build the checkout page", "j2-orphan-3"] and runs[2].status == "" and runs[2].task_id is None
    assert runs[0].status == "done" and runs[0].task_id == "t-2"


def test_a_task_whose_folder_is_gone_has_a_run_with_no_notes_and_a_hidden_department_is_not_listed(world):
    db, settings = world
    c = corpus(db, settings)                                                               # no folder was made for either task
    assert [r.on_disk for r in c.depts[0].runs] == [False, False] and not [n for n in c.notes.values() if n.kind == "artifact"]
    hide_dept(db, "sales")
    assert [d.ref for d in corpus(db, settings).depts] == ["web"], "a team the owner deleted leaves the Vault as it leaves the team list (D426)"


def test_a_document_the_engine_listed_and_the_disk_lacks_stays_as_a_struck_row_but_is_never_readable(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"prd.md": PRD}, artifacts=[{"file": "prd.md", "type": "prd", "kind": "type"}, {"file": "hld.md", "type": "hld", "kind": "type"},
                                                                          {"file": "site/index.html", "type": "website", "kind": "type"}])
    c = corpus(db, settings)
    hld = c.note(f"departments/web/runs/{RUN}/hld.md")
    assert hld is not None and hld.missing and hld.mtime is None and hld.type == "hld" and sources.read_note(hld) is None
    assert c.note(f"departments/web/runs/{RUN}/site/index.html") is None, "only a markdown file is a document"
    assert sources.read_note(c.note(f"departments/web/runs/{RUN}/prd.md"))[0] == PRD


def test_a_listed_document_is_a_note_in_whatever_folder_a_builder_put_it_and_only_one_that_is_gone_is_struck(world):
    db, settings = world
    made = {"product/item-1.md": "# Item one\n\nLittle Fig, 24 hours.\n", "site/texts/de/home/start/hero.md": "# Hero\n", "product/not-listed.md": "# Scratch\n",
            "product/secrets.md": "# keys\n", "product/.draft/a.md": "# a\n", "artifacts/1/2/3/4/5/deep.md": "# Deep\n"}
    make_run(settings.data_dir, "web", RUN, {"prd.md": PRD}, files=made,
             artifacts=[{"file": f, "type": "notes", "kind": "type", "form": "file", "workflow": "W-1", "workflows": ["W-1"], "version": 2}
                        for f in ("product/item-1.md", "product/gone.md", "site/texts/de/home/start/hero.md", "product/secrets.md", "product/.draft/a.md", "artifacts/1/2/3/4/5/deep.md")])
    c = corpus(db, settings)
    docs = {n.rel: n for n in c.run("web", RUN).docs}
    assert {rel: n.missing for rel, n in docs.items()} == {"prd.md": False, "product/item-1.md": False, "site/texts/de/home/start/hero.md": False, "artifacts/1/2/3/4/5/deep.md": False,
                                                           "product/gone.md": True}, "what nobody listed, a credential and a dot folder are no notes, and none of them is called gone"
    item = docs["product/item-1.md"]
    assert item.title == "Item one" and item.agents == ("W-1",) and item.version == 2 and "Little Fig, 24 hours." in sources.read_note(item)[0]


@pytest.mark.skipif(os.name == "nt", reason="symbolic links need a privilege on Windows")
def test_a_listed_document_behind_a_link_is_neither_followed_nor_called_gone(world, tmp_path):
    db, settings = world
    (tmp_path / "outside").mkdir()
    (tmp_path / "outside" / "stolen.md").write_text("# private\n")
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD}, artifacts=[{"file": "product/stolen.md", "type": "notes", "kind": "type", "form": "file"}])
    os.symlink(tmp_path / "outside", run / "product")
    assert [n.rel for n in corpus(db, settings).run("web", RUN).docs] == ["prd.md"]


def test_documents_that_open_with_the_same_heading_are_told_apart_by_their_file_name(world):
    """The old engine's PRD, HLD and LLD all opened with `# <the product's name>`: three rows that read alike are useless, so each is shown as `title · file name`. (D591 deleted
    that chain: these rows are what a run of an old install holds. They keep the type their row recorded and have no label, which came from the deleted types.json entries.)"""
    db, settings = world
    rows = [{"file": "prd.md", "type": "prd", "kind": "type", "form": "document"}, {"file": "hld.md", "type": "hld", "kind": "type", "form": "document"},
            {"file": "artifacts/plan.md", "type": "file", "kind": "type", "form": "file", "workflows": ["W-1"], "workflow": "W-1"}]
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# Brew Lab\n\n## Problem\n", "hld.md": "# Brew Lab\n\n## Purpose\n", "lld.md": "# Low level\n", "artifacts/plan.md": "# Brew Lab\n"}, artifacts=rows)
    c = corpus(db, settings)
    base = f"departments/web/runs/{RUN}"
    got = {n.rel: (n.title, n.label, n.stem) for n in c.notes.values() if n.run == RUN}
    assert got["prd.md"] == ("Brew Lab", "Brew Lab · prd", "prd") and got["hld.md"] == ("Brew Lab", "Brew Lab · hld", "hld")
    assert got["artifacts/plan.md"][1] == "Brew Lab · plan", "a file a workflow wrote counts among the alike ones"
    assert got["lld.md"] == ("Low level", "Low level", "lld"), "a heading of its own is shown as it is"
    assert [(c.note(f"{base}/{k}.md").type, c.note(f"{base}/{k}.md").type_label) for k in ("prd", "hld", "lld")] == [("prd", None), ("hld", None), (None, None)], \
        "a row's recorded type is kept and has no label any more; lld.md has no row and a file name no longer types it"
    assert c.note(f"{base}/artifacts/plan.md").type is None, "a row of form `file` is no document type, whatever its type word says"
    assert c.note(f"{base}/artifacts/plan.md").agent == "W-1" and c.note(f"{base}/artifacts/plan.md").type_label is None


def test_a_documents_type_and_label_come_from_its_row_and_the_engines_own_types_a_file_name_types_only_an_owners_type(world):
    """What the PRD, HLD and LLD labels proved before D591, proved on the types the engine still lists (`website`, `documents`) and on an owner's local type, which names its file
    (`<name>.md`, as the engine saves it); a row of the deleted PRD chain keeps its type with no label, and a file nothing names has no type at all."""
    db, settings = world
    (settings.data_dir / "types").mkdir()      # D840: a store of the owner's own types is read by nothing
    (settings.data_dir / "types" / "types.local.json").write_text(json.dumps({"types": [{"name": "brief", "kind": "type", "label": "Project brief", "file": "brief.md", "depends_on": []}]}))
    rows = [{"file": "pages.md", "type": "website", "kind": "type", "form": "page", "name": "Website"}, {"file": "notes.md", "type": "documents", "kind": "type", "form": "notes"},
            {"file": "prd.md", "type": "prd", "kind": "type", "form": "document"}, {"file": "artifacts/plan.md", "type": "file", "kind": "type", "form": "file"}]
    make_run(settings.data_dir, "web", RUN, {"pages.md": "# Pages\n", "notes.md": "# Notes\n", "prd.md": "# PRD\n", "brief.md": "# Brief\n", "hld.md": "# HLD\n", "artifacts/plan.md": "# Plan\n"},
             artifacts=rows)
    got = {n.rel: (n.type, n.type_label) for n in corpus(db, settings).notes.values() if n.run == RUN}
    assert got == {"pages.md": ("website", "Website"), "notes.md": ("documents", None), "prd.md": ("prd", None), "brief.md": (None, None),      # D840: a row's name labels it
                   "hld.md": (None, None), "artifacts/plan.md": (None, None)}


# ---- what is never listed or read -----------------------------------------------------------------------------------------------------------
def test_a_credential_or_a_dot_name_is_neither_listed_nor_read(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"prd.md": PRD, "secrets.md": "# keys\nAKIA1234567890ABCDEF", "credentials.md": "# c", "password-reset.md": "# Password reset flow\n",
                                              "artifacts/.env": "TOKEN=abc", "artifacts/server.pem": "-----BEGIN", "artifacts/ok.md": "# ok\n"},
             files={".env": "KEY=1", ".env.local": "KEY=2", "id_rsa": "x", "artifacts/.ssh/note.md": "# no", "artifacts/credentials/notes.md": "# no"})
    names = sorted(n.rel for n in corpus(db, settings).notes.values() if n.run == RUN)
    assert names == ["artifacts/ok.md", "password-reset.md", "prd.md"], "a design document about passwords is a document; a file named secrets or credentials is not"


@pytest.mark.skipif(os.name == "nt", reason="symbolic links need a privilege on Windows")
def test_a_link_that_leaves_the_run_folder_is_not_followed(world, tmp_path):
    db, settings = world
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "stolen.md").write_text("# private\n")
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD})
    os.symlink(outside / "stolen.md", run / "link.md")
    os.symlink(outside, run / "artifacts")                                                # the whole artifacts folder points out
    c = corpus(db, settings)
    assert [n.rel for n in c.notes.values() if n.run == RUN] == ["prd.md"]
    prd = c.note(f"departments/web/runs/{RUN}/prd.md")
    swapped = prd.handle
    os.remove(swapped)
    os.symlink(outside / "stolen.md", swapped)                                            # swapped in AFTER the listing: the read still refuses
    assert sources.read_note(prd) is None


@pytest.mark.skipif(os.name == "nt", reason="symbolic links need a privilege on Windows")
def test_a_link_is_never_read_for_a_title_or_a_record_either(world, tmp_path):
    """An agent that can write its run folder can make a link. Not reading the note is not enough: its title, the run's own lists and a template's files are shown too."""
    db, settings = world
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "private.md").write_text("# LEAKED-TITLE-5d2b\n")
    (outside / "rows.json").write_text(json.dumps({"rows": [{"file": "prd.md", "type": "LEAKED-TYPE", "kind": "type", "workflows": ["W-99"]}], "decisions": [
        {"artifact": "prd", "section": "Problem", "kind": "generic", "template": "x", "version": 1}]}))
    (outside / "meta.json").write_text(json.dumps({"used_by": [1, 2, 3, 4, 5, 6, 7], "made_by": {"run": "LEAKED-RUN"}}))
    (outside / "spec.json").write_text(json.dumps({"name": "LEAKED-TEMPLATE", "fields": [], "version": 1}))
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD, "artifacts/ok.md": "# ok\n"})
    os.symlink(outside / "private.md", run / "artifacts" / "leak.md")                       # a link INSIDE a real artifacts folder, to a file outside
    os.symlink(outside / "rows.json", run / "artifacts.json")
    os.symlink(outside / "rows.json", run / "templates.json")
    os.symlink(outside / "private.md", settings.data_dir / "departments" / "web" / "linked.md")   # an unfiled link
    lib = make_library_version(settings.data_dir, "prd", "problem", "x", 1, name="Real template", section="Problem")
    os.remove(lib / "meta.json")
    os.symlink(outside / "meta.json", lib / "meta.json")
    odd = settings.data_dir / "library" / "prd" / "problem" / "y" / "v1"
    odd.mkdir(parents=True)
    os.symlink(outside / "spec.json", odd / "spec.json")
    (settings.data_dir / "types").mkdir()
    os.symlink(outside / "rows.json", settings.data_dir / "types" / "types.local.json")
    c = corpus(db, settings)
    everything = json.dumps([[n.id, n.title, n.label, n.type, n.agent, list(n.agents)] for n in c.notes.values()]) + repr(c.relations)
    assert "LEAKED" not in everything, "no title, type, writer, relation or template name came out of a file outside the folder"
    assert sorted(n.rel for n in c.notes.values() if n.run == RUN) == ["artifacts/ok.md", "prd.md"], "the link is not even listed"
    assert c.note(f"departments/web/runs/{RUN}/artifacts/leak.md") is None and c.note("departments/web/linked.md") is None
    assert c.note(f"departments/web/runs/{RUN}/prd.md").type is None and not c.note(f"departments/web/runs/{RUN}/prd.md").agents, "not typed LEAKED-TYPE with writer W-99 by the linked list"
    assert c.note("library/prd/problem/y/v1.md") is None
    text = sources.read_note(c.note("library/prd/problem/x/v1.md"))[0]
    assert "Used by" not in text and "LEAKED" not in text, "a linked meta.json is not read"


@pytest.mark.skipif(os.name == "nt", reason="symbolic links need a privilege on Windows")
def test_the_title_and_record_readers_refuse_a_link_when_called_on_one_directly(tmp_path):
    """The listing never offers a link, so these two guards are a second line: one a file swapped for a link after the listing would meet. Proved on their own."""
    root, outside = tmp_path / "run", tmp_path / "outside"
    root.mkdir()
    outside.mkdir()
    (outside / "p.md").write_text("# LEAKED\n")
    (outside / "r.json").write_text('{"a": 1}')
    os.symlink(outside / "p.md", root / "l.md")
    os.symlink(outside / "r.json", root / "l.json")
    (root / "real.md").write_text("# Real\n")
    (root / "real.json").write_text('{"a": 2}')
    real_root = os.path.realpath(root)
    assert sources.note_title_text(str(root / "real.md"), "stem", real_root) == "Real" and sources.read_json(str(root / "real.json"), real_root) == {"a": 2}
    assert sources.note_title_text(str(root / "l.md"), "stem", real_root) == "stem" and sources.read_json(str(root / "l.json"), real_root) is None, "a link"
    assert sources.note_title_text(str(outside / "p.md"), "stem", real_root) == "stem" and sources.read_json(str(outside / "r.json"), real_root) is None, "a file outside the folder"
    assert sources.read_json(str(root / "none.json"), real_root) is None and sources.note_title_text(str(root / "none.md"), "stem", real_root) == "stem", "a file that is not there"


def test_a_note_is_listed_only_if_its_path_could_be_opened(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"prd.md": PRD, "artifacts/a:b.md": "# colon\n", "artifacts/ok.md": "# ok\n", "artifacts/semi;colon.md": "# fine\n"})
    make_library_version(settings.data_dir, "prd", "problem", "good", 1, name="Good", section="Problem")
    make_library_version(settings.data_dir, "prd", "odd:section", "bad", 1, name="Bad", section="Odd")
    c = corpus(db, settings)
    assert sorted(n.rel for n in c.notes.values() if n.run == RUN) == ["artifacts/ok.md", "artifacts/semi;colon.md", "prd.md"]
    assert c.note("library/prd/problem/good/v1.md") is not None and not [n for n in c.templates if "odd:section" in n.id]
    from sutra_app.orchestrator.vault.guards import valid_note_id
    assert all(valid_note_id(n.id) for n in c.notes.values()), "every listed note can be opened by the path it is listed under"


def test_a_broken_record_is_skipped_and_never_fatal(world):
    db, settings = world
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD, "brief.md": "# Brief\n"})
    (run / "artifacts.json").write_text("{not json", encoding="utf-8")
    (run / "templates.json").write_bytes(b"\x00\x01\x02")
    (settings.data_dir / "types").mkdir()                                                    # the owner's own type, in the form the engine saves it (`types.local.json`)
    (settings.data_dir / "types" / "types.local.json").write_text(json.dumps({"types": [{"name": "brief", "kind": "type", "label": "Project brief", "file": "brief.md", "depends_on": []}]}))
    lib = settings.data_dir / "library" / "prd" / "problem" / "x" / "v1"
    lib.mkdir(parents=True)
    (lib / "spec.json").write_text("[1, 2]", encoding="utf-8")                              # valid JSON, not a template
    with db.tx() as tx:
        tx.conn.execute("INSERT INTO meta(key, value) VALUES ('owner_notes', 'garbage'), ('rules:web', '{')")
    c = corpus(db, settings)
    assert c.note(f"departments/web/runs/{RUN}/prd.md").type is None, "the run's own list is unreadable, and the engine's types.json names no markdown file, so nothing types it (and nothing fails)"
    brief = c.note(f"departments/web/runs/{RUN}/brief.md")
    assert (brief.type, brief.type_label) == (None, None), "D840: there is no store of the owner's own types to type a file by its name"
    assert not [n for n in c.templates if n.source == "template"] and not c.owner


# ---- typed relations -------------------------------------------------------------------------------------------------------------------------
def rel_of(c, source, relation):
    return sorted((r.target, r.target_type) for r in c.relations if r.source == source and r.relation == relation)


def test_the_typed_relations_the_data_already_holds_become_links(world):
    db, settings = world
    make_library_version(settings.data_dir, "website", "pages", "checkout-pages", 2, name="Checkout pages", section="Pages", extends="website/Pages@generic/1")
    set_team_pack(db, "web", "product-build")
    # prd.md and hld.md are an old run's chain (D591 deleted it from the engine): their rows still record the chain. pages.md is a document of a type the engine still lists.
    rows = [{"file": "prd.md", "type": "prd", "kind": "type", "workflows": ["W-1"], "workflow": "W-1", "depends_on": [], "version": 3},
            {"file": "hld.md", "type": "hld", "kind": "type", "workflows": ["W-2", "W-3"], "workflow": "W-3", "depends_on": ["prd"]},
            {"file": "pages.md", "type": "website", "kind": "type", "workflows": ["W-4"], "workflow": "W-4", "depends_on": []}]
    decisions = [{"artifact": "website", "section": "Pages", "action": "extended", "template": "Checkout pages", "version": 2, "kind": "specialised"},
                 {"artifact": "website", "section": "Contact", "action": "generic", "template": "WEBSITE/1 · Contact", "version": 1, "kind": "generic"},
                 {"artifact": "website", "section": "Footer", "action": "generic", "template": "WEBSITE/1 · Footer", "version": 1, "kind": "generic"}]
    make_run(settings.data_dir, "web", RUN, {"prd.md": PRD, "hld.md": HLD, "pages.md": "# Pages\n\nThe site map.\n"}, artifacts=rows, templates=decisions)
    c = corpus(db, settings)
    base = f"departments/web/runs/{RUN}"
    prd, hld, pages = f"{base}/prd.md", f"{base}/hld.md", f"{base}/pages.md"
    assert c.note(prd).agent == "W-1" and c.note(prd).version == 3 and c.note(hld).agent == "W-3" and c.note(hld).agents == ("W-2", "W-3")
    assert rel_of(c, prd, "produced_by") == [(run_ref("web", RUN), "run")]
    assert rel_of(c, hld, "made_by") == [(agent_ref("web", RUN, "W-2"), "agent"), (agent_ref("web", RUN, "W-3"), "agent")]
    assert rel_of(c, hld, "refs") == [(prd, "note")] and not rel_of(c, prd, "refs") and not rel_of(c, pages, "refs"), "the PRD to HLD chain the run recorded, one way"
    tpl = "library/website/pages/checkout-pages/v2.md"
    assert rel_of(c, pages, "extends") == [("library/website/generic.md", "note"), (tpl, "note")], "a specialised template and the generic one the other sections used"
    detail = {r.target: r.detail for r in c.relations if r.source == pages and r.relation == "extends"}
    assert detail[tpl]["sections"] == ["Pages"] and detail["library/website/generic.md"]["sections"] == ["Contact", "Footer"]
    assert rel_of(c, hld, "extends") == [] and rel_of(c, prd, "extends") == [], "no decision names an HLD or a PRD section"
    assert rel_of(c, prd, "followed") == [("library/skills/product-build.md", "note")] and rel_of(c, pages, "followed") == [("library/skills/product-build.md", "note")]
    assert rel_of(c, tpl, "extends") == [("library/website/generic.md", "note")], "a specialised template extends its generic"
    assert c.note(f"{base}/prd.md").size > 0 and c.run("web", RUN).agents == ["W-1", "W-2", "W-3", "W-4"]


def test_the_dependency_chain_is_the_list_the_run_recorded_and_no_list_means_no_edge_since_types_json_declares_no_chain(world):
    """This was the fallback to types.json's `depends_on` (the PRD to HLD to LLD chain). D591 deleted that chain and no type of the engine's types.json declares a `depends_on`
    now, so there is no fallback to prove with a type that still has one: what is proved is that a run's own recorded list is the only source, and that a run which records none has
    no edge (the fallback is empty)."""
    db, settings = world
    assert not [name for name, t in sources._types(str(settings.data_dir)).items() if t["depends_on"]], "types.json declares no chain today; if one is added, prove the fallback with it"
    docs = {"prd.md": PRD, "hld.md": HLD, "lld.md": "# LLD\n"}
    chain = [{"file": "prd.md", "type": "prd", "kind": "type", "depends_on": []}, {"file": "hld.md", "type": "hld", "kind": "type", "depends_on": ["prd"]},
             {"file": "lld.md", "type": "lld", "kind": "type", "depends_on": ["prd", "hld"]}]
    make_run(settings.data_dir, "web", RUN, docs, artifacts=chain)
    unrecorded = [{k: v for k, v in row.items() if k != "depends_on"} for row in chain] + [{"file": "pages.md", "type": "website", "kind": "type"}]      # no list recorded; `website` is a live type
    make_run(settings.data_dir, "web", RUN2, {**docs, "pages.md": "# Pages\n"}, artifacts=unrecorded)
    c = corpus(db, settings)
    base, other = f"departments/web/runs/{RUN}", f"departments/web/runs/{RUN2}"
    assert rel_of(c, f"{base}/lld.md", "refs") == [(f"{base}/hld.md", "note"), (f"{base}/prd.md", "note")]
    assert rel_of(c, f"{base}/hld.md", "refs") == [(f"{base}/prd.md", "note")] and not rel_of(c, f"{base}/prd.md", "refs")
    assert [r for r in c.relations if r.relation == "refs" and r.source.startswith(other)] == [], "the same documents with no recorded list have no edge: the fallback is empty"


# ---- the notes the Vault makes itself --------------------------------------------------------------------------------------------------------
def test_templates_skills_and_the_owners_notes_are_notes_with_text_made_from_the_record(world):
    db, settings = world
    make_library_version(settings.data_dir, "website", "pages", "checkout-pages", 1, name="Checkout pages", section="Pages", used_by=2,
                         fields=[{"name": "statement", "type": "string", "required": True, "description": "pipe | and\nnewline"}])
    set_owner_notes(db, [{"id": 1, "group": "about-you", "text": "I run a small shop."}, {"id": 2, "group": "work", "text": "Orders ship Fridays.", "expires": "2020-01-01"}])
    c = corpus(db, settings, today="2026-12-03")
    tpl = c.note("library/website/pages/checkout-pages/v1.md")
    text = sources.read_note(tpl)[0]
    assert tpl.kind == "template" and tpl.title == "Checkout pages" and tpl.version == 1 and text.startswith("# Checkout pages")
    assert "| `statement` | string | yes | pipe \\| and newline |" in text and "Used by 2 workflows" in text and "Made by run `j2-made`" in text
    generic = c.note("library/website/generic.md")
    assert generic.template_kind == "generic" and generic.type_label is None and "## Section" in sources.read_note(generic)[0], "the one section of the website generic (D840: no label)"
    assert c.note("library/prd/generic.md") is None, "the engine ships no PRD generic any more (D591)"
    pack = c.note("library/skills/product-build.md")
    assert pack.kind == "skill" and "## Identity" in sources.read_note(pack)[0] and "never enforces" in sources.read_note(pack)[0]
    assert [n.id for n in c.owner] == ["notes/about-you.md", "notes/work.md"], "a group with no line has no note"
    assert "I run a small shop." in sources.read_note(c.owner[0])[0]
    assert "_(expired 2020-01-01)_" in sources.read_note(c.owner[1], today="2026-12-03")[0]


# ---- transcripts -----------------------------------------------------------------------------------------------------------------------------
def test_only_the_transcripts_of_a_runs_own_folder_are_found(world, tmp_path):
    db, settings = world
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD})
    other = make_run(settings.data_dir, "web", RUN2, {"prd.md": PRD})
    projects = tmp_path / "claude" / "projects"
    real = os.path.realpath(run)
    make_transcript(projects, real, "sess-1", mtime=NOW)
    make_transcript(projects, real, "sess-1", agent="agent-abc123def", mtime=NOW + 5)
    make_transcript(projects, os.path.join(real, "site"), "sess-2", mtime=NOW + 9)                    # an agent that worked in a folder below the run folder
    make_transcript(projects, tmp_path / "somewhere" / "else", "sess-9")                              # the owner's own session, unrelated
    make_transcript(projects, os.path.realpath(other).replace("-2", "-22"), "sess-8")                 # a folder whose name only starts like another run's
    c = corpus(db, settings, projects)
    got = [(g.run, [n.id for n in g.notes]) for g in c.transcripts]
    assert got == [(RUN, [f"transcripts/{RUN}/sess-2.md", f"transcripts/{RUN}/sess-1/agent-abc123def.md", f"transcripts/{RUN}/sess-1.md"])], "newest first, this run's only"
    assert [r.target for r in c.relations if r.relation == "transcript_of"] == [run_ref("web", RUN)] * 3
    note = c.note(f"transcripts/{RUN}/sess-1.md")
    text = sources.read_note(note)[0]
    assert "# Write the plan." in text and "**Bash** `ls -la`" in text and "total 0" in text and note.kind == "transcript"
    assert (note.type, note.agent) == ("session", None) and (c.note(f"transcripts/{RUN}/sess-1/agent-abc123def.md").type, c.note(f"transcripts/{RUN}/sess-1/agent-abc123def.md").agent) == ("subagent", None), "a subagent's file id is not a builder"
    assert sources.rendered_title(note) == "Write the plan." and "sess-9" not in "".join(ids(c))
    assert [g for g in corpus(db, settings, None).transcripts] == [], "no projects folder, no transcripts"


def test_a_credential_shape_in_a_transcript_is_removed_from_its_text(world, tmp_path):
    db, settings = world
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD})
    projects = tmp_path / "projects"
    make_transcript(projects, os.path.realpath(run), "sess-1", prompt="Use key sk-ant-abcdefghijklmnopqrstuvwx and password=hunter2hunter2", reply="ghp_" + "a" * 36)
    text = sources.read_note(corpus(db, settings, projects).note(f"transcripts/{RUN}/sess-1.md"))[0]
    assert "sk-ant-abcdef" not in text and "hunter2hunter2" not in text and "ghp_aaaa" not in text and text.count("[redacted]") >= 3


@pytest.mark.skipif(os.name == "nt", reason="symbolic links need a privilege on Windows")
def test_a_transcript_that_is_a_link_out_of_its_project_folder_is_not_listed_or_read(world, tmp_path):
    db, settings = world
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD})
    projects = tmp_path / "projects"
    real = os.path.realpath(run)
    make_transcript(projects, real, "sess-ok")
    secret = tmp_path / "elsewhere.jsonl"
    secret.write_text(json.dumps({"type": "user", "message": {"role": "user", "content": "PRIVATE-MARKER-1c9e"}}) + "\n")
    project = projects / "".join(ch if ch.isalnum() and ch.isascii() else "-" for ch in real)
    os.symlink(secret, project / "sess-link.jsonl")                                                   # a session file that is a link out
    (project / "sess-ok" / "subagents").mkdir(parents=True, exist_ok=True)
    os.symlink(secret, project / "sess-ok" / "subagents" / "agent-linked.jsonl")                      # a subagent file that is a link out
    c = corpus(db, settings, projects)
    assert [n.id for g in c.transcripts for n in g.notes] == [f"transcripts/{RUN}/sess-ok.md"], "only the real session; neither link is a transcript"
    assert all("PRIVATE-MARKER-1c9e" not in (sources.read_note(n) or ("",))[0] for n in c.notes.values())


def test_prose_is_shown_whole_and_only_a_table_cell_is_bounded(world):
    db, settings = world
    long_note = "N" * 300
    set_owner_notes(db, [{"id": 1, "group": "work", "text": long_note}])
    make_library_version(settings.data_dir, "prd", "problem", "x", 1, name="X", section="Problem", fields=[{"name": "f", "type": "string", "required": True, "description": "D" * 400}])
    spec = settings.data_dir / "library" / "prd" / "problem" / "x" / "v1" / "spec.json"
    data = json.loads(spec.read_text())
    data["description"] = "P" * 500
    spec.write_text(json.dumps(data))
    c = corpus(db, settings)
    assert long_note in sources.read_note(c.note("notes/work.md"))[0], "the owner's 300 characters, whole"
    card = sources.read_note(c.note("library/prd/problem/x/v1.md"))[0]
    assert "P" * 500 in card and "D" * 400 not in card and "D" * 239 in card, "a description is prose; a table cell is cut"


def test_a_run_does_not_claim_the_transcripts_of_a_run_whose_name_starts_with_its_own(world, tmp_path):
    db, settings = world
    a, b = "j2-same-1", "j2-same-1-2"
    run_a = make_run(settings.data_dir, "web", a, {"prd.md": PRD})
    run_b = make_run(settings.data_dir, "web", b, {"prd.md": PRD})
    projects = tmp_path / "projects"
    make_transcript(projects, os.path.realpath(run_a), "sess-a")
    make_transcript(projects, os.path.realpath(run_b), "sess-b")
    make_transcript(projects, os.path.join(os.path.realpath(run_b), "site"), "sess-b2")
    c = corpus(db, settings, projects)
    got = {g.run: sorted(n.id.rsplit("/", 1)[-1] for n in g.notes) for g in c.transcripts}
    assert got == {a: ["sess-a.md"], b: ["sess-b.md", "sess-b2.md"]}


@pytest.mark.skipif(os.name == "nt", reason="needs a case-sensitive disk")
def test_two_files_that_differ_only_by_case_are_one_note_not_a_row_that_opens_the_other(world, tmp_path):
    db, settings = world
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD})
    (run / "artifacts").mkdir()
    (run / "artifacts" / "Plan.md").write_text("# Upper\n")
    if (run / "artifacts" / "plan.md").exists():
        pytest.skip("the disk is case-insensitive")
    (run / "artifacts" / "plan.md").write_text("# Lower\n")
    c = corpus(db, settings)
    listed = [n for n in c.run("web", RUN).docs if n.rel.lower() == "artifacts/plan.md"]
    assert len(listed) == 1 and c.note(listed[0].id) is listed[0], "one row, and it is the note a path finds"


def test_the_one_key_rule_holds_whatever_the_disk_when_a_listing_names_two_spellings(world, monkeypatch):
    """The test above needs a case-sensitive disk; this one fakes the listing so the rule is exercised on any."""
    db, settings = world
    run = make_run(settings.data_dir, "web", RUN, {"prd.md": PRD})
    real = str(run / "prd.md")
    st = os.stat(real)
    monkeypatch.setattr(sources._Builder, "_run_files", lambda self, d, named: [("artifacts/Plan.md", real, int(st.st_mtime), st.st_size), ("artifacts/plan.md", real, int(st.st_mtime), st.st_size)])
    c = corpus(db, settings)
    assert [n.rel for n in c.run("web", RUN).docs] == ["artifacts/Plan.md"] and c.note(f"departments/web/runs/{RUN}/ARTIFACTS/PLAN.MD").rel == "artifacts/Plan.md"


def test_a_specialised_template_the_library_does_not_hold_is_no_relation_and_never_the_generic(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {"pages.md": "# Pages\n"}, artifacts=[{"file": "pages.md", "type": "website", "kind": "type"}],
             templates=[{"artifact": "website", "section": "Pages", "kind": "specialised", "template": "Pruned template", "version": 3},
                        {"artifact": "website", "section": "Contact", "kind": "generic", "template": "WEBSITE/1 · Contact", "version": 1}])
    c = corpus(db, settings)
    assert rel_of(c, f"departments/web/runs/{RUN}/pages.md", "extends") == [("library/website/generic.md", "note")]
    detail = next(r.detail for r in c.relations if r.relation == "extends" and r.source.endswith("pages.md"))
    assert detail["sections"] == ["Contact"], "the pruned specialised template's section is not credited to the generic"


# ---- the cap ---------------------------------------------------------------------------------------------------------------------------------
def test_more_notes_than_the_cap_are_folded_to_the_newest(world):
    db, settings = world
    make_run(settings.data_dir, "web", RUN, {f"d{i}.md": f"# D{i}\n" for i in range(6)}, mtime=NOW)
    for i, name in enumerate(["d0.md", "d1.md", "d2.md", "d3.md", "d4.md", "d5.md"]):
        os.utime(settings.data_dir / "departments" / "web" / "runs" / RUN / name, (NOW + i, NOW + i))
    c = corpus(db, settings, cap=3)
    assert c.truncated and sorted(n.rel for n in c.notes.values() if n.run == RUN) == ["d3.md", "d4.md", "d5.md"]
    assert not corpus(db, settings, cap=6).truncated
