"""D641 (P162): a real run and its dry run get their own time limit, not the AI call's 600 s. Run j2-20261201-061907-2f03 read
only 1 of 5 mailboxes in its real run: three stopped at their own time limit, squeezed under the 600 s the run was given."""
import inspect

import pytest

from sutra_app.engine import j2


def test_p291_the_default_is_no_limit_not_the_ai_calls_limit(monkeypatch):
    """P291 (D810, the owner 22 Dec): no limit by default, was an hour. None, never 0: subprocess.run(timeout=0) stops at once."""
    monkeypatch.delenv("J2_REAL_RUN_TIMEOUT", raising=False)
    monkeypatch.setenv("J2_BUILDER_TIMEOUT", "600")
    assert j2.real_run_timeout({"command": ["python3", "run.py"]}) is None
    monkeypatch.setenv("J2_REAL_RUN_TIMEOUT", "0")
    assert j2.real_run_timeout({}) is None
    p = j2.run_progress(["/bin/sh", "-c", "sleep 0.2; echo ok"], ".", j2.real_run_timeout({}), None)
    assert p.returncode == 0 and p.stdout.strip() == "ok"      # no limit really means none


@pytest.mark.parametrize("given,expected", [(7200, 7200), (90.5, 90.5), (0, None), (-5, None), ("7200", None), (True, None)])
def test_p162_the_plan_may_ask_for_its_own_limit(monkeypatch, given, expected):
    monkeypatch.delenv("J2_REAL_RUN_TIMEOUT", raising=False)
    assert j2.real_run_timeout({"timeout": given}) == expected


def test_p162_the_setting_moves_the_default(monkeypatch):
    monkeypatch.setenv("J2_REAL_RUN_TIMEOUT", "5400")
    assert j2.real_run_timeout({}) == 5400


def test_p162_the_real_run_and_the_dry_run_use_it_and_the_planner_is_told():
    assert "real_run(self._out_dir(), rr, real_run_timeout(rr), capture," in inspect.getsource(j2.J2Run._real_run_once)      # P203 (D691): and progress
    assert "real_run(out, dry, real_run_timeout(rr), capture, guard=guard," in inspect.getsource(j2.J2Run._dry_run_once)
    assert '"timeout"' in j2.REAL_RUN_TIME_RULE
