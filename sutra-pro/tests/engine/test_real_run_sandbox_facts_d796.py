"""D796 (P279, R-132): pulse-slack-30 (j2-20261221-154414-f991). The Gmail client (httplib2 without PySocks) went around the sandbox's proxy
and failed with "Unable to find the server at oauth2.googleapis.com"; nothing had told the team that the real run reaches the internet only
through that proxy, or that its home folder is locked. The builder and the planner now get the sandbox's facts as code makes it, and the
facts are checked here against the settings real_run hands the sandbox, so the words cannot drift from the code."""
import json
import os
import shlex
import sys

import pytest

from test_engine_patches import j2ft  # noqa: F401

from sutra_app.engine import j2 as engine, winsandbox

pytestmark = pytest.mark.skipif(os.name == "nt", reason="Windows' own sandbox is another; nothing is said there (D796)")


def test_the_builder_and_the_planner_are_told_the_same_sandbox_facts():
    facts = engine.REAL_RUN_SANDBOX_FACTS
    assert facts and facts in engine.SCRIPT_NET_RULE and facts in engine.REAL_RUN_NET_RULE
    for fact in ("HTTPS_PROXY", "no direct name lookup", "403 host is not on the allow list", "home folder can be neither read nor written",
                 "TMPDIR", "Nobody can type", "requirements.txt"):
        assert fact in facts


def test_the_facts_match_what_real_run_hands_the_sandbox(j2ft, tmp_path, monkeypatch):
    seen = {}

    def capture(cmd, conf, run, extra=None, *, cwd, scratch):
        seen["conf"], seen["extra"] = json.load(open(conf)), dict(extra or {})
        return winsandbox.Launch([], refused="captured")

    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", shlex.join([sys.executable, "-c", "pass"]))
    monkeypatch.setattr(j2ft.llm, "sandbox_launch", capture)
    out, folder = tmp_path / "out", tmp_path / "folder"
    out.mkdir()
    folder.mkdir()
    (out / "run.py").write_text("print(1)\n")
    j2ft.real_run(str(out), {"command": ["python3", "run.py"], "folder": str(folder), "hosts": ["slack.com"]}, 30)
    fs, net = seen["conf"]["filesystem"], seen["conf"]["network"]
    assert net["allowedDomains"] == ["slack.com"]      # only the listed hosts
    assert fs["denyRead"] == ["~"]      # the home folder is locked
    assert set(fs["allowWrite"]) == {str(folder.resolve()), seen["extra"]["TMPDIR"]}      # writes: its folder and TMPDIR only
