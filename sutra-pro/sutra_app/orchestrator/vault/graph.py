"""The Vault graph (design 4.3): the local graph of one note and the global graph of all of them. Derived from the link index, stored nowhere.

    nodes   `{id, label, type, kind, group, color}`. `type` is `note`, `run`, `agent` (a typed ref, V5) or, in a clustered graph, `department`, `library` or
            `notes` (a super-node with a `count`). `group` is the department ref, so a department's notes share it, and `color` is a stable palette index of it.
    edges   `{source, target, kind, relation}`: `kind` is `wikilink` or `typed`; a clustered graph's edge is `kind: cluster` with a `weight`.

LOCAL: the note plus its neighbours, `depth` hops out (default 1, at most 3): outgoing and incoming links, through a note's run and builders when depth reaches
them. Bounded by `LOCAL_MAX_NODES`. GLOBAL: every note, with its runs and builders, bounded by V6; above `GRAPH_CLUSTER_ABOVE` notes it is clustered to one
super-node per department (DV3) and `expand=<group>` answers that group's notes, with the other groups it links to still as super-nodes.

A transcript is never a graph node (DV5), a struck row is never one, and an unresolved link is no edge. A note the Vault's lists hide (`library.in_vault`: a mock demo, a
built-in or unproven template, a packaged practice pack) is never a node either, and no edge reaches it: the graph shows what the tree, the search and the Library show.
"""
from typing import Any

from sutra_app.orchestrator.vault.library import in_vault
from sutra_app.orchestrator.vault.links import Edge, LinkIndex
from sutra_app.orchestrator.vault.model import REF_AGENT, Corpus, Note, agent_ref, run_ref, split_ref

__all__ = ["local_graph", "global_graph", "ref_node", "LOCAL_MAX_NODES", "LOCAL_MAX_DEPTH", "GRAPH_CLUSTER_ABOVE", "PALETTE"]

LOCAL_MAX_NODES = 300
LOCAL_MAX_DEPTH = 3
GRAPH_CLUSTER_ABOVE = 6000             # as many as the tree lists (its 4,000 rows and the 2,000 of the library): the page draws every one of them as a point
PALETTE = 12                          # department colours cycle through this many; `library`, `notes` and the rest come after


def _group_of(n: Note) -> str:
    return n.dept or ("library" if n.kind in ("template", "skill") else "notes" if n.kind == "note" else "")


def _color(corpus: Corpus, group: str) -> int:
    refs = [d.ref for d in corpus.depts]
    if group in refs:
        return refs.index(group) % PALETTE
    return {"library": PALETTE, "notes": PALETTE + 1}.get(group, PALETTE + 2)


def _eligible(n: Note | None) -> bool:
    """Whether a note may be a node of the global graph or an end of an edge: there, not a transcript, and one the Vault's lists show (`in_vault`, the one predicate they share)."""
    return n is not None and not n.missing and n.kind != "transcript" and in_vault(n)


def _note_node(corpus: Corpus, n: Note) -> dict[str, Any]:
    group = _group_of(n)
    return {"id": n.id, "label": n.label, "type": "note", "kind": n.kind, "group": group, "color": _color(corpus, group)}


def ref_node(corpus: Corpus, ref: str) -> dict[str, Any] | None:
    parts = split_ref(ref)
    if parts is None:
        return None
    kind, args = parts
    run = corpus.run(args[0], args[1])
    if run is None:
        return None
    return {"id": ref, "label": run.title if kind == "run" else args[2], "type": kind, "kind": kind, "group": args[0], "color": _color(corpus, args[0])}


def _node(corpus: Corpus, node_id: str) -> dict[str, Any] | None:
    if split_ref(node_id) is not None:
        return ref_node(corpus, node_id)
    n = corpus.note(node_id)
    return _note_node(corpus, n) if _eligible(n) else None


def _edge(e: Edge) -> dict[str, Any]:
    return {"source": e.source, "target": e.target, "kind": e.kind, "relation": e.relation}


def _derived(run_dept: str, run_id: str, agent: str) -> dict[str, Any]:
    return {"source": run_ref(run_dept, run_id), "target": agent_ref(run_dept, run_id, agent), "kind": "typed", "relation": "has_agent"}


def _usable(e: Edge) -> bool:
    return e.resolved and e.relation != "transcript_of"


def _neighbours(corpus: Corpus, index: LinkIndex, node_id: str) -> list[tuple[dict[str, Any], str]]:
    """`(edge, the node at its other end)` for every edge that touches `node_id`."""
    found: list[tuple[dict[str, Any], str]] = []
    parts = split_ref(node_id)
    if parts is None:
        here = corpus.note(node_id)
        if here is not None and here.kind == "transcript":                  # a transcript is shown only from its own page, hanging off its run
            return [(_edge(e), e.target) for e in index.out_of(node_id) if e.resolved and e.relation == "transcript_of"]
        for e in index.out_of(node_id):
            if _usable(e):
                found.append((_edge(e), e.target))
        for e in index.into(node_id):
            if _usable(e):
                found.append((_edge(e), e.source))
        return found
    kind, args = parts
    for e in index.into_ref.get(node_id, []):
        if _usable(e):
            found.append((_edge(e), e.source))
    run = corpus.run(args[0], args[1])
    if run is not None:
        if kind == "run":
            found += [(_derived(args[0], args[1], a), agent_ref(args[0], args[1], a)) for a in run.agents]
        elif args[2] in run.agents:
            found.append((_derived(args[0], args[1], args[2]), run_ref(args[0], args[1])))
    return found


def local_graph(corpus: Corpus, index: LinkIndex, path: str, depth: int = 1) -> dict[str, Any]:
    """The graph of one note: it and everything within `depth` hops (1 to 3). Links among the nodes it shows are drawn too."""
    center = corpus.note(path)
    depth = max(1, min(int(depth), LOCAL_MAX_DEPTH))
    if not in_vault(center):                                          # a hidden note opens by path but is not drawn, and nothing is drawn around it
        return {"scope": "local", "center": center.id, "depth": depth, "nodes": [], "edges": [], "truncated": False, "clustered": False}
    nodes: dict[str, dict[str, Any]] = {center.id: _note_node(corpus, center)}
    edges: dict[tuple[str, str, str], dict[str, Any]] = {}
    frontier = [center.id]
    truncated = False
    for _ in range(depth):
        following: list[str] = []
        for node_id in frontier:
            for edge, other in _neighbours(corpus, index, node_id):
                node = _node(corpus, other)
                if node is None:
                    continue
                if other not in nodes:
                    if len(nodes) >= LOCAL_MAX_NODES:
                        truncated = True
                        continue
                    nodes[other] = node
                    following.append(other)
                edges[(edge["source"], edge["target"], edge["relation"])] = edge
        frontier = following
    for node_id in list(nodes):                                       # a link between two nodes that are both shown is part of the picture
        for edge, other in _neighbours(corpus, index, node_id):
            if other in nodes:
                edges.setdefault((edge["source"], edge["target"], edge["relation"]), edge)
    return {"scope": "local", "center": center.id, "depth": depth, "nodes": list(nodes.values()), "edges": list(edges.values()), "truncated": truncated, "clustered": False}


def _all_edges(corpus: Corpus, index: LinkIndex) -> dict[tuple[str, str, str], dict[str, Any]]:
    out: dict[tuple[str, str, str], dict[str, Any]] = {}
    for edges in index.outgoing.values():
        for e in edges:
            if not _usable(e):
                continue
            src = corpus.note(e.source)
            if not _eligible(src):
                continue
            if e.target_type == "note" and not _eligible(corpus.note(e.target)):
                continue
            if e.target_type != "note" and ref_node(corpus, e.target) is None:
                continue
            out.setdefault((e.source, e.target, e.relation), _edge(e))
    reached = {e["target"] for e in out.values() if e["target"].startswith(REF_AGENT)}      # a run owns the builders that wrote its documents
    for target in reached:
        parts = split_ref(target)
        if parts is not None:
            out.setdefault((run_ref(parts[1][0], parts[1][1]), target, "has_agent"), _derived(parts[1][0], parts[1][1], parts[1][2]))
    return out


def _group_of_id(corpus: Corpus, node_id: str) -> str:
    parts = split_ref(node_id)
    if parts is not None:
        return parts[1][0]
    n = corpus.note(node_id)
    return _group_of(n) if n is not None else ""


def _super_node(corpus: Corpus, group: str, count: int) -> dict[str, Any]:
    dept = corpus.dept(group)
    kind = "department" if dept is not None else group or "notes"
    return {"id": f"group:{group}", "label": dept.name if dept is not None else {"library": "Library", "notes": "Notes"}.get(group, group or "Notes"), "type": kind,
            "kind": kind, "group": group, "color": _color(corpus, group), "count": count}


def global_graph(corpus: Corpus, index: LinkIndex, expand: str | None = None) -> dict[str, Any]:
    """Every note as a node, clustered to one super-node per department above `GRAPH_CLUSTER_ABOVE` notes. `expand` names a group (a department ref, `library`
    or `notes`) of a clustered graph and gets that group's notes, the runs and builders of them, and the other groups as super-nodes."""
    notes = [n for n in corpus.notes.values() if _eligible(n)]
    edges = _all_edges(corpus, index)
    if len(notes) <= GRAPH_CLUSTER_ABOVE:
        nodes = {n.id: _note_node(corpus, n) for n in notes}
        for e in edges.values():
            for end in (e["source"], e["target"]):
                if end not in nodes and (node := _node(corpus, end)) is not None:
                    nodes[end] = node
        return {"scope": "global", "center": None, "nodes": list(nodes.values()), "edges": list(edges.values()), "truncated": corpus.truncated, "clustered": False, "expand": None}
    counts: dict[str, int] = {}
    for n in notes:
        counts[_group_of(n)] = counts.get(_group_of(n), 0) + 1
    if expand is None:
        weights: dict[tuple[str, str], int] = {}
        for e in edges.values():
            a, b = _group_of_id(corpus, e["source"]), _group_of_id(corpus, e["target"])
            if a != b and a and b:
                weights[(a, b)] = weights.get((a, b), 0) + 1
        nodes = {f"group:{g}": _super_node(corpus, g, c) for g, c in sorted(counts.items()) if g}
        out_edges = [{"source": f"group:{a}", "target": f"group:{b}", "kind": "cluster", "relation": "links", "weight": w} for (a, b), w in sorted(weights.items()) if f"group:{a}" in nodes and f"group:{b}" in nodes]
        return {"scope": "global", "center": None, "nodes": list(nodes.values()), "edges": out_edges, "truncated": corpus.truncated, "clustered": True, "expand": None}
    nodes = {}
    out: dict[tuple[str, str, str], dict[str, Any]] = {}
    for e in edges.values():
        src_g, dst_g = _group_of_id(corpus, e["source"]), _group_of_id(corpus, e["target"])
        if expand not in (src_g, dst_g):
            continue
        ends: dict[str, str] = {}
        for end, group in ((e["source"], src_g), (e["target"], dst_g)):
            if group == expand:
                node = _node(corpus, end)
                if node is None:
                    break
                nodes[end] = node
                ends[end] = end
            else:
                nodes.setdefault(f"group:{group}", _super_node(corpus, group, counts.get(group, 0)))
                ends[end] = f"group:{group}"
        else:
            out.setdefault((ends[e["source"]], ends[e["target"]], e["relation"]), {**e, "source": ends[e["source"]], "target": ends[e["target"]]})
    for n in notes:                                                   # a note of the group with no link at all is still a node of it
        if _group_of(n) == expand:
            nodes.setdefault(n.id, _note_node(corpus, n))
    return {"scope": "global", "center": None, "nodes": list(nodes.values()), "edges": list(out.values()), "truncated": corpus.truncated, "clustered": True, "expand": expand}
