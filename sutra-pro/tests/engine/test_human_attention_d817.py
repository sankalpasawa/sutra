"""D817 (P296): the owner's principle (Sankalp, 23 Dec): optimize for human understanding; the person has limited time, energy and
attention. The planner of every form and every builder are told so. No model (mock mode)."""
import inspect

from test_engine_patches import j2ft  # noqa: F401  (fixture used by name)


def test_the_rule_says_the_principle(j2ft):
    rule = j2ft.HUMAN_ATTENTION_RULE
    assert "what the Requester asks for comes first" in rule and "is theirs to choose" in rule, "a modern or playful look asked for stays"
    assert "optimize for the understanding of the people it is for" in rule and "judge who they are" in rule      # any audience, not one taste
    assert "limited time, energy and attention" in rule


def test_the_planner_of_every_form_and_every_builder_get_it(j2ft):
    src = inspect.getsource(j2ft.J2Run)
    assert "self.ATOM_RULES += HUMAN_ATTENTION_RULE" in src
    assert '+ HUMAN_ATTENTION_RULE.lstrip("\\n").join("  ")' in src
