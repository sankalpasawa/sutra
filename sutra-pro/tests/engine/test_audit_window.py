"""D602 (P125, SUT-62): how much of a folder or a document Audit is sent follows the room of the models the call may run on.
`audit_window.audit_input_limit` is pure: the numbers below are worked by hand from `connectors/budget.py`
(room = (window - 32,000) * 0.90 * chars per token; ceiling = the smallest window, 200,000 tokens, at the same chars per token).
Nothing in it is a literal of its own: the rest of the prompt, the characters per token and the window come in. Made-up data only."""
import inspect
import re

import pytest

from sutra_app.connectors import budget
from sutra_app.engine import audit_window as W

FLOOR = 150_000
HAIKU_ROOM = 453_600          # (200,000 - 32,000) * 0.9 * 3.0
CODEX_ROOM = 611_280          # (258,400 - 32,000) * 0.9 * 3.0
CEILING = 600_000             # 200,000 * 3.0


def row(prompt, tokens, **more):
    return {"chars": {"prompt": prompt}, "tokens": {"input": tokens, "output": 10}, **more}


@pytest.mark.parametrize("models, want", [
    ([("claude", "haiku")], HAIKU_ROOM),                  # no rest: the whole room
    ([("claude", "sonnet")], CEILING),                    # a room of 2,613,600, cut at the ceiling
    ([("claude", "opus")], CEILING),
    ([("claude", "claude-opus-4-8")], CEILING),
    ([("codex", "gpt-5.6-luna")], CEILING),               # codex's declared window, 258,400: room 611,280, over the ceiling
    ([("claude", "a-model-nobody-listed")], HAIKU_ROOM),  # the smallest window the table lists is assumed
    ([], HAIKU_ROOM),                                     # no model known: the same
])
def test_audit_window_limit_by_model(models, want):
    assert W.audit_input_limit(models, FLOOR) == want


@pytest.mark.parametrize("floor", [FLOOR, 99])
def test_audit_window_no_model_is_the_floor(floor):
    assert W.audit_input_limit(None, floor) == floor      # mock mode, or no port at all


def test_audit_window_takes_the_smallest_window():
    both = [("claude", "sonnet"), ("claude", "haiku")]
    assert W.audit_input_limit(both, FLOOR) == HAIKU_ROOM      # a fallback sends the same prompt to the smaller window
    assert W.audit_input_limit(both[::-1], FLOOR) == HAIKU_ROOM
    assert W.audit_input_limit([("claude", "sonnet"), ("codex", "gpt-5.6-luna")], FLOOR) == CEILING


# ---- the rest of the prompt is measured, not reserved ---------------------------------------------------------------------

@pytest.mark.parametrize("rest, want", [(0, HAIKU_ROOM), (20_000, HAIKU_ROOM - 20_000), (300_000, HAIKU_ROOM - 300_000),
                                        (400_000, FLOOR)])      # the rest takes all but the floor: the floor is still sent
def test_audit_window_the_rest_of_the_prompt_is_taken_out_of_the_room(rest, want):
    assert W.audit_input_limit([("claude", "haiku")], FLOOR, rest=rest) == want


def test_audit_window_a_small_rest_gives_a_small_project_more_than_a_large_one():
    small, large = (W.audit_input_limit([("claude", "haiku")], FLOOR, rest=r) for r in (5_000, 250_000))
    assert (small, large) == (HAIKU_ROOM - 5_000, HAIKU_ROOM - 250_000) and small - large == 245_000


def test_audit_window_the_rest_never_takes_the_ceiling_down_when_the_room_is_wide():
    assert W.audit_input_limit([("claude", "sonnet")], FLOOR, rest=1_000_000) == CEILING      # 2,613,600 - 1,000,000 is over the ceiling


@pytest.mark.parametrize("rest", [-5, None, 0])
def test_audit_window_an_odd_rest_counts_as_none(rest):
    assert W.audit_input_limit([("claude", "haiku")], FLOOR, rest=rest or 0) == HAIKU_ROOM


# ---- the ceiling is derived, not a second number --------------------------------------------------------------------------

def test_audit_window_has_no_constant_of_its_own():
    assert not [n for n in vars(W) if n.isupper()]      # no AUDIT_REST_RESERVE, no AUDIT_CEILING
    source = inspect.getsource(W)
    code = "\n".join(line.split("#")[0] for line in source.split('"""')[0::2])      # outside the docstrings and the comments
    assert not re.findall(r"\b\d[\d_]{3,}\b", code)      # no number of four digits or more


def test_audit_window_the_ceiling_is_the_smallest_window_at_the_runs_ratio():
    assert W.audit_input_limit([("claude", "sonnet")], FLOOR) == int(budget.FLOOR_WINDOW * budget.CHARS_PER_TOKEN)
    rows = [row(2_000, 1_000)]      # 2.0 characters a token
    assert W.audit_input_limit([("claude", "sonnet")], FLOOR, rows=rows) == int(budget.FLOOR_WINDOW * 2.0)


# ---- characters per token come from the run's own priced calls ------------------------------------------------------------

def test_audit_window_chars_per_token_is_declared_when_the_run_has_nothing_priced():
    for rows in (None, [], [{"chars": {"prompt": 900}, "tokens": None}], [{"tokens": {"input": 5}}], ["x", 3, None]):
        assert W.chars_per_token(rows) == budget.CHARS_PER_TOKEN


def test_audit_window_chars_per_token_is_measured_and_never_above_the_declared_one():
    assert W.chars_per_token([row(3_000, 1_500), row(1_000, 500)]) == 2.0      # sums, not a mean of ratios
    assert W.chars_per_token([row(12_000, 1_000)]) == budget.CHARS_PER_TOKEN      # 12.0 measured: the declared 3.0 stays the cap
    assert W.chars_per_token([row(1_000, 2_000)]) == 0.5


def test_audit_window_chars_per_token_leaves_out_a_call_that_ran_tools():
    builder = row(1_000, 50_000, tools={"calls": []})      # its tokens are every turn's, not one prompt's
    assert W.chars_per_token([builder, row(3_000, 1_500)]) == 2.0
    assert W.chars_per_token([builder]) == budget.CHARS_PER_TOKEN


def test_audit_window_a_denser_text_gets_fewer_characters():
    dense = [row(1_500, 1_000)]      # 1.5 characters a token (a script that tokenises badly)
    assert W.audit_input_limit([("claude", "haiku")], FLOOR, rows=dense) == 226_800      # 151,200 usable tokens * 1.5
    assert W.audit_input_limit([("claude", "haiku")], FLOOR, rows=dense, rest=50_000) == 176_800
    assert W.audit_input_limit([("claude", "haiku")], FLOOR) == HAIKU_ROOM


# ---- the window is the provider's own catalog first ----------------------------------------------------------------------

def catalog(listed):
    return lambda provider, model: listed.get((provider, model))


def test_audit_window_the_catalogs_window_wins_over_the_table():
    listed = catalog({("codex", "gpt-5.6-luna"): 100_000})      # the CLI says 100,000; the table says 258,400
    assert W.audit_input_limit([("codex", "gpt-5.6-luna")], FLOOR, window_of=listed) == 183_600      # (100,000 - 32,000) * 0.9 * 3.0
    assert W.audit_input_limit([("codex", "gpt-5.6-luna")], FLOOR) == CEILING      # without the catalog: the table's


def test_audit_window_a_model_the_catalog_does_not_list_falls_back_to_the_table():
    assert W.audit_input_limit([("claude", "haiku")], FLOOR, window_of=catalog({})) == HAIKU_ROOM
    assert W.audit_input_limit([("codex", "gpt-5.6-luna")], FLOOR, window_of=catalog({("codex", "gpt-5.6-luna"): 0})) == CEILING


def test_audit_window_a_catalog_that_fails_is_no_catalog():
    def broken(provider, model):
        raise RuntimeError("cannot read the list")
    assert W.audit_input_limit([("claude", "haiku")], FLOOR, window_of=broken) == HAIKU_ROOM


def test_audit_window_the_smallest_of_the_catalogs_and_the_table_decides():
    listed = catalog({("codex", "gpt-5.6-luna"): 100_000})
    both = [("claude", "sonnet"), ("codex", "gpt-5.6-luna")]
    assert W.audit_input_limit(both, FLOOR, window_of=listed) == 183_600


# ---- the floor never beats the model's own room ---------------------------------------------------------------------------

def test_audit_window_the_floor_is_never_more_than_the_room():
    tiny = catalog({("codex", "x"): 40_000})      # a room of (40,000 - 32,000) * 0.9 * 3.0 = 21,600
    assert W.audit_input_limit([("codex", "x")], FLOOR, window_of=tiny) == 21_600
    assert W.audit_input_limit([("codex", "x")], FLOOR, window_of=tiny, rest=10_000) == 21_600
    assert W.audit_input_limit([("claude", "haiku")], 700_000) == HAIKU_ROOM      # a floor over the room gives the room


def test_audit_window_the_floor_still_holds_where_the_room_has_it():
    assert W.audit_input_limit([("claude", "haiku")], FLOOR, rest=HAIKU_ROOM) == FLOOR


def test_audit_window_never_above_the_room_less_the_rest_unless_the_floor_says_so():
    pairs = [(p, m) for p, models in budget.WINDOWS.items() for m in models] + [("codex", "x"), ("claude", "")]
    for p, m in pairs:
        for rest in (0, 10_000, 200_000, 5_000_000):
            for rows in (None, [row(1_500, 1_000)]):
                limit = W.audit_input_limit([(p, m)], FLOOR, rest=rest, rows=rows)
                ratio = W.chars_per_token(rows)
                room = budget.chars_for_window(budget.window_for(p, m)["tokens"], ratio)[1]
                assert min(FLOOR, room) <= limit <= int(budget.FLOOR_WINDOW * ratio)
                assert limit <= max(room - rest, min(FLOOR, room))      # the rest of the prompt still fits the window, or only the floor is sent
