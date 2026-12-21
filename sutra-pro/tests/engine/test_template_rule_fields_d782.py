"""P271 (D782): a generated template carries the fields its rules need, and a rule that cannot apply to the output is skipped.

The recorded run j2-20261214-060307-5a57 (templ-check-1, 14 Dec 2026) had W-3 to W-7's generated templates refused twice by rule 3
(anchor_in_html: anchor_path and html_path missing): the generator's reply schema had no place for those two keys, so the model sent
both paths as one `path` list. Every business, fact and name below is made up for the test.
"""
import json

import pytest

from sutra_app.engine import j2_template_lib as L


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))
    yield tmp_path / "library"


CTX = {"run": "test-run", "workflow": "W-3", "atom": "W-3.a1", "agent": "template generator (test)"}


def _need(artifact, section, facts):
    return L.make_need(artifact, section, "test bakery", facts, "Sample Bakes", [], workflow="W-3", atom="W-3.a1")


def _reply(gen, name, rules, extra_fields=()):
    spec = {"name": name, "description": "made up for the test",
            "fields": [f.model_dump() for f in gen.fields] + list(extra_fields), "objects": [], "rules": rules}
    return {"reason": "test", "action": "create", "template": None, "spec": spec}


def _ask(reply):
    calls = []

    def ask(system, user, mock, schema):
        calls.append({"user": user, "schema": schema})
        return json.dumps(reply)
    return ask, calls


def _rule(**kw):
    """A rule as the old reply schema forced it: every key present, the ones it lacked null."""
    return {"name": "the anchor points at an element in the html", "from": "N4", "path": [], "prefix": None, "target": None,
            "values": None, **kw}


def test_the_reply_schema_has_the_paths_anchor_in_html_needs():
    rule = L.meta_schema()["definitions"]["Rule"]
    assert {"anchor_path", "html_path"} <= set(rule["properties"]) and {"anchor_path", "html_path"} <= set(rule["required"])


def test_the_recorded_shape_both_paths_in_one_path_list_is_accepted():
    gen = L.generic("website", "Section")
    reply = _reply(gen, "Sample Bakes page shell", [_rule(rule="anchor_in_html", path=["anchor", "html"])])
    ask, calls = _ask(reply)
    t, rec = L.route(_need("website", "Section", ["The hero shows the name Sample Bakes and a tagline"]), CTX, ask=ask)
    assert rec["action"] == "created" and len(calls) == 1, rec["reason"]
    r = next(r for r in t.rules if r["rule"] == "anchor_in_html")
    assert r["anchor_path"] == "anchor" and r["html_path"] == "html" and "path" not in r


def test_a_rule_with_its_paths_left_out_takes_them_from_the_generic():
    gen = L.generic("website", "Section")
    reply = _reply(gen, "Sample Bakes menu", [_rule(rule="anchor_in_html")])
    ask, calls = _ask(reply)
    t, rec = L.route(_need("website", "Section", ["The menu lists breads and cakes"]), CTX, ask=ask)
    assert rec["action"] == "created" and len(calls) == 1, rec["reason"]
    g = next(r for r in gen.rules if r["rule"] == "anchor_in_html")
    r = next(r for r in t.rules if r["rule"] == "anchor_in_html")
    assert (r["anchor_path"], r["html_path"]) == (g["anchor_path"], g["html_path"])


def test_before_the_fix_this_reply_was_refused_by_rule_3():
    """The refusal the run recorded, reproduced on the raw rule (no normalising): the validator names both missing paths."""
    gen = L.generic("website", "Section")
    data = {"name": "x", "artifact": "website", "section": "Section", "kind": "specialised", "description": "",
            "fields": [f.model_dump() for f in gen.fields], "objects": [],
            "rules": [{"rule": "anchor_in_html", "name": "n", "from": "N4", "path": ["anchor", "html"]}],
            "extends": L.generic_ref("website", "Section"), "made_by": {**{k: CTX[k] for k in ("run", "workflow", "atom")}, "agent": "a"},
            "context": {"business_type": "b", "facts_used": [], "fingerprint": "f"}}
    why = "; ".join(L.refusal(data))
    assert "anchor_in_html): anchor_path is missing" in why and "html_path is missing" in why


@pytest.mark.parametrize("goal", ["a PRD for a test mobile app", "a Python script that writes a CSV report"])
def test_html_rules_are_skipped_for_an_output_with_no_html(goal):
    """A goal template (no HTML): a reply that still carries page rules is not refused; those rules are skipped and said."""
    gen = L.generic("goal", "Work")
    rules = [_rule(rule="anchor_in_html", path=["purpose", "purpose"]), _rule(rule="html_no_page_tags", name="no page tags", path=["purpose"]),
             _rule(rule="not_empty", name="the summary is written", path=["purpose"])]
    reply = _reply(gen, f"Test {goal}", rules)
    ask, calls = _ask(reply)
    t, rec = L.route(L.make_need("goal", "Work", "test", [f"The output is {goal}"], "Test Co", [], workflow="W-1", atom="W-1.a1"), CTX, ask=ask)
    assert rec["action"] == "created" and len(calls) == 1, rec["reason"]
    assert [r["rule"] for r in t.rules] == ["not_empty"]
    assert "rules skipped, they cannot apply to this output: anchor_in_html" in rec["reason"] and "html_no_page_tags (no page tags)" in rec["reason"]


def test_a_page_keeps_its_html_rules():
    gen = L.generic("website", "Section")
    kept, skipped = L.applicable_rules([dict(r) for r in gen.rules], gen)
    assert kept == [dict(r) for r in gen.rules] and skipped == []


def test_the_skipped_rule_types_are_data():
    assert set(L.settings()["generic_only_rules"]) == {"anchor_in_html", "anchor_selector", "html_no_page_tags", "css_safe"}
