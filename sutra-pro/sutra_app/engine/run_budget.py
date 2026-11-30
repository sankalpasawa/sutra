"""A run's dollar limit, held by code (SUT-20, D467).

Every model call of a run goes through `llm.ask`: agent turns, builder sessions, the planner, the judge, the reviewer, the summary and the
template generator. One call can start several PROCESSES (a retry, a fallback to the other provider, a second spawn), so each process passes the
gate, not each call. `llm.ask` gives the request a `CallGate` (`CompletionRequest.budget`); the router asks it in `before_call` and tells it in
`after_call`, around every spawn. A port that starts no process of its own (mock mode, a test's port) is gated by `llm.ask` itself.

  `begin`   the process starts only when what is left covers what one like it is expected to cost, and it holds its cap until it ends: processes
            that run at the same time share what is left. Not enough left and nothing in flight: `BudgetReached`, and nothing is started;
  `finish`  what it cost is counted as soon as it is known, whether it answered or failed. A process that cannot say is an estimate, labelled as
            one (`estimated_calls`), never $0, unless no program ran or Claude refused it before any work (FREE_CODES).

The cap goes to the provider (Claude: `--max-budget-usd`), so the CLI stops a call or a running builder at it. Codex has no cap flag: one whole
Codex call can pass the limit. The sum of the caps in flight is never more than what was left, so the limit is passed by at most one whole call.

`BudgetReached` is a BaseException on purpose: J2 answers a failed call (`except RuntimeError`, `except Exception`) with a retry, a skipped
check or a fallback, and none of those may take a refused call for a failed one and go on.

This module imports nothing from the engine: `j2.py`, `llm.py` and the router import it.
"""
import threading

__all__ = ["BudgetReached", "CallGate", "RunBudget", "call_tokens", "call_usd", "USD_PER_MTOK_FALLBACK"]

USD_PER_MTOK_FALLBACK = 3.18     # D421: dollars per million tokens for a call with no price before any priced call in the run
FLOOR = 0.0001                   # less than this left is nothing left (the smallest cap the CLI is given is above it)
KILLED_USD = 0.50                # D467: a killed process before the run has seen any price (the dearest first calls of the beta's runs cost $0.38 to $0.49)
# Claude refused before any work (its result line says what it cost when it did work): no cost. Every other failure that reports no price is an
# estimate. Codex reports no price and can report these codes after a whole session of work, so a Codex process that ran is never free.
FREE_CODES = frozenset({"cli_flag_unsupported", "not_signed_in", "account_blocked", "model_not_found", "quota",
                        "rate_limited", "overloaded", "session_lost", "invalid_request", "policy_invalid"})
NEVER_RAN = frozenset({"cli_missing", "no_model"})      # no program: no cost, whoever it was


def call_tokens(rec):
    """P26: a call's tokens (input + output), or its characters / 4 when the call has no token count (mock mode)."""
    t = rec.get("tokens") or {}
    if t:
        return (t.get("input") or 0) + (t.get("output") or 0)
    c = rec.get("chars") or {}
    return ((c.get("prompt") or 0) + (c.get("reply") or 0)) / 4


def call_usd(rec, run_rate):
    """P26 (D421): (dollars, estimated) for one call: the usd it reported (or its rate card's), else its tokens times `run_rate` (this
    run's dollars per token from its priced calls), else times USD_PER_MTOK_FALLBACK."""
    if rec.get("usd") is not None:
        return float(rec["usd"]), False
    return call_tokens(rec) * (run_rate if run_rate else USD_PER_MTOK_FALLBACK / 1_000_000), True


class BudgetReached(BaseException):
    """What is left does not cover the next process. `stopped`: the provider stopped a running one at its cap, which was what the run had left.
    `started`: a process of this call ran (a retry or a fallback was refused, or `stopped`)."""

    code = "budget_reached"

    def __init__(self, used, limit, need=0.0, stopped=False, started=False):
        super().__init__(f"budget reached: ${used:.2f} of ${limit:.2f}")
        self.used, self.limit, self.need, self.stopped, self.started = used, limit, need, stopped, started or stopped


class _Hold:
    def __init__(self, kind, need, cap, cut):
        self.kind, self.need, self.cap, self.cut = kind, need, cap, cut      # cut: the cap is what is left, not the call's own


class RunBudget:
    """One run's limit and spend. Thread-safe: the reviewer is a thread, and builders may be."""

    def __init__(self, limit):
        self.limit, self.used = float(limit), 0.0
        self.estimated_calls, self.estimated_by = 0, {}
        self.priced, self.priced_tokens = 0.0, 0
        self._dearest = {}                        # kind -> the dearest process of that kind so far, by its price or its tokens (never a guess)
        self._held, self._in_flight = 0.0, 0
        self._cv = threading.Condition()

    def _rate(self):
        return self.priced / self.priced_tokens if self.priced_tokens else None

    def _need(self, kind, prompt):
        """What a process of `kind` is expected to cost: the dearest one so far; none yet: the dearest of any kind; the run's first: its
        prompt's tokens at the fallback rate."""
        return self._dearest.get(kind) or max(self._dearest.values(), default=0.0) or call_usd({"chars": {"prompt": prompt}}, self._rate())[0]

    def begin(self, kind, prompt=0, cap=None):
        """Reserve a process's cap (its own `cap`, a builder's, or all that is left) or raise BudgetReached. While others run and too little
        is left beside their caps, it waits for one to end: they may cost less than they hold."""
        with self._cv:
            while True:
                need = self._need(kind, prompt)
                need = need if cap is None else min(need, cap)
                left = self.limit - self.used - self._held
                if left >= max(need, FLOOR):
                    hold = _Hold(kind, need, left if cap is None else min(left, cap), cap is None or left < cap)
                    self._held += hold.cap
                    self._in_flight += 1
                    return hold
                if not self._in_flight:
                    raise BudgetReached(self.used, self.limit, need)
                self._cv.wait()

    def finish(self, hold, rec, code="ok", ran=True):
        """Count an ended process and free its hold. `rec`: usd, tokens, chars, provider; `ran`: its program started. -> (dollars, estimated)"""
        # ponytail: a killed text call counts as the dearest of its kind; read the stream's per-message usage if that proves too rough
        with self._cv:
            estimated = rec.get("usd") is None
            if not estimated:
                usd = float(rec["usd"])
                self._priced(usd, rec)
            elif not ran or code in NEVER_RAN or (code in FREE_CODES and rec.get("provider") != "codex"):
                usd, estimated = 0.0, False
            elif code == "ok":
                usd = call_usd(rec, self._rate())[0] or hold.need      # an answer with no price and no token count is not free either
            elif hold.kind[-1] == "builder":
                usd = hold.cap                                         # the most it can have spent
            else:
                usd = hold.need if self._dearest else max(hold.need, KILLED_USD)
            if estimated:
                self._estimated(rec)
            if usd > 0 and (not estimated or code == "ok"):      # a $0 is no price to expect
                self._dearest[hold.kind] = max(self._dearest.get(hold.kind, 0.0), usd)
            self.used += usd
            self._held = max(0.0, self._held - hold.cap)
            self._in_flight -= 1
            if not self._in_flight:
                self._held = 0.0                  # no float dust
            self._cv.notify_all()
            return usd, estimated

    def count(self, rec):
        """Count a call that did not come through `begin`. -> (dollars, estimated)"""
        with self._cv:
            usd, estimated = call_usd(rec, self._rate())
            if estimated:
                self._estimated(rec)
            else:
                self._priced(usd, rec)
            self.used += usd
            return usd, estimated

    def _priced(self, usd, rec):
        """The run's dollars per token, from the calls that say both: a failed process has a price and no tokens, and tells nothing about it."""
        if call_tokens(rec):
            self.priced += usd
            self.priced_tokens += call_tokens(rec)

    def _estimated(self, rec):
        self.estimated_calls += 1
        who = rec.get("provider") or "mock"
        self.estimated_by[who] = self.estimated_by.get(who, 0) + 1


class CallGate:
    """The budget as one `llm.ask` sees it: what its processes have started, cost and met. The router holds it for the request's spawns."""

    def __init__(self, budget, purpose, prompt):
        self.budget, self.purpose, self.prompt = budget, purpose, prompt
        self.started, self.usd, self.estimated, self.stopped = 0, 0.0, False, False

    def begin(self, provider=None, tools_usd=None):
        """A hold for one process of `provider` (`tools_usd`: a builder's own cap). Its `cap` is what the process may spend."""
        try:
            hold = self.budget.begin((provider, self.purpose, "builder" if tools_usd is not None else ""), self.prompt, tools_usd)
        except BudgetReached as e:
            e.started = self.started > 0
            raise
        self.started += 1
        return hold

    def finish(self, hold, *, usd=None, tokens=None, chars=None, code="ok", provider=None, ran=True):
        got, estimated = self.budget.finish(hold, {"usd": usd, "tokens": tokens, "chars": chars, "provider": provider}, code, ran)
        self.usd += got
        self.estimated = self.estimated or estimated
        self.stopped = self.stopped or (code == "envelope_exceeded" and hold.cut)
