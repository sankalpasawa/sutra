"""D766 / P258, found in the change run after pulse-slack-28 (j2-20261218-130541-60e3): the judge held a proposal back on its inputs
because it did not say whether item 7's due-date fallback stays. That is a choice, not a file, but the advice (P63) asked for a
workflow that makes a file, a key, a flag or a config entry, and code refused any return without a new dependency, even one the
judge passed. No model."""
import inspect

import json

from test_engine_patches import FT, digest_row, inbox_run, j2ft  # noqa: F401
from test_judge_gaps_inputs import scripted_judge


def test_a_resend_that_states_the_choice_is_judged_again_and_registered(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    judged, _ = scripted_judge(j2ft, monkeypatch, lambda plan: "Assumption: the fallback stays" in json.dumps(plan))
    run._agree([digest_row()])
    assert run.rejections[-1]["key"] == ["judge", "inputs", "digest_send_record"]
    run._agree([digest_row(goal_gap="Assumption: the fallback stays. " + digest_row()["goal_gap"])])      # no new dependency
    assert judged == ["digest_send_record", "digest_send_record"], "judged again"
    assert [w["name"] for w in run.workflows] == ["digest_send_record"], run.rejections[-1:]


def test_the_advice_names_an_assumption_or_a_question_for_a_choice(j2ft):
    adv = j2ft.J2Run.INPUTS_FIRST
    assert adv.startswith("; propose first a workflow that makes each input it lacks")
    assert "a fact or a choice that no workflow makes" in adv and "as an assumption, or ask Identity" in adv


def test_a_row_the_judge_now_passes_is_not_held_back_for_its_inputs(j2ft):
    src = inspect.getsource(j2ft.J2Run)
    assert 'if self._inputs_first(w) and not (w.get("judge") or {}).get("ready")' in src
    assert '(("inputs_first",), self._inputs_first(w) and not (w.get("judge") or {}).get("ready"))' in src, "key_rules follows the chain"
    assert "the validator refuses it unjudged" not in src, "a row held back for its inputs is judged again"
