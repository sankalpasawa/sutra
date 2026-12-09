"""How much of a folder or a document Audit is sent (D602, P125, SUT-62).

Audit's input used to stop at `j2.SITE_LIMIT`, 150,000 characters, whatever model judged it: a third of the smallest window the app
lists. A build of 383,384 characters lost 13 files. The limit now follows the room of the models the Audit call may run on:

    limit = max(floor, min(AUDIT_CEILING, S - AUDIT_REST_RESERVE))

where S is the smallest `budget_chars` (`connectors.budget.for_target`: the model's window less the reply, 90 percent usable, 3.0
characters a token) of every `(provider, model)` the router's plan lists for that call, because a fallback sends the same prompt to the
next provider. `floor` is `SITE_LIMIT`, passed in by the caller: a small-window model is never given less than before, and a text that
fitted before is sent exactly as before.

The two constants are judgement, not measurement. They live here, in a module Sutra owns, so changing one is not a patch of the vendored
engine: read the `input_cuts.json` rows with `function` "audit" and the audits' real input tokens after a few runs, then move them.

Pure: no I/O, no model call, no import of `j2` (the engine reaches this module through `llm.audit_limit`).
"""
from __future__ import annotations

from collections.abc import Sequence
from typing import Optional

__all__ = ["AUDIT_REST_RESERVE", "AUDIT_CEILING", "audit_input_limit"]

AUDIT_REST_RESERVE = 150_000     # characters (about 50,000 tokens) kept for the rest of Audit's prompt: its rules, state, chat, criteria, rubric, brief
AUDIT_CEILING = 600_000          # characters (about 200,000 tokens): the size of the smallest window the app lists, however large a model's own is


def audit_input_limit(models: Optional[Sequence[tuple[str, str]]], floor: int) -> int:
    """The most characters of a folder or a document Audit is sent.

    models: the `(provider, model)` pairs the Audit call may run on, in any order; None means no model (mock mode, or no port): the answer is
    `floor`. An empty list means a model that is not known: the budget code's own rule applies (the smallest window it lists, Haiku's).
    floor: the least the limit may be (the engine's `SITE_LIMIT`, read by the caller when it asks)."""
    if models is None:
        return floor
    from sutra_app.connectors import budget      # inside: `connectors` imports `engine.port` while it loads, and `llm` loads this module's caller at import time
    pairs = list(models) or [("", None)]
    room = min(budget.for_target(provider, model)["budget_chars"] for provider, model in pairs)
    return max(floor, min(AUDIT_CEILING, room - AUDIT_REST_RESERVE))
