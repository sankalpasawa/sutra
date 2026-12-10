"""The workflow graph of a run and the waves that run its builders together (design: docs/design/parallel-builders/design.md).

Code only, no model call, no engine import: the engine hands in its workflow rows and gets plain data back.

- `build_graph` turns the workflow rows into `graph.json` (schema `graph/1`): one node per workflow, typed edges (`needs`, `conflict`,
  `revises`), each node's level, and every cycle of `needs` edges.
- `pick_wave` takes the workflows that may start now, in Coordination's order, and picks the ones that start together.
- `attribute` says, after a round of parallel builder calls, whose each changed file is.
- `estimate` replays a finished run's builder times through waves, for the run report.

A path is compared by `norm`: lower case and `/` for `\\` (D328: Windows and the default macOS file system do not tell `Site` from `site`).
"""
from __future__ import annotations

import os
import posixpath
import re
from typing import Iterable, Mapping, Optional, Sequence

SCHEMA = "graph/1"
ENV = "J2_PARALLEL_BUILDERS"
MAX_CAP = 4
LIVE = ("registered", "held", "running")      # a workflow still to be built: only these get conflict edges
WRITE_TOOLS = ("Write", "Edit", "MultiEdit", "NotebookEdit")
_PATH_KEYS = ("file_path", "notebook_path", "path")
_QUOTED_PATH = re.compile(r'"(?:file_path|notebook_path|path)"\s*:\s*"((?:[^"\\]|\\.)*)"')


def cap_from(value) -> int:
    """How many builders may run together: `J2_PARALLEL_BUILDERS` as given. Unset, empty, not a whole number or below 2: 1 (off).
    Above `MAX_CAP`: `MAX_CAP`."""
    try:
        n = int(str(value).strip())
    except (TypeError, ValueError):
        return 1
    return 1 if n < 2 else min(n, MAX_CAP)


def cap() -> int:
    return cap_from(os.environ.get(ENV))


def norm(path) -> str:
    """A path as it is compared: `/` for `\\`, lower case, and collapsed (`a/./b`, `a//b` and `a/x/../b` are `a/b`; no trailing `/`), so two
    spellings of one file are one path."""
    p = str(path or "").replace("\\", "/").strip().lower()
    if not p:
        return ""
    p = posixpath.normpath(p)
    # Windows drops trailing dots and spaces of a name (`app.py.` and `app.py ` are `app.py`)
    p = "/".join(seg if seg in (".", "..") else (seg.rstrip(". ") or seg) for seg in p.split("/"))
    return "" if p == "." else p


def escapes(path: str) -> bool:
    """A normalised path that does not stay inside the run folder: absolute, a drive, or climbing out with `..`."""
    return path.startswith(("/", "../")) or path == ".." or bool(re.match(r"^[a-z]:", path))


def overlaps(a: str, b: str) -> bool:
    """Two normalised paths name the same file, or one is a folder that holds the other."""
    return bool(a) and bool(b) and (a == b or a.startswith(b + "/") or b.startswith(a + "/"))


def _keys(w: Mapping) -> list:
    return [str(w[k]) for k in ("id", "name", "proposal_id") if w.get(k)]


def build_graph(workflows: Sequence[Mapping], *, alone: Iterable[str] = ()) -> dict:
    """`graph.json` from the run's workflow rows (earlier cycles first, as the engine stores them).

    A dependency names a workflow by its id, name or proposal id, exactly, as `_schedule_rows` reads it; a name two rows carry is the
    later row's. One that names no row is an `unknown_dependencies` entry and no edge. `alone` are ids that run alone among writers (a
    real run, a send, a builder that wrote another's file): they get a `conflict` edge to every other live node, as a node that declares
    no output does."""
    rows = [w for w in workflows if w.get("id")]
    by_key = {}
    for w in rows:
        for k in _keys(w):
            by_key[k] = w["id"]
    alone = set(alone)
    nodes, edges = [], []
    needs = {}
    for w in rows:
        deps, unknown = [], []
        for d in w.get("dependencies") or []:
            t = by_key.get(str(d))
            if t is None:
                unknown.append(str(d))
            elif t != w["id"] and t not in deps:
                deps.append(t)
        needs[w["id"]] = deps
        writes = sorted({norm(o) for o in w.get("outputs") or [] if norm(o)})
        nodes.append({"id": w["id"], "name": w.get("name"), "status": w.get("status"), "stage": w.get("stage"),
                      "kind": w.get("kind"), "cost": w.get("cost"), "writes": writes,
                      "alone": w["id"] in alone or not writes or any(escapes(x) for x in writes),
                      **({"unknown_dependencies": unknown} if unknown else {})})
        edges += [{"type": "needs", "from": d, "to": w["id"]} for d in deps]
        t = by_key.get(str(w["revises"])) if w.get("revises") else None
        if t and t != w["id"]:
            edges.append({"type": "revises", "from": t, "to": w["id"]})
    live = [n for n in nodes if n["status"] in LIVE]
    for i, a in enumerate(live):
        for b in live[i + 1:]:
            why = conflict(a, b)
            if why:
                edges.append({"type": "conflict", "a": a["id"], "b": b["id"], "why": why})
    levels, cycles = _levels(needs)
    for n in nodes:
        n["level"] = levels.get(n["id"])
    return {"schema": SCHEMA, "nodes": nodes, "edges": _dedupe(edges), "cycles": cycles,
            "levels": max((v for v in levels.values() if v is not None), default=-1) + 1}


def conflict(a: Mapping, b: Mapping) -> Optional[str]:
    """Why two nodes may not run together, or None. `a` and `b` carry `writes` (normalised) and `alone`."""
    if a.get("alone") or b.get("alone"):
        return "runs alone"
    for x in a.get("writes") or ():
        for y in b.get("writes") or ():
            if overlaps(x, y):
                return x if x == y else f"{x} and {y}"
    return None


def _dedupe(edges):
    seen, out = set(), []
    for e in edges:
        k = tuple(sorted(e.items()))
        if k not in seen:
            seen.add(k)
            out.append(e)
    return out


def _levels(needs: Mapping[str, Sequence[str]]):
    """Each node's level (the longest chain of `needs` edges below it; 0 needs nothing) and every cycle, each as its ids in order.
    A node on a cycle, or above one, has level None."""
    state, levels, cycles = {}, {}, []

    def visit(n, path):
        if state.get(n) == 2:
            return levels[n]
        if state.get(n) == 1:
            cyc = path[path.index(n):]
            if sorted(cyc) not in [sorted(c) for c in cycles]:
                cycles.append(list(cyc))
            return None
        state[n] = 1
        path.append(n)
        sub = [visit(d, path) for d in needs.get(n, ()) if d in needs]
        path.pop()
        state[n] = 2
        levels[n] = None if any(s is None for s in sub) else (max(sub) + 1 if sub else 0)
        return levels[n]

    for n in needs:
        visit(n, [])
    return levels, cycles


def pick_wave(candidates: Sequence[str], nodes: Mapping[str, Mapping], cap_n: int) -> list:
    """The workflows that start together. `candidates` are the ids that may start now, in Coordination's order; the first one always
    starts (with a cap of 1 the wave is exactly today's first ready workflow). Each next one joins unless it conflicts with one already
    in, or runs alone; the wave stops at `cap_n`. An `alone` first candidate runs by itself."""
    wave = []
    for i in candidates:
        if len(wave) >= max(1, cap_n):
            break
        n = nodes.get(i) or {"alone": True}
        if wave and (n.get("alone") or any(conflict(n, nodes.get(j) or {"alone": True}) for j in wave)):
            continue
        wave.append(i)
        if n.get("alone"):
            break
    return wave


def tool_paths(calls, *, root: str, cwd: str) -> set:
    """The files a builder's own tool calls wrote (Write, Edit and the like), as run-relative normalised paths. A read, a search or the
    text of a shell command never counts. `calls` is the CLI's record (`{"name", "input"}`; an input too long for the log is a string,
    and its path is read from it). A relative path is the builder's working directory's."""
    out = set()
    for c in calls or ():
        if not isinstance(c, dict) or c.get("name") not in WRITE_TOOLS:
            continue
        inp = c.get("input")
        found = []
        if isinstance(inp, dict):
            found = [inp[k] for k in _PATH_KEYS if isinstance(inp.get(k), str)]
        elif isinstance(inp, str):
            found = [m.encode().decode("unicode_escape") for m in _QUOTED_PATH.findall(inp)]
        for p in found[:1]:
            full = p if os.path.isabs(p) else os.path.join(cwd, p)
            try:
                rel = os.path.relpath(os.path.normpath(full), os.path.normpath(root))
            except ValueError:      # another drive (Windows): outside the run folder, kept as written
                rel = full
            out.add(norm(rel))
    return out


def attribute(changed: Iterable[str], *, folder: str, members: Sequence[Mapping]) -> dict:
    """Whose each changed path is, after a round in which `members` called at the same time (design section 8). `changed` are
    run-relative paths that changed during the calls; `folder` is the output folder, run-relative; each member is `{"id", "writes":
    [run-relative outputs], "wrote": {normalised run-relative paths its own tool calls wrote}}`. Rows are tried in order; the first
    that matches wins:

      1 outside   outside the output folder: the members that wrote it, or every member when none did
      2 sibling   in member B's outputs and written by member A: A's attempt fails; the file is B's
      3 owned     in exactly one member's outputs
      4 helper    in no member's outputs, written by exactly one member: that member's
      5 shared    in no member's outputs and written by two or more (or in two members' outputs): every writer's, and a warning
      6 unowned   in no member's outputs and written by none: a warning, nobody's

    Returns {"rows": [{"path", "row", "members", "offenders"?}], "files": {id: [paths]}, "outside": {id: [paths]},
    "sibling": {id: [paths it wrote that are another's]}, "shared": [paths], "unowned": [paths]}."""
    base = norm(folder)
    ids = [m["id"] for m in members]
    writes = {m["id"]: [norm(o) for o in m.get("writes") or () if norm(o)] for m in members}
    wrote = {m["id"]: {norm(p) for p in m.get("wrote") or ()} for m in members}
    out = {"rows": [], "files": {i: [] for i in ids}, "outside": {i: [] for i in ids}, "sibling": {i: [] for i in ids},
           "shared": [], "unowned": []}
    for path in sorted(set(changed)):
        p = norm(path)
        writers = [i for i in ids if p in wrote[i]]
        if base and not (p == base or p.startswith(base + "/")):
            who = writers or ids
            for i in who:
                out["outside"][i].append(path)
            out["rows"].append({"path": path, "row": "outside", "members": who})
            continue
        owners = [i for i in ids if any(p == o or p.startswith(o + "/") for o in writes[i])]
        offenders = [i for i in writers if owners and i not in owners]
        if offenders and len(owners) == 1:
            for i in offenders:
                out["sibling"][i].append(path)
            out["files"][owners[0]].append(path)
            out["rows"].append({"path": path, "row": "sibling", "members": owners, "offenders": offenders})
        elif len(owners) == 1:
            out["files"][owners[0]].append(path)
            out["rows"].append({"path": path, "row": "owned", "members": owners})
        elif len(owners) > 1 or len(writers) > 1:
            who = sorted(set(owners) | set(writers), key=ids.index)
            for i in who:
                out["files"][i].append(path)
            out["shared"].append(path)
            out["rows"].append({"path": path, "row": "shared", "members": who})
        elif len(writers) == 1:
            out["files"][writers[0]].append(path)
            out["rows"].append({"path": path, "row": "helper", "members": writers})
        else:
            out["unowned"].append(path)
            out["rows"].append({"path": path, "row": "unowned", "members": []})
    return out


def estimate(workflows: Sequence[Mapping], seconds: Mapping[str, float], cap_n: int) -> dict:
    """What waves would have done with a run's built workflows: replay their `needs` edges, outputs and builder seconds with waves of
    at most `cap_n` (each wave lasts as long as its slowest builder). Only workflows that ended `done` are replayed. Returns
    {"cap", "workflows", "waves", "serial_seconds", "wave_seconds", "saved_seconds", "chain_seconds"} (chain: the longest chain of
    builder seconds, which no number of builders beats)."""
    built = [w for w in workflows if w.get("status") == "done" and w.get("id")]
    g = build_graph(built)
    nodes = {n["id"]: {**n, "status": "registered"} for n in g["nodes"]}
    needs = {n: [] for n in nodes}
    for e in g["edges"]:
        if e["type"] == "needs" and e["from"] in nodes:
            needs[e["to"]].append(e["from"])
    secs = {i: float(seconds.get(i) or 0.0) for i in nodes}
    order = [w["id"] for w in built]
    done, waves, wave_s = set(), 0, 0.0
    while len(done) < len(order):
        ready = [i for i in order if i not in done and all(d in done for d in needs[i])]
        if not ready:      # a cycle: what is left runs one at a time
            ready = [next(i for i in order if i not in done)]
        wave = pick_wave(ready, nodes, cap_n)
        waves += 1
        wave_s += max(secs[i] for i in wave)
        done |= set(wave)
    chain = {}

    def longest(i, seen=()):
        if i in chain:
            return chain[i]
        if i in seen:
            return 0.0
        chain[i] = secs[i] + max((longest(d, seen + (i,)) for d in needs[i]), default=0.0)
        return chain[i]

    serial = sum(secs.values())
    return {"cap": cap_n, "workflows": len(order), "waves": waves, "serial_seconds": round(serial, 2),
            "wave_seconds": round(wave_s, 2), "saved_seconds": round(serial - wave_s, 2),
            "chain_seconds": round(max((longest(i) for i in order), default=0.0), 2)}
