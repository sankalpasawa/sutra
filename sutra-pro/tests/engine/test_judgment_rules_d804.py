"""D804 (P287, R-140): a program's plan and builder keep meaning for the model and mechanics for code. No network, no model."""
import pytest

from test_engine_patches import j2ft, sort_proposals, sort_run  # noqa: F401  (fixtures)
from test_engine_host import j2  # noqa: F401
from test_real_data_not_build import agent_run, plain_run  # noqa: F401


def test_a_programs_plan_is_told_to_give_meaning_to_a_model_call(agent_run, j2ft):
    assert agent_run.out.get("test_runner") and j2ft.JUDGMENT_PLAN_RULE in agent_run.ATOM_RULES


@pytest.mark.parametrize("output", ["website", "documents"])
def test_a_form_without_a_program_is_not(j2, tmp_path, output):
    assert j2.JUDGMENT_PLAN_RULE not in plain_run(j2, tmp_path, output).ATOM_RULES

# the builder's rule: test_real_data_not_build.py::test_a_runnable_forms_builder_is_told_to_test_on_made_up_input_it_writes
