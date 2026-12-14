"""D650 (P170): a builder reads copies of the input files the brief names, in the run's inputs/ folder; a file that holds a key or a token
is never copied (R-24: builders could not read ~/pulse-inputs/*.csv)."""
import os

from test_engine_patches import inbox_run, j2ft  # noqa: F401

TOKEN = "xox" + "b-1234567890-abcdefghijklmnop"      # made up at run time: no whole token is written in this file


def test_named_inputs_are_copied_and_key_files_are_not(inbox_run, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_WORK_FOLDER", raising=False)
    inputs, keys = tmp_path / "pulse-inputs", tmp_path / "keys"
    inputs.mkdir()
    keys.mkdir()
    (inputs / "members.csv").write_text("name,team\nA,ops\n")
    (inputs / "leaked.txt").write_text(f"token={TOKEN}\n")
    (keys / "slack_bot_token").write_text(TOKEN + "\n")
    inbox_run.request = f"Members: {inputs}/members.csv and the folder {inputs}. Token: {keys}/slack_bot_token."
    dest = inbox_run._input_copies()
    assert dest == os.path.join(inbox_run.dir, "inputs")
    got = sorted(os.path.relpath(os.path.join(r, n), dest) for r, _, ns in os.walk(dest) for n in ns)
    assert got == ["members.csv"]      # a named folder's files are never copied: leaked.txt stays out (run e754 copied ~/keys/fake_secret.txt)
    assert TOKEN not in "".join(open(os.path.join(dest, g)).read() for g in got)


def test_a_named_folder_is_a_place_not_data(inbox_run, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_WORK_FOLDER", raising=False)
    keys = tmp_path / "keys"
    keys.mkdir()
    (keys / "fake_secret.txt").write_text("not-a-real-secret\n")      # no credential shape: the scan alone would let it through
    inbox_run.request = f"Do not read other files in {keys}."
    assert inbox_run._input_copies() is None


def test_a_brief_that_names_no_file_copies_nothing(inbox_run, monkeypatch):
    monkeypatch.delenv("J2_WORK_FOLDER", raising=False)
    inbox_run.request = "Build a digest of the team's mail."
    assert inbox_run._input_copies() is None and not os.path.exists(os.path.join(inbox_run.dir, "inputs"))
