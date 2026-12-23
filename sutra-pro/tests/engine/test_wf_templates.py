"""P290 (D807): wf_templates, the cards Adaptation reads and the reply it gives. Every business, fact and field is made up."""
import pytest

from sutra_app.engine import j2_template_lib as L
from sutra_app.engine import wf_templates as T

from test_template_choice_d807 import MENU, _made, _sec_ctx, _sec_need, _maker


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))


def test_a_card_says_what_the_template_is_for_and_how_it_did():
    t = _made("Test Leaf menu", ["items"])
    L.note_version(t, use_when="a cafe menu section with priced groups", role="menu")
    L.settle_use(t, "test-run-1", "W-2", True)
    [c] = T.cards("website", "Section", "Test Leaf Cafe")
    assert c == {"template": "Test Leaf menu@1", "name": "Test Leaf menu", "role": "menu",
                 "use_when": "a cafe menu section with priced groups", "fields": ["items (required)"],
                 "business": "Test Leaf Cafe", "latest_version": 1, "used": 1, "passed": 1}


def test_a_card_with_no_use_when_falls_back_to_the_description():
    L.route(_sec_need(), _sec_ctx(run="test-run-1", wid="W-2"), ask=_maker("Test Leaf menu", ["items"], use_when=""))      # made before D807
    assert T.cards("website", "Section", "Test Leaf Cafe")[0]["use_when"] == "Test Leaf menu (test)"


def test_another_business_and_another_artifact_are_never_shown():
    _made("Test Leaf menu", ["items"])
    _made("Test Thread grid", ["items"], site="Test Thread Store")
    assert [c["name"] for c in T.cards("website", "Section", "Test Leaf Cafe Kothrud")] == ["Test Leaf menu"]
    assert T.cards("goal", "Work", "Test Leaf Cafe") == []


def test_proven_templates_come_first_and_at_most_max_cards_are_shown():
    for n in ("A", "B", "C"):
        _made(f"Test Leaf part {n}", ["items"], wid=f"W-{n}", facts=MENU + [f"Part {n} of the test page"])
    b = L.get("Test Leaf part B@1", "website", "Section")
    L.settle_use(b, "test-run-1", "W-B", True)
    got = T.cards("website", "Section", "Test Leaf Cafe", cfg={"max_cards": 2})
    assert [c["name"] for c in got] == ["Test Leaf part B", "Test Leaf part A"]


def test_the_reply_keeps_the_batchs_workflows_and_refuses_a_template_that_was_not_shown():
    reply = {"say": "x", "workflows": [
        {"id": "W-12", "action": "reuse", "template": "Test Leaf menu@1", "reason": "the same menu"},
        {"id": "W-13", "action": "extend", "template": "Test Thread grid@1", "add": "hours", "reason": "close enough"},
        {"id": "W-99", "action": "create", "template": None, "reason": "not in the batch"},
        {"id": "W-12", "action": "create", "template": None, "reason": "a second row for W-12"}]}
    got = T.read_choice(reply, {"W-12": ["Test Leaf menu@1"], "W-13": ["Test Leaf menu@1"], "W-14": []})
    assert set(got) == {"W-12", "W-13"}, "W-14 left out of the reply gets no pick; W-99 is not in the batch"
    assert got["W-12"] == {"action": "reuse", "template": "Test Leaf menu@1", "add": None, "reason": "the same menu", "fits": {},
                           "rejected": []}
    assert got["W-13"]["action"] == "create" and got["W-13"]["template"] is None and got["W-13"]["reason"] == "close enough"
    assert got["W-13"]["rejected"] == [{"action": "extend", "template": "Test Thread grid@1",
                                        "why": "Test Thread grid@1 was not one of the cards shown for W-13"}]


def test_a_refused_pick_reaches_the_router_as_a_recorded_create():
    _made("Test Leaf menu", ["items"])
    choice = T.read_choice({"workflows": [{"id": "W-12", "action": "reuse", "template": "Other@1", "reason": "x"}]},
                           {"W-12": ["Test Leaf menu@1"]})["W-12"]
    t, rec = L.route(_sec_need(["The drinks part shows 3 test teas"]), _sec_ctx(), ask=_maker("Test Leaf drinks", ["teas"]),
                     choice=choice)
    assert rec["action"] == "created" and rec["pick_rejected"][0]["why"] == "Other@1 was not one of the cards shown for W-12"


def test_the_reply_keeps_the_facts_adaptation_cites_for_a_cards_fields_trimmed():
    reply = {"workflows": [{"id": "W-12", "action": "reuse", "template": "Test Leaf menu@1", "reason": "the same menu",
                            "fits": {"categories": "  Show the test menu   in four groups ", "": "no field", "x" * 200: "y",
                                     "items": None}}]}
    got = T.read_choice(reply, {"W-12": ["Test Leaf menu@1"]})["W-12"]
    assert got["fits"] == {"categories": "Show the test menu in four groups", "x" * 80: "y"}
    bad = T.read_choice({"workflows": [{"id": "W-12", "action": "reuse", "template": "Test Leaf menu@1", "reason": "r",
                                        "fits": ["not", "a", "map"]}]}, {"W-12": ["Test Leaf menu@1"]})["W-12"]
    assert bad["fits"] == {}


def test_the_task_asks_for_the_fact_that_holds_a_field_named_in_other_words():
    task = T.choose_task([{"id": "W-12"}], {"k": []})
    assert "fits" in T.CHOOSE_FMT and "quoting that fact as it is written" in task
