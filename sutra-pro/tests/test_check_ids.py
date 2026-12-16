"""scripts/check_ids.py (improvement 11): a number this branch added that the other branch also uses with another title is a clash; a
number both had at the merge base, or the same entry on both, is not."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("check_ids", Path(__file__).resolve().parent.parent / "scripts" / "check_ids.py")
check_ids = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check_ids)


def test_a_clash_is_a_new_number_here_that_the_other_branch_uses_for_something_else():
    old = {"D680": "old"}
    mine = {"D680": "old", "D681": "resume", "D682": "same on both"}
    theirs = {"D680": "old", "D681": "installer", "D682": "same on both"}
    assert check_ids.clashes(mine, old, theirs) == [("D681", "resume", "installer")]
    assert check_ids.next_free(mine, theirs) == 683


def test_the_patterns_read_a_decision_heading_and_a_patch_block():
    assert check_ids.ids("## D697 — A planned real run's options\n", check_ids.D_RE) == {"D697": "A planned real run's options"}
    assert check_ids.ids("P205_EDITS = (      # D697: options checked\n", check_ids.P_RE) == {"P205": "D697: options checked"}
