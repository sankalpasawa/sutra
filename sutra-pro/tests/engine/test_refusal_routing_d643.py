"""D643 (P164): when the validator registers some workflows and refuses others, the refusal goes to Adaptation, which can fix and
propose it again, even when the refused workflow's items are covered by another one. Run j2-20261214-061735-8948 at 12:59:57:
build_runner was refused ("real_run folder ... is not an existing folder") and the message went to @Coordination, which cannot
change a proposal; nothing fixed it for 15 minutes, and the runner, the review view, the schedule and HANDOFF.md waited a cycle.
Made-up rows and a scripted judge; no network, no model."""
from test_engine_patches import Agents, digest_row, inbox_run, j2ft, mock_mode  # noqa: F401
from test_judge_gaps_inputs import PRODUCER, scripted_judge


def test_p164_a_refused_workflow_whose_items_are_covered_goes_back_to_adaptation(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    scripted_judge(j2ft, monkeypatch, lambda plan: False)      # make_config passes; digest_send_record is refused
    Agents(run, monkeypatch, identity=lambda fmt, task: {"edits": [], "why": "", "plain": ""})
    run._agree([{**PRODUCER, "covers": [1]}, digest_row()])      # both cover item 1, so no item is left uncovered
    assert [w["name"] for w in run.workflows if w.get("status") == "registered"] == ["make_config"]
    assert run.turn == "adaptation" and run.handoff.get("kind") == "propose", (run.turn, run.handoff)
    assert "digest_send_record" in run.handoff["why"] and "again" in run.handoff["why"]


def test_p164_a_workflow_priority_left_out_is_not_sent_back(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    scripted_judge(j2ft, monkeypatch, lambda plan: True)
    Agents(run, monkeypatch, identity=lambda fmt, task: {"edits": [], "why": "", "plain": ""})
    run.p_refused = {"digest_send_record": "left out of the COUNTER"}      # a scope decision, not a fault in the row
    run._agree([{**PRODUCER, "covers": [1]}, digest_row()])
    assert run.turn == "coordination" and run.handoff.get("kind") == "schedule", (run.turn, run.handoff)


def test_p164_with_nothing_refused_coordination_schedules_as_before(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    scripted_judge(j2ft, monkeypatch, lambda plan: True)
    Agents(run, monkeypatch, identity=lambda fmt, task: {"edits": [], "why": "", "plain": ""})
    run._agree([{**PRODUCER, "covers": [1]}, digest_row()])
    assert run.turn == "coordination" and run.handoff.get("kind") == "schedule", (run.turn, run.handoff)
