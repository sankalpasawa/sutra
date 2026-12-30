"""The links that the Map's circles are drawn from (D896): each one stands in a record of the run, and what no record says is left out."""
import json

import pytest

from sutra_app.engine.map_links import links


def wf(wid, name, **o):
    return {"id": wid, "name": name, "status": "done", "purpose": f"{name}.", "stage": "build", "cycle": 1, "outputs": [], "atoms": [], **o}


def flow(wid, reads=()):
    return {"id": wid, "name": wid, "status": "done", "checks": {"passed": 1, "run": 1}, "reads": list(reads), "out": []}


@pytest.fixture
def run(tmp_path):
    def write(rows, made=(), plan=None, reads=None):
        (tmp_path / "workflows.json").write_text(json.dumps(rows), encoding="utf-8")
        (tmp_path / "workflow_artifacts.jsonl").write_text(
            "".join(json.dumps({"workflow": w, "file": f, "size": n, "time": "2026-05-12T14:00:00"}) + "\n" for w, f, n in made), encoding="utf-8")
        if plan is not None:
            (tmp_path / "realization.json").write_text(json.dumps(plan), encoding="utf-8")
        m = links(str(tmp_path), {"schema": "map/1", "workflows": [flow(r["id"], (reads or {}).get(r["id"], ())) for r in rows]})
        return m, {w["id"]: w for w in m["workflows"]}
    return write


def test_a_workflow_has_the_files_it_wrote_each_once_as_last_written(run):
    _, by = run([wf("W-1", "judge"), wf("W-2", "sender")], [("W-1", "app/judge.py", 10), ("W-1", "app/judge.py", 25), ("W-2", "app\\send.py", 7)])
    assert by["W-1"]["files"] == [{"path": "app/judge.py", "size": 25, "t": "2026-05-12T14:00:00"}]
    assert [f["path"] for f in by["W-2"]["files"]] == ["app/send.py"]


def test_a_file_was_given_only_when_the_record_names_it(run):
    rows = [wf("W-1", "rules", outputs=["app/rules.md"]), wf("W-2", "judge", atoms=[{"context": ["charter item 3", "rules.md"]}]), wf("W-3", "sender", atoms=[{"context": ["charter item 4"]}])]
    _, by = run(rows, [("W-1", "app/rules.md", 5)], reads={"W-2": ["W-1"], "W-3": ["W-1"]})
    assert by["W-2"]["given"] == ["app/rules.md"]
    assert by["W-3"]["given"] == [] and by["W-3"]["reads"] == ["W-1"]      # it read W-1, and which file nobody wrote down


def test_a_name_that_fits_several_files_is_the_one_of_a_workflow_it_reads_else_none(run):
    rows = [wf("W-1", "a"), wf("W-2", "b"), wf("W-3", "reads b", atoms=[{"context": ["notes.md"]}]), wf("W-4", "reads both", atoms=[{"context": ["notes.md"]}])]
    _, by = run(rows, [("W-1", "a/notes.md", 1), ("W-2", "b/notes.md", 1)], reads={"W-3": ["W-2"], "W-4": ["W-1", "W-2"]})
    assert by["W-3"]["given"] == ["b/notes.md"]
    assert by["W-4"]["given"] == []


def test_a_workflow_is_not_given_its_own_file(run):
    _, by = run([wf("W-1", "a", atoms=[{"context": ["a.py"]}])], [("W-1", "a.py", 1)])
    assert by["W-1"]["given"] == []


def test_versions_and_fixes_name_a_workflow_of_the_run_or_nothing(run):
    _, by = run([wf("W-1", "judge", status="superseded", superseded_by="W-3"), wf("W-2", "guard"), wf("W-3", "judge", cycle=2), wf("W-4", "guard", revises="W-2", cycle=2), wf("W-5", "x", revises="W-99")])
    assert (by["W-1"]["later"], by["W-3"]["later"], by["W-4"]["revises"], by["W-5"]["revises"]) == ("W-3", None, "W-2", None)
    assert by["W-3"]["cycle"] == 2


def test_a_fix_the_engine_names_only_as_fix_of_and_a_real_run_that_a_later_one_took_over_are_told(run):
    _, by = run([wf("W-1", "sender"), wf("W-2", "fix", fix_of="W-1"), wf("W-3", "real run", status="failed", real_run_retired_by="W-5"),
                 wf("W-4", "real run", status="done", real_run_retired_by="W-5"), wf("W-5", "real run"), wf("W-6", "x", revises="W-99", fix_of="W-5")])
    assert (by["W-2"]["revises"], by["W-6"]["revises"]) == ("W-1", "W-5")
    assert [by[w]["later"] for w in ("W-3", "W-4", "W-5")] == ["W-5", None, None]


def test_a_built_workflow_that_waits_for_its_run_with_real_data_says_so(run):
    _, w = run([wf("W-1", "A", awaiting_real_run=True), wf("W-2", "B", awaiting_real_run=False), wf("W-3", "C"), wf("W-4", "D", status="failed", awaiting_real_run=True)])
    assert {k: v["awaiting_real_run"] for k, v in w.items()} == {"W-1": True, "W-2": False, "W-3": False, "W-4": False}


def test_a_workflow_that_nobody_ever_began_is_unbuilt_and_one_whose_builder_gave_up_failed(run):
    _, by = run([wf("W-1", "a", status="failed", failure=["parked", "its builder could not do it"], charged=True, calls_used=3), wf("W-2", "b", status="failed", failure=["parked", "it needs a"]),
                 wf("W-3", "c", status="failed", failure=["no_build", "nothing"]), wf("W-4", "d", status="failed"), wf("W-5", "e", failure=["parked", "it needed a"])])
    assert [by[f"W-{n}"]["unbuilt"] for n in range(1, 6)] == [False, True, False, False, False]


CUT = "- your last call was stopped before it finished: "


@pytest.mark.parametrize("words", ["the model port was closed", "the model router was closed", "the turn was stopped", "the turn was stopped before it started",
                                   "the turn was stopped before its process started", "the call was abandoned before it finished", "stopped"])
def test_a_workflow_that_the_stop_of_the_run_cut_off_did_not_fail(run, words):
    _, by = run([wf("W-1", "a", status="failed", failure=["no_build", CUT + words]), wf("W-2", "b", status="failed", failure=["no_build", CUT + "claude took longer than 900 s"]),
                 wf("W-3", "c", status="failed", failure=["no_build", "- no file was written"]), wf("W-4", "d", status="failed", failure=["outside_write", ["x.py"]]), wf("W-5", "e", failure=["no_build", CUT + words])])
    assert [by[f"W-{n}"]["stopped"] for n in range(1, 6)] == [True, False, False, False, False]


@pytest.mark.parametrize("words", ["Claude did not answer within 600 s: it sent no output for that long, so it was stopped", "Claude stopped", "the connection was closed"])
def test_a_call_that_fell_silent_or_broke_did_fail_although_its_words_sound_like_a_stop(run, words):
    _, by = run([wf("W-1", "a", status="failed", covers=[1], failure=["no_build", CUT + words]), wf("W-2", "b", covers=[1], cycle=2)])
    assert (by["W-1"]["stopped"], by["W-1"]["not_needed"], by["W-1"]["later"]) == (False, False, None)


def test_nothing_is_left_of_what_was_cut_off_when_one_took_it_on_or_several_built_all_of_it(run):
    cut = lambda wid, *covers: wf(wid, wid, covers=list(covers), status="failed", failure=["no_build", CUT + "stopped"])
    _, by = run([cut("W-1", 1, 2), cut("W-2", 3), cut("W-3", 4, 5), cut("W-4"), wf("W-5", "beside", covers=[5]), wf("W-6", "x", covers=[1], cycle=2), wf("W-7", "y", covers=[2, 4], cycle=2),
                 wf("W-8", "z", covers=[3], cycle=2, status="running")])
    assert {k: (v["not_needed"], v["later"]) for k, v in by.items() if v["stopped"]} == {"W-1": (True, None), "W-2": (True, "W-8"), "W-3": (False, None), "W-4": (False, None)}


def test_nothing_is_left_of_what_was_cut_off_once_the_run_has_ended_with_nothing_open(tmp_path):
    (tmp_path / "workflows.json").write_text(json.dumps([wf("W-1", "a", status="failed", covers=[1], failure=["no_build", CUT + "stopped"])]), encoding="utf-8")
    says = lambda state: links(str(tmp_path), {"schema": "map/1", "status": {"state": state}, "workflows": [flow("W-1")]})["workflows"][0]["not_needed"]
    assert [says(s) for s in ("Done", "Done with open items", "Stopped")] == [True, False, False]


def test_what_was_cut_off_names_the_workflow_that_did_its_work_when_the_run_went_on(run):
    cut = {"status": "failed", "failure": ["no_build", CUT + "the model port was closed"]}
    _, by = run([wf("W-1", "a", covers=[3], **cut), wf("W-2", "beside it", covers=[3]), wf("W-3", "b", covers=[1, 2], **cut), wf("W-4", "c", covers=[], **cut),
                 wf("W-5", "the change", covers=[1, 3], cycle=2), wf("W-6", "again", covers=[3], cycle=3), wf("W-7", "did fail", covers=[3], status="failed", failure=["no_build", "nothing"])])
    assert {k: v["later"] for k, v in by.items() if v["later"]} == {"W-1": "W-5"}


def test_a_workflow_names_the_files_of_its_plan_before_it_begins(run):
    _, w = run([wf("W-1", "A", outputs=["src\\a.ts", "src/a.ts", "a short report"], status="registered"), wf("W-2", "B", outputs=["b.md"])], made=[("W-2", "b.md", 5)])
    assert {k: v["plans"] for k, v in w.items()} == {"W-1": ["src/a.ts"], "W-2": ["b.md"]}
    assert w["W-1"]["files"] == []


def test_the_pieces_of_a_cut_are_a_group_and_a_workflow_kept_whole_is_none(run):
    rows = [wf("W-1", "wording"), wf("W-2", "email"), wf("W-3", "message"), wf("W-4", "send"), wf("W-5", "wording", revises="W-1", cycle=2)]
    plan = {"rounds": [{"round": 0, "changes": [{"workflow": "message", "remedy": "opened, 5 checkable parts: cut (R8)", "pieces": ["wording", "email", "message"]},
                                                {"workflow": "send", "remedy": "opened, 4 checkable parts: kept whole: one result", "pieces": ["send"]}]}, {"round": 1, "changes": None}]}
    m, _ = run(rows, plan=plan)
    assert m["groups"] == [{"id": "in:W-3", "name": "message", "workflow": "W-3", "holds": ["W-1", "W-2", "W-3"]}]


def test_an_old_run_shows_the_planned_files_that_exist_and_nothing_outside_its_folder(run, tmp_path):
    (tmp_path / "site").mkdir()
    (tmp_path / "site" / "index.html").write_text("page", encoding="utf-8")
    (tmp_path.parent / "secret.txt").write_text("no", encoding="utf-8")
    _, by = run([wf("W-1", "page", outputs=["site/index.html", "site/missing.css", "../secret.txt"])])
    assert by["W-1"]["files"] == [{"path": "site/index.html", "size": 4, "t": None}]


def test_a_file_belongs_to_the_workflow_that_noted_it_and_one_that_never_began_has_none(run, tmp_path):
    for name in ("rules.md", "draft.md"):
        (tmp_path / name).write_text("text", encoding="utf-8")
    both = ["rules.md", "draft.md"]
    rows = [wf("W-1", "rules", calls_used=2), wf("W-2", "replaced", status="superseded", calls_used=0, outputs=both),
            wf("W-3", "at work", status="running", calls_used=1, outputs=both), wf("W-4", "by the engine", calls_used=0, outputs=both)]
    _, by = run(rows, [("W-1", "rules.md", 4)])
    assert {w: [f["path"] for f in by[w]["files"]] for w in by} == {"W-1": ["rules.md"], "W-2": [], "W-3": ["draft.md"], "W-4": ["draft.md"]}
    assert by["W-2"]["plans"] == both


def test_a_line_that_is_still_being_written_hides_no_other_file(run, tmp_path):
    run([wf("W-1", "a")], [("W-1", "a.py", 3)])
    with open(tmp_path / "workflow_artifacts.jsonl", "a", encoding="utf-8") as f:
        f.write('{"workflow": "W-1", "file": "b')
    m = links(str(tmp_path), {"workflows": [flow("W-1")]})
    assert [f["path"] for f in m["workflows"][0]["files"]] == ["a.py"]


def test_a_line_that_ends_inside_of_a_letter_hides_no_other_file(run, tmp_path):
    run([wf("W-1", "a")], [("W-1", "a.py", 3)])
    with open(tmp_path / "workflow_artifacts.jsonl", "ab") as f:
        f.write('{"workflow": "W-1", "file": "R\u00e9'.encode()[:-1])
    m = links(str(tmp_path), {"workflows": [flow("W-1")]})
    assert [f["path"] for f in m["workflows"][0]["files"]] == ["a.py"]


def test_a_workflow_says_what_it_takes_care_of_and_how_it_is_made(run):
    _, by = run([wf("W-1", "reader", covers_text=["Every  mail is read", "Once"], atoms=[{"how": {"kind": "llm"}}, {"how": {"steps": ["Write it.", "Test it."]}}]), wf("W-2", "x", covers_text=["y" * 700])])
    assert (by["W-1"]["covers"], by["W-1"]["method"]) == (["Every mail is read", "Once"], "Write it. Test it.")
    assert len(by["W-2"]["covers"][0]) == 600 and by["W-2"]["method"] == ""


def test_a_workflow_that_has_not_begun_names_every_file_that_it_will_make(run):
    _, by = run([wf("W-1", "a", status="registered", outputs=["app\\rules.md", "app/test.py"]), wf("W-2", "b")])
    assert (by["W-1"]["plans"], by["W-1"]["files"], by["W-2"]["plans"]) == (["app/rules.md", "app/test.py"], [], [])


def test_a_team_without_a_run_has_no_groups():
    assert links(None, {"schema": "map/1", "workflows": []}) == {"schema": "map/1", "workflows": [], "groups": []}
