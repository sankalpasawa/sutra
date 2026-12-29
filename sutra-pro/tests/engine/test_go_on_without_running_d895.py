"""D895 (P324): when the Requester said to go on without running, Identity does not ask again how to finish. The cause code keeps, the answer it
remembers, each condition of a settled case made false one at a time, and the honest end. Made-up data only; `call` is replaced, so no model is
called."""
import json
import sys
from pathlib import Path

import pytest
from test_engine_patches import j2, j2ft, make_run, mock_mode, passing_rows, site_run, sort_run  # noqa: F401
from test_run_blockers import FILE, TEST, checked_run, folder_run, receipts  # noqa: F401
from test_untested_not_failing import MACHINE, stop_rerun, summary

from sutra_app.library.records import check_record

OWN = "own_check_not_run"
BLOCKED, WRONG = "BLOCKED_BY_EVIDENCE", "NEEDS_REVISION"
FINISH = {"to_requester": "All done and tested!", "to_agents": "", "done": False, "finish_without_running": True, "next": "Requester"}
REWORK = {"to_requester": "", "to_agents": "@Adaptation fix the greeting.", "done": False, "finish_without_running": False, "next": "Adaptation",
          "instruction_to_adaptation": "fix the greeting"}
NEVER = f"item 2: {TEST.rstrip('.')} ({MACHINE})"


def audit(run, monkeypatch, items=None, rubric=(), extras=(), conds=(), fact=None):
    """Audit's own turn: item 2 blocked (or `items`, {text: verdict}), the quality checks in `rubric` wrong; then code's gate."""
    items = {TEST: BLOCKED} if items is None else items
    monkeypatch.setattr(run, "_audit_doc", lambda site, crit: (
        {"say": "", "findings": [{"id": f"F-{i}", "item": i, "criterion": c, "verdict": items.get(c, "PASS"), "severity": "high", "confidence": "high",
                                  "evidence": "my sandbox could not start python", **({"needs_requester_fact": fact} if fact and c == TEST else {})}
                                 for i, c in enumerate(crit, 1)],
         "rubric": [{"id": n, "verdict": WRONG if n in rubric else "PASS", "evidence": "the greeting is wrong"} for n, _ in run.out["rubric"]]},
        {"output": run.output, "conditions": list(conds), "read": "r"}))
    run.cycle = max(run.cycle, 1)
    run._turn_audit({})
    run.audits[-1]["extra_issues"] += list(extras)
    return run.audits[-1]


def say_go_on(run, value=True):
    run.save("without_running.json", {"go_on_without_running": value})


@pytest.fixture
def case(folder_run, j2ft, monkeypatch):  # noqa: F811
    """A run whose item 2 has a test that cannot start on this computer, for Audit and for code; a quality check is open too, as after a real audit."""
    run = folder_run()
    run.budget, run.spent = 400, 10
    stop_rerun(monkeypatch, j2ft)
    return run


def decide(run, monkeypatch, reply=None):
    """Identity's turn on the audit -> its (format, task), None when code ended it before the call. A question it asks is in run.paused."""
    got = []

    def call(fn, fmt, task, mock, *a, **k):
        got.append((fn, fmt, task))
        return dict(reply or REWORK)
    monkeypatch.setattr(run, "call", call)
    run._identity_audit({})
    assert len(got) <= 1 and all(fn == "identity" for fn, _, _ in got)
    return got[0][1:] if got else None


def told(prompt):
    return "finish_without_running" in prompt[0], "ALREADY ANSWERED BY THE REQUESTER" in prompt[1]


def first_rubric(run):
    return run.out["rubric"][0]


# ---- the cause ------------------------------------------------------------------------------------------------------------------------
def test_the_cause_is_kept_apart_from_p59s_when_audit_was_blocked_too(case, monkeypatch, j2ft):  # noqa: F811
    a = audit(case, monkeypatch)
    assert a["mechanical"][OWN] == {"F-2": {"cause": "no_sandbox_command"}} and "not_run" not in a["mechanical"]
    row = a["results"][1]
    assert (row["verdict"], row["pass"], row["note"]) == (BLOCKED, False, "my sandbox could not start python") or row["verdict"] == BLOCKED
    assert j2ft.not_run(a, row) is None and j2ft.unchecked(a, row) is False and j2ft.stopped(a, row)["status"] == MACHINE
    assert case._unchecked() == [] and j2ft.failure_signature(a) == [f"{TEST}|{BLOCKED}"]
    check_record("audits.json", json.loads((Path(case.dir) / "audits.json").read_text(encoding="utf-8")))


@pytest.mark.parametrize("result", [{"pass": False, "evidence": "1 failed"}, {"pass": True, "evidence": "1 passed"},
                                    {"pass": None, "missing": True, "evidence": "no such file"}, {"pass": None, "evidence": "it names no file"}])
def test_no_cause_is_kept_for_a_check_that_ran_or_names_none(case, monkeypatch, result):
    monkeypatch.setattr(case, "_run_item_check", lambda *a: dict(result))
    say_go_on(case)
    a = audit(case, monkeypatch, rubric=[first_rubric(case)[0]])
    assert OWN not in a["mechanical"]
    if result["pass"] is not True:
        assert told(decide(case, monkeypatch)) == (False, False)


def test_an_item_audit_found_wrong_keeps_no_cause(case, monkeypatch):
    assert OWN not in audit(case, monkeypatch, {TEST: WRONG})["mechanical"]


def test_the_new_field_and_the_file_are_in_no_prompt(case, monkeypatch, j2ft):  # noqa: F811
    audit(case, monkeypatch, rubric=[first_rubric(case)[0]])
    say_go_on(case)
    seen = []
    monkeypatch.setattr(j2ft.llm, "MOCK", False)
    monkeypatch.setattr(j2ft, "_ask", lambda tag, system, user, mock, **k: seen.append(system + user) or json.dumps({"say": "s", "to_agents": "Please rework it.", "next": "Adaptation"}))
    case.handoff = {"kind": "audit"}
    case._identity_audit({})
    for fn in ("identity", "adaptation", "priority", "coordination", "audit"):
        case.call(fn, '{"x": int}', "decide", lambda: "{}")
    assert len(seen) >= 6 and not any(OWN in p or "without_running.json" in p for p in seen)


# ---- the answer -----------------------------------------------------------------------------------------------------------------------
def answer(run, monkeypatch, value, **h):
    """The Requester answers Identity, whose reply has `value` in the new field ("absent": no field) -> the format it was asked in."""
    reply, got = {"to_requester": "", "to_agents": "Go on.", "next": "Adaptation", **({} if value == "absent" else {"go_on_without_running": value})}, []
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, mock, *a, **k: got.append(fmt) or dict(reply))
    run._identity_hears_requester({"kind": "requester_answered", "asked": [{"question": "Can you run it?"}], "answer": "go on", **h})
    return got[0]


def kept(run):
    p = Path(run.dir) / "without_running.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def test_the_answer_is_kept_and_null_changes_nothing(case, monkeypatch, j2ft):  # noqa: F811
    audit(case, monkeypatch)
    for value in (None, "absent", "true", 1):      # nothing was said yet; only a real true or false counts
        assert j2ft.GO_ON_FMT in answer(case, monkeypatch, value) and kept(case) is None, value
    for value, now in ((True, True), (None, True), ("absent", True), (False, False), (None, False), (True, True)):
        answer(case, monkeypatch, value)
        assert kept(case) == {"go_on_without_running": now}, value
    assert check_record("without_running.json", kept(case))[0].family == "run_file.object"


def test_the_answer_to_a_limit_question_is_kept_too(case, monkeypatch):
    audit(case, monkeypatch)
    answer(case, monkeypatch, True, limit="The same failure came back twice", choices=["continue", "ship"], asked=[{"question": "q", "options": ["a", "b"]}])
    assert kept(case) == {"go_on_without_running": True}


@pytest.mark.parametrize("values, settled", [((), False), ((None,), False), ((True,), True), ((True, None), True), ((True, False), False), ((False, True), True)])
def test_what_was_said_last_decides(case, monkeypatch, values, settled):
    audit(case, monkeypatch)
    for v in values:
        answer(case, monkeypatch, v)
    audit(case, monkeypatch)
    assert told(decide(case, monkeypatch)) == (settled, settled)


def test_a_restart_keeps_the_answer_and_the_cause(case, j2ft, monkeypatch, tmp_path):  # noqa: F811
    audit(case, monkeypatch)
    answer(case, monkeypatch, True)
    case.outcome = "Done with open items: x."
    case.save("goal.json", case.goal), case.save("workflows.json", case.workflows), case._save_audits()
    summary(case)
    package = sys.modules[j2ft.__name__.rpartition(".")[0]]
    monkeypatch.setattr(package, "j2", j2ft)
    monkeypatch.setattr(package, "j2_types", j2ft.j2_types)
    nxt = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-120001-0c75")
    nxt.rehydrate(case.dir)
    nxt.budget, nxt.spent, nxt.fail_floor = 400, 10, len(nxt.audits)
    assert kept(nxt) == {"go_on_without_running": True} and told(decide(nxt, monkeypatch, FINISH)) == (True, True)
    assert nxt.outcome.startswith("Done with open items") and NEVER in nxt.outcome


# ---- a settled case -------------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("slim", ["1", "0"])
def test_settled_and_identity_says_finish_ends_the_run_without_a_question(case, monkeypatch, slim):
    monkeypatch.setenv("J2_SLIM", slim)
    say_go_on(case)
    audit(case, monkeypatch)
    n = len(case.chat)
    fmt, task = decide(case, monkeypatch, FINISH)
    assert told((fmt, task)) == (True, True)
    assert case.turn is None and not case.paused and len(case.audits) == 1 and receipts(case) == []
    assert case.outcome.startswith("Done with open items: shipped as is without running it, on the Requester's decision.") and not case.outcome.startswith("Done:")
    assert f"Never run on this computer: {NEVER}." in case.outcome
    (said,) = [m for m in case.chat[n:] if m["who"] == "identity"]
    assert "without running it, as you said" in said["text"] and f"so not tested: {NEVER}." in said["text"] and "All done and tested" not in said["text"]
    assert case.accepted == [TEST] and summary(case)["status"] == "done_with_open_items"


def test_the_end_names_each_quality_check_still_open(case, monkeypatch):
    say_go_on(case)
    rid, text = first_rubric(case)
    audit(case, monkeypatch, rubric=[rid])
    decide(case, monkeypatch, FINISH)
    assert f"Also still open: {text.rstrip('.')}." in case.chat[-1]["text"] and rid in case.outcome and case.accepted == [TEST, rid]


def test_settled_but_a_quality_check_names_a_mistake_goes_back_to_adaptation(case, monkeypatch):
    say_go_on(case)
    audit(case, monkeypatch, rubric=[first_rubric(case)[0]])
    assert told(decide(case, monkeypatch, REWORK)) == (True, True)
    assert case.turn == "adaptation" and "fix the greeting" in case.handoff["why"] and case.accepted == [] and not case.outcome


@pytest.mark.parametrize("value", [False, None, "true", 1])
def test_only_a_real_true_ends_the_run(case, monkeypatch, value):
    say_go_on(case)
    audit(case, monkeypatch)
    decide(case, monkeypatch, {**REWORK, "finish_without_running": value})
    assert case.turn == "adaptation" and not case.outcome


def test_an_item_p59_left_unchecked_counts_as_not_run(case, monkeypatch):
    """Audit passed item 2 and only code could not run it; a quality check is open, so P59's own ending does not come first."""
    say_go_on(case)
    a = audit(case, monkeypatch, {}, rubric=[first_rubric(case)[0]])
    assert "F-2" in a["mechanical"]["not_run"] and OWN not in a["mechanical"]
    assert told(decide(case, monkeypatch, FINISH)) == (True, True) and NEVER in case.outcome


def test_an_unchecked_condition_is_settled_and_named(case, monkeypatch):
    say_go_on(case)
    a = audit(case, monkeypatch, conds=[{"id": "C2", "text": "The test passes.", "check": "test-passed", "met": False, "evidence": "e"}])
    a["mechanical"]["not_run"] = {"C2": {"cause": "no_sandbox_command"}}
    assert told(decide(case, monkeypatch, FINISH)) == (True, True) and f"The test passes ({MACHINE})" in case.outcome


# ---- each condition made false, one at a time --------------------------------------------------------------------------------------------
def cond(**kw):
    return {"id": "C9", "text": "A condition", "check": "x", "met": False, "evidence": "e", **kw}


def build_cause(run, monkeypatch, a):
    a["mechanical"][OWN]["F-2"] = {"cause": "env_bad_pin"}


def no_cause(run, monkeypatch, a):
    del a["mechanical"][OWN]


def wrong_after_all(run, monkeypatch, a):
    a["results"][1]["verdict"] = WRONG      # the cause is stored, but the item was judged wrong since (a settled dispute)


def nothing_open(run, monkeypatch, a):
    a["results"][1].update(verdict="PASS", **{"pass": True})


def later_stage(run, monkeypatch, a):
    run.stages, run.stage_i = [run.output, "website"], 0


FALSE = {
    "the answer is false": dict(answer=False),
    "no answer yet": dict(answer=None),
    "no item is open": dict(change=nothing_open),
    "an item is wrong": dict(audit=dict(items={FILE: WRONG, TEST: BLOCKED})),
    "the blocked item is wrong": dict(audit=dict(items={TEST: WRONG})),
    "an item with a stored cause is wrong": dict(change=wrong_after_all),
    "the build stopped the check": dict(change=build_cause),
    "no cause is stored": dict(change=no_cause),
    "a condition is not met": dict(audit=dict(conds=[cond()])),
    "a warning condition is not met": dict(audit=dict(conds=[cond(severity="warn")])),
    "an extra issue needs a revision": dict(audit=dict(extras=[{"id": "X-1", "criterion": "x", "verdict": WRONG, "note": "n", "pass": False}])),
    "audit needs a fact": dict(audit=dict(fact="Which python do you have?"), asks=True),
    "a real run is waiting": dict(patch=("_real_run_pending", ["item 2's real run has not run"])),
    "a real run did not pass": dict(patch=("_real_run_open", ["W-2's real run did not pass: x"])),
    "a later stage is left": dict(change=later_stage),
}


@pytest.mark.parametrize("name", FALSE)
def test_a_case_that_is_not_settled_is_as_before(case, monkeypatch, name):
    """Identity's prompt is the same as with no answer at all, and nothing ends early even when its reply says finish."""
    how = FALSE[name]
    if how.get("answer", True) is not None:
        say_go_on(case, how.get("answer", True))
    a = audit(case, monkeypatch, **{"rubric": [first_rubric(case)[0]], **how.get("audit", {})})
    if change := how.get("change"):
        change(case, monkeypatch, a)
    if patch := how.get("patch"):
        monkeypatch.setattr(case, patch[0], lambda *x, **k: list(patch[1]))
    prompt = decide(case, monkeypatch, FINISH)
    assert told(prompt) == (False, False)
    assert case.accepted == [] and (case.paused and case.outcome.startswith("Paused:") if how.get("asks") else case.turn == "adaptation" and not case.outcome)
    (Path(case.dir) / "without_running.json").unlink(missing_ok=True)
    case.paused, case.turn = None, "identity"
    assert decide(case, monkeypatch) == prompt


def test_the_same_audit_is_settled_when_every_condition_holds(case, monkeypatch):
    """The base of the table above: with nothing made false the case is settled."""
    say_go_on(case)
    audit(case, monkeypatch, rubric=[first_rubric(case)[0]])
    assert told(decide(case, monkeypatch)) == (True, True)


def test_a_run_with_nothing_built_is_never_settled(case, monkeypatch):
    say_go_on(case)
    audit(case, monkeypatch)["version"] = 0
    assert told(decide(case, monkeypatch)) == (False, False)


def test_a_run_with_no_audit_is_never_settled(case, monkeypatch):
    say_go_on(case)
    assert case.audits == [] and told(decide(case, monkeypatch, FINISH)) == (False, False) and not case.outcome


def test_a_real_run_still_planned_keeps_it_from_being_settled(folder_run, j2ft, monkeypatch):  # noqa: F811
    run = checked_run(folder_run)
    run.budget, run.spent = 400, 10
    stop_rerun(monkeypatch, j2ft)
    monkeypatch.setattr(run, "_real_run_next", lambda r: False)
    monkeypatch.setattr(run, "_real_run_items", lambda pending=False, own=False: [TEST] if own else [])
    say_go_on(run)
    audit(run, monkeypatch, rubric=[first_rubric(run)[0]])
    assert told(decide(run, monkeypatch)) == (False, False)


# ---- what must not change ---------------------------------------------------------------------------------------------------------------
def test_the_first_question_is_still_asked(case, monkeypatch):
    audit(case, monkeypatch)
    ask = {"to_requester": "Tests can't start here.", "needs_requester": True, "requester_questions": [{"question": "Go on without running?", "kind": "decision", "item": 2}],
           "finish_without_running": True}
    assert told(decide(case, monkeypatch, ask)) == (False, False)
    assert case.paused and case.paused["handoff"]["kind"] == "requester_answered" and "Go on without running?" in case.paused["questions"][0]["question"]


@pytest.mark.parametrize("said", [None, True])
def test_the_same_failure_twice_still_asks_first(case, monkeypatch, said):
    if said:
        say_go_on(case)
    audit(case, monkeypatch), audit(case, monkeypatch)
    seen = []
    monkeypatch.setattr(case, "_identity_limit", seen.append)
    assert decide(case, monkeypatch) is None and seen[0]["reason"].startswith("The same failure came back twice in a row")


def test_the_options_are_the_same_with_and_without_the_cause(case, monkeypatch):
    a = audit(case, monkeypatch)

    def options():
        monkeypatch.setattr(case, "call", lambda *x, **k: {"say": "It stopped.", "question": "Go on?"})
        case.last_limit = None
        case._identity_limit({"reason": "x"})
        return case.paused["questions"], case.chat[-1]["text"]
    with_cause = options()
    del a["mechanical"][OWN]
    assert options() == with_cause and MACHINE not in with_cause[1]


@pytest.mark.parametrize("said", [None, True])
def test_p59s_ending_still_comes_first(case, monkeypatch, said):
    if said:
        say_go_on(case)
    audit(case, monkeypatch, {})      # Audit passed everything; only code could not run the test
    assert decide(case, monkeypatch) is None      # no call: P59 ends the run in its own words
    assert "Everything else is built and passes. Not checked on this computer: " in case.chat[-1]["text"] and "without running it" not in case.outcome
