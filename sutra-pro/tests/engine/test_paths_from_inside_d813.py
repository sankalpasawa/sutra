"""D813: the realization plan names every file from inside the output folder, whatever the planner wrote in front. Offline only."""
import json

import pytest

from sutra_app.engine import j2_realization as R


@pytest.mark.parametrize("text,want", [
    ("pulse_app/docs/safety.md", "docs/safety.md"), ("./pulse_app/run.py", "run.py"), ("pulse_app\\config\\a.toml", "config\\a.toml"),
    ("pulse_app/pulse/a.py defines b, and pulse_app/tests/t.py passes", "pulse/a.py defines b, and tests/t.py passes"),
    ("docs/pulse_app/x.md", "docs/pulse_app/x.md"), ("my_pulse_app/x.md", "my_pulse_app/x.md"),
    ("the folder pulse_app/ holds it", "the folder pulse_app/ holds it"), ("python -m pulse_app.run", "python -m pulse_app.run")])
def test_the_folders_name_is_taken_off_a_path(text, want):
    plan = {"workflows": [{"writes": [text], "template": {"files": [{"path": text, "rules": []}]}, "n": 3, "x": None}]}
    got = R.from_inside(plan, "pulse_app")
    assert got == {"workflows": [{"writes": [want], "template": {"files": [{"path": want, "rules": []}]}, "n": 3, "x": None}]}
    assert R.from_inside(plan, None) is plan


def test_a_planned_file_is_named_from_inside(clean_env, llm_reset):
    llm_reset.configure(mock=True)
    goal = {"statement": "A digest", "done_when": ["The digest lists every thread"]}
    mocks = R.default_mocks(goal)

    def plan(rnd):
        p = json.loads(mocks["plan"](rnd))
        for w in p["workflows"]:
            w["done_test"] = "digest_app/digest.md lists every thread"
        return json.dumps(p)
    r = R.plan_goal(goal, log=lambda m: None, mocks={**mocks, "plan": plan}, folder="digest_app")
    assert {w["done_test"] for w in r["rounds"][0]["plan"]["workflows"]} == {"digest.md lists every thread"}
