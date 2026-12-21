"""D461: a run that stopped (artifacts.json written) and was resumed lists the deliverables it built after that file. D785: the deliverable
is the folder the run declared (a page of a run saved before D780 is no deliverable any more: such a run lists its files)."""
import json
import os

from sutra_app.engine import j2_artifacts as A


def _run(d):
    open(os.path.join(d, "goal.json"), "w", encoding="utf-8").write("{}")
    open(os.path.join(d, "summary.json"), "w", encoding="utf-8").write(json.dumps({"output_type": "field_notes"}))      # the name it declared


def test_a_resumed_run_lists_deliverables_built_after_artifacts_json(tmp_path):
    d = str(tmp_path)
    _run(d)
    A.write(d)                                                     # the run stopped here: the saved list has its records only
    assert [r["file"] for r in json.load(open(os.path.join(d, "artifacts.json"), encoding="utf-8"))["rows"]] == ["goal.json", "summary.json"]
    os.makedirs(os.path.join(d, "field_notes"))
    open(os.path.join(d, "field_notes", "guide.md"), "w", encoding="utf-8").write("# Guide\n")      # the resumed run writes its folder
    lst = A.listing(d)
    assert [(r["file"], r["saved"]) for r in lst["deliverables"]] == [("field_notes/guide.md", False)]
    assert [(r["file"], r["saved"]) for r in lst["records"]] == [("goal.json", True), ("summary.json", True)]
    assert A.served(d, "field_notes/guide.md")                              # and the Files pane can open it
    A.write(d)                                                     # the run ends: the saved list has it, once
    assert [(r["file"], r["saved"]) for r in A.listing(d)["deliverables"]] == [("field_notes/guide.md", True)]


def test_a_finished_run_lists_its_saved_rows_only_once(tmp_path):
    d = str(tmp_path)
    _run(d)
    os.makedirs(os.path.join(d, "field_notes"))
    open(os.path.join(d, "field_notes", "guide.md"), "w", encoding="utf-8").write("# Guide\n")
    A.write(d)
    assert [(r["file"], r["saved"]) for r in A.listing(d)["deliverables"]] == [("field_notes/guide.md", True)]
