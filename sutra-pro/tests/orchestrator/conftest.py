"""Fixtures of the orchestrator tests: `settings`, `clock`, `ids`, `events`, `db`. Fixtures only (design 7).

`settings` points at a temp data dir and a fixed token; `db` is a migrated file database whose commits land in `events`.
tests/library holds the builders of atoms and nodes (it has no __init__.py, so its folder goes on sys.path here)."""
import os
import sys
from pathlib import Path

import pytest
from orchestrator.turn_guard import settle_direct_turns, slow_worker_pickup

from sutra_app.config import Settings
from sutra_app.orchestrator.db import Database
from sutra_app.orchestrator.testing import EventCollector, FakeClock, FakeIds

_LIBRARY_TESTS = str(Path(__file__).resolve().parents[1] / "library")
if _LIBRARY_TESTS not in sys.path:
    sys.path.append(_LIBRARY_TESTS)

TOKEN = "test-token-0123456789abcdef"


@pytest.fixture
def settings(tmp_path) -> Settings:
    # `live_v1=False`: the tests of the folder that were written before the live chat (D235 made it the default) exercise the legacy `chat.partial` path, which stays
    # supported with SUTRA_LIVE_V1=0; the live path has its own tests, which turn the flag on themselves
    return Settings.load({}, data_dir=tmp_path / "data", token=TOKEN, env_file=tmp_path / "none.env", live_v1=False)


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def ids(clock) -> FakeIds:
    return FakeIds(clock)


@pytest.fixture
def events() -> EventCollector:
    return EventCollector()


@pytest.fixture
def db(settings, events, clock):
    database = Database(settings.db_path, events, clock=clock)
    database.migrate()
    yield database
    database.close()


@pytest.fixture(autouse=True)
def _no_direct_turn_outlives_its_test():
    """The backstop of tests/orchestrator/turn_guard.py for every test of the folder, whichever fixtures it used: when it ends, no direct chat turn is still registered. A turn that
    has not ended is cleared out of the registry and fails this test only, so the next one never meets a chat that is "already answering". (A fixture that starts turns settles
    them itself, earlier, before it closes what the turns use: `live`, `real`.)"""
    yield
    lost = settle_direct_turns()
    assert lost is None, lost


@pytest.fixture(autouse=True)
def _slow_worker_pickup_when_asked(monkeypatch):
    """`SUTRA_TEST_SLOW_WORKER_S=0.02 scripts/py -m pytest <chat tests>`: every worker thread is that slow to look at its job (a loaded CI runner on demand; see turn_guard.py).
    Off unless set."""
    seconds = float(os.environ.get("SUTRA_TEST_SLOW_WORKER_S", "0") or 0)
    if seconds > 0:
        slow_worker_pickup(monkeypatch, seconds)
