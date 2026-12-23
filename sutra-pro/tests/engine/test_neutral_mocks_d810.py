"""D810 (S4b.7): the offline team assumes no website, cafe, shop or visitor. Its charter is read from the brief's own words, its
questions for a vague brief are neutral, and its forced audit note names no page. (The tests and goldens still use the Brew Lab brief
as their input; what the brief itself says is kept.)"""
import re

import pytest

from test_engine_patches import fresh_j2

SITE_WORDS = re.compile(r"\b(?:website|web site|site|page|visitors?|cafe|coffee|boutique|florist|business|customers?|HTML)\b", re.I)


@pytest.fixture(scope="module")
def j2m(tmp_path_factory):
    with fresh_j2(tmp_path_factory.mktemp("j2-mocks")) as mod:
        yield mod


def test_the_mock_charter_of_a_brief_that_is_no_site_says_nothing_of_one(j2m):
    g = j2m.mock_charter("Build a Python script that renames the photos in a folder by the date each was taken, with a test.")
    text = " ".join([g["statement"], g["title"], g["audience"], *g["standards"], *g["rules"], *g["done_when"]])
    assert not SITE_WORDS.search(text), text
    assert len(g["done_when"]) >= j2m.OPEN_MIN and "business_type" not in g and "visitor_needs" not in g and "site_name" not in g
    assert g["statement"].startswith("Build a Python script")


def test_the_mock_charter_keeps_what_the_brief_itself_names(j2m):
    brief = ("A one-page website for Brew Lab, a small specialty coffee shop. Visitors should see the menu with prices and the "
             "opening hours. It should work well on a phone.")
    g = j2m.mock_charter(brief)
    assert g["title"] == "Brew Lab" and g["statement"].startswith("A one-page website for Brew Lab")
    assert g["done_when"][:2] == ["The menu with prices is shown", "Opening hours are listed"]
    assert "Layout works on a phone" in g["done_when"], "only because the brief names a phone"
    assert "Layout works on a phone" not in j2m.mock_charter("Write an onboarding plan for Acme Support. It covers week one.")["done_when"]


def test_the_vague_brief_questions_and_the_forced_note_assume_no_site(j2m, tmp_path):
    for name in ("guess_type", "NEEDS", "BUSINESS_TYPES", "BOUTIQUE_PRODUCTS", "FORCED_NOTES"):
        assert not hasattr(j2m, name), name
    note = j2m.forced_note("The menu with prices is shown")
    assert not SITE_WORDS.search(note.replace("The menu with prices is shown", "")), note
    run = j2m.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-110000-0001")
    run.post("user", "a tool for my team")
    run._run()
    said = "\n".join(str(m.get("text") or "") for m in run.chat if m.get("who") == "identity")
    assert all(q in said for q in ("Who is it for?", "What must it do or contain?", "Any rules, limits or must-not-dos?")), said
    assert not SITE_WORDS.search(said), said
