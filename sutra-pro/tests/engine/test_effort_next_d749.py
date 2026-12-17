"""D749 (P244): a function's JSON turn runs at low effort. With J2_EFFORT_CHOICE=1 its reply may carry effort_next, the effort of its next
turn only; then the default again. Off (the default): no format change, every JSON turn at low as before."""
import json

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def efforts(monkeypatch, mod):
    seen = []
    real = mod._ask

    def spy(*a, **kw):
        seen.append(kw.get("effort"))
        return real(*a, **kw)
    monkeypatch.setattr(mod, "_ask", spy)
    return seen


def turn(run, fn, reply):
    return run.call(fn, '{"x": int}', "decide", lambda: json.dumps(reply))


def test_a_function_may_ask_for_more_effort_on_its_next_turn_only(j2ft, inbox_run, monkeypatch):
    monkeypatch.setenv("J2_EFFORT_CHOICE", "1")
    seen = efforts(monkeypatch, j2ft)
    turn(inbox_run, "adaptation", {"x": 1, "effort_next": "high"})
    turn(inbox_run, "priority", {"x": 1})      # another function keeps its default
    turn(inbox_run, "adaptation", {"x": 1, "effort_next": "not an effort"})
    turn(inbox_run, "adaptation", {"x": 1})
    assert seen == ["low", "low", "high", "low"], seen
    assert [e for e in inbox_run.events if e["type"] == "effort_next" and e["agent"] == "adaptation"]


def test_off_every_json_turn_stays_low(j2ft, inbox_run, monkeypatch):
    monkeypatch.delenv("J2_EFFORT_CHOICE", raising=False)
    seen = efforts(monkeypatch, j2ft)
    turn(inbox_run, "adaptation", {"x": 1, "effort_next": "high"})
    turn(inbox_run, "adaptation", {"x": 1})
    assert seen == ["low", "low"], seen
