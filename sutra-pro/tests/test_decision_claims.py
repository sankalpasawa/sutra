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
