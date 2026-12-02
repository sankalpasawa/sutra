"""The engine chooses the output itself (work package WP4, engine design 2.4, D129): a pure rule table in `capabilities/select.py`, decided
once by the host before J2 starts. No model call, so the table is tested as a table of briefs."""
import pytest

from sutra_app.engine import capabilities
from sutra_app.engine.capabilities.base import Selection
from sutra_app.engine.capabilities.select import RULES, chat_line, choose_output

# (brief, a working folder is set, the output of the run this continues, the owner's choice) -> (output, rule)
# D473: no rule reads the brief. Only the owner's own choice or a follow-up's earlier output is kept; every other brief goes to J2's
# planner (`None`, rule `planner`), whatever words it holds.
TABLE = [
    ("check the details of the app and update the J2 prototype in the repo", True, None, "auto", None, "planner"),
    ("update the PRD in the repo", False, None, "auto", None, "planner"),
    ("build a florist site", True, None, "auto", None, "planner"),
    ("Write a PRD for QuickQueue, a mobile app for clinics", False, None, "auto", None, "planner"),
    ("fix the bug in checkout", False, None, "auto", None, "planner"),
    ("refactor the login module", False, None, "auto", None, "planner"),
    ("what changed in the last commit?", False, None, "auto", None, "planner"),
    ("read CLAUDE.md and follow it", False, None, "auto", None, "planner"),
    ("list the files in the folder", False, None, "auto", None, "planner"),
    ("The review view can filter by source, tag and priority stage.", True, None, "auto", None, "planner"),
    ("", False, None, "auto", None, "planner"),
    # a follow-up keeps its output, whatever its words
    ("make the header blue", False, "website", "auto", "website", "followup"),
    ("update the J2 prototype in the repo", True, "website", "auto", "website", "followup"),
    ("also check the tests", True, "project", "auto", "project", "followup"),
    # the owner's choice beats everything
    ("update the PRD in the repo", True, None, "website", "website", "owner"),
    ("build a florist site", True, None, "project", "project", "owner"),
    ("hello", False, "website", "prd", "prd", "owner"),
]


@pytest.mark.parametrize("brief,folder,seed,choice,output,rule", TABLE, ids=[f"{i}:{r[0][:34]}" for i, r in enumerate(TABLE)])
def test_the_table(brief, folder, seed, choice, output, rule):
    got = choose_output(brief, folder, seed, choice)
    assert (got.output, got.rule) == (output, rule), got
    assert got.rule in RULES and got.reason.strip()


def test_no_rule_reads_the_brief():
    """D473: the rules are the owner's choice, a follow-up and the planner; no word list exists any more."""
    from sutra_app.engine.capabilities import select
    from sutra_app.engine.capabilities.project import DATA
    assert RULES == ("owner", "followup", "planner")
    assert not any(hasattr(select, n) for n in ("load_words", "STRONG_PROJECT_WORDS", "WEAK_REASONS", "WORDS_FILE", "RULE_PROJECT"))
    assert not (DATA / "project.words.json").exists()
    for brief in ("repo git bug source refactor the folder CLAUDE.md", "a website for my cafe"):
        assert choose_output(brief, True) == choose_output("", True) == Selection(None, "planner", "the team's planner chooses")


def test_a_missing_brief_and_missing_seed_are_not_errors():
    assert choose_output(None, False).output is None          # type: ignore[arg-type]
    assert choose_output("x", False, "").rule == "planner"


# ---- the chat line: only for project work ------------------------------------------------------------------------------
def test_a_selection_that_is_not_project_work_posts_nothing_so_existing_runs_keep_their_events():
    for brief in ("build a florist site", "update the repo", "fix the bug"):
        assert chat_line(choose_output(brief, False), False) is None


def test_an_explicit_choice_of_project_is_acknowledged_without_a_guess():
    assert chat_line(choose_output("anything", True, None, "project"), True) == (
        "Working on this as project work (you chose it in the start page or the settings).")


def test_a_project_follow_up_says_so_in_one_line():
    line = chat_line(choose_output("also check the tests", True, "project"), True)
    assert line.startswith("Working on this as project work in your folder (this continues an earlier project run")
    assert "no working folder is set" in chat_line(choose_output("also check the tests", False, "project"), False)


# ---- the registry's vote ---------------------------------------------------------------------------------------------------
def ctx(output="auto", has_folder=False, seed=None):
    from types import SimpleNamespace

    from sutra_app.engine.spec import EngineSettings
    return capabilities.EngineContext(task=SimpleNamespace(), settings=EngineSettings(output=output), paths=SimpleNamespace(),
                                      data_dir=None, has_folder=has_folder, seed_output=seed)


def test_the_registry_asks_the_capabilities_and_the_project_capability_votes():
    got = capabilities.select_output("update the PRD in the repo", ctx(has_folder=True))
    assert (got.output, got.rule) == (None, "planner")      # D473: no words choose project work
    assert capabilities.select_output("x", ctx(output="project")).output == "project"
    assert capabilities.select_output("x", ctx(seed="project")).output == "project"


def test_the_registry_reads_the_owners_choice_from_the_settings_it_is_given():
    assert capabilities.select_output("update the PRD in the repo", ctx(output="prd")).output == "prd"


def test_with_no_capability_voting_the_teams_planner_chooses():
    got = capabilities.select_output("x", ctx(), capabilities=[])
    assert (got.output, got.rule, got.reason) == (None, "planner", "the team's planner chooses")


def test_output_names_are_checked_by_shape_in_the_settings_and_the_tasks_and_there_is_no_closed_list():
    from sutra_app.engine import spec
    from sutra_app.engine.spec import EngineSettings
    from sutra_app.orchestrator.models import TaskSettings
    assert not hasattr(spec, "OUTPUT_NAMES") and not hasattr(capabilities, "OUTPUT_NAMES")
    for name in ("auto", "project", "business_report", "ab"):
        assert EngineSettings(output=name).output == name and TaskSettings(J2_OUTPUT=name).J2_OUTPUT == name
    for bad in ("Website", "", "a", "1abc", "has space", "x" * 42, "../etc"):
        with pytest.raises(ValueError):
            EngineSettings(output=bad)
        with pytest.raises(ValueError):
            TaskSettings(J2_OUTPUT=bad)
