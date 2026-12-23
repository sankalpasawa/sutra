"""D793 (P276, R-129): a program the team built that runs the signed-in Claude Code command line (`claude -p`) could not run in the sandbox:
`claude` was not on its PATH and its sign-in was locked (pulse-slack-29: "claude command not found"). A real run that declares
`sign_ins: ["claude"]` gets the program's own folder and its credential, read only, and api.anthropic.com; one that does not gets nothing
new. No model, no sandbox: the launch is captured before it would start."""
import json
import shlex
import sys

from test_engine_patches import j2ft  # noqa: F401

from sutra_app.connectors import discover
from sutra_app.engine import llm, winsandbox


def _fake_cli(tmp_path, monkeypatch):
    """A made-up Claude program inside an .app bundle, a link to it as the app finds it, and a file sign-in."""
    real = tmp_path / "share" / "claude.app" / "Contents" / "MacOS" / "claude"
    real.parent.mkdir(parents=True)
    real.write_text("#!/bin/sh\n")
    link = tmp_path / "bin" / "claude"
    link.parent.mkdir()
    link.symlink_to(real)
    conf = tmp_path / "claude-config"
    conf.mkdir()
    (conf / ".credentials.json").write_text("{}")
    (conf / "history.jsonl").write_text("other sessions")
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(conf))
    monkeypatch.setattr(discover, "connector_config", lambda data_dir, environ=None: type("C", (), {"claude_exe": str(link)})())
    return real.resolve(), conf


def test_a_declared_claude_sign_in_opens_its_program_and_credential_and_nothing_else(tmp_path, monkeypatch):
    real, conf = _fake_cli(tmp_path, monkeypatch)
    got = llm.sign_in_access(["claude"])
    bundle = str(real).split(".app/")[0] + ".app"
    assert got["path"] == [str(real.parent)], "the folder it really lives in, so `claude` is found by its name"
    assert bundle in got["reads"] and str(conf / ".credentials.json") in got["reads"]
    assert str(conf) not in got["reads"] and not any("history" in r for r in got["reads"]), "other sessions stay locked"
    assert (str(__import__("os").path.expanduser("~/Library/Keychains")) in got["reads"]) == (sys.platform == "darwin")
    assert got["hosts"] == ["api.anthropic.com"]
    assert llm.sign_in_access([]) == {"reads": [], "hosts": [], "path": [], "env": {}, "locked": ""}


def test_only_a_known_sign_in_is_accepted(j2ft, tmp_path):
    ok = j2ft.real_run_env_problems({"sign_ins": ["claude"]}, "", str(tmp_path))
    assert ok == []
    for bad in (["gh"], "claude", [1]):
        assert j2ft.real_run_env_problems({"sign_ins": bad}, "", str(tmp_path)) == ["real_run sign_ins must be a list of: claude"]
    assert j2ft.real_run_env_fields({"sign_ins": ["claude", "claude"]}) == {"sign_ins": ["claude"]}
    assert j2ft.real_run_env_fields({}) == {}


def _launch(j2ft, tmp_path, monkeypatch, rr_extra):
    seen = {}

    def capture(cmd, conf, run, extra=None, *, cwd, scratch):
        seen["conf"], seen["extra"] = json.load(open(conf)), dict(extra or {})
        return winsandbox.Launch([], refused="captured")

    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", shlex.join([sys.executable, "-c", "pass"]))
    monkeypatch.setattr(j2ft.llm, "sandbox_launch", capture)
    out, folder = tmp_path / "out", tmp_path / "folder"
    out.mkdir(parents=True)
    folder.mkdir()
    (out / "run.py").write_text("print(1)\n")
    res = j2ft.real_run(str(out), {"command": ["python3", "run.py"], "folder": str(folder), "hosts": ["slack.com"], **rr_extra}, 30)
    assert res["ran"] is False and "captured" in res["evidence"]
    return seen


def test_the_real_run_gets_the_sign_in_only_when_it_declared_it(j2ft, tmp_path, monkeypatch):
    real, conf = _fake_cli(tmp_path, monkeypatch)
    plain = _launch(j2ft, tmp_path / "a", monkeypatch, {})
    assert plain["conf"]["network"]["allowedDomains"] == ["slack.com"] and "PATH" not in plain["extra"]
    assert not any("claude" in r for r in plain["conf"]["filesystem"]["allowRead"])
    signed = _launch(j2ft, tmp_path / "b", monkeypatch, {"sign_ins": ["claude"]})
    assert signed["conf"]["network"]["allowedDomains"] == ["slack.com", "api.anthropic.com"]
    assert str(conf / ".credentials.json") in signed["conf"]["filesystem"]["allowRead"]
    assert not any("claude" in w for w in signed["conf"]["filesystem"]["allowWrite"]), "read only"
    assert signed["extra"]["PATH"].split(__import__("os").pathsep)[0] == str(real.parent)
