"""A direct chat turn can neither be lost to the test harness nor poison the tests after it (the CI flake of run 47736746664: one turn left in `direct_running.RUNNING` made 34 later tests
answer `409 busy`). Two lines of defence, each proved here:

1. the harness: `rig` holds ONE event loop for the whole test, so a turn (a task on the loop of the request that started it) is never cancelled before its worker thread picked it up;
2. `settle_direct_turns` (turn_guard.py): every turn is asked to stop and given time to END; one that does not is cleared out of the registry and named, so only its own test fails.

The reproduction is an anyio worker thread that is slow to look at its job (as on a loaded runner): `slow_worker_pickup` below. Without line 1 the turn never runs."""
from __future__ import annotations

import threading
import time

import pytest
from orchestrator.test_api_chat_v2 import H, rig, wait_for, world  # noqa: F401  (the fixtures of the chat v2 routes)
from orchestrator.turn_guard import SETTLE_S, settle_direct_turns
from orchestrator.turn_guard import slow_worker_pickup as slow_pickup

from sutra_app.connectors.chat_models import ChatEvent
from sutra_app.orchestrator import direct_running

PICKUP_S = 0.05          # how late a worker thread looks at the job it was handed: far longer than the few milliseconds an ended event loop needs to cancel the task that waits for it


@pytest.fixture
def slow_worker_pickup(monkeypatch):
    """Every anyio worker thread created while this test runs looks at its job `PICKUP_S` after it took it from its queue (turn_guard.slow_worker_pickup)."""
    slow_pickup(monkeypatch, PICKUP_S)


class AnsweringPort:
    """The legacy turn's port (`SUTRA_LIVE_V1` off): stream(sid, turn) answers at once."""

    def stream(self, sid, turn):
        yield ChatEvent(kind="turn_done", data={"text": "answered", "provider": "claude", "model": None, "usd": None, "blocks": [], "switched": None})

    def set_system(self, *a):
        return None

    def stop(self, sid):
        return False


@pytest.fixture(autouse=True)
def _clean_registry():
    """These tests register turns by hand: leave nothing behind whatever they assert."""
    yield
    for sid in list(direct_running.RUNNING):
        direct_running.end(sid)


# ---- line 1: the harness never loses a turn ---------------------------------------------------------------------------------------------------

def test_a_turn_is_answered_even_when_its_worker_thread_is_slow_to_pick_it_up(rig, slow_worker_pickup):
    client, world, chats, bus, services = rig
    sid = world.session_of["web"]
    services.chat_port = AnsweringPort()
    r = client.post(f"/api/chats/{sid}/direct", json={"text": "hello there"}, headers=H)
    assert r.status_code == 202
    assert wait_for(lambda: len(chats.messages(sid)) == 2 and not direct_running.answering(sid), 10)          # the reply is stored and the chat is free again
    assert [m.text for m in chats.messages(sid)] == ["hello there", "answered"]
    assert not direct_running.RUNNING


def test_two_sends_in_a_row_are_both_answered_under_the_same_slow_pickup(rig, slow_worker_pickup):
    client, world, chats, bus, services = rig
    sid = world.session_of["web"]
    services.chat_port = AnsweringPort()
    for count, line in ((2, "first"), (4, "second")):
        r = client.post(f"/api/chats/{sid}/direct", json={"text": line}, headers=H)
        assert r.status_code == 202, r.text                                       # a lost first turn would answer the second send 409 busy
        assert wait_for(lambda: len(chats.messages(sid)) == count and not direct_running.answering(sid), 10)


# ---- line 2: the guard waits for the END, asks for a stop, and never leaves the registry dirty --------------------------------------------------

class Turn:
    """A turn as the registry sees it: claimed, then ended by a worker thread `after` seconds after the stop token was requested (never, when `after` is None)."""

    def __init__(self, sid, after):
        self.sid, self.after = sid, after
        self.started = direct_running.begin_turn(sid, f"client-{sid}")
        assert isinstance(self.started, direct_running.Started)
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def run(self):
        if self.after is None:
            return
        while not self.started.token.requested:
            time.sleep(0.005)
        time.sleep(self.after)
        direct_running.end(self.sid)


def test_the_guard_asks_every_turn_to_stop_and_returns_none_once_they_have_ended():
    turns = [Turn("cs_guard_a", 0.05), Turn("cs_guard_b", 0.05)]
    assert settle_direct_turns(5) is None
    assert all(t.started.token.requested for t in turns) and not direct_running.RUNNING
    for t in turns:
        t.thread.join(2)


def test_the_guard_waits_for_a_slow_turn_to_end_and_does_not_clear_it_early():
    turn = Turn("cs_guard_slow", 0.5)
    began = time.monotonic()
    assert settle_direct_turns(10) is None
    assert time.monotonic() - began >= 0.5                                                  # it waited for the turn's own end
    turn.thread.join(2)


def test_a_turn_that_never_ends_is_cleared_and_named_so_the_next_test_starts_clean():
    Turn("cs_guard_lost", None)
    direct_running.attach("cs_guard_lost", 41)
    direct_running.bind("cs_guard_lost", object())
    began = time.monotonic()
    lost = settle_direct_turns(0.3)
    assert time.monotonic() - began >= 0.3                                                  # it did wait out its bound first
    assert lost is not None and "cs_guard_lost" in lost and "0.3 s" in lost and "1 direct chat turn(s)" in lost
    assert not direct_running.RUNNING and not direct_running.answering("cs_guard_lost")
    assert direct_running.token_of("cs_guard_lost") is None and direct_running.client_of("cs_guard_lost") is None
    assert direct_running.turn_of("cs_guard_lost") is None and direct_running.live_of("cs_guard_lost") is None
    assert isinstance(direct_running.begin_turn("cs_guard_lost"), direct_running.Started)    # the next test's send is not 409 busy


def test_with_nothing_registered_the_guard_returns_at_once():
    began = time.monotonic()
    assert settle_direct_turns() is None
    assert time.monotonic() - began < 1


def test_the_bound_is_generous_enough_for_a_loaded_runner():
    assert SETTLE_S >= 60                                                                   # the observed flake was a 10 s bound


def test_the_backstop_runs_for_every_test_of_the_folder(request):
    assert "_no_direct_turn_outlives_its_test" in request.fixturenames
