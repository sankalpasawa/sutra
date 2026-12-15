"""D688 (R-53): a product's real or dry run reading does not use up the run's working time.

Run e3d7 was stopped at 5 hours of working time in the middle of a dry run that Sutra itself had given 2 hours to read.
"""
import sys
import subprocess

import pytest

from sutra_app.engine import llm
from sutra_app.engine import j2


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


def test_time_inside_a_hold_does_not_count():
    c = Clock()
    m = llm.NodeMeter(wall_s=100, clock=c)
    c.t = 90
    with m.hold():
        c.t = 500                     # a long read: past the limit while it runs
        m.check()                     # no NodeCapReached
        with m.hold():                # nested holds count once
            c.t = 600
    m.check()                         # 510 s held: deadline is now 610
    c.t = 615
    with pytest.raises(llm.NodeCapReached):
        m.check()


def test_run_progress_holds_the_configured_meter(monkeypatch):
    c = Clock()
    m = llm.NodeMeter(wall_s=10, clock=c)
    monkeypatch.setattr(llm, "_METER", m)

    def slow(*a, **k):
        c.t = 1000                    # the read takes far longer than the working time left
        return subprocess.CompletedProcess(a, 0, "", "")
    monkeypatch.setattr(j2.subprocess, "run", slow)
    j2.run_progress([sys.executable, "-c", "0"], ".", 5, None)
    m.check()                         # not stopped: the read did not count
    assert m._held == 0 and m._held_at is None


def test_no_meter_is_nothing_to_hold(monkeypatch):
    monkeypatch.setattr(llm, "_METER", None)
    with llm.meter_hold():
        pass
