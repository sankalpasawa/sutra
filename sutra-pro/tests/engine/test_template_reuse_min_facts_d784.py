"""P272 (D784): a coverage counts as a match only from coverage_min_facts facts (templates/library-settings.json).

The recorded run j2-20261214-060307-5a57 (templ-check-1) reused another business's template for its W-9 at coverage 1.0: "covers 1 of
1 facts". One fact covered is no evidence the template fits. Every business and fact below is made up for the test.
"""
import json

import pytest

from sutra_app.engine import j2_template_lib as L


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))


def _need(facts, btype, site, wid="W-9"):
    return L.make_need("website", "Section", btype, facts, site, [], workflow=wid, atom=f"{wid}.a1")


def _ctx(wid="W-9"):
    return {"run": "test-run", "workflow": wid, "atom": f"{wid}.a1", "agent": "template generator (test)"}


def _create_ask(name):
    gen = L.generic("website", "Section")
    calls = []

    def ask(system, user, mock, schema):
        calls.append(user)
        spec = {"name": name, "description": "made up", "fields": [f.model_dump() for f in gen.fields], "objects": [], "rules": []}
        return json.dumps({"reason": "test", "action": "create", "template": None, "spec": spec})
    return ask, calls


def _seed(facts, name="Test Tailor visit and order"):
    """A template another made-up business made, stored in the library by the router itself."""
    ask, _ = _create_ask(name)
    t, rec = L.route(_need(facts, "test tailor", "Test Tailor", "W-1"), _ctx("W-1"), ask=ask)
    assert rec["action"] == "created", rec["reason"]
    return t


def test_the_minimum_is_data():
    assert L.routing("coverage_min_facts") == 3
    assert any("at least 3 facts" in r for r in L.routing_rules())


def test_one_fact_covered_fully_is_not_reused_any_more():
    """The W-9 case: another business's template covers the only fact; below the minimum the router creates instead."""
    fact = "The page has a button to order on a test messenger"
    _seed([fact])
    ask, calls = _create_ask("Test Bakery order button")
    t, rec = L.route(_need([fact], "test bakery", "Test Bakery"), _ctx(), ask=ask)
    assert rec["candidates"] and rec["candidates"][0]["score"] == 1.0       # the old rule b would have reused it
    assert rec["action"] == "created" and t.name == "Test Bakery order button"
    assert rec["too_few_facts"] == {"facts": 1, "least": 3}
    assert "CODE SUGGESTS: create" in calls[0]


def test_from_the_minimum_a_full_coverage_is_still_reused():
    facts = ["The page has a button to order on a test messenger", "The page shows the address 1 Test Road",
             "The page shows the hours 9 to 5"]
    seeded = _seed(facts)
    ask, calls = _create_ask("never made")
    t, rec = L.route(_need(facts, "test bakery", "Test Bakery"), _ctx(), ask=ask)
    assert rec["action"] == "reused" and rec["rule"] == "b" and t.name == seeded.name and not calls
    assert "too_few_facts" not in rec


def test_a_reuse_reply_below_the_minimum_is_refused_and_the_generator_creates():
    fact = "The page shows the hours 9 to 5"
    seeded = _seed([fact, "The page shows the address 1 Test Road"])
    gen = L.generic("website", "Section")
    replies = [{"reason": "it fits", "action": "reuse", "template": f"{seeded.name}@{seeded.version}", "spec": None},
               {"reason": "create", "action": "create", "template": None,
                "spec": {"name": "Test Bakery hours", "description": "made up", "fields": [f.model_dump() for f in gen.fields],
                         "objects": [], "rules": []}}]
    users = []

    def ask(system, user, mock, schema):
        users.append(user)
        return json.dumps(replies[len(users) - 1])
    t, rec = L.route(_need([fact], "test bakery", "Test Bakery"), _ctx(), ask=ask)
    assert rec["action"] == "created" and rec["attempts"] == 2, rec
    assert "a coverage counts as a match only from 3" in rec["refused"][0]
    assert "YOUR LAST REPLY WAS REFUSED" in users[1]


def test_the_same_need_is_still_reused_below_the_minimum():
    """Rule a: the very need that made a template (same fingerprint) is no coverage match; it is reused as before."""
    fact = "The page shows the hours 9 to 5"
    ask, _ = _create_ask("Test Bakery hours")
    t1, r1 = L.route(_need([fact], "test bakery", "Test Bakery"), _ctx(), ask=ask)
    t2, r2 = L.route(_need([fact], "test bakery", "Test Bakery"), _ctx(), ask=ask)
    assert r1["action"] == "created" and r2["action"] == "reused" and r2["rule"] == "a" and t2.name == t1.name
