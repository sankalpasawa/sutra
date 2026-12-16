"""D695 (R-54): a builder's call was ended after 120 s with no output while a tool it ran (its tests) was still working; the idle
limit now waits while a tool call is open. D696 (R-55): the chat then said "ran past its 3600s limit" when the call was stopped for
120 s of silence; it now says the connector's own reason. Runs e3d7 (W-30) and 5fef (W-9)."""
import inspect

from sutra_app.connectors import base
from sutra_app.engine import j2


def test_the_connector_holds_the_idle_limit_while_a_tool_call_is_open():
    src = inspect.getsource(base)
    assert "proc.hold_idle(bool(open_tools))" in src and 'event.kind in ("tool_call", "tool_result")' in src


def test_a_stopped_call_says_the_connectors_own_reason():
    src = inspect.getsource(j2)
    assert "why = str(e).strip() or f\"it ran past its {limit} limit\"" in src
    assert "AI call ran past its {limit} limit and was stopped" not in src
