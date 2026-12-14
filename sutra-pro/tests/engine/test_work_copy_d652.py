"""D652 (P172, R-27): a run that ended done copies its output folder into the team's working folder; the owner's
working folders stayed empty (Pulse 13 to 17)."""
import os

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def test_the_output_folder_is_copied_into_the_working_folder(inbox_run, tmp_path, monkeypatch):
    work = tmp_path / "Team"
    work.mkdir()
    (work / "mine.txt").write_text("the owner's own file\n")
    monkeypatch.setenv("J2_WORK_FOLDER", str(work))
    src = inbox_run._out_dir()
    os.makedirs(os.path.join(src, "sub"), exist_ok=True)
    with open(os.path.join(src, "sub", "app.py"), "w") as f:
        f.write("print('hi')\n")
    dest = inbox_run._copy_to_work_folder()
    assert dest == os.path.join(str(work), os.path.basename(src))
    assert open(os.path.join(dest, "sub", "app.py")).read() == "print('hi')\n"
    assert (work / "mine.txt").read_text() == "the owner's own file\n"      # nothing of the owner's is removed


def test_no_working_folder_copies_nothing(inbox_run, monkeypatch):
    monkeypatch.delenv("J2_WORK_FOLDER", raising=False)
    os.makedirs(inbox_run._out_dir(), exist_ok=True)
    assert inbox_run._work_copy_dest() is None and inbox_run._copy_to_work_folder() is None
