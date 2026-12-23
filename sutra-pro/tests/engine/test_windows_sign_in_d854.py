"""D854 (P311): a real run that declared the Claude sign-in never started on Windows (beta run j2-20261222-112154-8aee): srt's grant on the
profile leaves `.claude` out and refuses a launch that names a file in it, the app keeps the bare name `claude` there so its folder was
not on PATH, and the sandbox is a user of its own whose home holds no sign-in. No model, no sandbox: the launch is captured."""
import json
import os
import shlex
import subprocess
import sys

import pytest
from test_engine_patches import j2ft  # noqa: F401

from sutra_app.connectors import discover
from sutra_app.engine import llm, winsandbox


@pytest.fixture
def signed_in(tmp_path, monkeypatch):
    """A made-up Claude program on PATH, which discovery names by its bare name as on Windows, and a file sign-in."""
    bin_dir, conf = tmp_path / "bin", tmp_path / "claude-config"
    bin_dir.mkdir()
    conf.mkdir()
    exe = bin_dir / ("claude.exe" if os.name == "nt" else "claude")
    exe.write_text("")
    exe.chmod(0o755)
    (conf / ".credentials.json").write_text("{}")
    (conf / "history.jsonl").write_text("other sessions")
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(conf))
    monkeypatch.setenv("PATH", str(bin_dir) + os.pathsep + os.environ.get("PATH", ""))
    monkeypatch.setattr(discover, "connector_config", lambda data_dir, environ=None: type("C", (), {"claude_exe": "claude"})())
    monkeypatch.setattr(winsandbox, "is_windows", lambda: True)
    return os.path.realpath(bin_dir), str(conf / ".credentials.json")


def test_a_bare_name_is_looked_up_and_the_sign_in_is_named(signed_in, monkeypatch):
    folder, credential = signed_in
    got = llm.sign_in_access(["claude"])
    assert got["path"] == [folder] and folder in got["reads"], "the program's folder, though discovery gave only its name"
    assert credential in got["reads"] and got["locked"] == credential
    assert got["env"] == {"CLAUDE_CONFIG_DIR": os.path.dirname(credential)}, "the sandbox account's own home has no sign-in"
    assert not any("history" in r or r == os.path.dirname(credential) for r in got["reads"]), "other sessions stay locked"
    nothing = llm.sign_in_access([])
    assert nothing["locked"] == "" and nothing["env"] == {}
    monkeypatch.setattr(winsandbox, "is_windows", lambda: False)
    elsewhere = llm.sign_in_access(["claude"])
    assert elsewhere["locked"] == "" and elsewhere["env"] == {}, "macOS and Linux run as the owner: nothing changes there"


def test_the_launcher_is_told_one_file_and_only_when_asked(monkeypatch):
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)
    monkeypatch.setattr(winsandbox, "is_windows", lambda: False)
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: (["node", "srt.mjs"], None, "x"))
    file = r"C:\Users\Some One\.claude\.credentials.json"
    assert shlex.split(llm.sandbox_cmd()) == ["node", "srt.mjs"]
    assert shlex.split(llm.sandbox_cmd(sign_in=file)) == ["node", "srt.mjs", llm.READ_SIGN_IN, file]
    assert shlex.split(llm.sandbox_cmd(any_host=True, sign_in=file)) == ["node", "srt.mjs", llm.ANY_HOST, llm.READ_SIGN_IN, file]
    monkeypatch.setattr(llm, "bundled_srt", lambda environ=None: ([], "broken", "x"))
    assert llm.READ_SIGN_IN not in llm.sandbox_cmd(sign_in=file), "a sandbox that cannot start is still the refusal"


def test_the_launcher_takes_its_own_words_out_before_srt_reads_the_line():
    argv, problem, _ = llm.bundled_srt()
    if problem:
        pytest.skip(problem)
    done = subprocess.run([*argv, llm.ANY_HOST, llm.READ_SIGN_IN, "a file", "--help"], capture_output=True, text=True, timeout=120, env=llm.node_env())
    assert done.returncode == 0 and "Usage: srt" in done.stdout, done.stderr


def _real_run(j2ft, tmp_path, monkeypatch, extra):
    seen = {}

    def capture(cmd, conf, run, more=None, *, cwd, scratch):
        with open(conf, encoding="utf-8") as f:
            seen.update(cmd=shlex.split(cmd), fs=json.load(f)["filesystem"], extra=dict(more or {}))
        return winsandbox.Launch([], refused="captured")

    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setattr(j2ft.llm, "sandbox_cmd", lambda **asked: shlex.join(["srt", *(f"{k}={v}" for k, v in asked.items())]))
    monkeypatch.setattr(j2ft.llm, "sandbox_launch", capture)
    out, folder = tmp_path / "out", tmp_path / "folder"
    out.mkdir(parents=True)
    folder.mkdir()
    (out / "run.py").write_text("print(1)\n")
    res = j2ft.real_run(str(out), {"command": [sys.executable, "run.py"], "folder": str(folder), "hosts": [], **extra}, 30)
    assert res["ran"] is False and "captured" in res["evidence"], res
    return seen


def test_only_a_real_run_that_declared_the_sign_in_asks_for_the_file(j2ft, tmp_path, monkeypatch, signed_in):
    folder, credential = signed_in
    plain = _real_run(j2ft, tmp_path / "a", monkeypatch, {})
    assert plain["cmd"] == ["srt"] and "CLAUDE_CONFIG_DIR" not in plain["extra"] and credential not in plain["fs"]["allowRead"]
    signed = _real_run(j2ft, tmp_path / "b", monkeypatch, {"sign_ins": ["claude"]})
    assert signed["cmd"] == ["srt", f"sign_in={credential}"]
    assert signed["extra"]["CLAUDE_CONFIG_DIR"] == os.path.dirname(credential)
    assert signed["extra"]["PATH"].split(os.pathsep)[0] == folder
    assert credential in signed["fs"]["allowRead"] and not any(".credentials" in w or "claude-config" in w for w in signed["fs"]["allowWrite"]), "read only"
