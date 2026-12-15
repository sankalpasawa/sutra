"""D660 (P179, R-31): a real run's judge reads the text files it created when the plan names no single result (run e754: the judge
saw only file names and passed a dry run that read no mailbox)."""
from sutra_app.engine import j2

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def _record(monkeypatch, folder, main=None):
    rec = {"folder": str(folder), "main_result": main,
           "files": {"created": [{"path": "output/run.json", "size": 60}, {"path": "data/db.bin", "size": 9},
                                 {"path": "output/digest.md", "size": 20}]}}
    monkeypatch.setattr(j2.j2_runout, "load", lambda run_dir, rid: rec)


def test_the_judge_sees_what_the_run_wrote(inbox_run, tmp_path, monkeypatch):
    (tmp_path / "output").mkdir()
    (tmp_path / "data").mkdir()
    (tmp_path / "output" / "run.json").write_text('{"gmail": [{"checked": false, "error": "BudgetStopped"}]}')
    (tmp_path / "output" / "digest.md").write_text("Not checked: all 5\n")
    (tmp_path / "data" / "db.bin").write_bytes(b"\0\1\2binary")
    _record(monkeypatch, tmp_path)
    text = inbox_run._created_texts({"id": "rr-W-1-1"}, {})
    assert "BudgetStopped" in text and "Not checked: all 5" in text and "db.bin" not in text
    assert text.index("digest.md") < text.index("run.json")      # smallest first


def test_nothing_more_when_there_is_a_main_result(inbox_run, tmp_path, monkeypatch):
    _record(monkeypatch, tmp_path, main={"path": "output/run.json"})
    assert inbox_run._created_texts({"id": "rr-W-1-1"}, {}) == ""
