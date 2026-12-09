"""SUT-56 (D598, P117, P118): a build whose checks failed is still `done` in the engine, but it says so.

Each of the three builder tails set the workflow to `done` and posted "@Coordination <what I built>" before it looked at the failed check receipts.
The receipts were right and Adaptation was told; the row, the chat line and the part card read like a clean finish. The stored status stays
`done` (about 40 readers: dependencies, `_real_run_next`, the counts). What is added: `checks_failed` on the row, a chat line that is no clean
finish, an amber chip, and the map's existing "done · checks did not pass". Only the FINAL checked build counts (the folder loop allows three
attempts). The reporter's run folder is not available: these runs are made up with the mock model and a scripted builder. No network.
"""
import json
import sys
from pathlib import Path

from test_engine_patches import (j2, j2ft, make_run, mock_mode, replay_17e1, site_run)  # noqa: F401  (fixtures)

MENU = {"type": "file-exists", "target": "menu.html", "expect": True, "text": "The menu page is there"}


def says(run, wid):
    return [m for m in run.chat if m.get("who") == wid]


def clean_line(m):
    return m["text"] == f"@Coordination {m.get('human_output')}"


def clean(run, wid):
    """The last line of the workflow when its checks did not fail: the builder's own words, as before."""
    return clean_line(says(run, wid)[-1]) and "Built, but" not in says(run, wid)[-1]["text"]


def stored(run, wid):
    return next(w for w in json.loads((Path(run.dir) / "workflows.json").read_text()) if w["id"] == wid)


def failing_menu(replay):
    """W-4's one check never passes: the builder writes index.html only. Returns the run and its row."""
    run, add, fault, calls = replay
    fault["files"] = None
    add("W-4", "Build the menu section", checks=[MENU])
    return run, calls


# ---- the folder tail (_run_tools)

def test_a_folder_workflow_whose_checks_failed_on_every_attempt_is_done_with_the_list(replay_17e1):
    run, _ = failing_menu(replay_17e1)
    run._turn_workflow_agent({"wid": "W-4"})
    w = run._wf("W-4")
    assert w["status"] == "done" and w["checks_failed"] == ["W-4.a1"], w
    assert stored(run, "W-4")["checks_failed"] == ["W-4.a1"]      # and the file says it
    assert run.turn == "adaptation" and run.handoff["kind"] == "atom_failed"      # Adaptation is told, as before


def test_its_chat_line_is_not_a_clean_finish(replay_17e1):
    run, _ = failing_menu(replay_17e1)
    run._turn_workflow_agent({"wid": "W-4"})
    line = says(run, "W-4")[-1]
    assert line["text"] == f"@Coordination {line['human_output']} [checks_failed: W-4.a1]", line["text"]
    assert line["human_output"].startswith("I built") and "Built, but" not in line["human_output"]      # the builder's own words are kept as they were
    assert not any(clean_line(m) for m in says(run, "W-4"))


def test_the_line_the_agents_read_is_data_and_the_sentence_is_for_the_requester(replay_17e1):
    """Generic audit of PR #406, finding 9: no English sentence in what agents read. The list is the row's own; the sentence is a line
    of its own that no agent reads."""
    run, _ = failing_menu(replay_17e1)
    run._turn_workflow_agent({"wid": "W-4"})
    seen = run.chat_view()
    assert "[checks_failed: W-4.a1]" in seen and "Built, but" not in seen and "its checks failed" not in seen, seen
    shown = [m for m in run.chat if m["who"] == "system" and m.get("humans_only")]
    assert len(shown) == 1 and shown[0]["text"] == "W-4 was built, but its checks failed: W-4.a1." and shown[0]["humans_only"] is True
    assert not sys.modules[type(run).__module__].for_agents(shown[0])


def test_a_passing_build_has_no_list_and_a_clean_line(replay_17e1):
    run, add, fault, _ = replay_17e1
    fault["files"] = None
    add("W-2", "Build the page base")
    run._turn_workflow_agent({"wid": "W-2"})
    assert run._wf("W-2")["status"] == "done" and not run._wf("W-2").get("checks_failed")
    assert "checks_failed" not in run._wf("W-2")      # never written for a build that passed
    assert clean(run, "W-2")


def scripted(run, add, monkeypatch, plan):
    """The builder of W-4 on each of its calls: 'menu' writes menu.html (the check passes), 'index' writes index.html only (it fails),
    'raise' stops with a RuntimeError, as a limit or a failed CLI does."""
    inner, seen = run.call, []

    def call(fn, fmt, task, mock, **kw):
        if fn != "W-4":
            return inner(fn, fmt, task, mock, **kw)
        step = plan[min(len(seen), len(plan) - 1)]
        seen.append(step)
        if step == "raise":
            raise RuntimeError("stopped at the cost limit")
        out = Path(run.dir) / "out"
        (out / ("menu.html" if step == "menu" else run._main_file())).write_text("<!doctype html><title>x</title><main>x</main>")
        return {"say": "built", "human_output": "I built it.", "atom_human_output": "Built."}
    monkeypatch.setattr(run, "call", call)
    return seen


def test_checks_that_failed_once_and_passed_on_attempt_two_are_not_flagged(replay_17e1, monkeypatch):
    run, add, fault, _ = replay_17e1
    add("W-4", "Build the menu section", checks=[MENU])
    seen = scripted(run, add, monkeypatch, ["index", "menu"])
    run._turn_workflow_agent({"wid": "W-4"})
    assert seen == ["index", "menu"]
    assert run._wf("W-4")["status"] == "done" and not run._wf("W-4").get("checks_failed")
    assert clean(run, "W-4") and run.turn == "coordination"      # the ticket's "attempt 1" is not the final attempt here


def test_a_failed_list_from_an_earlier_pass_is_cleared_when_the_next_build_passes(replay_17e1, monkeypatch):
    run, add, fault, _ = replay_17e1
    add("W-4", "Build the menu section", checks=[MENU])
    run._wf("W-4")["checks_failed"] = ["W-4.a1"]      # what an earlier build of this row left
    scripted(run, add, monkeypatch, ["menu"])
    run._turn_workflow_agent({"wid": "W-4"})
    assert run._wf("W-4")["checks_failed"] == [] and clean(run, "W-4")


def test_a_build_stopped_after_a_failed_attempt_keeps_the_published_builds_failure(replay_17e1, monkeypatch):
    run, add, fault, _ = replay_17e1
    add("W-4", "Build the menu section", checks=[MENU])
    seen = scripted(run, add, monkeypatch, ["index", "raise", "raise"])
    run._turn_workflow_agent({"wid": "W-4"})
    assert seen == ["index", "raise", "raise"]
    assert run._wf("W-4")["status"] == "done" and run._wf("W-4")["checks_failed"] == ["W-4.a1"]


def test_check_wrong_that_makes_the_atom_pass_clears_the_list_and_build_wrong_keeps_it(replay_17e1, monkeypatch):
    run, _ = failing_menu(replay_17e1)
    run._turn_workflow_agent({"wid": "W-4"})
    assert run._wf("W-4")["checks_failed"] == ["W-4.a1"]
    run._wf("W-4")["atoms"][0].update(context=["charter"], constraints=["only the folder"], expected_output=[
        {"text": "menu.html exists", "kind": "file", "target": "menu.html"}], how={"kind": "AI", "agent": "Builder", "steps": "write menu.html"})
    real = run.call
    verdict = {"verdict": "BUILD_WRONG", "atom": "W-4.a1", "say": "@Coordination the build is wrong", "affordable": True}
    monkeypatch.setattr(run, "call", lambda fn, *a, **k: dict(verdict) if fn == "adaptation" else real(fn, *a, **k))
    run._adaptation_atom_failed({"wid": "W-4", "atoms": ["W-4.a1"], "attempt": 3})
    assert run._wf("W-4")["atoms"][0]["status"] == "escalated" and run._wf("W-4")["checks_failed"] == ["W-4.a1"]      # still listed
    run._wf("W-4")["atoms"][0]["status"] = "failed"
    verdict.update(verdict="CHECK_WRONG", verification=[MENU])

    def corrected_check_passes(w, attempt, *a, atoms=(), **k):      # code re-runs the corrected check on the same build: it passes now
        for x in atoms:
            x["status"] = "passed"
        return []
    monkeypatch.setattr(run, "_run_checks", corrected_check_passes)
    run._adaptation_atom_failed({"wid": "W-4", "atoms": ["W-4.a1"], "attempt": 3})
    assert run._wf("W-4")["atoms"][0]["status"] == "passed" and run._wf("W-4")["checks_failed"] == []
    assert stored(run, "W-4")["checks_failed"] == []      # the file agrees


# ---- the page tail (_build_workflow) and the file tail (_run_artifact)

def page_workflow(j2, run, wid="W-1", checks=()):
    j2.add_workflow_agent(wid)
    w = {"id": wid, "name": "Build the hero", "section": "hero", "status": "registered", "cost": 6, "charged": True, "cycle": 1,
         "envelope": {"money_limit": 6, "model_call_limit": 1, "retry_limit": 1}, "calls_used": 0, "retries_used": 0,
         "outputs": ["index.html"], "covers": [], "covers_text": [], "dependencies": [], "kind": "build",
         "atoms": [{"id": f"{wid}.a1", "goal": "a table", "verification": list(checks)}]}
    run.workflows.append(w)
    run._recalc_spent()
    return w


def test_the_page_tail_sets_it_too(j2, site_run):
    run = site_run
    run.goal, run.budget = {"statement": "x", "done_when": ["The page lists the files."]}, 100
    page_workflow(j2, run, checks=[{"type": "element-count", "target": "zzz-no-such-element", "expect": 1, "text": "one zzz element"}])
    run._turn_workflow_agent({"wid": "W-1"})
    w = run._wf("W-1")
    assert w["status"] == "done" and w["checks_failed"] == ["W-1.a1"], w
    assert says(run, "W-1")[-1]["text"].endswith(" [checks_failed: W-1.a1]")


def test_the_file_tail_sets_it_too(j2, site_run):
    run = site_run
    run.realization = True
    run.goal, run.budget = {"statement": "x", "done_when": ["The page lists the files."]}, 100
    page_workflow(j2, run, checks=[{"type": "grep-count", "target": "zzz-not-in-the-file", "expect": 1, "text": "the file names zzz", "file": "notes.md"}])
    w = run._wf("W-1")
    w["outputs"], w["kind"] = ["notes.md"], "decide"
    run._turn_workflow_agent({"wid": "W-1"})
    assert w["status"] == "done" and w["checks_failed"] == ["W-1.a1"], w
    assert says(run, "W-1")[-1]["text"].endswith(" [checks_failed: W-1.a1]")


# ---- the map, the studio, the publisher

def test_done_unchecked_follows_checks_failed():
    from sutra_app.engine import j2_map
    from sutra_app.engine.host.publisher import builder_status
    atoms = [{"id": "W-1.a1", "workflow": "W-1", "status": "closed"}]
    assert j2_map._unchecked(atoms, {"W-1"}) == []                                        # control: the atoms alone say nothing is wrong
    assert j2_map._unchecked(atoms, {"W-1"}, {"W-1"}) == ["W-1"]
    assert j2_map._unchecked(atoms, set(), {"W-1"}) == []                                 # only a workflow that is done
    assert j2_map._status(atoms, True, done={"W-1"}) == "filed"
    assert j2_map._status(atoms, True, done={"W-1"}, failed={"W-1"}) == "done_unchecked"
    assert builder_status("idle", "done", "closed", True) == "done_unchecked"
    assert builder_status("idle", "done", "closed") == "filed" and builder_status("idle", "done", "closed", False) == "filed"
    assert builder_status("idle", "failed", "closed", True) == "fault"                   # a worse state still wins
    from sutra_app.engine.host.publisher import checks_failed_of
    rows = [{"id": "W-1", "status": "done", "checks_failed": ["W-1.a1"]}, {"id": "W-2", "status": "done", "checks_failed": []},
            {"id": "W-3", "status": "running", "checks_failed": ["W-3.a1"]}, {"id": "W-4", "status": "done"}]
    assert checks_failed_of({"workflows": rows}) == {"W-1"} and checks_failed_of({}) == set()


def test_studio_part_carries_checks_failed_from_its_last_workflow():
    from sutra_app.engine import j2_studio
    rows = [{"id": "W-1", "name": "Build pulse", "section": "s", "status": "done", "checks_failed": ["W-1.a1"]},
            {"id": "W-2", "name": "Fix pulse", "section": "s", "status": "done", "revises": "W-1", "checks_failed": []},
            {"id": "W-3", "name": "Build more", "section": "t", "status": "done", "checks_failed": ["W-3.a1"]},
            {"id": "W-4", "name": "Build less", "section": "u", "status": "running", "checks_failed": ["W-4.a1"]}]
    parts = {p["sec"]: p for p in j2_studio.parts({"workflows": rows})}
    assert parts["s"]["checks_failed"] is False      # a later passing fix workflow in the same part clears the chip
    assert parts["t"]["checks_failed"] is True and parts["t"]["st"] == "done"
    assert parts["u"]["checks_failed"] is False      # only a done part


def test_the_flag_stays_out_of_what_the_agents_read(replay_17e1):
    run, _ = failing_menu(replay_17e1)
    run._turn_workflow_agent({"wid": "W-4"})
    assert run._wf("W-4")["checks_failed"]
    seen = json.loads(run.state("adaptation"))["workflows"]
    assert seen and all("checks_failed" not in w for w in seen)


# ---- review of 0.17.3: the order of the lines, and the activity list

def requesters_line_follows(run, wid):
    """The humans_only line of `wid` is the one right after the builder's own line (the last line of `wid`), never before it."""
    mine = [i for i, m in enumerate(run.chat) if m.get("who") == wid]
    note = [i for i, m in enumerate(run.chat) if m.get("humans_only") and m["text"].startswith(f"{wid} was built, but its checks failed")]
    assert mine and len(note) == 1, (mine, note)
    assert note[0] == mine[-1] + 1, (mine, note, [m["text"][:50] for m in run.chat[mine[-1] - 1:mine[-1] + 3]])


def test_the_requesters_line_comes_after_the_builders_own_line_in_the_folder_tail(replay_17e1):
    run, _ = failing_menu(replay_17e1)
    run._turn_workflow_agent({"wid": "W-4"})
    requesters_line_follows(run, "W-4")


def test_the_requesters_line_comes_after_the_builders_own_line_in_the_page_tail(j2, site_run):
    run = site_run
    run.goal, run.budget = {"statement": "x", "done_when": ["The page lists the files."]}, 100
    page_workflow(j2, run, checks=[{"type": "element-count", "target": "zzz-no-such-element", "expect": 1, "text": "one zzz element"}])
    run._turn_workflow_agent({"wid": "W-1"})
    requesters_line_follows(run, "W-1")


def test_the_requesters_line_comes_after_the_builders_own_line_in_the_file_tail(j2, site_run):
    run = site_run
    run.realization = True
    run.goal, run.budget = {"statement": "x", "done_when": ["The page lists the files."]}, 100
    page_workflow(j2, run, checks=[{"type": "grep-count", "target": "zzz-not-in-the-file", "expect": 1, "text": "the file names zzz", "file": "notes.md"}])
    w = run._wf("W-1")
    w["outputs"], w["kind"] = ["notes.md"], "decide"
    run._turn_workflow_agent({"wid": "W-1"})
    requesters_line_follows(run, "W-1")


def test_a_clean_build_posts_no_requesters_line(replay_17e1):
    run, add, fault, _ = replay_17e1
    fault["files"] = None
    add("W-2", "Build the page base")
    run._turn_workflow_agent({"wid": "W-2"})
    assert not [m for m in run.chat if m.get("humans_only") and "its checks failed" in m["text"]]


def stream_of(rows, chat):
    from sutra_app.engine import j2_studio
    return [x["text"] for x in j2_studio.stream({"workflows": rows, "chat": chat})]


def said(wid, i):
    return {"id": i, "who": wid, "t": "10:00", "text": f"@Coordination I built it. [checks_failed: {wid}.a1]"}


def test_the_activity_list_says_built_but_its_checks_failed_for_a_flagged_part_and_finished_for_a_clean_one():
    rows = [{"id": "W-1", "name": "Build the menu", "section": "a", "status": "done", "checks_failed": ["W-1.a1"]},
            {"id": "W-2", "name": "Build the hours", "section": "b", "status": "done", "checks_failed": []},
            {"id": "W-3", "name": "Build the map", "section": "c", "status": "done"}]
    got = stream_of(rows, [said("W-1", 1), said("W-2", 2), said("W-3", 3)])
    assert got == ["built the menu, but its checks failed.", "finished the hours.", "finished the map."], got


def test_a_fix_whose_checks_failed_is_rebuilt_not_fixed_in_the_activity_list():
    rows = [{"id": "W-1", "name": "Build the menu", "section": "a", "status": "done", "checks_failed": []},
            {"id": "W-2", "name": "Fix the menu", "section": "a", "status": "done", "revises": "W-1", "checks_failed": ["W-2.a1"]},
            {"id": "W-3", "name": "Fix the menu again", "section": "a", "status": "done", "revises": "W-1", "checks_failed": []}]
    got = stream_of(rows, [said("W-2", 1), said("W-3", 2)])
    assert got == ["rebuilt the menu, but its checks failed.", "fixed the menu."], got


def test_the_activity_list_reads_the_same_flag_as_the_part():
    """One rule: the line says "checks failed" exactly when the part would carry `checks_failed` (a done row with a list)."""
    from sutra_app.engine import j2_studio
    rows = [{"id": "W-1", "name": "Build the menu", "section": "a", "status": "done", "checks_failed": ["W-1.a1"]},
            {"id": "W-2", "name": "Build the hours", "section": "b", "status": "done", "awaiting_real_run": True}]
    snap = {"workflows": rows, "chat": [said("W-1", 1), said("W-2", 2)]}
    flagged = {p["sec"]: p["checks_failed"] for p in j2_studio.parts(snap)}
    lines = {x["id"]: "checks failed" in x["text"] for x in j2_studio.stream(snap)}
    assert flagged == {"a": True, "b": False} and lines == {1: True, 2: False}      # waiting for a real run is not "its checks failed"
