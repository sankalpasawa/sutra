"""D653 (P173, R-28): the charter's format tells Identity the done-when item limit, so a long item is split, not cut by code
(run e754: item 18, HANDOFF's seven points, was cut after "expired or…" and the judge held the HANDOFF workflow)."""
from sutra_app.engine import j2
from sutra_app.library.goal import MAX_ITEM_CHARS


def test_both_charter_formats_state_the_libraries_item_limit():
    for fmt in (j2.J2Run.CHARTER_FMT, j2.J2Run.OPEN_CHARTER_FMT):
        assert f"at most {MAX_ITEM_CHARS} characters: a longer one is split into several items" in fmt
