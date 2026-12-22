"""What the engine needs to plan a folder build without a web page's words (D591: the agent documents, agent_prd, agent_hld and
agent_lld, and the chain that handed their numbered items on were deleted with the document chain).

4. A folder build's plan format asks for files, with the folder form's check types: no section id, class name, selector or
   date control. It is the one base: the plan before a deliverable is declared gets it, and the host document only adds "sections".
5. A folder builder's state has no page sections and no style guide.
"""
import itertools
import json
from pathlib import Path

import pytest

from test_engine_patches import fresh_j2

ENGINE_DIR = Path(__file__).resolve().parents[2] / "sutra_app" / "engine"
FT = "inbox_agent"

@pytest.fixture(scope="module")
def j2(tmp_path_factory):
    with fresh_j2(tmp_path_factory.mktemp("j2-agent-docs")) as mod:
        yield mod


@pytest.fixture(scope="module")
def j2ft(tmp_path_factory):
    """J2 with a folder type made in its own type store, as Adaptation makes one for an agent."""
    base = tmp_path_factory.mktemp("j2-agent-ft")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod:
        mod.j2_types.create(FT, "Inbox agent", None, form="agent")
        mod._data_type.cache_clear()
        yield mod


# ---- 4. a folder build's plan format
PAGE_WORDS = ("section id", "class name", "site section", "selector", "date_control", "a new section", "element-count",
              "grep-count", "section/element")


@pytest.fixture
def run_of(tmp_path):
    counter = itertools.count(1)

    def make(mod, output):
        run = mod.J2Run(run_dir=tmp_path / "runs" / f"j2-20261126-1900{next(counter):02d}-a9e1")
        run._apply_output(output)
        return run
    return make


# D795: test_the_page_format_still_holds_the_words_the_folder_format_replaces retired: the folder format is the one base, no page format
# is left to replace words in


def test_the_plan_before_a_deliverable_is_declared_gets_the_one_paths_format_and_rules(j2ft, run_of):
    """D795: the class's format and atom rules are the folder's, so the first plan and every later one get the same rulebook."""
    run = run_of(j2ft, FT)
    assert j2ft.J2Run.WF_FMT == run.WF_FMT and j2ft.J2Run.GRANT_FMT == run.GRANT_FMT
    base = j2ft.j2_types.generic_text("atom_rules")
    assert base in j2ft.J2Run.ATOM_RULES and run.ATOM_RULES.startswith(base)
    for text in (j2ft.J2Run.WF_FMT, j2ft.J2Run.ATOM_RULES):
        assert not [w for w in ("site section", "section id and class name", "index.html", "#contact", "built site") if w in text]
    assert not hasattr(j2ft, "EXAMPLE_WORKFLOW") and not hasattr(j2ft, "WF_TYPES")


def test_the_project_format_is_the_one_base_with_its_sections_field_and_its_own_rules(tmp_path):
    """D795: the format a project run sends is the folder's, plus "sections" after outputs; its check types, finding ids and atom
    rules are the capability's own."""
    from sutra_app.engine.capabilities import register
    from sutra_app.engine.capabilities import project as project_module
    with fresh_j2(tmp_path / "j2-project") as mod:
        register(mod)
        run = mod.J2Run(run_dir=tmp_path / "runs" / "j2-20261126-190001-a9e1")
        run._apply_output("project")
        assert run.doc and not run.folder
        out = mod.output_def("project")
        assert run.WF_FMT == mod.wf_fmt(out["check_types"], out["rubric"][0][0], sections=True)
        assert run.GRANT_FMT == mod.grant_fmt(run.WF_FMT) and run.GRANT_FMT.endswith('"stop_loss": str}}]')
        assert run.WF_FMT.replace(mod.SECTIONS_FIELD, "") == mod.wf_fmt(out["check_types"], out["rubric"][0][0])
        assert '"outputs": [str], "sections": [str] (the section(s) of the document it writes, named exactly as in the section list' in run.WF_FMT
        assert '"type": "facts-present"|"heading-present"|"section-not-empty"|"ids-unique"' in run.WF_FMT
        assert '"F-3", "PJ-1"' in run.WF_FMT and "site section" not in run.WF_FMT
        assert run.ATOM_RULES.startswith(project_module._data("project.atom_rules.md").rstrip("\n"))
        assert "PATHS:" not in run.ATOM_RULES


def test_a_folder_builds_plan_format_asks_for_files_and_nothing_of_a_page(j2ft, run_of):
    run = run_of(j2ft, FT)
    assert run.folder and not run.doc
    for fmt in (run.WF_FMT, run.GRANT_FMT):
        browser = ("element-count", "behavior-steps", "tap-targets", "grep-count")      # P193 (D677): code's browser checks, on an HTML file in the folder; D794: and a grep-count of one file
        assert not [w for w in PAGE_WORDS if w in fmt and w not in browser], fmt
        assert all(f'"{t}"' in fmt for t in browser)
        assert "naming every file it writes, each a path inside the folder" in fmt
        assert "whose files this one rewrites; null adds new files" in fmt
        assert '"date_case": str|null (when it covers a done-when item whose rule depends on a date: the test case' in fmt
        assert all(f'"{t}"' in fmt for t in ("file-exists", "test-passed", "inside-folder", "facts-present"))
        assert '"A-1"' in fmt and '"R-6"' not in fmt


# D794: test_a_pages_format_is_what_it_was retired: no run builds a page form; every run gets the folder's format


# ---- 5. a folder builder's state
def test_a_folder_builders_state_has_no_page_sections_and_no_style_guide(j2ft, j2, run_of):      # D627: no builder state has a style guide
    state = json.loads(run_of(j2ft, FT).builder_state("W-1 Builder"))
    assert "site_sections" not in state and "style_guide" not in state and "charter" in state and "requester_brief" in state
    # D794: every run is a folder run now, so no builder state has page sections


def test_a_folders_plan_rules_say_how_a_path_is_written(j2ft, j2, run_of):
    rules = run_of(j2ft, FT).ATOM_RULES
    assert f'never "{FT}/run.py"' in rules and "PATHS:" in rules
    assert "PATHS:" in run_of(j2, "website").ATOM_RULES      # D794: a run named website builds a folder too


# mutation: add TEMPLATE_ROW_RULE whatever the switch says -> red
@pytest.mark.parametrize("switch", ["1", "0"])
def test_adaptation_is_told_how_a_row_corrects_its_template_only_while_templates_are_on(j2ft, run_of, monkeypatch, switch):
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", switch)
    assert (j2ft.TEMPLATE_ROW_RULE in run_of(j2ft, FT).ATOM_RULES) is (switch == "1")      # D770
