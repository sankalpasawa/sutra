"""D806 (P289): pulse-slack-31's Audit could not run the build's tests: its shell had the system Python 3.9 without pytest, and the build's own
environment sits in the app's data folder, which every tools call is denied. Audit's shell now gets that environment to read (never to write)
and is told its Python; with no ready environment nothing changes."""
import os

from sutra_app.connectors.claude import run_tools_settings
from sutra_app.engine import llm
from sutra_app.engine.port import ToolGrant

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def built(run):
    os.makedirs(run._out_dir(), exist_ok=True)
    with open(os.path.join(run._out_dir(), "app.py"), "w") as f:
        f.write("print('ok')\n")


def test_audit_shell_reads_the_builds_own_environment_and_is_told_its_python(inbox_run, j2ft, monkeypatch):
    monkeypatch.setattr(llm, "tools_on", lambda: True)
    inbox_run.folder = True
    built(inbox_run)
    env = {"ready": True, "python": "/data/envs/abc/bin/python", "reads": ["/data/envs/abc", "/py/base"]}
    monkeypatch.setattr(j2ft.j2_runenv, "plan", lambda out: env)
    t = inbox_run._audit_shell()
    assert t["reads"] == ["/data/envs/abc", "/py/base"] and t["python"] == "/data/envs/abc/bin/python"
    seen = {}
    monkeypatch.setattr(inbox_run, "call", lambda fn, fmt, task, mock, **kw: seen.update(task=task) or {})
    inbox_run._audit_call("the output", [], "{}", "AUDIT: ", None)
    assert "The build's own Python, with its packages installed, is /data/envs/abc/bin/python" in seen["task"]
    for plan in (None, {"ready": False, "python": "/x", "reads": ["/x"]}):      # no environment, or not installed: as before
        monkeypatch.setattr(j2ft.j2_runenv, "plan", lambda out, plan=plan: plan)
        t = inbox_run._audit_shell()
        assert t["reads"] == [] and t["python"] is None
        inbox_run._audit_call("the output", [], "{}", "AUDIT: ", None)
        assert "The build's own Python" not in seen["task"]


def test_the_sandbox_lets_the_reads_be_read_never_written(tmp_path):
    cwd = tmp_path / "run" / "audit"
    cwd.mkdir(parents=True)
    g = ToolGrant(tools=("Bash",), allow=("Bash",), cwd=str(cwd), root=str(tmp_path / "run"), usd=1.0, log_chars=10, sandbox=True,
                  confined=True, reads=("/data/envs/abc",))
    fs = run_tools_settings(g)["sandbox"]["filesystem"]
    assert os.path.realpath("/data/envs/abc") in fs["allowRead"] and os.path.realpath("/data/envs/abc") not in fs["allowWrite"]
    assert fs["allowWrite"] == [os.path.realpath(str(cwd))]
