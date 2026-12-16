"""D697 (P205, R-47): a planned real run's options are checked against its own program's --help before the Requester is asked to
approve reading real data. Run e3d7 planned --members and run 5fef planned --data-dir, which the built program did not take, and each
dry run failed at once with "unrecognized arguments"."""
import pytest

from sutra_app.engine import j2

PROGRAM = '''import argparse
p = argparse.ArgumentParser()
sub = p.add_subparsers(dest="cmd")
run = sub.add_parser("run")
run.add_argument("--dry-run", action="store_true")
run.add_argument("--state")
p.parse_args()
'''


@pytest.fixture
def built(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_SANDBOX", "0")          # a plain process, as a real run is without the sandbox: said outright, so a CI machine whose sandbox is on but not ready cannot refuse the launch and make the check read nothing
    (tmp_path / "pulse.py").write_text(PROGRAM)
    return tmp_path


def rr(folder, *args):
    return {"command": ["python3", "pulse.py", "run", *args], "folder": str(folder), "hosts": ["slack.com"]}      # as a plan names it


def test_an_option_the_program_does_not_take_is_named(built):
    assert j2.planned_options_unknown(str(built), rr(built, "--data-dir", "x", "--state=y")) == ["--data-dir"]


def test_a_command_whose_options_the_program_takes_passes(built):
    assert j2.planned_options_unknown(str(built), rr(built, "--state", "y")) == []


def test_a_program_with_no_help_checks_nothing(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_SANDBOX", "0")
    (tmp_path / "pulse.py").write_text("import sys; sys.exit(3)\n")
    assert j2.planned_options_unknown(str(tmp_path), rr(tmp_path, "--data-dir", "x")) == []
