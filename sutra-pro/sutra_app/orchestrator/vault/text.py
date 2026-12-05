"""Titles, plain text and snippets for the Vault: a port of the old Workspace module's text helpers (`_doc_title`, `_plain`, `_term_ranges`, `_snippet`).

The XSS posture is the old one and is kept whole: a snippet is built on the server as PLAIN TEXT plus integer ranges, so nothing renderable crosses the
wire. Control characters, markdown markup, `<` and `>` are stripped, and the ranges are computed AGAINST the stripped text, so stripping can never skew
them. A range is `[start, end)` in Unicode code points, which is what a Python string index is and what a client's code-point-aware wrap expects.
"""
import re

__all__ = ["SNIPPET_MAX", "plain", "term_ranges", "snippet", "quote_around", "title_of", "word_count", "scrub_secrets", "is_secret_key", "REDACTED"]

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
# anything, so a rendered transcript also loses what has the SHAPE of a credential. Defence in depth, not a promise: this is a deny-list of shapes, each
# with a test, and a shape that is not listed is NOT removed (a password that is a plain word in a plain sentence stays).
_WORDS = r"(?i:passw(?:or)?ds?|secrets?|token|api[_-]?keys?|private[_-]?keys?|credentials?|authorization)"
_NAME_CHARS = r"[A-Za-z0-9_.-]"
# `(?![a-z])` after the word: `tokens`, `tokenizer`, `secretary` and `passwordless` are not the name of a secret; `AuthToken` and `DB_PASSWORD_HASH` are.
_SENSITIVE_KEY = re.compile(_WORDS + r"(?![a-z])")
_NAME_VALUE = re.compile(
    r"(" + _WORDS + r"(?![a-z])" + _NAME_CHARS + r"{0,40})"      # 1: the name from its credential word on (what comes before it is left as it is anyway)
    r"""(\\?["']?\s*[:=]\s*\\?["']?)"""                                                                     # 2: the separator
    r"""([^\s"'\\]{6,})""")                                                                                 # 3: the value
_PLACEHOLDER = re.compile(r"^(?:\$[({A-Za-z_]|<|\{\{|%)")
_CALL = re.compile(r"^[A-Za-z_][\w.]*[(\[]")
_SECRET_SHAPES = (
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S),
    re.compile(r"\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}"),
    re.compile(r"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{40,}"),
    re.compile(r"\bnpm_[A-Za-z0-9]{30,}"),
    re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{30,}"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*"),                      # a JWT: three base64url parts, the first two open `{"`
    re.compile(r"https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+"),
    re.compile(r"https://(?:discord|discordapp)\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+"),
    re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/=-]{20,}"),
)
# shapes that keep what comes before the secret (group 1) and replace the rest
_KEEP_PREFIX = (
    (re.compile(r"""(?i)(\bauthorization\\?["']?\s*[:=]\s*\\?["']?(?:bearer|basic|token|digest)\s+)[^\s"'\\]{4,}"""), r"\1" + REDACTED),
    (re.compile(r"""(?i)\b([a-z][a-z0-9+.-]{0,19}://)[^\s/@:"'\\]+:[^\s/@"'\\]+@"""), r"\1" + REDACTED + "@"),                      # scheme://user:password@host
    (re.compile(r"""(?<!\S)((?:-u|--user)(?:\s+|=))(['"]?)[^\s'":]+:[^\s'"]+\2"""), r"\1" + REDACTED),                      # curl -u user:password
)


def is_secret_key(name: str) -> bool:
    """Whether a field or variable NAME says its value is a credential (`password`, `DATABASE_PASSWORD`, `clientSecret`, `_authToken`; not `max_tokens`)."""
    return bool(_SENSITIVE_KEY.search(name or ""))


def _name_value(m: "re.Match[str]") -> str:
    """`NAME=value` where NAME is a credential's name: the value goes, the name and the separator stay. Left alone: after a bare colon a value that is only
    letters and shorter than 12 (prose such as "the token: expired."), a variable reference or placeholder (`$TOKEN`, `<token>`), a call or a lookup (`get_token()`, `os.environ['X']`)."""
    name, sep, value = m.group(1), m.group(2), m.group(3)
    quoted = "'" in sep or '"' in sep
    if ":" in sep and "=" not in sep and not quoted and len(value) < 12 and value.rstrip(".,;)!?").isalpha():
        return m.group(0)
    if _PLACEHOLDER.match(value) or value == REDACTED or _CALL.match(value):
        return m.group(0)
    return name + sep + REDACTED


def scrub_secrets(text: str) -> str:
    """`text` with everything that has the shape of a credential replaced by `[redacted]` (a `NAME=value` pair keeps its name and its separator)."""
    out = text or ""
    for shape, repl in _KEEP_PREFIX:
        out = shape.sub(repl, out)
    for shape in _SECRET_SHAPES:
        out = shape.sub(REDACTED, out)
    return _NAME_VALUE.sub(_name_value, out)


