"""D602 (P125, SUT-62): how much of a folder or a document Audit is sent follows the room of the models the call may run on.
`audit_window.audit_input_limit` is pure: the numbers below are worked by hand from `connectors/budget.py`
(budget_chars = (window - 32,000) * 0.90 * 3.0). Made-up data only; no network, no model."""
import pytest

from sutra_app.connectors import budget
from sutra_app.engine import audit_window as W

FLOOR = 150_000


@pytest.mark.parametrize("models, want", [
    ([("claude", "haiku")], 303_600),                 # budget 453,600 less the 150,000 reserve
    ([("claude", "sonnet")], 600_000),                # budget 2,613,600: the ceiling
    ([("claude", "opus")], 600_000),
    ([("claude", "claude-opus-4-8")], 600_000),
    ([("codex", "gpt-5.6-luna")], 461_280),           # codex's own window, 258,400: budget 611,280
    ([("claude", "a-model-nobody-listed")], 303_600),  # the floor window (Haiku's) is assumed
    ([], 303_600),                                    # no model known: the same
])
def test_audit_window_limit_by_model(models, want):
    assert W.audit_input_limit(models, FLOOR) == want


@pytest.mark.parametrize("floor", [FLOOR, 99])
def test_audit_window_no_model_is_the_floor(floor):
    assert W.audit_input_limit(None, floor) == floor      # mock mode, or no port at all


def test_audit_window_takes_the_smallest_window():
    both = [("claude", "sonnet"), ("codex", "gpt-5.6-luna")]
    assert W.audit_input_limit(both, FLOOR) == 461_280      # a fallback sends the same prompt to the smaller window
    assert W.audit_input_limit(both[::-1], FLOOR) == 461_280
    assert W.audit_input_limit([("claude", "sonnet"), ("claude", "haiku")], FLOOR) == 303_600


def test_audit_window_never_below_the_floor_and_always_fits():
    assert W.audit_input_limit([("claude", "haiku")], 700_000) == 700_000      # the floor wins over the model's room
    pairs = [(p, m) for p, models in budget.WINDOWS.items() for m in models] + [("codex", "x"), ("claude", "")]
    for p, m in pairs:
        limit = W.audit_input_limit([(p, m)], FLOOR)
        assert FLOOR <= limit <= W.AUDIT_CEILING
        assert limit + W.AUDIT_REST_RESERVE <= budget.for_target(p, m)["budget_chars"]      # the rest of the prompt still fits the window


def test_audit_window_the_constants_are_the_decided_ones():
    assert (W.AUDIT_REST_RESERVE, W.AUDIT_CEILING) == (150_000, 600_000)
