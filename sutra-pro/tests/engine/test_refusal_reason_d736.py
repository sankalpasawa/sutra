"""D736 (P233), R-87: run comet-herderr (j2-20261217-052246-c61b) wrote "wait 300" (milliseconds) in a behaviour check; code reads
seconds, at most 3, and refused it twice with only the list of check types, so the model repeated it and the owner was asked. A
refused check now goes back with code's own reason."""
from test_engine_patches import fresh_j2


def test_a_refused_steps_check_names_codes_own_reason(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        bad = {"type": "behavior-steps", "target": ["click #start-btn", "press ArrowRight", "wait 300", "expect-changed #ship-pos"]}
        assert not j2.target_ok(bad)
        assert j2.check_refusal(bad) == "step 'wait 300': wait is at most 3 seconds"
        assert j2.check_refusal({**bad, "target": ["click #start-btn", "wait 0.4", "expect-changed #ship-pos"]}) == ""
        assert j2.check_refusal({"type": "grep-count", "target": ""}) == ""      # no reason of its own: the type list is sent


def test_every_broken_step_is_named_not_only_the_first(tmp_path):      # D741 (P238), R-92: run 1551 fixed the wait, kept the next error
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        why = j2.check_refusal({"type": "behavior-steps", "target": ["click #start-btn", "wait 200", "expect-visible #score", "expect-number #score"]})
        assert "wait is at most 3 seconds" in why and "expect-number takes a selector and a value" in why


def test_the_resend_carries_the_reason(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        src = open(j2.__file__, encoding="utf-8").read()
        assert 'bad[c] = check_refusal(k)' in src and 'f"item {self._no(c)}: {bad[c]}" if bad.get(c)' in src
        assert src.count("def target_problem(") == 1      # the selector checker it once shadowed is untouched
