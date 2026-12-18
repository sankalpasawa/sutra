"""D763 / P256: the plan judge can pass a workflow and still name what it lacks (P62: a warning, and Audit reads it), but its builder never
saw it. In pulse-slack-28 the judge said the planned tags were status tags where the brief asks for a topic tag, and the build went ahead.
The builder's brief now carries plan_gaps_to_close. No model."""
import inspect

from test_engine_patches import FT, j2ft  # noqa: F401


def test_the_builder_brief_carries_the_gaps_the_judge_named(j2ft):
    src = inspect.getsource(j2ft.J2Run)
    i = src.index('"covers", "fixes")}')
    assert 'if w.get("known_gaps"):' in src[i:i + 400] and 'brief["plan_gaps_to_close"] = w["known_gaps"]' in src[i:i + 400]
    assert 'wf["known_gaps"] = gaps' in src, "registration still stores them on the workflow"
