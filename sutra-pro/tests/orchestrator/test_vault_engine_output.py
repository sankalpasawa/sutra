"""The Vault over a run folder the ENGINE really wrote, not one a test made by hand. `fixtures/vault/engine-run/` is the `.md` files and the `artifacts.json` of a finished
PRD, HLD, LLD and website run of the vendored engine in mock mode (a made-up coffee shop; the heavy files of the run are left out, and `site/prd-v2.md` is one of the
version copies the engine keeps and the Vault must ignore). Every other Vault test builds its folders from what this file shows the engine writes, so this is the test that
would notice the two disagreeing: the engine's documents all open with the product's name, carry up to eleven builders each and depend on one another through
`artifacts.json`, and none of them contains a `[[wikilink]]`."""
import shutil
from pathlib import Path

import pytest
from orchestrator.vault_rig import NOW, add_task, seed_org

from sutra_app.orchestrator.vault.service import VaultService

FIXTURE = Path(__file__).parent / "fixtures" / "vault" / "engine-run"
RUN = "j2-20261104-100001-7f3a"
BASE = f"departments/web/runs/{RUN}"


@pytest.fixture
def svc(db, settings):
    seed_org(db, [("web", "Web")])
    add_task(db, "t-1", "web", RUN, "Brew Lab pages", created_at=NOW)
    shutil.copytree(FIXTURE, settings.data_dir / "departments" / "web" / "runs" / RUN)
    return VaultService(db, settings.data_dir, cache_ttl=0.0)


def test_the_four_markdown_files_of_the_engines_run_are_the_notes_and_nothing_else_is(svc):
    corpus = svc.corpus()
    assert sorted(n.rel for n in corpus.notes.values() if n.run == RUN) == ["hld.md", "lld.md", "prd.md", "report.md"], "the version copy in site/ and the JSON records are not notes"
    notes = {n.rel: n for n in corpus.notes.values() if n.run == RUN}
    assert [(notes[k].type, notes[k].type_label) for k in ("prd.md", "hld.md", "lld.md")] == [("prd", "Website product requirements"), ("hld", "Website high-level design"),
                                                                                              ("lld", "Website low-level design")]
    assert notes["report.md"].type is None, "the run report is a record, not a document type"
    assert [(notes[k].agent, len(notes[k].agents)) for k in ("prd.md", "hld.md", "lld.md")] == [("W-11", 11), ("W-17", 6), ("W-22", 5)], "the latest writer and every writer, as the engine recorded them"


def test_documents_that_all_open_with_the_products_name_are_told_apart_by_file_name(svc):
    tree = svc.tree()
    run = tree["departments"][0]["runs"][0]
    assert run["title"] == "Brew Lab pages" and run["count"] == 4
    shown = {d["name"]: (d["title"], d["label"]) for d in run["docs"]}
    assert shown["prd"] == ("Brew Lab", "Brew Lab · prd") and shown["hld"] == ("Brew Lab", "Brew Lab · hld") and shown["lld"] == ("Brew Lab", "Brew Lab · lld")
    assert shown["report"][0].startswith("J2 run report") and shown["report"][1] == shown["report"][0]


def test_the_requirement_chain_the_engine_recorded_is_the_graph_the_vault_draws(svc):
    links = svc.links(f"{BASE}/lld.md")
    refs = sorted(o["target"] for o in links["outgoing"] if o["relation"] == "refs")
    assert refs == [f"{BASE}/hld.md", f"{BASE}/prd.md"], "the LLD depends on the PRD and the HLD"
    assert [o["target"] for o in svc.links(f"{BASE}/hld.md")["outgoing"] if o["relation"] == "refs"] == [f"{BASE}/prd.md"]
    assert not [o for o in svc.links(f"{BASE}/prd.md")["outgoing"] if o["relation"] == "refs"]
    assert sorted(b["source"] for b in svc.links(f"{BASE}/prd.md")["backlinks"] if b["relation"] == "refs") == [f"{BASE}/hld.md", f"{BASE}/lld.md"]
    writers = [o for o in svc.links(f"{BASE}/prd.md")["outgoing"] if o["relation"] == "made_by"]
    assert [o["title"] for o in writers] == [f"W-{i}" for i in range(1, 12)] and all(o["type"] == "agent" for o in writers)
    assert not [o for o in svc.links(f"{BASE}/prd.md")["outgoing"] if o["kind"] == "wikilink"], "the engine's documents hold no wikilink: the relations are derived (DV6)"
    graph = svc.graph(f"{BASE}/hld.md", "local", 1)
    assert {n["type"] for n in graph["nodes"]} == {"note", "run", "agent"} and f"run:web/{RUN}" in {n["id"] for n in graph["nodes"]} and len(graph["nodes"]) == 1 + 1 + 1 + 6 + 1


def test_a_real_documents_text_is_served_whole_and_found_by_search_and_by_a_bare_name(svc):
    doc = svc.doc(f"{BASE}/prd.md")
    assert doc["content"] == (FIXTURE / "prd.md").read_text(encoding="utf-8") and doc["frontmatter"]["type_label"] == "Website product requirements"
    assert doc["filing"]["agent"] == {"name": "W-11", "agents": [f"W-{i}" for i in range(1, 12)]}
    found = svc.search("coffee lovers")
    assert any(d["path"] == f"{BASE}/prd.md" for d in found["documents"]) and all(d["snippet"]["ranges"] for d in found["documents"] if d["path"].endswith("prd.md"))
    assert svc.resolve("hld")["target"] == {"type": "doc", "path": f"{BASE}/hld.md"} and svc.resolve("prd", f"{BASE}/lld.md")["target"]["path"] == f"{BASE}/prd.md"
    assert svc.resolve("Brew Lab · hld") == {"target": {"type": "doc", "path": f"{BASE}/hld.md"}}, "a name copied from what the reader sees names exactly one document"
    assert svc.resolve("[[Brew Lab · lld|the low-level design]]")["target"]["path"] == f"{BASE}/lld.md"
    ambiguous = svc.resolve("Brew Lab")
    assert ambiguous["target"]["path"].startswith(BASE) and len(ambiguous["also"]) == 2, "three documents share that title: one wins, the other two are listed"
    assert svc.corpus().note(f"{BASE}/site/prd-v2.md") is None, "the engine's version copy is no note, and so no path can reach it"
    with pytest.raises(Exception):
        svc.doc(f"{BASE}/site/prd-v2.md")
