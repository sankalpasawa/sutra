"""D795 (S4b.5): the charter names what is delivered in one neutral key, "title", read everywhere through j2_types.title_of; a charter
written before (site_name for a website, product_name for a document or project) still reads the same. The charter Identity is asked
for has no business_type or visitor_needs."""
import pytest

from sutra_app.engine import j2_types, runlist

from test_engine_patches import fresh_j2


@pytest.mark.parametrize("goal, title", [
    ({"title": "Photo renamer", "site_name": "old", "statement": "s."}, "Photo renamer"),
    ({"site_name": "Brew Lab", "statement": "A site."}, "Brew Lab"),
    ({"product_name": "QuickQueue", "site_name": "QuickQueue"}, "QuickQueue"),
    ({"title": "  ", "statement": "Rename photos by date. Then test it."}, "Rename photos by date."),
    ({}, "fallback"), (None, "fallback"),
])
def test_one_reader_gives_the_title_of_any_charter(goal, title):
    assert j2_types.title_of(goal, "fallback") == title


def test_identity_is_asked_for_a_title_and_no_business_fields(tmp_path):
    with fresh_j2(tmp_path / "j2") as j2:
        for fmt in (j2.J2Run.OPEN_CHARTER_FMT, j2_types.generic_text("charter_format")):
            assert '"title": str' in fmt
            assert not [k for k in ("site_name", "product_name", "business_type", "visitor_needs") if k in fmt], fmt


def test_the_run_list_titles_a_new_charter_and_an_old_one(tmp_path):
    import json
    for name, goal in (("j2-20261222-100001", {"title": "Photo renamer"}), ("j2-20261222-100002", {"site_name": "Brew Lab"})):
        d = tmp_path / name
        d.mkdir()
        (d / "chat.jsonl").write_text(json.dumps({"who": "user", "text": "x"}) + "\n", encoding="utf-8")
        (d / "goal.json").write_text(json.dumps(goal), encoding="utf-8")
    assert runlist.run_row("j2-20261222-100001", str(tmp_path))["title"] == "Photo renamer"
    assert runlist.run_row("j2-20261222-100002", str(tmp_path))["title"] == "Brew Lab"
