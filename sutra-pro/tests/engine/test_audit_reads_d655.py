"""D655 (P175, R-12): a folder too big for Audit's prompt: Audit gets read-only tools in the output folder (run e754 v26: 794,148
characters, 600,000 of room, 15 files not received)."""
from sutra_app.engine import llm

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def test_audit_gets_read_only_tools_in_the_output_folder(inbox_run, monkeypatch):
    monkeypatch.setattr(llm, "tools_on", lambda: True)
    inbox_run.folder = True
    t = inbox_run._audit_tools()
    assert t["tools"] == ["Read", "Glob", "Grep"] and t["allow"] == ["Read", "Glob", "Grep"]
    assert t["cwd"] == inbox_run._out_dir() and t["root"] == inbox_run.dir


def test_no_tools_when_tools_are_off(inbox_run, monkeypatch):
    monkeypatch.setattr(llm, "tools_on", lambda: False)
    inbox_run.folder = True
    assert inbox_run._audit_tools() is None
