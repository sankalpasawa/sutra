"""The Vault graph (graph.py): the local graph is the open note and its neighbours, `depth` hops out, with the links among them; the global graph is every note and
clusters to one super-node per department above a cap, `expand` opening one group; nodes of a department share its group and colour; a transcript or a struck row is
never a node and an unresolved link is never an edge."""
import os

import pytest
from orchestrator.vault_rig import NOW, add_task, make_library_version, make_run, make_transcript, seed_org

from sutra_app.orchestrator.vault import graph as G
from sutra_app.orchestrator.vault.service import VaultService

RUN = "j2-20261201-100000-1"
RUN2 = "j2-20261202-100000-2"
WEB = f"departments/web/runs/{RUN}"
SALES = f"departments/sales/runs/{RUN2}"


@pytest.fixture
def world(db, settings):
    seed_org(db, [("web", "Web"), ("sales", "Sales")])
    add_task(db, "t-1", "web", RUN, "Build it", created_at=NOW)
    add_task(db, "t-2", "sales", RUN2, "Quote it", created_at=NOW + 10)
    # A run an engine wrote while it still had the PRD/HLD/LLD chain (D591 deleted it). The chain is no longer in the engine's types.json, so the `refs` edge of a document comes only
    # from the `depends_on` its own run recorded in artifacts.json, as the old engine recorded it (test_vault_api's `vault` fixture does the same).
    rows = [{"file": "prd.md", "type": "prd", "kind": "type", "workflows": ["W-1"], "workflow": "W-1", "depends_on": []},
            {"file": "hld.md", "type": "hld", "kind": "type", "workflows": ["W-2"], "workflow": "W-2", "depends_on": ["prd"]},
            {"file": "gone.md", "type": "lld", "kind": "type"}]
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# Product requirements\n\nSee [[hld]] and [[Quote]] and [[Missing thing]].\n", "hld.md": "# High level design\n\nBack to [[prd]].\n",
                                              "artifacts/plan.md": "# Plan\n\nIsolated.\n"}, artifacts=rows)
    make_run(settings.data_dir, "sales", RUN2, {"quote.md": "# Quote\n\nFrom [[Product requirements]].\n"})
    return db, settings


def svc(world, **kw):
    return VaultService(world[0], world[1].data_dir, cache_ttl=0.0, **kw)


def ids(graph):
    return {n["id"] for n in graph["nodes"]}


def pairs(graph):
    return {(e["source"], e["target"], e["relation"]) for e in graph["edges"]}


def test_the_local_graph_is_the_note_and_its_one_hop_neighbours_in_both_directions(world):
    g = svc(world).graph(f"{WEB}/hld.md", "local")
    assert g["scope"] == "local" and g["center"] == f"{WEB}/hld.md" and g["depth"] == 1 and g["clustered"] is False and g["truncated"] is False
    assert ids(g) == {f"{WEB}/hld.md", f"{WEB}/prd.md", f"run:web/{RUN}", f"agent:web/{RUN}/W-2"}, "out to the PRD it links and the run and builder; the sales quote is two hops away"
    assert (f"{WEB}/hld.md", f"{WEB}/prd.md", "wikilink") in pairs(g) and (f"{WEB}/prd.md", f"{WEB}/hld.md", "wikilink") in pairs(g), "an incoming link counts as a neighbour"
    assert (f"{WEB}/hld.md", f"{WEB}/prd.md", "refs") in pairs(g) and (f"{WEB}/hld.md", f"run:web/{RUN}", "produced_by") in pairs(g) and (f"{WEB}/hld.md", f"agent:web/{RUN}/W-2", "made_by") in pairs(g)
    assert (f"run:web/{RUN}", f"agent:web/{RUN}/W-2", "has_agent") in pairs(g), "a link between two nodes that are both shown is drawn"
    assert {n["id"]: n["type"] for n in g["nodes"]} == {f"{WEB}/hld.md": "note", f"{WEB}/prd.md": "note", f"run:web/{RUN}": "run", f"agent:web/{RUN}/W-2": "agent"}


def test_the_local_graph_reaches_further_with_depth_and_never_shows_a_struck_row_an_unresolved_link_or_a_transcript(world, tmp_path):
    db, settings = world
    run = settings.data_dir / "departments" / "web" / "runs" / RUN
    make_transcript(tmp_path / "projects", os.path.realpath(run), "sess-1")
    s = svc(world, projects_dir=tmp_path / "projects")
    one = s.graph(f"{WEB}/prd.md", "local", 1)
    two = s.graph(f"{WEB}/prd.md", "local", 2)
    assert f"{WEB}/artifacts/plan.md" not in ids(one) and f"{WEB}/artifacts/plan.md" in ids(two), "the plan is a sibling through the run: two hops"
    assert f"{SALES}/quote.md" in ids(one) and len(ids(two)) > len(ids(one))
    for g in (one, two, s.graph(f"{WEB}/prd.md", "local", 3)):
        assert not [i for i in ids(g) if "gone.md" in i or "transcripts/" in i or "Missing thing" in i], "no struck row, no transcript, no unresolved link"
        assert all(e["source"] in ids(g) and e["target"] in ids(g) for e in g["edges"]), "every edge joins two nodes that are shown"
    assert s.graph(f"{WEB}/prd.md", "local", 9)["depth"] == 3, "depth is at most 3"


def test_the_local_graph_is_bounded(world, monkeypatch):
    monkeypatch.setattr(G, "LOCAL_MAX_NODES", 3)
    g = svc(world).graph(f"{WEB}/prd.md", "local", 3)
    assert len(g["nodes"]) == 3 and g["truncated"] is True and f"{WEB}/prd.md" in ids(g)


def test_nodes_of_a_department_share_its_group_and_a_stable_colour(world):
    db, settings = world
    make_library_version(settings.data_dir, "prd", "problem", "made", 1, name="Made by an agent", section="Problem")
    g = svc(world).graph(None, "global")
    by = {n["id"]: n for n in g["nodes"]}
    web_nodes = [n for i, n in by.items() if i.startswith("departments/web") or i.startswith("run:web") or i.startswith("agent:web")]
    assert web_nodes and {n["group"] for n in web_nodes} == {"web"} and len({n["color"] for n in web_nodes}) == 1
    assert by[f"{SALES}/quote.md"]["group"] == "sales" and by[f"{SALES}/quote.md"]["color"] != by[f"{WEB}/prd.md"]["color"]
    assert by["library/prd/problem/made/v1.md"]["group"] == "library" and by["library/prd/problem/made/v1.md"]["color"] == G.PALETTE
    assert by[f"{WEB}/prd.md"]["color"] == 0 and by[f"{SALES}/quote.md"]["color"] == 1, "a department's colour is its place in the chart"
    again = svc(world).graph(None, "global")
    assert {n["id"]: n["color"] for n in again["nodes"]} == {i: n["color"] for i, n in by.items()}, "stable across calls"


def test_the_global_graph_has_every_note_its_runs_and_builders_and_no_dangling_edge(world):
    g = svc(world).graph(None, "global")
    assert g["scope"] == "global" and g["center"] is None and g["clustered"] is False and g["expand"] is None
    notes = {i for i in ids(g) if i.endswith(".md")}
    assert {f"{WEB}/prd.md", f"{WEB}/hld.md", f"{WEB}/artifacts/plan.md", f"{SALES}/quote.md"} <= notes and f"{WEB}/gone.md" not in notes
    assert "library/prd/generic.md" not in notes, "a built-in template is no node (the tree, the search and the Library hide it)"
    assert f"{WEB}/artifacts/plan.md" in ids(g), "a note with no link at all is still a node"
    assert {f"run:web/{RUN}", f"agent:web/{RUN}/W-1", f"agent:web/{RUN}/W-2"} <= ids(g) and f"run:sales/{RUN2}" in ids(g)
    assert all(e["source"] in ids(g) and e["target"] in ids(g) for e in g["edges"]) and len(g["edges"]) == len(pairs(g)), "no dangling and no duplicated edge"
    assert (f"{WEB}/prd.md", f"{SALES}/quote.md", "wikilink") in pairs(g) and (f"run:web/{RUN}", f"agent:web/{RUN}/W-1", "has_agent") in pairs(g)
    assert not [e for e in g["edges"] if e["relation"] == "transcript_of"]


def test_above_the_cap_the_global_graph_is_one_super_node_per_group_and_expand_opens_one(world, monkeypatch):
    db, settings = world
    make_library_version(settings.data_dir, "prd", "problem", "x", 1, name="X template", section="Problem")
    monkeypatch.setattr(G, "GRAPH_CLUSTER_ABOVE", 4)
    s = svc(world)
    g = s.graph(None, "global")
    assert g["clustered"] is True and g["expand"] is None
    nodes = {n["id"]: n for n in g["nodes"]}
    assert {"group:web", "group:sales", "group:library"} <= set(nodes) and nodes["group:web"]["type"] == "department" and nodes["group:web"]["label"] == "Web" and nodes["group:library"]["type"] == "library"
    assert nodes["group:web"]["count"] == 3 and nodes["group:sales"]["count"] == 1 and all("count" in n for n in nodes.values())
    cross = {(e["source"], e["target"]): e for e in g["edges"]}
    assert cross[("group:web", "group:sales")]["weight"] == 1 and cross[("group:sales", "group:web")]["weight"] == 1 and all(e["kind"] == "cluster" for e in g["edges"])
    assert ("group:web", "group:web") not in cross, "a link inside a group is not an edge between groups"
    opened = s.graph(None, "global", expand="web")
    assert opened["clustered"] is True and opened["expand"] == "web"
    on = {n["id"] for n in opened["nodes"]}
    assert {f"{WEB}/prd.md", f"{WEB}/hld.md", f"{WEB}/artifacts/plan.md", f"run:web/{RUN}"} <= on, "the group's notes, including the one with no link, and its runs"
    assert "group:sales" in on and f"{SALES}/quote.md" not in on, "the other group stays a super-node"
    assert any(e["source"] == f"{WEB}/prd.md" and e["target"] == "group:sales" for e in opened["edges"])
    assert s.graph(None, "global", expand="nope")["nodes"] == [], "an unknown group opens to nothing"


def test_a_transcript_is_no_node_of_the_global_graph_and_from_its_own_page_it_hangs_off_its_run(world, tmp_path):
    db, settings = world
    run = settings.data_dir / "departments" / "web" / "runs" / RUN
    make_transcript(tmp_path / "projects", os.path.realpath(run), "sess-1")
    s = svc(world, projects_dir=tmp_path / "projects")
    assert s.corpus().note(f"transcripts/{RUN}/sess-1.md") is not None, "the transcript is a note"
    assert not [i for i in ids(s.graph(None, "global")) if i.startswith("transcripts/")], "but never a node of the global graph"
    own = s.graph(f"transcripts/{RUN}/sess-1.md", "local", 1)
    assert ids(own) == {f"transcripts/{RUN}/sess-1.md", f"run:web/{RUN}"} and pairs(own) == {(f"transcripts/{RUN}/sess-1.md", f"run:web/{RUN}", "transcript_of")}
    assert f"{WEB}/prd.md" in ids(s.graph(f"transcripts/{RUN}/sess-1.md", "local", 2)), "two hops reach the run's documents"
    assert not [i for i in ids(s.graph(f"{WEB}/prd.md", "local", 3)) if i.startswith("transcripts/")], "and a document's graph never reaches one"


def test_a_bad_scope_and_a_missing_or_record_path_are_refused(world):
    from sutra_app.orchestrator.errors import AppError
    s = svc(world)
    for call in (lambda: s.graph(None, "wide"), lambda: s.graph(None, "local"), lambda: s.graph(f"run:web/{RUN}", "local"), lambda: s.graph("nope.md", "local"),
                 lambda: s.graph(f"{WEB}/gone.md", "local")):
        with pytest.raises(AppError) as refused:
            call()
        assert refused.value.code in ("validation", "not_found")
    assert refused.value.details["kind"] == "mismatch", "a struck row is a mismatch, not a plain miss"
