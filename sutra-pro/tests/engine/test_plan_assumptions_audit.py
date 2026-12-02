"""P61 (D479), bug B5 of the Pulse runs: an assumption the plan made for an open fact reaches Audit word for word, and
what Audit finds built differently is kept in the audit and said in the chat. Before it nothing of realization.json reached
Audit: the plan assumed 30 days, the design said 60 and no audit named either. Made-up data only; no network, no model."""
import json

from test_audit_input_cut import folder, seen, small
from test_engine_patches import FT, j2ft, mock_mode, sort_run  # noqa: F401

FACT = "How far back Pulse looks for open threads"
ASSUMED = "Assumption: threads with activity in the last 30 days; older ones are closed"
BUILT = "pulse.py reads a look-back of 60 days"
PLAN = {"workflows": [], "open_facts": [
    {"fact": FACT, "workflow": "Build the folder", "blocking": False, "handling": ASSUMED},
    {"fact": "The channel name", "workflow": "Build the folder", "blocking": True, "handling": ""}]}      # no assumption made


def audited(run, monkeypatch, differences):
    """One audit of the run's folder with Audit's reply carrying `differences` -> (reply format, prompt, the audit's extra)."""
    calls, real = seen(run, monkeypatch), run.call

    def call(fn, fmt, task, mock, *a, **k):
        return real(fn, fmt, task, lambda: json.dumps({**json.loads(mock()), "assumption_differences": differences}), *a, **k)
    monkeypatch.setattr(run, "call", call)
    r, extra = run._audit_doc(run.sites[-1], run.goal["done_when"])
    fn, fmt, task = calls[-1]
    return fmt, task, extra


def test_the_plans_assumption_reaches_audit_and_a_difference_is_kept_and_said(sort_run, monkeypatch):
    run = sort_run[0]()
    folder(run, small(), monkeypatch)
    run.real = {"plan": PLAN}
    fmt, task, extra = audited(run, monkeypatch, [{"fact": FACT, "built": BUILT},
                                                  {"fact": "A fact the plan never listed", "built": "x"},      # not the plan's: dropped
                                                  {"fact": FACT, "built": ""}, "not a row"])                  # no shape: dropped
    assert f"  - {FACT}: {ASSUMED}" in task.splitlines() and "The channel name" not in task
    assert "assumption_differences" in fmt
    assert extra["assumption_differences"] == [{"fact": FACT, "assumed": ASSUMED, "built": BUILT}]      # assumed: the plan's words
    said = [m["text"] for m in run.chat if m.get("warning")]
    assert any(FACT in t and ASSUMED in t and BUILT in t for t in said), said


def test_a_plan_without_assumptions_changes_nothing_for_audit(sort_run, monkeypatch):
    run = sort_run[0]()
    folder(run, small(), monkeypatch)
    run.real = {"plan": {"workflows": [], "open_facts": []}}
    fmt, task, extra = audited(run, monkeypatch, [{"fact": FACT, "built": BUILT}])
    assert "assumption_differences" not in fmt and "PLAN ASSUMPTIONS" not in task
    assert "assumption_differences" not in extra and not [m for m in run.chat if m.get("warning")]
