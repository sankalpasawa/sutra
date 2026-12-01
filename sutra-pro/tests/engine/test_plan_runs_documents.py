"""P56 (D472): documents come from the judged plan, never from a document chain; every passed workflow output is an artifact.
`-k p56_` selects all. Made-up data only; no network, no model."""
import json

import pytest
from test_engine_patches import FT, fresh_j2, j2, j2ft, make_run, mock_mode  # noqa: F401


@pytest.fixture
def j2local(tmp_path):
    """J2 with a local type store of its own, so a test may add a local type without touching another test's."""
    with fresh_j2(tmp_path / "env", J2_TYPES_DIR=tmp_path / "types") as mod:
        yield mod


# ---------------------------------------------------------------------------------------------- Task 1: document forms are not offered
def test_p56_type_list_has_no_templated_form(j2):
    listed = j2.j2_realization.type_list()
    assert listed and all(not j2.j2_types.templated_form(t["form"]) for t in listed)
    assert {"prd", "hld", "lld", "agent_prd", "agent_hld", "agent_lld", "business_report"}.isdisjoint(t["name"] for t in listed)


def test_p56_needs_follow_depends_on_for_every_form(j2):
    assert all(t["needs"] == t["after"] for t in j2.j2_realization.type_list())


def test_p56_local_document_type_is_hidden(j2local, monkeypatch):
    with monkeypatch.context() as m:      # a local type made before this change, such as the beta's operating_design
        m.setattr(j2local.j2_types, "create_problems", lambda *a, **k: [])
        j2local.j2_types.create("operating_design", "Operating design", ["Scope"], "operating_design.md", form="document")
    assert "operating_design" in j2local.j2_types.names()      # old runs still resolve it
    assert "operating_design" not in [t["name"] for t in j2local.j2_realization.type_list()]


def test_p56_create_refuses_templated_form(j2):
    problems = j2.j2_types.create_problems("my_doc", "My doc", ["A"], "my_doc.md", form="document")
    assert "form 'document' is not offered: a written document is a file a workflow writes inside the product" in problems
    assert j2.j2_types.create_problems("my_app", "My app", None, None, form="agent") == []


def test_p56_picker_pins_no_document(j2):
    from sutra_app.engine.api import settings
    rows, host = settings.output_types(), {e["name"] for e in j2.j2_types.entries() if e.get("host")}
    assert [r for r in rows if r["form"] == "document"]
    assert not [r for r in rows if r["pin"] and r["form"] == "document" and r["name"] not in host]      # a host's own output stays
    assert [r["pin"] for r in rows if r["name"] == "website"] == [True]


# ---------------------------------------------------------------------------------------------- Task 2: the notes folder form
def test_p56_notes_form_loads(j2local):
    j2local.j2_types.create("campus_notes", "Campus notes", None, form="notes")
    d = j2local.j2_types.load("campus_notes")
    assert (d["output"], d["folder"], d["export"]) == ("folder", "campus_notes", "docx")
    assert j2local.j2_types.forms()["notes"]["preview"] == "markdown"
    assert set(d["check_types"]) == {"file-exists", "inside-folder", "facts-present"} and not d.get("test_runner")
    assert not j2local.j2_types.templated_form("notes")
    assert "campus_notes" in [t["name"] for t in j2local.j2_realization.type_list()] or not j2local.llm.tools_on()


def test_p56_agent_form_still_needs_test_runner(j2local, monkeypatch):
    t = j2local.j2_types
    assert t.forms()["agent"]["tests"] is True and not t.forms()["notes"].get("tests")
    t.create("no_runner", "No runner", None, form="agent")
    real = t._merged
    monkeypatch.setattr(t, "_merged", lambda name, path=None: {**real(name, path), "test_runner": ["python3", "x.py"]})
    with pytest.raises(ValueError, match="test_runner must name"):
        t.load("no_runner")


# ---------------------------------------------------------------------------------------------- Task 3: documents are named files
@pytest.mark.parametrize("raw,want,bad", [
    ([{"file": "prd.md", "why": "w"}], ["prd.md"], 0),
    ([{"file": "pulse_agent/prd.md", "why": "w"}], ["prd.md"], 0),
    ([{"file": "docs/design.md", "why": "w"}], ["docs/design.md"], 0),
    ([{"file": "../x.md", "why": "w"}, {"file": "/a.md", "why": "w"}, {"file": "prd.txt", "why": "w"}, {"file": "C:\a.md", "why": "w"}], [], 4),
    ([{"file": "prd.md", "why": "a"}, {"file": "prd.md", "why": "b"}], ["prd.md"], 1),
    (None, [], 0), ([], [], 0), ("prd.md", [], 1), ([3, {"why": "w"}], [], 2)])
def test_p56_documents_parse(j2, raw, want, bad):
    docs, problems = j2.j2_realization.documents({"documents": raw}, product="pulse_agent")
    assert [d["file"] for d in docs] == want and len(problems) == bad, problems
    assert all(isinstance(d["why"], str) for d in docs)


def test_p56_prompts_do_not_steer(j2):
    R = j2.j2_realization
    text = (R.planner_system() + R.types_text(R.type_list()) + R.plan_fmt(R.type_list()) + json.dumps(R.STAGES)
            + json.dumps(R.QUESTIONS) + json.dumps(R.DELIVERABLE_QUESTIONS))
    for word in ("HLD", "LLD", "PRD", "high-level and low-level", "one section per workflow", "sections fit", "document heading",
                 "a finished document", "its sections in order"):
        assert word not in text, word
    assert "document:" not in R.types_text(R.type_list()).split("FORMS")[-1], "a templated form is not offered as a form"
    assert '"documents": [{"file"' in R.plan_fmt(R.type_list())


def test_p56_adaptation_role_has_no_document_rule(j2):
    import os
    role = open(os.path.join(j2.j2_realization.AGENTS, "adaptation.md"), encoding="utf-8").read()
    assert "PRD, HLD, LLD" not in role and "the HLD before the LLD" not in role
    assert "sections: [section names]" not in role


def test_p56_mock_plan_has_no_chain(j2):
    m = j2.j2_realization.deliverable_mocks({"statement": "x", "brief": True}, ["website", "copy_script"],
                                             documents=lambda: [{"file": "prd.md", "why": "w"}])
    p = json.loads(m["plan"](0))
    assert all(not w["inputs_from"] for w in p["workflows"])
    assert [w["writes"] for w in p["workflows"] if w.get("writes")] == [["prd.md"]]
    assert p["documents"] == [{"file": "prd.md", "why": "w"}]
