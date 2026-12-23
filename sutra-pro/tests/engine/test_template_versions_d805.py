"""P288 (D805): a template gets a new version only when it adds something, and a run makes at most one new version of a template.

The library filled with near-duplicates: a Pulse-like goal workflow ("Research R-1 ...") had v1 to v11 in one day. The router asks the
generator whenever a need is not the same need and not fully covered; a planner that words one done-when item anew each run makes
such a need, the generator answers "extend", and `store` wrote every changed sha (a new description, the reworded fact) as a new
version, though no field or rule was added. Every business, fact and field below is made up for the test.
"""
import json
import os

import pytest

from sutra_app.engine import j2_template_lib as L

NAME = "Test Pulse · Research R-1 Test mail read access"
FACTS = ["The digest lists unread test mail from the last 24 hours",
         "The digest names each sender of the test mail",
         "The digest is sent at 0800 to the test owner"]


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))


def _need(facts=FACTS, wid="W-6"):
    return L.make_need("goal", "Work", "test pulse", facts, "Test Pulse", [], workflow=wid, atom=f"{wid}.a1")


def _ctx(run="test-run-1", wid="W-6"):
    """W-9 with "part": "W-6" is a fix of W-6: its own id, the part it revises (P298, D819)."""
    return {"run": run, "workflow": wid, "atom": f"{wid}.a1", "agent": "template generator (test)"}


def _gen_fields():
    return [f.model_dump() for f in L.generic("goal", "Work").fields]


def _latest():
    e = next((e for e in L.index()["templates"] if e["name"] == NAME), None)
    return max(v["version"] for v in e["versions"]) if e else None


def _versions():
    e = next((e for e in L.index()["templates"] if e["name"] == NAME), None)
    return sorted(v["version"] for v in e["versions"]) if e else []


WORDED = [0]      # every reply words the description anew, as a real generator does


def _ask(add=(), rules=(), calls=None):
    """The generator: creates NAME when the library has none, else extends its latest version with the same fields (plus `add`),
    a new description each time, as a real generator words it anew."""
    def ask(system, user, mock, schema):
        WORDED[0] += 1
        if calls is not None:
            calls.append(user)
        n = _latest()
        if n is None:
            spec = {"name": NAME, "description": "made up", "fields": _gen_fields(), "objects": [], "rules": []}
            return json.dumps({"reason": "nothing like it yet", "action": "create", "template": None, "spec": spec})
        have = L.get(f"{NAME}@{n}", "goal", "Work")
        fields = [f.model_dump() for f in have.fields]
        fields += [{"name": a, "type": "string", "required": False, "description": f"the {a}"} for a in add
                   if a not in {f["name"] for f in fields}]
        spec = {"name": NAME, "description": f"made up, worded anew ({WORDED[0]})", "fields": fields, "objects": [],
                "rules": [*have.rules, *rules]}
        return json.dumps({"reason": "it is near", "action": "extend", "template": f"{NAME}@{n}", "spec": spec})
    return ask


def _reworded(i):
    """The planner words the last done-when item anew each run: two of three facts stay, so the need is near but not the same."""
    return FACTS[:2] + [f"The digest is sent at 0800 to the test owner (run {i})"]


def test_the_limit_is_data():
    assert L.routing("new_versions_per_run") == 1


def test_the_same_need_five_times_gives_one_version_then_reused():
    actions = []
    for i in range(5):
        _, rec = L.route(_need(), _ctx(run=f"test-run-{i}"), ask=_ask())
        actions.append(rec["action"])
    assert actions == ["created", "reused", "reused", "reused", "reused"]
    assert _versions() == [1]


def test_repeat_runs_with_a_reworded_fact_no_longer_pile_up_versions():
    """The pile-up: before D805 each of these runs made a new version (v1 to v5) with the same fields."""
    recs = []
    for i in range(5):
        _, rec = L.route(_need(_reworded(i)), _ctx(run=f"test-run-{i}"), ask=_ask())
        recs.append(rec)
    assert _versions() == [1]
    assert [r["action"] for r in recs] == ["created", "reused", "reused", "reused", "reused"]
    for r in recs[1:]:
        assert r["version"] == 1 and r["rule"] == "f"
        assert "no new fields or rules" in r["reason"]


def test_an_extend_that_adds_nothing_is_recorded_as_reused_with_the_reason():
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    t, rec = L.route(_need(_reworded(1)), _ctx(run="test-run-b"), ask=_ask())
    assert rec["action"] == "reused" and t.version == 1 and rec["template"] == NAME
    assert rec["reason"].startswith("no new fields or rules")
    assert rec["unchanged_extend"] == f"{NAME}@1"


def test_an_extend_that_adds_one_field_gives_v2_and_names_the_field():
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    t, rec = L.route(_need(_reworded(1)), _ctx(run="test-run-b"), ask=_ask(add=["sender_count"]))
    assert rec["action"] == "extended" and t.version == 2
    assert "sender_count" in rec["reason"] and rec["added"] == {"fields": ["sender_count"], "rules": []}
    assert _versions() == [1, 2]


def test_an_extend_that_adds_one_rule_gives_a_new_version_and_names_the_rule():
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    rule = {"rule": "not_empty", "name": "the digest names every sender", "path": "purpose"}
    t, rec = L.route(_need(_reworded(1)), _ctx(run="test-run-b"), ask=_ask(rules=[rule]))
    assert rec["action"] == "extended" and t.version == 2, rec["reason"]
    assert rec["added"]["rules"] == ["the digest names every sender"]
    assert "the digest names every sender" in rec["reason"]


def _fields(v):
    return [f.name for f in L.get(f"{NAME}@{v}", "goal", "Work").fields]


def test_one_run_makes_at_most_one_new_version_and_its_own_version_takes_what_a_retry_adds():
    """Retries and repeats inside one run: the second extend in the same run that adds a field makes no v3. The run's own v2 (the latest,
    used by no other run) takes the field in place, so the run neither reuses a version without it nor makes another."""
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    t1, r1 = L.route(_need(_reworded(1)), _ctx(run="test-run-b", wid="W-6"), ask=_ask(add=["sender_count"]))
    t2, r2 = L.route(_need(_reworded(2)), {**_ctx(run="test-run-b", wid="W-9"), "part": "W-6"}, ask=_ask(add=["thread_count"]))
    assert r1["action"] == "extended" and t1.version == 2
    assert r2["action"] == "extended" and t2.version == 2 and r2["rule"] == "g"
    assert r2["reason"].startswith("updated this run's version: +thread_count (")
    assert r2["updated_version"] == {"fields": ["thread_count"], "rules": []}
    assert _versions() == [1, 2]
    assert {"sender_count", "thread_count"} <= set(_fields(2)) and "thread_count" not in _fields(1)
    e = next(e for e in L.index()["templates"] if e["name"] == NAME)
    meta = L.load("goal", "work", e["slug"], 2)[1]
    assert [u["run"] for u in meta["updated"]] == ["test-run-b"] and meta["updated"][0]["added"]["fields"] == ["thread_count"]
    assert next(v for v in e["versions"] if v["version"] == 2)["sha"] == meta["sha"], "the index row follows the new content"
    # nothing more to add: the next run reuses v2 as it now is
    t3, r3 = L.route(_need(_reworded(3)), _ctx(run="test-run-c"), ask=_ask(add=["thread_count"]))
    assert r3["action"] == "reused" and t3.version == 2 and r3["rule"] == "f"


def test_a_version_another_run_already_used_is_never_changed_and_the_decision_says_why():
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    L.route(_need(_reworded(1)), _ctx(run="test-run-b", wid="W-6"), ask=_ask(add=["sender_count"]))
    _, rx = L.route(_need(_reworded(2)), _ctx(run="test-run-x", wid="W-9"), ask=_ask())      # another run uses v2 as it is
    assert rx["action"] == "reused" and rx["version"] == 2
    before = _fields(2)
    t2, r2 = L.route(_need(_reworded(3)), {**_ctx(run="test-run-b", wid="W-9"), "part": "W-6"}, ask=_ask(add=["thread_count"]))
    assert r2["action"] == "reused" and t2.version == 2 and r2["rule"] == "g"
    assert "(not added: field thread_count); v2 is not changed: run test-run-x already used it" in r2["reason"]
    assert r2["not_updated"] == {"why": "v2 is not changed: run test-run-x already used it", "runs": ["test-run-x"]}
    assert _fields(2) == before and _versions() == [1, 2]


def test_an_update_only_adds_it_never_drops_what_the_version_holds():
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    L.route(_need(_reworded(1)), _ctx(run="test-run-b"), ask=_ask(add=["sender_count"]))
    held = L.get(f"{NAME}@2", "goal", "Work")
    slim = {**held.model_dump(), "fields": [f.model_dump() for f in held.fields if f.name != "sender_count"]}
    slim["fields"].append({"name": "reply_by", "type": "string", "required": False, "description": "the reply by"})
    got = L.update_own_version(held, slim, "test-run-b")
    assert got.version == 2 and {"sender_count", "reply_by"} <= {f.name for f in got.fields}


def test_the_run_limit_is_read_from_the_settings(monkeypatch):
    real = L.routing
    monkeypatch.setattr(L, "routing", lambda name: 2 if name == "new_versions_per_run" else real(name))
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    L.route(_need(_reworded(1)), _ctx(run="test-run-b"), ask=_ask(add=["sender_count"]))
    _, rec = L.route(_need(_reworded(2)), _ctx(run="test-run-b", wid="W-7"), ask=_ask(add=["thread_count"]))
    assert rec["action"] == "extended" and _versions() == [1, 2, 3]


def test_an_extend_of_an_older_version_is_compared_with_the_latest():
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    L.route(_need(_reworded(1)), _ctx(run="test-run-b"), ask=_ask(add=["sender_count"]))
    old = L.get(f"{NAME}@1", "goal", "Work")

    def ask(system, user, mock, schema):      # extends v1 again with the field v2 already added
        spec = {"name": NAME, "description": "made up again", "objects": [], "rules": list(old.rules),
                "fields": [f.model_dump() for f in old.fields] + [{"name": "sender_count", "type": "string",
                                                                   "required": False, "description": "x"}]}
        return json.dumps({"reason": "near", "action": "extend", "template": f"{NAME}@1", "spec": spec})
    t, rec = L.route(_need(_reworded(2)), _ctx(run="test-run-c"), ask=ask)
    assert rec["action"] == "reused" and t.version == 2 and rec["reason"].startswith("no new fields or rules")


def test_additions_count_nested_fields_and_new_allowed_values():
    have = {"fields": [{"name": "rows", "type": "list[Row]", "enum": None}, {"name": "kind", "type": "list[string]", "enum": ["a"]}],
            "objects": [{"name": "Row", "fields": [{"name": "label"}]}], "rules": [{"name": "r1"}]}
    new = {"fields": [{"name": "rows", "type": "list[Row]"}, {"name": "kind", "type": "list[string]", "enum": ["a", "b"]}],
           "objects": [{"name": "Row", "fields": [{"name": "label"}, {"name": "count"}]}], "rules": [{"name": "r1"}, {"rule": "r2"}]}
    assert L.additions(new, have) == {"fields": ["Row.count", "kind (allowed values: b)"], "rules": ["r2"]}
    assert L.additions(have, have) == {"fields": [], "rules": []}
    assert L.additions({"fields": [], "objects": [], "rules": []}, have) == {"fields": [], "rules": []}      # leaving out is no addition


def test_an_old_library_without_the_new_keys_still_routes_and_reads(tmp_path):
    """A library written before D805: index rows with no made_by and meta.json with nothing new. Old versions stay readable."""
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    idx = L.index()
    for e in idx["templates"]:
        for v in e["versions"]:
            v.pop("made_by", None)
    L._save_index(idx)
    assert L.get(f"{NAME}@1", "goal", "Work").version == 1
    t, rec = L.route(_need(_reworded(1)), _ctx(run="test-run-b"), ask=_ask(add=["sender_count"]))
    assert rec["action"] == "extended" and t.version == 2
    assert L.get(f"{NAME}@1", "goal", "Work") is not None


def test_an_update_adds_a_new_allowed_value_to_a_field_the_version_holds():
    L.route(_need(), _ctx(run="test-run-a"), ask=_ask())
    L.route(_need(_reworded(1)), _ctx(run="test-run-b"), ask=_ask(add=["sender_count"]))
    kind = {"name": "kind", "type": "string", "required": False, "description": "what it is", "enum": ["note"]}
    held = L.get(f"{NAME}@2", "goal", "Work")
    one = L.update_own_version(held, {**held.model_dump(), "fields": [*[f.model_dump() for f in held.fields], kind]}, "test-run-b")
    two = L.update_own_version(one, {**one.model_dump(), "fields": [{**kind, "enum": ["note", "bill"]}]}, "test-run-b")
    assert next(f for f in two.fields if f.name == "kind").enum == ["note", "bill"] and two.version == 2
