"""D671 (P187, R-39): run j2-20261214-154559-ad04's planner named the real run's program by where the finished folder is copied
("<working folder>/pulse_app/pulse.py") and read that folder too; the validator refused both. The working-folder rule says
the program is named by its path inside the run's output folder."""
from sutra_app.engine import j2


def test_the_rule_names_the_program_inside_the_output_folder(monkeypatch):
    monkeypatch.setenv("J2_WORK_FOLDER", "/Users/x/Documents/Team")
    rule = j2.work_folder_rule()
    assert "name its files by their path inside that folder" in rule and "only copied afterwards" in rule


def test_no_working_folder_no_rule(monkeypatch):
    monkeypatch.delenv("J2_WORK_FOLDER", raising=False)
    assert j2.work_folder_rule() == ""
