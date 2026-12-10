"""D461: a run that stopped (artifacts.json written) and was resumed lists the deliverables it built after that file."""
import json
import os

from sutra_app.engine import j2_artifacts as A


def test_a_resumed_run_lists_deliverables_built_after_artifacts_json(tmp_path):
    d = str(tmp_path)
    open(os.path.join(d, "goal.json"), "w", encoding="utf-8").write("{}")
    A.write(d)                                                     # the run stopped here: the saved list has the charter only
    assert [r["file"] for r in json.load(open(os.path.join(d, "artifacts.json"), encoding="utf-8"))["rows"]] == ["goal.json"]
    os.makedirs(os.path.join(d, "site"))
    open(os.path.join(d, "site", "index.html"), "w", encoding="utf-8").write("<html></html>\n")      # the resumed run writes its page
    lst = A.listing(d)
    assert [(r["file"], r["saved"]) for r in lst["deliverables"]] == [("site/index.html", False)]
    assert [(r["file"], r["saved"]) for r in lst["records"]] == [("goal.json", True)]
    assert A.served(d, "site/index.html")                                   # and the Files pane can open it
    A.write(d)                                                     # the run ends: the saved list has it, once
    assert [(r["file"], r["saved"]) for r in A.listing(d)["deliverables"]] == [("site/index.html", True)]


def test_a_finished_run_lists_its_saved_rows_only_once(tmp_path):
    d = str(tmp_path)
    os.makedirs(os.path.join(d, "site"))
    open(os.path.join(d, "site", "index.html"), "w", encoding="utf-8").write("<html></html>\n")
    A.write(d)
    assert [(r["file"], r["saved"]) for r in A.listing(d)["deliverables"]] == [("site/index.html", True)]
