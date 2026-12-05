"""One line of a Claude session file, parsed and made safe to serve (F11, design 7: the session feed).

A line is a JSON object. What leaves this module is the SAME object with, per record and in this order:

1. `toolUseResult.originalFile` (the whole file a tool edited, a duplicate of the file itself) replaced by `"[omitted: N chars]"`;
2. every secret value the app knows (`services.redact.scrub`, applied to the DATA so JSON escaping cannot hide one);
3. every string that has the shape of a credential (`vault.text.scrub_secrets`: `sk-...`, `ghp_...`, `AKIA...`, bearer tokens, `key=value`, private keys);
4. every string cut to `STRING_CAP` characters with a visible marker, the event flagged `cut`.

The cut comes LAST on purpose (the design lists it before the scrubs): a credential that straddled the cut point would otherwise leave a fragment of itself
that no pattern matches. Exact therefore means exact modulo redaction, the cut, the omitted `originalFile` and the withheld record types, each of which the
caller can see (`cut`, `skipped`). A complete line that is not JSON is kept as an `unparsed` event, never dropped.
"""
import json
from collections.abc import Callable
from typing import Any, NamedTuple

from sutra_app.orchestrator.vault.text import scrub_secrets

__all__ = ["STRING_CAP", "UNPARSED_CAP", "WITHHELD", "Parsed", "parse_line", "is_withheld", "clean_event", "texts_of", "scrub_value"]

STRING_CAP = 20_000           # characters of one string served; a longer one is cut and says so
UNPARSED_CAP = 2_000          # characters of a line that is not JSON
_PREVIEW = 4_000              # the part of an unparsed line that is scrubbed before it is cut (a secret straddling the cut leaves no fragment)
KIND_CAP = 80

#: Records that are never served: the request as sent (a duplicate that carries the system prompt) and file snapshots. They are counted in `skipped`.
WITHHELD = frozenset({"api-request", "api-request-blob", "api-request-shape", "file-history-snapshot", "file-history-delta", "atis-latch"})


class Parsed(NamedTuple):
    kind: str                  # the record `type`, or `unparsed`
    obj: Any                   # the decoded record; None for an unparsed line
    text: str                  # the decoded line (an unparsed line's text; "" for a parsed one)
    blank: bool = False        # an empty line: not a record at all


def parse_line(data: bytes, oversize: bool = False) -> Parsed:
    """Decode one line (invalid UTF-8 becomes U+FFFD). `oversize` marks the front of a line too long to be read whole: it is never parsed."""
    text = data.decode("utf-8", errors="replace")
    if not text.strip():
        return Parsed("unparsed", None, "", True)
    if oversize:
        return Parsed("unparsed", None, text[:_PREVIEW] + " …[line too long to read]", False)
    try:
        obj = json.loads(text)
    except (ValueError, RecursionError):
        return Parsed("unparsed", None, text, False)
    if isinstance(obj, dict) and isinstance(obj.get("type"), str):
        return Parsed(obj["type"], obj, "", False)
    return Parsed("unparsed", None, text, False)


def is_withheld(parsed: Parsed) -> bool:
    return parsed.kind in WITHHELD


def _scrub(obj: Any, scrub: Callable[[Any], Any] | None) -> Any:
    return scrub(obj) if callable(scrub) else obj


def _map_strings(item: Any, fn: Callable[[str], str], keys: bool) -> Any:
    if isinstance(item, str):
        return fn(item)
    if isinstance(item, dict):
        return {(fn(k) if keys and isinstance(k, str) else k): _map_strings(v, fn, keys) for k, v in item.items()}
    if isinstance(item, list):
        return [_map_strings(v, fn, keys) for v in item]
    return item


def scrub_value(obj: Any, scrub: Callable[[Any], Any] | None) -> Any:
    """`obj` with the app's secrets and every credential shape removed from every string and key (steps 2 and 3, no cut)."""
    return _map_strings(_scrub(obj, scrub), scrub_secrets, True)


def clean_event(off: int, end: int, parsed: Parsed, scrub: Callable[[Any], Any] | None) -> dict:
    """The served event of one parsed line: `{off, end, kind, ts, raw, cut}`."""
    cut = False

    def cap(text: str) -> str:
        nonlocal cut
        if len(text) > STRING_CAP:
            cut = True
            return text[:STRING_CAP] + f"…[cut {len(text) - STRING_CAP} chars]"
        return text

    if parsed.obj is None:
        shown = scrub_value({"text": parsed.text[:_PREVIEW]}, scrub)
        raw: Any = {"text": shown["text"][:UNPARSED_CAP]}
        kind, ts = "unparsed", None
    else:
        obj = parsed.obj
        result = obj.get("toolUseResult")
        if isinstance(result, dict) and isinstance(result.get("originalFile"), str):
            result["originalFile"] = f"[omitted: {len(result['originalFile'])} chars]"
        raw = _map_strings(scrub_value(obj, scrub), cap, False)
        kind = str(raw.get("type"))[:KIND_CAP]
        stamp = raw.get("timestamp")
        ts = stamp if isinstance(stamp, str) else None
    return {"off": off, "end": end, "kind": kind, "ts": ts, "raw": raw, "cut": cut}


def texts_of(item: Any) -> str:
    """Every string and key of a served record, newline separated: what `q` is matched against (so it is the REDACTED text, never the raw one)."""
    found: list[str] = []

    def walk(node: Any) -> None:
        if isinstance(node, str):
            found.append(node)
        elif isinstance(node, dict):
            for key, value in node.items():
                found.append(str(key))
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(item)
    return "\n".join(found)
