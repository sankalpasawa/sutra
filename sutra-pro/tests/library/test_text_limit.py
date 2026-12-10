"""D622: `text_limit(model, field)` is how a writer learns the bound of a text from the library's own model, so it repeats no number (D599).

Made-up data only."""
from typing import Annotated

from annotated_types import MaxLen
from pydantic import Field, StringConstraints

from sutra_app.library.base import Value
from sutra_app.library.evaluation import Finding, RubricResult
from sutra_app.library.goal import MAX_ITEM_CHARS, GoalDraft
from sutra_app.library.types import text_limit
from sutra_app.library.workflow import RegisteredWorkflow


class Probe(Value):
    plain: str
    bounded: Annotated[str, StringConstraints(max_length=11)]
    optional: Annotated[str, StringConstraints(max_length=12)] | None = None
    texts: Annotated[list[Annotated[str, StringConstraints(max_length=13)]], Field(max_length=3)] = []
    many: Annotated[list[int], Field(max_length=4)] = []
    loose_texts: Annotated[list[str], Field(max_length=5)] = []
    short_plain: Annotated[str, Field(max_length=14)] = ""
    maybe_many: Annotated[list[int], MaxLen(6)] | None = None


def test_a_text_is_bounded_by_its_own_constraint_and_a_list_of_texts_by_its_items():
    assert text_limit(Probe, "bounded") == 11
    assert text_limit(Probe, "optional") == 12, "an optional text is bounded inside the union"
    assert text_limit(Probe, "texts") == 13, "the limit of a list of texts is the limit of one item, never the length of the list (3)"
    assert text_limit(Probe, "short_plain") == 14


def test_a_field_that_holds_no_bounded_text_has_no_limit():
    assert text_limit(Probe, "plain") is None
    assert text_limit(Probe, "many") is None, "a list of numbers: its length (4) is not a text's"
    assert text_limit(Probe, "maybe_many") is None, "nor inside an optional (6)"
    assert text_limit(Probe, "loose_texts") is None, "a list of unbounded texts: the 5 is the list's length"


def test_the_library_models_the_engine_writes_into_answer_with_their_own_numbers():
    assert text_limit(GoalDraft, "statement") == text_limit(GoalDraft, "audience") == 600
    assert text_limit(GoalDraft, "standards") == text_limit(GoalDraft, "rules") == 300
    assert text_limit(GoalDraft, "done_when") == MAX_ITEM_CHARS
    assert text_limit(Finding, "note") == text_limit(RubricResult, "note") == 2000
    assert text_limit(Finding, "criterion") == 600 and text_limit(Finding, "needs_requester_fact") == 600
    assert text_limit(RegisteredWorkflow, "goal_gap") == 400 < text_limit(RegisteredWorkflow, "purpose") == 600
