"""D652 (P172, R-27): builders are told where a finished output folder lands in the team's working folder; the host's export
(engine/host/export.py, D428) copies it there when a run ends done. The engine copies nothing itself."""
import os

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def test_the_place_is_the_working_folder_under_the_output_folders_name(inbox_run, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_WORK_FOLDER", str(tmp_path / "Team"))
    assert inbox_run._work_copy_dest() == os.path.join(str(tmp_path / "Team"), os.path.basename(inbox_run._out_dir()))


def test_no_working_folder_names_no_place(inbox_run, monkeypatch):
    monkeypatch.delenv("J2_WORK_FOLDER", raising=False)
    assert inbox_run._work_copy_dest() is None
    assert not hasattr(inbox_run, "_copy_to_work_folder")      # the export (D428) is the one copy
