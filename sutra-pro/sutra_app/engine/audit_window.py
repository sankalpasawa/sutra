"""How much of a folder or a document Audit is sent (D602, P125, SUT-62).

Audit's input used to stop at `j2.SITE_LIMIT`, 150,000 characters, whatever model judged it: a third of the smallest window the app lists. A
build of 383,384 characters lost 13 files. The limit now follows the room of the models the Audit call may run on, and every number in it is
read from the run or from the models, not written here:

    room    = the smallest, over every `(provider, model)` the router's plan lists for the call (a fallback sends the same prompt to the next
              provider), of that model's window less the reply's reserve, the usable fraction, at `chars_per_token`
    limit   = max(min(floor, room), min(ceiling, room - rest))

  window           the provider's own catalog first (`window_of`: `ModelInfo.context_window`, what Codex's CLI lists), else the declared table of
                   `connectors/budget.py` (the Claude CLI has no list command, so Claude's table is its catalog), else that table's smallest window.
  chars_per_token  the run's own: input characters over input tokens of the calls it has priced (`chars_per_token`), never above the declared
                   3.0 (`budget.CHARS_PER_TOKEN`), which is used alone only when the run has no priced call yet.
  rest             what the Audit prompt holds besides the text, measured by the caller: the prefix it has built (criteria, notes, rubric, the brief
                   and every message of the Requester) and what `J2Run.call` adds (the role's prompt, the state, the chat), as the run's last
                   calls measured it. No call is made to measure it.
  ceiling          the window of the smallest model the app lists (`budget.FLOOR_WINDOW`) at `chars_per_token`: a cost choice, kept in tokens
                   of a window, not a second number.
  floor            `SITE_LIMIT`, passed in by the caller: a small-window model is never given less than before, and a text that fitted before is
                   sent exactly as before; never more than the model's own room.

Sutra owns this module, so changing the rule is not a patch of the vendored engine. Pure: no I/O, no model call, no import of `j2` (the engine
reaches it through `llm.audit_limit`).
"""
from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping, Sequence
from typing import Any, Optional

__all__ = ["audit_input_limit", "chars_per_token"]


def _count(value: Any) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def chars_per_token(rows: Optional[Iterable[Mapping[str, Any]]] = None) -> float:
    """Characters per input token of this run: the prompt characters of its priced calls over their input tokens (`calls.jsonl` rows: `chars.prompt`,
    `tokens.input`; the provider's input count includes cache reads and writes). A call that ran tools is left out: its tokens are every turn's.
    The lower of that and the declared `budget.CHARS_PER_TOKEN`; the declared one alone when no call is priced yet."""
    from sutra_app.connectors import budget      # inside: `connectors` imports `engine.port` while it loads, and `llm` loads this module's caller at import time
    chars = tokens = 0
    for row in rows or ():
        if not isinstance(row, Mapping) or row.get("tools"):
            continue
        t, c = _count((row.get("tokens") or {}).get("input")), _count((row.get("chars") or {}).get("prompt"))
        if t and c:
            tokens, chars = tokens + t, chars + c
    return min(budget.CHARS_PER_TOKEN, chars / tokens) if tokens else budget.CHARS_PER_TOKEN


def audit_input_limit(models: Optional[Sequence[tuple[str, str]]], floor: int, *, rest: int = 0,
                      rows: Optional[Iterable[Mapping[str, Any]]] = None,
                      window_of: Optional[Callable[[str, str], Optional[int]]] = None) -> int:
    """The most characters of a folder or a document Audit is sent.

    models: the `(provider, model)` pairs the Audit call may run on, in any order; None means no model (mock mode, or no port): the answer is
    `floor`. An empty list means a model that is not known: the budget code's own rule applies (the smallest window it lists).
    floor: the engine's `SITE_LIMIT`, read by the caller. rest: characters of the prompt that are not the text. rows: the run's own call rows
    (`chars_per_token`). window_of: `(provider, model) -> window in tokens or None`, the provider's own catalog."""
    if models is None:
        return floor
    from sutra_app.connectors import budget      # inside: see chars_per_token
    ratio = chars_per_token(rows)
    room = None
    for provider, model in (list(models) or [("", None)]):
        try:
            listed = window_of(provider, model) if window_of is not None else None
        except Exception:  # noqa: BLE001      # a catalog that cannot be read is no catalog: the declared table answers
            listed = None
        tokens = _count(listed) or budget.window_for(provider, model)["tokens"]
        chars = budget.chars_for_window(tokens, ratio)[1]
        room = chars if room is None else min(room, chars)
    ceiling = int(budget.FLOOR_WINDOW * ratio)
    return max(min(floor, room), min(ceiling, room - max(int(rest), 0)))
