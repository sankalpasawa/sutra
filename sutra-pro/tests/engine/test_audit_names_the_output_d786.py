"""D786 (P274):Audit's prompt for a folder asks what was read or run, not what "the text says", and names no D-5 rule that no
rubric has."""
import os

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def test_a_folder_audit_is_asked_what_it_read_or_ran(inbox_run, monkeypatch):
    inbox_run.folder = True
    os.makedirs(inbox_run._out_dir(), exist_ok=True)
    with open(os.path.join(inbox_run._out_dir(), "app.py"), "w") as f:
        f.write("print('ok')\n")
    seen = {}
    monkeypatch.setattr(inbox_run, "_audit_call", lambda doc, crit, fmt, task, mock, **kw: seen.update(fmt=fmt, task=task) or {"read": "x"})
    inbox_run._audit_doc("app.py", ["It prints ok"])
    assert "what you read or ran" in seen["fmt"] and "the text says" not in seen["fmt"] and "D-5" not in seen["fmt"]
    assert "each section" not in seen["fmt"] and "from the text" not in seen["task"]
