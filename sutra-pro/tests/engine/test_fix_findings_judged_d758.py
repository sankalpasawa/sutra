"""D758 / P251: a fix workflow's builder is given the Audit findings it fixes (findings_to_fix), but the plan judge was not, and its I1
counted only the charter and inputs_from. In run pulse-slack-27 the classifier fix scored 0.60: "the builder cannot see F-4, F-19, U-1".
The judge now reads the same findings in the spec it scores, and I1 counts them. No model."""
import inspect

from test_engine_patches import FT, j2ft  # noqa: F401

from sutra_app.engine import j2_realization


def test_the_judge_reads_the_findings_the_builder_is_given(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261218-170000-d758")
    run.audits = [{"results": [{"id": "F-4", "verdict": "PASS", "note": "older"}, {"id": "F-9", "verdict": "PASS"}]},      # oldest first
                  {"results": [{"id": "F-4", "criterion": "item 5", "verdict": "NEEDS_REVISION", "severity": "major",
                                "note": "bid notices from dailybids@ are listed as waiting", "extra": "dropped"}]}]
    got = run._fix_findings({"fixes": ["F-4", "F-7"]})
    assert got == [{"id": "F-4", "criterion": "item 5", "verdict": "NEEDS_REVISION", "severity": "major",
                    "note": "bid notices from dailybids@ are listed as waiting"}], "the latest of each, only those it fixes"
    assert run._fix_findings({}) == [] and run._fix_findings(None) == []
    src = inspect.getsource(j2ft.J2Run)
    assert '"findings_to_fix": found,' in src, "the builder's state uses the same findings"
    assert 'spec["findings_to_fix"] = found' in src, "and so does the spec the judge scores"


def test_i1_counts_the_findings_a_fix_carries():
    i1 = next(t for i, _, _, t in j2_realization.QUESTIONS if i == "I1")
    assert "in the Audit findings it lists in findings_to_fix (its builder is given each in full)" in i1
