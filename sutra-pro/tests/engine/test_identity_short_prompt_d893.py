"""D893 (P322): Identity decides at step 8 on a shorter prompt. Every rule of what stays, with the chat in full and with the chat summarised,
every call that keeps the whole prompt (compared character for character), and the record of what Identity read. Made-up data only; `_ask`
is replaced, so no model is called."""
import copy
import json
from pathlib import Path

import pytest
from test_engine_patches import inbox_run, j2ft  # noqa: F401

BRIEF = "Build an agent that sends a digest\nevery morning, \"short\" and polite."
FIELDS = {"id", "proposal_id", "name", "status", "covers", "fixes", "fix_of", "outputs", "cost", "estimate", "charged", "calls_used",
          "retries_used", "envelope", "failure", "known_gaps", "checks_failed", "superseded_by"}
LONG = {"purpose": "why it is there", "completion_check": "how it is checked", "covers_text": ["item one"], "item_status": {"item one": "built"},
        "atoms": [], "judge": {"score": 0.9}, "dependencies": []}
STATUSES = ("done", "failed", "superseded", "skipped", "registered", "running", "unfunded", "a status added later")
TABLE = [{"id": "P-9", "name": "Send it", "kind": "build", "cost": 7, "covers": [1], "outputs": ["send.py"]}]
FULL_TASK = "\n\nYOUR TURN:\n"


def workflow(n, status):
    return {**{k: f"{k} of W-{n}" for k in FIELDS}, "id": f"W-{n}", "status": status, "cost": 5, "charged": False, "calls_used": 1, "retries_used": 0,
            "covers": [1], "envelope": {"money_limit": 5, "model_call_limit": 2}, **copy.deepcopy(LONG)}


def audit_of(cycle, *verdicts):
    return {"cycle": cycle, "version": cycle, "all_pass": False, "results": [
        {"id": f"F-{cycle}{n}", "criterion": f"criterion {cycle}{n}", "verdict": v, "severity": "major", "note": f"note {cycle}{n}", "pass": v == "PASS"}
        for n, v in enumerate(verdicts)]}


@pytest.fixture
def priority_run(j2ft, inbox_run, monkeypatch):
    """A real run (mock off) at step 3 with every kind of workflow, two audits and 70 messages. `run.sent` is every prompt sent."""
    run, sent = inbox_run, []
    run.request = BRIEF
    run.step = 0
    run.post("system", "OWNER RULE: always ask me first")
    run.post("user", BRIEF)
    run.step = 2
    run.post("system", "SYSTEM NOTE while the work runs")
    run.post("priority", "OLD RULING: ten credits held in reserve", decision="GRANT")
    run.post("priority", "ENVELOPE LINE written by code", auto=True)
    run.post("adaptation", "OLD PROPOSAL words")
    run.post("user", "LATER WISH of the Requester")
    run.post("identity", "TEST NOTE for humans", test=True)
    for n in range(62):
        run.post("adaptation", f"filler {n}")
    run.workflows = [workflow(n + 1, s) for n, s in enumerate(STATUSES)]
    run.audits = [audit_of(1, "NEEDS_REVISION", "PASS"), audit_of(2, "PASS", "NEEDS_REVISION", "BLOCKED_BY_EVIDENCE", "PASS")]
    run.conflicts = [{"id": "C-1", "status": "settled", "topic": "proposal", "between": ["adaptation", "priority"], "subject": "s", "attempts": []}]
    run.step = 3
    run.sent, run.replies = sent, []

    def ask(tag, system, user, mock, **kw):
        sent.append((tag["function"], system, user))
        return json.dumps(run.replies.pop(0) if run.replies else {"say": "@Adaptation No.", "decision": "REFUSE", "next": "Adaptation"})
    monkeypatch.setattr(j2ft, "_ask", ask)
    monkeypatch.setattr(j2ft.llm, "MOCK", False)
    monkeypatch.delenv("J2_SLIM", raising=False)
    return run


def parts(prompt):
    """(STATE, CHAT) of a prompt."""
    state, end = json.JSONDecoder().raw_decode(prompt, len("STATE:\n"))
    assert prompt[end:].startswith("\n\nCHAT:\n")
    return state, prompt[end + len("\n\nCHAT:\n"):].split(FULL_TASK)[0]


def whole_of(run, fn="priority"):
    """Today's context of a function that reads the whole run, written out here and not taken from `context`."""
    return f"STATE:\n{run.state(fn)}\n\nCHAT:\n{run.chat_view()}"


def price(run):
    """One pricing turn -> (state, chat) of the last prompt it sent."""
    run._turn_priority({"kind": "proposal", "table": copy.deepcopy(TABLE)})
    return parts(run.sent[-1][2])


ROW = {"id", "proposal_id", "name", "status", "purpose", "covers", "fixes", "fix_of", "revises", "outputs", "version", "cycle", "completion_check",
       "failure", "known_gaps", "last_check", "superseded_by"}
ITEMS = ["agent.py sends the digest.", "test_agent.py passes.", "It ran once for real."]
KINDS = ("audit", "answer", "limit")
MIXED = {"to_requester": "@Adaptation rework W-3 now", "to_agents": "", "done": False, "next": "Adaptation"}


def whole(run):
    return whole_of(run, "identity")


def item(n, verdict, note, **kw):
    return {"id": f"F-{n}", "item": n, "criterion": ITEMS[n - 1], "verdict": verdict, "severity": "major", "note": note, "pass": verdict == "PASS", **kw}


@pytest.fixture
def run(priority_run):
    """The same run at step 8: each status once, three audits, a charter with a check, a kind and a core mark by item text."""
    run = priority_run
    run.goal = {"statement": "x", "done_when": list(ITEMS), "core_items": ITEMS[:2], "item_kinds": {ITEMS[0]: "code"},
                "item_checks": {**{t: {"type": "pytest", "target": f"t{n}.py"} for n, t in enumerate(ITEMS)}, "An item dropped since": {"type": "file-exists"}}}
    for w in run.workflows:
        w.update(revises=None, version=1, cycle=1, last_check={"ok": True}, covers_text=[ITEMS[0]], atoms=[{"id": "a1", "goal": "a step"}],
                 item_status={ITEMS[0]: {"status": "built", "reason": ""}})
    run.audits = [{"cycle": c, "version": c, "all_pass": False, "results": [item(1, "PASS", f"passed in {c}"), item(2, "NEEDS_REVISION", f"failed in {c}"),
                                                                          item(3, "BLOCKED_BY_EVIDENCE", f"blocked in {c}")]} for c in (1, 2, 3)]
    run.audits[2]["results"][1].update(verdict="PASS", **{"pass": True})      # the last two fail differently: Identity decides, and no limit is hit
    run.step, run.turn, run.budget, run.spent = 7, "identity", 400, 10
    return run


@pytest.fixture
def summed(run, j2ft, monkeypatch):  # noqa: F811
    """The same run once the engine has summarised its older chat."""
    monkeypatch.setattr(j2ft, "CHAT_FULL_CHARS", 200)
    run.summary, run.summary_upto = "- the summary", 29
    return run


def turn(run, kind="audit"):
    """One real Identity turn of `kind` -> (state, chat) of the first prompt it sent."""
    at, step = len(run.sent), {"audit": run._identity_audit, "answer": run._identity_hears_requester, "limit": run._identity_limit}[kind]
    run.handoff = {"audit": {"kind": "audit"}, "answer": {"kind": "requester_answered", "answer": "it is blue", "asked": [{"question": "Which colour?"}]},
                   "limit": {"kind": "limit", "reason": "The same failure came back twice."}}[kind]
    run.replies = run.replies or [{"say": "s", "to_requester": "", "to_agents": "Please rework it.", "done": False, "next": "Adaptation", "question": "Go on?"}]
    step(run.handoff)
    assert run.sent[at][0] == "identity" and run.call_log[at]["step"] == 8
    return parts(run.sent[at][2])


def by_status(state):
    return {w["status"]: w for w in state["workflows"]}


# ---- what the short prompt holds ----------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", KINDS)
def test_the_chat_is_never_cut(run, kind):
    today = run.chat_view()
    _, chat = turn(run, kind)
    assert chat == today and "OLD PROPOSAL words" in chat and "left out" not in chat


@pytest.mark.parametrize("kind", KINDS)
def test_a_done_workflow_is_one_row_and_any_other_is_whole(run, kind):
    before = by_status(json.loads(run.state("identity")))
    after = by_status(turn(run, kind)[0])
    assert list(after) == list(STATUSES)
    assert set(after["done"]) == ROW and after["done"] == {k: v for k, v in before["done"].items() if k in ROW}
    assert {"atoms", "judge", "dependencies", "covers_text", "item_status"} <= set(before["done"])
    for status in STATUSES[1:]:      # failed, superseded and skipped too, and one added later
        assert after[status] == before[status], status


def test_a_done_row_keeps_every_item_that_is_not_built(run):
    left = {ITEMS[1]: {"status": "blocked", "reason": "no key"}, ITEMS[2]: {"status": "not_built", "reason": "later"}, "x": {"status": "added later"}}
    run.workflows[0]["item_status"].update(left)
    assert by_status(turn(run)[0])["done"]["item_status"] == left


def test_a_done_row_keeps_covers_text_when_the_charter_does_not_hold_it(run):
    run.workflows[0]["covers_text"] = [ITEMS[0], "An item in other words"]
    assert by_status(turn(run)[0])["done"]["covers_text"] == [ITEMS[0], "An item in other words"]


@pytest.mark.parametrize("kind", KINDS)
def test_an_older_audit_is_what_did_not_pass_and_a_count(run, kind):
    before = json.loads(run.state("identity"))["audits"]
    after = turn(run, kind)[0]["audits"]
    assert len(after) == 3 and "passed" not in after[2]
    for old, new in zip(before[:2], after[:2]):
        assert new == {**old, "passed": 1, "results": old["results"][1:]}


def test_the_latest_audit_loses_only_what_the_task_repeats_in_full(run):
    assert turn(run, "audit")[0]["audits"][-1] == {"cycle": 3, "version": 3, "all_pass": False, "results": []}      # the task has every finding in full
    for word in ("passed in 3", "failed in 3", "blocked in 3"):
        assert word in run.sent[0][2].split(FULL_TASK)[1]


def test_the_latest_audit_is_whole_when_the_task_does_not_repeat_it(run):
    before = json.loads(run.state("identity"))["audits"][-1]
    assert len(before["results"]) == 3 and turn(run, "limit")[0]["audits"][-1] == before      # this task names the items that passed, not the findings


@pytest.mark.parametrize("change", [{"note": "another note"}, {"verdict": "PASS_WITH_WARNING"}, {"severity": "minor"}, {"id": "F-9"}, {"criterion": "Another item"}])
def test_a_result_whose_values_stand_apart_in_the_task_is_not_a_repeat(run, j2ft, change):
    state = json.loads(run.state("identity"))
    (result,) = state["audits"][-1]["results"] = state["audits"][-1]["results"][1:2]
    pair = [{**result, **change}, {"id": "Z", **{k: result[k] for k in change}}]      # every value is written, but no one finding has them all
    task = f"FINDINGS: {json.dumps(pair)}\nTHE END"
    assert all(json.dumps(v) in task for v in result.values())
    assert j2ft.identity_state(state, "", task, True)["audits"][-1]["results"] == [result]
    task = f"They wrote [{{ and [{{\"a\": 1.\nFINDINGS: {json.dumps([{**result, 'item': 2}])}"      # text that only looks like a list does not hide one
    assert j2ft.identity_state(state, "", task, True)["audits"][-1]["results"] == []


def test_the_charter_says_an_items_number_where_it_repeated_its_text(run):
    before = json.loads(run.state("identity"))["charter"]
    after = turn(run)[0]["charter"]
    checks = before["item_checks"]
    assert after["done_when"] == before["done_when"] == [{"item": n, "criterion": t} for n, t in enumerate(ITEMS, 1)]
    assert after["item_checks"] == {"1": checks[ITEMS[0]], "2": checks[ITEMS[1]], "3": checks[ITEMS[2]], "An item dropped since": {"type": "file-exists"}}
    assert after["item_kinds"] == {"1": "code"} and after["core_items"] == [1, 2]
    same = [k for k in before if k not in ("item_checks", "item_kinds", "core_items")]
    assert {k: after[k] for k in same} == {k: before[k] for k in same} and set(after) == set(before)


def test_two_items_with_the_same_text_lose_nothing(run):
    run.goal["done_when"] = [ITEMS[0], ITEMS[1], ITEMS[0]]
    before = json.loads(run.state("identity"))["charter"]
    after = turn(run)[0]["charter"]
    assert after["done_when"] == before["done_when"] and len(after["done_when"]) == 3
    text = {str(d["item"]): d["criterion"] for d in after["done_when"]}
    assert {text.get(k, k): v for k, v in after["item_checks"].items()} == before["item_checks"]
    assert [text[str(n)] for n in after["core_items"]] == before["core_items"]


def test_a_charter_without_checks_kinds_or_core_items_gets_none(run):
    for k in ("item_checks", "item_kinds", "core_items"):
        run.goal.pop(k)
    before = json.loads(run.state("identity"))["charter"]
    assert turn(run)[0]["charter"] == before


def test_the_brief_leaves_state_only_when_the_chat_holds_the_same_text(run):
    state, chat = turn(run)
    assert "requester_brief" not in state and BRIEF in chat


def test_a_brief_the_chat_does_not_hold_stays_in_state(run):
    run.request = BRIEF + " And one word more."
    assert turn(run)[0]["requester_brief"] == run.request


def test_everything_else_in_state_is_as_today(run):
    before = json.loads(run.state("identity"))
    after = turn(run)[0]
    rest = [k for k in before if k not in ("requester_brief", "charter", "workflows", "audits")]
    assert {"conflicts", "requester_decisions", "requester_feedback", "cycle", "negotiation", "budget"} <= set(rest)
    assert {k: after[k] for k in rest} == {k: before[k] for k in rest} and set(after) <= set(before)


@pytest.mark.parametrize("kind", KINDS)
def test_with_a_summarised_chat_the_work_and_the_older_audits_are_whole(summed, kind):
    today, before = summed.chat_view(), json.loads(summed.state("identity"))
    state, chat = turn(summed, kind)
    assert chat == today and chat.startswith("(Long chat:") and "- the summary" in chat
    assert state["workflows"] == before["workflows"] and state["audits"][:2] == before["audits"][:2]
    assert len(state["audits"]) == 3 and state["requester_brief"] == BRIEF      # the summary does not hold the brief, so STATE does


def test_with_a_summarised_chat_the_rest_is_still_said_once(summed):
    summed.chat[-1]["text"] = BRIEF
    state, chat = turn(summed)
    assert BRIEF in chat and "requester_brief" not in state
    assert state["audits"][-1]["results"] == [] and state["charter"]["core_items"] == [1, 2] and set(state["charter"]["item_kinds"]) == {"1"}


@pytest.mark.parametrize("full, tail", [(0, 0), (-1, 0), (-1, 1)])
def test_the_whole_chat_is_told_by_what_chat_view_sends(run, j2ft, monkeypatch, full, tail):
    """At the exact limits of `chat_view`: as long as CHAT_FULL_CHARS, one over it, and one over it with no message older than the tail."""
    text = "\n".join(j2ft.line(m) for m in run.chat if j2ft.for_agents(m))
    monkeypatch.setattr(j2ft, "CHAT_FULL_CHARS", len(text) + full)
    monkeypatch.setattr(j2ft, "CHAT_TAIL", len(run.chat) if tail else 40)
    monkeypatch.setattr(run, "_summarize", lambda older: run.__dict__.update(summary="- s", summary_upto=len(older)))
    assert (run.chat_view() == text) is run._whole_chat() is (full == 0 or tail == 1)


def test_the_runs_own_data_is_not_changed(run, j2ft):
    state = json.loads(run.state("identity"))      # `state` itself numbers the charter's items, today and after this
    keep, same = copy.deepcopy((run.workflows, run.audits, run.conflicts, run.goal, run.request, run.chat)), copy.deepcopy(state)
    run.step, run.handoff = 8, {"kind": "audit"}
    task = json.dumps(run._findings())
    for chat_whole in (True, False):
        j2ft.identity_state(state, run.chat_view(), task, chat_whole)
        assert state == same
    run.context("identity", run._short_turn("identity"), task)
    assert (run.workflows, run.audits, run.conflicts, run.goal, run.request, run.chat) == keep


# ---- which calls get it ---------------------------------------------------------------------------------------------------------------
def is_short(prompt):
    return "atoms" not in by_status(parts(prompt)[0])["done"]


def test_the_audience_retry_gets_the_same_short_prompt(run):
    run.replies = [dict(MIXED), {"to_requester": "", "to_agents": "Please rework it.", "done": False, "next": "Adaptation"}]
    turn(run)
    first, again = run.sent[0][2], run.sent[1][2]
    assert "YOUR LAST REPLY MIXED THE TWO AUDIENCES" in again and is_short(first) and parts(again) == parts(first)


def test_a_limit_question_that_starts_from_another_turn_is_short(run):
    run.handoff = {"kind": "question", "frm": "adaptation", "question": "May we add money?"}
    run.replies = [{"say": "s", "answer": None, "user_question": None, "needs_decision": True}, {"say": "It stopped.", "question": "Go on?"}]
    today = whole(run)
    run._identity_question(run.handoff)
    question, limit = run.sent[0][2], run.sent[1][2]
    assert question.startswith(today + FULL_TASK + "QUESTION FROM") and [c["step"] for c in run.call_log] == [4, 8]
    assert "THE OPTIONS CODE WILL OFFER" in limit and is_short(limit)


def test_a_request_from_the_team_does_not_change_it(run):
    run.also_asks = [{"id": "A-1", "from": "audit", "to": "identity", "do": "tell the Requester", "cycle": 1, "status": "open"}]
    turn(run)
    assert "REQUESTS FROM THE TEAM" in run.sent[0][2] and is_short(run.sent[0][2])


def same_as_today(run, act, reply=None):
    """`act` makes Identity's call: its prompt starts with today's context, to the character."""
    today, run.replies = whole(run), [reply or {"say": "s", "to_agents": "Please rework it.", "next": "Adaptation"}]
    act()
    who, _, prompt = run.sent[0]
    assert who == "identity" and prompt.startswith(today + FULL_TASK)
    return prompt


@pytest.mark.parametrize("status", ["open", "escalated", "a status added later"])
@pytest.mark.parametrize("kind", KINDS)
def test_a_conflict_that_is_not_settled_keeps_the_whole_prompt(run, kind, status):
    run.conflicts.append({**run.conflicts[0], "id": "C-2", "status": status})
    same_as_today(run, lambda: turn(run, kind))


@pytest.mark.parametrize("off", ["J2_SLIM=0", "mock"])
@pytest.mark.parametrize("kind", KINDS)
def test_shorter_prompts_off_and_a_mock_run_keep_the_whole_prompt(run, j2ft, monkeypatch, kind, off):
    monkeypatch.setenv("J2_SLIM", "0") if off == "J2_SLIM=0" else monkeypatch.setattr(j2ft.llm, "MOCK", True)
    same_as_today(run, lambda: turn(run, kind))


class Stop(Exception):
    """What a turn does with the reply is not these tests'."""


def test_intake_keeps_the_whole_prompt(run):
    run.handoff = {"kind": "intake", "change": "make it blue"}
    with pytest.raises(Stop):
        stop_after(run, lambda: run._identity_intake(run.handoff))
    today_step(run, 1)


def stop_after(run, act):
    """Run `act` up to the end of its first model call."""
    today, real = whole(run), run._log_call

    def log(*a, **kw):
        real(*a, **kw)
        raise Stop
    run._log_call, run.today = log, today
    try:
        act()
    finally:
        run._log_call = real


def test_the_stage_decision_keeps_the_whole_prompt(run, monkeypatch):
    monkeypatch.setattr(run, "_sw", lambda k: f"the {k} stage")
    run.stages = ["one", "two"]
    run.handoff = {"kind": "stage_decision", "stage_i": 0, "choices": ["continue", "drop"], "answer": "hm, both", "asked": [{"question": "q", "options": ["a", "b"]}]}
    with pytest.raises(Stop):
        stop_after(run, lambda: run._stage_decision(run.handoff))
    assert "THE STAGES STILL TO MAKE" in run.sent[0][2]
    today_step(run, 8)


def today_step(run, step):
    who, _, prompt = run.sent[0]
    assert who == "identity" and prompt.startswith(run.today + FULL_TASK) and run.call_log[0]["step"] == step


def test_an_approval_keeps_the_whole_prompt(run):
    w = run.workflows[4]
    run.handoff = {"kind": "approval", "wid": w["id"], "over": ["money"]}
    with pytest.raises(Stop):
        stop_after(run, lambda: run._identity_approval(run.handoff))
    today_step(run, 6)


def test_a_ruling_on_a_conflict_keeps_the_whole_prompt(run):
    run.conflicts.append({"id": "C-2", "cycle": 1, "topic": "finding", "between": ["adaptation", "audit"], "about": "F-2", "subject": "F-2", "status": "escalated",
                          "attempts": [], "identity": [], "user_question": None, "user_answer": None, "escalated_to_user": False, "detail": None})
    run.handoff = {"kind": "resolve", "conflict": "C-2"}
    with pytest.raises(Stop):
        stop_after(run, lambda: run._identity_resolve(run.handoff))
    today_step(run, 4)


def test_settling_a_repeated_problem_keeps_the_whole_prompt(run):
    w = run.workflows[4]
    run.handoff = {"kind": "settle", "wid": w["id"], "problem": "p", "asked": [{"question": "q", "options": ["a", "b"]}], "answer": "do b"}
    with pytest.raises(Stop):
        stop_after(run, lambda: run._identity_settle(run.handoff))
    assert "CAME BACK TWICE" in run.sent[0][2]
    today_step(run, 4)


@pytest.mark.parametrize("step", [4, 8])
def test_a_builders_question_keeps_the_whole_prompt_whatever_the_step(run, step):
    run.step = step
    entry = {"id": "Q-1", "about": "the charter", "question": "Is it blue?"}
    assert "Is it blue?" in same_as_today(run, lambda: run._board_answer(entry, "W-5 Builder", "function", "identity"), {"answer": "yes"})


def test_the_reply_to_a_note_sent_mid_run_keeps_the_whole_prompt(run):
    run.step, run.handoff = 8, {"kind": "audit"}
    assert run._short_turn("identity") is True      # the note comes while a short turn of Identity's would be
    assert "THE REQUESTER WROTE:\nIs it blue?" in same_as_today(run, lambda: run._aside_reply("Is it blue?"), {"say": "Yes."})


@pytest.mark.parametrize("fn", ["adaptation", "priority", "coordination", "audit"])
def test_every_other_function_keeps_the_whole_prompt_at_step_8(run, j2ft, fn):
    run.step, run.handoff = 8, {"kind": "audit"}
    today = whole_of(run, fn) + (j2ft.product_files_text(run._out_dir()) if fn in ("adaptation", "coordination") else "")
    run.call(fn, '{"x": int}', "decide", lambda: "{}")
    assert run.sent[-1][2].startswith(today + FULL_TASK) and run._short_turn(fn) is False


def test_context_is_whole_unless_the_call_asks_for_the_short_one(run):
    run.step, run.handoff = 8, {"kind": "audit"}
    assert run._short_turn("identity") is True and run.context("identity") == whole(run)


@pytest.mark.parametrize("audits", [0, 3])
def test_priority_prices_on_the_whole_prompt_before_an_audit_and_on_a_short_one_after_it(run, audits):
    run.step, run.turn, run.audits = 3, "priority", run.audits[:audits]
    today, chat = whole_of(run), run.chat_view()
    price(run)
    assert run.sent[-1][2].startswith(today + FULL_TASK) is (audits == 0) and is_short(run.sent[-1][2]) is (audits == 3)      # D899 (P328)
    assert parts(run.sent[-1][2])[1] == chat and TABLE[0]["name"] in run.sent[-1][2] and run._short_turn("priority") is False


# ---- the side effects -----------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", KINDS)
def test_a_short_call_leaves_no_measure_for_audits_size_limit(run, kind):
    run.call("adaptation", '{"x": int}', "propose", lambda: "{}")
    run.sent.clear(), run.call_log.clear()
    measured = dict(run.rest_chars)
    turn(run, kind)
    assert list(measured) == ["adaptation"] and run.rest_chars == measured


def test_a_whole_identity_call_is_measured_as_before(run, monkeypatch):
    monkeypatch.setenv("J2_SLIM", "0")
    turn(run)
    assert run.rest_chars["identity"] > len(whole(run)) - 2_000


def said(run):
    row = json.loads((Path(run.dir) / "calls.jsonl").read_text(encoding="utf-8").splitlines()[-1])
    return dict(row["inputs"])


@pytest.mark.parametrize("kind", KINDS)
def test_the_record_of_what_identity_read_says_finished_work_was_shortened(run, kind):
    turn(run, kind)
    assert said(run)["workflows"].endswith("W-8 a status added later (1 done, shortened to one row each)") and said(run)["chat"].endswith(" messages")


def test_the_record_says_nothing_was_shortened_when_nothing_was(run, summed):
    turn(summed)
    assert "shortened" not in said(run)["workflows"]


def test_the_record_of_a_whole_prompt_says_nothing_was_shortened(run, monkeypatch):
    monkeypatch.setenv("J2_SLIM", "0")
    turn(run)
    assert "shortened" not in said(run)["workflows"]


def test_the_turn_the_app_is_told_of_says_it_too(run, j2ft):
    for kind, short in (("audit", True), ("requester_answered", True), ("limit", True), ("stage_decision", False), ("intake", False), ("question", False)):
        run.step, run.handoff = 7, {"kind": kind}      # a turn is described before it sets its step
        info = run._turn_info("identity", kind, j2ft.turn_step("identity", kind, run.step))
        assert ("shortened to one row each" in dict(info.context)["workflows"]) is short, kind
