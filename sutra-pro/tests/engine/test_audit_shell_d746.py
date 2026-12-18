"""D746 (P241): Audit gets Bash besides Read, Glob and Grep, in a fresh copy of the output folder, so it can run the work and judge what it
saw without changing the build. Without tools, Audit judges what it received, as before."""
import os

from sutra_app.engine import llm

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def built(run):
    os.makedirs(run._out_dir(), exist_ok=True)
    with open(os.path.join(run._out_dir(), "app.py"), "w") as f:
        f.write("print('ok')\n")


def test_audit_runs_commands_only_in_a_copy_of_the_output(inbox_run, monkeypatch):
    monkeypatch.setattr(llm, "tools_on", lambda: True)
    inbox_run.folder = True
    built(inbox_run)
    t = inbox_run._audit_shell()
    assert t["tools"] == ["Read", "Glob", "Grep", "Bash"] and t["allow"] == ["Read", "Glob", "Grep", "Bash"]
    assert t["cwd"] != inbox_run._out_dir() and open(os.path.join(t["cwd"], "app.py")).read() == "print('ok')\n"
    with open(os.path.join(t["cwd"], "app.py"), "w") as f:      # what Audit changes in its copy
        f.write("changed")
    assert open(os.path.join(inbox_run._out_dir(), "app.py")).read() == "print('ok')\n"
    t2 = inbox_run._audit_shell()      # the next Audit call gets a fresh copy
    assert open(os.path.join(t2["cwd"], "app.py")).read() == "print('ok')\n"


def test_every_audit_call_gets_the_shell_and_is_told_so(inbox_run, monkeypatch):
    monkeypatch.setattr(llm, "tools_on", lambda: True)
    inbox_run.folder = True
    built(inbox_run)
    seen = {}
    monkeypatch.setattr(inbox_run, "call", lambda fn, fmt, task, mock, **kw: seen.update(task=task, tools=kw.get("tools")) or {})
    inbox_run._audit_call("the output", [], "{}", "AUDIT: ", None)
    assert "Bash" in seen["tools"]["tools"] and "YOU CAN RUN COMMANDS" in seen["task"]
    monkeypatch.setattr(llm, "tools_on", lambda: False)      # no tools: Audit judges what it received, as before
    inbox_run._audit_call("the output", [], "{}", "AUDIT: ", None)
    assert seen["tools"] is None and "YOU CAN RUN COMMANDS" not in seen["task"]


def test_no_shell_without_tools(inbox_run, monkeypatch):
    monkeypatch.setattr(llm, "tools_on", lambda: False)
    inbox_run.folder = True
    built(inbox_run)
    assert inbox_run._audit_shell() is None
