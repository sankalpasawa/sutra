"""D665 (P182, R-34): run j2-20261214-143319-2585's realization plan for a 22-item charter needed about 17,000 tokens; at 16,000
it was cut off twice and read as an empty plan (0 workflows). The planner may now write 32,000."""
from sutra_app.engine import j2_realization, llm


def test_the_planner_may_write_32000_tokens(monkeypatch):
    asked = {}

    def ask(system, user, mock, max_tokens=0, **kw):
        asked["max_tokens"] = max_tokens
        return "{}"
    monkeypatch.setattr(llm, "ask", ask)
    j2_realization.Session(log=lambda *_: None).ask("adaptation", "s", "u", lambda: "{}")
    assert asked["max_tokens"] == 32000
