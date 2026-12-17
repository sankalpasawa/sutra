"""D719 (P218), from Lantern Drift run j2-20261216-113924-b3dd.

R-71: the Requester answered a fact question with "we can stop here". Identity's reply said decision "ship", but code read a decision only
after the budget question, so Audit ran a closing audit ($1.59) and Identity asked again. An answer to any question may now finish the run.
R-74: Identity asked Audit's missing facts in its own words and code added its own question for each of the same facts, so every one came twice."""
import inspect

import pytest
from test_engine_patches import MORNING, j2, make_run  # noqa: F401

from sutra_app.engine import j2 as engine


@pytest.fixture
def asked_run(make_run):
    run = make_run()
    run.post("user", "A one-page website that lists new files every morning")
    run.request = "A one-page website that lists new files every morning"
    run._apply_output("website")
    run.goal = {"statement": "x", "done_when": list(MORNING), "charter_items": list(MORNING), "to_be_confirmed": []}
    run.sites = ["<html></html>"]
    return run


def hear(run, answer, decision):
    run.call = lambda fn, fmt, task, mock, *a, **k: {"decision": decision, "to_requester": "Understood, we're stopping here.",
                                                     "to_agents": "ok", "confirmed": [], "still_to_be_confirmed": [], "next": "Audit"}
    run.post("user", answer)
    run.paused = None
    run._identity_hears_requester({"kind": "requester_answered", "answer": answer,
                                   "asked": [{"question": "Which browser did you use?", "options": []}]})


@pytest.mark.parametrize("decision", ["ship", "stop"])
def test_an_answer_that_says_finish_ends_the_run(asked_run, decision):
    hear(asked_run, "we can stop here", decision)
    assert asked_run.turn is None and asked_run.outcome
    last = [m for m in asked_run.chat if m["who"] == "identity"][-1]
    assert "Understood, we're stopping here." in last["text"]


def test_an_answer_without_a_decision_goes_on(asked_run):
    hear(asked_run, "Chrome", None)
    assert asked_run.turn is not None


def test_a_fact_identity_asked_is_not_asked_again_by_code():
    src = inspect.getsource(engine.J2Run._identity_audit)
    assert "if self._no_at(x.get(\"item\")) not in asked]" in src
