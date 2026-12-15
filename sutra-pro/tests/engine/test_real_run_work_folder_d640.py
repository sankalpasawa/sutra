"""D640 (P161): a real run may use the team's working folder or a new folder inside it; code makes the folder, and the planner is
told where it is. Run j2-20261214-061735-8948: the planner was never told the working folder, guessed
".../Slack_Pulse_16/pulse_app", and the validator refused build_runner as "not an existing folder", although the working folder
".../Slack_Pulse_16" existed and would have passed."""
import os
import sys

from sutra_app.engine import j2


def _rr(folder):
    return {"command": [sys.executable, "run.py"], "folder": folder, "reads": [], "why": "the first real run"}


def test_p161_a_new_folder_inside_the_working_folder_is_accepted_and_made(tmp_path, monkeypatch):
    work = tmp_path / "Team_Work"
    work.mkdir()
    monkeypatch.setenv("J2_WORK_FOLDER", str(work))
    new = work / "pulse_app"
    assert j2.real_run_problems(_rr(str(new)), "", [sys.executable], str(tmp_path / "run")) == []
    assert not new.exists()                                    # checking makes nothing
    j2.make_work_folder(str(new))
    assert new.is_dir() and os.listdir(new) == []


def test_p161_a_missing_folder_elsewhere_is_refused_and_the_refusal_names_the_working_folder(tmp_path, monkeypatch):
    work = tmp_path / "Team_Work"
    work.mkdir()
    monkeypatch.setenv("J2_WORK_FOLDER", str(work))
    elsewhere = tmp_path / "elsewhere" / "out"
    problems = j2.real_run_problems(_rr(str(elsewhere)), j2.squash(str(elsewhere)), [sys.executable], str(tmp_path / "run"))
    assert any("is not an existing folder" in p and str(work) in p for p in problems)
    j2.make_work_folder(str(elsewhere))
    assert not elsewhere.exists()                              # only a folder inside the working folder is made


def test_p161_the_planner_is_told_the_working_folder(monkeypatch, tmp_path):
    monkeypatch.setenv("J2_WORK_FOLDER", str(tmp_path))
    assert str(tmp_path) in j2.work_folder_rule()
    monkeypatch.delenv("J2_WORK_FOLDER")
    assert j2.work_folder_rule() == "" and j2.work_folder_hint() == ""


def test_p161_the_run_folder_itself_stays_refused(tmp_path, monkeypatch):
    run_dir = tmp_path / "run"
    (run_dir / "pulse_app").mkdir(parents=True)
    monkeypatch.setenv("J2_WORK_FOLDER", str(tmp_path))
    problems = j2.real_run_problems(_rr(str(run_dir / "pulse_app")), "", [sys.executable], str(run_dir))
    assert any("may not be" in p for p in problems)
