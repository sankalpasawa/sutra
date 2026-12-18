"""D765 / P257, found in run pulse-slack-28 (j2-20261218-113641-8a1a): the Requester's yes was asked for `python3 pulse_lite.py`, whose
script said it sends nothing without --send; the dry run said it would send 2 messages and the real run sent none. Audit's reading of
a dry run now sees the start of the script the command runs, and ONLY_THE_SEND holds only when the command sends as it stands. No model."""
import inspect
import os

from test_engine_patches import FT, j2ft  # noqa: F401


def test_the_dry_run_judge_is_told_to_check_the_command_sends(j2ft):
    line = j2ft.DRY_RUN_JUDGE_LINE
    assert "ONLY_THE_SEND is right only when that command sends as it stands" in line and line.endswith("\n")
    assert "DRY_RUN_JUDGE_LINE + self._script_head(rr) if dry" in inspect.getsource(j2ft.J2Run._judge_real_run)


def test_the_script_head_is_the_start_of_the_built_script_the_command_runs(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261218-200000-d765")
    out = tmp_path / "out"
    os.makedirs(out)
    (out / "app.py").write_text('"""usage: python3 app.py --send   (no flag: same as --dry-run)"""\n' + "x = 1\n" * 100)
    monkeypatch.setattr(run, "_out_dir", lambda: str(out))
    head = run._script_head({"command": ["python3", "app.py"]})
    assert head.startswith("THE START OF app.py") and "no flag: same as --dry-run" in head and head.count("x = 1") == 59
    assert run._script_head({"command": ["python3", "missing.py"]}) == ""
    assert run._script_head({"command": ["./run", "--send"]}) == "", "no built script is named"
