"""How much of a folder or a document Audit is sent (D602, P125, SUT-62).

Audit's input used to stop at `j2.SITE_LIMIT`, 150,000 characters, whatever model judged it: a third of the smallest window the app lists. A
build of 383,384 characters lost 13 files. The limit now follows the room of the models the Audit call may run on, and every number in it is
read from the models or declared in `connectors/budget.py`, not written here:

    room    = the smallest, over every `(provider, model)` the router's plan lists for the call (a fallback sends the same prompt to the next
              provider), of that model's window less the reply's reserve, the usable fraction, at the declared characters per token
    limit   = max(min(floor, room), min(ceiling, room - rest))      and `floor` when `room` is not above 0

  window           the provider's own catalog first (`window_of`: `ModelInfo.context_window`, what Codex's CLI lists), else the declared table of
                   `connectors/budget.py` (the Claude CLI has no list command, so Claude's table is its catalog), else that table's smallest window.
  chars per token  the declared `budget.CHARS_PER_TOKEN` (3.0), never measured. The only count a run's `calls.jsonl` rows hold is `tokens.input`, the
                   provider's total: cache reads, cache writes and the CLI's own fixed prompt are in it (real rows: 11,008 prompt characters logged
                   154,286 input tokens), and no field of a row says which part of it is the text. A ratio of the two is the cost of a call, not the
                   density of a text, and it came out between 0.3 and 2.6 on real runs; a limit sized from it fell under the old 150,000.
  rest             what the Audit prompt holds besides the text, measured by the caller: the prefix it has built (criteria, notes, rubric, the brief
                   and every message of the Requester) and what `J2Run.call` adds (the role's prompt, the state, the chat), as Audit's own last call
                   measured it, else the last call of another function. No call is made to measure it.
  ceiling          the window of the smallest model the app lists (`budget.FLOOR_WINDOW`) at the declared characters per token: a cost policy the
                   owner chose, kept in tokens of a window, not as a second number.
  floor            `SITE_LIMIT`, passed in by the caller. Guarantee, by the form of the formula: the limit is never below `min(floor, room)`, so a
                   text that fitted before is sent exactly as before, and never more than the model's own room unless the floor itself is above it.
                   A window at or below the reply's reserve has no room: the limit is then `floor`, as before this change, never 0 (an Audit of an
                   empty text would pass for a judgement); the provider refuses a prompt that does not fit, loudly, as it did.

Sutra owns this module, so changing the rule is not a patch of the vendored engine. Pure: no I/O, no model call, no import of `j2` (the engine
reaches it through `llm.audit_limit`).
"""
from __future__ import annotations

from collections.abc import Callable, Sequence
from typing import Any, Optional

__all__ = ["audit_input_limit"]


def _count(value: Any) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def audit_input_limit(models: Optional[Sequence[tuple[str, str]]], floor: int, *, rest: int = 0,
                      window_of: Optional[Callable[[str, str], Optional[int]]] = None) -> int:
    """The most characters of a folder or a document Audit is sent.

    models: the `(provider, model)` pairs the Audit call may run on, in any order; None means no model (mock mode, or no port): the answer is
    `floor`. An empty list means a model that is not known: the budget code's own rule applies (the smallest window it lists).
    floor: the engine's `SITE_LIMIT`, read by the caller. rest: characters of the prompt that are not the text. window_of:
    `(provider, model) -> window in tokens or None`, the provider's own catalog."""
    if models is None:
        return floor
    from sutra_app.connectors import budget      # inside: `connectors` imports `engine.port` while it loads, and `llm` loads this module's caller at import time
    room = None
    for provider, model in (list(models) or [("", None)]):
        try:
            listed = window_of(provider, model) if window_of is not None else None
        except Exception:  # noqa: BLE001      # a catalog that cannot be read is no catalog: the declared table answers
            listed = None
        tokens = _count(listed) or budget.window_for(provider, model)["tokens"]
        chars = budget.chars_for_window(tokens)[1]
        room = chars if room is None else min(room, chars)
    if room <= 0:      # a window that cannot hold the reply's reserve: nothing is cut to fit it, the provider says so (as before this change)
        return floor
    ceiling = int(budget.FLOOR_WINDOW * budget.CHARS_PER_TOKEN)
    return max(min(floor, room), min(ceiling, room - max(int(rest), 0)))
