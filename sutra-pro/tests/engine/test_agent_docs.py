"""What the engine needs to plan a folder build without a web page's words (D591: the agent documents, agent_prd, agent_hld and
agent_lld, and the chain that handed their numbered items on were deleted with the document chain).

4. A folder build's plan format asks for files, with the folder form's check types: no section id, class name, selector or
   date control. A page's format is what it was.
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


def test_the_page_format_still_holds_the_words_the_folder_format_replaces(j2):
    """The folder format is the page format with these exact words replaced: if J2 rewords one, this fails first."""
    for words in ("whose site section this one rewrites; null adds a new section)", "naming every section id and class name it creates)",
                  '"date_control": str|null (when it covers a done-when item whose rule depends on a date and its output is a page',
                  ' (section/element only, default 1)', ', "steps": [str] (behavior only)', '"R-6"'):
        assert words in j2.J2Run.WF_FMT, words


def test_a_folder_builds_plan_format_asks_for_files_and_nothing_of_a_page(j2ft, run_of):
    run = run_of(j2ft, FT)
    assert run.folder and not run.doc
    for fmt in (run.WF_FMT, run.GRANT_FMT):
        browser = ("element-count", "behavior-steps", "tap-targets")      # P193 (D677): code's browser checks, on an HTML file in the folder
        assert not [w for w in PAGE_WORDS if w in fmt and w not in browser], fmt
        assert all(f'"{t}"' in fmt for t in browser)
        assert "naming every file it writes, each a path inside the folder" in fmt
        assert "whose files this one rewrites; null adds new files" in fmt
        assert '"date_case": str|null (when it covers a done-when item whose rule depends on a date: the test case' in fmt
        assert all(f'"{t}"' in fmt for t in ("file-exists", "test-passed", "inside-folder", "facts-present"))
        assert '"A-1"' in fmt and '"R-6"' not in fmt


def test_a_pages_format_is_what_it_was(j2, run_of):
    page = run_of(j2, "website")
    assert page.WF_FMT == j2.J2Run.WF_FMT and page.GRANT_FMT == j2.J2Run.GRANT_FMT


# ---- 5. a folder builder's state
def test_a_folder_builders_state_has_no_page_sections_and_no_style_guide(j2ft, j2, run_of):      # D627: no builder state has a style guide
    state = json.loads(run_of(j2ft, FT).builder_state("W-1 Builder"))
    assert "site_sections" not in state and "style_guide" not in state and "charter" in state and "requester_brief" in state
    page = json.loads(run_of(j2, "website").builder_state("W-1 Builder"))
    assert "site_sections" in page and "style_guide" not in page and "charter" in page


def test_a_folders_plan_rules_say_how_a_path_is_written(j2ft, j2, run_of):
    rules = run_of(j2ft, FT).ATOM_RULES
    assert f'never "{FT}/run.py"' in rules and "PATHS:" in rules
    assert "PATHS:" not in run_of(j2, "website").ATOM_RULES


# mutation: add TEMPLATE_ROW_RULE whatever the switch says -> red
@pytest.mark.parametrize("switch", ["1", "0"])
def test_adaptation_is_told_how_a_row_corrects_its_template_only_while_templates_are_on(j2ft, run_of, monkeypatch, switch):
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", switch)
    assert (j2ft.TEMPLATE_ROW_RULE in run_of(j2ft, FT).ATOM_RULES) is (switch == "1")      # D770
