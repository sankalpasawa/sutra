"""D603 (P126), the two tests the third review of its fix round asked for and that were never written (the mutants survived): a run with no output chosen yet
asks for the `needs_real_data` flag too, and an item that D502's gate failed in this audit must not hide another item that is named open for the real data.
Made-up data only; mock mode, no network, no model."""
from test_engine_patches import FT, j2ft, mock_mode   # noqa: F401  (fixtures)
from test_engine_host import j2   # noqa: F401  (fixture)
from test_real_data_not_build import ITEMS, RUN, after_real_runs


def test_a_run_with_no_output_chosen_yet_is_told_to_say_needs_real_data_on_every_workflow(j2, tmp_path):
    """The planner may be asked before a type is chosen (nothing has set `out` yet): the rule is on its prompt then as it is on every form."""
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    assert run.out is None
    assert j2.REAL_DATA_PLAN_RULE in run.ATOM_RULES and '"needs_real_data": bool' in run.WF_FMT


def test_an_item_the_gate_of_d502_failed_does_not_hide_another_item_that_is_named_open(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    rows, findings = after_real_runs(run)
    findings.append({"item": 4, "needs_real_data": True})      # item 4 fails and Audit now says it needs real data, and no real run decides it
    rows[1].update({"pass": True, "verdict": "PASS"})          # item 2 passed on made-up data: D502's gate fails it
    flipped = run._real_data_gate(rows, findings)
    assert flipped == {2}
    assert run._real_data_open(rows, findings, flipped) == [ITEMS[3]], "item 2 keeps its remedy (a real run that checks it) and item 4 is still named open"
    assert run._real_data_open(rows, findings) == [ITEMS[1], ITEMS[3]], "with nothing flipped both are named"
