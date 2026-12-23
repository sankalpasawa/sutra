"""D653 (P173, R-28): the charter's format tells Identity the done-when item limit, so a long item is split, not cut by code
(run e754: item 18, HANDOFF's seven points, was cut after "expired or…" and the judge held the HANDOFF workflow)."""
from sutra_app.engine import j2
from sutra_app.library.goal import MAX_ITEM_CHARS


def test_the_open_charter_format_states_the_libraries_item_limit():
    for fmt in (j2.J2Run.OPEN_CHARTER_FMT,):      # D810: the website charter format (CHARTER_FMT) went; no output read it
        assert f"at most {MAX_ITEM_CHARS} characters: a longer one is split into several items" in fmt
