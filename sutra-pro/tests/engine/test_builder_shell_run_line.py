"""D628: a run on a computer where builders have no shell says so once, in its own feed, to the owner only (no agent reads it); any other run says nothing.

The host runs in-process on the live path with a scripted model port (no model is called); the port's word is the router port's `builder_shell_note`.
"""
import sys

from sutra_app.connectors.builder_shell import OFF_LINE
from sutra_app.engine import llm

from test_engine_host import BREW_LAB, QUIET, Running, j2, jsonl  # noqa: F401  (j2 is a fixture)


def live(monkeypatch, note) -> None:
    monkeypatch.delenv("STUDIO_MOCK")

    class Port(llm.ScriptedPort):
        def builder_shell_note(self):
            return note
    module = type(sys)("sutra_app.connectors.engine_port")
    module.make_port = lambda spec, *, usage_sink=None: Port(usage_sink=usage_sink)
    monkeypatch.setitem(sys.modules, "sutra_app.connectors.engine_port", module)


def test_the_run_says_it_once_and_only_to_the_owner(j2, make_run_dir, monkeypatch):
    live(monkeypatch, OFF_LINE)
    run_dir = make_run_dir(user_text=BREW_LAB, settings=QUIET)
    assert Running(run_dir).wait() == 0
    said = [m for m in jsonl(run_dir / "chat.jsonl") if m.get("text") == OFF_LINE]
    assert [(m.get("who"), m.get("humans_only")) for m in said] == [("system", True)]


def test_a_run_where_builders_have_a_shell_says_nothing(j2, make_run_dir, monkeypatch):
    live(monkeypatch, "")
    run_dir = make_run_dir(user_text=BREW_LAB, settings=QUIET)
    assert Running(run_dir).wait() == 0
    assert not [m for m in jsonl(run_dir / "chat.jsonl") if "no shell" in str(m.get("text"))]
