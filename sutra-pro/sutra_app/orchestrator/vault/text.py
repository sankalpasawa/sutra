"""Titles, plain text and snippets for the Vault: a port of the old Workspace module's text helpers (`_doc_title`, `_plain`, `_term_ranges`, `_snippet`).

The XSS posture is the old one and is kept whole: a snippet is built on the server as PLAIN TEXT plus integer ranges, so nothing renderable crosses the
wire. Control characters, markdown markup, `<` and `>` are stripped, and the ranges are computed AGAINST the stripped text, so stripping can never skew
them. A range is `[start, end)` in Unicode code points, which is what a Python string index is and what a client's code-point-aware wrap expects.
"""
import re

__all__ = ["SNIPPET_MAX", "plain", "term_ranges", "snippet", "quote_around", "title_of", "word_count", "scrub_secrets", "REDACTED"]

SNIPPET_MAX = 140
REDACTED = "[redacted]"
_STRIP_CHARS = re.compile(r"[\x00-\x1f\x7f`*_#>|<\[\]]")
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")


def plain(text: str) -> str:
    """The text with control characters and markdown markup turned into spaces and runs of white space collapsed."""
    return re.sub(r"\s+", " ", _STRIP_CHARS.sub(" ", text or "")).strip()


def term_ranges(snippet_text: str, term: str) -> list[list[int]]:
    """[start, end) offsets of every case-insensitive hit of `term` in `snippet_text`, in code points."""
    ranges: list[list[int]] = []
    hay, needle = snippet_text.lower(), (term or "").lower()
    if not needle:
        return ranges
    start = 0
    while True:
        at = hay.find(needle, start)
        if at < 0:
            break
        ranges.append([at, at + len(needle)])
        start = at + max(len(needle), 1)
    return ranges


def snippet(text: str, term: str) -> dict:
    """At most `SNIPPET_MAX` plain characters windowed around the first hit, with the match ranges. No hit gives the head of the text and no ranges
    (the case where the title or the path matched and the body did not)."""
    flat = plain(text)
    at = flat.lower().find((term or "").lower()) if term else -1
    if at < 0:
        return {"text": flat[:SNIPPET_MAX], "ranges": []}
    start = max(0, at - (SNIPPET_MAX // 3))
    if start:
        space = flat.find(" ", start)                  # nudge to a word boundary so the window never opens mid-word
        if 0 <= space < at:
            start = space + 1
    window = flat[start:start + SNIPPET_MAX]
    return {"text": window, "ranges": term_ranges(window, term)}


def quote_around(text: str, start: int, end: int, label: str, reach: int = 70) -> dict:
    """The one-line context of a reference that sits at `text[start:end]`: the words around it as plain text, with the ranges of `label` in them. Used for
    a backlink's quote, so it centres on the link itself and not on the first time its words appear."""
    lo, hi = max(0, start - reach), min(len(text), end + reach)
    window = plain(text[lo:hi])
    if len(window) > SNIPPET_MAX:
        window = window[:SNIPPET_MAX]
    return {"text": window, "ranges": term_ranges(window, label)}


def title_of(text: str, fallback: str) -> str:
    """The first `# ` heading outside a code fence in the first 64 KB, else `fallback`. Display only, never identity."""
    fence = ""
    for line in (text or "")[:65536].splitlines():
        marker = _FENCE.match(line)
        if marker:
            mark = marker.group(1)[0]
            if not fence:
                fence = mark
            elif fence == mark:
                fence = ""
            continue
        if not fence and line.startswith("# "):
            return line[2:].strip() or fallback
    return fallback


def word_count(text: str) -> int:
    """Prose words: markup is stripped first, so '# ' and fence noise never inflate the count."""
    return len(plain(text).split())


# ---- secrets in free text -----------------------------------------------------------------------------------------------------------------
# The app's `Redactor` removes the secret VALUES it knows (the environment, the .env file). A transcript is free text from a tool that may have printed
# anything, so a rendered transcript also loses what has the SHAPE of a credential. Defence in depth, not a promise: what looks like prose stays.
_SECRET_SHAPES = (
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S),
    re.compile(r"\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{40,}"),
    re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{30,}"),
    re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/=-]{20,}"),
    re.compile(r"(?i)\b(?:api[_-]?key|secret|token|passw(?:or)?d|authorization)\b(\s*[:=]\s*)['\"]?[^\s'\"]{8,}"),
)


def scrub_secrets(text: str) -> str:
    """`text` with everything that has the shape of a credential replaced by `[redacted]` (a `key=value` pair keeps its key and its separator)."""
    out = text or ""
    for shape in _SECRET_SHAPES:
        if shape.groups:
            out = shape.sub(lambda m: m.group(0)[:m.start(1) - m.start(0)] + m.group(1) + REDACTED, out)
        else:
            out = shape.sub(REDACTED, out)
    return out
