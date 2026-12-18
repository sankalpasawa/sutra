"""D754 / P248: the checklist and code's checks see a result's form (a file is there, a string appears, a test its builder wrote passes),
so a Pulse dry run that kept tender alerts as "waiting on us" and a digest with greetings for reasons passed. Every output's rubric now ends
with U-1, judged on the result in use against the Requester's own words; failing it fails the audit like any rubric item. No model."""
from test_engine_patches import FT, j2ft  # noqa: F401

from sutra_app.engine import j2_types


def test_every_output_type_ends_its_rubric_with_the_quality_item(j2ft):
    t = j2ft.j2_types      # the engine's own module: another test may have pointed the global one at its own types
    for name in t.names():
        rid, text = j2ft.output_def(name)["rubric"][-1]
        assert rid == t.QUALITY_ID and "Requester's own words" in text and "worst flaw" in text


def test_a_failed_quality_item_fails_the_audit_and_a_missing_one_is_blocked(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261218-140000-d754")
    rubric = (("D-1", "Every section does its job"), (j2_types.QUALITY_ID, j2_types.QUALITY_ITEM))
    rows = [{"id": "D-1", "verdict": "PASS", "evidence": "read it"},
            {"id": "U-1", "verdict": "NEEDS_REVISION", "evidence": "5 of the 14 listed threads are automated tender alerts"}]
    out = run._audit_rubric(rows, {}, rubric)
    assert [r["pass"] for r in out] == [True, False]
    missing = run._audit_rubric(rows[:1], {}, rubric)
    assert missing[1]["verdict"] == "BLOCKED_BY_EVIDENCE" and missing[1]["pass"] is False
