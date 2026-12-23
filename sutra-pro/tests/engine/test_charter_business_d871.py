"""P312 (D871): the charter names who the work is for (`business`), and the template library keys on it, never on the title.

Found in the Beta (two runs of one made-up cafe on main after D841): the library's business was the charter's title, worded anew
each run ("... one-page site", "... (Pune) one-page website"), so the second run was offered none of the first run's templates and
made a second one. Every business, title and fact below is made up for the test.
"""
import json
from types import SimpleNamespace

import pytest

from sutra_app.engine import j2_template_lib as L
from sutra_app.engine import j2_types, wf_templates
from sutra_app.engine.j2 import J2Run

from test_template_choice_d819 import MENU, _made

BAKERY = "Test Leaf Bakery"
TITLE_1 = "Test Leaf Bakery one-page site"
TITLE_2 = "Test Leaf Bakery (Kothrud) one-page website"


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))


def _goal(title, business=None):
    g = {"title": title, "business_type": "bakery", "done_when": MENU, "facts": ["Test Rye ₹90", "Test Bun ₹40"]}
    if business is not None:
        g["business"] = business
    return g


def _site(goal):
    """The business a run's workflow asks the library for: what _template_need puts in the need."""
    run = SimpleNamespace(doc=False, goal=goal)
    w = {"id": "W-1", "name": "Build the menu", "purpose": "the menu", "covers": [1, 2, 3], "atoms": [{"id": "W-1.a1"}]}
    return J2Run._template_need(run, w, "website", "Section")["site"]


def _recorded(tmp_path, goal, rid="j2-20261223-090000-aaaa"):
    """The business a run records for the templates it makes (run_facts, read when the run is collected)."""
    d = tmp_path / "runs" / rid
    d.mkdir(parents=True)
    (d / "goal.json").write_text(json.dumps(goal), encoding="utf-8")
    return L.run_facts(str(d))["business"]


def _cards(site):
    return [c["template"] for c in wf_templates.cards("website", "Section", site)]


def test_the_charter_format_asks_identity_for_the_business_apart_from_the_title():
    fmt = J2Run.OPEN_CHARTER_FMT
    assert '"business": str (who the work is for: the business, person or organisation, as the brief names it, ' \
           'without what is delivered; "" when the brief names none)' in fmt
    assert fmt.index('"title": str') < fmt.index('"business": str') < fmt.index('"audience": str')


@pytest.mark.parametrize("goal, want", [
    ({"title": TITLE_1, "business": BAKERY}, BAKERY),
    ({"title": TITLE_1, "business": "  Test Leaf Bakery  "}, BAKERY),
    ({"title": TITLE_1, "business": ""}, TITLE_1),      # none named: the title, as before
    ({"title": TITLE_1}, TITLE_1),                       # an older charter
    ({"site_name": "Test Leaf Bakery"}, BAKERY),         # an older charter still: title_of's own fallbacks
    ({"title": TITLE_1, "business": 7}, TITLE_1),
    ({}, ""),
])
def test_business_of_is_the_charters_business_else_its_title(goal, want):
    assert j2_types.business_of(goal) == want


def test_the_title_is_left_for_display():
    assert j2_types.title_of(_goal(TITLE_1, BAKERY)) == TITLE_1


def test_a_workflows_need_and_the_runs_record_name_the_business_not_the_title(tmp_path):
    assert _site(_goal(TITLE_1, BAKERY)) == BAKERY
    assert _recorded(tmp_path, _goal(TITLE_2, BAKERY)) == BAKERY
    assert _site(_goal(TITLE_1)) == TITLE_1, "a charter without a business keeps the title match it had"


def test_why_the_titles_alone_fail():
    """The Beta's two titles are not one business by the library's own rule: every word of the shorter in the longer."""
    assert not L.same_site(TITLE_1, TITLE_2)


def test_two_runs_of_the_same_business_with_differently_worded_titles_see_each_others_templates(tmp_path):
    first = _recorded(tmp_path, _goal(TITLE_1, BAKERY), "j2-20261223-090000-aaaa")
    _made("Test Leaf menu", ["items"], site=first)
    assert _cards(_site(_goal(TITLE_2, BAKERY))) == ["Test Leaf menu@1"]


def test_a_different_business_never_sees_them(tmp_path):
    first = _recorded(tmp_path, _goal(TITLE_1, BAKERY), "j2-20261223-090000-aaaa")
    _made("Test Leaf menu", ["items"], site=first)
    assert _cards(_site(_goal("Test Thread Store one-page site", "Test Thread Store"))) == []
    assert _cards(_site(_goal("Test Leaf Bakery one-page site", "Test Thread Store"))) == [], "the business decides, not the title"


def test_an_old_template_recorded_under_a_title_is_still_found_by_the_business_and_not_by_another(tmp_path):
    """Before P312 a row's business was the run's title. The business is all words of that title, so the old row still matches."""
    _made("Test Leaf old menu", ["items"], site=TITLE_1)
    assert _cards(_site(_goal(TITLE_2, BAKERY))) == ["Test Leaf old menu@1"]
    assert _cards(_site(_goal("Test Thread Store one-page site", "Test Thread Store"))) == []
