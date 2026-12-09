"""The node meter (MAN-9, D272): what one node of a project has spent across ALL its calls (calls, dollars, wall time), checked before every call, and the allowance each call may still use. A run with
no node has no meter and sends the allowance it always sent: none."""
import pytest

from sutra_app.engine import llm
from sutra_app.engine.llm import NodeCapReached, NodeMeter
from sutra_app.engine.port import CompletionResult, ModelError, PortInfo, PreflightResult

pytestmark = pytest.mark.usefixtures("clean_env", "llm_reset")


class Port:
    def __init__(self, usd=0.25, fail=None):
        self.requests, self.usd, self.fail = [], usd, fail

    def describe(self):
        return PortInfo(provider="claude", model="sonnet", mock=False)

    def preflight(self):
        return PreflightResult(ok=True, message="ok", providers=[])

    def complete(self, req, on_progress=None):
        self.requests.append(req)
        if self.fail:
            raise self.fail
        return CompletionResult(text="reply", usd=self.usd, provider="claude", model="sonnet")


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def ask():
    return llm.ask("sys", "user", None)


def test_with_no_meter_the_allowance_is_none_as_it_always_was():
    port = Port()
    llm.configure(port, mock=False)
    assert ask() == "reply" and port.requests[0].allowance is None


def test_the_calls_cap_is_cumulative_and_the_call_past_it_is_never_made():
    port, meter = Port(), NodeMeter(max_calls=3)
    llm.configure(port, mock=False, meter=meter)
    for _ in range(3):
        ask()
    with pytest.raises(NodeCapReached) as stopped:
        ask()
    assert stopped.value.which == "calls" and len(port.requests) == 3 and meter.reached == "calls" and isinstance(stopped.value, ModelError) and stopped.value.retryable is False
    assert [r.allowance.max_calls for r in port.requests] == [3, 2, 1]                          # what one request may still use shrinks


def test_the_dollar_cap_counts_what_the_provider_reported_and_stops_the_next_call():
    port, meter = Port(usd=0.6), NodeMeter(max_usd=1.0)
    llm.configure(port, mock=False, meter=meter)
    ask()
    ask()                                                                                      # 1.2 spent: over
    with pytest.raises(NodeCapReached) as stopped:
        ask()
    assert stopped.value.which == "usd" and port.requests[1].allowance.max_usd == pytest.approx(0.4) and meter.usd == pytest.approx(1.2)


def test_the_wall_clock_cap_is_a_deadline_on_every_request_and_stops_calls_after_it():
    clock, port = Clock(), Port()
    meter = NodeMeter(wall_s=60, clock=clock)
    llm.configure(port, mock=False, meter=meter)
    ask()
    assert port.requests[0].allowance.deadline == 1060.0
    clock.now = 1061.0
    with pytest.raises(NodeCapReached) as stopped:
        ask()
    assert stopped.value.which == "wall" and len(port.requests) == 1


def test_a_failed_call_counts_as_a_call_and_a_cap_of_none_is_never_checked():
    port, meter = Port(fail=ModelError("boom")), NodeMeter(max_calls=2)
    llm.configure(port, mock=False, meter=meter)
    for _ in range(2):
        with pytest.raises(ModelError):
            ask()
    with pytest.raises(NodeCapReached):
        ask()
    free = NodeMeter()
    llm.configure(Port(), mock=False, meter=free)
    for _ in range(50):
        ask()
    assert free.reached is None and free.allowance().max_calls is None and free.allowance().deadline is None


def test_configure_without_a_meter_clears_the_one_before():
    llm.configure(Port(), mock=False, meter=NodeMeter(max_calls=1))
    llm.configure(Port(), mock=False)
    port = Port()
    llm.configure(port, mock=False)
    ask()
    ask()
    assert len(port.requests) == 2 and port.requests[1].allowance is None


def test_two_threads_cannot_both_take_the_last_call():
    import threading
    meter = NodeMeter(max_calls=500)
    taken, refused, lock = [], [], threading.Lock()

    def work():
        for _ in range(200):
            try:
                meter.begin()
                with lock:
                    taken.append(1)
            except NodeCapReached:
                with lock:
                    refused.append(1)
    threads = [threading.Thread(target=work) for _ in range(8)]
    [th.start() for th in threads]
    [th.join() for th in threads]
    assert len(taken) == 500 and len(refused) == 1100 and meter.calls == 500


def test_the_words_of_a_cap_are_plain():
    assert llm.CAP_WORDS == {"calls": "used up its model calls", "usd": "used up its dollars", "wall": "ran out of time"}


def test_a_call_that_waited_for_a_machine_wide_slot_and_gave_up_is_not_counted():                              # PB-14
    from sutra_app.connectors.errors import OverloadedError
    busy = OverloadedError("the claude program is busy with other work on this computer", provider="claude", detail={"slots": True})
    port, meter = Port(fail=busy), NodeMeter(max_calls=3)
    llm.configure(port, mock=False, meter=meter)
    for _ in range(5):
        with pytest.raises(OverloadedError):
            ask()
    assert meter.calls == 0                                                                                    # five waits that never started a program used none of the three calls
    port.fail = ModelError("a real failure")
    with pytest.raises(ModelError):
        ask()
    assert meter.calls == 1                                                                                    # a call that did start and failed is still a call


# ---- D610: the wall clock does not run while the run waits for the Requester -----------------------------------------------------------------------------------------------------------
def test_the_wall_clock_does_not_run_while_the_meter_is_paused():
    clock, port = Clock(), Port()
    meter = NodeMeter(wall_s=60, clock=clock)
    llm.configure(port, mock=False, meter=meter)
    ask()
    meter.pause()
    clock.now = 1000.0 + 90000                              # the Requester answers a day later
    meter.resume()
    ask()                                                   # still inside its 60 s of working time
    assert len(port.requests) == 2 and meter.reached is None
    assert port.requests[1].allowance.deadline == 1060.0 + 90000


def test_working_time_either_side_of_a_pause_still_counts():
    clock, port = Clock(), Port()
    meter = NodeMeter(wall_s=60, clock=clock)
    llm.configure(port, mock=False, meter=meter)
    clock.now += 20
    meter.pause()
    clock.now += 5000
    meter.resume()
    clock.now += 41                                         # 20 + 41 = 61 s of work
    with pytest.raises(NodeCapReached) as stopped:
        ask()
    assert stopped.value.which == "wall" and port.requests == []


def test_a_paused_meter_is_not_over_and_a_call_resumes_it():
    clock, port = Clock(), Port()
    meter = NodeMeter(wall_s=60, clock=clock)
    llm.configure(port, mock=False, meter=meter)
    meter.pause()
    clock.now += 10 ** 6
    meter.check()                                           # a read while waiting never stops the node
    assert meter.paused is True
    ask()                                                   # a call starting means the run is working again
    assert meter.paused is False and meter.calls == 1 and meter.waited_s == pytest.approx(10 ** 6)


def test_a_meter_that_was_over_its_wall_when_it_paused_stays_over():
    clock = Clock()
    meter = NodeMeter(wall_s=60, clock=clock)
    clock.now += 70
    meter.pause()
    clock.now += 10
    with pytest.raises(NodeCapReached) as stopped:
        meter.check()
    assert stopped.value.which == "wall"


def test_pause_and_resume_are_idempotent_and_waited_s_adds_up():
    clock = Clock()
    meter = NodeMeter(wall_s=60, clock=clock)
    meter.pause()
    clock.now += 30
    meter.pause()                                           # a second pause does not restart the wait
    clock.now += 20
    assert meter.waited_s == pytest.approx(50)
    meter.resume()
    meter.resume()
    assert meter.waited_s == pytest.approx(50) and meter.paused is False


def test_the_limits_in_plain_words():
    assert NodeMeter(wall_s=18000).limit_words("wall") == "5 hours of working time"
    assert NodeMeter(wall_s=3600).limit_words("wall") == "1 hour of working time"
    assert NodeMeter(wall_s=1800).limit_words("wall") == "30 minutes of working time"
    assert NodeMeter(wall_s=60).limit_words("wall") == "1 minute of working time"
    assert NodeMeter(wall_s=90).limit_words("wall") == "90 seconds of working time"
    assert NodeMeter(max_calls=400).limit_words("calls") == "400 model calls"
    assert NodeMeter(max_calls=1).limit_words("calls") == "1 model call"
    assert NodeMeter(max_usd=2.5).limit_words("usd") == "$2.5"
    assert [NodeMeter().limit_words(which) for which in sorted(llm.CAP_WORDS)] == ["", "", ""]                 # a limit the meter does not have is not named: no value is made up


# ---- D610: the outcome of a cap stop is built and read in one place (llm.cap_outcome, llm.cap_reached) ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("which", sorted(llm.CAP_WORDS))
def test_a_cap_outcome_reads_back_as_the_cap_and_its_limit(which):
    assert llm.cap_reached(llm.cap_outcome(which, "a limit in words")) == (which, "a limit in words")
    assert llm.cap_reached(llm.cap_outcome(which)) == (which, "")                       # an older engine wrote no value


@pytest.mark.parametrize("text", ["", "stopped: stopped on request", "stopped: this step reached a limit", "ModelError: quota", "this step ran out of time",
                                  "stopped: this step ran out of time (limit: 1 hour) and more"])
def test_an_outcome_that_is_not_a_cap_stop_is_not_read_as_one(text):
    assert llm.cap_reached(text) is None


@pytest.mark.parametrize("which", sorted(llm.CAP_WORDS))
@pytest.mark.parametrize("tail", [".", ". ", " ", "..", " ."])
def test_a_cap_outcome_a_host_ended_with_a_period_or_a_space_is_still_read(which, tail):
    """Review of 0.17.4 wave 3: the reader tolerates a closing period and spaces (an engine or a host that wrote one); without it such a stop is not read
    as a cap and the step is tried again against the same limit (D272)."""
    assert llm.cap_reached(llm.cap_outcome(which, "a limit in words") + tail) == (which, "a limit in words")
    assert llm.cap_reached(llm.cap_outcome(which) + tail) == (which, "")


def test_a_cap_stop_is_read_from_the_cap_words_alone(monkeypatch):
    assert llm.cap_reached("stopped: this step ran out of tokens (limit: 9 tokens)") is None
    monkeypatch.setitem(llm.CAP_WORDS, "tokens", "ran out of tokens")
    assert llm.cap_reached("stopped: this step ran out of tokens (limit: 9 tokens)") == ("tokens", "9 tokens")
