"""D899 (P328): once the run has an audit, Priority prices work on a shorter prompt: the whole chat, and a row for each done workflow that keeps
what it cost. Every rule of what the prompt holds, with the chat in full and summarised; the retry; every call that keeps the whole prompt
(compared character for character); and the side effects. Made-up data only; `_ask` is replaced, so no model is called."""
import copy
import json

import pytest
from test_engine_patches import inbox_run, j2ft  # noqa: F401
from test_identity_short_prompt_d893 import (BRIEF, FULL_TASK, ITEMS, ROW, STATUSES, TABLE, by_status, parts, price, priority_run, run, said,  # noqa: F401
                                             summed, whole_of)

COST = {"cost": 5, "estimate": {"money": 4}, "charged": True, "calls_used": 2, "retries_used": 1, "envelope": {"money_limit": 5, "model_call_limit": 2},
        "dependencies": ["W-9"]}
GRANT = {"say": "@Adaptation Granted.", "decision": "GRANT", "next": "Adaptation"}


@pytest.fixture
def pricing(run, monkeypatch):  # noqa: F811
    """The run of the Identity tests (a workflow of each status, three audits, a chat of 70 messages) when Priority is up."""
    for w in run.workflows:
        w.update(copy.deepcopy(COST))
    run.step, run.turn, run.handoff = 2, "priority", {"kind": "proposal"}
    monkeypatch.setattr(run, "_agree", lambda wfs: None)
    return run


def before_and_after(run):  # noqa: F811
    """One pricing turn -> (today's state, the state sent), once the chat sent is found to be today's."""
    before, today = json.loads(run.state("priority")), run.chat_view()
    state, chat = price(run)
    assert run.sent[-1][0] == "priority" and chat == today
    return before, state


def is_short(run, sent):  # noqa: F811
    return not sent[2].startswith(whole_of(run) + FULL_TASK)


# ---- what the short prompt holds -------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("summarised", [False, True])
def test_the_chat_and_the_task_are_whole(pricing, request, summarised):
    if summarised:
        request.getfixturevalue("summed")
    _, _ = before_and_after(pricing)
    prompt = pricing.sent[-1][2]
    body, task = prompt.split(FULL_TASK, 1)
    assert "left out" not in body and ("OLD PROPOSAL words" in body) is not summarised and ("- the summary" in body) is summarised
    assert is_short(pricing, pricing.sent[-1])
    pricing.audits, pricing.exchanges = [], pricing.exchanges - 1      # the same turn before an audit: today's task
    pricing.conflicts, pricing.conflict = pricing.conflicts[:1], None
    price(pricing)
    assert pricing.sent[-1][2].split(FULL_TASK, 1)[1] == task and task.startswith("ON THE TABLE: ")


def test_a_done_workflow_is_a_row_that_keeps_what_it_cost_and_any_other_is_whole(pricing):
    before, state = before_and_after(pricing)
    was, now = by_status(before), by_status(state)
    assert list(now) == list(STATUSES)
    assert now["done"] == {k: v for k, v in was["done"].items() if k in ROW | set(COST)} and set(COST) | ROW == set(now["done"])
    assert {k: now["done"][k] for k in COST} == COST and {"atoms", "judge", "covers_text", "item_status"} <= set(was["done"])
    for status in STATUSES[1:]:
        assert now[status] == was[status], status


@pytest.mark.parametrize("field", sorted(COST))
def test_a_cost_field_without_a_value_is_left_out_and_a_zero_stays(j2ft, field):  # noqa: F811
    done = {"id": "W-1", "status": "done", "atoms": [], **COST}
    get = lambda w: j2ft.priority_state({"requester_brief": "", "charter": None, "audits": [], "workflows": [w]}, "", "", True)["workflows"][0]      # noqa: E731
    assert get(done)[field] == COST[field]
    assert field not in get({**done, field: None}) and field not in get({k: v for k, v in done.items() if k != field})
    for empty in (0, False, [], {}):
        assert get({**done, field: empty})[field] == empty


def test_a_done_row_keeps_what_is_not_built_and_a_text_the_charter_does_not_hold(pricing):
    left = {ITEMS[1]: {"status": "blocked", "reason": "no key"}}
    pricing.workflows[0]["item_status"].update(left)
    pricing.workflows[0]["covers_text"] = [ITEMS[0], "An item in other words"]
    done = by_status(before_and_after(pricing)[1])["done"]
    assert done["item_status"] == left and done["covers_text"] == [ITEMS[0], "An item in other words"]


def test_audits_older_ones_are_what_did_not_pass_and_the_latest_is_whole(pricing):
    before, state = before_and_after(pricing)
    assert len(before["audits"]) == 3 and state["audits"][-1] == before["audits"][-1]      # this task repeats no finding
    assert state["audits"][:2] == [{**a, "passed": 1, "results": a["results"][1:]} for a in before["audits"][:2]]


def test_a_finding_the_task_repeats_in_full_is_said_once(pricing):
    result = json.loads(pricing.state("priority"))["audits"][-1]["results"][2]
    task = f"ON THE TABLE: {json.dumps([result])} x"
    pricing.call("priority", '{"x": int}', task, lambda: "{}")
    assert [r["id"] for r in parts(pricing.sent[-1][2])[0]["audits"][-1]["results"]] == ["F-1", "F-2"]


@pytest.mark.parametrize("summarised", [False, True])
def test_the_charter_the_brief_and_everything_else(pricing, request, summarised):
    if summarised:
        request.getfixturevalue("summed")
    before, state = before_and_after(pricing)
    assert state["charter"]["done_when"] == before["charter"]["done_when"] and state["charter"]["core_items"] == [1, 2]
    assert ("requester_brief" in state) is summarised and before["requester_brief"] == BRIEF
    rest = set(before) - {"requester_brief", "charter", "workflows", "audits"}
    assert {"budget", "conflicts", "requester_decisions", "negotiation"} <= rest
    assert {k: state[k] for k in rest} == {k: before[k] for k in rest} and set(state) <= set(before)


def test_with_a_summarised_chat_finished_work_and_older_audits_are_whole(pricing, summed):  # noqa: F811
    before, state = before_and_after(pricing)
    assert state["workflows"] == before["workflows"] and state["audits"] == before["audits"]


@pytest.mark.parametrize("whole_chat", [False, True])
def test_the_runs_own_data_is_not_changed(pricing, j2ft, whole_chat):  # noqa: F811
    run, state = pricing, json.loads(pricing.state("priority"))  # noqa: F811
    keep, same = copy.deepcopy((run.workflows, run.audits, run.conflicts, run.goal, run.request, run.chat)), copy.deepcopy(state)
    task = j2ft.PRICE_TASK + json.dumps(state["audits"][-1]["results"])
    j2ft.priority_state(state, run.chat_view(), task, whole_chat)
    assert state == same
    run.context("priority", run._short_turn("priority", task=task), task)
    assert (run.workflows, run.audits, run.conflicts, run.goal, run.request, run.chat) == keep


# ---- which calls get it ----------------------------------------------------------------------------------------------------------------------
def test_the_retry_for_a_missing_price_is_short_too(pricing, monkeypatch):
    lost = iter([["Send it"], []])
    monkeypatch.setattr(pricing, "_kept_price", lambda wfs, table: (wfs, next(lost)))
    pricing.replies = [dict(GRANT), dict(GRANT)]
    price(pricing)
    (_, _, first), (_, _, again) = pricing.sent
    assert "GRANTED WITHOUT A PRICE" in again and "GRANTED WITHOUT A PRICE" not in first
    for prompt in (first, again):
        state, chat = parts(prompt)
        assert "atoms" not in by_status(state)["done"] and by_status(state)["done"]["cost"] == 5 and "OLD PROPOSAL words" in chat


def whole_call(run, act, *replies):  # noqa: F811
    """`act` makes one call of Priority's: its prompt starts with today's context, to the character."""
    today, run.replies = whole_of(run), list(replies)
    act()
    assert run.sent[0][0] == "priority" and run.sent[0][2].startswith(today + FULL_TASK)
    return run.sent[0][2].split(FULL_TASK, 1)[1]


def test_before_the_first_audit(pricing):
    pricing.audits = []
    assert whole_call(pricing, lambda: price(pricing)).startswith("ON THE TABLE: ")


@pytest.mark.parametrize("status", ["open", "escalated", "a status added later"])
def test_while_a_conflict_is_not_settled(pricing, status):
    pricing.conflicts.append({**pricing.conflicts[0], "id": "C-2", "status": status})
    whole_call(pricing, lambda: price(pricing))


@pytest.mark.parametrize("off", ["J2_SLIM=0", "mock"])
def test_shorter_prompts_off_and_a_mock_run(pricing, j2ft, monkeypatch, off):  # noqa: F811
    monkeypatch.setenv("J2_SLIM", "0") if off == "J2_SLIM=0" else monkeypatch.setattr(j2ft.llm, "MOCK", True)
    whole_call(pricing, lambda: price(pricing))


def test_a_dispute(pricing):
    pricing.conflicts.append({"id": "C-2", "cycle": 1, "topic": "schedule", "between": ["coordination", "priority"], "about": "W-5", "subject": "W-5",
                              "status": "settled", "attempts": [], "detail": None, "resolved_by": None})      # settled, so only the task tells
    task = whole_call(pricing, lambda: pricing._turn_priority({"kind": "dispute", "conflict": "C-2"}), {"say": "s", "agree": False, "position": "p"})
    assert task.startswith("DISAGREEMENT C-2")


def test_the_envelope_check(pricing):
    w = pricing.workflows[4]
    w.update(charged=False, cost=9_999)
    task = whole_call(pricing, lambda: pricing._turn_priority({"kind": "envelope", "wid": w["id"]}), {"say": "s", "decision": "HOLD", "next": "Coordination"})
    assert task.startswith("RUN ENVELOPE CHECK")


@pytest.mark.parametrize("about", ["the price", "ON THE TABLE: "])
def test_a_builders_question(pricing, about):
    pricing.step = 3
    entry = {"id": "Q-1", "about": about, "question": "What may it cost?"}
    assert "What may it cost?" in whole_call(pricing, lambda: pricing._board_answer(entry, "W-5 Builder", "function", "priority"), {"answer": "five"})


def test_an_answer_only_call_is_whole_even_on_the_pricing_task(pricing):
    whole_call(pricing, lambda: pricing.call("priority", '{"answer": str}', "ON THE TABLE: []", lambda: "{}", answer_only=True), {"answer": "x"})


@pytest.mark.parametrize("task", ["", "price it", " ON THE TABLE: []", "on the table: []", "ON THE TABLE []", "NEW: ON THE TABLE: []", "WHY YOU ARE UP: x"])
def test_a_task_it_does_not_know(pricing, task):
    pricing.step = 3
    whole_call(pricing, lambda: pricing.call("priority", '{"x": int}', task, lambda: "{}"), {})


@pytest.mark.parametrize("fn", ["identity", "adaptation", "coordination", "audit"])
def test_another_functions_call_on_the_same_task_is_whole(pricing, j2ft, fn):  # noqa: F811
    pricing.step = 3
    today = whole_of(pricing, fn) + (j2ft.product_files_text(pricing._out_dir()) if fn in ("adaptation", "coordination") else "")
    pricing.call(fn, '{"x": int}', "ON THE TABLE: []", lambda: "{}")
    assert pricing.sent[-1][2].startswith(today + FULL_TASK) and pricing._short_turn(fn, task="ON THE TABLE: []") is False


def test_context_is_whole_unless_the_call_asks_for_the_short_one(pricing, j2ft):  # noqa: F811
    assert pricing._short_turn("priority", task=j2ft.PRICE_TASK) is True
    assert pricing.context("priority") == pricing.context("priority", False, j2ft.PRICE_TASK) == whole_of(pricing)


# ---- the side effects ------------------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", ["proposal", "dispute", "envelope"])
def test_a_turn_is_described_before_its_task_is_known(pricing, j2ft, kind):  # noqa: F811
    pricing.handoff = {"kind": kind}
    assert pricing._short_turn("priority") is False
    info = pricing._turn_info("priority", kind, j2ft.turn_step("priority", kind, pricing.step))
    assert "shortened" not in dict(info.context)["workflows"]


def test_audits_size_limit_counts_the_whole_prompt_after_a_short_call(pricing, monkeypatch):
    call = lambda: pricing.call("priority", '{"x": int}', "ON THE TABLE: []", lambda: "{}")      # noqa: E731
    call()
    short = pricing.rest_chars["priority"]
    monkeypatch.setenv("J2_SLIM", "0")
    call()
    assert len(pricing.sent[0][2]) < len(pricing.sent[1][2]) and short == pricing.rest_chars["priority"] > len(whole_of(pricing))


def test_the_record_of_what_priority_read_says_finished_work_was_shortened(pricing):
    price(pricing)
    assert said(pricing)["workflows"].endswith("W-8 a status added later (1 done, shortened to one row each)")


def test_the_record_says_nothing_was_shortened_when_nothing_was(pricing, request):
    pricing.audits, audits = [], pricing.audits
    price(pricing)
    assert "shortened" not in said(pricing)["workflows"]
    pricing.audits, pricing.conflicts = audits, pricing.conflicts[:1]
    request.getfixturevalue("summed")
    price(pricing)
    assert "shortened" not in said(pricing)["workflows"]
