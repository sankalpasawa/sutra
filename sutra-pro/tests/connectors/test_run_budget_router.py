"""SUT-20 (D467, review R1-1): through the real Router and connectors, with the fake CLIs, EVERY process of a call passes the run's dollar limit:
a retry, a fallback to the other provider, a second spawn. `llm.ask` -> RouterPort -> Router -> Claude / Codex connector -> a fake program."""
import pytest

from sutra_app.connectors.engine_port import port_from_config
from sutra_app.connectors.errors import ConnectorError
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.usage import MemoryUsageSink
from sutra_app.engine import llm
from sutra_app.engine.port import PortSpec
from sutra_app.engine.run_budget import BudgetReached, RunBudget


@pytest.fixture
def go(fake, tmp_path):
    """go(limit, connector) -> (budget, sink); `llm.ask` then runs through the real Router."""
    def make(limit, connector="auto"):
        sink, budget = MemoryUsageSink(), RunBudget(limit)
        spec = PortSpec(mock=False, connector=connector, run_id="j2-20261130-000000-ab12", dept_id="web", data_dir=str(tmp_path / "data"))
        port = port_from_config(spec, ConnectorConfig(**fake.config_kwargs(tmp_path)), usage_sink=sink, sleep=lambda s: None)
        llm.configure(port, mock=False)
        llm.set_budget(budget)
        return budget, sink
    yield make
    llm.configure()


def ask(**kw):
    with llm.tagged(function="audit", purpose="agent_turn"):
        return llm.ask("You are Audit.", "Judge the page.", None, **kw)


def seen(budget, usd, provider="claude"):
    """The run has seen a call of this kind cost `usd`."""
    budget.finish(budget.begin((provider, "agent_turn", "")), {"usd": usd, "tokens": {"input": 1000, "output": 100}})


def caps(fake, cli="claude"):
    return [float(a[a.index("--max-budget-usd") + 1]) if "--max-budget-usd" in a else None for a in (c["argv"] for c in fake.model_calls(cli))]


def started(fake):
    return [c["cli"] for c in fake.model_calls()]


def test_an_answer_is_counted_once_and_its_process_got_what_was_left(fake, go):
    fake.sequence("ok_plain").cost(0.25).reply(text="pass")
    b, sink = go(5.0, "claude")
    assert ask() == "pass"
    assert b.used == pytest.approx(0.25) and b._held == 0.0 and caps(fake) == [pytest.approx(5.0)]
    ask()
    assert caps(fake)[1] == pytest.approx(4.75) and b.used == pytest.approx(0.5) and llm.LAST_META["usd_counted"] == pytest.approx(0.25)
    assert [r.usd for r in sink.rows] == [pytest.approx(0.25)] * 2


def test_the_review_probe_four_crashing_processes_are_all_counted_and_each_gets_what_is_left(fake, go):
    """R1-1's probe: $5, everything crashes. It started four processes, gave Claude the full $5 twice, and counted $0.00000636."""
    fake.sequence("crash", cli="claude").sequence("crash", cli="codex")
    b, _ = go(5.0)
    with pytest.raises(ConnectorError):
        ask()
    assert started(fake) == ["claude", "claude", "codex", "codex"]
    assert b.used == pytest.approx(2.0) and b.estimated_by == {"claude": 2, "codex": 2}
    assert caps(fake) == [pytest.approx(5.0), pytest.approx(4.5)] and caps(fake, "codex") == [None, None]


@pytest.mark.parametrize("reported, claude_caps, used", [(None, [5.0, 5.0], 0.0 + 2 * 0.5),      # Claude reported $0 each time; each Codex try is the $0.50 floor
                                                         (0.2, [5.0, 4.8], 2 * 0.2 + 2 * 0.2)])  # $0.20 each; each Codex try is the dearest seen
def test_server_errors_count_what_claude_reported_and_estimate_codex(fake, go, reported, claude_caps, used):
    """R2-4: four of these on $5 counted $0.00005."""
    fake.sequence("server_error", cli="claude").sequence("server_error_500", cli="codex")
    if reported:
        fake.cost(reported)
    b, _ = go(5.0)
    with pytest.raises(ConnectorError):
        ask()
    assert started(fake) == ["claude", "claude", "codex", "codex"] and caps(fake) == [pytest.approx(c) for c in claude_caps]
    assert b.used == pytest.approx(used) and b.estimated_by == {"codex": 2}


def test_a_codex_quota_refusal_is_an_estimate_never_free(fake, go):
    fake.sequence("usage_limit", cli="codex")
    b, _ = go(20.0, "codex")
    seen(b, 0.3, "codex")
    with pytest.raises(ConnectorError):
        ask()
    n = len(started(fake))
    assert n == 1 and b.used == pytest.approx(0.6) and b.estimated_by == {"codex": 1}


def test_a_program_that_cannot_start_costs_nothing(fake, go, tmp_path, monkeypatch):
    from sutra_app.connectors.errors import ProviderError
    from sutra_app.connectors.process import ProcessRunner

    def gone(self, cmd, **k):
        raise ProviderError("the folder is gone")
    b, _ = go(20.0, "claude")
    seen(b, 0.3)
    monkeypatch.setattr(ProcessRunner, "start", gone)
    with pytest.raises(ConnectorError):
        ask()
    assert b.used == pytest.approx(0.3) and b.estimated_calls == 0 and b._held == 0.0


def test_a_retry_the_rest_does_not_cover_is_not_started(fake, go):
    fake.sequence("crash", cli="claude").sequence("ok_plain", cli="codex")
    b, sink = go(1.0)
    seen(b, 0.4)                                         # $0.60 left
    with pytest.raises(BudgetReached) as e:
        ask()
    assert started(fake) == ["claude"] and b.used == pytest.approx(0.8)      # the crash counts $0.40; $0.20 does not cover a retry or a fallback
    assert e.value.started is True and e.value.stopped is False and b._held == 0.0
    assert [a["code"] for a in sink.rows[-1].detail["attempts"]] == ["crashed"]


def test_a_codex_fallback_starts_only_when_the_rest_covers_its_estimate(fake, go):
    fake.sequence("quota", cli="claude").sequence("ok_plain", cli="codex").reply(text="from codex")
    b, _ = go(1.0)
    seen(b, 0.1)
    seen(b, 0.6, "codex")                                # $0.30 left: it covers a Claude call ($0.10), not a Codex one ($0.60)
    with pytest.raises(BudgetReached):
        ask()
    assert started(fake) == ["claude"] and b.used == pytest.approx(0.7)      # Claude's quota refusal costs nothing


def test_a_codex_fallback_is_counted_when_it_ends_and_labelled_an_estimate(fake, go):
    fake.sequence("quota", cli="claude").sequence("ok_plain", cli="codex").reply(text="from codex")
    b, sink = go(5.0)
    seen(b, 0.7)
    assert ask() == "from codex"
    row = sink.rows[-1]
    assert row.provider == "codex" and row.usd is None
    cost = (row.tokens_in + row.tokens_out) * 0.7 / 1100                      # its tokens at this run's own rate
    assert b.used == pytest.approx(0.7 + cost) and cost > 0
    assert b.estimated_calls == 1 and b.estimated_by == {"codex": 1} and llm.LAST_META["usd_estimated"] is True


def test_codex_has_no_cap_so_one_whole_codex_call_can_pass_the_limit_and_nothing_starts_after_it(fake, go):
    fake.sequence("ok_plain", cli="codex").reply(text="from codex")
    b, _ = go(1.0, "codex")
    seen(b, 0.9, "codex")
    b.limit = 1.8                                        # $0.90 left: covered; its tokens then come to far more
    assert ask() == "from codex"
    assert b.used > b.limit
    with pytest.raises(BudgetReached):
        ask()
    assert started(fake) == ["codex"], "one whole call past the limit, never two"


def test_a_killed_codex_call_is_never_free(fake, go):
    fake.sequence("crash", cli="codex")
    b, _ = go(20.0, "codex")
    seen(b, 0.3, "codex")
    with pytest.raises(ConnectorError):
        ask()
    n = len(started(fake))
    assert b.used == pytest.approx(0.3 * (n + 1)) and b.estimated_by == {"codex": n}


def test_a_turn_the_cli_stopped_at_what_the_run_had_left_stops_the_run(fake, go):
    fake.sequence("max_budget", cli="claude").cost(0.62)
    b, _ = go(1.0)
    seen(b, 0.4)
    with pytest.raises(BudgetReached) as e:
        ask()
    assert e.value.stopped is True and started(fake) == ["claude"] and caps(fake) == [pytest.approx(0.6)]
    assert b._held == 0.0 and b.used == pytest.approx(0.4 + 0.62)      # its own reported price, past the limit by less than one call


def test_a_call_refused_before_anything_started_is_no_usage_row(fake, go):
    fake.sequence("ok_plain")
    b, sink = go(1.0, "claude")
    seen(b, 0.8)
    with pytest.raises(BudgetReached) as e:
        ask()
    assert started(fake) == [] and sink.rows == [] and e.value.started is False


def test_a_builder_gets_the_smaller_of_its_own_cap_and_what_is_left(fake, go, tmp_path):
    run = tmp_path / "run"
    (run / "out").mkdir(parents=True)
    tools = {"tools": ["Write"], "allow": ["Write"], "cwd": str(run / "out"), "root": str(run), "usd": 2.0, "log_chars": 100}
    fake.sequence("ok_plain").cost(0.5).reply(text="built")
    b, _ = go(3.0, "claude")
    ask(tools=tools)
    b.used = 2.2                                         # $0.80 left
    ask(tools=tools)
    assert caps(fake) == [pytest.approx(2.0), pytest.approx(0.8)] and b.used == pytest.approx(2.7)


def test_with_no_budget_the_router_passes_no_cap(fake, go):
    fake.sequence("ok_plain").cost(0.25)
    go(5.0, "claude")
    llm.set_budget(None)
    ask()
    assert caps(fake) == [None] and "usd_counted" not in llm.LAST_META
