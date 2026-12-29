"""D894 (P323): once the run has an audit, Adaptation plans a fix, and does its side jobs, on a shorter prompt. Every cell of what each kind
of call holds, with the chat in full and summarised; every retry; every call that keeps the whole prompt (compared character for character with
what `state`, `chat_view` and the product files give at that moment); and the side effects. Made-up data only; `_ask` is replaced, so no
model is called."""
import copy
import json
from pathlib import Path

import pytest
from test_engine_patches import inbox_run, j2ft  # noqa: F401
from test_identity_short_prompt_d893 import BRIEF, FULL_TASK, ITEMS, STATUSES, TABLE, priority_run, summed  # noqa: F401
from test_identity_short_prompt_d893 import ROW as IDENTITY_ROW
from test_identity_short_prompt_d893 import run as identity_run  # noqa: F401

from sutra_app.engine import wf_skills as S
from sutra_app.engine import wf_skills_run as R
from sutra_app.engine import wf_template_lib, wf_templates

FILES = "\n\nPRODUCT FILES made up for the test"
SIDE = ("choose", "write", "correct", "lesson", "playbook")
OTHER_TEXT = "An item in other words"
BLOCKED = {"status": "blocked", "reason": "the key was missing, says the builder"}


class Stop(Exception):
    """The test has the calls it asked for: what the engine does with the last reply is not its subject."""


@pytest.fixture
def run(identity_run, j2ft, monkeypatch):  # noqa: F811
    """The run of the Identity tests: a workflow of each status, three audits (item 2 failed in v2 and passes in v3; item 3 fails in all), a chat
    of 70 messages. `run.sent` is each prompt as (function, prompt, what today's whole prompt was at that moment)."""
    run = identity_run
    for w in run.workflows:
        w.update(kind="build", covers=[1, 2], covers_text=[ITEMS[0], ITEMS[1], OTHER_TEXT], version=3, dependencies=["W-9"], atoms=[
            {"id": f"{w['id']}.1", "goal": f"step of {w['id']}", "verification": [{"type": "file-exists", "target": "a.py"}]}],
            item_status={ITEMS[0]: {"status": "built", "reason": f"note of {w['id']}"}, ITEMS[1]: dict(BLOCKED), OTHER_TEXT: {"status": "built", "reason": ""}})
    run.step, run.turn, run.memory, run.realization = 2, "adaptation", False, False
    run.sent, run.replies = [], []
    monkeypatch.setattr(j2ft, "product_files_text", lambda d: FILES)
    monkeypatch.setattr(run, "_before_plan", lambda: True)
    monkeypatch.setattr(run, "_audit_tools", lambda: None)

    def ask(tag, system, user, mock, **kw):
        fn = tag["function"]
        today = f"STATE:\n{run.state(fn)}\n\nCHAT:\n{run.chat_view()}" + (FILES if fn in ("adaptation", "coordination") else "")
        run.sent.append((fn, user, today))
        if run.replies == []:
            raise Stop
        return json.dumps(run.replies.pop(0))
    monkeypatch.setattr(j2ft, "_ask", ask)
    return run


def calls(run, act, *replies):
    """The prompts `act` sends when the model answers with `replies`; the call after the last of them ends it."""
    at, run.replies = len(run.sent), list(replies)
    try:
        act()
    except Stop:
        pass
    assert all(fn == "adaptation" for fn, _, _ in run.sent[at:]) and len(run.sent) > at
    return run.sent[at:]


def fix_turn(run):
    return lambda: run._turn_adaptation({"kind": "propose", "why": "the audit failed"})


def side_job(run, monkeypatch, kind):
    """What starts one side job, through the engine's own function for it."""
    skill = {"name": "a-skill", "version": 1, "status": S.PROVISIONAL, "description": "d", "body": "b", "sha": "s"}
    monkeypatch.setattr(S, "save", lambda *a, **kw: {"ok": False, "faults": ["it is too long"]})
    monkeypatch.setattr(S, "index", lambda **kw: [])
    monkeypatch.setattr(S, "handout", lambda name: skill)
    monkeypatch.setattr(S, "read", lambda name: {})
    monkeypatch.setattr(S, "uses", lambda name: [{"version": 1, "notes": ["say how to log in"], "passed": True}])
    monkeypatch.setattr(S, "note_rewrite", lambda *a: None)
    monkeypatch.setattr(R, "eligible", lambda run, w: True)
    w, cfg = run.workflows[4], {**S.settings(), "rewrite_on_notes": True}
    return {"choose": lambda: R._assign(run, [w]), "write": lambda: R._draft(run, w, "how to log in", cfg, {}), "correct": lambda: R._fresh(run, w, "a-skill", cfg, {}),
            "lesson": lambda: run._learn(run.audits[-2], run.audits[-1]), "playbook": run._save_playbook}[kind]


def act_of(run, monkeypatch, kind):
    return fix_turn(run) if kind == "fix" else side_job(run, monkeypatch, kind)


def read(prompt):
    """(STATE, CHAT with the product files, the task) of a prompt."""
    body, task = prompt.split(FULL_TASK, 1)
    state, end = json.JSONDecoder().raw_decode(body, len("STATE:\n"))
    assert body[end:].startswith("\n\nCHAT:\n")
    return state, body[end + len("\n\nCHAT:\n"):], task


def one(run, act):
    """The first prompt `act` sends -> (the state sent, today's state, the chat sent, the task)."""
    _, prompt, today = calls(run, act)[0]
    assert not prompt.startswith(today + FULL_TASK)      # a short one
    state, chat, task = read(prompt)
    before, chat_before, _ = read(today + FULL_TASK)
    assert chat == chat_before      # the chat as today, with the product files after it, whatever the call
    return state, before, chat, task


def is_short(sent):
    return not sent[1].startswith(sent[2] + FULL_TASK)


def numbered(w):
    """A workflow with nothing lost: the number of an item where its text stood."""
    return {**w, "covers_text": [1, 2, OTHER_TEXT], "item_status": {"1": w["item_status"][ITEMS[0]], "2": BLOCKED, OTHER_TEXT: {"status": "built", "reason": ""}}}


# ---- what the short prompt holds: the chat, the product files ------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", ("fix", *SIDE))
@pytest.mark.parametrize("summarised", [False, True])
def test_the_chat_is_as_today_and_the_product_files_follow_it(run, j2ft, monkeypatch, request, kind, summarised):
    if summarised:
        request.getfixturevalue("summed")
    _, _, chat, _ = one(run, act_of(run, monkeypatch, kind))
    assert chat == run.chat_view() + FILES and "left out" not in chat and ("- the summary" in chat) is summarised and ("OLD PROPOSAL words" in chat) is not summarised


# ---- the workflows ---------------------------------------------------------------------------------------------------------------------------
def test_a_fix_is_planned_on_every_workflow_whole(run, monkeypatch):
    state, before, _, _ = one(run, fix_turn(run))
    assert [w["status"] for w in before["workflows"]] == list(STATUSES)
    assert state["workflows"] == [numbered(w) for w in before["workflows"]]


@pytest.mark.parametrize("kind", ("fix", *SIDE))
def test_with_a_summarised_chat_every_workflow_is_whole(run, summed, monkeypatch, kind):  # noqa: F811
    state, before, _, _ = one(run, act_of(run, monkeypatch, kind))
    assert state["workflows"] == [numbered(w) for w in before["workflows"]]


@pytest.mark.parametrize("kind", SIDE)
def test_a_side_job_reads_a_done_workflow_as_a_row_and_any_other_whole(run, monkeypatch, kind):
    state, before, _, _ = one(run, act_of(run, monkeypatch, kind))
    done, was = state["workflows"][0], before["workflows"][0]
    assert was["status"] == "done" and set(done) == IDENTITY_ROW | {"dependencies", "item_status", "covers_text"}
    assert done == {**{k: was[k] for k in IDENTITY_ROW}, "dependencies": ["W-9"], "item_status": {ITEMS[1]: BLOCKED}, "covers_text": was["covers_text"]}
    assert state["workflows"][1:] == before["workflows"][1:] and len(before["workflows"]) == len(STATUSES)


def test_a_done_row_without_dependencies_gets_none(run, monkeypatch):
    run.workflows[0]["dependencies"] = []
    assert "dependencies" not in one(run, act_of(run, monkeypatch, "choose"))[0]["workflows"][0]


@pytest.mark.parametrize("field", ["covers_text", "item_status"])
def test_a_workflow_without_the_field_is_sent_without_it(run, field):
    del run.workflows[0][field]
    run.workflows[1][field] = type(run.workflows[1][field])()
    state, before, _, _ = one(run, fix_turn(run))
    assert field not in state["workflows"][0] and state["workflows"][1][field] == before["workflows"][1][field]


def text_back(state, w):
    """A workflow of a short prompt read back through the charter sent with it."""
    text = {str(d["item"]): d["criterion"] for d in state["charter"]["done_when"]}
    return {**w, "covers_text": [text[str(t)] if isinstance(t, int) else t for t in w["covers_text"]], "item_status": {text.get(t, t): s for t, s in w["item_status"].items()}}


@pytest.mark.parametrize("twice", [False, True])
def test_fix_planning_loses_no_value_of_any_workflow(run, twice):
    """Also with two items of the same text: the charter sent holds the text of every number that stands for it."""
    if twice:
        run.goal["done_when"] = [ITEMS[0], ITEMS[1], ITEMS[0]]
    state, before, _, _ = one(run, fix_turn(run))
    assert state["charter"]["done_when"] == before["charter"]["done_when"] and len(before["charter"]["done_when"]) == 3
    assert [text_back(state, w) for w in state["workflows"]] == before["workflows"]


def test_an_item_text_the_charter_does_not_hold_stays_as_text(run):
    run.goal["done_when"] = ITEMS[1:]      # item 1 was dropped since: its text is nowhere else
    state, before, _, _ = one(run, fix_turn(run))
    w = state["workflows"][0]
    assert ITEMS[0] in w["covers_text"] and ITEMS[0] in w["item_status"] and text_back(state, w) == before["workflows"][0]


# ---- the audits ------------------------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", ("fix", *SIDE))
def test_older_audits(run, monkeypatch, kind):
    state, before, _, _ = one(run, act_of(run, monkeypatch, kind))
    old = before["audits"][:-1]
    assert len(old) == 2 and len(state["audits"]) == 3
    assert state["audits"][:-1] == (old if kind == "fix" else [{**a, "passed": 1, "results": a["results"][1:]} for a in old])


@pytest.mark.parametrize("kind", ("fix", *SIDE))
def test_older_audits_are_whole_with_a_summarised_chat(run, summed, monkeypatch, kind):  # noqa: F811
    state, before, _, _ = one(run, act_of(run, monkeypatch, kind))
    assert state["audits"][:-1] == before["audits"][:-1]


@pytest.mark.parametrize("summarised", [False, True])
def test_a_fix_reads_an_open_findings_text_once(run, request, summarised):
    if summarised:
        request.getfixturevalue("summed")
    state, before, _, task = one(run, fix_turn(run))
    assert before["audits"][-1]["results"][2]["note"] == "blocked in 3" and '"note": "blocked in 3"' in task and json.dumps(ITEMS[2]) in task
    got = state["audits"][-1]
    assert got["results"][:2] == before["audits"][-1]["results"][:2]      # they passed: the task does not name them
    assert got["results"][2] == {"id": "F-3", "verdict": "BLOCKED_BY_EVIDENCE", "severity": "major"}      # what the task does not say stays
    assert {k: v for k, v in got.items() if k != "results"} == {k: v for k, v in before["audits"][-1].items() if k != "results"}


def test_a_lesson_keeps_the_latest_note_when_the_task_has_another_one(run, monkeypatch):
    """The task has F-2 as the audit before wrote it: the same criterion, another note and verdict."""
    state, before, _, task = one(run, act_of(run, monkeypatch, "lesson"))
    assert '"note": "failed in 2"' in task and state["audits"][-1]["results"][1] == {k: v for k, v in before["audits"][-1]["results"][1].items() if k != "criterion"}
    assert state["audits"][-1]["results"][1]["note"] == "failed in 3"


@pytest.mark.parametrize("told, left", [
    ({"id": "F-2", "criterion": "c", "note": "n"}, {"id", "verdict", "severity"}),
    ({"id": "F-2", "criterion": "c", "note": "other"}, {"id", "verdict", "severity", "note"}),
    ({"id": "F-2", "criterion": "other", "note": "n"}, {"id", "verdict", "severity", "criterion"}),
    ({"id": "F-9", "criterion": "c", "note": "n"}, {"id", "verdict", "severity", "criterion", "note"}),
    ({"id": "F-2", "criterion": "c"}, {"id", "verdict", "severity", "criterion", "note"}),
    ({"id": "F-2", "criterion": "c", "note": "n", "verdict": "V", "severity": "S"}, None)])
@pytest.mark.parametrize("fix", [False, True])
def test_a_result_loses_only_what_the_task_has_under_its_own_id(j2ft, fix, told, left):  # noqa: F811
    result = {"id": "F-2", "criterion": "c", "verdict": "V", "severity": "S", "note": "n"}
    state = {"requester_brief": "", "charter": None, "workflows": [], "audits": [{"cycle": 1, "results": [result]}]}
    got = j2ft.adaptation_state(state, "", f"OPEN AUDIT FINDINGS: {json.dumps([told])}\nmore", True, fix)["audits"][-1]["results"]
    assert got == ([] if left is None else [{k: v for k, v in result.items() if k in left}])


# ---- the charter, the brief and the rest -----------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", ("fix", *SIDE))
@pytest.mark.parametrize("summarised", [False, True])
def test_the_charter_the_brief_and_everything_else(run, monkeypatch, request, kind, summarised):
    if summarised:
        request.getfixturevalue("summed")
    state, before, chat, _ = one(run, act_of(run, monkeypatch, kind))
    checks = before["charter"]["item_checks"]
    assert state["charter"] == {**before["charter"], "core_items": [1, 2], "item_kinds": {"1": "code"}, "item_checks": {
        **{str(n): checks[t] for n, t in enumerate(ITEMS, 1)}, "An item dropped since": {"type": "file-exists"}}}
    assert (BRIEF in chat) is ("requester_brief" not in state) is not summarised      # the summary does not hold the brief, so STATE does
    assert summarised is False or state["requester_brief"] == BRIEF
    rest = set(before) - {"requester_brief", "charter", "workflows", "audits"}
    assert {"budget", "conflicts", "requester_decisions", "site_sections", "negotiation"} <= rest
    assert {k: state[k] for k in rest} == {k: before[k] for k in rest} and set(state) <= set(before)


def test_a_brief_the_chat_does_not_hold_stays_in_state(run):
    run.request = BRIEF + " And one word more."
    assert one(run, fix_turn(run))[0]["requester_brief"] == run.request


@pytest.mark.parametrize("fix", [False, True])
@pytest.mark.parametrize("whole_chat", [False, True])
def test_the_runs_own_data_is_not_changed(run, j2ft, fix, whole_chat):  # noqa: F811
    state = json.loads(run.state("adaptation"))
    keep, same = copy.deepcopy((run.workflows, run.audits, run.conflicts, run.goal, run.request, run.chat)), copy.deepcopy(state)
    task = j2ft.FIX_TASK + json.dumps(state["audits"][-1]["results"])
    j2ft.adaptation_state(state, run.chat_view(), task, whole_chat, fix)
    assert state == same
    run.context("adaptation", run._short_turn("adaptation", task=task), task)
    assert (run.workflows, run.audits, run.conflicts, run.goal, run.request, run.chat) == keep


# ---- the retries -----------------------------------------------------------------------------------------------------------------------------
GOOD = {"say": "s", "act": "PROPOSE", "next": "Priority", "workflows": [{"name": "Fix it", "kind": "build", "goal_gap": "g", "covers": [3], "fixes": ["F-3"],
        "outputs": ["agent.py"], "estimated_resources": {"money": 5}, "completion_check": "c"}]}


def retried(run, act, words, *replies):
    first, again = calls(run, act, *replies)[:2]
    assert words in again[1] and words not in first[1]
    return first, again


@pytest.mark.parametrize("reply, words", [
    ({"say": "s", "act": "POLICY_QUESTION", "question": "q", "next": "Identity"}, "WAS A POLICY_QUESTION WITHOUT"),
    ({"say": "s", "act": "POLICY_QUESTION", "about": "budget", "question": "q", "next": "Identity"}, "WAS REJECTED: it asked about budget"),
    ({"say": "only words"}, "COULD NOT BE USED"),
    (GOOD, "THE VALIDATOR REJECTED")])      # its workflow has no work atoms
def test_every_retry_of_a_fix_plan_is_short(run, reply, words):
    first, again = retried(run, fix_turn(run), words, copy.deepcopy(reply))
    assert is_short(first) and is_short(again)
    state, before = read(again[1])[0], read(again[2] + FULL_TASK)[0]
    assert state["workflows"] == [numbered(w) for w in before["workflows"]] and state["audits"][:-1] == before["audits"][:-1]


def test_the_retry_of_a_plan_with_a_gap_is_short_and_so_is_the_atom_check_of_it(run, monkeypatch):
    monkeypatch.setattr(run, "_plan_gaps", lambda wfs: [{"id": "C1", "text": "a program"}])
    monkeypatch.setattr(run, "_doc_plan_gaps", lambda r: [])
    real, seen = run._atoms_checked, []
    monkeypatch.setattr(run, "_atoms_checked", lambda r, *a: seen.append(1) or (r if len(seen) == 1 else real(r, *a)))
    first, gap, atoms = calls(run, fix_turn(run), copy.deepcopy(GOOD), copy.deepcopy(GOOD))
    assert "THE VALIDATOR FLAGGED YOUR PLAN" in gap[1] and "THE VALIDATOR REJECTED" in atoms[1]
    assert is_short(first) and is_short(gap) and is_short(atoms)


@pytest.mark.parametrize("kind", ["write", "correct"])
def test_the_retry_of_a_skill_is_short(run, monkeypatch, kind):
    first, again = retried(run, act_of(run, monkeypatch, kind), "YOUR SKILL WAS REFUSED", {"name": "x", "description": "d", "body": "b"})
    assert is_short(first) and is_short(again) and "atoms" not in read(again[1])[0]["workflows"][0]


def responds(run):
    return lambda: run._adaptation_responds({"kind": "respond", "offer": copy.deepcopy(TABLE), "decision": "refuse"})


@pytest.fixture
def bargaining(run, monkeypatch):
    """Adaptation answers Priority with every conflict settled, so only the kind of call keeps its prompt whole."""
    monkeypatch.setattr(run, "_proposal_conflict", lambda: run.conflicts[0])
    return run


def test_the_atom_check_after_an_answer_to_priority_is_whole(bargaining):
    first, again = retried(bargaining, responds(bargaining), "THE VALIDATOR REJECTED", {**copy.deepcopy(GOOD), "act": "REVISE"})
    assert not is_short(first) and not is_short(again) and "PRIORITY'S DECISION" in again[1]


# ---- who keeps the whole prompt, character for character -------------------------------------------------------------------------------------
def all_whole(sent):
    assert sent and not any(is_short(x) for x in sent)
    return sent


@pytest.mark.parametrize("kind", ("fix", "choose", "write", "correct", "playbook"))      # a lesson compares two audits
def test_before_the_first_audit(run, monkeypatch, kind):
    act, run.audits = act_of(run, monkeypatch, kind), []
    all_whole(calls(run, act))


def test_the_first_plan(run):
    run.audits, run.workflows = [], []
    all_whole(calls(run, fix_turn(run), {"say": "only words"}))


@pytest.mark.parametrize("kind", ("fix", *SIDE))
@pytest.mark.parametrize("status", ["open", "escalated", "a status added later"])
def test_a_conflict_that_is_not_settled(run, monkeypatch, kind, status):
    run.conflicts.append({**run.conflicts[0], "id": "C-2", "status": status})
    all_whole(calls(run, act_of(run, monkeypatch, kind)))


@pytest.mark.parametrize("kind", ("fix", *SIDE))
@pytest.mark.parametrize("off", ["J2_SLIM=0", "mock"])
def test_shorter_prompts_off_and_a_mock_run(run, j2ft, monkeypatch, kind, off):  # noqa: F811
    act = act_of(run, monkeypatch, kind)
    monkeypatch.setenv("J2_SLIM", "0") if off == "J2_SLIM=0" else monkeypatch.setattr(j2ft.llm, "MOCK", True)
    all_whole(calls(run, act))


def test_the_output_type_and_its_retry(run):
    sent = all_whole(calls(run, run._type_choice, {"say": "s", "deliverables": []}))
    assert len(sent) == 2 and "YOUR CHOICE WAS REFUSED" in sent[1][1]


def test_the_item_checks_and_their_retry(run):
    run.goal["item_checks"] = {}
    sent = all_whole(calls(run, run._adaptation_checks, {"say": "s", "item_checks": []}))
    assert len(sent) == 2 and "YOUR CHECKS FOR THESE ITEMS WERE REFUSED" in sent[1][1]


def test_a_failed_work_atom(run):
    all_whole(calls(run, lambda: run._adaptation_atom_failed({"kind": "atom_failed", "wid": "W-5", "atoms": ["W-5.1"], "attempt": 3})))


@pytest.mark.parametrize("status", ["open", "settled"])
def test_a_dispute(run, status):
    run.conflicts.append({"id": "C-2", "cycle": 1, "topic": "finding", "between": ["adaptation", "audit"], "about": "F-2", "subject": "F-2", "status": status, "attempts": []})
    assert "DISAGREEMENT C-2" in all_whole(calls(run, lambda: run._turn_adaptation({"kind": "dispute", "conflict": "C-2"})))[0][1]


def test_a_skill_from_a_source(run, monkeypatch):
    monkeypatch.setattr(S, "candidates", lambda **kw: [{"source": "s", "name": "n", "description": "d"}])
    got = {"W-5": [{"need": "how to log in", "skill": None, "from": None}]}
    sent = all_whole(calls(run, lambda: R._from_sources(run, [run.workflows[4]], got, {**S.settings(), "sources": ["s"]})))
    assert "SKILLS FROM SOURCES" in sent[0][1]


def test_choosing_a_template(run, monkeypatch):
    monkeypatch.setattr(wf_template_lib, "index", lambda: [{"name": "t"}])
    all_whole(calls(run, lambda: wf_template_lib._offer(run)))
    all_whole(calls(run, lambda: run.call("adaptation", wf_templates.CHOOSE_FMT, wf_templates.choose_task([{"id": "W-1"}], {}), lambda: "{}")))


@pytest.mark.parametrize("words", ["Which file is it?", "WHY YOU ARE UP: is what I ask"])
def test_an_answer_to_another_agents_question(run, j2ft, words):  # noqa: F811
    all_whole(calls(run, lambda: run._board_answer({"id": "Q-1", "about": "the plan", "question": words}, "W-5 Builder", "function", "adaptation")))
    all_whole(calls(run, lambda: run.call("adaptation", '{"x": int}', j2ft.FIX_TASK + words, lambda: "{}", answer_only=True)))


@pytest.mark.parametrize("kind", ("fix", *SIDE))
def test_a_task_whose_first_words_are_changed(run, monkeypatch, kind):
    task = read(calls(run, act_of(run, monkeypatch, kind))[0][1])[2]
    call = lambda t: calls(run, lambda: run.call("adaptation", '{"x": int}', t, lambda: "{}"))      # noqa: E731
    assert is_short(call(task)[0])
    for other in ("NEW: " + task, " " + task, task[1:], task[:4].lower() + task[4:], task.replace(" ", "  ", 1), ""):
        all_whole(call(other))


@pytest.mark.parametrize("fn", ["priority", "identity", "coordination", "audit"])
def test_another_functions_call_with_the_same_first_words(run, j2ft, fn):  # noqa: F811
    run.replies = [{}]
    run.call(fn, '{"x": int}', j2ft.FIX_TASK + " x", lambda: "{}")
    assert run.sent[-1][0] == fn and not is_short(run.sent[-1])


def test_context_is_whole_unless_the_call_asks_for_the_short_one(run, j2ft):  # noqa: F811
    assert run._short_turn("adaptation", task=j2ft.FIX_TASK) is True and run._short_turn("adaptation") is False
    today = f"STATE:\n{run.state('adaptation')}\n\nCHAT:\n{run.chat_view()}{FILES}"
    assert run.context("adaptation") == run.context("adaptation", False, j2ft.FIX_TASK) == today


# ---- Priority keeps the whole prompt, and Identity the short one it had (its own file holds every rule of it) -------------------------------------
def test_priority_is_whole_and_identity_as_before(run, j2ft):  # noqa: F811
    run.step, run.handoff, run.replies = 3, {"kind": "proposal"}, [{}, {}]
    run.call("priority", '{"x": int}', "price", lambda: "{}")
    assert run.sent[-1][0] == "priority" and run.sent[-1][1].startswith(f"{run.sent[-1][2]}{FULL_TASK}price")
    run.step, run.handoff = 8, {"kind": "audit"}
    state, chat, task = json.loads(run.state("identity")), run.chat_view(), "decide " + json.dumps(run.audits[-1]["results"])
    run.call("identity", '{"x": int}', task, lambda: "{}")
    assert run.sent[-1][1].startswith(f"STATE:\n{json.dumps(j2ft.identity_state(state, chat, task, True), ensure_ascii=False)}\n\nCHAT:\n{chat}{FULL_TASK}{task}")


# ---- the side effects ------------------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", ("fix", *SIDE))
def test_audits_size_limit_counts_the_whole_prompt_after_a_short_call(run, monkeypatch, kind):
    """A run that goes on after a restart has no measure of Audit's own: the last call's is used, and Audit's prompt is never short."""
    act = act_of(run, monkeypatch, kind)
    calls(run, act)
    short = run.rest_chars["adaptation"]
    monkeypatch.setenv("J2_SLIM", "0")
    calls(run, act)
    assert is_short(run.sent[0]) and not is_short(run.sent[1]) and short == run.rest_chars["adaptation"] > len(run.sent[1][2])


def test_audits_own_last_measure_still_goes_first(run, monkeypatch):
    run.replies = [{}]
    run.call("audit", '{"x": int}', "audit", lambda: "{}")
    own, asked = run.rest_chars["audit"], []
    calls(run, fix_turn(run))
    monkeypatch.setattr(run, "_audit_text", lambda doc, crit, rest: asked.append(rest) or "text")
    monkeypatch.setattr(run, "_audit_shell", lambda: None)
    run.replies = [{}]
    run._audit_call("doc", [], '{"x": int}', "prefix", lambda: "{}")
    assert asked == [len("prefix") + own]


def said(run, act):
    calls(run, act, {"say": "s"})
    return dict(json.loads((Path(run.dir) / "calls.jsonl").read_text(encoding="utf-8").splitlines()[0])["inputs"])


@pytest.mark.parametrize("kind", ("fix", *SIDE))
def test_the_record_says_finished_work_was_shortened_only_when_it_was(run, monkeypatch, kind):
    got = said(run, act_of(run, monkeypatch, kind))
    assert got["workflows"].endswith(" (1 done, shortened to one row each)") is (kind != "fix") and got["chat"].endswith(" messages")
    assert kind != "fix" or "shortened" not in json.dumps(got)


@pytest.mark.parametrize("kind", SIDE)
def test_the_record_with_a_summarised_chat_says_nothing_was_shortened(run, summed, monkeypatch, kind):  # noqa: F811
    assert "shortened" not in said(run, act_of(run, monkeypatch, kind))["workflows"]


def test_a_turn_is_described_without_a_task(run, j2ft):  # noqa: F811
    for kind in ("propose", "respond", "atom_failed", "dispute"):
        run.handoff = {"kind": kind}
        got = dict(run._turn_info("adaptation", kind, j2ft.turn_step("adaptation", kind, run.step)).context)
        assert "shortened" not in got["workflows"] and "left out" not in got["chat"]


def test_every_start_code_looks_for_is_the_start_of_that_task(j2ft):  # noqa: F811
    cfg, w = S.settings(), {"id": "W-1"}
    skill = {"name": "n", "version": 1, "description": "d", "body": "b"}
    for start, task in zip(j2ft.SIDE_TASKS, (S.assign_task([w], [], [], cfg), S.draft_task("need", w, cfg), S.rewrite_task(skill, [], True, w))):
        assert task.startswith(start)
    assert not S.source_task([], [], cfg).startswith(j2ft.SIDE_TASKS)
