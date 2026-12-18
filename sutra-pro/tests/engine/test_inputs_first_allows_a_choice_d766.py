"""D766 / P258, found in the change run after pulse-slack-28 (j2-20261218-130541-60e3): the judge held a proposal back on its inputs
because it did not say whether item 7's due-date fallback stays. That is a choice, not a file, but the advice (P63) asked for a
workflow that makes a file, a key, a flag or a config entry, and code refused any return without a new dependency, even one the
judge passed. No model."""
import inspect

from test_engine_patches import FT, j2ft  # noqa: F401


def test_the_advice_names_an_assumption_or_a_question_for_a_choice(j2ft):
    adv = j2ft.J2Run.INPUTS_FIRST
    assert adv.startswith("; propose first a workflow that makes each input it lacks")
    assert "a fact or a choice that no workflow makes" in adv and "as an assumption, or ask Identity" in adv


def test_a_row_the_judge_now_passes_is_not_held_back_for_its_inputs(j2ft):
    src = inspect.getsource(j2ft.J2Run)
    assert 'if self._inputs_first(w) and not (w.get("judge") or {}).get("ready")' in src
