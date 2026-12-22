"""The library's Certainty rule and shared helpers against the engine's vendored copies (library design 14, decision D46; work
package L8). The engine keeps its lax J2 code as the runtime copy; this file is the permanent drift test that binds the two.
The section-model parts are gone with the models (D171); the rule layer went with the template library (D785, F1).

It is skipped when `sutra_app.engine` cannot be imported."""
import itertools

import pytest

pytest.importorskip("sutra_app.engine")

from sutra_app.connectors import jsonio  # noqa: E402
from sutra_app.engine import j2_realization, j2_types, llm  # noqa: E402
from sutra_app.engine.capabilities import project as project_checks  # noqa: E402
from sutra_app.library import replies  # noqa: E402
from sutra_app.library.atom import J2_CHECKS, PLUGIN_CHECKS  # noqa: E402
from sutra_app.library.functions import SIGNALS, certainty_zone  # noqa: E402


# ============================================ rules =========================================================================
# D785: test_every_rule_of_the_engines_data_is_a_rule_spec_that_writes_back_as_the_same_dict retired: the template library's rules (j2_rules, library/rules.py) went (F1)

# D785: test_run_specs_gives_the_engines_answer_on_every_case_and_every_section_is_covered retired: the template library's rules (j2_rules, library/rules.py) went (F1)

# D785: test_the_rule_types_are_the_engines retired: the template library's rules (j2_rules, library/rules.py) went (F1)

# ============================================ Certainty =====================================================================
def test_certainty_zone_agrees_on_all_243_answer_combinations():
    combos = list(itertools.product(("yes", "no", "unknown"), repeat=len(SIGNALS)))
    assert len(combos) == 243
    for combo in combos:
        signals = {k: {"answer": a, "evidence": "e"} for k, a in zip(SIGNALS, combo)}
        assert certainty_zone(signals) == j2_realization.certainty_zone(signals), combo
        bare = dict(zip(SIGNALS, combo))
        assert certainty_zone(bare) == j2_realization.certainty_zone(bare), combo


@pytest.mark.parametrize("signals", [{}, None, {"broken": None}, {"broken": {"answer": "YES "}}, {"reaction": {"answer": "maybe"}},
                                     {"broken": {"evidence": "x"}}, {"facts_given": "yes", "known_pattern": "yes", "open_choices": "no"}])
def test_certainty_zone_agrees_on_odd_signals(signals):
    assert certainty_zone(signals) == j2_realization.certainty_zone(signals)


def test_the_zone_names_and_signal_names_are_the_engines():
    from sutra_app.library.functions import ZONES
    assert (ZONES, SIGNALS) == (j2_realization.ZONES, j2_realization.SIGNALS)


# ============================================ the one copy of the JSON helpers ==============================================
def test_extract_json_and_close_json_are_one_object_in_the_engine_the_connectors_and_the_library():
    assert llm.extract_json is jsonio.extract_json is replies.extract_json
    assert llm.close_json is jsonio.close_json is replies.close_json


# ============================================ check names ===================================================================
CODE_WRITTEN_CHECKS = ("lld-slice", "deed-send", "file-shape")      # code writes these at registration; j2.py names them only in its branches (lld-slice: D591, only a run made before D472 holds one; file-shape: D628, a workflow template's rules)


def test_the_librarys_check_names_are_the_ones_the_engines_forms_run():
    """D430: a form's check types (artifacts/types.json) are the one definition in the engine; the library keeps its own list
    (it imports nothing from the engine) and this test fails when the two drift."""
    engine = set(j2_types.form_check_types())      # D780: the one path's check types, every one code has a runner for
    engine |= set(project_checks.CHECK_TYPES)      # D591: ids-unique is offered by project work (a host type), no form of types.json
    assert set(PLUGIN_CHECKS) | set(J2_CHECKS) == engine | set(CODE_WRITTEN_CHECKS)
