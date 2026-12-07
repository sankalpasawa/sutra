"""No direct chat turn may outlive its test, and a turn that does must not poison the next test (the CI flake of run 47736746664).

`direct_running.RUNNING` is a process-wide registry: a turn adds its chat when it starts and removes it as the very last step of the turn. One entry left behind answers every
later send to that chat with `409 busy`, whichever test sends it, and `--reruns` cannot help because the registry stays dirty. On that run one lost turn turned 1 problem into 34
(15 failures, 19 teardown errors).

The cause was in the harness, not in the turn. A direct turn is a task the route creates on the event loop of the request that starts it, and a `TestClient` that is not entered
(`with client:`) gives each request a loop of its own that ends with the request. A loop that ends cancels its tasks; anyio's worker thread skips a job whose future is already
cancelled; so on a loaded runner, where the thread was slow to look at its job, the turn's body never ran and its entry was never removed. `rig` now holds one loop for the whole
test, as the real server does; `settle_direct_turns` is the second line: it waits for every turn to END and, when one has not, empties the registry and says so, so that only
the test that lost the turn fails."""
from __future__ import annotations

import time

from anyio._backends import _asyncio

from sutra_app.orchestrator import direct_running

SETTLE_S = 60.0          # how long a test's teardown waits for its turns to end (a turn that was asked to stop ends in well under a second, even on a loaded runner)


def settle_direct_turns(seconds: float = SETTLE_S, poll: float = 0.02) -> str | None:
    """Ask every turn that is answering to stop and wait for it to END (the registry empties itself). Returns None when all ended. When one has not ended after `seconds`, every
    entry is removed (`direct_running.end`, which drops the claim, the token, the client id and the live turn together) and the sentence for the test to fail with is returned."""
    for sid in list(direct_running.RUNNING):
        token = direct_running.token_of(sid)
        if token is not None:
            token.request()
    end = time.monotonic() + seconds
    while direct_running.RUNNING and time.monotonic() < end:
        time.sleep(poll)
    left = sorted(direct_running.RUNNING)
    if not left:
        return None
    for sid in left:
        direct_running.end(sid)
    return (f"{len(left)} direct chat turn(s) still registered {seconds:g} s after Stop was asked ({', '.join(left)}): the turn never ended. The registry was emptied so the next "
            "test starts clean; this test is the one that lost its turn (is the event loop of the request that started it still alive? see tests/orchestrator/turn_guard.py).")


def slow_worker_pickup(monkeypatch, seconds: float) -> None:
    """The reproduction of that CI failure, on any machine: every anyio worker thread created from now on looks at its job `seconds` after it took it from its queue, as a thread does on a
    loaded runner (anyio checks the job's future only then: `if not future.cancelled()`). `PICKUP_S` in test_direct_turn_guard.py is the value its tests use; to see the harm without
    the fix, run any chat test with `SUTRA_TEST_SLOW_WORKER_S=0.02` (tests/orchestrator/conftest.py) against a `rig` whose client is not entered."""
    original = _asyncio.WorkerThread.__init__

    def slow_init(self, *args, **kwargs):
        original(self, *args, **kwargs)
        take = self.queue.get

        def slow_take(*a, **kw):
            item = take(*a, **kw)
            if item is not None:
                time.sleep(seconds)
            return item

        self.queue.get = slow_take

    monkeypatch.setattr(_asyncio.WorkerThread, "__init__", slow_init)
