"""P298 (D819): Adaptation chooses each workflow's template; code only guards. Step 1: what code still decides on its own.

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


# ---------------------------------------------------------------- P298 step 2: Adaptation chooses, code guards (website sections)
MENU = ["The menu lists a Test Coffee category with 3 items, each with a price",
        "The menu lists a Test Bakes category with 3 items, each with a price",
        "Each menu item shows its name and its price in rupees"]
MENU_REWORDED = ["Show 3 Test Coffee items with prices in a Coffee group on the menu",
                 "Show 3 Test Bakes items with prices in a Bakes group on the menu",
                 "Every menu entry has a name and a rupee price"]


def _sec_need(facts=MENU, site="Test Leaf Cafe", wid="W-12"):
    return L.make_need("website", "Section", "cafe", facts, site, [], workflow=wid, atom=f"{wid}.a1")


def _sec_ctx(run="test-run-2", wid="W-12", **k):
    return {"run": run, "workflow": wid, "atom": f"{wid}.a1", "agent": "template generator (test)", **k}


def _field(name, required=True):
    return {"name": name, "type": "string", "required": required, "description": f"the {name.replace('_', ' ')}",
            "enum": None, "nullable": False}


def _maker(name, extra, use_when="a cafe menu section"):
    """The generator: creates `name` with the generic Section fields plus `extra` (required), whatever it is asked."""
    def ask(system, user, mock, schema):
        gen = [f.model_dump() for f in L.generic("website", "Section").fields]
        return json.dumps({"reason": "test", "action": "create", "template": None, "use_when": use_when,
                           "spec": {"name": name, "description": f"{name} (test)", "fields": gen + [_field(f) for f in extra],
                                    "objects": [], "rules": []}})
    return ask


def _extender(add=()):
    """The generator, asked to extend: the picked template's spec plus `add` (required fields)."""
    def ask(system, user, mock, schema):
        reply = json.loads(mock())
        if reply.get("action") == "extend":
            reply["spec"]["fields"] = list(reply["spec"]["fields"]) + [_field(f) for f in add]
        reply["use_when"] = "a cafe menu section"
        return json.dumps(reply)
    return ask


def _made(name, extra, site="Test Leaf Cafe", run="test-run-1", wid="W-2", facts=MENU):
    t, _ = L.route(_sec_need(facts, site, wid), _sec_ctx(run, wid), ask=_maker(name, extra))
    idx = L.index()
    for e in idx["templates"]:
        if e["name"] == name:
            for v in e["versions"]:
                v["business"] = {"name": site, "type": "cafe"}      # what collecting the run writes (made-up business)
    L._save_index(idx)
    return t


def test_the_reworded_menu_reuses_the_menu_template_adaptation_chose_though_no_sentence_matches():
    _made("Test Leaf menu", ["items"])
    t, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=_maker("never", []),
                     choice={"action": "reuse", "template": "Test Leaf menu@1", "reason": "the same four-group cafe menu"})
    assert (rec["action"], rec["rule"], t.name, t.version) == ("reused", "p", "Test Leaf menu", 1)
    assert rec["chosen_by"] == "adaptation" and rec["pick"]["reason"] == "the same four-group cafe menu"
    assert "pick_rejected" not in rec
    use = L.load("website", "section", L.slug("Test Leaf menu"), 1)[1]["used_by"][-1]
    assert use == {"run": "test-run-2", "workflow": "W-12", "atom": "W-12.a1", "action": "reused",
                   "reason": "Adaptation chose Test Leaf menu@1: the same four-group cafe menu"}


def test_an_extend_pick_extends_only_that_template_and_the_new_version_says_when_to_use_it():
    _made("Test Leaf menu", ["items"])
    t, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=_extender(add=["dessert_items"]),
                     choice={"action": "extend", "template": "Test Leaf menu@1", "add": "a desserts group",
                             "reason": "the menu template, plus desserts"})
    assert (rec["action"], rec["rule"], t.name, t.version) == ("extended", "p", "Test Leaf menu", 2), rec["reason"]
    assert rec["reason"].startswith("Adaptation chose to extend Test Leaf menu@1: the menu template, plus desserts; ")
    meta = L.load("website", "section", L.slug("Test Leaf menu"), 2)[1]
    assert meta["use_when"] == "a cafe menu section"


def test_a_whole_page_template_is_refused_for_one_section_and_the_section_gets_its_own():
    _made("Test Leaf one-page site", ["cafe_name", "items", "opening_hours", "contact_details", "city"])
    t, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=_maker("Test Leaf menu section", ["items"]),
                     choice={"action": "reuse", "template": "Test Leaf one-page site@1", "reason": "it has the menu"})
    assert rec["action"] == "created" and t.name == "Test Leaf menu section"
    assert rec["pick_rejected"] == [{"action": "reuse", "template": "Test Leaf one-page site@1",
                                     "why": "Test Leaf one-page site@1 requires cafe_name, city, contact_details and opening_hours, "
                                            "which this section does not hold"}]


def test_a_template_of_another_business_is_never_reused():
    _made("Test Thread menu", ["items"], site="Test Thread Store")
    _, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=_maker("Test Leaf menu", ["items"]),
                     choice={"action": "reuse", "template": "Test Thread menu@1", "reason": "a menu"})
    assert rec["action"] == "created"
    assert rec["pick_rejected"][0]["why"] == "Test Thread menu@1 was made for Test Thread Store, not Test Leaf Cafe"


def test_the_same_business_with_a_longer_name_is_the_same_business():
    _made("Test Leaf menu", ["items"], site="Test Leaf")
    _, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=_maker("never", []),
                     choice={"action": "reuse", "template": "Test Leaf menu@1", "reason": "the same menu"})
    assert rec["action"] == "reused" and "pick_rejected" not in rec


@pytest.mark.parametrize("choice, why", [
    ({"action": "reuse", "template": "Test Leaf menu@1", "reason": "  "}, "the pick gives no reason"),
    ({"action": "borrow", "template": "Test Leaf menu@1", "reason": "x"}, "the action borrow is not reuse, extend or create"),
    ({"action": "reuse", "template": "Test Leaf menu@9", "reason": "x"},
     "Test Leaf menu@9 is not a website Section template in the library"),
])
def test_a_pick_with_no_reason_a_wrong_action_or_an_unknown_version_falls_back_to_create_and_is_recorded(choice, why):
    _made("Test Leaf menu", ["items"])
    _, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=_maker("Test Leaf drinks", ["drink_items"]), choice=choice)
    assert rec["action"] == "created" and rec["pick_rejected"][0]["why"] == why


def test_the_same_need_is_reused_without_asking_adaptation_or_the_generator():
    _made("Test Leaf menu", ["items"])
    def never(*a):
        raise AssertionError("the generator is not asked for the same need")
    _, rec = L.route(_sec_need(), _sec_ctx(), ask=never, choice={"action": "create", "template": None, "reason": "new"})
    assert (rec["action"], rec["rule"]) == ("reused", "a")


def test_a_created_template_with_most_of_an_existing_ones_fields_is_its_next_version_not_a_second_template():
    _made("Test Leaf menu", ["items", "category_names", "price_labels"])
    t, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), choice={"action": "create", "template": None, "reason": "nothing fits"},
                     ask=_maker("Test Leaf drinks and bakes", ["items", "category_names", "price_labels", "dessert_items"]))
    assert (rec["action"], rec["rule"], t.name, t.version) == ("extended", "o", "Test Leaf menu", 2), rec["reason"]
    assert rec["same_template"] == {"template": "Test Leaf menu@1", "match": 0.75}
    assert [e["name"] for e in L.index()["templates"]] == ["Test Leaf menu"]


def test_a_created_template_that_is_the_same_and_adds_nothing_reuses_the_latest_version():
    _made("Test Leaf menu", ["items", "category_names"])
    t, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), choice={"action": "create", "template": None, "reason": "nothing fits"},
                     ask=_maker("Test Leaf menu again", ["items", "category_names"]))
    assert (rec["action"], t.name, t.version) == ("reused", "Test Leaf menu", 1), rec["reason"]
    assert len(L.index()["templates"]) == 1


def test_a_different_section_of_the_same_business_stays_its_own_template():
    _made("Test Leaf menu", ["items", "category_names"])
    t, rec = L.route(_sec_need(["The visit section shows the opening hours 0800 to 2200", "The visit section has a test map link",
                                "The visit section shows the test phone number"], wid="W-13"), _sec_ctx(wid="W-13"),
                     choice={"action": "create", "template": None, "reason": "a visit section"},
                     ask=_maker("Test Leaf visit", ["opening_hours", "map_link", "phone_number"]))
    assert (rec["action"], t.name) == ("created", "Test Leaf visit")
    assert sorted(e["name"] for e in L.index()["templates"]) == ["Test Leaf menu", "Test Leaf visit"]


def test_asked_to_extend_the_pick_the_generator_may_reuse_it_as_it_is_whatever_its_coverage():
    _made("Test Leaf menu", ["items"])
    def as_is(system, user, mock, schema):
        return json.dumps({"reason": "it already has everything", "action": "reuse", "template": "Test Leaf menu@1", "spec": None,
                           "use_when": "a cafe menu section"})
    t, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=as_is,
                     choice={"action": "extend", "template": "Test Leaf menu@1", "add": "desserts", "reason": "the menu template"})
    assert (rec["action"], rec["rule"], t.version) == ("reused", "p", 1) and rec["score"] < 0.5, rec["reason"]


def test_settle_use_marks_only_that_runs_workflows_use_as_passed_or_failed():
    t = _made("Test Leaf menu", ["items"])
    L.route(_sec_need(MENU_REWORDED), _sec_ctx(run="test-run-3", wid="W-5"), ask=_maker("never", []),
            choice={"action": "reuse", "template": "Test Leaf menu@1", "reason": "the same menu"})
    assert L.settle_use(t, "test-run-3", "W-5", False) == 1
    assert L.settle_use(t, "test-run-9", "W-5", True) == 0, "a run that never used it marks nothing"
    uses = L.load("website", "section", L.slug("Test Leaf menu"), 1)[1]["used_by"]
    assert [(u["run"], u.get("passed")) for u in uses] == [("test-run-1", None), ("test-run-3", False)]
    row = next(e for e in L.index()["templates"] if e["name"] == "Test Leaf menu")["versions"][0]
    assert row["used_by"] == uses, "the index row says the same"


def test_settle_use_merges_the_runs_copy_of_a_use_into_the_one_that_has_the_reason():
    """Beta, 23 Dec 2026: the finish step's collect adds the run's copy of a use (no reason); settled, the version keeps ONE use,
    with the reason and the pass."""
    import json, os
    t = _made("Test Leaf menu", ["items"])
    L.route(_sec_need(MENU_REWORDED), _sec_ctx(run="test-run-3", wid="W-5"), ask=_maker("never", []),
            choice={"action": "reuse", "template": "Test Leaf menu@1", "reason": "the same menu"})
    path = os.path.join(L.vdir("website", "section", L.slug("Test Leaf menu"), 1), "meta.json")
    meta = json.load(open(path))
    ours = next(u for u in meta["used_by"] if u["run"] == "test-run-3")
    meta["used_by"].append({k: v for k, v in ours.items() if k != "reason"})      # what collect adds again
    json.dump(meta, open(path, "w"))
    assert L.settle_use(t, "test-run-3", "W-5", True) == 2
    uses = [u for u in L.load("website", "section", L.slug("Test Leaf menu"), 1)[1]["used_by"] if u["run"] == "test-run-3"]
    assert len(uses) == 1 and uses[0]["passed"] is True and "the same menu" in uses[0]["reason"]
    L.settle_use(t, "test-run-3", "W-5", True)      # a second finish pass changes nothing
    assert len([u for u in L.load("website", "section", L.slug("Test Leaf menu"), 1)[1]["used_by"] if u["run"] == "test-run-3"]) == 1


VISIT = ["The visit part has a WhatsApp order button with the test number",
         "The visit part shows the test opening hours 0800 to 2200",
         "The visit part names the test street"]


def test_a_pick_goes_through_when_its_required_fields_are_named_by_the_sections_facts_and_the_decision_says_which_words():
    """Shape guard, option 1: the visit section lists no field, but its facts say WhatsApp, so a template that requires
    whatsapp_url and whatsapp_label fits; the decision records the word that let each field through."""
    _made("Test Leaf visit", ["whatsapp_url", "whatsapp_label"], wid="W-3", facts=VISIT)
    _, rec = L.route(_sec_need(["The visit section has a WhatsApp order link", "It shows the test hours"], wid="W-13"),
                     _sec_ctx(wid="W-13"), ask=_maker("never", []),
                     choice={"action": "reuse", "template": "Test Leaf visit@1", "reason": "the same visit part"})
    assert rec["action"] == "reused" and rec["needed_fields"] == []
    assert rec["shape_fit"] == [{"field": "whatsapp_label", "by": "fact word", "words": ["whatsapp"]},
                                {"field": "whatsapp_url", "by": "fact word", "words": ["whatsapp"]}]


def test_a_field_the_need_asks_for_fits_as_a_need_field():
    _made("Test Leaf menu", ["items"])
    asked = [(L.FieldSpec(name="items", type="list[string]", required=False, description="the menu's items"), [])]      # D841: no output's facts become fields by code
    need = L.make_need("website", "Section", "cafe", MENU + ["The menu has a test footnote"], "Test Leaf Cafe", asked, workflow="W-12", atom="W-12.a1")
    assert need["fields"] == ["items"]
    _, rec = L.route(need, _sec_ctx(), ask=_maker("never", []),
                     choice={"action": "reuse", "template": "Test Leaf menu@1", "reason": "the same menu"})
    assert (rec["rule"], rec["shape_fit"]) == ("p", [{"field": "items", "by": "need field"}])


def test_a_plain_word_of_a_field_name_never_lets_it_through():
    """'name' is in every menu's facts ("each with its name"); cafe_name still needs the word cafe."""
    _made("Test Leaf header", ["cafe_name"], wid="W-1", facts=["The header shows the test cafe name in large type"])
    _, rec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=_maker("Test Leaf menu", ["items"]),
                     choice={"action": "reuse", "template": "Test Leaf header@1", "reason": "it has a name"})
    assert rec["action"] == "created" and rec["pick_rejected"][0]["why"].endswith("requires cafe_name, which this section does not hold")


def test_a_refused_pick_never_falls_back_to_a_coverage_reuse_of_a_whole_page_template():
    """Found by the D819 replay: the visit section's pick of the whole-page site was refused (shape), and rule b (a coverage of 1.0)
    then reused that very template. With a pick, no coverage decides: the refused pick is a create."""
    whole = ["The page has an order-on-WhatsApp button with the test number", "The page shows the test contact details",
             "The page shows the test opening hours"]
    _made("Test Leaf one-page site", ["items", "city", "opening_hours", "whatsapp_url"], wid="W-2",
          facts=whole + ["The menu lists 3 test coffees with prices"])      # the whole page: the visit's facts and the menu's
    need = _sec_need(whole, wid="W-13")
    assert next(c for c in L.candidates(need))["score"] >= 1.0, "the whole page covers every fact of the visit section"
    t, rec = L.route(need, _sec_ctx(wid="W-13"), ask=_maker("Test Leaf visit", ["whatsapp_url"]),
                     choice={"action": "reuse", "template": "Test Leaf one-page site@1", "reason": "it has hours and WhatsApp"})
    assert (rec["action"], t.name) == ("created", "Test Leaf visit"), rec["reason"]
    assert rec["pick_rejected"][0]["why"].startswith("Test Leaf one-page site@1 requires city and items")


# ---- P298 step 5: Adaptation cites the fact that holds a required field (Beta Run 2, 23 Dec 2026: "categories" vs "four groups")

MENU_GROUPS = ["Show the test menu in four groups, each with three dishes and their rupee prices",
               "The groups are Test Coffee, Test Tea, Test Snacks and Test Desserts",
               "Every dish has a name and a price"]


def test_a_required_field_the_facts_name_in_other_words_fits_by_the_fact_adaptation_cites():
    _made("Test Leaf menu", ["categories"])
    t, rec = L.route(_sec_need(MENU_GROUPS), _sec_ctx(), ask=_maker("never", []),
                     choice={"action": "reuse", "template": "Test Leaf menu@1", "reason": "the same cafe menu",
                             "fits": {"categories": "Show the test menu in four groups"}})
    assert (rec["action"], rec["rule"], t.name) == ("reused", "p", "Test Leaf menu") and "pick_rejected" not in rec
    assert rec["shape_fit"] == [{"field": "categories", "by": "cited fact", "fact": MENU_GROUPS[0]}], "the whole fact is recorded"


def test_without_a_cited_fact_the_same_pick_is_refused_and_the_note_says_what_was_picked_and_why():
    _made("Test Leaf menu", ["categories"])
    _, rec = L.route(_sec_need(MENU_GROUPS), _sec_ctx(), ask=_maker("Test Leaf menu groups", ["groups"]),
                     choice={"action": "reuse", "template": "Test Leaf menu@1", "reason": "the same cafe menu"})
    assert rec["action"] in ("created", "extended") and rec["pick_rejected"][0]["why"].endswith("requires categories, which this section does not hold")
    assert "Adaptation chose to reuse Test Leaf menu@1, and code refused it: Test Leaf menu@1 requires categories" in rec["reason"]
    assert "Adaptation chose to create" not in rec["reason"], "the refused pick's reason is not shown as a create's"


@pytest.mark.parametrize("quote", ["The menu has four categories of dishes",      # not a fact of this section
                                   "four groups",                                 # too short to be a fact's words
                                   ""])
def test_a_cited_fact_that_is_not_this_sections_is_refused(quote):
    _made("Test Leaf menu", ["categories"])
    _, rec = L.route(_sec_need(MENU_GROUPS), _sec_ctx(), ask=_maker("Test Leaf menu groups", ["groups"]),
                     choice={"action": "reuse", "template": "Test Leaf menu@1", "reason": "the same cafe menu",
                             "fits": {"categories": quote}})
    assert rec["pick_rejected"][0]["why"].endswith("requires categories, which this section does not hold")


def test_a_whole_page_template_is_still_refused_when_one_of_its_fields_is_cited():
    _made("Test Leaf one-page site", ["categories", "opening_hours", "whatsapp_url"], wid="W-1")
    _, rec = L.route(_sec_need(MENU_GROUPS), _sec_ctx(), ask=_maker("Test Leaf menu groups", ["groups"]),
                     choice={"action": "reuse", "template": "Test Leaf one-page site@1", "reason": "it has a menu",
                             "fits": {"categories": "Show the test menu in four groups"}})
    assert rec["pick_rejected"][0]["why"].endswith("requires opening_hours and whatsapp_url, which this section does not hold")


def test_cited_fact_matches_whole_words_in_order_and_ignores_case_and_punctuation():
    facts = ["Show the test menu in four groups, each with three dishes"]
    assert L.cited_fact("show the TEST menu in four groups", facts) == facts[0]
    assert L.cited_fact("menu in four groups", facts) == facts[0]
    assert L.cited_fact("groups four in menu", facts) is None, "the words in order"
    assert L.cited_fact("test menu in four group", facts) is None, "whole words only"
