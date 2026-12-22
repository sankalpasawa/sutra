"""A decision that names a number of the code says what the code counts.

D537 said live tails "keep a ring of 500 lines"; the web app's ring (`RING_EVENTS`, webui/src/hooks/useSessionFeed.ts) counts EVENTS. The two are the same today only
because one event is one line, and a decision that names the wrong unit is read as the wrong rule by the next person who changes either. This reads both as text:
the constant, and the sentence of the decision."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def section(heading: str) -> str:
    """The text of one `## D<number> ...` section of docs/DECISIONS.md, up to the next heading."""
    text = (ROOT / "docs" / "DECISIONS.md").read_text(encoding="utf-8")
    start = re.search(rf"^## {heading}\b", text, re.M)
    assert start, f"{heading} is not in docs/DECISIONS.md"
    nxt = re.search(r"^## D\d+\b", text[start.end():], re.M)
    return text[start.start(): start.end() + nxt.start()] if nxt else text[start.start():]


def ring_events() -> int:
    source = (ROOT / "webui" / "src" / "hooks" / "useSessionFeed.ts").read_text(encoding="utf-8")
    found = re.search(r"^export const RING_EVENTS = (\d+)\b", source, re.M)
    assert found, "RING_EVENTS is not where the test looks for it"
    return int(found.group(1))


def test_d537_names_the_ring_in_the_unit_the_code_counts_and_with_its_number():
    d537 = section("D537")
    assert f"a ring of {ring_events()} events" in d537
    assert "RING_EVENTS" in d537
    assert not re.search(r"\b\d+ lines\b", d537), "D537 counts the ring in lines; the code counts events"


def test_d603_says_what_a_builder_can_reach_and_names_who_decides_the_open_item_and_what_the_memory_does_not_survive():
    """D603 first said a builder has "no network"; the default builder grant has WebSearch and WebFetch. It also names the boolean that
    decides `_real_data_open`, the limits of the memory of refused rows, and the event for a flag that is no JSON bool."""
    d603 = section("D603")
    grant = (ROOT / "sutra_app" / "engine" / "j2_types.py").read_text(encoding="utf-8")      # D794: the builder grant is BUILDER_TOOLS
    assert "WebFetch" in grant and "WebFetch" in d603, "the decision names the tool the builder has"
    assert not re.search(r"no network|and no network|no internet", d603, re.I)
    assert "public" in d603 and "refused anyway" in d603, "a public-data job flagged true is refused, and D603 says so"
    assert re.search(r"`_real_data_open` trusts Audit's `needs_real_data` boolean", d603)
    assert "not saved with the run" in d603 and "rehydrated" in d603, "the memory does not survive a rehydrate; said, not hidden"
    assert "needs_real_data_type" in d603
    assert "`revises` alone is no exemption" in d603
