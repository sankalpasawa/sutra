"""D593: `/api/state` says when a live run has had nothing active for a while (`quiet: {seconds}`), so the team page can say Waiting instead of Working. The key is additive: it is absent in every
other case, so every recorded response is what it was. Display only: nothing here stops a run."""
import json
import os
import time

import pytest

from sutra_app.engine import views

pytestmark = pytest.mark.usefixtures("clean_env")

NOW = 1_800_000_000.0


@pytest.fixture
def run_dir(tmp_path):
    """A run folder whose snapshot.json was last written 2 hours before NOW."""
    path = tmp_path / "snapshot.json"
    path.write_text("{}", encoding="utf-8")
    os.utime(path, (NOW - 7200, NOW - 7200))
    return tmp_path


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    monkeypatch.setattr(views, "_wall", lambda: NOW)


def idle_snapshot(**more):
    return {"status": "running", "thinking": None, "lanes": [{"id": "W-1", "status": "idle"}, {"id": "W-2", "status": "blocked"}], "workflows": None, **more}


def ctx_of(run_dir, snap=None, mode="live", alive=True):
    return views.RunCtx(mode, "j2-x", str(run_dir), str(run_dir), "j2-x", None, snap=idle_snapshot() if snap is None else snap, extras={"pid": 1}, alive=alive, dept_id="web")


def body_of(ctx):
    reply = views.state(ctx, {})
    assert reply.code == 200
    return json.loads(reply.body)


def test_a_live_running_run_with_nothing_active_for_two_hours_says_so(run_dir):
    assert body_of(ctx_of(run_dir))["quiet"] == {"seconds": 7200}


@pytest.mark.parametrize("name, change", [
    ("somebody is thinking", {"snap": idle_snapshot(thinking="W-3")}),
    ("a lane is working", {"snap": idle_snapshot(lanes=[{"id": "W-1", "status": "idle"}, {"id": "W-2", "status": "working"}])}),
    ("the run waits for the owner", {"snap": idle_snapshot(status="waiting")}),
])
def test_the_key_is_absent_when_anything_is_active_or_the_run_is_not_live_and_running(run_dir, name, change):
    assert "quiet" not in body_of(ctx_of(run_dir, **change)), name


@pytest.mark.parametrize("change", [{"alive": False}, {"mode": "saved"}])
def test_a_run_whose_process_is_gone_and_a_saved_run_are_never_quiet(run_dir, change):
    ctx = ctx_of(run_dir, **change)
    assert views._quiet_seconds(ctx, dict(ctx.snap)) is None                                                       # asked of the rule itself: the state route turns a gone run's status into waiting first


def test_a_model_call_in_flight_is_active(run_dir):
    snap = {**idle_snapshot(), "live": {"identity": {"call": 1}}}
    assert views._quiet_seconds(ctx_of(run_dir), snap) is None


def test_a_run_that_changed_29_seconds_ago_is_not_quiet_and_30_is(run_dir):
    os.utime(run_dir / "snapshot.json", (NOW - 29, NOW - 29))
    assert "quiet" not in body_of(ctx_of(run_dir))
    os.utime(run_dir / "snapshot.json", (NOW - 30, NOW - 30))
    assert body_of(ctx_of(run_dir))["quiet"] == {"seconds": 30}


def test_a_missing_snapshot_file_means_no_quiet_key_and_no_error(tmp_path):
    assert "quiet" not in body_of(ctx_of(tmp_path))


def test_the_engines_quiet_threshold_is_the_orchestrators_silent_threshold():
    from sutra_app.orchestrator import runs
    assert views.QUIET_AFTER_S == runs.SILENT_AFTER_S == 30


def test_the_wall_clock_is_the_real_one_unless_a_test_says_otherwise(monkeypatch):
    monkeypatch.undo()
    assert abs(views._wall() - time.time()) < 5
