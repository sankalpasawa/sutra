"""The workflow graph and the wave pick (sutra_app/engine/waves.py; design docs/design/parallel-builders/design.md, sections 6 to 8)."""
import json
from pathlib import Path

import pytest

from sutra_app.engine import waves

FIXTURE = Path(__file__).parent / "fixtures" / "waves_replay.json"


def wf(i, deps=(), outputs=None, status="registered", name=None, **kw):
    return {"id": i, "name": name or f"n{i}", "status": status, "dependencies": list(deps),
            "outputs": [f"out/{i}.py"] if outputs is None else list(outputs), **kw}


# ---- the cap ------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("value,want", [(None, 1), ("", 1), ("x", 1), ("0", 1), ("1", 1), ("2", 2), (" 3 ", 3), ("4", 4), ("9", 4)])
def test_cap_reads_the_setting_and_clamps(value, want):
    assert waves.cap_from(value) == want


def test_cap_is_off_without_the_setting(monkeypatch):
    monkeypatch.delenv(waves.ENV, raising=False)
    assert waves.cap() == 1
    monkeypatch.setenv(waves.ENV, "2")
    assert waves.cap() == 2


# ---- paths --------------------------------------------------------------------------------------------------------------

def test_paths_compare_without_case_and_separator():
    assert waves.norm(".\\Out\\Site\\") == "out/site"
    assert waves.overlaps("out/site", "out/site/index.html")
    assert waves.overlaps("out/a.py", "out/a.py")
    assert not waves.overlaps("out/a.py", "out/a.pyc")
    assert not waves.overlaps("out/site", "out/sitemap.xml")


# ---- the graph ----------------------------------------------------------------------------------------------------------

def test_graph_has_needs_edges_by_id_name_or_proposal_id():
    g = waves.build_graph([wf("W-1", name="research"), wf("W-2", proposal_id="P-7"), wf("W-3", deps=["research", "P-7", "W-2", "nope"])])
    needs = sorted((e["from"], e["to"]) for e in g["edges"] if e["type"] == "needs")
    assert needs == [("W-1", "W-3"), ("W-2", "W-3")]
    w3 = next(n for n in g["nodes"] if n["id"] == "W-3")
    assert w3["unknown_dependencies"] == ["nope"] and w3["level"] == 1
    assert g["schema"] == "graph/1" and g["levels"] == 2 and g["cycles"] == []


def test_a_later_row_owns_a_reused_name():
    g = waves.build_graph([wf("W-1", name="api", status="failed"), wf("W-4", name="api"), wf("W-5", deps=["api"])])
    assert [(e["from"], e["to"]) for e in g["edges"] if e["type"] == "needs"] == [("W-4", "W-5")]


def test_conflict_edges_only_between_live_nodes_that_share_a_path():
    g = waves.build_graph([wf("W-1", outputs=["out/a.py"]), wf("W-2", outputs=["OUT\\A.py"]), wf("W-3", outputs=["out/b.py"]),
                           wf("W-4", outputs=["out/a.py"], status="done")])
    conf = [(e["a"], e["b"]) for e in g["edges"] if e["type"] == "conflict"]
    assert conf == [("W-1", "W-2")]


def test_a_folder_output_conflicts_with_a_file_inside_it():
    g = waves.build_graph([wf("W-1", outputs=["out/site"]), wf("W-2", outputs=["out/site/index.html"])])
    assert [e["type"] for e in g["edges"]] == ["conflict"]


def test_no_outputs_and_alone_conflict_with_every_live_node():
    g = waves.build_graph([wf("W-1", outputs=[]), wf("W-2"), wf("W-3"), wf("W-4")], alone={"W-4"})
    conf = {(e["a"], e["b"]) for e in g["edges"] if e["type"] == "conflict"}
    assert ("W-1", "W-2") in conf and ("W-1", "W-3") in conf and ("W-2", "W-4") in conf
    assert ("W-2", "W-3") not in conf


def test_revises_edge():
    g = waves.build_graph([wf("W-1", name="spec", status="done"), wf("W-2", revises="spec")])
    assert {"type": "revises", "from": "W-1", "to": "W-2"} in g["edges"]


def test_a_cycle_is_named_and_its_nodes_have_no_level():
    g = waves.build_graph([wf("W-1", deps=["W-3"]), wf("W-2", deps=["W-1"]), wf("W-3", deps=["W-2"]), wf("W-4")])
    assert len(g["cycles"]) == 1 and sorted(g["cycles"][0]) == ["W-1", "W-2", "W-3"]
    levels = {n["id"]: n["level"] for n in g["nodes"]}
    assert levels == {"W-1": None, "W-2": None, "W-3": None, "W-4": 0}


# ---- the wave pick ------------------------------------------------------------------------------------------------------

def nodes_of(*rows, alone=()):
    return {n["id"]: n for n in waves.build_graph(list(rows), alone=alone)["nodes"]}


def test_cap_one_is_todays_first_ready_workflow():
    n = nodes_of(wf("W-1"), wf("W-2"), wf("W-3"))
    assert waves.pick_wave(["W-2", "W-1", "W-3"], n, 1) == ["W-2"]


def test_the_wave_skips_a_conflict_and_stops_at_the_cap():
    n = nodes_of(wf("W-1", outputs=["out/r.md"]), wf("W-2", outputs=["out/r.md"]), wf("W-3"), wf("W-4"))
    assert waves.pick_wave(["W-1", "W-2", "W-3", "W-4"], n, 2) == ["W-1", "W-3"]
    assert waves.pick_wave(["W-1", "W-2", "W-3", "W-4"], n, 4) == ["W-1", "W-3", "W-4"]


def test_an_alone_workflow_never_shares_a_wave():
    n = nodes_of(wf("W-1"), wf("W-2", outputs=[]), wf("W-3"), alone={"W-3"})
    assert waves.pick_wave(["W-1", "W-2", "W-3"], n, 4) == ["W-1"]
    assert waves.pick_wave(["W-2", "W-1"], n, 4) == ["W-2"]


def test_no_two_members_of_a_wave_conflict_property():
    """Invariant (Properties): over many random graphs, no wave holds a conflict and no wave passes the cap."""
    import random
    rnd = random.Random(7)
    for _ in range(400):
        rows = [wf(f"W-{i}", outputs=rnd.sample(["o/a", "o/b", "o/c", "o/d", "o/e", "o/a/x"], rnd.randint(0, 2)))
                for i in range(1, rnd.randint(2, 9))]
        n = nodes_of(*rows, alone={r["id"] for r in rows if rnd.random() < 0.1})
        c = rnd.randint(1, 4)
        cand = [r["id"] for r in rows]
        rnd.shuffle(cand)
        wave = waves.pick_wave(cand, n, c)
        assert wave and wave[0] == cand[0] and len(wave) <= c
        for i, a in enumerate(wave):
            for b in wave[i + 1:]:
                assert waves.conflict(n[a], n[b]) is None


# ---- attribution (design section 8) -------------------------------------------------------------------------------------

def members(**wrote):
    return [{"id": "W-1", "writes": ["out/a.py"], "wrote": wrote.get("a", set())},
            {"id": "W-2", "writes": ["out/b.py"], "wrote": wrote.get("b", set())}]


def test_row_owned():
    r = waves.attribute(["out/a.py", "out/b.py"], folder="out", members=members())
    assert r["files"] == {"W-1": ["out/a.py"], "W-2": ["out/b.py"]} and [x["row"] for x in r["rows"]] == ["owned", "owned"]


def test_row_sibling_write_fails_only_the_offender():
    r = waves.attribute(["out/b.py"], folder="out", members=members(a={"out/b.py"}))
    assert r["sibling"] == {"W-1": ["out/b.py"], "W-2": []} and r["files"]["W-2"] == ["out/b.py"]
    assert r["rows"][0]["row"] == "sibling" and r["rows"][0]["offenders"] == ["W-1"]


def test_row_helper_and_shared_and_unowned():
    r = waves.attribute(["out/util.py", "out/requirements.txt", "out/notes.md"], folder="out",
                        members=members(a={"out/util.py", "out/requirements.txt"}, b={"out/requirements.txt"}))
    rows = {x["path"]: x["row"] for x in r["rows"]}
    assert rows == {"out/util.py": "helper", "out/requirements.txt": "shared", "out/notes.md": "unowned"}
    assert r["files"]["W-1"] == ["out/requirements.txt", "out/util.py"] and r["files"]["W-2"] == ["out/requirements.txt"]
    assert r["shared"] == ["out/requirements.txt"] and r["unowned"] == ["out/notes.md"]


def test_row_outside_goes_to_the_writer_else_to_everyone():
    r = waves.attribute(["goal.json", "x.txt"], folder="out", members=members(b={"x.txt"}))
    assert r["outside"] == {"W-1": ["goal.json"], "W-2": ["goal.json", "x.txt"]}


def test_every_changed_path_gets_exactly_one_row():
    changed = ["out/a.py", "out/b.py", "out/c.py", "out/d.py", "top.txt"]
    r = waves.attribute(changed, folder="out", members=members(a={"out/c.py", "out/b.py"}, b={"out/c.py"}))
    assert sorted(x["path"] for x in r["rows"]) == sorted(changed)


def test_tool_paths_read_only_write_tools(tmp_path):
    root = tmp_path / "run"
    cwd = root / "out"
    calls = [{"name": "Write", "input": {"file_path": str(cwd / "A.py")}},
             {"name": "Edit", "input": {"file_path": "sub/b.py"}},
             {"name": "Read", "input": {"file_path": str(cwd / "c.py")}},
             {"name": "Bash", "input": {"command": "echo > d.py"}},
             {"name": "MultiEdit", "input": '{"file_path": "e.py", "edits": [... cut]'}]
    assert waves.tool_paths(calls, root=str(root), cwd=str(cwd)) == {"out/a.py", "out/sub/b.py", "out/e.py"}


# ---- the replay (planted known answer) ----------------------------------------------------------------------------------

def test_replay_of_a_real_run_shape_matches_the_hand_count():
    fx = json.loads(FIXTURE.read_text(encoding="utf-8"))
    three = waves.estimate(fx["workflows"], fx["seconds"], 3)
    two = waves.estimate(fx["workflows"], fx["seconds"], 2)
    one = waves.estimate(fx["workflows"], fx["seconds"], 1)
    assert (three["workflows"], three["waves"], two["waves"], one["waves"]) == (16, 11, 12, 16)
    assert round(three["serial_seconds"]) == 2991 and round(three["chain_seconds"]) == 2245
    assert round(three["wave_seconds"]) == 2318 and round(two["wave_seconds"]) == 2373
    assert one["saved_seconds"] == 0


def test_a_chain_gives_waves_of_one():
    rows = [wf("W-1", status="done"), wf("W-2", deps=["W-1"], status="done"), wf("W-3", deps=["W-2"], status="done")]
    e = waves.estimate(rows, {"W-1": 10, "W-2": 20, "W-3": 30}, 4)
    assert e["waves"] == 3 and e["saved_seconds"] == 0 and e["chain_seconds"] == 60


def test_a_cycle_in_a_replay_still_places_every_workflow():
    """Liveness: a cycle never ends the replay early; what is left runs one at a time."""
    rows = [wf("W-1", deps=["W-2"], status="done"), wf("W-2", deps=["W-1"], status="done"), wf("W-3", status="done")]
    e = waves.estimate(rows, {"W-1": 1, "W-2": 2, "W-3": 3}, 2)
    assert (e["workflows"], e["waves"], e["wave_seconds"], e["serial_seconds"]) == (3, 3, 6.0, 6.0)


def test_two_spellings_of_one_file_conflict():
    """Review fix: `src/app.py` and `src/./app.py` (or `src/x/../app.py`) are one file, so the two workflows never share a wave."""
    n = nodes_of(wf("W-1", outputs=["src/app.py"]), wf("W-2", outputs=["src/./app.py"]), wf("W-3", outputs=["src/x/../APP.py"]))
    assert waves.pick_wave(["W-1", "W-2", "W-3"], n, 4) == ["W-1"]
    assert waves.norm("src//x/../app.py") == "src/app.py" and waves.norm("./") == ""
    assert waves.norm("src/app.py.") == "src/app.py" and waves.norm("src/app.py ") == "src/app.py" and waves.norm("../x") == "../x"


def test_an_output_outside_the_run_folder_runs_alone():
    n = nodes_of(wf("W-1"), wf("W-2", outputs=["../elsewhere.txt"]), wf("W-3", outputs=["C:\\\\x.txt"]))
    assert n["W-2"]["alone"] and n["W-3"]["alone"] and not n["W-1"]["alone"]


def test_a_tool_path_on_another_drive_is_outside_and_raises_nothing(tmp_path, monkeypatch):
    """Review fix: on Windows relpath raises for another drive; the path is then kept as written, so it is an outside write."""
    def no_relpath(*a, **k):
        raise ValueError("path is on mount 'D:', start on mount 'C:'")
    monkeypatch.setattr(waves.os.path, "relpath", no_relpath)
    got = waves.tool_paths([{"name": "Write", "input": {"file_path": "D:\\\\notes.txt"}}], root=str(tmp_path), cwd=str(tmp_path / "out"))
    r = waves.attribute(got, folder="out", members=[{"id": "W-1", "writes": ["out/a.py"], "wrote": got}])
    assert r["rows"][0]["row"] == "outside" and r["outside"]["W-1"]


# ---- the engine's pick (J2Run._pick_wave), on a stand-in for the run -----------------------------------------------------
class _Run:
    """What _pick_wave reads of a run: its rows, the tools grant (counted) and the output folder."""

    def __init__(self, rows, granted=True):
        self.rows, self.granted, self.asked = rows, granted, 0
        self.out = {"folder": "out"}

    def _builder_tools(self):
        self.asked += 1
        return {"cwd": "out"} if self.granted else None

    def _all_wfs(self):
        return self.rows

    def _wf(self, i):
        return next((w for w in self.rows if w["id"] == i), None)

    def _file_wf(self, w):
        return False

    def _out_rel(self):
        return "out"


def _pick(run, ready, named):
    from sutra_app.engine import j2
    run._wave_outputs = lambda w: j2.J2Run._wave_outputs(run, w)
    return j2.J2Run._pick_wave(run, ready, named)


def test_waves_off_prepare_no_tools_grant(monkeypatch):
    """Round-2 review F12: with the cap at 1 the pick is today's first ready workflow, and no tools grant is prepared."""
    monkeypatch.delenv(waves.ENV, raising=False)
    run = _Run([wf("W-1"), wf("W-2")])
    assert _pick(run, ["W-1", "W-2"], ["W-1", "W-2"]) == ["W-1"] and run.asked == 0


def test_a_first_ready_workflow_coordination_did_not_name_builds_alone(monkeypatch):
    """Round-2 review F3: the wave is the ordered intersection; when Coordination did not name the first ready one, no wave starts."""
    monkeypatch.setenv(waves.ENV, "3")
    run = _Run([wf("W-1"), wf("W-2"), wf("W-3")])
    assert _pick(run, ["W-1", "W-2", "W-3"], ["W-2", "W-3"]) == ["W-1"]
    assert _pick(run, ["W-1", "W-2", "W-3"], ["W-1", "W-3"]) == ["W-1", "W-3"] and run.asked == 1
    assert _pick(_Run([wf("W-1"), wf("W-2")], granted=False), ["W-1", "W-2"], ["W-1", "W-2"]) == ["W-1"]


def test_an_absolute_output_runs_alone(monkeypatch):
    """Round-2 review F2: an output declared as an absolute path or a drive is not put under the output folder, so it runs alone."""
    monkeypatch.setenv(waves.ENV, "2")
    run = _Run([wf("W-1", outputs=["D:\\notes.txt"]), wf("W-2"), wf("W-3", outputs=["src/app.py"]), wf("W-4", outputs=["src/app.py."])])
    assert _pick(run, ["W-1", "W-2"], ["W-1", "W-2"]) == ["W-1"]
    assert _pick(run, ["W-3", "W-4"], ["W-3", "W-4"]) == ["W-3"]
