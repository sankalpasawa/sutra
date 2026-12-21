"""P273 (D784): a goal template is built from the goal itself, for any goal; nested lists can be described; the generic stays the
last fallback. With P270 (D781) an output type without a template of its own takes the goal generic on the tools path.

Three made-up goals, as the owner asked: a bakery website, a PRD for a mobile app, a Python script that writes a CSV report. Every
business, fact and output below is made up for the test.
"""
import json

import pytest

from sutra_app.engine import j2_template_lib as L
from sutra_app.engine import j2_types


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))


GOALS = {
    "bakery_site": {"label": "Menu and order page", "btype": "test bakery", "site": "Test Bakes",
                    "facts": ["The menu lists breads and cakes with prices", "Orders are taken by phone", "The shop opens 8 to 6"],
                    "expected": ["Menu of categories, each with its products and prices", "Order by phone button", "Opening hours"]},
    "mobile_prd": {"label": "PRD for the test habit app", "btype": "test app studio", "site": "Test Habits",
                   "facts": ["The app tracks one habit a day", "Users get a reminder at a time they pick", "The app works offline"],
                   "expected": ["Problem statement", "User stories with acceptance criteria", "Non-functional requirements"]},
    "csv_script": {"label": "Weekly sales CSV report script", "btype": "test shop", "site": "Test Shop",
                   "facts": ["The report covers the last 7 days", "Each row is one order with date, item and amount",
                             "The file is written to reports/weekly.csv"],
                   "expected": ["Command line usage", "CSV columns date, item and amount", "A test that runs the script on sample orders"]},
}


def _need(key, artifact="goal", section="Work"):
    g = GOALS[key]
    need = L.make_need(artifact, section, g["btype"], g["facts"], g["site"], [], workflow="W-1", atom="W-1.a1")
    need["label"] = g["label"]
    need["asks"] = {"goal": g["label"], "expected_output": list(g["expected"]), "context": None, "constraints": None}
    return need


CTX = {"run": "test-run", "workflow": "W-1", "atom": "W-1.a1", "agent": "template generator (test)"}


@pytest.mark.parametrize("key", list(GOALS))
def test_the_mock_builds_a_goal_template_from_the_goal(key):
    """Offline (no ask): the goal template holds one required field per output the goal asks for, the generic's own fields, the
    goal's facts, and nothing of a page."""
    t, rec = L.route(_need(key), CTX)
    assert rec["action"] == "created" and rec["artifact"] == j2_types.GOAL, rec["reason"]
    names = [f.name for f in t.fields]
    assert names[:3] == ["purpose", "facts_used", "assumptions"]       # the generic's, kept
    asked = [f for f in t.fields if f.name not in ("purpose", "facts_used", "assumptions")]
    assert [f.description for f in asked] == GOALS[key]["expected"] and all(f.required for f in asked)
    assert set(next(f for f in t.fields if f.name == "facts_used").enum) == set(GOALS[key]["facts"])
    assert not any("html" in f.name or "anchor" in f.name for f in t.fields)
    assert not any(r["rule"] in L.settings()["generic_only_rules"] for r in t.rules)


@pytest.mark.parametrize("key", list(GOALS))
def test_the_generator_is_told_to_build_from_the_goal_not_a_page(key):
    seen = []

    def ask(system, user, mock, schema):
        seen.append(user)
        return mock()
    L.route(_need(key), CTX, ask=ask)
    user = seen[0]
    assert L.settings()["goal"]["generator"] in user
    assert all(x in user for x in GOALS[key]["expected"])       # the goal's asks are in THE NEED
    generic = user.split("THE GENERIC TEMPLATE", 1)[1].split("\nTOP CANDIDATES", 1)[0]
    assert '"html"' not in generic and '"anchor"' not in generic
    assert "a list inside a list" in user


def test_a_website_generator_prompt_has_no_goal_sentence():
    seen = []

    def ask(system, user, mock, schema):
        seen.append(user)
        return mock()
    L.route(_need("bakery_site", "website", "Section"), CTX, ask=ask)
    assert L.settings()["goal"]["generator"] not in seen[0] and "a list inside a list" in seen[0]


def _nested_reply(gen, name, extra_rules=()):
    """A live-shaped reply for the bakery: categories that each hold products (a list inside a list)."""
    fields = [f.model_dump() for f in gen.fields] + [
        {"name": "categories", "type": "list[Category]", "required": True, "description": "the menu's categories", "enum": None, "nullable": False}]
    objects = [{"name": "Category", "fields": [
                   {"name": "title", "type": "string", "required": True, "description": "the category", "enum": None, "nullable": False},
                   {"name": "products", "type": "list[Product]", "required": True, "description": "its products", "enum": None, "nullable": False}]},
               {"name": "Product", "fields": [
                   {"name": "name", "type": "string", "required": True, "description": "the product", "enum": None, "nullable": False},
                   {"name": "price", "type": "string", "required": True, "description": "its price", "enum": None, "nullable": False}]}]
    rules = [{"rule": "not_empty", "name": "every category has a title", "from": "goal", "path": ["categories[].title"],
              "prefix": None, "target": None, "values": None, "anchor_path": None, "html_path": None}, *extra_rules]
    return {"reason": "test", "action": "create", "template": None,
            "spec": {"name": name, "description": "made up", "fields": fields, "objects": objects, "rules": rules}}


@pytest.mark.parametrize("artifact,section", [("goal", "Work"), ("website", "Section")])
def test_a_nested_list_is_accepted_and_shown_to_the_builder(artifact, section):
    gen = L.generic(artifact, section)
    reply = _nested_reply(gen, f"Test Bakes menu ({artifact})")
    t, rec = L.route(_need("bakery_site", artifact, section), CTX, ask=lambda *a: json.dumps(reply))
    assert rec["action"] == "created", rec["reason"]
    cat = next(o for o in t.objects if o.name == "Category")
    assert next(f.type for f in cat.fields if f.name == "products") == "list[Product]"
    model = L.build_model(t)
    data = {f.name: ("x" if f.type == "string" else []) for f in gen.fields if f.required}
    data["categories"] = [{"title": "Breads", "products": [{"name": "Test loaf", "price": "1"}]}]
    assert model.model_validate(data).categories[0].products[0].name == "Test loaf"


def test_the_goal_generic_is_the_last_fallback():
    """Two replies the checks refuse: the builder fills the goal generic, as for any artifact."""
    bad = {"reason": "test", "action": "create", "template": None, "spec": {"name": "Broken", "description": "",
           "fields": [{"name": "1bad", "type": "string", "required": True, "description": "", "enum": None, "nullable": False}],
           "objects": [], "rules": []}}
    t, rec = L.route(_need("csv_script"), CTX, ask=lambda *a: json.dumps(bad))
    assert t is None and rec["action"] == "generic" and rec["rule"] == "e"
    assert rec["template"] == L.generic(j2_types.GOAL, "Work").name == "Goal/1 · Work"


def test_a_goal_need_with_nothing_to_specialise_keeps_the_goal_generic():
    need = L.make_need("goal", "Work", "test", [], "Test Co", [], workflow="W-1", atom="W-1.a1")
    t, rec = L.route(need, CTX)
    assert t is None and rec["action"] == "generic" and rec["rule"] == "0" and rec["template"] == "Goal/1 · Work"


def test_a_second_run_of_the_same_goal_reuses_its_template():
    t1, r1 = L.route(_need("mobile_prd"), CTX)
    t2, r2 = L.route(_need("mobile_prd"), CTX)
    assert r1["action"] == "created" and r2["action"] == "reused" and t2.name == t1.name


def test_one_fact_patterns_make_one_level_only_the_known_limit():
    """D784 known limit: the settings file's fact shapes (fact_fields) derive one level of objects from a fact; a nested list comes
    from the generator, not from them."""
    got = L.fact_fields(["categories, each with title and products"])
    assert len(got) == 1
    field, objs = got[0]
    assert field.type == "list[CategoriesItem]" and [f.type for f in objs[0].fields] == ["string", "string"]
