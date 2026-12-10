"""The host and the output type after J2 sync 5 (D165, D166; D591): a pinned type the engine's registry does not have is dropped (the planner chooses, and
the run's chat says so), a run with no type leaves `J2_OUTPUT` unset, and a follow-up whose earlier type is gone is left to the planner."""
import json
import os

from test_engine_host import BREW_LAB, QUIET, Running, chat, events, j2, trace   # noqa: F401  (fixtures and helpers)


def test_an_unknown_pinned_type_is_dropped_with_a_line_that_says_so_and_the_planner_chooses(j2, make_run_dir):
    """D591 (amends D166): the registry decides, not a list of names. A pin the engine does not have (a mistyped one, a type a version ago had)
    is dropped with a trace line and one line of the run's chat that names it; the run goes on and the planner chooses."""
    run_dir = make_run_dir(user_text=BREW_LAB, settings={**QUIET, "J2_OUTPUT": "no_such_type"})
    assert Running(run_dir, "--mock").wait(60) == 0
    assert events(run_dir)[-1]["status"] in ("done", "done_with_open_items")
    record = json.loads((run_dir / "output.json").read_text())
    assert (record["output"], record["rule"], record["choice"]) == (None, "planner", "auto")
    assert record["reason"] == "no_such_type is not a type this version has: the team's planner chooses"
    assert json.loads((run_dir / "settings.json").read_text())["output"] == "auto"
    seen = trace(run_dir, "output.unknown")[0]["data"]
    assert seen["output"] == "no_such_type" and "project" in seen["known"] and "website" in seen["known"], "the registry's names, a registered type included"
    said = [m["text"] for m in chat(run_dir) if m["who"] == "system"]
    assert any("no_such_type" in t and "not one this version has" in t for t in said)


def test_with_no_type_chosen_the_host_leaves_j2_output_unset_and_says_so_in_the_records(j2, make_run_dir):
    run_dir = make_run_dir(user_text="a website for my cafe", settings=QUIET)
    running = Running(run_dir, "--mock")
    from test_engine_host import Answerer, VAGUE
    answerer = Answerer(run_dir, VAGUE[1:])
    assert running.wait(60) == 0
    answerer.stop()
    record = json.loads((run_dir / "output.json").read_text())
    assert (record["output"], record["rule"], record["choice"]) == (None, "planner", "auto")
    assert json.loads((run_dir / "settings.json").read_text())["output"] == "auto"
    assert os.environ.get("J2_OUTPUT") != "auto", "never the word auto: J2 reads the variable as a type name"
    assert trace(run_dir, "output.selected")[0]["data"]["output"] is None


# ---- D591: a type of the old chain is a name the registry no longer has, and is dropped like any other ------------------------------------------
import pytest      # noqa: E402


@pytest.mark.parametrize("name", ["prd", "hld", "lld", "business_report", "agent_prd", "agent_hld", "agent_lld", "prd2"])
def test_a_pinned_name_the_registry_does_not_have_is_dropped_whatever_it_is_called(j2, make_run_dir, name):
    """A team's settings may still pin a type the start page offered until D472. The host holds no list of those names: `j2_types.names()` does not have
    them, so the pin is dropped and the planner chooses; a name that never existed is treated the same way."""
    run_dir = make_run_dir(user_text=BREW_LAB, settings={**QUIET, "J2_OUTPUT": name})
    assert Running(run_dir, "--mock").wait(60) == 0
    assert events(run_dir)[-1]["status"] in ("done", "done_with_open_items")
    record = json.loads((run_dir / "output.json").read_text())
    assert (record["output"], record["rule"], record["choice"]) == (None, "planner", "auto")
    assert record["reason"] == f"{name} is not a type this version has: the team's planner chooses"
    assert json.loads((run_dir / "settings.json").read_text())["output"] == "auto"
    assert trace(run_dir, "output.unknown")[0]["data"]["output"] == name


def test_the_host_keeps_no_list_of_retired_type_names():
    """The rule above is the registry's: no tuple of old names stays in the host (the old `RETIRED_TYPES`)."""
    from sutra_app.engine.host import loop
    assert not [n for n in dir(loop) if "RETIRED" in n.upper()]
