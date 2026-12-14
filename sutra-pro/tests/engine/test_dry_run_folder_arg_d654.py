"""D654 (P174, R-30): a dry run's command names the copy of the real run's folder, not the folder itself (run e754: --home <the
folder> made the program write to the real folder, and the sandbox refused it)."""
import os

from sutra_app.engine.j2 import dry_run_arg

REAL, WORK = "/Users/x/Sutra Pro/Team/pulse_live", "/runs/r1/dry_run/W-1/work"


def test_the_folder_and_paths_inside_it_name_the_copy():
    assert dry_run_arg(REAL, REAL, WORK) == WORK
    assert dry_run_arg(REAL + "/state/db.sqlite", REAL, WORK) == WORK + "/state/db.sqlite"
    assert dry_run_arg("--home=" + REAL, REAL, WORK) == "--home=" + WORK


def test_every_other_argument_is_kept():
    for a in ("python3", "run_pulse.py", "--first-run", REAL + "_old", "/Users/x/keys/k.json", "--x=" + REAL + "2"):
        assert dry_run_arg(a, REAL, WORK) == a


def test_a_home_relative_folder_matches_its_expanded_form():
    assert dry_run_arg(os.path.expanduser("~/f/sub"), "~/f", WORK) == WORK + "/sub"
