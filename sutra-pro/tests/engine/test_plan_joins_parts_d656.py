"""D656 (P176, R-29): the planner's rules ask for a workflow that joins a program built in parts (run e754: 21 parts passed their own
tests, and run_pulse.py never called them)."""
from sutra_app.engine import j2_realization


def test_the_planning_rules_ask_for_a_joining_workflow():
    text = j2_realization.planner_system()
    assert "R7 joined" in text and "runs the whole program from its entry point" in text
