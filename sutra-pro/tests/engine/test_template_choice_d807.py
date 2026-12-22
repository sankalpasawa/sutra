"""P290 (D807): Adaptation chooses each workflow's template; code only guards. Step 1: what code still decides on its own.

Every business, fact and field below is made up for the test.
"""
import json

import pytest

from sutra_app.engine import j2_template_lib as L

from test_template_versions_d805 import NAME, FACTS, _ask, _ctx, _need, _versions


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))


def _fields(v):
    return {f.name for f in L.get(f"{NAME}@{v}", "goal", "Work").fields}


def test_another_workflow_of_the_same_run_never_changes_the_version_the_first_one_made():
    """Rule g used to update this run's own version for any workflow of the run: three sections of one page folded into the first
    template made (the scaffold took the menu and the contact fields). Only the workflow that made it may update it now."""
    L.route(_need(wid="W-6"), _ctx(wid="W-6"), ask=_ask())
    _, d = L.route(_need(FACTS[:2] + ["The digest is sent at 0900 to the test owner"], wid="W-7"), _ctx(wid="W-7"),
                   ask=_ask(add=["thread_count"]))
    assert (d["action"], d["rule"], d["version"]) == ("reused", "g", 1)
    assert "v1 is not changed: it was made for W-6, not W-7" in d["reason"]
    assert d["not_updated"] == {"why": "v1 is not changed: it was made for W-6, not W-7", "runs": []}
    assert _versions() == [1] and "thread_count" not in _fields(1)


def test_the_workflow_that_made_it_still_updates_its_own_version():
    L.route(_need(wid="W-6"), _ctx(wid="W-6"), ask=_ask())
    _, d = L.route(_need(FACTS[:2] + ["The digest is sent at 0900 to the test owner"], wid="W-6"), _ctx(wid="W-6"),
                   ask=_ask(add=["thread_count"]))
    assert (d["action"], d["rule"]) == ("extended", "g") and d["updated_version"]["fields"] == ["thread_count"]
    assert _versions() == [1] and "thread_count" in _fields(1)


def test_a_part_another_workflow_replaced_is_not_counted_and_never_shows_as_not_made():
    """Run 2 of the cafe test planned W-5 to W-11, then Adaptation replaced them with W-12 and W-13: the page said "4 of 11 parts
    built" and "Not made in this run" for work that was done. The replaced workflows are no part now (made-up workflows)."""
    from sutra_app.engine import j2_studio as S
    wf = lambda i, st, **k: {"id": i, "section": i, "status": st, "name": f"Build item {i}", "covers": [], **k}      # noqa: E731
    snap = {"workflows": [wf("W-4", "done"), wf("W-5", "superseded", replaced_by="W-12"), wf("W-6", "superseded", replaced_by="W-12"),
                          wf("W-12", "done", covers=[2, 3]), wf("W-13", "registered")]}
    got = S.build(snap)
    assert [(p["sec"], p["st"]) for p in got["parts"]] == [("W-4", "done"), ("W-12", "done"), ("W-13", "next")]
    assert (got["done"], got["total"]) == (2, 3)


def test_a_short_charter_fact_is_kept_for_the_section_that_names_it():
    """'Tea' has no word of four letters, so the charter filter never kept it: the menu section's need lost one of its categories
    (made-up cafe)."""
    from types import SimpleNamespace
    from sutra_app.engine.j2 import J2Run
    run = SimpleNamespace(doc=False, goal={"business_type": "cafe", "site_name": "Test Leaf Cafe",
                                           "done_when": ["The menu has a Tea category listing 3 items, each with a price",
                                                         "The page shows the opening hours"],
                                           "facts": ["Test Leaf Cafe", "Tea", "Coffee", "Pune"]})
    menu = {"id": "W-2", "name": "Menu", "purpose": "the drinks", "covers": [1], "atoms": [{"id": "W-2.a1"}]}
    hours = {"id": "W-3", "name": "Hours", "purpose": "when it is open", "covers": [2], "atoms": [{"id": "W-3.a1"}]}
    assert "Tea" in J2Run._template_need(run, menu, "website", "Section")["facts"]
    assert "Tea" not in J2Run._template_need(run, hours, "website", "Section")["facts"]
    assert "Coffee" not in J2Run._template_need(run, menu, "website", "Section")["facts"], "a longer fact is compared as before"
