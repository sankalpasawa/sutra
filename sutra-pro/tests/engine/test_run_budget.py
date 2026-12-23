"""SUT-20 (D467): the dollar budget is a hard limit held by code. Made-up runs and fake costs: no model is called.

  1. the gate (RunBudget): begin refuses what the rest cannot cover, caps in flight never add up to more than what is left, every ended process
     is counted
  2. llm.ask: every call passes it, whatever it is for; a builder's cap is cut to what is left; a failed call is counted too (every process of a
     call, through the real Router: tests/connectors/test_run_budget_router.py)
  3. replays of two real runs' calls. `j2-20261126-080331-1f94` is the run SUT-20 names; its own records say $13.83 (44 agent turns $9.09
     counted by the engine; 12 planner, 14 judge and 1 reviewer call, $4.74, never counted), so its calls are replayed twice: as they were,
     and scaled to the $26.29 the ticket gives. `j2-20261124-062837-01a2` did pass its limit: $23.56 of $20, $16.55 counted
  4. whole mock runs: the stop, its receipt and its words; only the Requester raises; a raise resumes; builders' retries cannot hide a stop"""
import json
import threading
import time
from pathlib import Path

import pytest

from sutra_app.connectors.errors import CallTimeoutError, CliMissingError, EnvelopeExceededError
from sutra_app.engine import llm
from sutra_app.engine.port import CompletionResult, PortInfo
from sutra_app.engine.run_budget import FREE_CODES, NEVER_RAN, BudgetReached, RunBudget
from test_engine_patches import BREW_LAB, fresh_j2, say

# (kind, dollars) of every call in order: a agent turn, b builder, p planner, j judge, r reviewer. From the two runs' usage rows.
RUN_1F94 = """p0.3793 p0.2045 j0.2808 a0.0587 p0.2230 p0.1817 j0.2319 p0.1950 p0.1969 j0.1884 a0.0632 j0.0317 p0.2473 p0.2207 j0.2430 j0.1480
a0.2851 a0.2554 a0.2528 a0.1324 a0.2653 a0.1403 a0.1696 b0.1642 a0.1496 b0.1590 a0.1493 b0.1298 a0.1495 b0.1543 a0.1495 b0.1628 a0.1484
b0.2575 a0.1512 b0.1925 a0.1467 b0.1838 a0.2937 a0.2150 a0.2600 a0.2630 a0.1924 j0.0990 p0.1106 j0.1098 j0.1178 p0.1240 j0.1560 a0.1880
b0.1839 a0.3130 a0.2313 a0.3096 a0.2413 j0.1153 p0.1105 j0.1240 j0.1118 p0.1103 j0.1008 a0.2527 b0.1404 b0.1421 a0.2540 b0.2820 a0.3816
a0.2870 a0.2806 a0.3090 r0.3783"""
RUN_01A2 = """p0.4862 p0.4860 j0.5552 a0.2089 a0.1251 j0.0568 p0.4479 p0.3050 j0.3790 j0.1550 p0.3316 j0.3500 j0.1310 a0.1054 a0.3633 a0.2997
a0.2061 a0.3520 a0.1752 a0.2012 b0.2496 a0.1830 b0.2787 a0.1852 b0.2566 a0.1879 b0.3152 a0.1904 b0.2295 a0.1958 b0.2106 a0.1984 b0.2824
b0.1566 b0.1734 a0.2054 a0.2613 a0.2130 a0.2231 b0.5878 a0.2210 b0.3597 a0.2235 b0.3062 a0.6996 a0.3223 a0.3094 a0.3739 a0.3023 j0.1759
p0.1849 p0.1934 j0.1913 j0.1606 p0.1586 j0.1882 j0.1760 j0.1579 p0.1721 j0.1770 a0.2922 b0.8127 a0.8530 a0.3345 a0.4082 a0.3504 j0.1457
p0.1489 j0.0630 j0.1645 p0.1837 j0.1579 a0.3656 b0.3825 a0.3642 b0.4492 b0.1663 a0.9832 a0.4131 a0.4340 r0.5285"""
PURPOSE = {"a": "agent_turn", "b": "agent_turn", "p": "plan", "j": "judge", "r": "review"}


def calls_of(text, total=None):
    calls = [(c[0], float(c[1:])) for c in text.split()]
    k = total / sum(u for _, u in calls) if total else 1.0
    return [(kind, usd * k) for kind, usd in calls]


class FakePort:
    """A live port whose next call costs `costs[i]` dollars (an exception: it fails). Keeps every request it got."""

    def __init__(self, costs):
        self.costs, self.requests = list(costs), []

    def describe(self):
        return PortInfo(provider="claude", model="fake", mock=False)

    def tools_provider(self):
        return "claude"

    def complete(self, req, on_progress=None):
        cost = self.costs[len(self.requests)]
        self.requests.append(req)
        if isinstance(cost, Exception):
            raise cost
        return cost if isinstance(cost, CompletionResult) else CompletionResult(
            text="ok", provider="claude", model="fake", input_tokens=1000, output_tokens=100, usd=cost)

    def close(self):
        pass


@pytest.fixture
def live(llm_reset):
    def make(limit, costs):
        port, budget = FakePort(costs), RunBudget(limit)
        llm_reset.configure(port, mock=False)
        llm_reset.set_budget(budget)
        return port, budget
    return make


def tools_in(tmp_path, usd=2.0):
    cwd = tmp_path / "out"
    cwd.mkdir(exist_ok=True)
    return {"tools": ["Write"], "allow": ["Write"], "cwd": str(cwd), "root": str(tmp_path), "usd": usd, "log_chars": 100}


def ask(purpose="agent_turn", **kw):
    with llm.tagged(function="identity", purpose=purpose):
        return llm.ask("system", "user", None, **kw)


# ---- 1. the gate ------------------------------------------------------------------------------------------------------------------
PROMPT = 4000      # characters


def spend(budget, kind, usd):
    hold = budget.begin((kind, ""), PROMPT)
    budget.finish(hold, {"usd": usd, "tokens": {"input": 1000, "output": 100}})


def test_a_call_starts_only_when_the_rest_covers_the_dearest_of_its_kind():
    b = RunBudget(1.0)
    spend(b, "judge", 0.3)
    spend(b, "plan", 0.55)
    with pytest.raises(BudgetReached) as e:
        b.begin(("judge", ""), PROMPT)                 # $0.15 left, a judge call costs $0.30
    assert e.value.stopped is False and e.value.need == pytest.approx(0.3) and b.used == pytest.approx(0.85)
    with pytest.raises(BudgetReached) as e:
        b.begin(("review", ""), PROMPT)                 # a kind not seen yet is expected to cost the dearest of any kind
    assert e.value.need == pytest.approx(0.55)


def test_budget_reached_is_no_exception_a_failed_call_path_can_take():
    assert not issubclass(BudgetReached, Exception)


def test_parallel_builders_hold_their_caps_and_never_add_up_past_the_limit():
    b, started, peak, lock = RunBudget(5.0), [], [], threading.Lock()

    def builder():
        try:
            hold = b.begin(("agent_turn", "builder"), PROMPT, cap=2.0)
        except BudgetReached:
            return
        with lock:
            started.append(hold.cap)
            peak.append(b.used + b._held)
        time.sleep(0.02)
        b.finish(hold, {"usd": hold.cap, "tokens": {"input": 1, "output": 1}})      # each spends its whole cap
    threads = [threading.Thread(target=builder) for _ in range(12)]
    [t.start() for t in threads]
    [t.join(10) for t in threads]
    assert not [t for t in threads if t.is_alive()]
    assert max(peak) <= 5.0 + 1e-9 and b.used <= 5.0 + 1e-9, (peak, b.used)
    assert sum(started) == pytest.approx(b.used) and len(started) < 12


def test_a_call_waits_for_the_ones_in_flight_before_it_is_refused():
    b, got = RunBudget(2.5), []
    first = b.begin(("agent_turn", "builder"), PROMPT, cap=2.0)
    b._dearest[("agent_turn", "")] = 1.0               # a turn needs $1; $0.50 is free beside the builder's cap
    t = threading.Thread(target=lambda: got.append(b.begin(("agent_turn", ""), PROMPT)))
    t.start()
    time.sleep(0.05)
    assert got == []
    b.finish(first, {"usd": 0.2})                      # it cost $0.20, not the $2 it held
    t.join(5)
    assert got and got[0].cap == pytest.approx(2.3)


def kill(b, kind="agent_turn", role="", cap=None, code="timeout", provider="claude"):
    return b.finish(b.begin((kind, role), PROMPT, cap), {"provider": provider}, code)


def test_a_process_that_could_not_say_its_price_is_never_free_and_is_labelled_an_estimate():
    b = RunBudget(20.0)
    spend(b, "agent_turn", 0.4)
    assert kill(b) == (pytest.approx(0.4), True)                                     # a killed turn: as the dearest of its kind
    assert kill(b, role="builder", cap=2.0) == (pytest.approx(2.0), True)            # a killed builder: its cap, the most it can have spent
    assert b.used == pytest.approx(2.8) and b.estimated_calls == 2 and b.estimated_by == {"claude": 2}      # its provider, never "mock" (R1-8)


def test_killed_processes_do_not_make_the_next_ones_dearer():
    b = RunBudget(20.0)                                                              # R1-4: four kills after a $0.40 call counted $12.40
    spend(b, "agent_turn", 0.4)
    for _ in range(4):
        kill(b)
    assert b.used == pytest.approx(0.4 * 5) and b._need(("agent_turn", ""), PROMPT) == pytest.approx(0.4)
    kill(b, role="builder", cap=2.0)                                                 # counted as its cap, $2
    assert b._need(("agent_turn", "builder"), PROMPT) == pytest.approx(0.4)          # which is no price: the next builder is not expected to cost $2


def test_a_process_killed_before_any_price_was_seen_is_not_counted_by_its_prompt_alone():
    b = RunBudget(20.0)
    assert kill(b) == (pytest.approx(0.5), True)


@pytest.mark.parametrize("first", ["overloaded", "reported $0"])
def test_a_free_process_is_no_price_and_does_not_switch_the_floor_off(first):
    """R2-4: an overload (or a reported $0), then a kill, counted $0.03."""
    b = RunBudget(20.0)
    if first == "overloaded":
        assert kill(b, code="overloaded") == (0.0, False)
    else:
        assert b.finish(b.begin(("agent_turn", ""), PROMPT), {"usd": 0.0, "provider": "claude"}, "server_error") == (0.0, False)
    assert kill(b) == (pytest.approx(0.5), True) and b.used == pytest.approx(0.5)


def test_a_failed_process_with_a_price_and_no_tokens_leaves_the_rate_alone():
    b = RunBudget(20.0)                                                              # R2-7: the rate went from 0.0001 to 0.0004
    b.finish(b.begin(("agent_turn", ""), PROMPT), {"usd": 0.1, "tokens": {"input": 900, "output": 100}})
    b.finish(b.begin(("agent_turn", ""), PROMPT), {"usd": 0.3, "provider": "claude"}, "server_error")
    assert b.used == pytest.approx(0.4) and b._rate() == pytest.approx(0.0001)
    b.count({"usd": 0.5})
    assert b.used == pytest.approx(0.9) and b._rate() == pytest.approx(0.0001)


@pytest.mark.parametrize("code", sorted(FREE_CODES))
def test_claude_refusing_before_any_work_costs_nothing_and_codex_is_never_free(code):
    """R2-5: Codex reports these from a turn that failed, after a whole session of work too, and reports no price."""
    b = RunBudget(20.0)
    spend(b, "agent_turn", 0.4)
    assert kill(b, code=code) == (0.0, False) and b.used == pytest.approx(0.4) and b.estimated_calls == 0
    assert kill(b, code=code, provider="codex") == (pytest.approx(0.4), True) and b.estimated_by == {"codex": 1}


@pytest.mark.parametrize("provider", ["claude", "codex"])
@pytest.mark.parametrize("code, ran", [(c, True) for c in sorted(NEVER_RAN)] + [("provider_error", False), ("crashed", False)])
def test_a_program_that_never_started_costs_nothing_whoever_it_was(provider, code, ran):
    b = RunBudget(20.0)
    spend(b, "agent_turn", 0.4)
    assert b.finish(b.begin(("agent_turn", ""), PROMPT), {"provider": provider}, code, ran) == (0.0, False) and b.used == pytest.approx(0.4)


@pytest.mark.parametrize("code", ["server_error", "provider_error", "crashed", "protocol_error", "cancelled", "structured", "empty_reply", "something_new"])
def test_any_other_failure_with_no_price_is_an_estimate(code):
    b = RunBudget(20.0)
    spend(b, "agent_turn", 0.4)
    assert kill(b, code=code) == (pytest.approx(0.4), True)


def test_an_answer_with_no_price_and_no_tokens_is_still_not_free():
    b = RunBudget(20.0)
    spend(b, "agent_turn", 0.4)
    assert b.finish(b.begin(("agent_turn", ""), PROMPT), {"provider": "codex"}) == (pytest.approx(0.4), True)


# ---- 2. llm.ask ------------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("purpose", ["agent_turn", "plan", "judge", "review", "summary", "template", "change"])
def test_every_purpose_is_counted_and_refused_alike(live, purpose):
    port, b = live(1.0, [0.6, 0.6])
    ask(purpose)
    assert b.used == pytest.approx(0.6) and llm.LAST_META["usd_counted"] == pytest.approx(0.6)
    with pytest.raises(BudgetReached):
        ask(purpose)
    assert len(port.requests) == 1, "the refused call was started"


def test_a_call_carries_what_is_left_as_its_cap(live, tmp_path):
    port, b = live(3.0, [0.5, 0.5, 0.1])
    ask()
    ask(tools=tools_in(tmp_path))                       # $2.50 left: its own $2 cap stands
    ask()
    assert port.requests[0].allowance.max_usd == pytest.approx(3.0)
    assert port.requests[1].run_tools.usd == pytest.approx(2.0)
    assert port.requests[2].allowance.max_usd == pytest.approx(2.0)


def test_a_builder_is_stopped_at_what_the_run_has_left(live, tmp_path):
    stopped = EnvelopeExceededError("Claude stopped at the money limit", provider="claude")
    stopped.usd = 0.82
    port, b = live(1.0, [0.2, stopped])
    ask()
    with pytest.raises(BudgetReached) as e:
        ask(tools=tools_in(tmp_path))
    assert port.requests[1].run_tools.usd == pytest.approx(0.8)
    assert e.value.stopped is True and e.value.started is True and b.used == pytest.approx(1.02)      # past the limit by less than one call


def test_a_builders_own_cap_is_a_failed_call_not_the_runs_limit(live, tmp_path):
    stopped = EnvelopeExceededError("Claude stopped at the money limit", provider="claude")
    stopped.usd = 2.0
    _, b = live(20.0, [stopped])
    with pytest.raises(EnvelopeExceededError):
        ask(tools=tools_in(tmp_path))
    assert b.used == pytest.approx(2.0)


def test_d815_a_call_stopped_at_its_own_cap_whose_price_used_up_the_run_is_the_runs_limit_not_a_crash(live, tmp_path):
    """R-149 (pulse-slack-32, 22 Dec): Audit's call had its own cap below what was left; the CLI stopped it past that cap and its $3.21 took
    the run past $30. The EnvelopeExceededError reached the top and the run crashed, unsaved, instead of asking for more money."""
    stopped = EnvelopeExceededError("Claude stopped at the money limit", provider="claude")
    stopped.usd = 2.7
    port, b = live(3.0, [0.5, stopped])
    ask()
    with pytest.raises(BudgetReached) as e:
        ask(tools=tools_in(tmp_path))                   # $2.50 left: its own $2 cap stands, so the hold is not "all that is left"
    assert port.requests[1].run_tools.usd == pytest.approx(2.0)
    assert e.value.stopped is True and b.used == pytest.approx(3.2)


def test_a_failed_call_is_counted(live):
    _, b = live(20.0, [0.4, CallTimeoutError(provider="claude")])
    ask()
    with pytest.raises(llm.CallTimeout):
        ask()
    assert b.used == pytest.approx(0.8) and b._held == 0.0 and b.estimated_by == {"claude": 1}


def test_a_call_that_never_started_a_program_costs_nothing(live):
    _, b = live(20.0, [CliMissingError("no", provider="claude")])
    with pytest.raises(CliMissingError):
        ask()
    assert b.used == 0.0 and b._held == 0.0


def test_an_answer_with_no_price_is_estimated_from_its_tokens(live):
    _, b = live(20.0, [CompletionResult(text="ok", provider="codex", input_tokens=900_000, output_tokens=100_000, usd=None)])
    ask()
    assert b.used == pytest.approx(3.18) and b.estimated_by == {"codex": 1} and llm.LAST_META["usd_estimated"] is True


def test_with_no_budget_nothing_changes(llm_reset):
    port = FakePort([0.5])
    llm_reset.configure(port, mock=False)
    ask()
    assert port.requests[0].allowance is None and "usd_counted" not in llm.LAST_META


# ---- 3. the replays ---------------------------------------------------------------------------------------------------------------
def replay(live, tmp_path, calls, limit):
    port, b = live(limit, [u for _, u in calls])
    done = 0
    try:
        for kind, _ in calls:
            ask(PURPOSE[kind], **({"tools": tools_in(tmp_path)} if kind == "b" else {}))
            done += 1
    except BudgetReached as e:
        return port, b, done, e
    return port, b, done, None


def old_rule(calls, limit):
    """What the engine did before: it counted agent turns and builders only, and looked between turns. (spent, counted)"""
    spent = counted = 0.0
    for kind, usd in calls:
        if counted >= limit and kind != "r":
            break
        spent += usd
        counted += usd if kind in "ab" else 0.0
    return spent, counted


@pytest.mark.parametrize("text, total, limit, spent, counted, calls_made, stops_at", [
    (RUN_1F94, 26.29, 20.0, 26.29, 17.28, 54, 19.41),  # synthetic: SUT-20's figure on the shape of the run it names
    (RUN_01A2, None, 20.0, 23.56, 16.55, 72, 19.47),   # as it really was
], ids=["1f94-scaled-to-26.29", "01a2-as-it-was"])
def test_a_run_that_overspent_now_stops_before_the_call_its_rest_does_not_cover(live, tmp_path, text, total, limit, spent, counted, calls_made, stops_at):
    calls = calls_of(text, total)
    was = old_rule(calls, limit)
    assert was == (pytest.approx(spent, abs=0.02), pytest.approx(counted, abs=0.02)), "the old rule overspent, blind to the helper calls"
    port, b, done, stopped = replay(live, tmp_path, calls, limit)
    assert stopped is not None and done == len(port.requests) == calls_made < len(calls)      # the refused call was never started
    assert b.used == pytest.approx(sum(u for _, u in calls[:done])) == pytest.approx(stops_at, abs=0.01)      # every call counted, helper calls too
    assert b.used <= limit and limit - b.used < stopped.need, "stopped because the rest does not cover the next call, not after it"


def test_the_named_run_as_its_records_have_it_stays_under_its_limit(live, tmp_path):
    calls = calls_of(RUN_1F94)
    _, b, done, stopped = replay(live, tmp_path, calls, 20.0)
    assert stopped is None and done == 71 and b.used == pytest.approx(13.83, abs=0.01)
    assert sum(u for k, u in calls if k in "ab") == pytest.approx(9.09, abs=0.01)    # what the engine said it had used


# ---- 4. whole runs ----------------------------------------------------------------------------------------------------------------
PROBE = {}


@pytest.fixture
def mock_mode(llm_reset):
    llm_reset.configure(mock=True)


def start(j2, tmp_path, name="j2-20261130-100001-7f3a"):
    run = j2.J2Run(run_dir=tmp_path / "runs" / name)
    say(run, BREW_LAB)
    return run


def whole_cost(tmp_path):
    if not PROBE:
        with fresh_j2(tmp_path / "probe", J2_USD_BUDGET="10000") as j2:
            run = start(j2, tmp_path / "probe")
            assert run.outcome.startswith("Done"), run.outcome
            run.review_thread.join(10)
            PROBE.update(total=run.usd_used, rows=sum(r["usd_counted"] for r in run.call_log))
    return PROBE["total"]


@pytest.fixture
def stopped_run(tmp_path, monkeypatch, mock_mode):
    """A run stopped by its dollars in the middle: credits to spare, half of what it needs in dollars."""
    limit = round(whole_cost(tmp_path) * 0.5, 2)
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET=str(limit)) as j2:
        monkeypatch.setattr(j2, "USD_PER_CREDIT", 0.00001)
        monkeypatch.setattr(j2, "BUDGET", 100_000)
        run = start(j2, tmp_path)
        assert run.paused and run.paused["handoff"].get("budget_stop"), run.outcome
        yield j2, run, limit


def rows_of(run, kind):
    return [r for r in (json.loads(x) for x in Path(run.dir, "receipts.jsonl").read_text(encoding="utf-8").splitlines()) if r.get("type") == kind]


def test_the_reviewers_call_counts_too(tmp_path, mock_mode):
    assert whole_cost(tmp_path) > PROBE["rows"]        # the reviewer has no calls.jsonl row


def test_the_stop_says_so_and_leaves_a_receipt(stopped_run):
    j2, run, limit = stopped_run
    said = f"Stopped: budget reached, {j2.fmt_usd(run.usd_used)} of {j2.fmt_usd(limit)}."
    assert run.outcome == said and any(said in m["text"] for m in run.chat if m["who"] == "identity")
    r, = rows_of(run, "budget_stop")
    assert r["by"] == "code" and r["limit"] == limit and r["used"] == pytest.approx(run.usd_used, abs=1e-5) and r["evidence"] == said[:-1]
    assert run.usd_used <= limit + max(c["usd_counted"] for c in run.call_log)
    assert run.turn is None and run.write_lock is None and not run.lock.locked() and run.thinking is None
    assert run.snapshot()["usd"]["used"] == pytest.approx(run.usd_used, abs=1e-4) and run.snapshot()["usd"]["limit"] == limit


def test_no_model_is_called_to_ask(stopped_run):
    _, run, _ = stopped_run
    n, used = run.calls, run.usd_used
    say(run, "hmm, what happened?")                    # names no option and no amount: asked again
    assert run.usd_used == used and run.usd_raises == [] and run.paused["handoff"].get("budget_stop") and run.calls == n


def test_a_raise_takes_the_stopped_turn_again_and_the_run_finishes(stopped_run):
    _, run, limit = stopped_run
    say(run, "Add $100 and keep going")
    assert run.usd_raises == [] and "more than 5 times" in run.chat[-2]["text"] + run.chat[-1]["text"]      # a big one is asked back once
    say(run, "Add $100 and keep going")
    assert [r["to"] for r in run.usd_raises] == [pytest.approx(limit + 100)] and run.usd_limit == pytest.approx(limit + 100)
    assert run.paused is None and run.outcome.startswith("Done"), run.outcome
    assert len(rows_of(run, "budget_stop")) == 1


def test_option_one_raises_by_what_it_says(stopped_run):
    _, run, limit = stopped_run
    add = run.paused["questions"][0]["budget"][0]
    assert add >= 1
    say(run, "Option 1")
    assert run.usd_limit == pytest.approx(limit + add) and run.outcome.startswith("Done"), run.outcome


def test_stop_here_ends_the_run_stopped(stopped_run):
    from sutra_app.engine.host.loop import outcome_status
    _, run, _ = stopped_run
    said = run.outcome
    say(run, "Option 2")
    assert run.paused is None and run.done and run.outcome == said and outcome_status(run.outcome) == "stopped"
    assert json.loads(Path(run.dir, "summary.json").read_text(encoding="utf-8"))["status"] == "stopped"
    run.review_thread.join(10)
    assert run.report["review"]["verdict"].startswith("Not reviewed")               # the reviewer's call is refused like any other


@pytest.mark.parametrize("text", ["No, don't add $1", "please continue", "Yes, approve it.", "yes", "Add $1 please", "add 30", "Add $0"])
def test_an_answer_that_is_no_pick_no_amount_and_no_plain_no_is_asked_again(stopped_run, text):
    _, run, limit = stopped_run
    assert 1 < 5 * limit                               # $1 would be taken at once if it were read as a raise: no "more than 5 times" question hides it
    msg = run.paused["msg"]
    say(run, text)
    assert run.usd_limit == limit and run.usd_raises == [] and run.paused["handoff"].get("budget_stop") and run.paused["msg"] != msg
    assert "couldn't tell which option" in next(m["text"] for m in run.chat if m["id"] == run.paused["msg"])


@pytest.mark.parametrize("text, raised", [("$1", 1.0), ("1.25 dollars", 1.25), ("Add $1", 1.0), ("Add $1.50 and keep going", 1.5)])
def test_an_amount_and_nothing_else_is_the_raise(stopped_run, text, raised):
    _, run, limit = stopped_run
    say(run, text)
    assert [r["asked"] for r in run.usd_raises] == [raised] and run.usd_limit == pytest.approx(limit + raised)


@pytest.mark.parametrize("text", ["no", "No.", "No, not now."])
def test_a_plain_no_is_stop_here(stopped_run, text):
    _, run, limit = stopped_run
    said = run.outcome
    say(run, text)
    assert run.paused is None and run.outcome == said and run.usd_limit == limit


def test_the_waiting_run_is_marked_and_the_system_line_does_not_say_it_is_over(stopped_run):
    """R1-2: the page reads `budget_stop`; the chat's own line under the question does not start with "Stopped"."""
    _, run, _ = stopped_run
    assert run.snapshot()["paused"]["budget_stop"] is True and run.status == "waiting"
    last = [m["text"] for m in run.chat if m["who"] == "system"][-1]
    assert last.startswith("The run waits for your answer.") and "Stopped" not in last


def test_the_receipt_passes_the_record_gate_in_strict_mode(stopped_run):
    from sutra_app.library.records import gate_record
    _, run, _ = stopped_run
    for row in rows_of(run, "budget_stop"):
        gate_record("receipts.jsonl", row, mode="strict")                            # R1-7: raises RecordRejected on a violation


def test_a_stop_is_no_failed_check_in_the_artifacts(stopped_run):
    from sutra_app.engine import j2_artifacts
    _, run, _ = stopped_run
    rows = [json.loads(x) for x in Path(run.dir, "receipts.jsonl").read_text(encoding="utf-8").splitlines()]
    checks = [r for r in rows if r.get("type") != "budget_stop"]
    assert len(rows) == len(checks) + 1

    def found(x):
        if isinstance(x, dict):
            if x.get("id") == "receipts" and "count" in x:
                yield x
            for v in x.values():
                yield from found(v)
        elif isinstance(x, list):
            for v in x:
                yield from found(v)
    got, = found(j2_artifacts.groups(str(run.dir)))
    ok = sum(1 for r in checks if r.get("pass") is True or r.get("met") is True)
    assert (got["count"], got["passed"], got["failed"]) == (len(checks), ok, len(checks) - ok)


def test_decide_for_me_never_raises(stopped_run):
    _, run, limit = stopped_run
    run.auto = True
    assert run._auto_pick() is None and run.snapshot()["paused"]["auto_waits"] is True and run.usd_limit == limit


def limit_question(run):
    """The dollar question of the run's limit, open, with nothing left to spend and a model that fails the test if it is asked to read the answer
    (review R2-1, R2-2). The two other dollar questions: test_engine_usd_flow.py."""
    def never(*a, **k):
        raise AssertionError("a model read the answer to a dollar question")
    run.call, run.usd_used = never, run.usd_limit
    items = list(run.goal["done_when"])
    run.paused, run.handoff, run.outcome = None, {}, None
    return {"kind": "requester_answered", "limit": "Dollar limit", "choices": ["continue", "drop", "ship"], "resume": None, "usd": True,
            "drop_texts": items[:1], "drop_named": ["the first item"],
            "asked": [{"question": "Add $1?", "options": ["Add $1", "Leave out the first item", "Finish"], "budget": [1, 0, 0]}]}


@pytest.mark.parametrize("text", ["whatever you think", "yes", "Add $1 please", "No, don't add $1", "add 30", "leave out item 1", "no, leave out the form"])
def test_the_limit_question_asks_again_for_anything_but_the_card_an_amount_or_a_no(stopped_run, text):
    _, run, limit = stopped_run
    items, h = list(run.goal["done_when"]), limit_question(run)
    run._identity_hears_requester({**h, "answer": text})
    assert run.usd_limit == limit and run.usd_raises == [] and run.goal["done_when"] == items and run.paused["handoff"].get("reasked")


@pytest.mark.parametrize("text, raised", [("$1.25", 1.25), ("Add $1 and keep going", 1.0), ("Option 1", 1.0)])
def test_an_answer_to_the_limit_question_is_applied_once_with_nothing_left_to_pay_a_reading(stopped_run, text, raised):
    """R2-1: the reading call was refused, the answer was held, the raise was asked again, and then both raises were applied."""
    _, run, limit = stopped_run
    items, h = list(run.goal["done_when"]), limit_question(run)
    run._identity_hears_requester({**h, "answer": text})
    assert [r["asked"] for r in run.usd_raises] == [raised] and run.usd_limit == pytest.approx(limit + raised)
    assert run.paused is None and run.turn == "adaptation" and run.goal["done_when"] == items


@pytest.mark.parametrize("text", ["No.", "no", "No, not now.", "Option 3"])
def test_a_no_to_the_limit_question_finishes_with_nothing_left_to_pay_a_reading(stopped_run, text):
    _, run, limit = stopped_run
    items, h = list(run.goal["done_when"]), limit_question(run)
    run._identity_hears_requester({**h, "answer": text})
    assert run.usd_raises == [] and run.usd_limit == limit and run.paused is None and run.turn is None
    assert run.outcome.startswith(("Done", "Stopped")) and run.goal["done_when"] == items, run.outcome


def test_a_no_that_could_mean_finish_this_or_stop_everything_is_asked_again(stopped_run):
    """R3-5 (owner): with both on the card it does not say which."""
    _, run, limit = stopped_run
    h = limit_question(run)
    h["choices"] = ["continue", "ship", "stop"]
    h["asked"] = [{"question": "Add $1?", "options": ["Add $1", "Finish this document", "Stop the whole run here"], "budget": [1, 0, 0]}]
    run._identity_hears_requester({**h, "answer": "no"})
    assert run.paused["handoff"].get("reasked") and run.usd_limit == limit and run.outcome.startswith("Paused"), run.outcome


@pytest.mark.parametrize("choices, words", [(["continue", "drop", "ship"], "Reply 1, 2 or 3, type an amount such as $5, or no."),
                                            (["continue", "ship", "stop"], "Reply 1, 2 or 3, or type an amount such as $5."),
                                            (["drop", "ship"], "Reply 1 or 2, or no."), (["drop"], "Reply 1.")])
def test_the_question_asked_again_names_only_what_is_taken(stopped_run, choices, words):
    """R3-2: it said "type what to add or leave out", which is asked again for ever."""
    _, run, _ = stopped_run
    h = limit_question(run)
    h["choices"] = choices
    h["asked"] = [{"question": "Add $1?", "options": ["x"] * len(choices), "budget": [0] * len(choices)}]
    run._identity_hears_requester({**h, "answer": "yes"})
    text = next(m["text"] for m in run.chat if m["id"] == run.paused["msg"])
    assert words in text and "leave out" not in text.split("Option")[0] and run.snapshot()["paused"]["usd"] is True


@pytest.mark.parametrize("usd, said", [(True, False), (False, True)])
def test_the_dollar_card_does_not_ask_for_details_with_the_answer(tmp_path, mock_mode, usd, said):
    """R3-1: details sent with the answer to a dollar question are asked again, so its card does not ask for them."""
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        run = start(j2, tmp_path)
        run.review_thread.join(10)
        run.paused, run.outcome = None, None
        run.audits[-1]["results"][0].update({"pass": False, "verdict": "FAIL"})
        run._handoff("identity", kind="limit", usd=usd, tbc=True, reason="A safety limit")
        run._identity_limit(run.handoff)
        assert bool(run.paused["handoff"].get("usd")) is usd
        card = " ".join(run.paused["questions"][0]["options"])
        assert ("send the missing details" in card) is said, card


def test_only_the_cards_leave_out_option_leaves_out(stopped_run):
    _, run, limit = stopped_run
    items, h = list(run.goal["done_when"]), limit_question(run)
    run._identity_hears_requester({**h, "answer": "Option 2"})
    assert run.goal["done_when"] == items[1:] and run.usd_raises == [] and run.usd_limit == limit


def test_the_dollar_question_itself_costs_nothing_to_ask(stopped_run):
    _, run, _ = stopped_run
    limit_question(run)
    run._handoff("identity", kind="limit", usd=True, reason="Dollar limit")
    run._identity_limit(run.handoff)                                                 # `never` fails the test on a call
    assert run.paused["handoff"].get("usd") and run.paused["questions"][0]["question"].startswith("This run has used $")


def test_a_cap_leaves_only_stop(tmp_path, monkeypatch, mock_mode):
    limit = round(whole_cost(tmp_path) * 0.5, 2)
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET=str(limit), J2_USD_CAP=str(limit)) as j2:
        monkeypatch.setattr(j2, "USD_PER_CREDIT", 0.00001)
        monkeypatch.setattr(j2, "BUDGET", 100_000)
        run = start(j2, tmp_path)
        assert run.paused["handoff"]["choices"] == ["stop"] and run.paused["questions"][0]["options"] == ["Stop here"]
        say(run, "Add $5")
        assert run.usd_limit == limit and run.paused["handoff"].get("budget_stop")


def test_a_run_stopped_while_its_stages_are_planned_plans_again_after_a_raise(tmp_path, monkeypatch, mock_mode):
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        plan, tries = j2.J2Run._plan_stages, []

        def refused_once(self):
            tries.append(1)
            if len(tries) == 1:
                raise BudgetReached(1.0, 1.0, 0.1)
            return plan(self)
        monkeypatch.setattr(j2.J2Run, "_plan_stages", refused_once)
        run = start(j2, tmp_path)
        assert run.paused["handoff"].get("budget_stop") and run.goal is None
        say(run, "Option 1")
        assert run.outcome.startswith("Done") and run.request == BREW_LAB, run.outcome


def test_a_stop_while_an_answer_plans_the_stages_plans_them_again_after_a_raise(tmp_path, monkeypatch, mock_mode):
    """The answer to a J2.a question plans the stages first: refused there, the run stops like anywhere else, and the answer is kept."""
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        plan, tries = j2.J2Run._plan_stages, []

        def refused_once(self):
            tries.append(1)
            if len(tries) == 1:
                raise BudgetReached(1.0, 1.0, 0.1)
            return plan(self)
        monkeypatch.setattr(j2.J2Run, "_plan_stages", refused_once)
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261130-100002-7f3a")
        run.request, run.cycle_limit = BREW_LAB, 6         # what its first message set
        run.post("user", BREW_LAB)
        run.paused = {"kind": "info", "questions": [{"question": "What is it called?", "options": []}], "to": "identity", "handoff": {"kind": "intake"}, "msg": 1}
        say(run, "Brew Lab")
        assert run.paused and run.paused["handoff"].get("budget_stop"), run.outcome
        assert run.paused["handoff"]["handoff"]["answer"] == "Brew Lab" and len(rows_of(run, "budget_stop")) == 1
        say(run, "Option 1")
        assert run.outcome.startswith("Done") and len(tries) > 1, run.outcome


def test_a_raise_does_not_begin_the_stopped_cycle_twice(tmp_path, monkeypatch, mock_mode):
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        turn, refused, cycles = j2.J2Run._dispatch_turn, [], []

        def refused_once(self):
            if self.handoff.get("new_cycle") and not refused:
                refused.append(self.cycle)
                raise BudgetReached(20.0, 20.0, 0.2)
            return turn(self)
        begin = j2.J2Run._begin_cycle
        monkeypatch.setattr(j2.J2Run, "_dispatch_turn", refused_once)
        monkeypatch.setattr(j2.J2Run, "_begin_cycle", lambda self, *a, **k: cycles.append(1) or begin(self, *a, **k))
        run = start(j2, tmp_path)
        assert refused and run.paused["handoff"].get("budget_stop") and run.cycle == refused[0], (refused, cycles)
        before = len(cycles)
        monkeypatch.setattr(j2.J2Run, "_dispatch_turn", lambda self: (_ for _ in ()).throw(BudgetReached(30.0, 30.0, 0.2)))
        say(run, "Option 1")                               # the same turn is taken again (and stopped again): no new cycle began in between
        assert run.paused["handoff"].get("budget_stop") and run.cycle == refused[0] and len(cycles) == before


@pytest.mark.parametrize("started, calls_used", [(False, 0), (True, 1)])
def test_a_builders_retries_do_not_hide_a_stop(tmp_path, monkeypatch, mock_mode, started, calls_used):
    """A refused call inside a build is no failed attempt: no retry is used, the workflow is not failed, and it is built after a raise. Its
    model call is given back only when no process of it ran."""
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        real, refused = llm.ask, []

        def ask_once(*a, **k):
            if llm.current_tag().role == "builder" and not refused:
                refused.append(1)
                raise BudgetReached(20.0, 20.0, 0.2, started=started)
            return real(*a, **k)
        monkeypatch.setattr(j2.llm, "ask", ask_once)
        run = start(j2, tmp_path)
        assert run.paused["handoff"].get("budget_stop"), run.outcome
        w = run._wf(run.paused["handoff"]["turn"])
        assert (w["calls_used"], w["retries_used"], w["status"]) == (calls_used, 0, "running")
        say(run, "Option 1")
        assert w["status"] == "done" and run.outcome.startswith("Done"), (w["status"], run.outcome)


def test_a_paid_build_is_not_taken_again_for_one_sentence(tmp_path, monkeypatch, mock_mode):
    """R1-12: the re-ask for a part's sentence, refused by the budget, is written by code; the build it belongs to is kept."""
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        real, builds, asked = j2.J2Run.call, [], []
        bad = j2.atom_human_problem

        def call(self, fn, fmt, *a, **k):
            if fmt.startswith('{"atom_human_output": str'):
                asked.append(fn)
                raise BudgetReached(20.0, 20.0, 0.2)
            if j2.is_wf_agent(fn):
                builds.append(fn)
            return real(self, fn, fmt, *a, **k)
        monkeypatch.setattr(j2.J2Run, "call", call)
        monkeypatch.setattr(j2, "atom_human_problem", lambda t: "names an id" if t and not asked else bad(t))
        run = start(j2, tmp_path)
        assert asked and builds.count(asked[0]) == 1 and run.paused is None and run.outcome.startswith("Done"), (asked, builds, run.outcome)


def test_a_stop_outside_a_turn_ends_the_run_in_the_same_words_with_its_receipt(tmp_path, monkeypatch, mock_mode):
    """R1-13: a refused call that no turn made (the run's closing steps) still says why, by code, and is no crash."""
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        real_post, hit = j2.J2Run.post, []

        def refused(self, who, text, *a, **k):      # the closing line of the run: after the loop, in no turn (D591: the board tally that stood here is gone)
            if who == "system" and "Tell us if you want changes." in str(text) and not hit:
                hit.append(text)
                raise BudgetReached(20.4, 20.0, 0.2)
            return real_post(self, who, text, *a, **k)
        monkeypatch.setattr(j2.J2Run, "post", refused)
        run = start(j2, tmp_path)
        assert run.outcome == "Stopped: budget reached, $20.40 of $20." and run.status == "waiting" and run.turn is None
        r, = rows_of(run, "budget_stop")
        assert r["evidence"] == "Stopped: budget reached, $20.40 of $20" and r["by"] == "code"
        assert json.loads(Path(run.dir, "summary.json").read_text(encoding="utf-8"))["status"] == "stopped"


def test_a_saved_run_shows_its_spend_with_the_reviewers_cost(tmp_path, mock_mode):
    """R1-9: the reviewer's call ends after summary.json is written; the summary, the report and the saved run's snapshot have its cost."""
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        run = start(j2, tmp_path)
        rows = run.usd_used
        run.review_thread.join(10)
        assert run.usd_used > sum(r["usd_counted"] for r in run.call_log) and rows <= run.usd_used
        used = round(run.usd_used, 4)
        summary = json.loads(Path(run.dir, "summary.json").read_text(encoding="utf-8"))
        assert summary["budget"]["usd"]["used"] == used and run.report["metrics"]["budget"]["usd"]["used"] == used
        snap = j2.saved_snapshot_dir(str(run.dir), run.run_id, 0)
        assert snap["usd"]["used"] == used and snap["usd"]["limit"] == 10000


def test_a_status_written_while_the_reviewer_adds_its_cost_is_never_written_over(tmp_path, monkeypatch, mock_mode):
    """R2-6: "stopped", written between the reviewer's read and its save, became "done" again; and a reader could see half a file."""
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="10000") as j2:
        run = start(j2, tmp_path)
        run.review_thread.join(10)
        real, writers, replaced = j2._read, [], []
        from sutra_app import oslayer
        replace = oslayer.replace
        monkeypatch.setattr(oslayer, "replace", lambda src, dst, **k: replaced.append(Path(dst).name) or replace(src, dst, **k))

        def read(d, name, *a):
            s = real(d, name, *a)
            if name == "summary.json" and not writers:         # the run's own thread writes "stopped" right now
                writers.append(threading.Thread(target=run.save, args=("summary.json", {**s, "status": "stopped"})))
                writers[0].start()
                time.sleep(0.05)
            return s
        monkeypatch.setattr(j2, "_read", read)
        run._review = lambda metrics: {"verdict": "fine"}
        run._review_later(run._metrics(), run.report_gen)
        writers[0].join(10)
        assert json.loads(Path(run.dir, "summary.json").read_text(encoding="utf-8"))["status"] == "stopped"
        assert replaced.count("summary.json") == 2 and not list(Path(run.dir).glob(".summary.json*"))      # whole files, nothing left behind


@pytest.mark.parametrize("by, words", [({"codex": 3}, "3 calls estimated: Codex reports no price."), ({"claude": 1}, "1 call estimated: Claude gave no price for it."),
                                       ({"claude": 1, "codex": 1}, "2 calls estimated: Claude and Codex gave no price for them.")])
def test_the_estimates_are_named_without_saying_claude_has_no_prices(tmp_path, mock_mode, by, words):
    with fresh_j2(tmp_path / "env", J2_USD_BUDGET="20") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261130-100003-7f3a")
        run.usd_estimated_calls, run.usd_estimated_by = sum(by.values()), by
        assert run._so_far() == "So far: $20 approved. " + words


def test_a_run_with_no_dollar_limit_has_no_spend_in_its_snapshots(tmp_path, mock_mode):
    with fresh_j2(tmp_path / "env") as j2:
        run = start(j2, tmp_path)
        run.review_thread.join(10)
        assert "usd" not in run.snapshot() and "usd" not in j2.saved_snapshot_dir(str(run.dir), run.run_id, 0)
