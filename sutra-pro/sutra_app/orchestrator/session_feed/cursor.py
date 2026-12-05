"""The byte cursor over a session file (F11, design 7): the newest page, an earlier page, a page of what is newer, all by file position.

`off` and `end` of an event are the byte offsets of its line start and of the byte after its newline, so a cursor is a file position: tailing reads only the
new bytes and a page never repeats a record. Only a line that ends in a newline is complete; a torn last line (Claude is writing it) is not served and the
cursor stops before it. Nothing here writes. Sizes are decimal megabytes, so "4 MB" below is 4,000,000 bytes.

| Window | Reads |
|---|---|
| tail (neither cursor) | the last `TAIL_BYTES`; the first line is dropped as partial unless the window starts the file |
| earlier (`before`) | `[before - 4 MB, before)`, widened up to `EARLIER_TRIES` times (12 MB in all) while there are too few records |
| forward (`after`) | `[after, EOF)`, at most `FORWARD_BYTES` per request; a cursor that is not on a line start is first moved forward to the next one |

A record the reader cannot hold (a line longer than `FORWARD_BYTES`) is served as an `unreadable` row, once, and the cursor moves past it: its text is never
served, so a mid-record fragment cannot be read as a record of its own.
"""
import json
import os
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

from sutra_app.orchestrator.session_feed.clean import TOO_LONG, Parsed, clean_event, is_withheld, parse_line, texts_of, unreadable_event

__all__ = ["TAIL_BYTES", "HEAD_BYTES", "FORWARD_BYTES", "EARLIER_TRIES", "PAGE_EVENTS_MAX", "PAGE_BYTES", "FileSource", "Line", "Page", "split_lines",
           "iter_lines", "line_start_at_or_after", "read_page"]

TAIL_BYTES = 4_000_000        # the newest page reads this much of the end of the file (plus the 64 KB head for `meta`: together under 4 MiB)
HEAD_BYTES = 65_536
FORWARD_BYTES = 8_000_000     # the most one tailing request reads
EARLIER_TRIES = 3             # an earlier page (or a search) widens its window this many times: 12 MB in all
PAGE_EVENTS_MAX = 200
PAGE_BYTES = 1_500_000        # serialized size at which a page stops adding events (the first event is always served)


class FileSource:
    """A session file read by position. The file is opened without following a link, so one swapped in after the listing cannot lead out."""

    def __init__(self, path: str) -> None:
        self.path = path
        stat_result = os.lstat(path)
        self.size = stat_result.st_size
        self.mtime = stat_result.st_mtime

    def read(self, start: int, length: int) -> bytes:
        if length <= 0:
            return b""
        fd = os.open(self.path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, "rb") as fh:
            fh.seek(start)
            return fh.read(length)


@dataclass(frozen=True)
class Line:
    off: int
    end: int
    data: bytes
    oversize: bool = False


@dataclass
class Page:
    events: list[dict] = field(default_factory=list)
    next_after: int = 0
    prev_before: int | None = None
    reset: bool = False
    skipped: dict[str, int] = field(default_factory=dict)
    truncated: bool = False
    window: tuple[int, bytes] | None = None      # (offset, bytes) of the tail window, for `meta`; only when this page is the first one


def split_lines(buf: bytes, base: int, *, drop_first_partial: bool) -> tuple[list[Line], int]:
    """`(complete lines, offset where the unfinished remainder starts)` of `buf`, which begins at file offset `base`. A line is complete when it ends in a newline.
    `drop_first_partial`: `buf` starts in the middle of the file, so its first line may be the tail of one that began earlier: it is not served."""
    lines: list[Line] = []
    pos = 0
    first = drop_first_partial
    while True:
        nl = buf.find(b"\n", pos)
        if nl < 0:
            break
        if first:
            first = False
        else:
            lines.append(Line(base + pos, base + nl + 1, buf[pos:nl]))
        pos = nl + 1
    return lines, base + (pos if not first else 0)


def iter_lines(source: FileSource, chunk: int = TAIL_BYTES, longest: int = FORWARD_BYTES) -> Iterator[Line]:
    """Every complete line of `source` from its start, whatever their length: a line of at most `longest` bytes whole, a longer one as an `oversize` Line
    (its first 4,000 bytes, and `end` at its newline) so that nothing after it is mistaken for a line start. An unfinished last line is not yielded."""
    base = 0                   # file offset of the first byte of `data`
    line_off = 0               # file offset where the current line started
    carry = b""                # the part of the current line read so far (empty while an oversize line is being skipped)
    front = b""
    skipping = False
    while base < source.size:
        data = source.read(base, chunk)
        if not data:
            break
        start = 0
        while True:
            nl = data.find(b"\n", start)
            if nl < 0:
                break
            end = base + nl + 1
            if skipping or len(carry) + nl - start > longest:
                yield Line(line_off, end, front or (carry + data[start:nl])[:4_000], oversize=True)
            else:
                yield Line(line_off, end, carry + data[start:nl])
            carry, front, skipping = b"", b"", False
            start, line_off = nl + 1, end
        if not skipping:
            carry += data[start:]
            if len(carry) > longest:
                skipping, front, carry = True, carry[:4_000], b""
        base += len(data)


def line_start_at_or_after(source: FileSource, pos: int, reach: int) -> int | None:
    """The first line start at or after file offset `pos`, found within `reach` bytes; None when none is (the next line has not been finished, or `pos` is
    inside a line longer than `reach`). A line starts at 0 and right after each newline."""
    if pos == 0:
        return 0
    at = pos - 1
    stop = min(source.size, pos + reach)
    while at < stop:
        data = source.read(at, min(65_536, stop - at))
        if not data:
            break
        found = data.find(b"\n")
        if found >= 0:
            return at + found + 1
        at += len(data)
    return None


def _size_of(event: dict) -> int:
    return len(json.dumps(event, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


class _Reader:
    """Parses and cleans lines once each (an earlier page may look at the same window twice)."""

    oversize_visible = True        # a record too long for the window is every line of this file's, so it is shown as `unreadable`

    def __init__(self, scrub: Callable[[Any], Any] | None, q: str) -> None:
        self.scrub = scrub
        self.needle = q.casefold()
        self._parsed: dict[int, Parsed] = {}
        self._events: dict[int, dict] = {}

    def parsed(self, line: Line) -> Parsed:
        found = self._parsed.get(line.off)
        if found is None:
            found = self._parsed[line.off] = parse_line(line.data, line.oversize)
        return found

    def event(self, line: Line, parsed: Parsed) -> dict:
        found = self._events.get(line.off)
        if found is None:
            found = self._events[line.off] = clean_event(line.off, line.end, parsed, self.scrub)
        return found

    def matches(self, event: dict) -> bool:
        return not self.needle or self.needle in texts_of(event["raw"]).casefold()


def _count_skipped(lines: list[Line], reader: _Reader, since: int | None) -> dict[str, int]:
    """The withheld records among `lines` at or after file offset `since` (None: all of them)."""
    skipped: dict[str, int] = {}
    for line in lines:
        if since is not None and line.off < since:
            continue
        parsed = reader.parsed(line)
        if not parsed.blank and is_withheld(parsed):
            skipped[parsed.kind] = skipped.get(parsed.kind, 0) + 1
    return skipped


def _backward(source: FileSource, reader: _Reader, end: int, limit: int, tries: int, window: int) -> Page:
    """The newest `limit` events that lie before file offset `end`, in file order (the tail when `end` is the size, an earlier page otherwise)."""
    buf = b""
    start = end
    lines: list[Line] = []
    chosen: list[dict] = []
    budget_hit = False
    tail_end = end
    for _ in range(tries):
        new_start = max(0, start - window)
        buf = source.read(new_start, start - new_start) + buf
        start = new_start
        lines, tail_end = split_lines(buf, start, drop_first_partial=start > 0)
        chosen, total, budget_hit = [], 0, False
        for line in reversed(lines):
            parsed = reader.parsed(line)
            if parsed.blank or is_withheld(parsed):
                continue
            event = reader.event(line, parsed)
            if not reader.matches(event):
                continue
            size = _size_of(event)
            if chosen and total + size > PAGE_BYTES:
                budget_hit = True
                break
            chosen.append(event)
            total += size
            if len(chosen) >= limit:
                break
        chosen.reverse()
        if budget_hit or len(chosen) >= limit or start == 0:
            break
    if not lines and start > 0 and not reader.needle and reader.oversize_visible and b"\n" in buf:
        chosen = [unreadable_event(start, start + buf.index(b"\n") + 1, TOO_LONG)]       # the window lies inside one record that is longer than it
    page = Page(events=chosen, truncated=budget_hit or (bool(reader.needle) and start > 0 and len(chosen) < limit), window=(start, buf))
    page.skipped = _count_skipped(lines, reader, chosen[0]["off"] if chosen else None)
    if chosen:
        page.prev_before = chosen[0]["off"] or None
    elif start > 0:
        page.prev_before = lines[0].off if lines else start
    page.next_after = tail_end
    return page


def _forward(source: FileSource, reader: _Reader, after: int, limit: int) -> Page:
    start = line_start_at_or_after(source, after, FORWARD_BYTES)
    if start is None:                                            # a cursor inside a line (never one of ours) and the line does not end within reach
        full = source.size > after + FORWARD_BYTES
        return Page(next_after=after + FORWARD_BYTES if full else after, prev_before=after or None)
    after = start
    end = min(source.size, after + FORWARD_BYTES)
    buf = source.read(after, end - after)
    lines, _ = split_lines(buf, after, drop_first_partial=False)
    if not lines and len(buf) >= FORWARD_BYTES:                  # one line longer than the whole window: serve its front as `unparsed`, move past it
        lines = [Line(after, after + len(buf), buf[:4_000], oversize=True)]
    page = Page(next_after=after)
    total = 0
    consumed = after
    for line in lines:
        parsed = reader.parsed(line)
        if parsed.blank:
            consumed = line.end
            continue
        if is_withheld(parsed):
            page.skipped[parsed.kind] = page.skipped.get(parsed.kind, 0) + 1
            consumed = line.end
            continue
        event = reader.event(line, parsed)
        if reader.matches(event):
            size = _size_of(event)
            if page.events and (len(page.events) >= limit or total + size > PAGE_BYTES):
                page.truncated = len(page.events) < limit        # stopped by the byte budget, not by the count; this line is the next request's first
                break
            page.events.append(event)
            total += size
        consumed = line.end
    page.next_after = consumed
    if reader.needle and consumed < source.size and not page.events:
        page.truncated = True                                    # a search that found nothing in this window: more of the file is unsearched
    page.prev_before = (page.events[0]["off"] if page.events else after) or None
    return page


def read_page(source: FileSource, scrub: Callable[[Any], Any] | None, *, after: int | None = None, before: int | None = None, limit: int = 100,
              q: str = "") -> Page:
    """One page of events of `source`. `after` (tailing) and `before` (paging back) are file offsets, never both; with neither it is the newest page."""
    limit = max(1, min(int(limit), PAGE_EVENTS_MAX))
    reader = _Reader(scrub, q)
    size = source.size
    reset = False
    if after is not None and after > size:
        reset, after = True, None
    if after is not None:
        return _forward(source, reader, after, limit)
    tries = EARLIER_TRIES if (before is not None or reader.needle) else 1
    if before is not None:
        end = min(before, size)
        page = _backward(source, reader, end, limit, tries, TAIL_BYTES)
        page.next_after = end                                    # the start of what the client already holds: nothing newer is repeated
        page.window = None
        return page
    page = _backward(source, reader, size, limit, tries, TAIL_BYTES)
    page.reset = reset
    return page
